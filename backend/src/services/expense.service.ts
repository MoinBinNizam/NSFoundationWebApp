import { Types } from 'mongoose';
import { AuditLog } from '../models/AuditLog.js';
import { CustodyAccount } from '../models/CustodyAccount.js';
import { CustodyMovement } from '../models/CustodyMovement.js';
import { Expense } from '../models/Expense.js';
import { CustodyService } from './custody.service.js';
import { AccountType, MovementSourceType, MovementType, IUser } from '../types/models.js';
import { createError } from '../middlewares/error.js';

type ActingUser = IUser & { _id: Types.ObjectId };
const actingUserId = (user: IUser) => (user as ActingUser)._id;

function parseDate(value: string | Date | undefined, field: string, endOfDay = false): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw createError(`${field} is invalid`, 400);
  if (endOfDay) date.setHours(23, 59, 59, 999);
  return date;
}

function monthPrefix(date: Date) {
  return `EXP-${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export class ExpenseService {
  static async createExpense(
    input: {
      custodyAccountId: string;
      amount: number;
      category: string;
      date?: string | Date;
      description: string;
      receiptUrl?: string;
      notes?: string;
    },
    actingUser: IUser
  ) {
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw createError('amount must be greater than 0', 400);
    const category = input.category?.trim();
    const description = input.description?.trim();
    if (!category) throw createError('category is required', 400);
    if (!description) throw createError('description is required', 400);
    const date = parseDate(input.date, 'date') ?? new Date();
    const account = await CustodyAccount.findById(input.custodyAccountId);
    if (!account || !account.isActive || account.accountType !== AccountType.ACCOUNTANT_CUSTODY) {
      throw createError('Expenses must be paid from an active accountant custody account', 400);
    }
    const balance = await CustodyService.getDerivedAccountBalance(account._id);
    if (balance.currentBalance < amount) {
      throw createError(`Insufficient funds in ${account.name}. Available: ৳${balance.currentBalance.toLocaleString()}`, 400);
    }

    const prefix = monthPrefix(date);
    const count = await Expense.countDocuments({ expenseNumber: { $regex: `^${prefix}-` } });
    const expenseNumber = `${prefix}-${String(count + 1).padStart(4, '0')}`;
    const performedBy = actingUserId(actingUser);

    const expense = await Expense.create({
      expenseNumber,
      custodyAccountId: account._id,
      amount,
      category,
      date,
      description,
      receiptUrl: input.receiptUrl?.trim() || '',
      notes: input.notes?.trim() || '',
      createdBy: performedBy,
    });
    const movement = await CustodyMovement.create({
      custodyAccountId: account._id,
      movementType: MovementType.OUT,
      amount,
      sourceType: MovementSourceType.EXPENSE,
      sourceRefId: expense._id,
      date,
      description: `Expense ${expenseNumber}: ${description}`,
      performedBy,
    });
    expense.custodyMovementId = movement._id;
    await expense.save();

    const updatedBalance = await CustodyService.getDerivedAccountBalance(account._id);
    account.cachedBalance = updatedBalance.currentBalance;
    await account.save();
    await AuditLog.create({
      performedBy,
      action: 'CREATE_EXPENSE',
      entityName: 'Expense',
      entityId: expense._id,
      afterState: { expenseNumber, account: account.name, amount, category, date, description },
      reason: `Recorded expense ${expenseNumber}: ৳${amount.toLocaleString()} for ${category}`,
    });
    return { expense, movement, account, balanceAfter: updatedBalance.currentBalance };
  }

  static async getExpenses(query: {
    page?: number; limit?: number; search?: string; category?: string; custodyAccountId?: string; holderId?: string; holderIds?: string[]; startDate?: string; endDate?: string;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const filter = await this.toFilterAsync(query);
    const [expenses, total] = await Promise.all([
      Expense.find(filter)
        .populate('custodyAccountId', 'name channel accountNumber holderId')
        .populate('createdBy', 'name email accountantType')
        .populate('custodyMovementId', 'movementType amount sourceType date description')
        .sort({ date: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Expense.countDocuments(filter),
    ]);
    return { expenses, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  static async getExpenseById(expenseId: string) {
    const expense = await Expense.findById(expenseId)
      .populate('custodyAccountId', 'name channel accountNumber holderId')
      .populate('createdBy', 'name email accountantType')
      .populate('custodyMovementId', 'movementType amount sourceType date description performedBy');
    if (!expense) throw createError('Expense not found', 404);
    return expense;
  }

  static async getExpenseStats(query: { startDate?: string; endDate?: string; category?: string; custodyAccountId?: string; holderId?: string; holderIds?: string[] }) {
    const filter = await this.toFilterAsync(query);
    const custodyAccFilter: Record<string, unknown> = { accountType: AccountType.ACCOUNTANT_CUSTODY, isActive: true };
    if (query.holderIds && query.holderIds.length > 0) custodyAccFilter.holderId = { $in: query.holderIds };
    else if (query.holderId) custodyAccFilter.holderId = query.holderId;
    const [summary, categories, accounts, monthlyTrend, currentMonth, custodyAccounts] = await Promise.all([
      Expense.aggregate([{ $match: filter }, { $group: { _id: null, totalExpense: { $sum: '$amount' }, count: { $sum: 1 }, averageExpense: { $avg: '$amount' } } }]),
      Expense.aggregate([{ $match: filter }, { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { total: -1 } }]),
      Expense.aggregate([
        { $match: filter },
        { $group: { _id: '$custodyAccountId', total: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { total: -1 } },
        { $lookup: { from: 'custodyaccounts', localField: '_id', foreignField: '_id', as: 'account' } },
        { $unwind: { path: '$account', preserveNullAndEmptyArrays: true } },
        { $project: { total: 1, count: 1, name: '$account.name', channel: '$account.channel', holderId: '$account.holderId' } },
      ]),
      Expense.aggregate([{ $match: filter }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date' } }, total: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
      Expense.aggregate([{ $match: { ...filter, date: { $gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
      CustodyAccount.find(custodyAccFilter)
        .populate('holderId', 'name email accountantType')
        .lean(),
    ]);

    const spentByAccount = new Map<string, { total: number; count: number }>();
    for (const a of accounts as any[]) {
      spentByAccount.set(String(a._id), { total: Number(a.total || 0), count: Number(a.count || 0) });
    }

    const accountantMap = new Map<string, {
      accountantName: string;
      accountantType: string;
      totalSpent: number;
      count: number;
      custodyBalance: number;
      accountsCount: number;
    }>();

    const balancesMap = await CustodyService.getDerivedBalancesMap(
      (custodyAccounts as any[]).map((acc) => acc._id as Types.ObjectId)
    );

    for (const acc of custodyAccounts as any[]) {
      // Skip external/partner wallets and orphaned accounts without a valid holder
      if ((acc.accountType && acc.accountType !== 'ACCOUNTANT_CUSTODY') || !acc.holderId) {
        continue;
      }

      const rawHolderName = String(acc.holderId?.name || '');
      const rawAccName = String(acc.name || '');
      const isSamrat =
        acc.holderId?.accountantType === 'ASSISTANT' ||
        /samrat/i.test(rawHolderName) ||
        /samrat/i.test(rawAccName);
      const holderType = isSamrat ? 'ASSISTANT' : 'PRIMARY';
      const holderName = isSamrat ? 'Nurul Amin Samrat' : 'Moin Uddin';

      const bal = balancesMap.get(String(acc._id)) || { currentBalance: 0, totalInflow: 0, totalOutflow: 0 };
      const spent = spentByAccount.get(String(acc._id)) || { total: 0, count: 0 };

      const cur = accountantMap.get(holderType) || {
        accountantName: holderName,
        accountantType: holderType,
        totalSpent: 0,
        count: 0,
        custodyBalance: 0,
        accountsCount: 0,
      };
      cur.totalSpent += spent.total;
      cur.count += spent.count;
      cur.custodyBalance += bal.currentBalance;
      cur.accountsCount += 1;
      accountantMap.set(holderType, cur);
    }

    const totals = summary[0] ?? { totalExpense: 0, count: 0, averageExpense: 0 };
    return {
      ...totals,
      currentMonthTotal: currentMonth[0]?.total ?? 0,
      largestCategory: categories[0] ? { category: categories[0]._id, total: categories[0].total } : null,
      byCategory: categories.map((item) => ({ category: item._id, total: item.total, count: item.count })),
      byAccount: accounts,
      byAccountant: Array.from(accountantMap.values()),
      monthlyTrend: monthlyTrend.map((item) => ({ month: item._id, total: item.total, count: item.count })),
    };
  }

  private static async toFilterAsync(query: { search?: string; category?: string; custodyAccountId?: string; holderId?: string; holderIds?: string[]; startDate?: string; endDate?: string }): Promise<Record<string, unknown>> {
    const filter: Record<string, unknown> = {};
    if (query.category?.trim()) filter.category = query.category.trim();
    if ((query.holderIds && query.holderIds.length > 0) || query.holderId) {
      const holderFilter =
        query.holderIds && query.holderIds.length > 0
          ? { $in: query.holderIds }
          : query.holderId;
      const ownedAccounts = await CustodyAccount.find({ holderId: holderFilter }).select('_id').lean();
      const ownedIds = ownedAccounts.map((a) => a._id);
      if (query.custodyAccountId) {
        const requestedIds = query.custodyAccountId
          .split(',')
          .map((id) => id.trim())
          .filter((id) => Types.ObjectId.isValid(id) && ownedIds.some((oid) => String(oid) === id))
          .map((id) => new Types.ObjectId(id));
        filter.custodyAccountId = { $in: requestedIds.length > 0 ? requestedIds : ownedIds };
      } else {
        filter.custodyAccountId = { $in: ownedIds };
      }
    } else if (query.custodyAccountId) {
      const ids = query.custodyAccountId
        .split(',')
        .map((id) => id.trim())
        .filter((id) => Types.ObjectId.isValid(id))
        .map((id) => new Types.ObjectId(id));
      if (ids.length === 1) filter.custodyAccountId = ids[0];
      else if (ids.length > 1) filter.custodyAccountId = { $in: ids };
      else throw createError('custodyAccountId is invalid', 400);
    }
    if (query.search?.trim()) {
      const term = query.search.trim();
      filter.$or = [{ expenseNumber: { $regex: term, $options: 'i' } }, { category: { $regex: term, $options: 'i' } }, { description: { $regex: term, $options: 'i' } }];
    }
    const start = parseDate(query.startDate, 'startDate');
    const end = parseDate(query.endDate, 'endDate', true);
    if (start || end) filter.date = { ...(start ? { $gte: start } : {}), ...(end ? { $lte: end } : {}) };
    return filter;
  }
}
