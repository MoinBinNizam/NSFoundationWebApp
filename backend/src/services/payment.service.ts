import mongoose, { Types } from 'mongoose';
import { Payment } from '../models/Payment.js';
import { PaymentAllocation } from '../models/PaymentAllocation.js';
import { MonthlyLedger } from '../models/MonthlyLedger.js';
import { CustodyAccount } from '../models/CustodyAccount.js';
import { CustodyMovement } from '../models/CustodyMovement.js';
import { Member } from '../models/Member.js';
import { ShareHistory } from '../models/ShareHistory.js';
import { PenaltyRule } from '../models/PenaltyRule.js';
import { PenaltyWaiver } from '../models/PenaltyWaiver.js';
import { MemberYearAccount } from '../models/MemberYearAccount.js';
import { MemberExitSettlement } from '../models/MemberExitSettlement.js';
import { AuditLog } from '../models/AuditLog.js';
import { PaymentReceipt } from '../models/PaymentReceipt.js';
import { User } from '../models/User.js';
import {
  AllocationType,
  MonthlyLedgerStatus,
  MovementType,
  MovementSourceType,
  PaymentMethod,
  PaymentStatus,
  IUser,
  CustodyChannel,
  AccountantType,
  AccountType,
  MemberDesignation,
} from '../types/models.js';
import { createError } from '../middlewares/error.js';
import { getGatewayRateForChannel, getMonthlyShareValue } from './settings.service.js';
import { CustodyService } from './custody.service.js';


/**
 * Format date to YYYY-MM
 */
function toYearMonth(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Add months to YYYY-MM string
 */
function addMonths(yearMonth: string, count: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + count, 1);
  return toYearMonth(d);
}

function currency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function paymentMethodChannel(method: PaymentMethod): CustodyChannel {
  if (method === PaymentMethod.BANK_TRANSFER) return CustodyChannel.BANK;
  if (method === PaymentMethod.BKASH) return CustodyChannel.BKASH;
  if (method === PaymentMethod.NAGAD) return CustodyChannel.NAGAD;
  return CustodyChannel.CASH;
}

export class PaymentService {
  /**
   * Dynamically ensures MonthlyLedger records exist for all active members
   * from 2024-01 up to the current system month (e.g. 2026-10).
   * Preserves all existing staged ledgers, payments, vouchers, and penalties.
   */
  static async ensureMonthlyLedgersUpToDate(upToMonth?: string): Promise<void> {
    const currentMonth = upToMonth || toYearMonth(new Date());
    const startMonth = '2024-01';

    // Generate month list from 2024-01 to currentMonth
    const months: string[] = [];
    let [y, m] = startMonth.split('-').map(Number);
    const [endY, endM] = currentMonth.split('-').map(Number);

    while (y < endY || (y === endY && m <= endM)) {
      months.push(`${y}-${String(m).padStart(2, '0')}`);
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }

    const activeMembers = await Member.find({
      status: { $nin: ['DROPPED', 'INACTIVE'] },
    }).lean();

    if (!activeMembers.length) return;

    // Get latest active shares per member from ShareHistory
    const shareHistories = await ShareHistory.aggregate([
      { $sort: { effectiveMonth: -1, createdAt: -1 } },
      { $group: { _id: '$memberId', latestShares: { $first: '$shareCount' } } },
    ]);
    const shareMap = new Map<string, number>();
    for (const sh of shareHistories) {
      shareMap.set(String(sh._id), sh.latestShares);
    }

    const memberIds = activeMembers.map((mem) => mem._id);
    const existingLedgers = await MonthlyLedger.find({
      memberId: { $in: memberIds },
      month: { $in: months },
    }).select('memberId month').lean();

    const existingSet = new Set(
      existingLedgers.map((l) => `${String(l.memberId)}_${l.month}`)
    );

    const ledgersToInsert: any[] = [];
    for (const member of activeMembers) {
      const memberKey = String(member._id);
      const shares = shareMap.get(memberKey) ?? (member as any).shareCount ?? 1;
      const monthlyObligation = shares * 500;

      for (const monthStr of months) {
        const key = `${memberKey}_${monthStr}`;
        if (!existingSet.has(key)) {
          ledgersToInsert.push({
            memberId: member._id,
            month: monthStr,
            shareCount: shares,
            principalDue: monthlyObligation,
            principalPaid: 0,
            penaltyDue: 0,
            penaltyPaid: 0,
            penaltyWaived: 0,
            cashoutDue: 0,
            advanceApplied: 0,
            excessAdvance: 0,
            status: MonthlyLedgerStatus.DUE,
            lastRebuiltAt: new Date(),
          });
          existingSet.add(key);
        }
      }
    }

    if (ledgersToInsert.length > 0) {
      await MonthlyLedger.insertMany(ledgersToInsert, { ordered: false });
    }
  }

  /**
   * Member-facing outstanding dues projection.  This is deliberately derived
   * from the live monthly ledgers and member cash-out balances instead of a
   * separate cache, so a posted or voided receipt is reflected immediately.
   */
  static async getOutstandingDues(query: { year?: string; month?: string; search?: string; statusFilter?: string }) {
    await this.ensureMonthlyLedgersUpToDate();

    const currentYearMonth = toYearMonth(new Date());
    const year = /^\d{4}$/.test(query.year || '') ? String(query.year) : undefined;
    const monthNumber = Number(query.month);
    const month = monthNumber >= 1 && monthNumber <= 12 ? String(monthNumber).padStart(2, '0') : undefined;
    const ledgerFilter: Record<string, unknown> = {};
    if (year && month) {
      ledgerFilter.month = `${year}-${month}`;
    } else if (year) {
      ledgerFilter.month = { $gte: `${year}-01`, $lte: `${year}-12` };
    } else {
      ledgerFilter.month = { $gte: '2024-01', $lte: currentYearMonth };
    }

    const allLedgers = await MonthlyLedger.find(ledgerFilter)
      .populate('memberId', 'memberId name phone cashoutDue status')
      .sort({ month: -1, createdAt: -1 })
      .lean();

    // Map latest active shares per member from ShareHistory
    const latestShareRecords = await ShareHistory.aggregate([
      { $match: { effectiveMonth: { $lte: '2028-12' } } },
      { $sort: { effectiveMonth: -1, createdAt: -1 } },
      { $group: { _id: '$memberId', latestShares: { $first: '$shareCount' } } },
    ]);
    const memberShareMap = new Map<string, number>();
    for (const sr of latestShareRecords) {
      memberShareMap.set(String(sr._id), sr.latestShares);
    }

    const resolveMemberShares = (member: any, fallbackShares?: number): number => {
      if (!member) return 0;
      if (member.status === 'INACTIVE' || member.status === 'DROPPED') return 0;
      const memberKey = String(member._id);
      return memberShareMap.get(memberKey) ?? fallbackShares ?? 1;
    };

    const normalizedSearch = (query.search || '').trim().toLowerCase();
    const matchesSearch = (member: any) => !normalizedSearch || [member?.memberId, member?.name, member?.phone]
      .some((value) => String(value || '').toLowerCase().includes(normalizedSearch));
    const money = (value: number) => currency(Math.max(0, value));
    const outstanding = allLedgers
      .map((ledger: any) => {
        const principalObligation = Number(ledger.principalDue || 0);
        const principalPaid = Number(ledger.principalPaid || 0);
        const principalDue = money(principalObligation - principalPaid);
        const penaltyDue = money(Number(ledger.penaltyDue || 0) - Number(ledger.penaltyPaid || 0) - Number(ledger.penaltyWaived || 0));
        const ledgerCashoutDue = money(Number(ledger.cashoutDue || 0));
        return {
          ledger,
          member: ledger.memberId,
          principalObligation,
          principalPaid,
          principalDue,
          penaltyDue,
          ledgerCashoutDue,
        };
      })
      .filter(({ member }) =>
        member &&
        member.status !== 'DROPPED' &&
        member.status !== 'INACTIVE' &&
        matchesSearch(member)
      );

    // A cash-out balance can belong to a MonthlyLedger (month-specific) or to the member.
    // If the ledger has cashoutDue, assign it to that month. Otherwise, attach member.cashoutDue
    // once to that member's newest outstanding month.
    const cashoutAssigned = new Set<string>();
    const membersWithLedgerCashout = new Set<string>(
      outstanding.filter(({ ledgerCashoutDue }) => ledgerCashoutDue > 0).map(({ member }) => String(member._id))
    );
    const ledgerRows = outstanding.map(({ ledger, member, principalObligation, principalPaid, principalDue, penaltyDue, ledgerCashoutDue }) => {
      const memberKey = String(member._id);
      let cashoutDue = 0;
      if (ledgerCashoutDue > 0) {
        cashoutDue = ledgerCashoutDue;
        cashoutAssigned.add(memberKey);
      } else if (!membersWithLedgerCashout.has(memberKey) && !cashoutAssigned.has(memberKey)) {
        cashoutDue = money(Number(member.cashoutDue || 0));
        if (cashoutDue > 0) cashoutAssigned.add(memberKey);
      }
      const shareCount = resolveMemberShares(member, ledger.shareCount);
      return {
        _id: String(ledger._id),
        month: ledger.month,
        shareCount,
        member: { _id: String(member._id), memberId: member.memberId, name: member.name, phone: member.phone, status: member.status },
        totalObligation: principalObligation,
        totalPrincipalPaid: principalPaid,
        principalDue,
        penaltyDue,
        cashoutDue,
        totalDue: money(principalDue + penaltyDue + cashoutDue),
        details: [{
          month: ledger.month,
          shareCount: ledger.shareCount,
          principalDue: principalObligation,
          principalPaid,
          duePrincipal: principalDue,
          penaltyDue,
          penaltyWaived: Number(ledger.penaltyWaived || 0)
        }],
      };
    });

    const membersWithCashoutOnly = await Member.find({ cashoutDue: { $gt: 0 }, status: { $nin: ['DROPPED', 'INACTIVE'] } })
      .select('memberId name phone cashoutDue status').lean();
    for (const member of membersWithCashoutOnly) {
      const memberKey = String(member._id);
      if (cashoutAssigned.has(memberKey) || membersWithLedgerCashout.has(memberKey) || !matchesSearch(member)) continue;
      const cashoutDue = money(Number(member.cashoutDue || 0));
      const shareCount = resolveMemberShares(member, 0);
      ledgerRows.push({
        _id: `cashout-${memberKey}`,
        month: '',
        shareCount,
        member: { _id: memberKey, memberId: member.memberId, name: member.name, phone: member.phone, status: member.status },
        totalObligation: 0,
        totalPrincipalPaid: 0,
        principalDue: 0,
        penaltyDue: 0,
        cashoutDue,
        totalDue: cashoutDue,
        details: [],
      });
    }

    const rowsGrouped = [...ledgerRows.reduce((grouped, row) => {
      const key = row.member._id;
      const existing = grouped.get(key);
      if (existing) {
        existing.totalObligation = money(existing.totalObligation + row.totalObligation);
        existing.totalPrincipalPaid = money(existing.totalPrincipalPaid + row.totalPrincipalPaid);
        existing.principalDue = money(existing.principalDue + row.principalDue);
        existing.penaltyDue = money(existing.penaltyDue + row.penaltyDue);
        existing.cashoutDue = money(existing.cashoutDue + row.cashoutDue);
        existing.totalDue = money(existing.totalDue + row.totalDue);
        existing.details.push(...row.details);
      } else grouped.set(key, { ...row });
      return grouped;
    }, new Map<string, any>()).values()];

    // Filter by statusFilter: default only show members who have totalDue > 0
    const showAll = query.statusFilter === 'ALL';
    const rows = showAll
      ? rowsGrouped
      : rowsGrouped.filter((r) => r.totalDue > 0 || r.principalDue > 0 || r.penaltyDue > 0 || r.cashoutDue > 0);

    const allPeriods = allLedgers.map((ledger) => ledger.month).filter(Boolean).sort();
    const referencePeriod = year && month ? `${year}-${month}` : allPeriods.at(-1) || currentYearMonth;
    const previousPeriod = addMonths(referencePeriod, -1);
    const total = (field: 'principalDue' | 'penaltyDue' | 'cashoutDue') => currency(rows.reduce((sum, row) => sum + row[field], 0));

    return {
      filters: { year: year || 'ALL', month: month || 'ALL', referencePeriod, previousPeriod },
      availableYears: [...new Set([2030, 2029, 2028, 2027, 2026, 2025, 2024, ...allPeriods.map((period) => Number(period.slice(0, 4)))])].sort((a, b) => b - a),
      summary: {
        total: currency(rows.reduce((sum, row) => sum + row.totalDue, 0)),
        principal: total('principalDue'),
        totalObligation: currency(rows.reduce((sum, row) => sum + (row.totalObligation || 0), 0)),
        totalPrincipalPaid: currency(rows.reduce((sum, row) => sum + (row.totalPrincipalPaid || 0), 0)),
        penalty: total('penaltyDue'),
        cashout: total('cashoutDue'),
        currentPrincipal: currency(ledgerRows.filter((row) => row.month === referencePeriod).reduce((sum, row) => sum + row.principalDue, 0)),
        previousPrincipal: currency(ledgerRows.filter((row) => row.month === previousPeriod).reduce((sum, row) => sum + row.principalDue, 0)),
      },
      rows,
    };
  }

