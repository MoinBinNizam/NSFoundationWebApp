import { Request, Response, NextFunction } from 'express';
import { InvestmentService } from '../services/investment.service.js';
import { ReinvestmentService } from '../services/reinvestment.service.js';
import { CustodyAccount } from '../models/CustodyAccount.js';
import { IUser } from '../types/models.js';
import { createError } from '../middlewares/error.js';
import { isScopedAccountant } from '../middlewares/auth.js';

interface AuthenticatedRequest extends Request {
  user?: IUser;
}

export class InvestmentController {
  /**
   * GET /api/investments/stats
   */
  static async getStats(_req: Request, res: Response, next: NextFunction) {
    try {
      const stats = await InvestmentService.getInvestmentStats();
      res.status(200).json({
        success: true,
        data: stats,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getReconciliation(_req: Request, res: Response, next: NextFunction) {
    try { res.status(200).json({ success: true, data: await InvestmentService.getPortfolioReconciliation() }); }
    catch (error) { next(error); }
  }

  /**
   * GET /api/investments/projects
   */
  static async listProjects(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { status, category, externalEntity, org, accountant, search, page, limit, asOfDate } = req.query;
      const targetOrg = org || externalEntity;
      const effectiveAccountant = isScopedAccountant(req.user)
        ? String(req.user!.accountantType)
        : accountant
        ? String(accountant)
        : undefined;

      const result = await InvestmentService.getProjects({
        status: status ? String(status) : undefined,
        category: category ? String(category) : undefined,
        externalEntity: targetOrg ? String(targetOrg) : undefined,
        org: targetOrg ? String(targetOrg) : undefined,
        accountant: effectiveAccountant,
        search: search ? String(search) : undefined,
        page: page !== undefined ? Number(page) : undefined,
        limit: limit !== undefined ? Number(limit) : undefined,
        asOfDate: asOfDate ? String(asOfDate) : undefined,
      });

      res.status(200).json({
        success: true,
        data: result.items,
        items: result.items,
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
        accountantSummary: result.accountantSummary,
        pagination: {
          total: result.total,
          page: result.page,
          limit: result.limit,
          totalPages: result.totalPages,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/investments/projects/:id
   */
  static async getProjectDetails(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { asOfDate } = req.query;
      const details = await InvestmentService.getProjectById(
        id,
        asOfDate ? String(asOfDate) : undefined
      );

      res.status(200).json({
        success: true,
        data: details,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/investments/projects
   */
  static async createProject(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const {
        projectId,
        name,
        description,
        category,
        externalEntity,
        invoiceNo,
        invoiceTo,
        plannedDuration,
        startDate,
        maturityDate,
        expectedAnnualRoiPercent,
        expectedROI,
        targetPrincipal,
        initialFundings,
      } = req.body;

      if (!name || !startDate || targetPrincipal === undefined) {
        return next(createError('name, startDate, and targetPrincipal are required', 400));
      }

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      const project = await InvestmentService.createProject(
        {
          projectId,
          name,
          description,
          category,
          externalEntity,
          invoiceNo,
          invoiceTo,
          plannedDuration,
          startDate,
          maturityDate,
          expectedAnnualRoiPercent,
          expectedROI,
          targetPrincipal: Number(targetPrincipal),
          initialFundings,
        },
        req.user
      );

      res.status(201).json({
        success: true,
        message: `Investment project '${name}' created successfully`,
        data: project,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/investments/projects/:id/fund
   * Multi-accountant funding into a project
   */
  static async fundProject(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { fundings, date } = req.body;

      if (!fundings || !Array.isArray(fundings) || fundings.length === 0) {
        return next(createError('fundings array is required with at least one funding entry', 400));
      }

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      if (isScopedAccountant(req.user)) {
        const userIdStr = String((req.user as any)._id);
        for (const f of fundings) {
          const acc = await CustodyAccount.findById(f.custodyAccountId).select('holderId').lean();
          if (!acc || String(acc.holderId) !== userIdStr) {
            return next(createError('Forbidden: Accountants can only fund projects from their own custody accounts.', 403));
          }
        }
      }

      const result = await InvestmentService.fundProject(
        {
          projectId: id,
          fundings,
          date,
        },
        req.user
      );

      res.status(200).json({
        success: true,
        message: `Successfully funded ৳${result.totalNewFunding.toLocaleString()} into ${result.project.name}`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/investments/projects/:id/returns
   * Record project maturity return
   */
  static async recordReturn(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const {
        maturityDate,
        principalReturned,
        actualProfit,
        actualLoss,
        destinationType,
        destinationCustodyAccountId,
        notes,
        transactionRef,
        idempotencyKey,
      } = req.body;

      if (!destinationType) {
        return next(createError('destinationType is required (ACCOUNTANT_CUSTODY, PROJECT_WALLET, or EXTERNAL_WALLET)', 400));
      }

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      const key = (idempotencyKey || req.headers['idempotency-key'] || req.headers['x-idempotency-key']) as string | undefined;

      const result = await InvestmentService.recordProjectReturn(
        {
          projectId: id,
          maturityDate,
          principalReturned: Number(principalReturned) || 0,
          actualProfit: Number(actualProfit) || 0,
          actualLoss: Number(actualLoss) || 0,
          destinationType,
          destinationCustodyAccountId,
          notes,
          transactionRef,
          idempotencyKey: key,
        },
        req.user
      );

      res.status(200).json({
        success: true,
        message: `Recorded return of ৳${result.totalReturn.toLocaleString()} for ${result.project.name}`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async reverseReturn(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return next(createError('Authentication required', 401));
      const reason = String(req.body.reason || '').trim();
      const result = await InvestmentService.reverseProjectReturn(req.params.returnId, reason, req.user);
      res.status(200).json({ success: true, message: 'Investment return reversed. Record a replacement return if needed.', data: result });
    } catch (error) { next(error); }
  }

  /**
   * POST /api/investments/reinvest
   * Reinvest wallet proceeds into a new project with optional new accountant funds
   */
  static async reinvest(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const {
        sourceProjectId,
        destinationProjectId,
        walletAccountId,
        reinvestedAmount,
        newAccountantFunds,
        newAccountantCustodyAccountId,
        date,
        notes,
      } = req.body;

      if (!destinationProjectId || !walletAccountId || !reinvestedAmount) {
        return next(
          createError(
            'destinationProjectId, walletAccountId, and reinvestedAmount are required',
            400
          )
        );
      }

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      // Kept as a compatibility endpoint for existing clients. All new and
      // legacy reinvestments use the single wallet-safe implementation.
      const result = await ReinvestmentService.executeReinvestment(
        {
          sourceProjectId,
          destinationProjectId,
          walletAccountId,
          reinvestedAmount: Number(reinvestedAmount),
          newAccountantFunds: Number(newAccountantFunds) || 0,
          newAccountantCustodyAccountId,
          date,
          notes,
        },
        req.user
      );

      res.status(200).json({
        success: true,
        message: `Successfully reinvested ৳${result.totalFunded.toLocaleString()} into ${result.destinationProject.name}`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/investments/projects/:id/status
   */
  static async updateStatus(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { status, notes } = req.body;

      if (!status) {
        return next(createError('status is required', 400));
      }

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      const project = await InvestmentService.updateProjectStatus(id, status, notes || '', req.user);

      res.status(200).json({
        success: true,
        message: `Project status updated to ${status}`,
        data: project,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/investments/projects/:id/installments
   * Record random installment return with sender, receiver, custody account deposit
   */
  static async recordInstallment(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const {
        installmentNumber,
        batchTitle,
        date,
        amount,
        principalReturned,
        actualProfit,
        actualLoss,
        paymentMethod,
        senderName,
        receiverId,
        destinationCustodyAccountId,
        notes,
        transactionRef,
        idempotencyKey,
      } = req.body;

      if (!amount || Number(amount) <= 0) {
        return next(createError('Installment amount must be greater than 0', 400));
      }

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      const key = (idempotencyKey ||
        req.headers['idempotency-key'] ||
        req.headers['x-idempotency-key']) as string | undefined;

      const result = await InvestmentService.recordInstallmentReturn(
        {
          projectId: id,
          installmentNumber: installmentNumber ? Number(installmentNumber) : undefined,
          batchTitle,
          date,
          amount: Number(amount),
          principalReturned: principalReturned !== undefined ? Number(principalReturned) : undefined,
          actualProfit: actualProfit !== undefined ? Number(actualProfit) : undefined,
          actualLoss: actualLoss !== undefined ? Number(actualLoss) : undefined,
          paymentMethod,
          senderName,
          receiverId,
          destinationCustodyAccountId,
          notes,
          transactionRef,
          idempotencyKey: key,
        },
        req.user
      );

      res.status(200).json({
        success: true,
        message: `Successfully recorded ${result.batchTitle} of ৳${result.amount.toLocaleString()}. Remaining due: ৳${result.remainingDueAfter.toLocaleString()}`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/investments/withdrawal-request
   * Full or partial withdrawal request for an org or project (e.g. Zayn Farm ৳256,490)
   */
  static async requestWithdrawal(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { projectId, orgName, amount, date, notes } = req.body;

      if (!amount || Number(amount) <= 0) {
        return next(createError('Withdrawal amount must be greater than 0', 400));
      }

      if (!projectId && !orgName) {
        return next(createError('Either projectId or orgName must be provided', 400));
      }

      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      const result = await InvestmentService.requestWithdrawal(
        {
          projectId,
          orgName,
          amount: Number(amount),
          date,
          notes,
        },
        req.user
      );

      res.status(200).json({
        success: true,
        message: `Withdrawal request of ৳${Number(amount).toLocaleString()} recorded successfully`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/investments/organizations
   * Distinct partner organizations with aggregated metrics
   */
  static async getOrganizations(_req: Request, res: Response, next: NextFunction) {
    try {
      const organizations = await InvestmentService.getOrganizations();
      res.status(200).json({
        success: true,
        data: organizations,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/investments/sync-from-excel
   * Synchronize all 20 authoritative historical projects, Hungry Birds installments, and Zayn Farm withdrawal
   */
  static async syncFromExcel(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        return next(createError('Authentication required', 401));
      }

      const dryRun = Boolean(req.body.dryRun);
      const result = await InvestmentService.syncAuthoritativeInvestments(dryRun, req.user);

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}
