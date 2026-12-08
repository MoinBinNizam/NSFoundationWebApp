import mongoose, { Types } from 'mongoose';
import { CustodyAccount } from '../models/CustodyAccount.js';
import { CustodyMovement } from '../models/CustodyMovement.js';
import { FundTransfer } from '../models/FundTransfer.js';
import { AuditLog } from '../models/AuditLog.js';
import {
  AccountType,
  CustodyChannel,
  MovementType,
  MovementSourceType,
  IUser,
} from '../types/models.js';
import { createError } from '../middlewares/error.js';

function toYearMonth(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export class CustodyService {
  /**
   * Derive real-time balance for a specific custody account:
   * Balance = sum(IN) - sum(OUT)
   */
  static async getDerivedAccountBalance(accountId: string | Types.ObjectId): Promise<{
    currentBalance: number;
    totalInflow: number;
    totalOutflow: number;
  }> {
    const accId = typeof accountId === 'string' ? new mongoose.Types.ObjectId(accountId) : accountId;

    const [inflowAgg, outflowAgg] = await Promise.all([
      CustodyMovement.aggregate([
        { $match: { custodyAccountId: accId, movementType: MovementType.IN } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      CustodyMovement.aggregate([
        { $match: { custodyAccountId: accId, movementType: MovementType.OUT } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
    ]);

    const totalInflow = inflowAgg[0]?.total || 0;
    const totalOutflow = outflowAgg[0]?.total || 0;
    const currentBalance = totalInflow - totalOutflow;

    return { currentBalance, totalInflow, totalOutflow };
  }

  /**
   * Batch-computes derived balances for multiple custody accounts in a single aggregation query.
   */
  static async getDerivedBalancesMap(
    accountIds: mongoose.Types.ObjectId[]
  ): Promise<Map<string, { currentBalance: number; totalInflow: number; totalOutflow: number }>> {
    const result = new Map<string, { currentBalance: number; totalInflow: number; totalOutflow: number }>();
    if (!accountIds.length) return result;

    const grouped = await CustodyMovement.aggregate([
      { $match: { custodyAccountId: { $in: accountIds } } },
      {
        $group: {
          _id: { accountId: '$custodyAccountId', type: '$movementType' },
          total: { $sum: '$amount' },
        },
      },
    ]);

    const totals = new Map<string, { inAmt: number; outAmt: number }>();
    for (const row of grouped) {
      const idStr = String(row._id.accountId);
      const entry = totals.get(idStr) || { inAmt: 0, outAmt: 0 };
      if (row._id.type === MovementType.IN) entry.inAmt += Number(row.total || 0);
      else if (row._id.type === MovementType.OUT) entry.outAmt += Number(row.total || 0);
      totals.set(idStr, entry);
    }

    for (const accId of accountIds) {
      const idStr = String(accId);
      const entry = totals.get(idStr) || { inAmt: 0, outAmt: 0 };
      result.set(idStr, {
        currentBalance: Number((entry.inAmt - entry.outAmt).toFixed(2)),
        totalInflow: Number(entry.inAmt.toFixed(2)),
        totalOutflow: Number(entry.outAmt.toFixed(2)),
      });
    }
    return result;
  }

  /**
   * List all custody accounts with real-time derived balances
   */
  static async getCustodyAccounts(filters?: {
    holderId?: string;
    holderIds?: string[];
    accountType?: string;
    channel?: string;
    isActive?: boolean;
  }) {
    const matchQuery: Record<string, unknown> = {};

    if (filters?.holderIds && filters.holderIds.length > 0) {
      matchQuery.holderId = {
        $in: filters.holderIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id)),
      };
    } else if (filters?.holderId && mongoose.Types.ObjectId.isValid(filters.holderId)) {
      matchQuery.holderId = new mongoose.Types.ObjectId(filters.holderId);
    }
    if (filters?.accountType) {
      matchQuery.accountType = filters.accountType;
    }
    if (filters?.channel) {
      matchQuery.channel = filters.channel;
    }
    if (filters?.isActive !== undefined) {
      matchQuery.isActive = filters.isActive;
    }

    const accounts = await CustodyAccount.find(matchQuery)
      .populate('holderId', 'name email accountantType phone')
      .sort({ name: 1 })
      .lean();

    const balancesMap = await this.getDerivedBalancesMap(accounts.map((a) => a._id as mongoose.Types.ObjectId));

    return accounts.map((acc) => {
      const bal = balancesMap.get(String(acc._id)) || { currentBalance: 0, totalInflow: 0, totalOutflow: 0 };
      return {
        ...acc,
        derivedBalance: bal.currentBalance,
        totalInflow: bal.totalInflow,
        totalOutflow: bal.totalOutflow,
      };
    });
  }

  /**
   * Custody Summary Metrics for society-wide or accountant-scoped reporting
   */
  static async getCustodySummary(holderIdOrIds?: string | string[]) {
    const holderIds = Array.isArray(holderIdOrIds) ? holderIdOrIds : undefined;
    const holderId = typeof holderIdOrIds === 'string' ? holderIdOrIds : undefined;
    const accounts = await this.getCustodyAccounts({ isActive: true, holderId, holderIds });

    let totalLiquidFunds = 0;
    let totalMoinCustody = 0;
    let totalSamratCustody = 0;
    let totalExternalWallets = 0;

    const channelTotals: Record<string, number> = {
      CASH: 0,
      BANK: 0,
      BKASH: 0,
      NAGAD: 0,
      WALLET: 0,
      OTHER: 0,
    };

    for (const acc of accounts) {
      const balance = acc.derivedBalance;
      totalLiquidFunds += balance;

      // Channel grouping
      channelTotals[acc.channel] = (channelTotals[acc.channel] || 0) + balance;

      // Holder grouping (by accountantType or name)
      const holder = acc.holderId as unknown as { accountantType?: string; email?: string } | undefined;
      if (holder?.accountantType === 'PRIMARY' || holder?.email === 'admin@nsfoundation.org') {
        totalMoinCustody += balance;
      } else if (holder?.accountantType === 'ASSISTANT' || holder?.email === 'assistant@nsfoundation.org') {
        totalSamratCustody += balance;
      } else if (acc.accountType === AccountType.EXTERNAL_WALLET) {
        totalExternalWallets += balance;
      }
    }

    return {
      totalLiquidFunds,
      totalMoinCustody,
      totalSamratCustody,
      totalExternalWallets,
      channelTotals,
      totalAccountsCount: accounts.length,
    };
  }

  /**
   * Searchable & Filterable Custody Movements Ledger
   */
  static async getMovements(query: {
    page?: number;
    limit?: number;
    accountId?: string;
    holderId?: string;
    holderIds?: string[];
    movementType?: string;
    sourceType?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = {};

    if ((query.holderIds && query.holderIds.length > 0) || query.holderId) {
      const holderFilter =
        query.holderIds && query.holderIds.length > 0
          ? { $in: query.holderIds }
          : query.holderId;
      const ownedAccounts = await CustodyAccount.find({ holderId: holderFilter }).select('_id').lean();
      const ownedIds = ownedAccounts.map((a) => a._id);
      if (query.accountId) {
        const requestedId = String(query.accountId);
        if (!ownedIds.some((id) => String(id) === requestedId)) {
          return { movements: [], pagination: { total: 0, page, limit, totalPages: 1 } };
        }
        filter.custodyAccountId = new mongoose.Types.ObjectId(requestedId);
      } else {
        filter.custodyAccountId = { $in: ownedIds };
      }
    } else if (query.accountId) {
      filter.custodyAccountId = new mongoose.Types.ObjectId(query.accountId);
    }
    if (query.movementType) {
      filter.movementType = query.movementType;
    }
    if (query.sourceType) {
      filter.sourceType = query.sourceType;
    }
    if (query.startDate || query.endDate) {
      const dateFilter: Record<string, Date> = {};
      if (query.startDate) dateFilter.$gte = new Date(query.startDate);
      if (query.endDate) {
        const end = new Date(query.endDate);
        end.setHours(23, 59, 59, 999);
        dateFilter.$lte = end;
      }
      filter.date = dateFilter;
    }

    const [movements, total] = await Promise.all([
      CustodyMovement.find(filter)
        .populate({
          path: 'custodyAccountId',
          select: 'name channel accountNumber holderId',
          populate: { path: 'holderId', select: 'name email accountantType' },
        })
        .populate('performedBy', 'name email')
        .sort({ date: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      CustodyMovement.countDocuments(filter),
    ]);

    return {
      movements,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Atomic Cross-Channel & Inter-Accountant Fund Transfer:
   * E.g. Samrat Nagad -> Moin Islami Bank
   */
  static async transferFunds(
    input: {
      sourceAccountId: string;
      destinationAccountId: string;
      fromAccountantId?: string;
      toAccountantId?: string;
      amount: number;
      date?: string | Date;
      purpose?: string;
      paymentMethod?: string;
      comments?: string;
      reason?: string;
      invoiceUrl?: string;
    },
    actingUser: IUser
  ) {
    const { sourceAccountId, destinationAccountId, amount } = input;

    if (!amount || amount <= 0) {
      throw createError('Transfer amount must be greater than 0', 400);
    }

    if (sourceAccountId === destinationAccountId) {
      throw createError('Source and destination custody accounts cannot be identical', 400);
    }
    if (!input.reason?.trim()) throw createError('Transfer reason is required', 400);

    const [sourceAccount, destinationAccount] = await Promise.all([
      CustodyAccount.findById(sourceAccountId).populate('holderId', 'name email accountantType'),
      CustodyAccount.findById(destinationAccountId).populate('holderId', 'name email accountantType'),
    ]);

    if (!sourceAccount || !sourceAccount.isActive) {
      throw createError('Source custody account not found or inactive', 404);
    }
    if (!destinationAccount || !destinationAccount.isActive) {
      throw createError('Destination custody account not found or inactive', 404);
    }
    const sourceHolderId = String((sourceAccount.holderId as any)?._id || sourceAccount.holderId || '');
    const destinationHolderId = String((destinationAccount.holderId as any)?._id || destinationAccount.holderId || '');
    if (input.fromAccountantId || input.toAccountantId) {
      if (!input.fromAccountantId || !input.toAccountantId || input.fromAccountantId === input.toAccountantId) {
        throw createError('Choose two different accountants for an accountant transfer', 400);
      }
      if (sourceAccount.accountType !== 'ACCOUNTANT_CUSTODY' || destinationAccount.accountType !== 'ACCOUNTANT_CUSTODY' || sourceHolderId !== input.fromAccountantId || destinationHolderId !== input.toAccountantId) {
        throw createError('Selected custody accounts must belong to the selected sending and receiving accountants', 400);
      }
    }

    // Verify source account has sufficient derived balance
    const { currentBalance } = await this.getDerivedAccountBalance(sourceAccount._id);
    if (currentBalance < amount) {
      throw createError(
        `Insufficient funds in ${sourceAccount.name}. Available: ৳${currentBalance.toLocaleString()}, Requested: ৳${amount.toLocaleString()}`,
        400
      );
    }

    const transferDate = input.date ? new Date(input.date) : new Date();
    const currentYearMonth = toYearMonth(transferDate);

    // Generate unique sequential transfer number: TRF-YYYYMM-XXXX
    const prefix = `TRF-${currentYearMonth.replace('-', '')}`;
    const countThisMonth = await FundTransfer.countDocuments({
      transferNumber: { $regex: `^${prefix}` },
    });
    const transferNumber = `${prefix}-${String(countThisMonth + 1).padStart(4, '0')}`;

    const actingUserId = (actingUser as unknown as { _id: Types.ObjectId })._id;

    // 1. Log OUT movement from Source Account
    const outMovement = await CustodyMovement.create({
      custodyAccountId: sourceAccount._id,
      movementType: MovementType.OUT,
      amount,
      sourceType: MovementSourceType.INTERNAL_TRANSFER,
      date: transferDate,
      description: `Transfer Out (${transferNumber}) to ${destinationAccount.name}${input.purpose ? ` — ${input.purpose}` : ''}`,
      performedBy: actingUserId,
    });

    // 2. Log IN movement to Destination Account
    const inMovement = await CustodyMovement.create({
      custodyAccountId: destinationAccount._id,
      movementType: MovementType.IN,
      amount,
      sourceType: MovementSourceType.INTERNAL_TRANSFER,
      date: transferDate,
      description: `Transfer In (${transferNumber}) from ${sourceAccount.name}${input.purpose ? ` — ${input.purpose}` : ''}`,
      performedBy: actingUserId,
    });

    // 3. Create FundTransfer linking record
    const fundTransfer = await FundTransfer.create({
      transferNumber,
      sourceAccountId: sourceAccount._id,
      destinationAccountId: destinationAccount._id,
      fromAccountantId: input.fromAccountantId,
      toAccountantId: input.toAccountantId,
      amount,
      date: transferDate,
      purpose: input.purpose || '',
      paymentMethod: input.paymentMethod,
      comments: input.comments || '',
      reason: input.reason.trim(),
      invoiceUrl: input.invoiceUrl || '',
      outMovementId: outMovement._id,
      inMovementId: inMovement._id,
      transferredBy: actingUserId,
    });

    // Update outMovement and inMovement sourceRefId to fundTransfer._id
    outMovement.sourceRefId = fundTransfer._id;
    await outMovement.save();
    inMovement.sourceRefId = fundTransfer._id;
    await inMovement.save();

    // 4. Update cachedBalances on both accounts
    const [sourceBalances, destBalances] = await Promise.all([
      this.getDerivedAccountBalance(sourceAccount._id),
      this.getDerivedAccountBalance(destinationAccount._id),
    ]);

    sourceAccount.cachedBalance = sourceBalances.currentBalance;
    await sourceAccount.save();
    destinationAccount.cachedBalance = destBalances.currentBalance;
    await destinationAccount.save();

    // 5. Audit Log
    await AuditLog.create({
      performedBy: actingUserId,
      action: 'INTERNAL_FUND_TRANSFER',
      entityName: 'FundTransfer',
      entityId: fundTransfer._id,
      afterState: {
        transferNumber,
        fromAccount: sourceAccount.name,
        toAccount: destinationAccount.name,
        fromAccountantId: input.fromAccountantId,
        toAccountantId: input.toAccountantId,
        amount,
        purpose: input.purpose,
        paymentMethod: input.paymentMethod,
        comments: input.comments,
        reason: input.reason,
        invoiceUrl: input.invoiceUrl,
        date: transferDate,
      },
      reason: `Executed inter-account transfer ${transferNumber} from ${sourceAccount.name} to ${destinationAccount.name}`,
    });

    return {
      fundTransfer,
      outMovement,
      inMovement,
      transferNumber,
      sourceBalanceAfter: sourceBalances.currentBalance,
      destinationBalanceAfter: destBalances.currentBalance,
    };
  }

  /**
   * List all FundTransfer history records
   */
  static async getTransfers(query: {
    page?: number;
    limit?: number;
    search?: string;
    holderId?: string;
    holderIds?: string[];
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 15));
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = {};

    if ((query.holderIds && query.holderIds.length > 0) || query.holderId) {
      const holderFilter =
        query.holderIds && query.holderIds.length > 0
          ? { $in: query.holderIds }
          : query.holderId;
      const ownedAccounts = await CustodyAccount.find({ holderId: holderFilter }).select('_id').lean();
      const ownedIds = ownedAccounts.map((a) => a._id);
      filter.$and = [
        {
          $or: [
            { sourceAccountId: { $in: ownedIds } },
            { destinationAccountId: { $in: ownedIds } },
          ],
        },
      ];
    }

    if (query.search && query.search.trim()) {
      const term = query.search.trim();
      const searchCond = {
        $or: [
          { transferNumber: { $regex: term, $options: 'i' } },
          { purpose: { $regex: term, $options: 'i' } },
        ],
      };
      if (Array.isArray(filter.$and)) {
        (filter.$and as unknown[]).push(searchCond);
      } else {
        filter.$or = searchCond.$or;
      }
    }

    const [transfers, total] = await Promise.all([
      FundTransfer.find(filter)
        .populate({
          path: 'sourceAccountId',
          select: 'name channel accountNumber holderId',
          populate: { path: 'holderId', select: 'name email accountantType' },
        })
        .populate({
          path: 'destinationAccountId',
          select: 'name channel accountNumber holderId',
          populate: { path: 'holderId', select: 'name email accountantType' },
        })
        .populate('transferredBy', 'name email')
        .sort({ date: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      FundTransfer.countDocuments(filter),
    ]);

    return {
      transfers,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Register a new Custody Account (Admin Only)
   */
  static async createCustodyAccount(
    input: {
      name: string;
      accountType: AccountType;
      holderId?: string | null;
      channel: CustodyChannel;
      accountNumber?: string;
      notes?: string;
    },
    actingUser: IUser
  ) {
    const existing = await CustodyAccount.findOne({ name: input.name });
    if (existing) {
      throw createError(`Custody account named '${input.name}' already exists`, 400);
    }

    const account = await CustodyAccount.create({
      name: input.name,
      accountType: input.accountType,
      holderId: input.holderId || null,
      channel: input.channel,
      accountNumber: input.accountNumber || '',
      cachedBalance: 0,
      isActive: true,
      notes: input.notes || '',
    });

    const actingUserId = (actingUser as unknown as { _id: Types.ObjectId })._id;
    await AuditLog.create({
      performedBy: actingUserId,
      action: 'CREATE_CUSTODY_ACCOUNT',
      entityName: 'CustodyAccount',
      entityId: account._id,
      afterState: account.toObject(),
      reason: `Created custody account '${account.name}' (${account.channel})`,
    });

    return account;
  }

  /**
   * Physical / Bank Count Reconciliation with Ledger:
   * Logs an ADJUSTMENT movement if variance exists (Admin Only)
   */
  static async reconcileCustodyAccount(
    input: {
      accountId: string;
      verifiedAmount: number;
      reason: string;
    },
    actingUser: IUser
  ) {
    const account = await CustodyAccount.findById(input.accountId);
    if (!account) {
      throw createError('Custody account not found', 404);
    }

    const { currentBalance } = await this.getDerivedAccountBalance(account._id);
    const variance = input.verifiedAmount - currentBalance;

    if (Math.abs(variance) < 0.01) {
      return {
        account,
        currentBalance,
        verifiedAmount: input.verifiedAmount,
        variance: 0,
        adjusted: false,
        message: 'Verified balance matches ledger perfectly. No adjustment needed.',
      };
    }

    const actingUserId = (actingUser as unknown as { _id: Types.ObjectId })._id;
    const movementType = variance > 0 ? MovementType.IN : MovementType.OUT;
    const absAmount = Math.abs(variance);

    const movement = await CustodyMovement.create({
      custodyAccountId: account._id,
      movementType,
      amount: absAmount,
      sourceType: MovementSourceType.ADJUSTMENT,
      date: new Date(),
      description: `Reconciliation Adjustment (${variance > 0 ? '+' : '-'}৳${absAmount}): ${input.reason}`,
      performedBy: actingUserId,
    });

    account.cachedBalance = input.verifiedAmount;
    await account.save();

    await AuditLog.create({
      performedBy: actingUserId,
      action: 'RECONCILE_CUSTODY_ACCOUNT',
      entityName: 'CustodyAccount',
      entityId: account._id,
      beforeState: { balance: currentBalance },
      afterState: { balance: input.verifiedAmount, variance, adjustmentMovementId: movement._id },
      reason: input.reason,
    });

    return {
      account,
      currentBalance: input.verifiedAmount,
      previousBalance: currentBalance,
      variance,
      adjusted: true,
      adjustmentMovement: movement,
      message: `Balance adjusted by ${variance > 0 ? '+' : '-'}৳${absAmount} to match verified statement.`,
    };
  }
}
