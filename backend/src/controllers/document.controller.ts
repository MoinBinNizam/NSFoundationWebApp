import { NextFunction, Response } from 'express';
import { Types } from 'mongoose';
import { AuthRequest } from '../middlewares/auth.js';
import { createError } from '../middlewares/error.js';
import { DocumentService } from '../services/document.service.js';
import { PaymentService } from '../services/payment.service.js';
import { Member } from '../models/Member.js';
import { ShareHistory } from '../models/ShareHistory.js';
import { UserRole } from '../types/models.js';
import { getMemberTransparencySettings } from '../services/settings.service.js';

function send(res: Response, buffer: Buffer, name: string) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(buffer);
}

export class DocumentController {
  static async members(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const memberFilter: Record<string, unknown> = {};
      if (req.user.role === UserRole.MEMBER) {
        memberFilter._id = req.user.memberId || '000000000000000000000000';
      } else {
        memberFilter.status = 'ACTIVE';
      }
      const members = await Member.find(memberFilter)
        .select('name memberId phone status cashoutDue')
        .sort({ memberId: 1 })
        .lean();

      const memberIds = members.map((m) => m._id);
      const latestShares = await ShareHistory.aggregate([
        { $match: { memberId: { $in: memberIds } } },
        { $sort: { effectiveMonth: -1, createdAt: -1 } },
        { $group: { _id: '$memberId', shareCount: { $first: '$shareCount' } } },
      ]);
      const shareMap = new Map(latestShares.map((s) => [String(s._id), Number(s.shareCount || 1)]));

      const enriched = members.map((m) => ({
        ...m,
        shareCount: shareMap.get(String(m._id)) ?? 1,
        currentShares: shareMap.get(String(m._id)) ?? 1,
      }));

      res.status(200).json({ success: true, data: enriched });
    } catch (error) {
      next(error);
    }
  }

  static async memberSummary(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      if (!Types.ObjectId.isValid(req.params.memberId)) {
        return next(createError('Invalid member ID.', 400));
      }
      if (req.user.role === UserRole.MEMBER && String(req.user.memberId || '') !== req.params.memberId) {
        return next(createError('Forbidden: Members can only view their own financial summary.', 403));
      }
      const { year, month, day, timeframe } = req.query;
      const summary = await PaymentService.getMemberPaymentSummary(req.params.memberId, {
        year: year ? String(year) : undefined,
        month: month ? String(month) : undefined,
        day: day ? String(day) : undefined,
        timeframe: timeframe ? String(timeframe) : undefined,
      });
      res.status(200).json({ success: true, data: summary });
    } catch (error) {
      next(error);
    }
  }

  static async statement(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      if (req.user.role === UserRole.MEMBER && String(req.user.memberId || '') !== req.params.memberId) {
        return next(createError('Members may download only their own statement.', 403));
      }
      send(res, await DocumentService.memberStatement(req.params.memberId, req.user), `member-statement-${req.params.memberId}.pdf`);
    } catch (error) {
      next(error);
    }
  }

  static async annual(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      if (req.user.role === UserRole.MEMBER && !(await getMemberTransparencySettings()).allowAnnualProfitLossDownload) {
        return next(createError('Annual profit and loss reports are currently unavailable to member accounts.', 403));
      }
      send(res, await DocumentService.annualReport(Number(req.params.year), req.user), `annual-report-${req.params.year}.pdf`);
    } catch (error) {
      next(error);
    }
  }

  static async annualData(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      const data = await DocumentService.annualReportData(Number(req.params.year), req.user);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async audit(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      if (req.user.role !== UserRole.SUPER_ADMIN) {
        return next(createError('Audit packs require Super Admin access.', 403));
      }
      send(res, await DocumentService.auditPack(Number(req.params.year), req.user), `audit-pack-${req.params.year}.pdf`);
    } catch (error) {
      next(error);
    }
  }

  static async auditData(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return next(createError('Authentication required.', 401));
      if (req.user.role !== UserRole.SUPER_ADMIN) {
        return next(createError('Audit packs require Super Admin access.', 403));
      }
      const data = await DocumentService.auditPackData(Number(req.params.year), req.user);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}
