import { NextFunction, Request, Response } from 'express';
import { AuthRequest, isScopedAccountant, getScopedAccountantHolderIds } from '../middlewares/auth.js';
import { CustodyAccount } from '../models/CustodyAccount.js';
import { createError } from '../middlewares/error.js';
import { ExpenseService } from '../services/expense.service.js';
import { assertPositiveNumber, assertValidObjectId } from '../utils/validation.js';

export class ExpenseController {
  static async getStats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const scopedHolderIds = isScopedAccountant(req.user) ? await getScopedAccountantHolderIds(req.user) : undefined;
      res.json({
        success: true,
        data: await ExpenseService.getExpenseStats({
          startDate: req.query.startDate ? String(req.query.startDate) : undefined,
          endDate: req.query.endDate ? String(req.query.endDate) : undefined,
          category: req.query.category ? String(req.query.category) : undefined,
          custodyAccountId: req.query.custodyAccountId ? String(req.query.custodyAccountId) : undefined,
          holderIds: scopedHolderIds,
        }),
      });
    } catch (error) { next(error); }
  }
  static async list(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const scopedHolderIds = isScopedAccountant(req.user) ? await getScopedAccountantHolderIds(req.user) : undefined;
      const result = await ExpenseService.getExpenses({
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        search: req.query.search ? String(req.query.search) : undefined,
        category: req.query.category ? String(req.query.category) : undefined,
        custodyAccountId: req.query.custodyAccountId ? String(req.query.custodyAccountId) : undefined,
        holderIds: scopedHolderIds,
        startDate: req.query.startDate ? String(req.query.startDate) : undefined,
        endDate: req.query.endDate ? String(req.query.endDate) : undefined,
      });
      res.json({ success: true, data: result.expenses, pagination: result.pagination });
    } catch (error) { next(error); }
  }
  static async getById(req: Request, res: Response, next: NextFunction) {
    try { assertValidObjectId(req.params.id, 'expense ID'); res.json({ success: true, data: await ExpenseService.getExpenseById(req.params.id) }); } catch (error) { next(error); }
  }
  static async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { custodyAccountId, amount, category, date, description, receiptUrl, notes } = req.body;
      if (!custodyAccountId || amount === undefined || !category || !description) return next(createError('custodyAccountId, amount, category, and description are required', 400));
      assertValidObjectId(custodyAccountId, 'custody account ID');
      const parsedAmount = assertPositiveNumber(amount, 'Expense amount');
      if (!req.user) return next(createError('Authentication required', 401));
      if (isScopedAccountant(req.user)) {
        const scopedHolderIds = await getScopedAccountantHolderIds(req.user);
        const acc = await CustodyAccount.findById(custodyAccountId).select('holderId').lean();
        if (!acc || !scopedHolderIds.includes(String(acc.holderId))) {
          return next(createError('Forbidden: Accountants can only record expenses from their own custody accounts.', 403));
        }
      }
      const result = await ExpenseService.createExpense({ custodyAccountId, amount: parsedAmount, category, date, description, receiptUrl, notes }, req.user);
      res.status(201).json({ success: true, message: `Expense ${result.expense.expenseNumber} recorded successfully`, data: result });
    } catch (error) { next(error); }
  }
}
