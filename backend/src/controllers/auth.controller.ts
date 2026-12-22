import { Response, NextFunction } from 'express';
import { User } from '../models/User.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { AuditLog } from '../models/AuditLog.js';
import { CustodyAccount } from '../models/CustodyAccount.js';
import { AuthRequest } from '../middlewares/auth.js';
import { hashPassword, comparePassword } from '../utils/password.js';
import { generateToken } from '../utils/jwt.js';
import { createError } from '../middlewares/error.js';
import { UserRole, AccountantType, UserStatus, AccountType } from '../types/models.js';
import { normalizePhone } from '../middlewares/sanitize.js';
import { CustodyChannel } from '../types/models.js';
import { CustodyService } from '../services/custody.service.js';
import { sendPasswordResetEmail } from '../utils/mailer.js';
import crypto from 'crypto';

function setAuthCookie(res: Response, token: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('nsf_token', token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function clearAuthCookie(res: Response): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie('nsf_token', {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
  });
}

function validatePassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 8) {
    throw createError('Password must contain at least 8 characters.', 400);
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    throw createError('Password must include at least one uppercase letter, one lowercase letter, and one number.', 400);
  }
  return password;
}

function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createGatewayKey(): { raw: string; hash: string; prefix: string } {
  const raw = `NSF_${crypto.randomBytes(18).toString('base64url')}`;
  return { raw, hash: crypto.createHash('sha256').update(raw).digest('hex'), prefix: raw.slice(0, 10) };
}

async function assertCustodyHandoverReady(staffId: string) {
  const accounts = await CustodyAccount.find({ holderId: staffId, isActive: true });
  const unsettled: Array<{ id: string; name: string; balance: number }> = [];
  for (const account of accounts) {
    const { currentBalance } = await CustodyService.getDerivedAccountBalance(account._id);
    if (Math.abs(currentBalance) >= 0.01) unsettled.push({ id: String(account._id), name: account.name, balance: currentBalance });
  }
  if (unsettled.length) {
    throw createError(`Transfer or reconcile all outgoing custody balances before changing responsibility: ${unsettled.map((item) => `${item.name} (৳${item.balance.toFixed(2)})`).join(', ')}.`, 409);
  }
  return accounts;
}

async function deactivateCustodyAccounts(accounts: Array<{ isActive: boolean; save: () => Promise<unknown> }>) {
  for (const account of accounts) { account.isActive = false; await account.save(); }
}

/** Closed 2024 roster: public self-registration is intentionally disabled. */
export async function publicRegister(_req: AuthRequest, _res: Response, next: NextFunction): Promise<void> {
  return next(createError('Member self-registration is closed. NS Foundation accounts are provisioned by an administrator from the approved 2024 roster.', 403));
}

/** Starts password recovery via email or mobile number without revealing whether an account is registered. */
export async function requestPasswordReset(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawInput = String(req.body.email || req.body.identifier || '').trim();
    if (!rawInput) {
      return next(createError('Email or mobile number is required.', 400));
    }
    let normalizedPhone: string | undefined;
    try { normalizedPhone = normalizePhone(rawInput); } catch { normalizedPhone = undefined; }
    const user = await User.findOne({
      $or: [
        { email: rawInput.toLowerCase() },
        ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
      ]
    }).select('+passwordResetTokenHash +passwordResetExpiresAt');

    let resetToken: string | undefined;
    let emailSent = false;
    if (user && user.status === UserStatus.ACTIVE) {
      resetToken = crypto.randomBytes(32).toString('hex');
      user.passwordResetTokenHash = hashResetToken(resetToken);
      user.passwordResetExpiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 min validity
      await user.save();

      const frontendBase = (process.env.FRONTEND_URL || process.env.CORS_ORIGIN || 'https://nsf.moinuddinbd.com').split(',')[0].trim().replace(/\/$/, '');
      const resetUrl = `${frontendBase}/forgot-password?token=${encodeURIComponent(resetToken)}`;
      if (user.email && !user.email.endsWith('@member.local')) {
        try {
          emailSent = await sendPasswordResetEmail(user.email, user.name, resetUrl, resetToken);
        } catch {
          emailSent = false;
        }
      }
    }

    const exposeDevToken = process.env.NODE_ENV !== 'production' && !emailSent && resetToken;
    const data = exposeDevToken ? { resetToken, developmentResetToken: resetToken } : { emailSent };
    res.json({
      success: true,
      message: 'If an active account exists, password recovery instructions have been sent to the registered email.',
      data
    });
  } catch (error) { next(error); }
}

