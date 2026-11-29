import { Types } from 'mongoose';
import { AuditLog } from '../models/AuditLog.js';
import { CustodyAccount } from '../models/CustodyAccount.js';
import { CustodyMovement } from '../models/CustodyMovement.js';
import { InvestmentFunding } from '../models/InvestmentFunding.js';
import { InvestmentReturn } from '../models/InvestmentReturn.js';
import { InvestmentProject } from '../models/InvestmentProject.js';
import { Reinvestment } from '../models/Reinvestment.js';
import { CustodyService } from './custody.service.js';
import {
  AccountType,
  CustodyChannel,
  MovementSourceType,
  MovementType,
  ProjectStatus,
  IUser,
} from '../types/models.js';
import { createError } from '../middlewares/error.js';

type ActingUser = IUser & { _id: Types.ObjectId };

function actorId(user: IUser): Types.ObjectId {
  return (user as ActingUser)._id;
}

function positiveAmount(value: unknown, fieldName: string): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
    throw createError(`${fieldName} must be between 0.01 and 1,000,000,000`, 400);
  }
  return amount;
}

function sanitizeText(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, maxLen);
}

async function refreshBalance(account: { _id: Types.ObjectId; cachedBalance: number; save: () => Promise<unknown> }) {
  const balance = await CustodyService.getDerivedAccountBalance(account._id);
  account.cachedBalance = balance.currentBalance;
  await account.save();
  return balance;
}

/**
 * Dedicated Issue #9 domain service. External wallets are custody accounts, but
 * are intentionally segregated from accountant-held funds until liquidation.
 */
export class ReinvestmentService {
  static async getProjectWallets() {
    const [wallets, projects, fundings, returns] = await Promise.all([
      CustodyAccount.find({
        accountType: AccountType.EXTERNAL_WALLET,
        channel: CustodyChannel.WALLET,
      }).sort({ name: 1 }),
      InvestmentProject.find().select('projectId name externalEntity status totalFunded walletReinvestedAmount accountantFundedAmount').lean(),
      InvestmentFunding.find().select('projectId custodyAccountId amount date').lean(),
      InvestmentReturn.find({ reversedAt: null }).select('projectId principalReturned actualProfit actualLoss totalReturn destinationCustodyAccountId maturityDate').lean(),
    ]);

    const returnByProject = new Map<string, { principal: number; profit: number; loss: number }>();
    for (const r of returns as any[]) {
      const pid = String(r.projectId);
      const cur = returnByProject.get(pid) || { principal: 0, profit: 0, loss: 0 };
      cur.principal += Number(r.principalReturned || 0);
      cur.profit += Number(r.actualProfit || 0);
      cur.loss += Number(r.actualLoss || 0);
      returnByProject.set(pid, cur);
    }

    return Promise.all(
      wallets.map(async (wallet) => {
        const walletIdStr = String(wallet._id);
        const entityPrefix = wallet.name.replace(/\s*partner\s*wallet/i, '').trim().toLowerCase();

        const [balance, proceeds, reinvested, liquidated] = await Promise.all([
          CustodyService.getDerivedAccountBalance(wallet._id),
          CustodyMovement.aggregate([
            { $match: { custodyAccountId: wallet._id, movementType: MovementType.IN, sourceType: MovementSourceType.INVESTMENT_RETURN } },
            { $group: { _id: null, amount: { $sum: '$amount' } } },
          ]),
          CustodyMovement.aggregate([
            { $match: { custodyAccountId: wallet._id, movementType: MovementType.OUT, sourceType: MovementSourceType.INVESTMENT_FUNDING } },
            { $group: { _id: null, amount: { $sum: '$amount' } } },
          ]),
          CustodyMovement.aggregate([
            { $match: { custodyAccountId: wallet._id, movementType: MovementType.OUT, sourceType: MovementSourceType.INTERNAL_TRANSFER } },
            { $group: { _id: null, amount: { $sum: '$amount' } } },
          ]),
        ]);

        // Link projects that funded from this wallet, returned to this wallet, or match externalEntity
        const linkedProjectIds = new Set<string>();
        for (const f of fundings as any[]) {
          if (String(f.custodyAccountId) === walletIdStr) linkedProjectIds.add(String(f.projectId));
        }
        for (const r of returns as any[]) {
          if (r.destinationCustodyAccountId && String(r.destinationCustodyAccountId) === walletIdStr) {
            linkedProjectIds.add(String(r.projectId));
          }
        }
        for (const p of projects as any[]) {
          const ent = String(p.externalEntity || '').toLowerCase();
          if (entityPrefix && ent && (ent.includes(entityPrefix) || entityPrefix.includes(ent.replace(/\.+$/, '')))) {
            linkedProjectIds.add(String(p._id));
          }
        }

        let totalPrincipalInvested = 0;
        let totalPrincipalReturned = 0;
        let totalProfitRealized = 0;
        let totalLossRealized = 0;
        let activePrincipal = 0;
        for (const p of projects as any[]) {
          const pid = String(p._id);
          if (!linkedProjectIds.has(pid)) continue;
          const funded = Number(p.totalFunded || 0);
          const ret = returnByProject.get(pid) || { principal: 0, profit: 0, loss: 0 };
          totalPrincipalInvested += funded;
          totalPrincipalReturned += ret.principal;
          totalProfitRealized += ret.profit;
          totalLossRealized += ret.loss;
          if (!['CLOSED', 'DEFAULTED'].includes(String(p.status))) {
            activePrincipal += Math.max(0, funded - ret.principal);
          }
        }

        const totalReinvestedLedger = reinvested[0]?.amount ?? 0;
        const linkedWalletReinvested = (projects as any[])
          .filter((p) => linkedProjectIds.has(String(p._id)))
          .reduce((s, p) => s + Number(p.walletReinvestedAmount || 0), 0);

        return {
          ...wallet.toObject(),
          derivedBalance: balance.currentBalance,
          totalInflow: balance.totalInflow,
          totalOutflow: balance.totalOutflow,
          totalProceedsReceived: proceeds[0]?.amount ?? 0,
          totalReinvested: Math.max(totalReinvestedLedger, linkedWalletReinvested),
          totalLiquidated: liquidated[0]?.amount ?? 0,
          projectCount: linkedProjectIds.size,
          totalPrincipalInvested,
          totalPrincipalReturned,
          totalProfitRealized,
          totalLossRealized,
          activePrincipal,
        };
      })
    );
  }