  /**
   * Get member's active shares for a specific month
   */
  static async getMemberShareCount(memberId: string | Types.ObjectId, month: string): Promise<number> {
    const history = await ShareHistory.findOne({
      memberId,
      effectiveMonth: { $lte: month },
    }).sort({ effectiveMonth: -1, createdAt: -1 });

    return history ? history.shareCount : 1;
  }

  /**
   * Get dynamic penalty rule for a specific month
   */
  static async getPenaltyRule(month: string) {
    const rule = await PenaltyRule.findOne({
      effectiveFrom: { $lte: month },
      $or: [{ effectiveTo: null }, { effectiveTo: { $gte: month } }],
    }).sort({ effectiveFrom: -1 });

    return (
      rule || {
        ratePerShare: month >= '2025-02' ? 40 : 20,
        graceDayOfMonth: 15,
      }
    );
  }

  /**
   * Check if a specific month has an active penalty waiver
   */
  static async isMonthWaived(month: string, memberId?: string | Types.ObjectId): Promise<boolean> {
    const query: Record<string, unknown> = { month };
    if (memberId) {
      query.$or = [{ isGlobal: true }, { memberId }];
    } else {
      query.isGlobal = true;
    }
    const waiver = await PenaltyWaiver.findOne(query);
    return !!waiver;
  }

