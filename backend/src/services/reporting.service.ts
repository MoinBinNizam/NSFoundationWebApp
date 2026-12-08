import { Types } from 'mongoose';
import { AuditLog } from '../models/AuditLog.js';
import { Expense } from '../models/Expense.js';
import { MonthlyLedger } from '../models/MonthlyLedger.js';
import { Payment } from '../models/Payment.js';
import { Member } from '../models/Member.js';
import { CustodyMovement } from '../models/CustodyMovement.js';
import { InvestmentProject } from '../models/InvestmentProject.js';
import { InvestmentReturn } from '../models/InvestmentReturn.js';
import { ShareHistory } from '../models/ShareHistory.js';
import { MemberYearAccount } from '../models/MemberYearAccount.js';
import { MemberExitSettlement } from '../models/MemberExitSettlement.js';
import { CustodyService } from './custody.service.js';
import { InvestmentService } from './investment.service.js';
import { IUser, UserRole, AccountantType, PaymentStatus, CustodyChannel } from '../types/models.js';
import { getScopedAccountantHolderIds, isScopedAccountant } from '../middlewares/auth.js';
import { createError } from '../middlewares/error.js';

export type ReportType = 'collection' | 'custody' | 'investments' | 'expenses' | 'dues' | 'audit2024';
export const reportTypes: ReportType[] = ['collection', 'custody', 'investments', 'expenses', 'dues', 'audit2024'];

const isAdmin = (user: IUser) => user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
export const canAccessInvestments = (user: IUser) => isAdmin(user) || user.accountantType === AccountantType.PRIMARY;
const objectId = (user: IUser) => (user as unknown as { _id: Types.ObjectId })._id;
const dates = (query: Record<string, unknown>, field: string) => {
  const date: Record<string, Date> = {};
  if (query.startDate) date.$gte = new Date(String(query.startDate));
  if (query.endDate) { const end = new Date(String(query.endDate)); end.setHours(23, 59, 59, 999); date.$lte = end; }
  return Object.keys(date).length ? { [field]: date } : {};
};
const currentMonth = () => new Date().toISOString().slice(0, 7);
const getLatestSystemMonth = async () => {
  const latestPayment = await Payment.findOne({ status: { $ne: PaymentStatus.CANCELLED } }).sort({ paymentDate: -1 }).select('paymentDate').lean();
  return latestPayment ? new Date(latestPayment.paymentDate).toISOString().slice(0, 7) : currentMonth();
};
const monthRange = (query: Record<string, unknown>, latestMonth: string) => {
  const end = query.endDate ? new Date(String(query.endDate)) : (() => {
    const [y, m] = latestMonth.split('-').map(Number);
    return new Date(y, m - 1, 1);
  })();
  // Historical dashboard reporting starts when the society's recorded
  // financial history starts. A caller may still narrow the period explicitly.
  const start = query.startDate ? new Date(String(query.startDate)) : new Date(2024, 0, 1);
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const last = new Date(end.getFullYear(), end.getMonth(), 1);
  const months: string[] = [];
  while (cursor <= last && months.length < 120) {
    months.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
};
const monthBounds = (month: string) => {
  const [year, monthNumber] = month.split('-').map(Number);
  return {
    start: new Date(year, monthNumber - 1, 1),
    end: new Date(year, monthNumber, 0, 23, 59, 59, 999),
  };
};
const percentageChange = (current: number, previous: number) => previous === 0 ? null : ((current - previous) / Math.abs(previous)) * 100;
const activityPageSize = 10;
const mapActivity = (item: any) => ({ id: item._id, action: item.action, entityName: item.entityName, reason: item.reason, createdAt: item.createdAt, performedBy: item.performedBy?.name || 'System' });
const paginate = <T>(rows: T[], query: Record<string, unknown>) => {
  const page = Math.max(1, Number(query.page) || 1); const limit = Math.max(1, Math.min(100, Number(query.limit) || 10));
  const search = String(query.search || '').trim().toLowerCase();
  const filtered = search ? rows.filter((row) => JSON.stringify(row).toLowerCase().includes(search)) : rows;
  const sortBy = String(query.sortBy || 'date'); const direction = String(query.sortDirection).toLowerCase() === 'asc' ? 1 : -1;
  filtered.sort((a: any, b: any) => { const av = a[sortBy] ?? ''; const bv = b[sortBy] ?? ''; return (typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv))) * direction; });
  return { rows: filtered.slice((page - 1) * limit, page * limit), pagination: { total: filtered.length, page, limit, totalPages: Math.max(1, Math.ceil(filtered.length / limit)) } };
};