  static async getWalletTransactions(walletId: string, query: { page?: number; limit?: number; search?: string }) {
    const wallet = await this.requireWallet(walletId);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const filter: Record<string, unknown> = { custodyAccountId: wallet._id };

    if (query.search?.trim()) {
      filter.description = { $regex: query.search.trim(), $options: 'i' };
    }

    const [movements, total] = await Promise.all([
      CustodyMovement.find(filter)
        .populate('performedBy', 'name email')
        .sort({ date: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      CustodyMovement.countDocuments(filter),
    ]);

    return { wallet, movements, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  static async executeReinvestment(
    input: {
      sourceProjectId?: string | null;
      destinationProjectId: string;
      walletAccountId: string;
      reinvestedAmount: number;
      newAccountantFunds?: number;
      newAccountantCustodyAccountId?: string;
      date?: string | Date;
      notes?: string;
    },
    actingUser: IUser
  ) {
    const walletAmount = positiveAmount(input.reinvestedAmount, 'reinvestedAmount');
    const newAccountantFunds = Number(input.newAccountantFunds) || 0;
    if (!Number.isFinite(newAccountantFunds) || newAccountantFunds < 0 || newAccountantFunds > 1_000_000_000) {
      throw createError('newAccountantFunds must be between 0 and 1,000,000,000', 400);
    }
    const cleanNotes = sanitizeText(input.notes, 500);
    if (input.sourceProjectId && input.sourceProjectId === input.destinationProjectId) {
      throw createError('Source and destination projects must be different', 400);
    }

    const [sourceProject, destinationProject, wallet] = await Promise.all([
      input.sourceProjectId ? InvestmentProject.findById(input.sourceProjectId) : Promise.resolve(null),
      InvestmentProject.findById(input.destinationProjectId),
      this.requireWallet(input.walletAccountId),
    ]);
    if (input.sourceProjectId && !sourceProject) throw createError('Source investment project not found', 404);
    if (!destinationProject) throw createError('Destination investment project not found', 404);
    if ([ProjectStatus.CLOSED, ProjectStatus.DEFAULTED].includes(destinationProject.status)) {
      throw createError(`Cannot fund a project with status '${destinationProject.status}'`, 400);
    }

    const walletBalance = await CustodyService.getDerivedAccountBalance(wallet._id);
    if (walletBalance.currentBalance < walletAmount) {
      throw createError(`Insufficient wallet balance. Available: ৳${walletBalance.currentBalance.toLocaleString()}`, 400);
    }

    // Mongoose's query helper type is intentionally broad here; after this
    // lookup we validate the concrete document before using it.
    let accountantAccount: any = null;
    if (newAccountantFunds > 0) {
      if (!input.newAccountantCustodyAccountId) {
        throw createError('newAccountantCustodyAccountId is required when adding fresh funds', 400);
      }
      accountantAccount = await CustodyAccount.findById(input.newAccountantCustodyAccountId);
      if (!accountantAccount || !accountantAccount.isActive || accountantAccount.accountType !== AccountType.ACCOUNTANT_CUSTODY) {
        throw createError('A valid active accountant custody account is required for fresh funds', 400);
      }
      const accountBalance = await CustodyService.getDerivedAccountBalance(accountantAccount._id);
      if (accountBalance.currentBalance < newAccountantFunds) {
        throw createError(`Insufficient accountant custody balance. Available: ৳${accountBalance.currentBalance.toLocaleString()}`, 400);
      }
    }

    const date = input.date ? new Date(input.date) : new Date();
    if (Number.isNaN(date.getTime())) throw createError('date is invalid', 400);
    const performedBy = actorId(actingUser);

    // All validation precedes financial writes. Each immutable ledger entry is
    // linked to one Reinvestment record for a complete audit trail.
    const sourceLabel = sourceProject ? sourceProject.projectId : `${wallet.name} (Pooled Returns)`;
    const reinvestment = await Reinvestment.create({
      sourceProjectId: sourceProject ? sourceProject._id : null,
      destinationProjectId: destinationProject._id,
      walletAccountId: wallet._id,
      reinvestedAmount: walletAmount,
      newAccountantFunds,
      newAccountantCustodyAccountId: accountantAccount?._id ?? null,
      date,
      notes: cleanNotes || `Wallet reinvestment from ${sourceLabel} to ${destinationProject.projectId}`,
      approvedBy: performedBy,
    });

    const walletMovement = await CustodyMovement.create({
      custodyAccountId: wallet._id,
      movementType: MovementType.OUT,
      amount: walletAmount,
      sourceType: MovementSourceType.INVESTMENT_FUNDING,
      sourceRefId: reinvestment._id,
      date,
      description: `Wallet reinvestment into ${destinationProject.name} (${destinationProject.projectId})`,
      performedBy,
    });
    const walletFunding = await InvestmentFunding.create({
      projectId: destinationProject._id,
      custodyAccountId: wallet._id,
      amount: walletAmount,
      date,
      custodyMovementId: walletMovement._id,
      fundedBy: performedBy,
      notes: `Reinvested proceeds from ${sourceProject ? sourceProject.name : wallet.name} via ${wallet.name}`,
    });

    let accountantMovement = null;
    let accountantFunding = null;
    if (accountantAccount && newAccountantFunds > 0) {
      accountantMovement = await CustodyMovement.create({
        custodyAccountId: accountantAccount._id,
        movementType: MovementType.OUT,
        amount: newAccountantFunds,
        sourceType: MovementSourceType.INVESTMENT_FUNDING,
        sourceRefId: reinvestment._id,
        date,
        description: `Fresh reinvestment top-up into ${destinationProject.name} (${destinationProject.projectId})`,
        performedBy,
      });
      accountantFunding = await InvestmentFunding.create({
        projectId: destinationProject._id,
        custodyAccountId: accountantAccount._id,
        amount: newAccountantFunds,
        date,
        custodyMovementId: accountantMovement._id,
        fundedBy: performedBy,
        notes: `Fresh accountant top-up paired with wallet reinvestment ${reinvestment._id}`,
      });
    }

    const totalFunded = walletAmount + newAccountantFunds;
    destinationProject.totalFunded += totalFunded;
    destinationProject.walletReinvestedAmount = Number(destinationProject.walletReinvestedAmount || 0) + walletAmount;
    destinationProject.accountantFundedAmount = Number(destinationProject.accountantFundedAmount || 0) + newAccountantFunds;
    if (destinationProject.status === ProjectStatus.PROPOSED) destinationProject.status = ProjectStatus.ACTIVE;
    await destinationProject.save();
    const walletBalanceAfter = await refreshBalance(wallet);
    const accountantBalanceAfter = accountantAccount ? await refreshBalance(accountantAccount) : null;

    await AuditLog.create({
      performedBy,
      action: 'EXECUTE_WALLET_REINVESTMENT',
      entityName: 'Reinvestment',
      entityId: reinvestment._id,
      afterState: {
        sourceProjectId: sourceProject ? sourceProject._id : null,
        destinationProjectId: destinationProject._id,
        walletAccountId: wallet._id,
        walletAmount,
        newAccountantFunds,
        totalFunded,
      },
      reason: `Reinvested ৳${walletAmount.toLocaleString()} from ${wallet.name} into ${destinationProject.projectId}`,
    });

    return { reinvestment, walletMovement, walletFunding, accountantMovement, accountantFunding, destinationProject, totalFunded, walletBalanceAfter, accountantBalanceAfter };
  }

  static async liquidateWalletFunds(
    input: { walletAccountId: string; destinationAccountId: string; amount: number; date?: string | Date; notes?: string },
    actingUser: IUser
  ) {
    const wallet = await this.requireWallet(input.walletAccountId);
    const destination = await CustodyAccount.findById(input.destinationAccountId);
    if (!destination || !destination.isActive || destination.accountType !== AccountType.ACCOUNTANT_CUSTODY) {
      throw createError('Destination must be an active accountant custody account', 400);
    }
    const amount = positiveAmount(input.amount, 'amount');
    const cleanPurpose = sanitizeText(input.notes, 500) || `Wallet liquidation from ${wallet.name}`;
    const result = await CustodyService.transferFunds({
      sourceAccountId: wallet._id.toString(),
      destinationAccountId: destination._id.toString(),
      amount,
      date: input.date,
      purpose: cleanPurpose,
      reason: cleanPurpose,
    }, actingUser);

    await AuditLog.create({
      performedBy: actorId(actingUser),
      action: 'LIQUIDATE_PROJECT_WALLET',
      entityName: 'CustodyAccount',
      entityId: wallet._id,
      afterState: { destinationAccountId: destination._id, amount, transferNumber: result.transferNumber },
      reason: `Liquidated ৳${amount.toLocaleString()} from ${wallet.name} to ${destination.name}`,
    });
    return { ...result, wallet, destination };
  }

  static async getReinvestmentChains(projectId?: string) {
    const filter: Record<string, unknown> = {};
    if (projectId) filter.$or = [{ sourceProjectId: projectId }, { destinationProjectId: projectId }];
    const [events, allProjects, wallets, fundings, returns] = await Promise.all([
      Reinvestment.find(filter)
        .populate('sourceProjectId', 'projectId name externalEntity status')
        .populate('destinationProjectId', 'projectId name externalEntity status totalFunded')
        .populate('walletAccountId', 'name channel')
        .populate('newAccountantCustodyAccountId', 'name channel')
        .populate('approvedBy', 'name email')
        .sort({ date: -1, createdAt: -1 }),
      InvestmentProject.find()
        .sort({ startDate: -1, createdAt: -1 })
        .lean(),
      CustodyAccount.find({ accountType: AccountType.EXTERNAL_WALLET }).select('_id name channel').lean(),
      InvestmentFunding.find()
        .populate('custodyAccountId', 'name channel accountType')
        .populate('fundedBy', 'name email')
        .lean(),
      InvestmentReturn.find({ reversedAt: null }).lean(),
    ]);

    const returnByProject = new Map<string, { principalReturned: number; actualProfit: number; actualLoss: number }>();
    for (const r of returns as any[]) {
      const pid = String(r.projectId);
      const cur = returnByProject.get(pid) || { principalReturned: 0, actualProfit: 0, actualLoss: 0 };
      cur.principalReturned += Number(r.principalReturned || 0);
      cur.actualProfit += Number(r.actualProfit || 0);
      cur.actualLoss += Number(r.actualLoss || 0);
      returnByProject.set(pid, cur);
    }

    const explicitList = events.map((event) => {
      const obj: any = event.toObject();
      const destId = String(obj.destinationProjectId?._id || obj.destinationProjectId || '');
      const ret = returnByProject.get(destId) || { principalReturned: 0, actualProfit: 0, actualLoss: 0 };
      const destFunded = Number(obj.destinationProjectId?.totalFunded || (obj.reinvestedAmount + obj.newAccountantFunds));
      return {
        ...obj,
        totalCapitalToDestination: event.reinvestedAmount + event.newAccountantFunds,
        principalReturned: ret.principalReturned,
        actualProfit: ret.actualProfit,
        actualLoss: ret.actualLoss,
        remainingPrincipal: Math.max(0, destFunded - ret.principalReturned),
      };
    });

    const explicitDestIds = new Set(
      explicitList.map((e) => String(e.destinationProjectId?._id || e.destinationProjectId || ''))
    );

    const fundingsByProject = new Map<string, any[]>();
    for (const f of fundings as any[]) {
      const pid = String(f.projectId);
      const arr = fundingsByProject.get(pid) || [];
      arr.push(f);
      fundingsByProject.set(pid, arr);
    }

    const walletByEntity = (entity?: string) => {
      const lower = String(entity || '').toLowerCase().replace(/\.+$/, '').trim();
      return (wallets as any[]).find((w) => {
        const wPrefix = String(w.name || '').replace(/\s*partner\s*wallet/i, '').trim().toLowerCase();
        return lower && wPrefix && (lower.includes(wPrefix) || wPrefix.includes(lower));
      });
    };

    const projectById = new Map<string, any>();
    for (const proj of allProjects as any[]) {
      projectById.set(String(proj._id), {
        _id: proj._id,
        projectId: proj.projectId,
        name: proj.name,
        externalEntity: proj.externalEntity,
        status: proj.status,
      });
    }

    const derivedList: any[] = [];
    for (const p of allProjects as any[]) {
      const pid = String(p._id);
      if (explicitDestIds.has(pid)) continue;
      const pFundings = fundingsByProject.get(pid) || [];
      const walletFunding = pFundings.find((f) => f.custodyAccountId?.accountType === AccountType.EXTERNAL_WALLET);
      const isWalletReinvest =
        Number(p.walletReinvestedAmount || 0) > 0 ||
        p.fundingSource === 'WALLET_REINVEST' ||
        p.fundingSource === 'MIXED' ||
        Boolean(p.sourceProjectId) ||
        Boolean(walletFunding);
      if (!isWalletReinvest) continue;

      if (projectId && pid !== projectId && String(p.sourceProjectId?._id || p.sourceProjectId || '') !== projectId) {
        continue;
      }

      const accountantFunding = pFundings.find((f) => f.custodyAccountId?.accountType === AccountType.ACCOUNTANT_CUSTODY);
      const matchedWallet = walletFunding?.custodyAccountId || walletByEntity(p.externalEntity);
      const reinvestedAmount = Number(p.walletReinvestedAmount || walletFunding?.amount || p.totalFunded || 0);
      const newAccountantFunds = Number(p.accountantFundedAmount || accountantFunding?.amount || 0);
      const totalCapitalToDestination = Number(p.totalFunded || (reinvestedAmount + newAccountantFunds));
      const ret = returnByProject.get(pid) || { principalReturned: 0, actualProfit: 0, actualLoss: 0 };

      derivedList.push({
        _id: `derived-${pid}`,
        isDerived: true,
        sourceProjectId: p.sourceProjectId ? projectById.get(String(p.sourceProjectId)) || null : null,
        destinationProjectId: {
          _id: p._id,
          projectId: p.projectId,
          name: p.name,
          externalEntity: p.externalEntity,
          status: p.status,
          totalFunded: p.totalFunded,
        },
        walletAccountId: matchedWallet
          ? { _id: matchedWallet._id, name: matchedWallet.name, channel: matchedWallet.channel || 'WALLET' }
          : { name: `${p.externalEntity || 'Partner'} Wallet`, channel: 'WALLET' },
        newAccountantCustodyAccountId: accountantFunding?.custodyAccountId || undefined,
        reinvestedAmount,
        newAccountantFunds,
        totalCapitalToDestination,
        principalReturned: ret.principalReturned,
        actualProfit: ret.actualProfit,
        actualLoss: ret.actualLoss,
        remainingPrincipal: Math.max(0, totalCapitalToDestination - ret.principalReturned),
        date: p.startDate || p.createdAt,
        notes: p.description || `Funded via ${p.fundingSource || 'Wallet Reinvestment'}`,
        approvedBy: walletFunding?.fundedBy || accountantFunding?.fundedBy || undefined,
      });
    }

    return [...explicitList, ...derivedList].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }

  static async getReinvestmentAudit(limit = 120) {
    const wallets = await CustodyAccount.find({
      accountType: AccountType.EXTERNAL_WALLET,
      channel: CustodyChannel.WALLET,
    }).select('_id name').lean();
    const walletIds = wallets.map((w) => w._id);

    const [movements, returns, reinvestments, auditLogs] = await Promise.all([
      CustodyMovement.find({ custodyAccountId: { $in: walletIds } })
        .populate('custodyAccountId', 'name')
        .populate('performedBy', 'name email')
        .sort({ date: -1, createdAt: -1 })
        .limit(limit)
        .lean(),
      InvestmentReturn.find({ reversedAt: null })
        .populate('projectId', 'projectId name externalEntity')
        .populate('destinationCustodyAccountId', 'name accountType')
        .populate('recordedBy', 'name email')
        .sort({ maturityDate: -1, createdAt: -1 })
        .limit(limit)
        .lean(),
      this.getReinvestmentChains(),
      AuditLog.find({
        action: {
          $in: [
            'EXECUTE_WALLET_REINVESTMENT',
            'LIQUIDATE_PROJECT_WALLET',
            'REINVEST_PROCEEDS',
          ],
        },
      })
        .populate('performedBy', 'name email')
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
    ]);

    const events: Array<{
      id: string;
      date: string;
      eventType: 'RETURN_TO_WALLET' | 'WALLET_REINVESTMENT' | 'WALLET_LIQUIDATION' | 'WALLET_MOVEMENT' | 'AUDIT_LOG';
      walletName: string;
      projectLabel: string;
      amount: number;
      principal: number;
      profit: number;
      loss: number;
      performedBy: string;
      description: string;
    }> = [];

    for (const r of returns as any[]) {
      events.push({
        id: `ret-${r._id}`,
        date: r.maturityDate || r.createdAt,
        eventType: 'RETURN_TO_WALLET',
        walletName: r.destinationCustodyAccountId?.name || (r.projectId?.externalEntity ? `${r.projectId.externalEntity} Wallet` : 'Custody'),
        projectLabel: r.projectId ? `${r.projectId.projectId} · ${r.projectId.name}` : '—',
        amount: Number(r.totalReturn || 0),
        principal: Number(r.principalReturned || 0),
        profit: Number(r.actualProfit || 0),
        loss: Number(r.actualLoss || 0),
        performedBy: r.recordedBy?.name || 'System',
        description: r.notes || `Return settled (${r.destinationType || 'CUSTODY'})`,
      });
    }

    for (const c of reinvestments as any[]) {
      events.push({
        id: `chain-${c._id}`,
        date: c.date,
        eventType: 'WALLET_REINVESTMENT',
        walletName: c.walletAccountId?.name || 'Partner Wallet',
        projectLabel: c.destinationProjectId ? `${c.destinationProjectId.projectId} · ${c.destinationProjectId.name}` : '—',
        amount: Number(c.totalCapitalToDestination || c.reinvestedAmount || 0),
        principal: Number(c.reinvestedAmount || 0),
        profit: Number(c.actualProfit || 0),
        loss: Number(c.actualLoss || 0),
        performedBy: c.approvedBy?.name || 'System',
        description: c.notes || 'Reinvested proceeds into destination project',
      });
    }

    for (const m of movements as any[]) {
      if (m.sourceType === MovementSourceType.INTERNAL_TRANSFER && m.movementType === MovementType.OUT) {
        events.push({
          id: `mov-${m._id}`,
          date: m.date || m.createdAt,
          eventType: 'WALLET_LIQUIDATION',
          walletName: m.custodyAccountId?.name || 'Partner Wallet',
          projectLabel: 'Accountant Custody',
          amount: Number(m.amount || 0),
          principal: Number(m.amount || 0),
          profit: 0,
          loss: 0,
          performedBy: m.performedBy?.name || 'System',
          description: m.description || 'Liquidated wallet funds to accountant custody',
        });
      }
    }

    for (const log of auditLogs as any[]) {
      events.push({
        id: `audit-${log._id}`,
        date: log.createdAt,
        eventType: 'AUDIT_LOG',
        walletName: 'Audit Trail',
        projectLabel: log.entityName || 'Reinvestment',
        amount: Number(log.afterState?.totalFunded || log.afterState?.amount || 0),
        principal: Number(log.afterState?.walletAmount || 0),
        profit: 0,
        loss: 0,
        performedBy: log.performedBy?.name || 'System',
        description: log.reason || log.action,
      });
    }

    return events
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, limit);
  }

  static async getWalletToProjectLineage(walletId?: string) {
    const returnFilter: Record<string, unknown> = walletId
      ? { destinationCustodyAccountId: walletId }
      : { destinationType: { $in: ['PROJECT_WALLET', 'EXTERNAL_WALLET'] } };
    const [returns, reinvestmentChains] = await Promise.all([
      InvestmentReturn.find({ ...returnFilter, reversedAt: null })
        .populate('projectId', 'projectId name')
        .populate('destinationCustodyAccountId', 'name channel')
        .sort({ maturityDate: -1 }),
      this.getReinvestmentChains(),
    ]);
    return {
      walletReturns: returns.map((item: any) => ({ id: item._id, project: item.projectId, wallet: item.destinationCustodyAccountId, date: item.maturityDate, principal: item.principalReturned, profit: item.actualProfit, loss: item.actualLoss, total: item.totalReturn })),
      reinvestmentChains: reinvestmentChains.filter((chain: any) => !walletId || String(chain.walletAccountId?._id || chain.walletAccountId) === walletId),
    };
  }

  static async getReinvestmentStats() {
    const [wallets, chains, projects, returns] = await Promise.all([
      this.getProjectWallets(),
      this.getReinvestmentChains(),
      InvestmentProject.find().select('totalFunded walletReinvestedAmount accountantFundedAmount status').lean(),
      InvestmentReturn.find({ reversedAt: null }).select('projectId principalReturned actualProfit actualLoss').lean(),
    ]);

    const returnedByProject = new Map<string, number>();
    let totalPrincipalReturned = 0;
    let totalProfitRealized = 0;
    let totalLossRealized = 0;
    for (const r of returns as any[]) {
      const pid = String(r.projectId);
      const pr = Number(r.principalReturned || 0);
      returnedByProject.set(pid, (returnedByProject.get(pid) || 0) + pr);
      totalPrincipalReturned += pr;
      totalProfitRealized += Number(r.actualProfit || 0);
      totalLossRealized += Number(r.actualLoss || 0);
    }

    let totalInvestedPrincipal = 0;
    let totalAccountantFunded = 0;
    let totalWalletReinvestedProjects = 0;
    let totalActivePrincipal = 0;
    let reinvestedProjectsCount = 0;
    for (const p of projects as any[]) {
      const funded = Number(p.totalFunded || 0);
      const walletAmt = Number(p.walletReinvestedAmount || 0);
      const accAmt = Number(p.accountantFundedAmount || 0);
      totalInvestedPrincipal += funded;
      totalAccountantFunded += accAmt;
      totalWalletReinvestedProjects += walletAmt;
      if (walletAmt > 0) reinvestedProjectsCount++;
      if (!['CLOSED', 'DEFAULTED'].includes(String(p.status))) {
        totalActivePrincipal += Math.max(0, funded - (returnedByProject.get(String(p._id)) || 0));
      }
    }

    const totalReinvestedLedger = wallets.reduce((sum, wallet) => sum + wallet.totalReinvested, 0);

    return {
      totalWalletHoldings: wallets.reduce((sum, wallet) => sum + wallet.derivedBalance, 0),
      totalReinvestedProceeds: Math.max(totalReinvestedLedger, totalWalletReinvestedProjects),
      totalLiquidatedToAccountants: wallets.reduce((sum, wallet) => sum + wallet.totalLiquidated, 0),
      activeReinvestmentChains: chains.length,
      totalWallets: wallets.length,
      totalReinvestmentEvents: chains.length,
      totalInvestedPrincipal,
      totalAccountantFunded,
      totalPrincipalReturned,
      totalActivePrincipal,
      totalProfitRealized,
      totalLossRealized,
      netRealizedProfit: totalProfitRealized - totalLossRealized,
      totalProjectsCount: projects.length,
      reinvestedProjectsCount: Math.max(reinvestedProjectsCount, chains.length),
    };
  }

  static async getAccountantImpactSummary() {
    const [accountantAccounts, walletAccounts, projects, fundings, returns] = await Promise.all([
      CustodyAccount.find({ accountType: AccountType.ACCOUNTANT_CUSTODY, isActive: true })
        .populate('holderId', 'name email accountantType')
        .sort({ name: 1 })
        .lean(),
      CustodyAccount.find({ accountType: AccountType.EXTERNAL_WALLET }).select('_id name').lean(),
      InvestmentProject.find().sort({ startDate: -1, createdAt: -1 }).lean(),
      InvestmentFunding.find()
        .populate({
          path: 'custodyAccountId',
          select: 'name channel accountType holderId',
          populate: { path: 'holderId', select: 'name accountantType' },
        })
        .sort({ date: -1 })
        .lean(),
      InvestmentReturn.find({ reversedAt: null })
        .populate({
          path: 'destinationCustodyAccountId',
          select: 'name channel accountType holderId',
          populate: { path: 'holderId', select: 'name accountantType' },
        })
        .sort({ maturityDate: -1 })
        .lean(),
    ]);

    const walletIds = walletAccounts.map((w) => w._id);
    const accIds = accountantAccounts.map((a) => a._id);

    const [accMovements, walletLiquidations] = await Promise.all([
      CustodyMovement.find({
        custodyAccountId: { $in: accIds },
        sourceType: { $in: [MovementSourceType.INVESTMENT_FUNDING, MovementSourceType.INVESTMENT_RETURN, MovementSourceType.INTERNAL_TRANSFER] },
      }).lean(),
      CustodyMovement.find({
        custodyAccountId: { $in: walletIds },
        movementType: MovementType.OUT,
        sourceType: MovementSourceType.INTERNAL_TRANSFER,
      }).lean(),
    ]);

    const walletTransferRefs = new Set(
      (walletLiquidations as any[]).map((m) => String(m.sourceRefId || '')).filter(Boolean)
    );

    const accountsSummary = await Promise.all(
      (accountantAccounts as any[]).map(async (acc) => {
        const bal = await CustodyService.getDerivedAccountBalance(acc._id);
        const accIdStr = String(acc._id);
        let investedOut = 0;
        let returnsIn = 0;
        let liquidatedIn = 0;

        for (const m of accMovements as any[]) {
          if (String(m.custodyAccountId) !== accIdStr) continue;
          const amt = Number(m.amount || 0);
          if (m.sourceType === MovementSourceType.INVESTMENT_FUNDING && m.movementType === MovementType.OUT) {
            investedOut += amt;
          } else if (m.sourceType === MovementSourceType.INVESTMENT_RETURN && m.movementType === MovementType.IN) {
            returnsIn += amt;
          } else if (
            m.sourceType === MovementSourceType.INTERNAL_TRANSFER &&
            m.movementType === MovementType.IN &&
            (walletTransferRefs.has(String(m.sourceRefId || '')) || /wallet|liquidation/i.test(String(m.description || '')))
          ) {
            liquidatedIn += amt;
          }
        }

        const netImpact = returnsIn + liquidatedIn - investedOut;
        return {
          accountId: accIdStr,
          accountName: acc.name,
          channel: acc.channel,
          accountantName: acc.holderId?.name || acc.name,
          accountantType: acc.holderId?.accountantType || 'PRIMARY',
          currentBalance: bal.currentBalance,
          investedOut,
          returnsIn,
          liquidatedIn,
          netImpact,
        };
      })
    );

    const accountantGroupMap = new Map<string, {
      accountantName: string;
      accountantType: string;
      currentBalance: number;
      investedOut: number;
      returnsIn: number;
      liquidatedIn: number;
      netImpact: number;
      accountsCount: number;
    }>();

    for (const a of accountsSummary) {
      const cur = accountantGroupMap.get(a.accountantName) || {
        accountantName: a.accountantName,
        accountantType: a.accountantType,
        currentBalance: 0,
        investedOut: 0,
        returnsIn: 0,
        liquidatedIn: 0,
        netImpact: 0,
        accountsCount: 0,
      };
      cur.currentBalance += a.currentBalance;
      cur.investedOut += a.investedOut;
      cur.returnsIn += a.returnsIn;
      cur.liquidatedIn += a.liquidatedIn;
      cur.netImpact += a.netImpact;
      cur.accountsCount += 1;
      accountantGroupMap.set(a.accountantName, cur);
    }

    const fundingsByProject = new Map<string, any[]>();
    for (const f of fundings as any[]) {
      const pid = String(f.projectId);
      const list = fundingsByProject.get(pid) || [];
      list.push({
        accountName: f.custodyAccountId?.name || 'Unknown Account',
        accountantName: f.custodyAccountId?.holderId?.name || f.custodyAccountId?.name || 'Wallet',
        accountType: f.custodyAccountId?.accountType || 'ACCOUNTANT_CUSTODY',
        channel: f.custodyAccountId?.channel || '',
        amount: Number(f.amount || 0),
        date: f.date,
      });
      fundingsByProject.set(pid, list);
    }

    const returnsByProject = new Map<string, any[]>();
    for (const r of returns as any[]) {
      const pid = String(r.projectId);
      const list = returnsByProject.get(pid) || [];
      list.push({
        accountName: r.destinationCustodyAccountId?.name || r.destinationType || 'Wallet',
        accountantName: r.destinationCustodyAccountId?.holderId?.name || r.destinationCustodyAccountId?.name || 'External Wallet',
        accountType: r.destinationCustodyAccountId?.accountType || r.destinationType || 'EXTERNAL_WALLET',
        principalReturned: Number(r.principalReturned || 0),
        actualProfit: Number(r.actualProfit || 0),
        actualLoss: Number(r.actualLoss || 0),
        totalReturn: Number(r.totalReturn || 0),
        date: r.maturityDate || r.createdAt,
      });
      returnsByProject.set(pid, list);
    }

    const projectFlows = (projects as any[]).map((p) => {
      const pid = String(p._id);
      const pFundings = fundingsByProject.get(pid) || [];
      const pReturns = returnsByProject.get(pid) || [];
      const principalReturned = pReturns.reduce((s, r) => s + r.principalReturned, 0);
      const actualProfit = pReturns.reduce((s, r) => s + r.actualProfit, 0);
      const actualLoss = pReturns.reduce((s, r) => s + r.actualLoss, 0);
      const totalFunded = Number(p.totalFunded || 0);
      return {
        _id: pid,
        projectId: p.projectId,
        name: p.name,
        status: p.status,
        externalEntity: p.externalEntity || '',
        totalFunded,
        accountantFundedAmount: Number(p.accountantFundedAmount || 0),
        walletReinvestedAmount: Number(p.walletReinvestedAmount || 0),
        principalReturned,
        actualProfit,
        actualLoss,
        remainingPrincipal: Math.max(0, totalFunded - principalReturned),
        fundings: pFundings,
        returns: pReturns,
      };
    });

    return {
      accountants: Array.from(accountantGroupMap.values()),
      accounts: accountsSummary,
      projectFlows,
    };
  }

  private static async requireWallet(walletId: string) {
    const wallet = await CustodyAccount.findById(walletId);
    if (!wallet || !wallet.isActive) {
      throw createError('An active custody or wallet account is required', 404);
    }
    return wallet;
  }
}