  /**
   * Calculate Allocation & Fee Preview
   * Real-time calculation showing how total cash will be allocated
   */
  static async calculatePaymentPreview(input: {
    memberId: string;
    paymentDate?: string | Date;
    totalAmount: number;
    cashoutChargePaid?: number;
    penaltyWaiverAmount?: number;
    cashoutWaiverAmount?: number;
    waiverReason?: string;
    paymentMethod: PaymentMethod;
    custodyAccountId?: string;
  }) {
    const { memberId, totalAmount } = input;
    const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
    const cashoutChargePaid = Math.max(0, Number(input.cashoutChargePaid) || 0);
    const penaltyWaiverAmount = currency(Math.max(0, Number(input.penaltyWaiverAmount) || 0));
    const cashoutWaiverAmount = currency(Math.max(0, Number(input.cashoutWaiverAmount) || 0));
    const waiverReason = input.waiverReason?.trim() || '';
    if ((penaltyWaiverAmount > 0 || cashoutWaiverAmount > 0) && waiverReason.length < 5) {
      throw createError('A waiver reason of at least 5 characters is required.', 400);
    }

    const member = await Member.findById(memberId);
    if (!member) {
      throw createError('Member not found', 404);
    }

    const selectedAccount = input.custodyAccountId ? await CustodyAccount.findById(input.custodyAccountId).lean() : null;
    if (input.custodyAccountId && (!selectedAccount || !selectedAccount.isActive)) {
      throw createError('Destination custody account not found or inactive.', 400);
    }
    const gatewayChannel = selectedAccount?.channel || paymentMethodChannel(input.paymentMethod);
    const accountPaymentMethod = gatewayChannel === CustodyChannel.BANK
      ? PaymentMethod.BANK_TRANSFER
      : gatewayChannel === CustodyChannel.BKASH
        ? PaymentMethod.BKASH
        : gatewayChannel === CustodyChannel.NAGAD
          ? PaymentMethod.NAGAD
          : gatewayChannel === CustodyChannel.CASH
            ? PaymentMethod.CASH
            : null;
    if (accountPaymentMethod && input.paymentMethod !== accountPaymentMethod) {
      throw createError('Payment method must match the selected destination custody account.', 400);
    }

    const currentYearMonth = toYearMonth(paymentDate);
    const dayOfMonth = paymentDate.getDate();
    const currentMemberShares = await this.getMemberShareCount(member._id, currentYearMonth);
    const monthlyShareValue = await getMonthlyShareValue();
    const monthlyObligation = currentMemberShares * monthlyShareValue;

    // Remaining cash pool to allocate to obligations
    let remainingCash = Math.max(0, totalAmount - cashoutChargePaid);

    // 1. Fetch existing unpaid ledger dues
    const existingDues = await MonthlyLedger.find({
      memberId: member._id,
      month: { $lt: currentYearMonth },
    }).sort({ month: 1 });

    const currentLedger = await MonthlyLedger.findOne({
      memberId: member._id,
      month: currentYearMonth,
    });

    const allocations: Array<{
      targetMonth: string;
      allocationType: AllocationType;
      amount: number;
      description: string;
    }> = [];

    let totalPrincipal = 0;
    let totalPenalty = 0;
    let totalAdvance = 0;
    let remainingPenaltyWaiver = penaltyWaiverAmount;
    const penaltyWaiversByMonth: Array<{ month: string; amount: number }> = [];

    for (const due of existingDues) {
      if (remainingPenaltyWaiver <= 0) break;
      const outstandingPenalty = Math.max(0, due.penaltyDue - due.penaltyPaid - (due.penaltyWaived || 0));
      const waived = Math.min(remainingPenaltyWaiver, outstandingPenalty);
      if (waived > 0) {
        penaltyWaiversByMonth.push({ month: due.month, amount: waived });
        remainingPenaltyWaiver = currency(remainingPenaltyWaiver - waived);
      }
    }

    // Allocate to Past Dues (Principal first, then Penalty) - SRS Section 10.2
    for (const due of existingDues) {
      if (remainingCash <= 0) break;

      const outstandingPrincipal = Math.max(0, due.principalDue - due.principalPaid);
      if (outstandingPrincipal > 0 && remainingCash > 0) {
        const principalAllocated = Math.min(remainingCash, outstandingPrincipal);
        allocations.push({
          targetMonth: due.month,
          allocationType: AllocationType.PREVIOUS_DUE,
          amount: principalAllocated,
          description: `Outstanding principal due for ${due.month}`,
        });
        remainingCash -= principalAllocated;
        totalPrincipal += principalAllocated;
      }

      // Past month penalties
      const waiverForMonth = penaltyWaiversByMonth.find((waiver) => waiver.month === due.month)?.amount || 0;
      const outstandingPenalty = Math.max(0, due.penaltyDue - due.penaltyPaid - (due.penaltyWaived || 0) - waiverForMonth);
      if (outstandingPenalty > 0 && remainingCash > 0) {
        const penaltyAllocated = Math.min(remainingCash, outstandingPenalty);
        allocations.push({
          targetMonth: due.month,
          allocationType: AllocationType.PENALTY,
          amount: penaltyAllocated,
          description: `Unpaid penalty for ${due.month}`,
        });
        remainingCash -= penaltyAllocated;
        totalPenalty += penaltyAllocated;
      }
    }

    // Allocate to Current Month
    const currentPenaltyRule = await this.getPenaltyRule(currentYearMonth);
    const currentPenaltyApplies = dayOfMonth > currentPenaltyRule.graceDayOfMonth
      && !(await this.isMonthWaived(currentYearMonth, member._id));
    const currentPenaltyDue = currentPenaltyApplies
      ? currentMemberShares * currentPenaltyRule.ratePerShare
      : 0;
    const currentPenaltyOutstanding = Math.max(
      0,
      currentPenaltyDue - (currentLedger?.penaltyPaid || 0) - (currentLedger?.penaltyWaived || 0)
    );
    const currentPenaltyWaived = Math.min(remainingPenaltyWaiver, currentPenaltyOutstanding);
    if (currentPenaltyWaived > 0) {
      penaltyWaiversByMonth.push({ month: currentYearMonth, amount: currentPenaltyWaived });
      remainingPenaltyWaiver = currency(remainingPenaltyWaiver - currentPenaltyWaived);
    }
    if (remainingPenaltyWaiver > 0) {
      throw createError(`Penalty waiver cannot exceed the member's outstanding penalty of BDT ${currency(penaltyWaiverAmount - remainingPenaltyWaiver)}.`, 400);
    }

    const isCurrentPaid = !!currentLedger
      && currentLedger.principalPaid >= monthlyObligation
      && (currentLedger.penaltyPaid + (currentLedger.penaltyWaived || 0)) >= currentPenaltyDue;

    if (!isCurrentPaid && remainingCash > 0) {
      const currentPaid = currentLedger ? currentLedger.principalPaid : 0;
      const neededPrincipal = Math.max(0, monthlyObligation - currentPaid);

      if (neededPrincipal > 0) {
        const principalAllocated = Math.min(remainingCash, neededPrincipal);
        allocations.push({
          targetMonth: currentYearMonth,
          allocationType: AllocationType.PRINCIPAL,
          amount: principalAllocated,
          description: `Current month (${currentYearMonth}) principal obligation (${currentMemberShares} shares)`,
        });
        remainingCash -= principalAllocated;
        totalPrincipal += principalAllocated;
      }

      if (currentPenaltyApplies && remainingCash > 0) {
        const penaltyNeeded = Math.max(0, currentPenaltyOutstanding - currentPenaltyWaived);

        if (penaltyNeeded > 0) {
          const penaltyAllocated = Math.min(remainingCash, penaltyNeeded);
          allocations.push({
            targetMonth: currentYearMonth,
            allocationType: AllocationType.PENALTY,
            amount: penaltyAllocated,
            description: `Current month (${currentYearMonth}) late penalty (${currentPenaltyRule.ratePerShare} BDT/share)`,
          });
          remainingCash -= penaltyAllocated;
          totalPenalty += penaltyAllocated;
        }
      }
    }

    // Allocate remaining cash to Future Advance Months (SRS Section 10.1 & 10.4)
    let advanceMonthCursor = addMonths(currentYearMonth, 1);
    while (remainingCash > 0) {
      const futureShares = await this.getMemberShareCount(member._id, advanceMonthCursor);
      const futureMonthlyObligation = futureShares * monthlyShareValue;
      const advanceAllocated = Math.min(remainingCash, futureMonthlyObligation);

      allocations.push({
        targetMonth: advanceMonthCursor,
        allocationType: AllocationType.ADVANCE,
        amount: advanceAllocated,
        description: `Advance prepayment for ${advanceMonthCursor} (${futureShares} shares)`,
      });

      remainingCash -= advanceAllocated;
      totalAdvance += advanceAllocated;
      advanceMonthCursor = addMonths(advanceMonthCursor, 1);
    }

    const coveredMonths = allocations
      .filter((a) => a.allocationType !== AllocationType.PENALTY)
      .map((a) => a.targetMonth)
      .sort();

    const coversFrom = coveredMonths[0] || currentYearMonth;
    const coversTo = coveredMonths[coveredMonths.length - 1] || currentYearMonth;

    const currentCashoutDue = member.cashoutDue || 0;
    const paymentBaseAmount = Math.max(0, totalAmount - cashoutChargePaid);
    const gatewayRate = await getGatewayRateForChannel(gatewayChannel, paymentDate);
    const rawGatewayCharge = currency(paymentBaseAmount * (gatewayRate.cashoutRatePercentage / 100) + gatewayRate.fixedFee);
    const roundingIncrement = gatewayRate.roundingIncrement ?? 0;
    // Round upward so a member payment never leaves the accountant short of the gateway's charge.
    const requiredCashoutCharge = rawGatewayCharge > 0
      ? roundingIncrement > 0 ? Math.ceil(rawGatewayCharge / roundingIncrement) * roundingIncrement : currency(rawGatewayCharge)
      : 0;
    if (cashoutChargePaid > totalAmount) {
      throw createError('Cash-out charge paid cannot exceed the total amount received.', 400);
    }
    const totalChargeDueBeforePayment = currentCashoutDue + requiredCashoutCharge;
    if (cashoutChargePaid + cashoutWaiverAmount > totalChargeDueBeforePayment) {
      throw createError(`Cash-out payment and waiver cannot exceed the member's due charge of BDT ${totalChargeDueBeforePayment}.`, 400);
    }
    if (cashoutChargePaid > totalChargeDueBeforePayment) {
      throw createError(`Cash-out charge paid cannot exceed the member's due charge of BDT ${totalChargeDueBeforePayment}.`, 400);
    }
    const newCashoutDue = Math.max(0, totalChargeDueBeforePayment - cashoutChargePaid - cashoutWaiverAmount);
    const cashoutWaiverAgainstCurrentCharge = Math.max(0, cashoutWaiverAmount - currentCashoutDue);
    const newlyUnpaidCashoutCharge = Math.max(0, requiredCashoutCharge - Math.max(0, cashoutChargePaid - currentCashoutDue) - cashoutWaiverAgainstCurrentCharge);
    const pastPrincipalDue = existingDues.reduce((sum, due) => sum + Math.max(0, due.principalDue - due.principalPaid), 0);
    const pastPenaltyDue = existingDues.reduce((sum, due) => {
      const waiverForMonth = penaltyWaiversByMonth.find((waiver) => waiver.month === due.month)?.amount || 0;
      return sum + Math.max(0, due.penaltyDue - due.penaltyPaid - (due.penaltyWaived || 0) - waiverForMonth);
    }, 0);
    const currentPrincipalDue = Math.max(0, monthlyObligation - (currentLedger?.principalPaid || 0));
    const currentPenaltyDueAfterWaiver = Math.max(0, currentPenaltyOutstanding - currentPenaltyWaived);
    const requiredChargeForCurrentDue = (() => {
      const dueBase = pastPrincipalDue + pastPenaltyDue + currentPrincipalDue + currentPenaltyDueAfterWaiver;
      const raw = currency(dueBase * (gatewayRate.cashoutRatePercentage / 100) + gatewayRate.fixedFee);
      return raw > 0 ? roundingIncrement > 0 ? Math.ceil(raw / roundingIncrement) * roundingIncrement : currency(raw) : 0;
    })();

    return {
      member: {
        id: member._id,
        name: member.name,
        memberId: member.memberId,
        shares: currentMemberShares,
        monthlyObligation,
        currentCashoutDue,
        newCashoutDue,
      },
      allocations,
      breakdown: {
        totalAmount,
        principalAmount: totalPrincipal,
        penaltyAmount: totalPenalty,
        advanceAmount: totalAdvance,
        cashoutChargePaid,
        unpaidCashoutCharge: newlyUnpaidCashoutCharge,
        penaltyWaived: penaltyWaiverAmount,
        cashoutChargeWaived: cashoutWaiverAmount,
      },
      gateway: {
        channel: gatewayChannel,
        ratePercentage: gatewayRate.cashoutRatePercentage,
        fixedFee: gatewayRate.fixedFee,
        roundingIncrement,
        rawCharge: rawGatewayCharge,
        requiredCharge: requiredCashoutCharge,
      },
      dueSummary: {
        previousMonthsPrincipal: pastPrincipalDue,
        previousMonthsPenalty: pastPenaltyDue,
        currentMonthPayable: currentPrincipalDue,
        currentMonthPenalty: currentPenaltyDueAfterWaiver,
        carriedCashoutCharge: currentCashoutDue,
        estimatedCashoutCharge: requiredChargeForCurrentDue,
        totalDue: pastPrincipalDue + pastPenaltyDue + currentPrincipalDue + currentPenaltyDueAfterWaiver + newCashoutDue,
      },
      coverage: {
        coversFrom,
        coversTo,
      },
      waivers: {
        penaltyAmount: penaltyWaiverAmount,
        cashoutAmount: cashoutWaiverAmount,
        reason: waiverReason,
        penaltyByMonth: penaltyWaiversByMonth,
      },
    };
  }