export class ReportingService {
  static async getDashboard(query: Record<string, unknown>, user: IUser) {
    const latestSysMonth = await getLatestSystemMonth();
    const scoped = !isAdmin(user);
    const userId = objectId(user);
    const scopedHolderIds = scoped && isScopedAccountant(user)
      ? (await getScopedAccountantHolderIds(user)).map((id) => new Types.ObjectId(id))
      : scoped
      ? [userId]
      : [];
    const scopedIdSet = new Set(scopedHolderIds.map((id) => String(id)));
    const paymentFilter: Record<string, unknown> = { ...dates(query, 'paymentDate') };
    const expenseFilter: Record<string, unknown> = { ...dates(query, 'date') };
    if (scoped) {
      paymentFilter.receiverId = { $in: scopedHolderIds };
      expenseFilter.createdBy = { $in: scopedHolderIds };
    }
    const activityFilter = scoped ? { performedBy: { $in: scopedHolderIds } } : {};
    const trendMonths = monthRange(query, latestSysMonth);
    const trendBounds = monthBounds(trendMonths[0] || '2024-01');
    const trendEnd = monthBounds(trendMonths[trendMonths.length - 1] || latestSysMonth).end;
    const trendPaymentFilter = { ...(scoped ? { receiverId: { $in: scopedHolderIds } } : {}), paymentDate: { $gte: query.startDate ? new Date(String(query.startDate)) : trendBounds.start, $lte: query.endDate ? (() => { const end = new Date(String(query.endDate)); end.setHours(23, 59, 59, 999); return end; })() : trendEnd } };
    const trendExpenseFilter = { ...(scoped ? { createdBy: { $in: scopedHolderIds } } : {}), date: { $gte: query.startDate ? new Date(String(query.startDate)) : trendBounds.start, $lte: query.endDate ? (() => { const end = new Date(String(query.endDate)); end.setHours(23, 59, 59, 999); return end; })() : trendEnd } };
    const selectedEnd = query.endDate ? (() => { const end = new Date(String(query.endDate)); end.setHours(23, 59, 59, 999); return end; })() : null;
    const selectedLedgerRange = { $gte: trendMonths[0] || currentMonth(), $lte: trendMonths[trendMonths.length - 1] || currentMonth() };
    const [payment, expense, accounts, activity, activityTotal, members, investment, dueLedgers, paymentTrend, expenseTrend, duesTrend, maturingProjects, investmentTrend] = await Promise.all([
      Payment.aggregate([{ $match: paymentFilter }, { $group: { _id: null, total: { $sum: '$totalAmount' }, count: { $sum: 1 }, principal: { $sum: '$principalAmount' }, penalty: { $sum: '$penaltyAmount' } } }]),
      Expense.aggregate([{ $match: expenseFilter }, { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }]),
      CustodyService.getCustodyAccounts({ isActive: true }),
      AuditLog.find(activityFilter).populate('performedBy', 'name email accountantType').sort({ createdAt: -1, _id: -1 }).limit(activityPageSize),
      AuditLog.countDocuments(activityFilter),
      Member.countDocuments({ status: 'ACTIVE', ...(selectedEnd ? { joinDate: { $lte: selectedEnd } } : {}) }),
      canAccessInvestments(user) ? InvestmentService.getInvestmentStats(query as any) : Promise.resolve(null),
      MonthlyLedger.find({ month: selectedLedgerRange }).select('memberId month principalDue penaltyDue principalPaid penaltyPaid penaltyWaived').lean(),
      Payment.aggregate([{ $match: trendPaymentFilter }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$paymentDate' } }, total: { $sum: '$totalAmount' } } }]),
      Expense.aggregate([{ $match: trendExpenseFilter }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date' } }, total: { $sum: '$amount' } } }]),
      MonthlyLedger.aggregate([
        { $match: { month: selectedLedgerRange } },
        { $project: { month: 1, outstanding: { $max: [0, { $subtract: [{ $add: ['$principalDue', '$penaltyDue'] }, { $add: ['$principalPaid', '$penaltyPaid', { $ifNull: ['$penaltyWaived', 0] }] }] }] } } },
        { $group: { _id: '$month', total: { $sum: '$outstanding' } } },
      ]),
      canAccessInvestments(user)
        ? InvestmentProject.find({ status: 'ACTIVE', maturityDate: { $exists: true, $lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) } }).select('projectId name maturityDate').sort({ maturityDate: 1 }).limit(5).lean()
        : Promise.resolve([]),
      canAccessInvestments(user)
        ? InvestmentReturn.aggregate([
            { $addFields: { effectiveDate: { $ifNull: ['$maturityDate', '$createdAt'] } } },
            {
              $match: {
                effectiveDate: {
                  $gte: query.startDate ? new Date(String(query.startDate)) : trendBounds.start,
                  $lte: query.endDate ? (() => { const end = new Date(String(query.endDate)); end.setHours(23, 59, 59, 999); return end; })() : trendEnd,
                },
              },
            },
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m', date: '$effectiveDate' } },
                profit: { $sum: '$actualProfit' },
                loss: { $sum: '$actualLoss' },
                principalReturned: { $sum: '$principalReturned' },
              },
            },
          ])
        : Promise.resolve([]),
    ]);
    const visibleAccounts = scoped ? accounts.filter((account: any) => scopedIdSet.has(String(account.holderId?._id || account.holderId))) : accounts;
    const currentCustody = selectedEnd && visibleAccounts.length
      ? (await CustodyMovement.aggregate([
          { $match: { custodyAccountId: { $in: visibleAccounts.map((account: any) => account._id) }, date: { $lte: selectedEnd } } },
          { $group: { _id: '$movementType', total: { $sum: '$amount' } } },
        ])).reduce((total: number, item: any) => total + (item._id === 'IN' ? item.total : -item.total), 0)
      : visibleAccounts.reduce((sum: number, account: any) => sum + account.derivedBalance, 0);
    const previousMonthEnd = selectedEnd ? new Date(selectedEnd.getFullYear(), selectedEnd.getMonth(), 0, 23, 59, 59, 999) : new Date(); previousMonthEnd.setDate(0); previousMonthEnd.setHours(23, 59, 59, 999);
    const custodySnapshot = visibleAccounts.length
      ? await CustodyMovement.aggregate([
          { $match: { custodyAccountId: { $in: visibleAccounts.map((account: any) => account._id) }, date: { $lte: previousMonthEnd } } },
          { $group: { _id: '$movementType', total: { $sum: '$amount' } } },
        ])
      : [];
    const previousCustody = custodySnapshot.reduce((total: number, item: any) => total + (item._id === 'IN' ? item.total : -item.total), 0);
    const paymentTrendByMonth = new Map(paymentTrend.map((item: any) => [item._id, item.total]));
    const expenseTrendByMonth = new Map(expenseTrend.map((item: any) => [item._id, item.total]));
    const duesTrendByMonth = new Map(duesTrend.map((item: any) => [item._id, item.total]));
    const investmentTrendByMonth = new Map(investmentTrend.map((item: any) => [item._id, item]));
    const trend = trendMonths.map((month) => ({ month, collections: paymentTrendByMonth.get(month) || 0, expenses: expenseTrendByMonth.get(month) || 0, dues: duesTrendByMonth.get(month) || 0 }));

    const grossInvestmentProfit = Number(investment?.totalProfitRealized || 0);
    const investmentLoss = Number(investment?.totalLosses || 0);
    const operationalExpenses = Number(expense[0]?.total || 0);
    const netFoundationProfitOrLoss = Math.round((grossInvestmentProfit - investmentLoss - operationalExpenses) * 100) / 100;
    const profitMarginPercent = grossInvestmentProfit > 0
      ? Math.round((netFoundationProfitOrLoss / grossInvestmentProfit) * 10000) / 100
      : netFoundationProfitOrLoss < 0
      ? -100
      : 0;
    const expenseRatioPercent = grossInvestmentProfit > 0
      ? Math.round((operationalExpenses / grossInvestmentProfit) * 10000) / 100
      : null;
    const profitLossSummary = {
      grossInvestmentProfit,
      investmentLoss,
      operationalExpenses,
      netFoundationProfitOrLoss,
      isProfit: netFoundationProfitOrLoss >= 0,
      profitMarginPercent,
      expenseRatioPercent,
      periodBreakdown: trendMonths.map((month) => {
        const inv = investmentTrendByMonth.get(month) || { profit: 0, loss: 0, principalReturned: 0 };
        const exp = Number(expenseTrendByMonth.get(month) || 0);
        const profit = Math.round(Number(inv.profit || 0) * 100) / 100;
        const loss = Math.round(Number(inv.loss || 0) * 100) / 100;
        return {
          month,
          investmentProfit: profit,
          investmentLoss: loss,
          expenses: Math.round(exp * 100) / 100,
          netProfitOrLoss: Math.round((profit - loss - exp) * 100) / 100,
        };
      }),
    };
    const currentTrend = trend[trend.length - 1] || { month: currentMonth(), collections: 0, expenses: 0, dues: 0 };
    const previousTrend = trend[trend.length - 2] || { collections: 0, expenses: 0, dues: 0 };
    const dueAging = [
      { label: '0–30 days', min: 0, max: 30, total: 0, count: 0 },
      { label: '31–60 days', min: 31, max: 60, total: 0, count: 0 },
      { label: '61–90 days', min: 61, max: 90, total: 0, count: 0 },
      { label: '90+ days', min: 91, max: Number.POSITIVE_INFINITY, total: 0, count: 0 },
    ];
    const overdueMemberIds = new Set<string>();
    const dueBreakdown = { principal: 0, penalty: 0 };
    const memberDueMap = new Map<string, { principal: number; penalty: number; months: Set<string> }>();
    for (const ledger of dueLedgers) {
      const principalOutstanding = Math.max(0, Number(ledger.principalDue || 0) - Number(ledger.principalPaid || 0));
      const penaltyOutstanding = Math.max(0, Number(ledger.penaltyDue || 0) - Number(ledger.penaltyPaid || 0) - Number(ledger.penaltyWaived || 0));
      const outstanding = principalOutstanding + penaltyOutstanding;
      if (!outstanding) continue;
      dueBreakdown.principal += principalOutstanding;
      dueBreakdown.penalty += penaltyOutstanding;
      const monthEnd = monthBounds(ledger.month).end;
      const ageDays = Math.max(0, Math.floor((Date.now() - monthEnd.getTime()) / (24 * 60 * 60 * 1000)));
      const bucket = dueAging.find((item) => ageDays >= item.min && ageDays <= item.max);
      if (bucket) { bucket.total += outstanding; bucket.count += 1; }
      if (ageDays > 30) overdueMemberIds.add(String(ledger.memberId));

      const mId = String(ledger.memberId);
      const mDue = memberDueMap.get(mId) || { principal: 0, penalty: 0, months: new Set<string>() };
      mDue.principal += principalOutstanding;
      mDue.penalty += penaltyOutstanding;
      mDue.months.add(ledger.month);
      memberDueMap.set(mId, mDue);
    }

    const dueMemberIds = Array.from(memberDueMap.keys());
    const [cashoutDue, dueMembersData, activeShareRecords, allActiveMembers, allMyas, projectsList] = await Promise.all([
      query.startDate || query.endDate ? Promise.resolve([]) : Member.aggregate([
        { $match: { cashoutDue: { $gt: 0 } } },
        { $group: { _id: null, total: { $sum: '$cashoutDue' }, count: { $sum: 1 } } },
      ]),
      dueMemberIds.length > 0
        ? Member.find({ _id: { $in: dueMemberIds } }).select('memberId name phone cashoutDue').lean()
        : Promise.resolve([]),
      ShareHistory.aggregate([
        { $sort: { effectiveMonth: -1, createdAt: -1 } },
        { $group: { _id: '$memberId', latestShares: { $first: '$shareCount' } } },
      ]),
      Member.find({ status: 'ACTIVE' }).select('_id').lean(),
      MemberYearAccount.find().select('excessAdvance').lean(),
      canAccessInvestments(user)
        ? InvestmentProject.find({ status: { $in: ['ACTIVE', 'WITHDRAWAL_REQUESTED'] } })
            .select('projectId name category externalEntity targetPrincipal totalFunded startDate maturityDate expectedAnnualRoiPercent status withdrawalRequestedAmount withdrawalRequestedDate')
            .sort({ startDate: -1 })
            .lean()
        : Promise.resolve([]),
    ]);

    const cashout = Number(cashoutDue[0]?.total || 0);
    const dues = {
      principal: dueBreakdown.principal,
      penalty: dueBreakdown.penalty,
      cashout,
      total: dueBreakdown.principal + dueBreakdown.penalty + cashout,
      count: dueAging.reduce((sum, item) => sum + item.count, 0),
      cashoutMemberCount: Number(cashoutDue[0]?.count || 0),
    };

    const topDueMembers = dueMembersData.map((m: any) => {
      const due = memberDueMap.get(String(m._id)) || { principal: 0, penalty: 0, months: new Set() };
      const memberCashout = Number(m.cashoutDue || 0);
      return {
        id: String(m._id),
        memberId: m.memberId,
        name: m.name,
        phone: m.phone || '',
        principalDue: due.principal,
        penaltyDue: due.penalty,
        cashoutDue: memberCashout,
        totalDue: due.principal + due.penalty + memberCashout,
        overdueMonthsCount: due.months.size,
      };
    }).sort((a: any, b: any) => b.totalDue - a.totalDue).slice(0, 10);

    // Active Projects with return progress
    const pIds = projectsList.map((p: any) => p._id);
    const returnsAgg = pIds.length > 0
      ? await InvestmentReturn.aggregate([
          { $match: { projectId: { $in: pIds } } },
          {
            $group: {
              _id: '$projectId',
              totalReturned: { $sum: '$totalReturn' },
              profit: { $sum: '$actualProfit' },
              principalReturned: { $sum: '$principalReturned' },
              count: { $sum: 1 },
              lastRemainingDue: { $last: '$remainingDueAfter' },
            },
          },
        ])
      : [];
    const returnsMap = new Map(returnsAgg.map((r: any) => [String(r._id), r]));

    const activeProjectsDetailed = projectsList.map((p: any) => {
      const ret = returnsMap.get(String(p._id)) || { totalReturned: 0, profit: 0, principalReturned: 0, count: 0, lastRemainingDue: null };
      const start = p.startDate ? new Date(p.startDate).getTime() : Date.now();
      const end = p.maturityDate ? new Date(p.maturityDate).getTime() : (start + 365 * 24 * 60 * 60 * 1000);
      const now = Date.now();
      const elapsed = Math.max(0, now - start);
      const totalDuration = Math.max(1, end - start);
      const timeProgressPercent = Math.min(100, Math.max(0, Math.round((elapsed / totalDuration) * 100)));
      const daysRemaining = p.maturityDate ? Math.ceil((end - now) / (24 * 60 * 60 * 1000)) : null;

      const expectedTotal = Number(p.targetPrincipal || 0) + (Number(p.targetPrincipal || 0) * (Number(p.expectedAnnualRoiPercent || 0) / 100));
      const remainingDue = ret.lastRemainingDue !== null && ret.lastRemainingDue !== undefined
        ? Number(ret.lastRemainingDue)
        : Math.max(0, expectedTotal - (Number(ret.totalReturned || 0)));

      return {
        id: String(p._id),
        projectId: p.projectId,
        name: p.name,
        category: p.category || 'General',
        partner: p.externalEntity || 'Direct Project',
        targetPrincipal: Number(p.targetPrincipal || 0),
        totalFunded: Number(p.totalFunded || 0),
        principalReturned: Number(ret.principalReturned || 0),
        profitEarned: Number(ret.profit || 0),
        totalReturned: Number(ret.totalReturned || 0),
        remainingDue,
        status: p.status,
        installmentCount: ret.count || 0,
        withdrawalRequestedAmount: Number(p.withdrawalRequestedAmount || 0),
        netOutstanding: Math.max(0, Number(p.totalFunded || 0) - Number(ret.principalReturned || 0)),
        timeProgressPercent,
        daysRemaining,
        maturityDate: p.maturityDate ? new Date(p.maturityDate).toISOString().slice(0, 10) : null,
        startDate: p.startDate ? new Date(p.startDate).toISOString().slice(0, 10) : null,
        expectedAnnualRoiPercent: Number(p.expectedAnnualRoiPercent || 0),
      };
    });

    // Custody Breakdown by Channel
    const custodyByChannel = {
      cashInHand: visibleAccounts
        .filter((a: any) => a.channel === CustodyChannel.CASH || /cash|নগদ/i.test(a.name))
        .reduce((sum: number, a: any) => sum + Math.max(0, a.derivedBalance), 0),
      bankBalance: visibleAccounts
        .filter((a: any) => a.channel === CustodyChannel.BANK || /bank|ব্যাংক/i.test(a.name))
        .reduce((sum: number, a: any) => sum + Math.max(0, a.derivedBalance), 0),
      mfsBalance: visibleAccounts
        .filter((a: any) => [CustodyChannel.BKASH, CustodyChannel.NAGAD, CustodyChannel.OTHER].includes(a.channel) || /bkash|nagad|বিকাশ|নগদ/i.test(a.name))
        .reduce((sum: number, a: any) => sum + Math.max(0, a.derivedBalance), 0),
      walletBalance: visibleAccounts
        .filter((a: any) => a.channel === CustodyChannel.WALLET || a.accountType === 'EXTERNAL_WALLET')
        .reduce((sum: number, a: any) => sum + Math.max(0, a.derivedBalance), 0),
      totalLiquid: currentCustody,
    };

    // Share & Capital Structure
    const activeMemberIdSet = new Set(allActiveMembers.map((m: any) => String(m._id)));
    let totalActiveShares = 0;
    for (const rec of activeShareRecords) {
      if (activeMemberIdSet.has(String(rec._id))) {
        totalActiveShares += Number(rec.latestShares || 1);
      }
    }
    if (totalActiveShares === 0) totalActiveShares = members;
    const monthlyShareTarget = totalActiveShares * 500;
    const totalExcessAdvances = allMyas.reduce((sum: number, m: any) => sum + Number(m.excessAdvance || 0), 0);

    // Total Combined Net Worth (The 4 Pillars)
    const totalCapitalInvested = Number(investment?.totalCapitalInvested || 0);
    const netRealizedProfit = Number(investment?.netRealizedProfit || 0);
    const totalNetWorth = currentCustody + totalCapitalInvested + netRealizedProfit + dues.principal + dues.penalty - totalExcessAdvances;
    const bookValuePerShare = totalActiveShares > 0 ? totalNetWorth / totalActiveShares : 0;

    const shareMetrics = {
      totalActiveMembers: members,
      totalActiveShares,
      monthlyShareTarget,
      advanceLiability: totalExcessAdvances,
      bookValuePerShare,
    };

    // Monthly Pulse
    const currentMonthCollected = Number(currentTrend.collections || 0);
    const recoveryRate = monthlyShareTarget > 0 ? Math.min(100, Math.round((currentMonthCollected / monthlyShareTarget) * 100)) : 100;
    const monthlyPulse = {
      currentMonth: currentTrend.month,
      currentCollections: currentMonthCollected,
      previousMonth: trend[trend.length - 2]?.month || null,
      previousCollections: Number(previousTrend.collections || 0),
      targetCollections: monthlyShareTarget,
      recoveryRate,
      growthPercent: percentageChange(currentTrend.collections, previousTrend.collections),
    };

    const lowBalanceThreshold = 1000;
    const lowCustodyAccounts = visibleAccounts.filter((account: any) => account.derivedBalance <= lowBalanceThreshold).slice(0, 4).map((account: any) => ({ name: account.name, balance: account.derivedBalance }));

    return {
      roleScope: isAdmin(user) ? 'ORGANIZATION' : 'ACCOUNTANT',
      period: { startDate: query.startDate || null, endDate: query.endDate || null },
      metrics: { collection: payment[0] || { total: 0, count: 0, principal: 0, penalty: 0 }, expenses: expense[0] || { total: 0, count: 0 }, dues, custody: currentCustody, activeMembers: members, investments: investment },
      custodyByAccount: visibleAccounts.map((account: any) => ({
        name: account.name,
        channel: account.channel,
        accountType: account.accountType,
        balance: account.derivedBalance,
        holderName: account.holderId?.name || null,
        holderAccountantType: account.holderId?.accountantType || null,
      })),
      custodyByChannel,
      shareMetrics,
      totalNetWorth,
      bookValuePerShare,
      monthlyPulse,
      topDueMembers,
      activeProjectsDetailed,
      profitLossSummary,
      trend,
      comparisons: {
        period: { current: currentTrend.month, previous: trend[trend.length - 2]?.month || null },
        collections: { previous: previousTrend.collections, change: currentTrend.collections - previousTrend.collections, percentage: percentageChange(currentTrend.collections, previousTrend.collections) },
        expenses: { previous: previousTrend.expenses, change: currentTrend.expenses - previousTrend.expenses, percentage: percentageChange(currentTrend.expenses, previousTrend.expenses) },
        dues: { previous: previousTrend.dues, change: currentTrend.dues - previousTrend.dues, percentage: percentageChange(currentTrend.dues, previousTrend.dues) },
        custody: { previous: previousCustody, change: currentCustody - previousCustody, percentage: percentageChange(currentCustody, previousCustody) },
      },
      alerts: {
        dueAging,
        overdueMembers: overdueMemberIds.size,
        lowBalanceThreshold,
        lowCustodyAccounts,
        investmentMaturities: maturingProjects.map((project: any) => ({ projectId: project.projectId, name: project.name, maturityDate: project.maturityDate, daysRemaining: Math.ceil((new Date(project.maturityDate).getTime() - Date.now()) / (24 * 60 * 60 * 1000)) })),
      },
      activityTotal,
      recentActivity: activity.map(mapActivity),
      activityPagination: { page: 1, limit: activityPageSize, totalPages: Math.max(1, Math.ceil(activityTotal / activityPageSize)) },
    };
  }

  static async activity(query: Record<string, unknown>, user: IUser) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(activityPageSize, Number(query.limit) || activityPageSize));
    const filter = isAdmin(user) ? {} : { performedBy: objectId(user) };
    const [items, total] = await Promise.all([
      AuditLog.find(filter).populate('performedBy', 'name email accountantType').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
      AuditLog.countDocuments(filter),
    ]);
    return { items: items.map(mapActivity), pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
  }