export async function resetPassword(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = String(req.body.token || ''); const safePassword = validatePassword(req.body.password);
    if (!token) return next(createError('Reset token is required.', 400));
    const user = await User.findOne({ passwordResetTokenHash: hashResetToken(token), passwordResetExpiresAt: { $gt: new Date() } }).select('+passwordResetTokenHash +passwordResetExpiresAt');
    if (!user) return next(createError('Reset token is invalid or expired.', 400));
    user.passwordHash = await hashPassword(safePassword);
    user.passwordResetTokenHash = null;
    user.passwordResetExpiresAt = null;
    user.mustChangePassword = false;
    user.temporaryPasswordExpiresAt = null;
    user.passwordChangedAt = new Date();
    user.failedLoginAttempts = 0;
    user.lockoutUntil = null;
    user.sessionVersion = Number(user.sessionVersion || 0) + 1;
    await user.save();
    await AuditLog.create({ performedBy: user._id, action: 'PASSWORD_RESET', entityName: 'User', entityId: user._id, reason: 'Password reset token redeemed.', ipAddress: req.ip, userAgent: req.headers['user-agent'] });
    res.json({ success: true, message: 'Password reset successful. Please sign in again.' });
  } catch (error) { next(error); }
}

/**
 * POST /api/auth/login
 * Public endpoint for user login with lockout & anti-bot protections.
 */
