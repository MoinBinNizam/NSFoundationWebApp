import { Router } from 'express';
import { ReinvestmentController } from '../controllers/reinvestment.controller.js';
import { authenticate, requireRole, requireModuleAccess } from '../middlewares/auth.js';
import { financialIdempotency } from '../middlewares/security.js';
import { UserRole } from '../types/models.js';

const router = Router();
router.use(
  authenticate,
  requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.INVESTMENT_MANAGER),
  requireModuleAccess('PROJECT_WALLETS', 'view')
);
router.get('/stats', ReinvestmentController.getStats);
router.get('/wallets', ReinvestmentController.listWallets);
router.get('/wallets/:id/ledger', ReinvestmentController.getWalletLedger);
router.get('/chains', ReinvestmentController.listChains);
router.get('/audit', ReinvestmentController.getAudit);
router.get('/accountant-impact', ReinvestmentController.getAccountantImpact);
router.get('/lineage', ReinvestmentController.getLineage);
router.post('/execute', requireModuleAccess('PROJECT_WALLETS', 'edit'), financialIdempotency('WALLET_REINVESTMENT'), ReinvestmentController.execute);
router.post('/liquidate', requireModuleAccess('PROJECT_WALLETS', 'edit'), financialIdempotency('WALLET_LIQUIDATION'), ReinvestmentController.liquidate);
export default router;