  static async getReport(type: ReportType, query: Record<string, unknown>, user: IUser) {
    if (!reportTypes.includes(type)) throw createError('Unknown report type', 404);
    if (type === 'collection') return this.collection(query, user);
    if (type === 'custody') return this.custody(query, user);
    if (type === 'investments') return this.investments(query, user);
    if (type === 'expenses') return this.expenses(query, user);
    if (type === 'audit2024') return this.audit2024(query);
    return this.dues(query);
  }

  static async audit2024(query: Record<string, unknown>) {
    const members = await Member.find({
      memberId: { $regex: /^NSF0(0[1-9]|[12][0-9]|3[0-5])$/ },
    }).sort({ memberId: 1 }).lean();
    const myas = await MemberYearAccount.find({ year: 2024 }).lean();
    const myaMap = new Map(myas.map((m) => [String(m.memberId), m]));
    const exits = await MemberExitSettlement.find().populate('memberId', 'memberId name').lean();

    const rows = members.map((m: any) => {
      const yearAcc: any = myaMap.get(String(m._id)) || {};
      const annualFee = Number(yearAcc.annualObligation || 6000);
      const decShare = Number(yearAcc.finalShares || (m as any).currentShares || 1);
      const paidPrincipal = Number(yearAcc.totalPrincipalPaid || 0);
      const paidPenalty = Number(yearAcc.totalPenaltyPaid || 0);
      const paidCO = Number(yearAcc.totalCashoutPaid || 0);
      const totalPaid = Number(yearAcc.totalPaid ?? (paidPrincipal + paidPenalty + paidCO));
      const isDropped = m.status === 'DROPPED' || m.status === 'INACTIVE';
      const duePrincipal = isDropped ? 0 : Number(yearAcc.shortfall || 0);
      const duePenalty = isDropped ? 0 : (m.memberId === 'NSF011' ? 10 : (m.memberId === 'NSF019' ? 40 : (m.memberId === 'NSF030' ? 40 : (m.memberId === 'NSF012' ? 50 : (m.memberId === 'NSF020' ? 120 : (m.memberId === 'NSF022' ? 280 : (m.memberId === 'NSF023' ? 120 : (m.memberId === 'NSF025' ? 230 : (m.memberId === 'NSF027' ? 120 : 0)))))))));
      const dueCO = isDropped ? 0 : Number(yearAcc.cashoutDue || m.cashoutDue || 0);
      const dueAmount = duePrincipal + duePenalty + dueCO;
      const advanceBalance = Number(yearAcc.excessAdvance || 0);
      const remarks = String(yearAcc.notes || m.auditRemarks2024 || '');

      return {
        memberId: m.memberId,
        name: m.name,
        phone: m.phone || '',
        decemberShares: decShare,
        annualFee,
        paidPrincipal,
        totalPenaltyPaid: paidPenalty,
        coChargePaid: paidCO,
        totalPaid,
        duePrincipal,
        duePenalty,
        dueCashout: dueCO,
        dueAmount,
        advanceBalance,
        remarks,
        status: m.status,
      };
    });

    const totalPaid = rows.reduce((s, r) => s + r.totalPaid, 0);
    const totalDues = rows.reduce((s, r) => s + r.dueAmount, 0);
    const totalAdvance = rows.reduce((s, r) => s + r.advanceBalance, 0);

    return {
      type: 'audit2024',
      summary: {
        totalMembers: rows.length,
        totalShares: rows.reduce((s, r) => s + r.decemberShares, 0),
        totalAnnualFee: rows.reduce((s, r) => s + r.annualFee, 0),
        totalPaid,
        paidPrincipal: rows.reduce((s, r) => s + r.paidPrincipal, 0),
        totalPenaltyPaid: rows.reduce((s, r) => s + r.totalPenaltyPaid, 0),
        coChargePaid: rows.reduce((s, r) => s + r.coChargePaid, 0),
        dueAmount: totalDues,
        duePrincipal: rows.reduce((s, r) => s + r.duePrincipal, 0),
        duePenalty: rows.reduce((s, r) => s + r.duePenalty, 0),
        dueCashout: rows.reduce((s, r) => s + r.dueCashout, 0),
        advanceBalance: totalAdvance,
        settledExits: exits.map((e: any) => ({
          memberId: e.memberId?.memberId,
          name: e.memberId?.name,
          amount: e.netAmount,
          method: e.paymentMethod,
          authorizer: e.authorizerName,
          status: e.status,
          date: e.installments?.[0]?.paidAt || e.updatedAt,
        })),
      },
      ...paginate(rows, query),
    };
  }

