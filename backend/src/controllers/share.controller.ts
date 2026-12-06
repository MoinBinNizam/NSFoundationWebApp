import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middlewares/auth.js';
import {
  getShareStats,
  getShareHistory,
  getMembersWithShares,
  getMemberCurrentShares,
  recordShareChange,
  recordShareTransfer,
  reconcileMemberYearAccount,
  reconcileAllYearAccounts,
  getYearAccounts,
} from '../services/share.service.js';
import { createError } from '../middlewares/error.js';
import { UserRole } from '../types/models.js';

/**
 * GET /api/shares/stats
 * Global share statistics.
 */
export async function getShareStatsHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (req.user?.role === UserRole.MEMBER) {
      const own = req.user.memberId ? await getMemberCurrentShares(String(req.user.memberId)) : null;
      res.status(200).json({
        success: true,
        data: {
          totalActiveShares: own?.shareCount ?? 0,
          totalMembers: own ? 1 : 0,
          totalTransfers: 0,
          total2024Reconciled: 0,
        },
      });
      return;
    }
    const stats = await getShareStats();
    res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/shares/history
 * Chronological share event log with filters.
 */
export async function getShareHistoryHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { memberId, effectiveMonth, eventType, page, limit } = req.query;
    const effectiveMemberId =
      req.user?.role === UserRole.MEMBER
        ? (req.user.memberId ? String(req.user.memberId) : '000000000000000000000000')
        : (memberId as string);

    const result = await getShareHistory({
      memberId: effectiveMemberId,
      effectiveMonth: effectiveMonth as string,
      eventType: eventType as string,
      page: page ? parseInt(page as string, 10) : 1,
      limit: limit ? parseInt(limit as string, 10) : 20,
    });

    res.status(200).json({
      success: true,
      data: result.history,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/shares/members-shares
 * List of members with current share count and monthly obligation.
 */
export async function getMembersWithSharesHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawData = await getMembersWithShares();
    const data =
      req.user?.role === UserRole.MEMBER
        ? {
            ...rawData,
            members: rawData.members.filter((m: any) => String(m._id) === String(req.user?.memberId || '')),
          }
        : rawData;
    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/shares/member/:memberId
 * Detail of a member's current shares.
 */
export async function getMemberShareDetailHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (req.user?.role === UserRole.MEMBER && String(req.params.memberId) !== String(req.user.memberId || '')) {
      return next(createError('Forbidden: Members can only view their own share details.', 403));
    }
    const data = await getMemberCurrentShares(req.params.memberId);
    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/shares/change
 * Record a normal share change or administrative adjustment.
 */
export async function recordShareChangeHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      return next(createError('Authentication required.', 401));
    }

    const { memberId, effectiveMonth, shareCount } = req.body;
    if (!memberId || !effectiveMonth || shareCount === undefined) {
      return next(createError('memberId, effectiveMonth, and shareCount are required.', 400));
    }

    const shareEvent = await recordShareChange(req.body, req.user, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.status(201).json({
      success: true,
      message: 'Share change recorded successfully.',
      data: shareEvent,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/shares/transfer
 * Transfer shares between existing members.
 */
export async function recordShareTransferHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      return next(createError('Authentication required.', 401));
    }

    const { fromMemberId, toMemberId, shareCount, effectiveMonth } = req.body;
    if (!fromMemberId || !toMemberId || !shareCount || !effectiveMonth) {
      return next(
        createError('fromMemberId, toMemberId, shareCount, and effectiveMonth are required.', 400)
      );
    }

    const result = await recordShareTransfer(req.body, req.user, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.status(201).json({
      success: true,
      message: `Successfully transferred ${shareCount} shares.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/shares/reconcile-year
 * Reconcile a member's annual account for a year.
 */
export async function reconcileYearAccountHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      return next(createError('Authentication required.', 401));
    }

    const { memberId, year } = req.body;
    if (!year) {
      return next(createError('Year is required for annual reconciliation.', 400));
    }

    const parsedYear = parseInt(year, 10);
    const meta = {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    };

    if (memberId && memberId !== 'ALL') {
      const yearAccount = await reconcileMemberYearAccount(
        memberId,
        parsedYear,
        req.user,
        meta
      );

      res.status(200).json({
        success: true,
        message: `Annual account for member ${yearAccount.memberId} for year ${parsedYear} reconciled successfully.`,
        data: yearAccount,
      });
      return;
    }

    const result = await reconcileAllYearAccounts(parsedYear, req.user, meta);
    res.status(200).json({
      success: true,
      message: `Annual accounts for ${result.reconciledCount} members reconciled successfully for year ${parsedYear}.`,
      data: result,
    });
    return;
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/shares/annual-accounts
 * List of annual reconciled accounts.
 */
export async function getYearAccountsHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { year, memberId } = req.query;
    const effectiveMemberId =
      req.user?.role === UserRole.MEMBER
        ? (req.user.memberId ? String(req.user.memberId) : '000000000000000000000000')
        : (memberId as string);
    const accounts = await getYearAccounts({
      year: year ? parseInt(year as string, 10) : undefined,
      memberId: effectiveMemberId,
    });

    const summary = {
      totalMembers: accounts.length,
      settledMembers: accounts.filter((a: any) => a.isSettled).length,
      unsettledMembers: accounts.filter((a: any) => !a.isSettled).length,
      totalAnnualObligation: accounts.reduce((sum: number, a: any) => sum + (a.annualObligation || 0), 0),
      totalPrincipalPaid: accounts.reduce((sum: number, a: any) => sum + (a.totalPrincipalPaid || 0), 0),
      totalPenaltyPaid: accounts.reduce((sum: number, a: any) => sum + (a.totalPenaltyPaid || 0), 0),
      totalCashoutPaid: accounts.reduce((sum: number, a: any) => sum + (a.totalCashoutPaid || 0), 0),
      totalPaid: accounts.reduce((sum: number, a: any) => sum + (a.totalPaid || 0), 0),
      totalShortfall: accounts.reduce((sum: number, a: any) => sum + (a.shortfall || 0), 0),
      totalAdvance: accounts.reduce((sum: number, a: any) => sum + (a.excessAdvance || 0), 0),
    };

    res.status(200).json({
      success: true,
      data: accounts,
      summary,
    });
  } catch (error) {
    next(error);
  }
}