  /**
   * Record Official Payment & Execute Allocations
   * Creates Payment, Allocations, CustodyMovement, updates Ledgers & Balances atomically.
   */
  static async recordPayment(
    input: {
      memberId: string;
      receiverId: string;
      custodyAccountId: string;
      paymentDate?: string | Date;
      totalAmount: number;
      paymentMethod: PaymentMethod;
      cashoutChargePaid?: number;
      penaltyWaiverAmount?: number;
      cashoutWaiverAmount?: number;
      waiverReason?: string;
      transactionReference?: string;
      receiptId?: string;
      paymentReceiptId?: string | Types.ObjectId;
      notes?: string;
    },
    actingUser: IUser
  ) {
    const { memberId, receiverId, custodyAccountId, totalAmount, paymentMethod } = input;

    if (!totalAmount || totalAmount <= 0) {
      throw createError('Payment total amount must be greater than 0', 400);
    }

    const member = await Member.findById(memberId);
    if (!member) {
      throw createError('Member not found', 404);
    }

    const custodyAccount = await CustodyAccount.findById(custodyAccountId);
    if (!custodyAccount || !custodyAccount.isActive) {
      throw createError('Destination custody account not found or inactive', 400);
    }
    const actingUserId = (actingUser as unknown as { _id?: Types.ObjectId; linkedGatewayChannels?: CustodyChannel[]; accountantType?: string | null })._id;
    const configuredGateways = (actingUser as unknown as { linkedGatewayChannels?: CustodyChannel[] }).linkedGatewayChannels || [];
    if (configuredGateways.length > 0 && !configuredGateways.includes(custodyAccount.channel)) {
      throw createError(`Your staff profile is not permitted to receive payments through ${custodyAccount.channel}.`, 403);
    }
    if (actingUser.accountantType && actingUserId && String(custodyAccount.holderId || '') !== String(actingUserId)) {
      throw createError('Accountants can record collections only in their own assigned custody accounts.', 403);
    }

    const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
    const currentYearMonth = toYearMonth(paymentDate);

    // Resolve Primary Accountant Moin Uddin only when receiverId is not explicitly specified
    let finalReceiverId = receiverId;
    if (!finalReceiverId) {
      const moinUser = await User.findOne({
        $or: [
          { accountantType: AccountantType.PRIMARY },
          { email: 'admin@nsfoundation.org' },
          { designation: MemberDesignation.ACCOUNTANT },
        ],
      }).select('_id').lean();
      if (moinUser) {
        finalReceiverId = String(moinUser._id);
      }
    }

    // 1. Calculate authoritative allocations
    const preview = await this.calculatePaymentPreview({
      memberId,
      paymentDate,
      totalAmount,
      cashoutChargePaid: input.cashoutChargePaid,
      penaltyWaiverAmount: input.penaltyWaiverAmount,
      cashoutWaiverAmount: input.cashoutWaiverAmount,
      waiverReason: input.waiverReason,
      paymentMethod,
      custodyAccountId,
    });

    // 2. Generate formatted sequential Receipt Number: RCP-YYYYMM-XXXX
    const prefix = `RCP-${currentYearMonth.replace('-', '')}`;
    const latestPayment = await Payment.findOne({
      receiptNumber: { $regex: `^${prefix}` },
    }).sort({ receiptNumber: -1 });

    let nextSeq = 1;
    if (latestPayment?.receiptNumber) {
      const parts = latestPayment.receiptNumber.split('-');
      const lastSeq = parseInt(parts[parts.length - 1], 10);
      if (!isNaN(lastSeq)) {
        nextSeq = lastSeq + 1;
      }
    }

    let receiptNumber = '';
    while (true) {
      const candidate = `${prefix}-${String(nextSeq).padStart(4, '0')}`;
      const exists = await Payment.exists({ receiptNumber: candidate });
      if (!exists) {
        receiptNumber = candidate;
        break;
      }
      nextSeq += 1;
    }

    // 3. Create Payment record
    const payment = await Payment.create({
      receiptNumber,
      memberId: member._id,
      receiverId: finalReceiverId,
      custodyAccountId: custodyAccount._id,
      paymentDate,
      totalAmount,
      principalAmount: preview.breakdown.principalAmount,
      penaltyAmount: preview.breakdown.penaltyAmount,
      cashoutCharge: preview.breakdown.cashoutChargePaid,
      unpaidCashoutCharge: preview.breakdown.unpaidCashoutCharge,
      penaltyWaived: preview.breakdown.penaltyWaived,
      cashoutChargeWaived: preview.breakdown.cashoutChargeWaived,
      waiverReason: preview.waivers.reason,
      advanceAmount: preview.breakdown.advanceAmount,
      paymentMethod,
      transactionReference: input.transactionReference || '',
      receiptId: input.receiptId || null,
      paymentReceiptId: input.paymentReceiptId || null,
      status: PaymentStatus.COLLECTED,
      notes: input.notes || '',
    });

    // 4. Create Immutable Payment Allocations
    const allocationDocs = preview.allocations.map((a) => ({
      paymentId: payment._id,
      memberId: member._id,
      targetMonth: a.targetMonth,
      allocationType: a.allocationType,
      amount: a.amount,
    }));

    if (allocationDocs.length > 0) {
      await PaymentAllocation.insertMany(allocationDocs);
    }

    // 5. Update/Upsert MonthlyLedger for affected months
    const affectedMonths = Array.from(new Set([
      ...preview.allocations.map((a) => a.targetMonth),
      ...preview.waivers.penaltyByMonth.map((waiver) => waiver.month),
    ]));
    for (const month of affectedMonths) {
      const monthAllocations = preview.allocations.filter((a) => a.targetMonth === month);
      const principalAlloc = monthAllocations
        .filter(
          (a) =>
            a.allocationType === AllocationType.PRINCIPAL ||
            a.allocationType === AllocationType.PREVIOUS_DUE ||
            a.allocationType === AllocationType.ADVANCE
        )
        .reduce((sum, a) => sum + a.amount, 0);

      const penaltyAlloc = monthAllocations
        .filter((a) => a.allocationType === AllocationType.PENALTY)
        .reduce((sum, a) => sum + a.amount, 0);
      const penaltyWaived = preview.waivers.penaltyByMonth
        .filter((waiver) => waiver.month === month)
        .reduce((sum, waiver) => sum + waiver.amount, 0);

      const shareCount = await this.getMemberShareCount(member._id, month);
      const monthlyObligation = shareCount * (await getMonthlyShareValue());

      const existingLedger = await MonthlyLedger.findOne({ memberId: member._id, month });
      if (existingLedger) {
        existingLedger.principalPaid += principalAlloc;
        existingLedger.penaltyPaid += penaltyAlloc;
        existingLedger.penaltyWaived = (existingLedger.penaltyWaived || 0) + penaltyWaived;
        if (
          existingLedger.principalPaid >= existingLedger.principalDue
          && existingLedger.penaltyPaid + (existingLedger.penaltyWaived || 0) >= existingLedger.penaltyDue
        ) {
          existingLedger.status = MonthlyLedgerStatus.PAID;
        } else {
          existingLedger.status = MonthlyLedgerStatus.PARTIAL;
        }
        existingLedger.lastRebuiltAt = new Date();
        await existingLedger.save();
      } else {
        const penaltyDueForNewLedger = month === currentYearMonth
          ? preview.dueSummary.currentMonthPenalty + penaltyWaived
          : penaltyAlloc;
        const isPaid = principalAlloc >= monthlyObligation && penaltyAlloc + penaltyWaived >= penaltyDueForNewLedger;
        await MonthlyLedger.create({
          memberId: member._id,
          month,
          shareCount,
          principalDue: monthlyObligation,
          penaltyDue: penaltyDueForNewLedger,
          principalPaid: principalAlloc,
          penaltyPaid: penaltyAlloc,
          penaltyWaived,
          advanceApplied: month > currentYearMonth ? principalAlloc : 0,
          excessAdvance: 0,
          status: isPaid ? MonthlyLedgerStatus.PAID : MonthlyLedgerStatus.PARTIAL,
          lastRebuiltAt: new Date(),
        });
      }
    }

    // 6. Update Member's cashoutDue
    member.cashoutDue = preview.member.newCashoutDue;
    await member.save();

    if (preview.breakdown.unpaidCashoutCharge && preview.breakdown.unpaidCashoutCharge > 0) {
      const paymentMonth = toYearMonth(paymentDate);
      const paymentMonthLedger = await MonthlyLedger.findOne({ memberId: member._id, month: paymentMonth });
      if (paymentMonthLedger) {
        paymentMonthLedger.cashoutDue = (paymentMonthLedger.cashoutDue || 0) + preview.breakdown.unpaidCashoutCharge;
        await paymentMonthLedger.save();
      } else {
        const shareCount = await this.getMemberShareCount(member._id, paymentMonth);
        const monthlyObligation = shareCount * (await getMonthlyShareValue());
        await MonthlyLedger.create({
          memberId: member._id,
          month: paymentMonth,
          shareCount,
          principalDue: monthlyObligation,
          penaltyDue: 0,
          cashoutDue: preview.breakdown.unpaidCashoutCharge,
          principalPaid: 0,
          penaltyPaid: 0,
          excessAdvance: 0,
          status: MonthlyLedgerStatus.DUE,
          lastRebuiltAt: new Date(),
        });
      }
    }

    // 7. Create verified CustodyMovement (docs/fianl-docs_analysis_report.md Section B)
    await CustodyMovement.create({
      custodyAccountId: custodyAccount._id,
      movementType: MovementType.IN,
      amount: totalAmount,
      sourceType: MovementSourceType.MEMBER_PAYMENT,
      sourceRefId: payment._id,
      date: paymentDate,
      description: `Collection from ${member.name} (${member.memberId}) - ${receiptNumber} [${paymentMethod}]`,
      performedBy: (actingUser as unknown as { _id: Types.ObjectId })._id || finalReceiverId,
    });

    // 8. Update CustodyAccount.cachedBalance derived from ledger
    const totalIn = await CustodyMovement.aggregate([
      { $match: { custodyAccountId: custodyAccount._id, movementType: MovementType.IN } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    const totalOut = await CustodyMovement.aggregate([
      { $match: { custodyAccountId: custodyAccount._id, movementType: MovementType.OUT } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    const balance = (totalIn[0]?.total || 0) - (totalOut[0]?.total || 0);
    custodyAccount.cachedBalance = balance;
    await custodyAccount.save();

    // 9. Audit Log
    await AuditLog.create({
      performedBy: (actingUser as unknown as { _id: Types.ObjectId })._id || finalReceiverId,
      action: 'COLLECT_MEMBER_PAYMENT',
      entityName: 'Payment',
      entityId: payment._id,
      afterState: {
        receiptNumber,
        memberId: member._id,
        memberName: member.name,
        totalAmount,
        principalAmount: payment.principalAmount,
        penaltyAmount: payment.penaltyAmount,
        cashoutCharge: payment.cashoutCharge,
        penaltyWaived: payment.penaltyWaived,
        cashoutChargeWaived: payment.cashoutChargeWaived,
        waiverReason: payment.waiverReason,
        advanceAmount: payment.advanceAmount,
        custodyAccount: custodyAccount.name,
        paymentMethod,
      },
      reason: `Recorded member contribution payment ${receiptNumber}`,
    });

    return {
      payment,
      allocations: preview.allocations,
      coverage: preview.coverage,
      receiptNumber,
    };
  }

  /**
   * Analytics & Aggregations
   * Supports filtering by all-time, daily, monthly, yearly intervals, Accountant, and Payment Method.
   */
  static async getPaymentStats(filters: {
    timeframe?: 'all' | 'daily' | 'monthly' | 'yearly';
    date?: string; // YYYY-MM-DD for daily, YYYY-MM for monthly, YYYY for yearly
    receiverId?: string;
    paymentMethod?: string;
  }) {
    const timeframe = filters.timeframe || 'all';
    const matchQuery: Record<string, unknown> = {
      status: { $ne: PaymentStatus.CANCELLED },
    };

    // Receiver / Accountant filter (supports comma-separated IDs for multi-account Primary Accountant)
    if (filters.receiverId && filters.receiverId !== 'ALL') {
      const ids = String(filters.receiverId)
        .split(',')
        .map((s) => s.trim())
        .filter((s) => mongoose.Types.ObjectId.isValid(s));
      if (ids.length === 1) {
        matchQuery.receiverId = new mongoose.Types.ObjectId(ids[0]);
      } else if (ids.length > 1) {
        matchQuery.receiverId = { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) };
      }
    }

    // Payment method filter
    if (filters.paymentMethod && filters.paymentMethod !== 'ALL') {
      matchQuery.paymentMethod = filters.paymentMethod;
    }

    // Date range filter
    const now = new Date();
    let startDate: Date | undefined;
    let endDate: Date | undefined;

    if (timeframe === 'all') {
      // Intentionally no payment-date predicate: the overview must reconcile
      // with the full receipt and payment-history ledger.
    } else if (timeframe === 'daily') {
      const target = filters.date ? new Date(filters.date) : now;
      startDate = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 0, 0, 0);
      endDate = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 23, 59, 59, 999);
    } else if (timeframe === 'yearly') {
      const year = filters.date ? parseInt(filters.date, 10) : now.getFullYear();
      startDate = new Date(year, 0, 1);
      endDate = new Date(year, 11, 31, 23, 59, 59, 999);
    } else {
      // Monthly (default)
      const dateParts = (filters.date || toYearMonth(now)).split('-').map(Number);
      const y = dateParts[0];
      const m = dateParts[1] - 1;
      startDate = new Date(y, m, 1);
      endDate = new Date(y, m + 1, 0, 23, 59, 59, 999);
    }

    if (startDate && endDate) {
      matchQuery.paymentDate = { $gte: startDate, $lte: endDate };
    }

    // Determine the latest input month from payments in the system
    const latestPayment = await Payment.findOne({ status: { $ne: PaymentStatus.CANCELLED } })
      .sort({ paymentDate: -1 })
      .select('paymentDate')
      .lean();
    const latestSystemMonth = latestPayment ? toYearMonth(new Date(latestPayment.paymentDate)) : '2025-04';

    const ledgerMatchQuery: Record<string, unknown> = {};
    let includeCashout = false;

    if (timeframe === 'monthly') {
      const targetMonth = filters.date || latestSystemMonth;
      if (targetMonth > latestSystemMonth) {
        ledgerMatchQuery.month = '__NONE__';
      } else {
        ledgerMatchQuery.month = targetMonth;
        includeCashout = targetMonth === latestSystemMonth;
      }
    } else if (timeframe === 'yearly') {
      const targetYear = filters.date || latestSystemMonth.slice(0, 4);
      const systemYear = latestSystemMonth.slice(0, 4);
      if (targetYear > systemYear) {
        ledgerMatchQuery.month = '__NONE__';
      } else {
        const startMonth = `${targetYear}-01`;
        const endMonth = targetYear === systemYear ? latestSystemMonth : `${targetYear}-12`;
        ledgerMatchQuery.month = { $gte: startMonth, $lte: endMonth };
        includeCashout = targetYear === systemYear;
      }
    } else if (timeframe === 'daily') {
      const targetMonth = filters.date ? filters.date.slice(0, 7) : latestSystemMonth;
      if (targetMonth > latestSystemMonth) {
        ledgerMatchQuery.month = '__NONE__';
      } else {
        ledgerMatchQuery.month = targetMonth;
        includeCashout = targetMonth === latestSystemMonth;
      }
    } else {
      // 'all' time: from January 2024 to the latest input month in the system (never calculates into 2026!)
      ledgerMatchQuery.month = { $gte: '2024-01', $lte: latestSystemMonth };
      includeCashout = true;
    }

    // 1. Live receipt aggregations. These are queried after every posted
    // payment; no analytics value is cached in the application process.
    const [overall, byMethod, byAccountant, dueLedgers, cashoutDues] = await Promise.all([
      Payment.aggregate([
      { $match: matchQuery },
      {
        $group: {
          _id: null,
          totalReceived: { $sum: '$totalAmount' },
          totalPrincipal: { $sum: '$principalAmount' },
          totalPenalty: { $sum: '$penaltyAmount' },
          totalAdvance: { $sum: '$advanceAmount' },
          totalCashoutCharge: { $sum: '$cashoutCharge' },
          totalUnpaidCashout: { $sum: '$unpaidCashoutCharge' },
          count: { $sum: 1 },
        },
      },
      ]),

      // 2. Breakdown by Payment Method (bKash, Nagad, Cash, Bank)
      Payment.aggregate([
      { $match: matchQuery },
      {
        $group: {
          _id: '$paymentMethod',
          total: { $sum: '$totalAmount' },
          count: { $sum: 1 },
        },
      },
      ]),

      // 3. Live accountant collections aggregation with payment details for accurate 2024 vs 2025+ custodian assignment
      Payment.aggregate([
        { $match: matchQuery },
        {
          $group: {
            _id: {
              receiverId: '$receiverId',
              custodyAccountId: '$custodyAccountId',
              is2025OrLater: { $gte: ['$paymentDate', new Date('2025-01-01')] },
            },
            total: { $sum: '$totalAmount' },
            principal: { $sum: '$principalAmount' },
            penalty: { $sum: '$penaltyAmount' },
            advance: { $sum: '$advanceAmount' },
            cashout: { $sum: '$cashoutCharge' },
            count: { $sum: 1 },
          },
        },
      ]),

      // Outstanding ledger parts are dynamically scoped to the selected timeframe
      // and capped at the latest input month so future un-entered months are never calculated.
      MonthlyLedger.find(ledgerMatchQuery).select('principalDue penaltyDue principalPaid penaltyPaid penaltyWaived').lean(),
      includeCashout
        ? Member.aggregate([
            { $match: { cashoutDue: { $gt: 0 } } },
            { $group: { _id: null, total: { $sum: '$cashoutDue' }, count: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
    ]);

    // Fetch specifically the designated accountants:
    // 1. Primary Accountant: Moin Uddin (AccountantType.PRIMARY / designation: ACCOUNTANT)
    // 2. Assistant Accountant: Nurul Islam Samrat (AccountantType.ASSISTANT / designation: ASSISTANT_ACCOUNTANT)
    // Board members (Director Shuvo, President Shahidul/Safiqul, GS Nayem, Convener Mannan/Hannan)
    // are governing body officials and MUST NOT be classified or displayed as accountants.
    const [allStaff, allCustodyAccounts] = await Promise.all([
      User.find({
        $or: [
          { accountantType: { $in: [AccountantType.PRIMARY, AccountantType.ASSISTANT] } },
          { designation: { $in: [MemberDesignation.ACCOUNTANT, MemberDesignation.ASSISTANT_ACCOUNTANT] } },
          { email: { $in: ['admin@nsfoundation.org', 'assistant@nsfoundation.org'] } },
          { name: { $regex: /Moin|Samrat/i } },
        ],
      })
        .select('_id name email role accountantType designation')
        .lean(),
      CustodyService.getCustodyAccounts({ isActive: true }).catch(() => []),
    ]);

    // Strictly filter out any board members and deduplicate to the two official accountants
    const filteredAccountants = (allStaff || []).filter((staff: any) => {
      const desig = staff.designation;
      if (
        desig === MemberDesignation.DIRECTOR ||
        desig === MemberDesignation.PRESIDENT ||
        desig === MemberDesignation.GENERAL_SECRETARY ||
        desig === MemberDesignation.CONVENER ||
        desig === MemberDesignation.GENERAL_MEMBER
      ) {
        return false;
      }
      const staffNameLower = String(staff.name || '').toLowerCase();
      const emailLower = String(staff.email || '').toLowerCase();
      if (emailLower.includes('.rbac@') || emailLower.includes('.fresh@') || emailLower.includes('.test@') || staffNameLower === 'test user') {
        return false;
      }
      const isMoin = staffNameLower.includes('moin') || emailLower.includes('admin@nsfoundation') || staff.accountantType === AccountantType.PRIMARY || desig === MemberDesignation.ACCOUNTANT;
      const isSamrat = staffNameLower.includes('samrat') || emailLower.includes('assistant@nsfoundation') || staff.accountantType === AccountantType.ASSISTANT || desig === MemberDesignation.ASSISTANT_ACCOUNTANT;
      return isMoin || isSamrat;
    });

    const primaryStaff =
      filteredAccountants.find((s: any) => String(s.email || '').toLowerCase() === 'admin@nsfoundation.org') ||
      filteredAccountants.find((s: any) => s.accountantType === AccountantType.PRIMARY || String(s.name || '').toLowerCase().includes('moin'));
    const assistantStaff =
      filteredAccountants.find((s: any) => String(s.email || '').toLowerCase() === 'assistant@nsfoundation.org') ||
      filteredAccountants.find((s: any) => s.accountantType === AccountantType.ASSISTANT || String(s.name || '').toLowerCase().includes('samrat'));
    const designatedAccountants = [primaryStaff, assistantStaff].filter(Boolean);

    const samratStaff = designatedAccountants.find((s: any) => {
      const nameLower = String(s.name || '').toLowerCase();
      const emailLower = String(s.email || '').toLowerCase();
      return nameLower.includes('samrat') || emailLower.includes('assistant') || s.accountantType === AccountantType.ASSISTANT;
    });
    const samratIdStr = samratStaff ? String(samratStaff._id) : '';

    const samratCustodyIds = new Set(
      allCustodyAccounts
        .filter((acc: any) => {
          const hId = acc.holderId?._id ? String(acc.holderId._id) : String(acc.holderId || '');
          const nLower = String(acc.name || '').toLowerCase();
          return hId === samratIdStr || nLower.includes('samrat') || acc.channel === CustodyChannel.NAGAD;
        })
        .map((a: any) => String(a._id))
    );

    // Dynamic 2025+ Custody Attribution:
    // In 2024, Assistant Accountant Samrat collected official payments.
    // From 2025 onwards, Primary Accountant Moin Uddin is the custodian of all society collections.
    const moinAgg = { total: 0, principal: 0, penalty: 0, advance: 0, cashout: 0, count: 0 };
    const samratAgg = { total: 0, principal: 0, penalty: 0, advance: 0, cashout: 0, count: 0 };

    for (const item of byAccountant || []) {
      const recIdStr = String(item._id?.receiverId || '');
      const accIdStr = String(item._id?.custodyAccountId || '');
      const is2025OrLater = Boolean(item._id?.is2025OrLater);

      const isSamratPayment = !is2025OrLater
        ? (recIdStr === samratIdStr || samratCustodyIds.has(accIdStr))
        : (recIdStr === samratIdStr && samratCustodyIds.has(accIdStr));

      const target = isSamratPayment ? samratAgg : moinAgg;
      target.total += Number(item.total || 0);
      target.principal += Number(item.principal || 0);
      target.penalty += Number(item.penalty || 0);
      target.advance += Number(item.advance || 0);
      target.cashout += Number(item.cashout || 0);
      target.count += Number(item.count || 0);
    }

    // Merge collection stats and active custody accounts for Moin and Samrat
    const enrichedAccountants = designatedAccountants.map((staff: any) => {
      const staffIdStr = String(staff._id);
      const staffNameLower = String(staff.name || '').toLowerCase();
      const emailLower = String(staff.email || '').toLowerCase();
      const isPrimary =
        staffNameLower.includes('moin') ||
        emailLower.includes('admin@nsfoundation') ||
        staff.designation === MemberDesignation.ACCOUNTANT ||
        staff.accountantType === AccountantType.PRIMARY;

      const accountantType = isPrimary ? AccountantType.PRIMARY : AccountantType.ASSISTANT;
      const agg = isPrimary ? moinAgg : samratAgg;

      const accounts = allCustodyAccounts.filter((acc: any) => {
        const holderIdStr = acc.holderId?._id
          ? String(acc.holderId._id)
          : acc.holderId
          ? String(acc.holderId)
          : '';
        const accNameLower = String(acc.name || '').toLowerCase();

        // Exclude external partner wallets
        if (acc.accountType === AccountType.EXTERNAL_WALLET || accNameLower.includes('partner') || (accNameLower.includes('wallet') && !accNameLower.includes('samrat'))) {
          return false;
        }

        if (isPrimary) {
          // Primary Accountant (Moin Uddin)
          if (holderIdStr === staffIdStr) return true;
          if (accNameLower.includes('samrat') || accNameLower.includes('assistant')) return false;
          if (accNameLower.includes('moin') || accNameLower.includes('primary') || acc.channel === CustodyChannel.BANK || accNameLower.includes('ibbl') || accNameLower.includes('petty cash') || accNameLower.includes('merchant')) {
            return true;
          }
          return false;
        } else {
          // Assistant Accountant (Nurul Islam Samrat)
          if (holderIdStr === staffIdStr) return true;
          if (accNameLower.includes('samrat') || accNameLower.includes('assistant') || acc.channel === CustodyChannel.NAGAD) {
            return true;
          }
          return false;
        }
      });

      const custodyBalance = accounts.reduce(
        (sum: number, acc: any) => sum + Number(acc.derivedBalance || 0),
        0
      );

      return {
        _id: staff._id,
        name: staff.name,
        email: staff.email,
        role: staff.role,
        designation: staff.designation,
        accountantType,
        total: Number(agg.total || 0),
        principal: Number(agg.principal || 0),
        penalty: Number(agg.penalty || 0),
        advance: Number(agg.advance || 0),
        cashout: Number(agg.cashout || 0),
        count: Number(agg.count || 0),
        custodyBalance: Math.round(custodyBalance * 100) / 100,
        custodyAccounts: accounts.map((acc: any) => ({
          _id: acc._id,
          name: acc.name,
          channel: acc.channel,
          balance: Number(acc.derivedBalance || 0),
        })),
      };
    });

    // Sort: PRIMARY (Moin) first, ASSISTANT (Samrat) second
    enrichedAccountants.sort((a, b) => {
      if (a.accountantType === AccountantType.PRIMARY) return -1;
      if (b.accountantType === AccountantType.PRIMARY) return 1;
      return 0;
    });

    // When scoped/filtered to a specific accountant, return only that accountant in byAccountant
    const receiverIdSet =
      filters.receiverId && filters.receiverId !== 'ALL'
        ? new Set(String(filters.receiverId).split(',').map((s) => s.trim()).filter(Boolean))
        : null;
    const scopedByAccountant = receiverIdSet
      ? enrichedAccountants.filter((a) => receiverIdSet.has(String(a._id)))
      : enrichedAccountants;

    const dueSummary = dueLedgers.reduce(
      (summary, ledger) => {
        summary.principal += Math.max(0, Number(ledger.principalDue || 0) - Number(ledger.principalPaid || 0));
        summary.penalty += Math.max(0, Number(ledger.penaltyDue || 0) - Number(ledger.penaltyPaid || 0) - Number(ledger.penaltyWaived || 0));
        return summary;
      },
      { principal: 0, penalty: 0 }
    );
    const cashout = Number(cashoutDues[0]?.total || 0);

    return {
      timeframe,
      dateRange: startDate && endDate ? { startDate, endDate } : null,
      totals: overall[0] || {
        totalReceived: 0,
        totalPrincipal: 0,
        totalPenalty: 0,
        totalAdvance: 0,
        totalCashoutCharge: 0,
        totalUnpaidCashout: 0,
        count: 0,
      },
      dueSummary: {
        principal: currency(dueSummary.principal),
        penalty: currency(dueSummary.penalty),
        cashout,
        total: currency(dueSummary.principal + dueSummary.penalty + cashout),
        cashoutMemberCount: Number(cashoutDues[0]?.count || 0),
      },
      byMethod: byMethod.reduce<Record<string, { total: number; count: number }>>((acc, item) => {
        acc[item._id] = { total: item.total, count: item.count };
        return acc;
      }, {}),
      byAccountant: scopedByAccountant,
    };
  }

  /**
   * List Payments with Search and Filters
   */
  static async getPayments(query: {
    page?: number;
    limit?: number;
    search?: string;
    receiverId?: string;
    paymentMethod?: string;
    year?: string;
    month?: string;
    day?: string;
    memberId?: string;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 15));
    const skip = (page - 1) * limit;

    // Deleted receipts are retained as cancelled audit records, but are not
    // shown in the active payment-history list or its totals.
    const andConditions: Record<string, unknown>[] = [
      { status: { $ne: PaymentStatus.CANCELLED } },
    ];

    if (query.memberId) {
      andConditions.push({ memberId: query.memberId });
    }

    if (query.receiverId && query.receiverId !== 'ALL') {
      const ids = String(query.receiverId)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (ids.length === 1) {
        andConditions.push({ receiverId: ids[0] });
      } else if (ids.length > 1) {
        andConditions.push({ receiverId: { $in: ids } });
      }
    }

    if (query.paymentMethod && query.paymentMethod !== 'ALL') {
      andConditions.push({ paymentMethod: query.paymentMethod });
    }

    if (query.day && /^\d{4}-\d{2}-\d{2}$/.test(query.day)) {
      const [y, m, d] = query.day.split('-').map(Number);
      andConditions.push({
        paymentDate: {
          $gte: new Date(y, m - 1, d),
          $lt: new Date(y, m - 1, d + 1),
        },
      });
    } else if (query.month) {
      const [y, m] = query.month.split('-').map(Number);
      andConditions.push({
        paymentDate: {
          $gte: new Date(y, m - 1, 1),
          $lt: new Date(y, m, 1),
        },
      });
    } else if (query.year && /^\d{4}$/.test(query.year)) {
      const year = Number(query.year);
      andConditions.push({
        paymentDate: {
          $gte: new Date(year, 0, 1),
          $lt: new Date(year + 1, 0, 1),
        },
      });
    }

    if (query.search && query.search.trim()) {
      const term = query.search.trim();
      const matchingMembers = await Member.find({
        $or: [
          { name: { $regex: term, $options: 'i' } },
          { memberId: { $regex: term, $options: 'i' } },
          { phone: { $regex: term, $options: 'i' } },
        ],
      }).select('_id');

      andConditions.push({
        $or: [
          { receiptNumber: { $regex: term, $options: 'i' } },
          { transactionReference: { $regex: term, $options: 'i' } },
          { memberId: { $in: matchingMembers.map((m) => m._id) } },
        ],
      });
    }

    const filter: Record<string, unknown> =
      andConditions.length > 1 ? { $and: andConditions } : andConditions[0] || {};

    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .populate('memberId', 'name memberId phone linkedPhones')
        .populate('receiverId', 'name email accountantType')
        .populate('custodyAccountId', 'name channel accountNumber')
        .populate('paymentReceiptId', 'receiptId originalFilename mimeType byteSize status')
        .sort({ paymentDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Payment.countDocuments(filter),
    ]);

    // Backfill receiptId for older records if posted via OCR
    const paymentsWithoutReceipt = payments.filter((p) => !p.receiptId && !(p as any).paymentReceiptId);
    if (paymentsWithoutReceipt.length > 0) {
      const ids = paymentsWithoutReceipt.map((p) => p._id);
      const linked = await PaymentReceipt.find({ paymentId: { $in: ids } })
        .select('receiptId paymentId')
        .lean();
      if (linked.length > 0) {
        const map = new Map(linked.map((l) => [String(l.paymentId), l.receiptId]));
        for (const p of payments) {
          if (!p.receiptId && map.has(String(p._id))) {
            (p as any).receiptId = map.get(String(p._id));
          }
        }
      }
    }

    return {
      payments,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Get single Payment with all Allocations for Receipt view
   */
  static async getPaymentDetails(paymentId: string) {
    const payment = await Payment.findById(paymentId)
      .populate('memberId', 'name memberId phone address linkedPhones')
      .populate('receiverId', 'name email accountantType phone')
      .populate('custodyAccountId', 'name channel accountNumber')
      .populate('paymentReceiptId', 'receiptId originalFilename mimeType byteSize status');

    if (!payment) {
      throw createError('Payment receipt not found', 404);
    }

    if (!payment.receiptId && !(payment as any).paymentReceiptId) {
      const linked = await PaymentReceipt.findOne({ paymentId: payment._id })
        .select('receiptId')
        .lean();
      if (linked) {
        (payment as any).receiptId = linked.receiptId;
      }
    }

    const allocations = await PaymentAllocation.find({ paymentId: payment._id }).sort({
      targetMonth: 1,
    });

    return {
      payment,
      allocations,
    };
  }

  /**
   * Corrects non-financial receipt metadata without changing the payment amount,
   * allocations, or custody movement.
   */
  static async updatePaymentMetadata(
    paymentId: string,
    input: { transactionReference?: string; notes?: string },
    actingUser: IUser
  ) {
    const payment = await Payment.findById(paymentId);
    if (!payment) throw createError('Payment receipt not found', 404);
    if (payment.status === PaymentStatus.CANCELLED) throw createError('A voided payment cannot be edited.', 409);

    const beforeState = { transactionReference: payment.transactionReference || '', notes: payment.notes || '' };
    if (input.transactionReference !== undefined) payment.transactionReference = input.transactionReference.trim();
    if (input.notes !== undefined) payment.notes = input.notes.trim();
    await payment.save();

    await AuditLog.create({
      performedBy: (actingUser as any)._id,
      action: 'EDIT_PAYMENT_METADATA',
      entityName: 'Payment',
      entityId: payment._id,
      beforeState,
      afterState: { transactionReference: payment.transactionReference || '', notes: payment.notes || '' },
      reason: `Corrected non-financial payment metadata for ${payment.receiptNumber}`,
    });
    return payment;
  }

  /**
   * A financial receipt correction is represented as an audited replacement:
   * the original receipt is voided with its compensating custody movement and
   * a freshly allocated receipt is posted from the edited form values.
   */
  static async replacePayment(
    paymentId: string,
    input: {
      memberId: string;
      receiverId: string;
      custodyAccountId: string;
      paymentDate?: string | Date;
      totalAmount: number;
      paymentMethod: PaymentMethod;
      cashoutChargePaid?: number;
      penaltyWaiverAmount?: number;
      cashoutWaiverAmount?: number;
      waiverReason?: string;
      transactionReference?: string;
      notes?: string;
    },
    actingUser: IUser
  ) {
    const original = await Payment.findById(paymentId);
    if (!original) throw createError('Payment receipt not found', 404);
    if (original.status === PaymentStatus.CANCELLED) throw createError('A voided payment cannot be edited.', 409);

    // Validate the replacement before reversing the existing financial record.
    await this.calculatePaymentPreview({
      memberId: input.memberId,
      paymentDate: input.paymentDate,
      totalAmount: input.totalAmount,
      paymentMethod: input.paymentMethod,
      custodyAccountId: input.custodyAccountId,
      cashoutChargePaid: input.cashoutChargePaid,
      penaltyWaiverAmount: input.penaltyWaiverAmount,
      cashoutWaiverAmount: input.cashoutWaiverAmount,
      waiverReason: input.waiverReason,
    });

    await this.voidPayment(paymentId, `Replaced through receipt editor.`, actingUser);
    const replacement = await this.recordPayment(input, actingUser);
    await AuditLog.create({
      performedBy: (actingUser as any)._id,
      action: 'REPLACE_MEMBER_PAYMENT',
      entityName: 'Payment',
      entityId: replacement.payment._id,
      beforeState: { receiptNumber: original.receiptNumber, paymentId: original._id },
      afterState: { receiptNumber: replacement.payment.receiptNumber, paymentId: replacement.payment._id },
      reason: `Replaced receipt ${original.receiptNumber} with ${replacement.payment.receiptNumber}.`,
    });
    return replacement;
  }

  /**
   * A posted payment is never physically deleted. This provides an auditable
   * void with a compensating custody OUT. It may be used from the history
   * delete action for any active receipt.
   */
  static async voidPayment(paymentId: string, reason: string, actingUser: IUser) {
    const payment = await Payment.findById(paymentId);
    if (!payment) throw createError('Payment receipt not found', 404);
    if (payment.status === PaymentStatus.CANCELLED) throw createError('This payment has already been voided.', 409);
    if (!reason || reason.trim().length < 5) throw createError('A void reason of at least 5 characters is required.', 400);
    const allocations = await PaymentAllocation.find({ paymentId: payment._id });
    for (const allocation of allocations) {
      const ledger = await MonthlyLedger.findOne({ memberId: payment.memberId, month: allocation.targetMonth });
      if (!ledger) continue;
      if ([AllocationType.PRINCIPAL, AllocationType.PREVIOUS_DUE, AllocationType.ADVANCE].includes(allocation.allocationType)) {
        ledger.principalPaid = Math.max(0, ledger.principalPaid - allocation.amount);
      } else if (allocation.allocationType === AllocationType.PENALTY) {
        ledger.penaltyPaid = Math.max(0, ledger.penaltyPaid - allocation.amount);
      }
      ledger.status = ledger.principalPaid >= ledger.principalDue
        && ledger.penaltyPaid + (ledger.penaltyWaived || 0) >= ledger.penaltyDue
        ? MonthlyLedgerStatus.PAID
        : ledger.principalPaid > 0 || ledger.penaltyPaid > 0 ? MonthlyLedgerStatus.PARTIAL : MonthlyLedgerStatus.DUE;
      ledger.lastRebuiltAt = new Date();
      await ledger.save();
    }

    const member = await Member.findById(payment.memberId);
    if (!member) throw createError('Member not found', 404);
    let remainingPenaltyWaiver = payment.penaltyWaived || 0;
    if (remainingPenaltyWaiver > 0) {
      const waivedLedgers = await MonthlyLedger.find({ memberId: payment.memberId, penaltyWaived: { $gt: 0 } }).sort({ month: 1 });
      for (const ledger of waivedLedgers) {
        if (remainingPenaltyWaiver <= 0) break;
        const reversed = Math.min(remainingPenaltyWaiver, ledger.penaltyWaived || 0);
        ledger.penaltyWaived = Math.max(0, (ledger.penaltyWaived || 0) - reversed);
        ledger.status = ledger.principalPaid >= ledger.principalDue && ledger.penaltyPaid + ledger.penaltyWaived >= ledger.penaltyDue
          ? MonthlyLedgerStatus.PAID
          : ledger.principalPaid > 0 || ledger.penaltyPaid > 0 ? MonthlyLedgerStatus.PARTIAL : MonthlyLedgerStatus.DUE;
        await ledger.save();
        remainingPenaltyWaiver -= reversed;
      }
    }

    const gatewayChannel = paymentMethodChannel(payment.paymentMethod);
    const gatewayRate = await getGatewayRateForChannel(gatewayChannel, payment.paymentDate);
    const paymentBase = Math.max(0, payment.totalAmount - (payment.cashoutCharge || 0));
    const rawCharge = currency(paymentBase * (gatewayRate.cashoutRatePercentage / 100) + gatewayRate.fixedFee);
    const increment = gatewayRate.roundingIncrement ?? 0;
    const requiredCharge = rawCharge > 0
      ? increment > 0 ? Math.ceil(rawCharge / increment) * increment : rawCharge
      : 0;
    member.cashoutDue = Math.max(0, currency((member.cashoutDue || 0) + (payment.cashoutCharge || 0) + (payment.cashoutChargeWaived || 0) - requiredCharge));
    await member.save();

    const custodyAccount = await CustodyAccount.findById(payment.custodyAccountId);
    if (!custodyAccount) throw createError('Payment custody account not found.', 404);
    await CustodyMovement.create({
      custodyAccountId: custodyAccount._id,
      movementType: MovementType.OUT,
      amount: payment.totalAmount,
      sourceType: MovementSourceType.MEMBER_PAYMENT,
      sourceRefId: payment._id,
      date: new Date(),
      description: `Void of member payment ${payment.receiptNumber}: ${reason.trim()}`,
      performedBy: (actingUser as any)._id,
    });
    const movements = await CustodyMovement.aggregate([
      { $match: { custodyAccountId: custodyAccount._id } },
      { $group: { _id: '$movementType', total: { $sum: '$amount' } } },
    ]);
    custodyAccount.cachedBalance = movements.reduce((sum, movement) => sum + (movement._id === MovementType.IN ? movement.total : -movement.total), 0);
    await custodyAccount.save();

    payment.status = PaymentStatus.CANCELLED;
    payment.voidReason = reason.trim();
    payment.voidedAt = new Date();
    payment.voidedBy = (actingUser as any)._id;
    await payment.save();
    await AuditLog.create({
      performedBy: (actingUser as any)._id,
      action: 'VOID_MEMBER_PAYMENT',
      entityName: 'Payment',
      entityId: payment._id,
      beforeState: { status: PaymentStatus.COLLECTED, totalAmount: payment.totalAmount },
      afterState: { status: PaymentStatus.CANCELLED, voidReason: payment.voidReason },
      reason: `Voided ${payment.receiptNumber}: ${payment.voidReason}`,
    });
    return payment;
  }

  /**
   * Penalty Rules & Waivers Management (Admin)
   */
  static async getPenaltyRules() {
    return PenaltyRule.find().sort({ effectiveFrom: -1 });
  }

  static async savePenaltyRule(
    input: {
      effectiveFrom: string;
      effectiveTo?: string | null;
      ratePerShare: number;
      graceDayOfMonth: number;
      description?: string;
    },
    actingUser: IUser
  ) {
    const rule = await PenaltyRule.findOneAndUpdate(
      { effectiveFrom: input.effectiveFrom },
      {
        ...input,
        effectiveTo: input.effectiveTo || null,
      },
      { upsert: true, new: true }
    );

    await AuditLog.create({
      performedBy: (actingUser as unknown as { _id: Types.ObjectId })._id,
      action: 'UPDATE_PENALTY_RULE',
      entityName: 'PenaltyRule',
      entityId: rule._id,
      afterState: rule.toObject(),
      reason: `Updated penalty rule for ${input.effectiveFrom} (${input.ratePerShare} BDT/share)`,
    });

    return rule;
  }

  static async getPenaltyWaivers() {
    return PenaltyWaiver.find().populate('memberId', 'name memberId').sort({ month: -1 });
  }

  static async updatePenaltyRule(id: string, input: { effectiveFrom: string; effectiveTo?: string | null; ratePerShare: number; graceDayOfMonth: number; description?: string }, actingUser: IUser) {
    const before = await PenaltyRule.findById(id);
    if (!before) throw createError('Penalty rule not found.', 404);
    const rule = await PenaltyRule.findByIdAndUpdate(id, { ...input, effectiveTo: input.effectiveTo || null }, { new: true });
    await AuditLog.create({ performedBy: (actingUser as unknown as { _id: Types.ObjectId })._id, action: 'UPDATE_PENALTY_RULE', entityName: 'PenaltyRule', entityId: rule!._id, beforeState: before.toObject(), afterState: rule!.toObject(), reason: `Updated penalty rule ${input.effectiveFrom}.` });
    return rule;
  }

  static async deletePenaltyRule(id: string, actingUser: IUser) {
    const rule = await PenaltyRule.findByIdAndDelete(id);
    if (!rule) throw createError('Penalty rule not found.', 404);
    await AuditLog.create({ performedBy: (actingUser as unknown as { _id: Types.ObjectId })._id, action: 'DELETE_PENALTY_RULE', entityName: 'PenaltyRule', entityId: rule._id, beforeState: rule.toObject(), reason: `Deleted penalty rule ${rule.effectiveFrom}.` });
  }

  static async createPenaltyWaiver(
    input: {
      month: string;
      isGlobal: boolean;
      memberId?: string;
      reason: string;
    },
    actingUser: IUser
  ) {
    const waiver = await PenaltyWaiver.create({
      month: input.month,
      isGlobal: input.isGlobal,
      memberId: input.memberId || null,
      reason: input.reason,
      approvedBy: (actingUser as unknown as { _id: Types.ObjectId })._id,
    });

    await AuditLog.create({
      performedBy: (actingUser as unknown as { _id: Types.ObjectId })._id,
      action: 'CREATE_PENALTY_WAIVER',
      entityName: 'PenaltyWaiver',
      entityId: waiver._id,
      afterState: waiver.toObject(),
      reason: `Granted penalty waiver for ${input.month}: ${input.reason}`,
    });

    return waiver;
  }

  static async updatePenaltyWaiver(id: string, input: { month: string; isGlobal: boolean; memberId?: string; reason: string }, actingUser: IUser) {
    const before = await PenaltyWaiver.findById(id);
    if (!before) throw createError('Penalty waiver not found.', 404);
    const waiver = await PenaltyWaiver.findByIdAndUpdate(id, { ...input, memberId: input.memberId || null }, { new: true });
    await AuditLog.create({ performedBy: (actingUser as unknown as { _id: Types.ObjectId })._id, action: 'UPDATE_PENALTY_WAIVER', entityName: 'PenaltyWaiver', entityId: waiver!._id, beforeState: before.toObject(), afterState: waiver!.toObject(), reason: `Updated penalty waiver for ${input.month}.` });
    return waiver;
  }

  static async deletePenaltyWaiver(id: string, actingUser: IUser) {
    const waiver = await PenaltyWaiver.findByIdAndDelete(id);
    if (!waiver) throw createError('Penalty waiver not found.', 404);
    await AuditLog.create({ performedBy: (actingUser as unknown as { _id: Types.ObjectId })._id, action: 'DELETE_PENALTY_WAIVER', entityName: 'PenaltyWaiver', entityId: waiver._id, beforeState: waiver.toObject(), reason: `Deleted penalty waiver for ${waiver.month}.` });
  }

  /**
   * Get comprehensive financial position and historical totals for a member
   * (Total Payments, Total Dues, Total Penalty Paid, Total Penalty Due).
   */
  static async getMemberPaymentSummary(
    memberIdentifier: string,
    query?: { year?: string; month?: string; day?: string; timeframe?: string }
  ) {
    await this.ensureMonthlyLedgersUpToDate();

    const isObjectId = Types.ObjectId.isValid(memberIdentifier);
    const member = await Member.findOne({
      $or: [
        ...(isObjectId ? [{ _id: new Types.ObjectId(memberIdentifier) }] : []),
        { memberId: memberIdentifier },
      ],
    }).lean();

    if (!member) {
      throw createError('Member not found', 404);
    }

    const paymentFilter: Record<string, any> = {
      memberId: member._id,
      status: { $ne: PaymentStatus.CANCELLED },
    };
    const ledgerFilter: Record<string, any> = { memberId: member._id };

    if (query?.day && /^\d{4}-\d{2}-\d{2}$/.test(query.day)) {
      const [y, m, d] = query.day.split('-').map(Number);
      paymentFilter.paymentDate = {
        $gte: new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0)),
        $lte: new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999)),
      };
      ledgerFilter.month = query.day.slice(0, 7);
    } else if (query?.month) {
      const monthStr = query.month.includes('-')
        ? query.month
        : `${query.year || new Date().getFullYear()}-${query.month.padStart(2, '0')}`;
      const [y, m] = monthStr.split('-').map(Number);
      paymentFilter.paymentDate = {
        $gte: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0)),
        $lte: new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)),
      };
      ledgerFilter.month = monthStr;
    } else if (query?.year && /^\d{4}$/.test(query.year)) {
      const yearNum = Number(query.year);
      paymentFilter.paymentDate = {
        $gte: new Date(Date.UTC(yearNum, 0, 1, 0, 0, 0, 0)),
        $lte: new Date(Date.UTC(yearNum, 11, 31, 23, 59, 59, 999)),
      };
      ledgerFilter.month = { $gte: `${yearNum}-01`, $lte: `${yearNum}-12` };
    }

    const [share, payments, ledgers] = await Promise.all([
      ShareHistory.findOne({ memberId: member._id }).sort({ effectiveMonth: -1, createdAt: -1 }).lean(),
      Payment.find(paymentFilter)
        .populate('receiverId', 'name email accountantType')
        .populate('custodyAccountId', 'name channel accountNumber')
        .sort({ paymentDate: -1, createdAt: -1 })
        .lean(),
      MonthlyLedger.find(ledgerFilter).sort({ month: -1 }).lean(),
    ]);

    const totalPayments = payments.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);
    const paymentAdvanceSum = payments.reduce((sum, p) => sum + Number(p.advanceAmount || 0), 0);
    const paymentPenalties = payments.reduce((sum, p) => sum + Number(p.penaltyAmount || 0), 0);
    const ledgerPenalties = ledgers.reduce((sum, l) => sum + Number(l.penaltyPaid || 0), 0);
    const totalPenaltyPaid = Math.max(paymentPenalties, ledgerPenalties);
    const totalCashoutChargePaid = payments.reduce((sum, p) => sum + Number(p.cashoutCharge || 0), 0);

