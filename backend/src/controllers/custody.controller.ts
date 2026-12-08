import { Request, Response, NextFunction } from 'express';
import { CustodyService } from '../services/custody.service.js';
import { CustodyAccount } from '../models/CustodyAccount.js';
import { AccountType, IUser } from '../types/models.js';
import { createError } from '../middlewares/error.js';
import { isScopedAccountant, getScopedAccountantHolderIds } from '../middlewares/auth.js';
import { ReceiptStorageService } from '../services/ocr/storage/receipt-storage.service.js';
import { assertNonNegativeNumber, assertPositiveNumber, assertValidObjectId } from '../utils/validation.js';
import path from 'path';

interface AuthenticatedRequest extends Request {
  user?: IUser;
}

export class CustodyController {
  static async uploadTransferInvoice(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return next(createError('Authentication required', 401));
      const file = req.file;
      if (!file) return next(createError('Please attach an invoice or receipt file', 400));
      const stored = await ReceiptStorageService.putBuffer(file.buffer, file.originalname, file.mimetype);
      res.status(201).json({ success: true, data: { invoiceUrl: `/api/custody/transfer-invoices/file?key=${encodeURIComponent(stored.storageKey)}`, ...stored } });
    } catch (error) { next(error); }
  }

  static async streamTransferInvoice(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const key = String(req.query.key || '');
      if (!key) return next(createError('File key is required', 400));
      const { stream, fullPath } = await ReceiptStorageService.getReadStream(key);
      const ext = path.extname(fullPath).toLowerCase();
      res.setHeader('Content-Type', ext === '.pdf' ? 'application/pdf' : ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg');
      stream.pipe(res);
    } catch (error) { next(error); }
  }
  /**
   * GET /api/custody/accounts
   * Returns list of custody accounts with real-time derived balances
   */
  static async listAccounts(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { holderId, accountType, channel, isActive } = req.query;
      const scopedHolderIds = isScopedAccountant(req.user) ? await getScopedAccountantHolderIds(req.user) : undefined;

      const accounts = await CustodyService.getCustodyAccounts({
        holderId: !scopedHolderIds && holderId ? String(holderId) : undefined,
        holderIds: scopedHolderIds,
        accountType: accountType ? String(accountType) : undefined,
        channel: channel ? String(channel) : undefined,
        isActive: isActive !== undefined ? isActive === 'true' : undefined,
      });

      res.status(200).json({
        success: true,
        data: accounts,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/custody/transfer-destinations
   * Returns active custody accounts eligible as transfer destinations without exposing other accountants' balances to scoped users.
   */
  static async listTransferDestinations(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const accounts = await CustodyAccount.find({
        isActive: true,
        accountType: AccountType.ACCOUNTANT_CUSTODY,
      })
        .select('_id name channel accountType holderId')
        .populate('holderId', 'name email accountantType')
        .sort({ name: 1 })
        .lean();

      res.status(200).json({ success: true, data: accounts });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/custody/accounts/:id/balance
   * Returns real-time derived balance for a specific account
   */
  static async getAccountBalance(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertValidObjectId(req.params.id, 'custody account ID');
      const balance = await CustodyService.getDerivedAccountBalance(id);

      res.status(200).json({
        success: true,
        data: balance,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/custody/summary
   * Returns society-wide custody summary metrics
   */
  static async getCustodySummary(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const scopedHolderIds = isScopedAccountant(req.user) ? await getScopedAccountantHolderIds(req.user) : undefined;
      const summary = await CustodyService.getCustodySummary(scopedHolderIds);

      res.status(200).json({
        success: true,
        data: summary,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/custody/movements
   * Searchable and filterable Custody Movement ledger
   */
  static async listMovements(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { page, limit, accountId, movementType, sourceType, startDate, endDate } = req.query;
      const scopedHolderIds = isScopedAccountant(req.user) ? await getScopedAccountantHolderIds(req.user) : undefined;

      const result = await CustodyService.getMovements({
        page: page ? Number(page) : undefined,
        limit: limit ? Number(limit) : undefined,
        accountId: accountId ? String(accountId) : undefined,
        holderIds: scopedHolderIds,
        movementType: movementType ? String(movementType) : undefined,
        sourceType: sourceType ? String(sourceType) : undefined,
        startDate: startDate ? String(startDate) : undefined,
        endDate: endDate ? String(endDate) : undefined,
      });

      res.status(200).json({
        success: true,
        data: result.movements,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/custody/transfer
   * Execute atomic inter-account / cross-channel transfer
   */
  static async executeTransfer(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { sourceAccountId, destinationAccountId, fromAccountantId, toAccountantId, amount, date, purpose, paymentMethod, comments, reason, invoiceUrl } = req.body;

      if (!sourceAccountId || !destinationAccountId || !fromAccountantId || !toAccountantId || !amount || !reason) {
        return next(createError('Sending accountant, receiving accountant, accounts, amount, and reason are required', 400));
      }
      assertValidObjectId(sourceAccountId, 'source custody account ID');
      assertValidObjectId(destinationAccountId, 'destination custody account ID');
      assertValidObjectId(fromAccountantId, 'sending accountant ID');
      assertValidObjectId(toAccountantId, 'receiving accountant ID');
      const parsedAmount = assertPositiveNumber(amount, 'Transfer amount');

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      let effectiveFromAccountantId = fromAccountantId;
      if (isScopedAccountant(req.user)) {
        const scopedHolderIds = await getScopedAccountantHolderIds(req.user);
        const srcAccount = await CustodyAccount.findById(sourceAccountId).select('holderId').lean();
        if (!srcAccount || !scopedHolderIds.includes(String(srcAccount.holderId))) {
          return next(createError('Forbidden: Accountants can only transfer funds from their own custody accounts.', 403));
        }
        effectiveFromAccountantId = String(srcAccount.holderId);
      }

      const result = await CustodyService.transferFunds(
        {
          sourceAccountId,
          destinationAccountId,
          fromAccountantId: effectiveFromAccountantId,
          toAccountantId,
          amount: parsedAmount,
          date,
          purpose,
          paymentMethod,
          comments,
          reason,
          invoiceUrl,
        },
        req.user
      );

      res.status(201).json({
        success: true,
        message: `Transfer ${result.transferNumber} executed successfully`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/custody/transfers
   * List fund transfer vouchers history
   */
  static async listTransfers(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { page, limit, search } = req.query;
      const scopedHolderIds = isScopedAccountant(req.user) ? await getScopedAccountantHolderIds(req.user) : undefined;

      const result = await CustodyService.getTransfers({
        page: page ? Number(page) : undefined,
        limit: limit ? Number(limit) : undefined,
        search: search ? String(search) : undefined,
        holderIds: scopedHolderIds,
      });

      res.status(200).json({
        success: true,
        data: result.transfers,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/custody/accounts
   * Create a new custody account (Admin only)
   */
  static async createAccount(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { name, accountType, holderId, channel, accountNumber, notes } = req.body;

      if (!name || !accountType || !channel) {
        return next(createError('name, accountType, and channel are required', 400));
      }

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      const account = await CustodyService.createCustodyAccount(
        {
          name,
          accountType,
          holderId,
          channel,
          accountNumber,
          notes,
        },
        req.user
      );

      res.status(201).json({
        success: true,
        message: `Custody account '${account.name}' created successfully`,
        data: account,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/custody/reconcile
   * Reconcile custody account with physical/bank statement (Admin only)
   */
  static async reconcileAccount(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { accountId, verifiedAmount, reason } = req.body;

      if (!accountId || verifiedAmount === undefined || !reason) {
        return next(createError('accountId, verifiedAmount, and reason are required', 400));
      }
      assertValidObjectId(accountId, 'custody account ID');
      const parsedVerified = assertNonNegativeNumber(verifiedAmount, 'Verified amount');

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      const result = await CustodyService.reconcileCustodyAccount(
        {
          accountId,
          verifiedAmount: parsedVerified,
          reason,
        },
        req.user
      );

      res.status(200).json({
        success: true,
        message: result.message,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}