  static async collection(query: Record<string, unknown>, user: IUser) {
    const filter: Record<string, unknown> = { ...dates(query, 'paymentDate') }; if (!isAdmin(user)) filter.receiverId = objectId(user);
    const payments = await Payment.find(filter).populate('memberId', 'memberId name').populate('receiverId', 'name').populate('custodyAccountId', 'name channel').lean();
    const rows = payments.map((item: any) => ({ receiptNumber: item.receiptNumber, date: item.paymentDate, member: `${item.memberId?.memberId || ''} ${item.memberId?.name || ''}`.trim(), receiver: item.receiverId?.name || '', account: item.custodyAccountId?.name || '', method: item.paymentMethod, principal: item.principalAmount, penalty: item.penaltyAmount, total: item.totalAmount }));
    return { type: 'collection', ...paginate(rows, query) };
  }

  static async custody(query: Record<string, unknown>, user: IUser) {
    const accounts = await CustodyService.getCustodyAccounts({ isActive: true }); const userId = objectId(user);
    const rows = accounts.filter((item: any) => isAdmin(user) || String(item.holderId?._id || item.holderId) === String(userId)).map((item: any) => ({ name: item.name, channel: item.channel, accountType: item.accountType, holder: item.holderId?.name || 'External', totalInflow: item.totalInflow, totalOutflow: item.totalOutflow, balance: item.derivedBalance }));
    return { type: 'custody', ...paginate(rows, query) };
  }