    // Dynamic advance calculation:
    // Intra-year prepayments (e.g. May paying for June) are consumed within that same year.
    // For a year view, an advance exists ONLY if contributions in that year extend beyond that year (excessAdvance for future years).
    let totalAdvancedPaid = 0;
    if (query?.day) {
      totalAdvancedPaid = paymentAdvanceSum;
    } else if (query?.month) {
      const monthStr = query.month.includes('-')
        ? query.month
        : `${query.year || new Date().getFullYear()}-${query.month.padStart(2, '0')}`;
      const ledger = ledgers.find((l) => l.month === monthStr);
      totalAdvancedPaid = ledger && (ledger.excessAdvance || 0) > 0 ? ledger.excessAdvance : paymentAdvanceSum;
    } else if (query?.year) {
      const yearAccount = await MemberYearAccount.findOne({ memberId: member._id, year: Number(query.year) }).lean();
      if (yearAccount) {
        totalAdvancedPaid = Number(yearAccount.excessAdvance || 0);
      } else {
        const yearObligation = ledgers.reduce((sum, l) => sum + Number(l.principalDue || 0), 0);
        const totalContributionFunds = Math.max(0, totalPayments - totalPenaltyPaid - totalCashoutChargePaid);
        totalAdvancedPaid = Math.max(0, totalContributionFunds - yearObligation);
      }
    } else {
      // All-time: Advance is true unconsumed prepayment beyond all accrued obligations.
      // If member has remaining principal dues, any past advance has already been absorbed or does not exist.
      const allMyas = await MemberYearAccount.find({ memberId: member._id }).lean();
      const myasExcess = allMyas.reduce((sum: number, m: any) => sum + Number(m.excessAdvance || 0), 0);
      const totalPrincipalDue = ledgers.reduce((sum, l) => sum + Math.max(0, Number(l.principalDue || 0) - Number(l.principalPaid || 0)), 0);
      totalAdvancedPaid = totalPrincipalDue > 0 ? 0 : myasExcess;
    }

