import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middlewares/auth.js';
import {
  getMembers,
  getMemberById,
  updateMember,
  deleteMember,
  getMemberStats,
  generateNextMemberId,
} from '../services/member.service.js';
import { createError } from '../middlewares/error.js';
import { UserRole } from '../types/models.js';
import { previewMemberCsv, saveMemberCsv } from '../services/member-import.service.js';

/**
 * POST /api/members
 * Creates a new member. Requires ADMIN or ACCOUNTANT role.
 */
export async function createMemberHandler(
  _req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  return next(createError('New member registration is closed. Import the approved 2024 roster CSV instead.', 403));
}

/**
 * GET /api/members
 * Retrieves a list of members with search, status filter, and pagination.
 */
export async function getMembersHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { search, status, page, limit, sortBy, sortOrder } = req.query;

    if (req.user?.role === UserRole.MEMBER) {
      const ownMember = req.user.memberId ? await getMemberById(String(req.user.memberId)).catch(() => null) : null;
      res.status(200).json({
        success: true,
        data: ownMember ? [ownMember] : [],
        pagination: { total: ownMember ? 1 : 0, page: 1, limit: 10, totalPages: 1 },
      });
      return;
    }

    const result = await getMembers({
      search: search as string,
      status: status as string,
      page: page ? parseInt(page as string, 10) : 1,
      limit: limit ? parseInt(limit as string, 10) : 10,
      sortBy: sortBy as string,
      sortOrder: sortOrder as 'asc' | 'desc',
    });

    res.status(200).json({
      success: true,
      data: result.members,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/members/stats
 * Returns member metrics (total, active, inactive, dropped).
 */
export async function getMemberStatsHandler(
  _req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const stats = await getMemberStats();
    res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/members/next-id
 * Returns the preview of the next available Member ID (e.g. NSF001).
 */
export async function getNextIdHandler(
  _req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const nextId = await generateNextMemberId();
    res.status(200).json({
      success: true,
      data: { nextId },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/members/:id
 * Retrieves a single member by ID.
 */
export async function getMemberByIdHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (req.user?.role === UserRole.MEMBER && String(req.params.id) !== String(req.user.memberId || '')) {
      return next(createError('Forbidden: Members can only view their own profile.', 403));
    }
    const member = await getMemberById(req.params.id);
    res.status(200).json({
      success: true,
      data: member,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PUT /api/members/:id
 * Updates an existing member profile. Requires ADMIN or ACCOUNTANT.
 */
export async function updateMemberHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      return next(createError('Authentication required.', 401));
    }

    const member = await updateMember(req.params.id, req.body, req.user, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.status(200).json({
      success: true,
      message: `Member ${member.memberId} updated successfully.`,
      data: member,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/members/:id
 * Soft-deletes / marks member as DROPPED. Requires ADMIN role.
 */
export async function deleteMemberHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      return next(createError('Authentication required.', 401));
    }

    const member = await deleteMember(req.params.id, req.user, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.status(200).json({
      success: true,
      message: `Member ${member.memberId} marked as DROPPED.`,
      data: member,
    });
  } catch (error) {
    next(error);
  }
}

export async function previewCsvImportHandler(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try { if (!req.file) return next(createError('Choose a CSV file to preview.', 400)); res.json({ success: true, data: previewMemberCsv(req.file.buffer) }); } catch (error) { next(error); }
}

export async function saveCsvImportHandler(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try { if (!req.user) return next(createError('Authentication required.', 401)); const data = await saveMemberCsv(String(req.body.previewToken || ''), String(req.body.temporaryPassword || ''), req.user); res.status(201).json({ success: true, message: `${data.count} approved members were imported and provisioned.`, data }); } catch (error) { next(error); }
}
