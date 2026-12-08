import { Router } from 'express';
import { InvestmentController } from '../controllers/investment.controller.js';
import {
  authenticate,
  requireRole,
  requireModuleAccess,
} from '../middlewares/auth.js';
import { financialIdempotency } from '../middlewares/security.js';
import { UserRole } from '../types/models.js';

const router = Router();

// All investment routes require valid authentication, non-member role, and dynamic ModulePermission
router.use(
  authenticate,
  requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.INVESTMENT_MANAGER),
  requireModuleAccess('INVESTMENTS', 'view')
);

// Public / Read routes
router.get('/stats', InvestmentController.getStats);
router.get('/reconciliation', InvestmentController.getReconciliation);
router.get('/organizations', InvestmentController.getOrganizations);
router.get('/projects', InvestmentController.listProjects);
router.get('/projects/:id', InvestmentController.getProjectDetails);

// Investment access is restricted to administrators/primary accountant (Moin).
router.post(
  '/sync-from-excel',
  requireModuleAccess('INVESTMENTS', 'edit'),
  InvestmentController.syncFromExcel
);

router.post(
  '/withdrawal-request',
  requireModuleAccess('INVESTMENTS', 'edit'),
  InvestmentController.requestWithdrawal
);

router.post(
  '/projects',
  requireModuleAccess('INVESTMENTS', 'edit'),
  InvestmentController.createProject
);

router.post(
  '/projects/:id/fund',
  requireModuleAccess('INVESTMENTS', 'edit'),
  financialIdempotency('INVESTMENT_FUND'),
  InvestmentController.fundProject
);

router.post(
  '/projects/:id/returns',
  requireModuleAccess('INVESTMENTS', 'edit'),
  financialIdempotency('INVESTMENT_RETURN'),
  InvestmentController.recordReturn
);
router.post(
  '/returns/:returnId/reverse',
  requireModuleAccess('INVESTMENTS', 'edit'),
  financialIdempotency('INVESTMENT_RETURN_REVERSAL'),
  InvestmentController.reverseReturn
);

router.post(
  '/projects/:id/installments',
  requireModuleAccess('INVESTMENTS', 'edit'),
  financialIdempotency('INVESTMENT_INSTALLMENT'),
  InvestmentController.recordInstallment
);

router.post(
  '/reinvest',
  requireModuleAccess('INVESTMENTS', 'edit'),
  financialIdempotency('INVESTMENT_REINVEST'),
  InvestmentController.reinvest
);

router.patch(
  '/projects/:id/status',
  requireModuleAccess('INVESTMENTS', 'edit'),
  InvestmentController.updateStatus
);

export default router;