    const totalObligation = ledgers.reduce((sum, l) => sum + Number(l.principalDue || 0), 0);
    // Ensure totalPrincipalPaid + totalAdvancedPaid + totalPenaltyPaid + cashoutCharge = totalPayments
    const totalPrincipalPaid = Math.max(0, totalPayments - totalAdvancedPaid - totalPenaltyPaid - totalCashoutChargePaid);

    const exitSettlement = await MemberExitSettlement.findOne({
      memberId: member._id,
      status: 'SETTLED',
    }).lean();

    let totalPrincipalDue = ledgers.reduce(
      (sum, l) => sum + Math.max(0, Number(l.principalDue || 0) - Number(l.principalPaid || 0)),
      0
    );
    let totalPenaltyDue = ledgers.reduce(
      (sum, l) => sum + Math.max(0, Number(l.penaltyDue || 0) - Number(l.penaltyPaid || 0) - Number(l.penaltyWaived || 0)),
      0
    );
    const isDroppedOrInactive = member.status === 'DROPPED' || member.status === 'INACTIVE';
    if (isDroppedOrInactive || exitSettlement) {
      totalPrincipalDue = 0;
      totalPenaltyDue = 0;
    }
    let cashoutDue = 0;
    if (isDroppedOrInactive || exitSettlement) {
      cashoutDue = 0;
    } else if (query?.day) {
      const dayPaid = payments.reduce((sum, p) => sum + Number(p.cashoutCharge || 0), 0);
      const dayUnpaid = payments.reduce((sum, p) => sum + Number(p.unpaidCashoutCharge || 0), 0);
      cashoutDue = Math.max(0, dayUnpaid - dayPaid);
    } else if (query?.month || query?.year) {
      const yearAccount = query?.year ? await MemberYearAccount.findOne({ memberId: member._id, year: Number(query.year) }).lean() : null;
      const periodLedgerCashout = ledgers.reduce((sum, l) => sum + Number(l.cashoutDue || 0), 0);
      const currentYearStr = String(new Date().getFullYear());
      const currentMonthStr = toYearMonth(new Date());
      const isCurrentPeriod = (query.year && query.year === currentYearStr) || (query.month && (query.month === currentMonthStr || `${query.year}-${query.month.padStart(2, '0')}` === currentMonthStr));

      if (yearAccount && typeof yearAccount.cashoutDue === 'number') {
        cashoutDue = yearAccount.cashoutDue;
      } else if (periodLedgerCashout > 0) {
        cashoutDue = Math.max(0, periodLedgerCashout - totalCashoutChargePaid);
      } else if (isCurrentPeriod && member.cashoutDue) {
        cashoutDue = Number(member.cashoutDue || 0);
      } else {
        cashoutDue = 0;
      }
    } else {
      // All-time view: member's current active outstanding cashout charge
      cashoutDue = Number(member.cashoutDue || 0);
    }
    const totalDues = totalPrincipalDue + totalPenaltyDue + cashoutDue;
    const currentShares = share?.shareCount || 1;
    const auditRemarks2024 = (member as any).auditRemarks2024 || '';