  static async investments(query: Record<string, unknown>, user: IUser) {
    if (!canAccessInvestments(user)) throw createError('Investment reports are restricted to administrators and the primary accountant.', 403);
    const projectsResult = await InvestmentService.getProjects({ search: query.search ? String(query.search) : undefined, status: query.status ? String(query.status) : undefined });
    const rows = projectsResult.items.map((item: any) => ({ projectId: item.projectId, name: item.name, partner: item.externalEntity || '', status: item.status, targetPrincipal: item.targetPrincipal, totalFunded: item.totalFunded, principalReturned: item.metrics?.totalPrincipalReturned || 0, profit: item.metrics?.netRealizedProfit || 0, outstanding: item.metrics?.netOutstandingCapital || 0, date: item.startDate }));
    return { type: 'investments', ...paginate(rows, query) };
  }

  static async expenses(query: Record<string, unknown>, user: IUser) {
    const filter: Record<string, unknown> = { ...dates(query, 'date') }; if (!isAdmin(user)) filter.createdBy = objectId(user);
    const expenses = await Expense.find(filter).populate('custodyAccountId', 'name channel').populate('createdBy', 'name').lean();
    const rows = expenses.map((item: any) => ({ expenseNumber: item.expenseNumber, date: item.date, category: item.category, description: item.description, account: item.custodyAccountId?.name || '', recorder: item.createdBy?.name || '', amount: item.amount }));
    return { type: 'expenses', ...paginate(rows, query) };
  }