export async function login(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email, password, website, hp, formStartedAt } = req.body;

    // Anti-bot honeypot & instant-submit guard
    if (website || hp) {
      return next(createError('Automated submission rejected.', 403));
    }
    if (typeof formStartedAt === 'number' && Number.isFinite(formStartedAt)) {
      const elapsedMs = Date.now() - formStartedAt;
      if (elapsedMs >= 0 && elapsedMs < 400) {
        return next(createError('Please wait a moment before submitting.', 429));
      }
    }

    if (!email || !password) {
      return next(createError('Email and password are required.', 400));
    }

    // Must explicitly select passwordHash because select: false in schema
    const loginId = String(email).trim();
    let normalizedPhone: string | undefined;
    try { normalizedPhone = normalizePhone(loginId); } catch { normalizedPhone = undefined; }
    // Imported members receive a non-deliverable placeholder email until they add
    // their own address. It must never become a second, guessable sign-in name.
    const canUseEmail = !loginId.toLowerCase().endsWith('@member.local');
    const user = await User.findOne({ $or: [...(canUseEmail ? [{ email: loginId.toLowerCase() }] : []), ...(normalizedPhone ? [{ phone: normalizedPhone }] : [])] }).select('+passwordHash');
    if (!user) {
      return next(createError('Invalid email or password.', 401));
    }

    if (user.status !== UserStatus.ACTIVE) {
      return next(createError(`Account is ${user.status.toLowerCase()}. Please contact administrator.`, 403));
    }

    if (user.isLoginLocked) {
      return next(createError('This account is locked due to multiple failed login attempts. Please contact an Administrator to unlock it.', 423));
    }

    if (user.lockoutUntil && user.lockoutUntil > new Date()) {
      const minsLeft = Math.max(1, Math.ceil((user.lockoutUntil.getTime() - Date.now()) / 60000));
      return next(createError(`Too many failed login attempts. Please try again in ${minsLeft} minute(s).`, 429));
    }

    const isMatch = await comparePassword(password, user.passwordHash);
    if (!isMatch) {
      const nextAttempts = Number(user.failedLoginAttempts || 0) + 1;
      user.failedLoginAttempts = nextAttempts;

      if (nextAttempts >= 5) {
        if (user.role === UserRole.SUPER_ADMIN) {
          // Guard against permanent Super Admin self-lockout DoS: apply 60-min cooldown instead
          user.lockoutUntil = new Date(Date.now() + 60 * 60 * 1000);
        } else {
          user.isLoginLocked = true;
          user.lockedAt = new Date();
          user.lockReason = 'Locked automatically after 5 failed login attempts.';
          user.sessionVersion = Number(user.sessionVersion || 0) + 1;
        }
        await user.save();
        await AuditLog.create({
          performedBy: user._id,
          action: 'ACCOUNT_LOGIN_LOCKED',
          entityName: 'User',
          entityId: user._id,
          reason: `Account locked/throttled after ${nextAttempts} consecutive failed login attempts.`,
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        });
        return next(createError(
          user.role === UserRole.SUPER_ADMIN
            ? 'Too many failed attempts. Account temporarily throttled for 60 minutes.'
            : 'Account locked after 5 failed login attempts. Please contact an Administrator to unlock your account.',
          423
        ));
      }

      if (nextAttempts >= 3) {
        user.lockoutUntil = new Date(Date.now() + 15 * 60 * 1000);
        await user.save();
        return next(createError('Too many failed login attempts. Temporarily blocked for 15 minutes.', 429));
      }

      await user.save();
      const remaining = 3 - nextAttempts;
      return next(createError(`Invalid email or password. (${remaining} attempt(s) before temporary block)`, 401));
    }

    user.failedLoginAttempts = 0;
    user.lockoutUntil = null;
    user.lastLoginAt = new Date();
    await user.save();

    const token = generateToken({
      userId: user._id.toString(),
      email: user.email,
      role: user.role,
      accountantType: user.accountantType,
      sessionVersion: user.sessionVersion || 0,
    });
    setAuthCookie(res, token);

    // Audit log login event
    await AuditLog.create({
      performedBy: user._id,
      action: 'LOGIN',
      entityName: 'User',
      entityId: user._id,
      reason: 'User logged in successfully',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.status(200).json({
      success: true,
      message: 'Login successful.',
      data: {
        token,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          designation: user.designation || null,
          memberId: user.memberId || null,
          accountantType: user.accountantType,
          status: user.status,
          mustChangePassword: Boolean(user.mustChangePassword),
          signatureImage: user.signatureImage || null,
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/auth/google
 * Verifies a Google ID Token and signs in only pre-registered active users matching the verified email.
 */
export async function googleLogin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    if (!googleClientId) {
      return next(createError('Google Sign-In is not configured on the server yet.', 503));
    }

    const idToken = String(req.body?.idToken || req.body?.credential || '').trim();
    if (!idToken) {
      return next(createError('Google credential token is required.', 400));
    }

    const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    if (!verifyRes.ok) {
      return next(createError('Invalid or expired Google sign-in token.', 401));
    }

    const payload = (await verifyRes.json()) as {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
    };

    const isVerified = payload.email_verified === true || payload.email_verified === 'true';
    if (!isVerified || !payload.email || payload.aud !== googleClientId) {
      return next(createError('Google token verification failed.', 401));
    }

    const normalizedEmail = payload.email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return next(createError('No approved NS Foundation account matches this Google email. Please contact an Administrator.', 403));
    }
    if (user.status !== UserStatus.ACTIVE) {
      return next(createError(`Account is ${user.status.toLowerCase()}. Please contact administrator.`, 403));
    }
    if (user.isLoginLocked) {
      return next(createError('This account is locked. Please contact an Administrator to unlock it.', 423));
    }

    user.googleId = payload.sub || user.googleId || null;
    user.emailVerifiedAt = user.emailVerifiedAt || new Date();
    user.failedLoginAttempts = 0;
    user.lockoutUntil = null;
    user.lastLoginAt = new Date();
    await user.save();

    const token = generateToken({
      userId: user._id.toString(),
      email: user.email,
      role: user.role,
      accountantType: user.accountantType,
      sessionVersion: user.sessionVersion || 0,
    });
    setAuthCookie(res, token);

    await AuditLog.create({
      performedBy: user._id,
      action: 'LOGIN_GOOGLE',
      entityName: 'User',
      entityId: user._id,
      reason: 'User signed in via verified Google account',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.status(200).json({
      success: true,
      message: 'Google sign-in successful.',
      data: {
        token,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          designation: user.designation || null,
          memberId: user.memberId || null,
          accountantType: user.accountantType,
          status: user.status,
          mustChangePassword: Boolean(user.mustChangePassword),
          signatureImage: user.signatureImage || null,
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/auth/logout
 * Clears auth cookie so browser session state is cleanly purged.
 */
export async function logoutUser(_req: AuthRequest, res: Response): Promise<void> {
  clearAuthCookie(res);
  res.status(200).json({ success: true, message: 'Signed out.' });
}

/** Password change: supports both first-login activation and voluntary self-service change with currentPassword verification. */
export async function changePassword(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) return next(createError('Authentication required.', 401));
    const isFirstLoginActivation = Boolean(req.user.mustChangePassword);
    if (isFirstLoginActivation && req.user.temporaryPasswordExpiresAt && req.user.temporaryPasswordExpiresAt < new Date()) {
      return next(createError('Your temporary activation password has expired. Please contact an administrator for recovery.', 403));
    }

    const storedUser = await User.findById(req.user._id).select('+passwordHash');
    if (!storedUser) return next(createError('User account not found.', 404));

    if (!isFirstLoginActivation) {
      const currentPassword = String(req.body?.currentPassword || '');
      if (!currentPassword) {
        return next(createError('Current password is required.', 400));
      }
      const isCurrentValid = await comparePassword(currentPassword, storedUser.passwordHash);
      if (!isCurrentValid) {
        return next(createError('Current password is incorrect.', 401));
      }
    }

    const password = validatePassword(req.body?.password);
    const isSameAsCurrent = await comparePassword(password, storedUser.passwordHash);
    if (isSameAsCurrent) {
      return next(createError('New password must be different from your current password.', 400));
    }

    storedUser.passwordHash = await hashPassword(password);
    storedUser.mustChangePassword = false;
    storedUser.temporaryPasswordExpiresAt = null;
    storedUser.passwordChangedAt = new Date();
    storedUser.failedLoginAttempts = 0;
    storedUser.lockoutUntil = null;
    storedUser.sessionVersion = Number(storedUser.sessionVersion || 0) + 1;
    await storedUser.save();

    const freshToken = generateToken({
      userId: storedUser._id.toString(),
      email: storedUser.email,
      role: storedUser.role,
      accountantType: storedUser.accountantType,
      sessionVersion: storedUser.sessionVersion || 0,
    });
    setAuthCookie(res, freshToken);

    await AuditLog.create({
      performedBy: storedUser._id,
      action: isFirstLoginActivation ? 'MEMBER_ACTIVATED_PASSWORD_CHANGED' : 'SELF_SERVICE_PASSWORD_CHANGED',
      entityName: 'User',
      entityId: storedUser._id,
      reason: isFirstLoginActivation
        ? 'Temporary activation password replaced.'
        : 'User changed their own password after verifying current password.',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.json({
      success: true,
      message: isFirstLoginActivation
        ? 'Password changed. Your account is now active.'
        : 'Password updated successfully. All other active sessions have been signed out.',
      data: { token: freshToken },
    });
  } catch (error) { next(error); }
}

/** Lists operational staff without exposing credentials or raw routing keys. */
export async function listStaff(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const staff = await User.find({ accountantType: { $in: Object.values(AccountantType) } })
      .select('name email phone role accountantType linkedGatewayChannels gatewayAccessKeyPrefix status createdAt offboardedAt')
      .sort({ createdAt: -1 }).lean();
    res.json({ success: true, data: staff });
  } catch (error) { next(error); }
}

/** Lists active member accounts eligible to receive an operational responsibility. */
export async function listStaffCandidates(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const candidates = await User.find({ memberId: { $ne: null }, status: UserStatus.ACTIVE })
      .populate('memberId', 'memberId name')
      .select('name email phone role designation accountantType memberId')
      .sort({ name: 1 })
      .lean();
    res.json({ success: true, data: candidates });
  } catch (error) { next(error); }
}

/** Appoints an existing active member to a vacant accountant responsibility without duplicating their identity. */
export async function appointMemberStaff(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) return next(createError('Authentication required.', 401));
    const { userId, accountantType, linkedGatewayChannels = [], custodyAccounts = [], reason } = req.body;
    if (!userId || !accountantType || !reason?.trim()) return next(createError('Member, responsibility type, and appointment reason are required.', 400));
    if (!Object.values(AccountantType).includes(accountantType)) return next(createError('Staff type must be PRIMARY or ASSISTANT.', 400));
    if (!Array.isArray(linkedGatewayChannels) || linkedGatewayChannels.some((channel) => !Object.values(CustodyChannel).includes(channel))) return next(createError('One or more linked gateway channels are invalid.', 400));
    if (!Array.isArray(custodyAccounts) || custodyAccounts.some((account) => !account?.channel || !Object.values(CustodyChannel).includes(account.channel) || !String(account.accountNumber || '').trim())) return next(createError('Each custody account needs a valid channel and account number.', 400));
    if (new Set(custodyAccounts.map((account) => account.channel)).size !== custodyAccounts.length) return next(createError('Only one custody account per payment channel can be created at appointment.', 400));
    if (custodyAccounts.some((account) => !linkedGatewayChannels.includes(account.channel))) return next(createError('Every configured custody account must be an enabled receiving gateway.', 400));
    const [candidate, occupied] = await Promise.all([
      User.findById(userId).select('+gatewayAccessKeyHash'),
      User.findOne({ _id: { $ne: userId }, accountantType, status: UserStatus.ACTIVE }),
    ]);
    if (!candidate?.memberId || candidate.status !== UserStatus.ACTIVE) return next(createError('Select an active member account for this responsibility.', 400));
    if (occupied) return next(createError(`The ${accountantType.toLowerCase()} responsibility is already occupied. Use the controlled handover action.`, 409));
    const beforeState = { role: candidate.role, accountantType: candidate.accountantType, linkedGatewayChannels: candidate.linkedGatewayChannels };
    const routingKey = createGatewayKey();
    if (candidate.role === UserRole.MEMBER) candidate.role = UserRole.ACCOUNTANT;
    candidate.accountantType = accountantType;
    candidate.linkedGatewayChannels = linkedGatewayChannels;
    candidate.gatewayAccessKeyHash = routingKey.hash;
    candidate.gatewayAccessKeyPrefix = routingKey.prefix;
    candidate.offboardedAt = null;
    candidate.offboardedBy = null;
    candidate.sessionVersion = Number(candidate.sessionVersion || 0) + 1;
    await candidate.save();
    const createdAccounts = await CustodyAccount.insertMany(custodyAccounts.map((account) => ({
      name: String(account.name || `${candidate.name} ${account.channel}`).trim(), accountType: AccountType.ACCOUNTANT_CUSTODY,
      holderId: candidate._id, channel: account.channel, accountNumber: String(account.accountNumber).trim(), notes: String(account.notes || `Created during ${accountantType.toLowerCase()} appointment.`).trim(), cachedBalance: 0, isActive: true,
    })));
    await AuditLog.create({ performedBy: req.user._id, action: 'APPOINT_MEMBER_STAFF', entityName: 'User', entityId: candidate._id, beforeState, afterState: { role: candidate.role, accountantType, linkedGatewayChannels, custodyAccounts: createdAccounts.map((account) => ({ id: account._id, channel: account.channel, accountNumber: account.accountNumber })) }, reason: reason.trim(), ipAddress: req.ip, userAgent: req.headers['user-agent'] });
    res.status(200).json({ success: true, message: 'Member appointed and custody accounts configured.', data: { id: candidate._id, name: candidate.name, accountantType, custodyAccounts: createdAccounts, gatewayAccessKey: routingKey.raw } });
  } catch (error) { next(error); }
}

/** Hands a responsibility to an existing member after all outgoing custody balances are transferred/reconciled. */
export async function handoverStaff(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) return next(createError('Authentication required.', 401));
    const { outgoingStaffId, successorUserId, successorCustodyAccountIds = [], successorCustodySetup = [], linkedGatewayChannels = [], autoTransferBalances = false, temporaryPassword, reason } = req.body;
    if (!outgoingStaffId || !successorUserId || !Array.isArray(successorCustodyAccountIds) || !reason?.trim()) return next(createError('Outgoing staff, successor, successor custody accounts, and handover reason are required.', 400));
    if (outgoingStaffId === successorUserId) return next(createError('Outgoing staff and successor must be different people.', 400));
    if (!Array.isArray(linkedGatewayChannels) || linkedGatewayChannels.some((channel) => !Object.values(CustodyChannel).includes(channel))) return next(createError('One or more linked gateway channels are invalid.', 400));
    const outgoing = await User.findById(outgoingStaffId).select('+gatewayAccessKeyHash');
    const successor = await User.findById(successorUserId).select('+gatewayAccessKeyHash');
    if (!outgoing?.accountantType || outgoing.status !== UserStatus.ACTIVE) return next(createError('Outgoing operational staff member is not active.', 404));
    if (!successor?.memberId || successor.status !== UserStatus.ACTIVE) return next(createError('Successor must be an active member account.', 400));
    if (successor.accountantType) return next(createError('Successor already holds an accountant responsibility.', 409));
    if (temporaryPassword !== undefined && temporaryPassword !== '' && (typeof temporaryPassword !== 'string' || temporaryPassword.length < 8)) return next(createError('Temporary password must contain at least 8 characters.', 400));
    const accountsToCreate = Array.isArray(successorCustodySetup) ? successorCustodySetup.filter((account) => String(account?.accountNumber || '').trim()) : [];
    if (!Array.isArray(successorCustodySetup) || accountsToCreate.some((account) => !Object.values(CustodyChannel).includes(account?.channel))) return next(createError('Each new successor custody account needs a valid channel.', 400));
    for (const setup of accountsToCreate) {
      const exists = await CustodyAccount.exists({ holderId: successor._id, channel: setup.channel, isActive: true });
      if (!exists) await CustodyAccount.create({ name: String(setup.name || `${successor.name} ${setup.channel}`).trim(), accountType: AccountType.ACCOUNTANT_CUSTODY, holderId: successor._id, channel: setup.channel, accountNumber: String(setup.accountNumber).trim(), notes: 'Created during accountant responsibility handover.', cachedBalance: 0, isActive: true });
    }
    const requestedAccountIds = successorCustodyAccountIds.length ? successorCustodyAccountIds : (await CustodyAccount.find({ holderId: successor._id, isActive: true }).select('_id')).map((account) => account._id);
    const successorAccounts = await CustodyAccount.find({ _id: { $in: requestedAccountIds }, holderId: successor._id, isActive: true });
    if (successorCustodyAccountIds.length && successorAccounts.length !== new Set(successorCustodyAccountIds).size) return next(createError('Every selected successor custody account must be active and belong to the successor.', 400));
    const missingChannels = linkedGatewayChannels.filter((channel) => !successorAccounts.some((account) => account.channel === channel));
    if (missingChannels.length) return next(createError(`Create/select successor custody accounts for: ${missingChannels.join(', ')}.`, 400));
    let outgoingAccounts: any[];
    const generatedTransfers: string[] = [];
    if (autoTransferBalances) {
      const sources = await CustodyAccount.find({ holderId: outgoing._id, isActive: true });
      for (const source of sources) {
        const { currentBalance } = await CustodyService.getDerivedAccountBalance(source._id);
        if (currentBalance < -0.01) return next(createError(`Cannot automatically hand over ${source.name} because it has a negative balance. Reconcile it first.`, 409));
        if (currentBalance < 0.01) continue;
        const destination = successorAccounts.find((account) => account.channel === source.channel) || successorAccounts[0];
        const transfer = await CustodyService.transferFunds({ sourceAccountId: String(source._id), destinationAccountId: String(destination._id), fromAccountantId: String(outgoing._id), toAccountantId: String(successor._id), amount: currentBalance, purpose: `Responsibility handover: ${source.name} to ${destination.name}`, paymentMethod: source.channel === CustodyChannel.BANK ? 'BANK_TRANSFER' : source.channel, comments: 'Automatically created by accountant responsibility handover.', reason: reason.trim() }, req.user);
        generatedTransfers.push(transfer.transferNumber);
      }
    }
    outgoingAccounts = await assertCustodyHandoverReady(String(outgoing._id));
    const outgoingBefore = { role: outgoing.role, accountantType: outgoing.accountantType, linkedGatewayChannels: outgoing.linkedGatewayChannels, status: outgoing.status };
    const successorBefore = { role: successor.role, accountantType: successor.accountantType, linkedGatewayChannels: successor.linkedGatewayChannels, status: successor.status };
    const routingKey = createGatewayKey();
    await deactivateCustodyAccounts(outgoingAccounts);
    outgoing.role = UserRole.MEMBER;
    outgoing.accountantType = null;
    outgoing.linkedGatewayChannels = [];
    outgoing.gatewayAccessKeyHash = null;
    outgoing.gatewayAccessKeyPrefix = null;
    outgoing.sessionVersion = Number(outgoing.sessionVersion || 0) + 1;
    outgoing.offboardedAt = new Date();
    outgoing.offboardedBy = req.user._id;
    outgoing.status = outgoing.memberId ? UserStatus.ACTIVE : UserStatus.SUSPENDED;
    if (successor.role === UserRole.MEMBER) successor.role = UserRole.ACCOUNTANT;
    successor.accountantType = outgoingBefore.accountantType;
    successor.linkedGatewayChannels = linkedGatewayChannels;
    successor.gatewayAccessKeyHash = routingKey.hash;
    successor.gatewayAccessKeyPrefix = routingKey.prefix;
    successor.offboardedAt = null;
    successor.offboardedBy = null;
    successor.sessionVersion = Number(successor.sessionVersion || 0) + 1;
    if (temporaryPassword) {
      successor.passwordHash = await hashPassword(temporaryPassword);
      successor.mustChangePassword = true;
      successor.temporaryPasswordExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    }
    await Promise.all([outgoing.save(), successor.save()]);
    await AuditLog.create({ performedBy: req.user._id, action: 'HANDOVER_ACCOUNTANT_RESPONSIBILITY', entityName: 'User', entityId: successor._id, beforeState: { outgoing: outgoingBefore, successor: successorBefore, outgoingCustodyAccounts: outgoingAccounts.map((account) => account._id) }, afterState: { outgoing: { id: outgoing._id, status: outgoing.status, role: outgoing.role }, successor: { id: successor._id, role: successor.role, accountantType: successor.accountantType, linkedGatewayChannels }, successorCustodyAccounts: successorAccounts.map((account) => account._id), generatedTransfers }, reason: reason.trim(), ipAddress: req.ip, userAgent: req.headers['user-agent'] });
    res.status(200).json({ success: true, message: 'Responsibility handed over. Historical records remain with the former custodian; future activity uses the successor custody accounts.', data: { successorId: successor._id, gatewayAccessKey: routingKey.raw, generatedTransfers } });
  } catch (error) { next(error); }
}

/** Provisions an accountant profile and returns the generated routing key once. */
export async function provisionStaff(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) return next(createError('Authentication required.', 401));
    const { name, email, password, phone, accountantType, linkedGatewayChannels = [] } = req.body;
    if (!name || !email || !password || !accountantType) return next(createError('Name, email, password, and staff type are required.', 400));
    if (!Object.values(AccountantType).includes(accountantType)) return next(createError('Staff type must be PRIMARY or ASSISTANT.', 400));
    if (password.length < 12) return next(createError('Staff passwords must contain at least 12 characters.', 400));
    if (!Array.isArray(linkedGatewayChannels) || linkedGatewayChannels.some((channel) => !Object.values(CustodyChannel).includes(channel))) return next(createError('One or more linked gateway channels are invalid.', 400));
    if (await User.exists({ email: email.toLowerCase() })) return next(createError('A user with this email address already exists.', 409));
    if (await User.exists({ accountantType, status: UserStatus.ACTIVE })) return next(createError(`The ${accountantType.toLowerCase()} responsibility is already occupied. Use the controlled handover action.`, 409));
    const routingKey = createGatewayKey();
    const staff = await User.create({ name, email, passwordHash: await hashPassword(password), phone: normalizePhone(phone), role: UserRole.ACCOUNTANT, accountantType, linkedGatewayChannels, gatewayAccessKeyHash: routingKey.hash, gatewayAccessKeyPrefix: routingKey.prefix, status: UserStatus.ACTIVE, sessionVersion: 0 });
    await AuditLog.create({ performedBy: req.user._id, action: 'PROVISION_STAFF', entityName: 'User', entityId: staff._id, afterState: { email: staff.email, accountantType, linkedGatewayChannels }, reason: `Provisioned ${accountantType.toLowerCase()} accountant access.`, ipAddress: req.ip, userAgent: req.headers['user-agent'] });
    res.status(201).json({ success: true, message: 'Staff profile provisioned. Save the routing key now; it will not be shown again.', data: { id: staff._id, name: staff.name, email: staff.email, accountantType: staff.accountantType, gatewayAccessKey: routingKey.raw } });
  } catch (error) { next(error); }
}

/** Immediately revokes staff sessions and operational gateway permissions. */
export async function offboardStaff(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) return next(createError('Authentication required.', 401));
    const staff = await User.findById(req.params.id).select('+gatewayAccessKeyHash');
    if (!staff || !staff.accountantType) return next(createError('Operational staff member not found.', 404));
    if (String(staff._id) === String(req.user._id)) return next(createError('You cannot offboard your own active account.', 400));
    const accounts = await assertCustodyHandoverReady(String(staff._id));
    const beforeState = { role: staff.role, accountantType: staff.accountantType, linkedGatewayChannels: staff.linkedGatewayChannels, status: staff.status, custodyAccounts: accounts.map((account) => account._id) };
    await deactivateCustodyAccounts(accounts);
    staff.status = staff.memberId ? UserStatus.ACTIVE : UserStatus.SUSPENDED; staff.role = UserRole.MEMBER; staff.accountantType = null; staff.linkedGatewayChannels = []; staff.gatewayAccessKeyHash = null; staff.gatewayAccessKeyPrefix = null; staff.sessionVersion = Number(staff.sessionVersion || 0) + 1; staff.offboardedAt = new Date(); staff.offboardedBy = req.user._id;
    await staff.save();
    await AuditLog.create({ performedBy: req.user._id, action: 'OFFBOARD_STAFF', entityName: 'User', entityId: staff._id, beforeState, afterState: { status: staff.status, sessionVersion: staff.sessionVersion }, reason: 'Immediate operational role, session, and gateway access revocation.', ipAddress: req.ip, userAgent: req.headers['user-agent'] });
    res.json({ success: true, message: 'Staff access was revoked and linked gateway access disconnected.' });
  } catch (error) { next(error); }
}