    return {
      member: {
        _id: member._id,
        memberId: member.memberId,
        name: member.name,
        phone: member.phone,
        currentShares,
        status: member.status,
        cashoutDue,
        auditRemarks2024,
      },
      summary: {
        totalPayments,
        totalObligation,
        totalPrincipalPaid,
        totalAdvancedPaid,
        totalDues,
        totalPenaltyPaid,
        totalPenaltyDue,
        totalPrincipalDue,
        totalCashoutPaid: totalCashoutChargePaid,
        totalCashoutChargePaid,
        cashoutDue,
        paymentCount: payments.length,
        auditRemarks2024,
      },
      recentPayments: payments.slice(0, 100).map((p) => {
        const receiver = p.receiverId as any;
        const receiverName = receiver?.name || 'N/A';
        return {
          _id: p._id,
          receiptNumber: p.receiptNumber,
          paymentDate: p.paymentDate,
          paymentMethod: p.paymentMethod,
          totalAmount: p.totalAmount,
          principalAmount: p.principalAmount,
          penaltyAmount: p.penaltyAmount,
          advanceAmount: p.advanceAmount || 0,
          cashoutCharge: p.cashoutCharge || 0,
          status: p.status,
          receiverId: receiver,
          receiverName,
          accountantName: receiverName,
        };
      }),
    };
  }
}
