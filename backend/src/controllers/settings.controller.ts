import { NextFunction, Response } from 'express';
import { AuthRequest } from '../middlewares/auth.js';
import { createError } from '../middlewares/error.js';
import { PaymentService } from '../services/payment.service.js';
import {
  getGatewayRateSettings,
  getMonthlyShareSetting,
  getOperationalEndYear,
  saveGatewayRate,
  saveMonthlyShareValue,
  saveOperationalEndYear,
  getModulePermissions,
  saveModulePermissions,
  getUserEffectivePermissions,
  getMemberTransparencySettings,
  saveMemberTransparencySettings,
  getOrganizationLogo,
  saveOrganizationLogo,
} from '../services/settings.service.js';
import { CustodyChannel, UserRole } from '../types/models.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { User } from '../models/User.js';
import { HistoricalSyncService } from '../services/historicalSync.service.js';
import { assertIntegerRange, assertNonNegativeNumber, assertValidObjectId, assertYearMonth } from '../utils/validation.js';

export class SettingsController {
  static async getOrganizationLogo(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try { res.status(200).json({ success: true, data: { logo: await getOrganizationLogo() } }); } catch (error) { next(error); }
  }

  static async getAccountantSignature(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const config = await SystemConfig.findOne({ key: 'ACCOUNTANT_SIGNATURE' }).lean();
      let signature = (config?.value as string) || null;
      if (!signature) {
        const primaryAcc = await User.findOne({ accountantType: 'PRIMARY', signatureImage: { $ne: null } }).select('signatureImage').lean();
        if (primaryAcc?.signatureImage) signature = primaryAcc.signatureImage;
      }
      res.status(200).json({ success: true, data: { signature, signatureImage: signature } });
    } catch (error) { next(error); }
  }

  static async saveOrganizationLogo(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const logo = await saveOrganizationLogo(req.body.logo ?? null, req.user, { ip: req.ip, userAgent: req.headers['user-agent'] });
      res.status(200).json({ success: true, message: logo ? 'Organization logo updated.' : 'Organization logo removed.', data: { logo } });
    } catch (error) { next(error); }
  }

  static async getShareAmount(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await getMonthlyShareSetting() });
    } catch (error) {
      next(error);
    }
  }

  static async saveShareAmount(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const value = Number(req.body.value);
      const setting = await saveMonthlyShareValue(value, req.user, {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res.status(200).json({ success: true, message: 'Organization share amount updated.', data: setting });
    } catch (error) {
      next(error);
    }
  }

  static async getPenaltyRules(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await PaymentService.getPenaltyRules() });
    } catch (error) {
      next(error);
    }
  }

  static async savePenaltyRule(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const { effectiveFrom, effectiveTo, ratePerShare, graceDayOfMonth, description } = req.body;
      if (!effectiveFrom || ratePerShare === undefined || graceDayOfMonth === undefined) {
        return next(createError('effectiveFrom, ratePerShare, and graceDayOfMonth are required.', 400));
      }
      assertYearMonth(effectiveFrom, 'effectiveFrom');
      if (effectiveTo) assertYearMonth(effectiveTo, 'effectiveTo');
      const parsedRate = assertNonNegativeNumber(ratePerShare, 'Penalty rate per share');
      const parsedGrace = assertIntegerRange(graceDayOfMonth, 1, 28, 'Grace day of month');
      const rule = await PaymentService.savePenaltyRule(
        { effectiveFrom, effectiveTo, ratePerShare: parsedRate, graceDayOfMonth: parsedGrace, description },
        req.user
      );
      res.status(200).json({ success: true, message: 'Penalty rule saved.', data: rule });
    } catch (error) {
      next(error);
    }
  }

  static async getPenaltyWaivers(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await PaymentService.getPenaltyWaivers() });
    } catch (error) {
      next(error);
    }
  }

  static async createPenaltyWaiver(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const { month, isGlobal, memberId, reason } = req.body;
      if (!month || !reason) return next(createError('month and reason are required.', 400));
      assertYearMonth(month, 'month');
      if (isGlobal === false && memberId) assertValidObjectId(memberId, 'member ID');
      const waiver = await PaymentService.createPenaltyWaiver(
        { month, isGlobal: isGlobal !== undefined ? Boolean(isGlobal) : true, memberId, reason },
        req.user
      );
      res.status(201).json({ success: true, message: 'Penalty waiver created.', data: waiver });
    } catch (error) {
      next(error);
    }
  }

  static async updatePenaltyRule(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      assertValidObjectId(req.params.id, 'penalty rule ID');
      const { effectiveFrom, effectiveTo, ratePerShare, graceDayOfMonth, description } = req.body;
      if (!effectiveFrom || ratePerShare === undefined || graceDayOfMonth === undefined) return next(createError('effectiveFrom, ratePerShare, and graceDayOfMonth are required.', 400));
      assertYearMonth(effectiveFrom, 'effectiveFrom');
      if (effectiveTo) assertYearMonth(effectiveTo, 'effectiveTo');
      const parsedRate = assertNonNegativeNumber(ratePerShare, 'Penalty rate per share');
      const parsedGrace = assertIntegerRange(graceDayOfMonth, 1, 28, 'Grace day of month');
      res.json({ success: true, data: await PaymentService.updatePenaltyRule(req.params.id, { effectiveFrom, effectiveTo, ratePerShare: parsedRate, graceDayOfMonth: parsedGrace, description }, req.user) });
    } catch (error) { next(error); }
  }

  static async deletePenaltyRule(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try { if (!req.user) return next(createError('Authentication required.', 401)); assertValidObjectId(req.params.id, 'penalty rule ID'); await PaymentService.deletePenaltyRule(req.params.id, req.user); res.json({ success: true, message: 'Penalty rule deleted.' }); } catch (error) { next(error); }
  }

  static async updatePenaltyWaiver(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      assertValidObjectId(req.params.id, 'penalty waiver ID');
      const { month, isGlobal, memberId, reason } = req.body;
      if (!month || !reason) return next(createError('month and reason are required.', 400));
      assertYearMonth(month, 'month');
      if (isGlobal === false && memberId) assertValidObjectId(memberId, 'member ID');
      res.json({ success: true, data: await PaymentService.updatePenaltyWaiver(req.params.id, { month, isGlobal: isGlobal !== false, memberId, reason }, req.user) });
    } catch (error) { next(error); }
  }

  static async deletePenaltyWaiver(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try { if (!req.user) return next(createError('Authentication required.', 401)); assertValidObjectId(req.params.id, 'penalty waiver ID'); await PaymentService.deletePenaltyWaiver(req.params.id, req.user); res.json({ success: true, message: 'Penalty waiver deleted.' }); } catch (error) { next(error); }
  }

  static async getGatewayRates(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await getGatewayRateSettings() });
    } catch (error) { next(error); }
  }

  static async saveGatewayRate(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const { channel, cashoutRatePercentage, fixedFee, roundingIncrement, description } = req.body;
      const rate = await saveGatewayRate({ channel: channel as CustodyChannel, cashoutRatePercentage: Number(cashoutRatePercentage), fixedFee: Number(fixedFee || 0), roundingIncrement: Number(roundingIncrement ?? 0), description }, req.user, { ip: req.ip, userAgent: req.headers['user-agent'] });
      res.status(200).json({ success: true, message: 'Gateway cash-out rule updated.', data: rate });
    } catch (error) { next(error); }
  }

  static async getOperationalEndYear(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try { res.status(200).json({ success: true, data: await getOperationalEndYear() }); } catch (error) { next(error); }
  }

  static async saveOperationalEndYear(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const config = await saveOperationalEndYear(Number(req.body.value), req.user, { ip: req.ip, userAgent: req.headers['user-agent'] });
      res.status(200).json({ success: true, message: 'Operational end year updated.', data: config });
    } catch (error) { next(error); }
  }

  static async getPermissions(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await getModulePermissions();
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async savePermissions(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      if (req.user.role !== UserRole.SUPER_ADMIN) {
        return next(createError('Only Super Admin can dynamically update module permissions.', 403));
      }
      const { roleOrDesignation, modules } = req.body;
      const updated = await saveModulePermissions(roleOrDesignation, modules, req.user, {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res.status(200).json({
        success: true,
        message: `Permissions updated for ${roleOrDesignation}.`,
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getMyPermissions(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const permissions = await getUserEffectivePermissions(req.user);
      res.status(200).json({ success: true, data: permissions });
    } catch (error) {
      next(error);
    }
  }

  static async getMemberTransparency(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try { res.status(200).json({ success: true, data: await getMemberTransparencySettings() }); } catch (error) { next(error); }
  }

  static async saveMemberTransparency(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const settings = await saveMemberTransparencySettings(req.body, req.user, { ip: req.ip, userAgent: req.headers['user-agent'] });
      res.status(200).json({ success: true, message: 'Member transparency settings updated.', data: settings });
    } catch (error) { next(error); }
  }

  static async getMigrationModuleVisibility(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await HistoricalSyncService.getModuleVisibility();
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async setMigrationModuleVisibility(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const enabled = Boolean(req.body.enabled);
      const data = await HistoricalSyncService.setModuleVisibility(enabled, req.user);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}
