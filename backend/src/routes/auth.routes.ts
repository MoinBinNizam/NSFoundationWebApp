import { Router } from 'express';
import { login, googleLogin, logoutUser, getMe, register, listStaff, listStaffCandidates, appointMemberStaff, handoverStaff, provisionStaff, offboardStaff, listManagedUsers, updateUserRole, unlockUserAccount, requestPasswordReset, resetPassword, changePassword, updateSignature } from '../controllers/auth.controller.js';
import { authenticate, requireRole } from '../middlewares/auth.js';
import { UserRole } from '../types/models.js';
import { loginRateLimit } from '../middlewares/security.js';

const router = Router();

// Public routes (strictly rate-limited; public self-registration is disabled)
router.post('/login', loginRateLimit, login);
router.post('/google', loginRateLimit, googleLogin);
router.post('/logout', logoutUser);
router.post('/forgot-password', loginRateLimit, requestPasswordReset);
router.post('/reset-password', loginRateLimit, resetPassword);

// Protected routes (Any authenticated active user)
router.get('/me', authenticate, getMe);
router.post('/change-password', authenticate, changePassword);
router.put('/signature', authenticate, updateSignature);

// Admin-only route for creating new user accounts
router.post(
  '/register',
  authenticate,
  requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN),
  register
);
router.get('/users', authenticate, requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN), listManagedUsers);
router.patch('/users/:id/role', authenticate, requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN), updateUserRole);
router.patch('/users/:id/unlock', authenticate, requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN), unlockUserAccount);
router.get('/staff', authenticate, requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN), listStaff);
router.get('/staff/candidates', authenticate, requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN), listStaffCandidates);
router.post('/staff', authenticate, requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN), provisionStaff);
router.post('/staff/appoint-member', authenticate, requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN), appointMemberStaff);
router.post('/staff/handover', authenticate, requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN), handoverStaff);
router.post('/staff/:id/offboard', authenticate, requireRole(UserRole.ADMIN, UserRole.SUPER_ADMIN), offboardStaff);

export default router;