/**
 * GET /api/auth/me
 * Protected endpoint returning the profile of the currently logged-in user.
 */
export async function getMe(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      return next(createError('Authentication required.', 401));
    }

    res.status(200).json({
      success: true,
      data: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        phone: req.user.phone,
        role: req.user.role,
        designation: req.user.designation || null,
        memberId: req.user.memberId || null,
        accountantType: req.user.accountantType,
        status: req.user.status,
        mustChangePassword: Boolean(req.user.mustChangePassword),
        signatureImage: req.user.signatureImage || null,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PUT /api/auth/signature
 * Upload or update signature image for current user (Accountants / Staff / Admins).
 */
export async function updateSignature(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      return next(createError('Authentication required.', 401));
    }
    const { signatureImage } = req.body;
    req.user.signatureImage = signatureImage || null;
    await req.user.save();

    // If Primary Accountant or Admin, also sync as default authorized accountant signature in SystemConfig
    if (
      req.user.accountantType === AccountantType.PRIMARY ||
      req.user.role === UserRole.ADMIN ||
      req.user.role === UserRole.SUPER_ADMIN
    ) {
      await SystemConfig.findOneAndUpdate(
        { key: 'ACCOUNTANT_SIGNATURE' },
        {
          key: 'ACCOUNTANT_SIGNATURE',
          value: signatureImage || null,
          description: `Authorized accountant signature set by ${req.user.name}`,
          updatedBy: req.user._id,
        },
        { upsert: true }
      );
    }

    await AuditLog.create({
      performedBy: req.user._id,
      action: 'UPDATE_SIGNATURE',
      entityName: 'User',
      entityId: req.user._id,
      reason: signatureImage ? 'Signature image updated.' : 'Signature image cleared.',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.status(200).json({
      success: true,
      message: 'Signature image updated successfully.',
      data: { signatureImage: req.user.signatureImage },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/auth/register
 * Admin-only endpoint for creating new system accounts (e.g. Accountants, Members, Admins).
 */
export async function register(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { name, email, password, phone, role, accountantType } = req.body;

    if (!name || !email || !password) {
      return next(createError('Name, email, and password are required.', 400));
    }

    validatePassword(password);

    // Validate role if supplied
    if (role && !Object.values(UserRole).includes(role)) {
      return next(createError(`Invalid role: ${role}`, 400));
    }

    // Validate accountantType if supplied
    if (accountantType && !Object.values(AccountantType).includes(accountantType)) {
      return next(createError(`Invalid accountant type: ${accountantType}`, 400));
    }

    if (role === UserRole.SUPER_ADMIN && req.user?.role !== UserRole.SUPER_ADMIN) {
      return next(createError('Only a Super Admin can provision another Super Admin.', 403));
    }
    if (role === UserRole.ACCOUNTANT && !accountantType) {
      return next(createError('An Accountant account must specify PRIMARY or ASSISTANT type.', 400));
    }

    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return next(createError('A user with this email address already exists.', 409));
    }

    const passwordHash = await hashPassword(password);

    const newUser = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: normalizePhone(phone),
      passwordHash,
      role: role || UserRole.MEMBER,
      accountantType: accountantType || null,
      status: UserStatus.ACTIVE,
    });

    // Audit log creation event
    if (req.user) {
      await AuditLog.create({
        performedBy: req.user._id,
        action: 'CREATE_USER',
        entityName: 'User',
        entityId: newUser._id,
        afterState: {
          id: newUser._id,
          email: newUser.email,
          role: newUser.role,
          accountantType: newUser.accountantType,
        },
        reason: `User account created by ${req.user.name}`,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
    }

    res.status(201).json({
      success: true,
      message: 'User registered successfully.',
      data: {
        id: newUser._id,
        name: newUser.name,
        email: newUser.email,
        phone: newUser.phone,
        role: newUser.role,
        accountantType: newUser.accountantType,
        status: newUser.status,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/auth/users
 * Lists all users with their role, member link, and login lockout state for Admin/Super Admin.
 */
export async function listManagedUsers(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const users = await User.find()
      .populate('memberId', 'memberId name phone email')
      .select('name email phone role designation accountantType memberId status isLoginLocked lockoutUntil failedLoginAttempts lockedAt lockReason lastLoginAt')
      .sort({ role: 1, name: 1 })
      .lean();
    res.json({ success: true, data: users });
  } catch (error) { next(error); }
}

/**
 * PATCH /api/auth/users/:id/role
 * Dynamically assigns or revokes operational roles (Accountant, Assistant Accountant, Investment Manager, Admin, or Member)
 * and increments sessionVersion so RBAC permissions update immediately.
 */
export async function updateUserRole(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) return next(createError('Authentication required.', 401));
    const target = await User.findById(req.params.id).select('+gatewayAccessKeyHash');
    if (!target) return next(createError('User not found.', 404));
    if (String(target._id) === String(req.user._id)) {
      return next(createError('You cannot modify your own active role.', 400));
    }
    if (target.role === UserRole.SUPER_ADMIN) {
      return next(createError('Super Admin role cannot be modified here.', 403));
    }

    const { role, accountantType = null, email, reason } = req.body as {
      role?: UserRole;
      accountantType?: AccountantType | null;
      email?: string;
      reason?: string;
    };

    if (role && !Object.values(UserRole).includes(role)) {
      return next(createError('Invalid role selected.', 400));
    }
    if (role === UserRole.SUPER_ADMIN) {
      return next(createError('Cannot assign SUPER_ADMIN via role switcher.', 403));
    }
    if (role === UserRole.ADMIN && req.user.role !== UserRole.SUPER_ADMIN) {
      return next(createError('Only Super Admin can assign or revoke ADMIN access.', 403));
    }
    if (target.role === UserRole.ADMIN && req.user.role !== UserRole.SUPER_ADMIN) {
      return next(createError('Only Super Admin can modify an ADMIN account.', 403));
    }
    if (role === UserRole.ACCOUNTANT && (!accountantType || !Object.values(AccountantType).includes(accountantType))) {
      return next(createError('Accountant role requires PRIMARY or ASSISTANT type.', 400));
    }

    const beforeState = {
      role: target.role,
      accountantType: target.accountantType,
      email: target.email,
    };

    // If removing accountant responsibility, ensure custody balances are reconciled first
    if (target.accountantType && (role !== UserRole.ACCOUNTANT || target.accountantType !== accountantType)) {
      const accounts = await assertCustodyHandoverReady(String(target._id));
      await deactivateCustodyAccounts(accounts);
      target.linkedGatewayChannels = [];
      target.gatewayAccessKeyHash = null;
      target.gatewayAccessKeyPrefix = null;
    }

    if (role) {
      target.role = role;
      target.accountantType = role === UserRole.ACCOUNTANT ? accountantType : null;
    }

    if (email && typeof email === 'string' && email.trim()) {
      const normalizedEmail = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return next(createError('Valid email address is required.', 400));
      }
      const dup = await User.exists({ email: normalizedEmail, _id: { $ne: target._id } });
      if (dup) {
        return next(createError('Another user already uses this email address.', 409));
      }
      target.email = normalizedEmail;
    }

    target.sessionVersion = Number(target.sessionVersion || 0) + 1;
    await target.save();

    await AuditLog.create({
      performedBy: req.user._id,
      action: 'UPDATE_USER_ROLE',
      entityName: 'User',
      entityId: target._id,
      beforeState,
      afterState: { role: target.role, accountantType: target.accountantType, email: target.email },
      reason: (reason && String(reason).trim()) || `Role updated to ${target.role}${target.accountantType ? ` (${target.accountantType})` : ''}.`,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.json({
      success: true,
      message: 'User role and access updated successfully.',
      data: {
        id: target._id,
        name: target.name,
        email: target.email,
        role: target.role,
        accountantType: target.accountantType,
      },
    });
  } catch (error) { next(error); }
}

/**
 * PATCH /api/auth/users/:id/unlock
 * Manually unlocks a user account locked due to 5+ failed login attempts.
 */
export async function unlockUserAccount(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) return next(createError('Authentication required.', 401));
    const target = await User.findById(req.params.id);
    if (!target) return next(createError('User not found.', 404));

    target.isLoginLocked = false;
    target.failedLoginAttempts = 0;
    target.lockoutUntil = null;
    target.lockedAt = null;
    target.lockReason = null;
    await target.save();

    await AuditLog.create({
      performedBy: req.user._id,
      action: 'UNLOCK_USER_ACCOUNT',
      entityName: 'User',
      entityId: target._id,
      reason: 'Administrator manually unlocked user login access.',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.json({ success: true, message: `${target.name} has been unlocked and can now sign in.` });
  } catch (error) { next(error); }
}
