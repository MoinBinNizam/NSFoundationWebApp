import { NextFunction, Request, Response } from 'express';
import { createError } from '../middlewares/error.js';
import { IUser } from '../types/models.js';
import { ReinvestmentService } from '../services/reinvestment.service.js';
import { assertNonNegativeNumber, assertPositiveNumber, assertValidObjectId } from '../utils/validation.js';

interface AuthenticatedRequest extends Request { user?: IUser }

export class ReinvestmentController {
  static async getStats(_req: Request, res: Response, next: NextFunction) {
    try { res.json({ success: true, data: await ReinvestmentService.getReinvestmentStats() }); } catch (error) { next(error); }
  }

  static async listWallets(_req: Request, res: Response, next: NextFunction) {
    try { res.json({ success: true, data: await ReinvestmentService.getProjectWallets() }); } catch (error) { next(error); }
  }

  static async getWalletLedger(req: Request, res: Response, next: NextFunction) {
    try {
      assertValidObjectId(req.params.id, 'wallet account ID');
      const result = await ReinvestmentService.getWalletTransactions(req.params.id, {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        search: req.query.search ? String(req.query.search) : undefined,
      });
      res.json({ success: true, data: result.movements, wallet: result.wallet, pagination: result.pagination });
    } catch (error) { next(error); }
  }

  static async listChains(req: Request, res: Response, next: NextFunction) {
    try {
      const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
      if (projectId) assertValidObjectId(projectId, 'project ID');
      res.json({ success: true, data: await ReinvestmentService.getReinvestmentChains(projectId) });
    } catch (error) { next(error); }
  }

  static async getLineage(req: Request, res: Response, next: NextFunction) {
    try {
      const walletId = req.query.walletId ? String(req.query.walletId) : undefined;
      if (walletId) assertValidObjectId(walletId, 'wallet ID');
      res.json({ success: true, data: await ReinvestmentService.getWalletToProjectLineage(walletId) });
    } catch (error) { next(error); }
  }

  static async getAccountantImpact(_req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ success: true, data: await ReinvestmentService.getAccountantImpactSummary() });
    } catch (error) { next(error); }
  }

  static async getAudit(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? Math.min(250, Math.max(1, Number(req.query.limit))) : 120;
      res.json({ success: true, data: await ReinvestmentService.getReinvestmentAudit(limit) });
    } catch (error) { next(error); }
  }

  static async execute(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { sourceProjectId, destinationProjectId, walletAccountId, reinvestedAmount, newAccountantFunds, newAccountantCustodyAccountId, date, notes } = req.body;
      if (!destinationProjectId || !walletAccountId || reinvestedAmount === undefined) {
        return next(createError('destinationProjectId, walletAccountId, and reinvestedAmount are required', 400));
      }
      assertValidObjectId(destinationProjectId, 'destination project ID');
      assertValidObjectId(walletAccountId, 'wallet account ID');
      if (sourceProjectId) assertValidObjectId(sourceProjectId, 'source project ID');
      if (newAccountantCustodyAccountId) assertValidObjectId(newAccountantCustodyAccountId, 'custody account ID');
      const parsedReinvested = assertPositiveNumber(reinvestedAmount, 'Reinvested amount');
      const parsedExtra = newAccountantFunds !== undefined ? assertNonNegativeNumber(newAccountantFunds, 'Additional accountant funds') : 0;
      if (!req.user) return next(createError('Authentication required', 401));
      const result = await ReinvestmentService.executeReinvestment({ sourceProjectId, destinationProjectId, walletAccountId, reinvestedAmount: parsedReinvested, newAccountantFunds: parsedExtra, newAccountantCustodyAccountId, date, notes }, req.user);
      res.status(201).json({ success: true, message: `Reinvested ৳${result.totalFunded.toLocaleString()} successfully`, data: result });
    } catch (error) { next(error); }
  }

  static async liquidate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { walletAccountId, destinationAccountId, amount, date, notes } = req.body;
      if (!walletAccountId || !destinationAccountId || amount === undefined) return next(createError('walletAccountId, destinationAccountId, and amount are required', 400));
      assertValidObjectId(walletAccountId, 'wallet account ID');
      assertValidObjectId(destinationAccountId, 'destination account ID');
      const parsedAmount = assertPositiveNumber(amount, 'Liquidation amount');
      if (!req.user) return next(createError('Authentication required', 401));
      const result = await ReinvestmentService.liquidateWalletFunds({ walletAccountId, destinationAccountId, amount: parsedAmount, date, notes }, req.user);
      res.status(201).json({ success: true, message: `Wallet liquidation ${result.transferNumber} completed`, data: result });
    } catch (error) { next(error); }
  }
}
