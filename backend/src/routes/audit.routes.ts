import { Router } from 'express';
import { AuditController } from '../controllers/audit.controller.js';
import { authenticate, requireRole, requireModuleAccess } from '../middlewares/auth.js';
import { UserRole } from '../types/models.js';

const router = Router();
router.use(
  authenticate,
  requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.INVESTMENT_MANAGER),
  requireModuleAccess('AUDIT', 'view')
);
router.get('/', AuditController.list);
router.post('/verify-integrity', requireRole(UserRole.SUPER_ADMIN, UserRole.ADMIN), AuditController.verifyIntegrity);
export default router;