  static async dues(query: Record<string, unknown>) {
    const ledgers = await MonthlyLedger.find(query.month ? { month: String(query.month) } : {})
      .populate('memberId', 'memberId name status')
      .lean();
    const rows = ledgers
      .filter((item: any) => item.memberId && item.memberId.status !== 'DROPPED' && item.memberId.status !== 'INACTIVE' && item.status !== 'WAIVED')
      .map((item: any) => ({
        memberId: item.memberId?.memberId || '',
        member: item.memberId?.name || '',
        month: item.month,
        status: item.status,
        principalDue: item.principalDue,
        penaltyDue: item.penaltyDue,
        paid: item.principalPaid + item.penaltyPaid,
        waivedPenalty: item.penaltyWaived || 0,
        advance: item.excessAdvance,
        outstanding: Math.max(0, item.principalDue + item.penaltyDue - item.principalPaid - item.penaltyPaid - (item.penaltyWaived || 0)),
      }));
    return { type: 'dues', ...paginate(rows, query) };
  }

  static csv(rows: Array<Record<string, unknown>>) {
    if (!rows.length) return 'No data\n'; const headers = Object.keys(rows[0]); const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    return [headers.join(','), ...rows.map((row) => headers.map((header) => escape(row[header])).join(','))].join('\n');
  }
}
