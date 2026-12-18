import { Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { AuthRequest } from '../middlewares/auth.js';
import { AnnualClosing, CustodyAccount, Expense, InvestmentProject, InvestmentReturn, Member, Payment, MonthlyLedger, ShareHistory, PaymentReceipt, User } from '../models/index.js';
import { UserRole } from '../types/models.js';
import { ReceiptGateway, ReceiptStatus } from '../types/receipt.js';
import { createError } from '../middlewares/error.js';
import { getMemberTransparencySettings } from '../services/settings.service.js';
import { ReceiptStorageService } from '../services/ocr/storage/receipt-storage.service.js';
import { PaymentService } from '../services/payment.service.js';

async function resolveOrLinkMemberId(req: AuthRequest): Promise<Types.ObjectId | null> {
  if (!req.user) return null;
  if (req.user.memberId) return req.user.memberId as Types.ObjectId;
  const orConditions: Array<Record<string, unknown>> = [];
  if (req.user.email) {
    orConditions.push({ email: req.user.email.trim().toLowerCase() });
  }
  if (req.user.phone) {
    orConditions.push({ phone: req.user.phone.trim() });
  }
  if (!orConditions.length) return null;
  const matchedMember = await Member.findOne({ $or: orConditions }).select('_id').lean();
  if (!matchedMember) return null;
  const alreadyLinked = await User.findOne({ memberId: matchedMember._id, _id: { $ne: req.user._id } }).select('_id').lean();
  if (alreadyLinked) return null;
  await User.updateOne({ _id: req.user._id }, { $set: { memberId: matchedMember._id } });
  req.user.memberId = matchedMember._id as Types.ObjectId;
  return matchedMember._id as Types.ObjectId;
}

export async function getMyPortal(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const memberId = await resolveOrLinkMemberId(req);
    if (!memberId) return next(createError('This account is not linked to a member profile.', 403));
    const member = await Member.findById(memberId).lean();
    if (!member) return next(createError('Linked member profile was not found.', 404));
    const [share, payments, ledgers] = await Promise.all([
      ShareHistory.findOne({ memberId: member._id }).sort({ effectiveMonth: -1, createdAt: -1 }).lean(),
      Payment.find({ memberId: member._id }).select('receiptNumber paymentDate totalAmount principalAmount penaltyAmount advanceAmount cashoutCharge paymentMethod status').sort({ paymentDate: -1 }).limit(50).lean(),
      MonthlyLedger.find({ memberId: member._id }).sort({ month: -1 }).limit(24).lean(),
    ]);
    const nonCancelledPayments = payments.filter((p) => p.status !== 'CANCELLED');
    const totalPayments = nonCancelledPayments.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);
    const totalPenaltyPaid = ledgers.reduce((sum, l) => sum + Number(l.penaltyPaid || 0), 0);
    const totalPenaltyDue = ledgers.reduce((sum, l) => sum + Math.max(0, Number(l.penaltyDue || 0) - Number(l.penaltyPaid || 0) - Number(l.penaltyWaived || 0)), 0);
    const totalPrincipalDue = ledgers.reduce((sum, l) => sum + Math.max(0, Number(l.principalDue || 0) - Number(l.principalPaid || 0)), 0);
    const totalDues = totalPrincipalDue + totalPenaltyDue + Number(member.cashoutDue || 0);
    const advance = ledgers.reduce((sum, item) => sum + Number(item.excessAdvance || 0), 0);

    res.json({
      success: true,
      data: {
        member,
        currentShares: share?.shareCount || 1,
        due: totalDues,
        advance,
        payments,
        ledgers,
        summary: {
          totalPayments,
          totalDues,
          totalPenaltyPaid,
          totalPenaltyDue,
          totalPrincipalDue,
        },
      },
    });
  } catch (error) { next(error); }
}

/**
 * Member-safe organization overview. This deliberately omits custody accounts,
 * individual member data, funding sources, and audit-log details.
 */
export async function getOrganizationTransparency(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user?.memberId) return next(createError('A linked member profile is required.', 403));
    const disclosure = await getMemberTransparencySettings();
    const result: Record<string, unknown> = { disclosure };
    const [collections, expenses, returns, projects, annualClosings] = await Promise.all([
      disclosure.showCollections ? Payment.aggregate([{ $match: { status: { $ne: 'CANCELLED' } } }, { $group: { _id: null, total: { $sum: '$totalAmount' } } }]) : [],
      disclosure.showExpenses ? Expense.aggregate([{ $group: { _id: null, total: { $sum: '$amount' } } }]) : [],
      disclosure.showRealizedProfit ? InvestmentReturn.aggregate([{ $group: { _id: null, profit: { $sum: '$actualProfit' }, loss: { $sum: '$actualLoss' } } }]) : [],
      disclosure.showInvestmentProjects || disclosure.showExpectedProfit ? InvestmentProject.find({ status: { $in: ['ACTIVE', 'MATURED'] } }).select('projectId name category status startDate maturityDate totalFunded expectedROI').sort({ startDate: -1 }).lean() : [],
      disclosure.allowAnnualProfitLossDownload ? AnnualClosing.find({ status: 'LOCKED' }).select('year').sort({ year: -1 }).lean() : [],
    ]);
    if (disclosure.showCollections) result.collections = Number(collections[0]?.total || 0);
    if (disclosure.showExpenses) result.expenses = Number(expenses[0]?.total || 0);
    if (disclosure.showRealizedProfit) {
      const realizedProfit = Number(returns[0]?.profit || 0);
      const realizedLoss = Number(returns[0]?.loss || 0);
      result.realizedProfit = realizedProfit;
      result.realizedLoss = realizedLoss;
      result.netRealizedProfit = realizedProfit - realizedLoss;
    }
    const safeProjects = projects.map((project) => ({
      projectId: project.projectId,
      name: project.name,
      category: project.category || 'General',
      status: project.status,
      startDate: project.startDate,
      maturityDate: project.maturityDate || null,
      totalFunded: project.totalFunded,
      expectedROI: project.expectedROI ?? null,
    }));
    if (disclosure.showInvestmentProjects) result.projects = safeProjects;
    if (disclosure.showExpectedProfit) {
      result.expectedProfit = safeProjects.filter((project) => project.status === 'ACTIVE').reduce((sum, project) => sum + Number(project.totalFunded || 0) * Number(project.expectedROI || 0) / 100, 0);
    }
    if (disclosure.allowAnnualProfitLossDownload) result.availableAnnualReportYears = annualClosings.map((closing) => closing.year);
    res.json({ success: true, data: result });
  } catch (error) { next(error); }
}

export function requireOwnMember(req: AuthRequest, _res: Response, next: NextFunction): void {
  if (!req.user?.memberId) return next(createError('A linked member profile is required.', 403));
  if (req.user.role === UserRole.MEMBER && String(req.user.memberId) !== req.params.memberId) return next(createError('Members may access only their own records.', 403));
  next();
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function detectImageTypeFromMagicBytes(buf: Buffer): 'image/jpeg' | 'image/png' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  return null;
}

/**
 * Member Self-Service: List active accountants so members can select who received the deposit.
 */
export async function getDepositAccountants(_req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const accountants = await User.find({ role: UserRole.ACCOUNTANT, status: 'ACTIVE' })
      .select('_id name accountantType')
      .sort({ accountantType: 1, name: 1 })
      .lean();
    res.json({ success: true, data: accountants });
  } catch (error) {
    next(error);
  }
}

/**
 * Member Self-Service: Submit offline deposit proof (bKash/Nagad/Bank/Cash) with optional TrxID,
 * required accountant selection, target month(s), and required JPG/PNG receipt slip upload.
 * Enters the Accountant's review queue for verification.
 */
export async function submitDepositRequest(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user?.memberId) return next(createError('A linked member profile is required.', 403));
    const member = await Member.findById(req.user.memberId);
    if (!member) return next(createError('Member profile not found.', 404));

    const { amount, paymentMethod, transactionReference, paymentDate, targetMonth, notes, slipFile, accountantId } = req.body;

    // Validate amount
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 10_000_000) {
      return next(createError('A valid payment amount between 1 and 10,000,000 is required.', 400));
    }

    // Validate paymentMethod enum
    const allowedMethods = new Set(['BKASH', 'NAGAD', 'BANK_TRANSFER', 'CASH']);
    const cleanMethod = sanitizeText(paymentMethod || 'BKASH', 30).toUpperCase();
    if (!allowedMethods.has(cleanMethod)) {
      return next(createError('Invalid payment method selected.', 400));
    }

    // Validate required Accountant selection
    const cleanAccountantId = typeof accountantId === 'string' ? accountantId.trim() : '';
    if (!cleanAccountantId || !Types.ObjectId.isValid(cleanAccountantId)) {
      return next(createError('Please select a valid Accountant who received the payment.', 400));
    }
    const accountant = await User.findOne({
      _id: cleanAccountantId,
      role: UserRole.ACCOUNTANT,
      status: 'ACTIVE',
    })
      .select('_id name accountantType')
      .lean();
    if (!accountant) {
      return next(createError('Selected Accountant was not found or is inactive.', 404));
    }

    // Validate paymentDate if provided
    let parsedDate = new Date();
    if (paymentDate !== undefined && paymentDate !== null && String(paymentDate).trim() !== '') {
      const dateStr = sanitizeText(String(paymentDate), 30);
      const candidate = new Date(dateStr);
      if (Number.isNaN(candidate.getTime())) {
        return next(createError('Invalid payment date.', 400));
      }
      parsedDate = candidate;
    }

    // Sanitize optional text fields (Transaction Reference is optional)
    const cleanTrxRef = sanitizeText(transactionReference, 100);
    const cleanTargetMonth = sanitizeText(targetMonth, 60);
    const cleanNotes = sanitizeText(notes, 500);

    // Require JPG / PNG / JPEG slip image
    if (!slipFile || (!slipFile.base64 && typeof slipFile !== 'string')) {
      return next(createError('Payment receipt / screenshot image (JPG, JPEG, or PNG) is required.', 400));
    }

    const rawString: string = typeof slipFile === 'string' ? slipFile : String(slipFile.base64 || '');
    const matches = rawString.match(/^data:([A-Za-z0-9/+.-]+);base64,(.+)$/);
    let declaredMime = typeof slipFile === 'object' && slipFile.type ? String(slipFile.type).toLowerCase() : '';
    let base64Payload = rawString;
    if (matches && matches.length === 3) {
      declaredMime = matches[1].toLowerCase();
      base64Payload = matches[2];
    }

    const allowedDeclaredMimes = new Set(['image/jpeg', 'image/jpg', 'image/png']);
    if (declaredMime && !allowedDeclaredMimes.has(declaredMime)) {
      return next(createError('Only JPG, JPEG, and PNG image files are allowed for receipt uploads.', 400));
    }

    const buffer = Buffer.from(base64Payload, 'base64');
    if (buffer.length === 0) {
      return next(createError('Uploaded receipt image is empty or corrupted.', 400));
    }
    if (buffer.length > 10 * 1024 * 1024) {
      return next(createError('Receipt image size exceeds the 10MB limit.', 400));
    }

    const verifiedMime = detectImageTypeFromMagicBytes(buffer);
    if (!verifiedMime) {
      return next(createError('Invalid file content. Only genuine JPG, JPEG, and PNG images are allowed.', 400));
    }

    const receiptId = `MEMBER_DEP_${Date.now()}_${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const ext = verifiedMime === 'image/png' ? '.png' : '.jpg';
    const rawName = typeof slipFile === 'object' && slipFile.name ? sanitizeText(slipFile.name, 120) : '';
    const safeBaseName = (rawName || `slip-${member.memberId}-${receiptId}`).replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.(jpg|jpeg|png)$/i, '');
    const originalFilename = `${safeBaseName}${ext}`;

    const storageResult = await ReceiptStorageService.putBuffer(buffer, originalFilename, verifiedMime, 'payment-receipts');

    // Pre-match an active CustodyAccount belonging to the selected Accountant
    const channelHint = cleanMethod === 'BANK_TRANSFER' ? 'BANK' : cleanMethod;
    const accountantCustodies = await CustodyAccount.find({
      holderId: accountant._id,
      isActive: true,
    })
      .select('_id channel name')
      .lean();
    const matchedCustody =
      accountantCustodies.find((c) => c.channel === channelHint) || accountantCustodies[0] || null;

    const formattedNotes = [
      cleanTargetMonth ? `[মাস/Target: ${cleanTargetMonth}]` : '',
      `[Accountant: ${accountant.name}]`,
      cleanNotes,
    ]
      .filter(Boolean)
      .join(' ');

    const receipt = await PaymentReceipt.create({
      receiptId,
      originalFilename,
      storageKey: storageResult.storageKey,
      fileSize: storageResult.byteSize,
      byteSize: storageResult.byteSize,
      mimeType: verifiedMime,
      sha256: storageResult.sha256,
      gateway:
        cleanMethod === 'BKASH'
          ? ReceiptGateway.BKASH
          : cleanMethod === 'NAGAD'
          ? ReceiptGateway.NAGAD
          : cleanMethod === 'BANK_TRANSFER'
          ? ReceiptGateway.BANK
          : ReceiptGateway.UNKNOWN,
      status: ReceiptStatus.NEEDS_REVIEW,
      uploadedBy: req.user._id,
      uploadedAt: new Date(),
      extractedData: {
        memberIdentifier: member.memberId,
        memberName: member.name,
        senderPhone: member.phone,
        receiverAccount: `${accountant.name} (${accountant.accountantType || 'ACCOUNTANT'})`,
        amount: parsedAmount,
        transactionId: cleanTrxRef || undefined,
        date: parsedDate.toISOString().split('T')[0],
        reference: cleanTargetMonth ? `Target Month: ${cleanTargetMonth}` : (cleanNotes || null),
        rawText: `Member Self-Service Submission for ${cleanTargetMonth || 'Monthly Due'} -> ${accountant.name}`,
        confidence: 1.0,
        provider: 'MEMBER_SELF_SERVICE',
      },
      reviewedData: {
        memberId: member._id,
        custodyAccountId: matchedCustody?._id || null,
        amount: parsedAmount,
        paymentDate: parsedDate,
        paymentMethod: cleanMethod,
        transactionReference: cleanTrxRef || '',
        notes: formattedNotes || `Member Deposit: ${member.name}`,
      },
      memberMatch: {
        selectedMemberId: member._id,
        confidence: 1.0,
        strategy: 'EXACT_ID',
        candidates: [{ memberId: member._id, name: member.name, phone: member.phone, score: 100 }],
      },
    });

    res.status(201).json({
      success: true,
      message: 'Deposit request submitted successfully. It is now awaiting accountant verification.',
      data: {
        receiptId: receipt.receiptId,
        status: receipt.status,
        amount: parsedAmount,
        targetMonth: cleanTargetMonth || null,
        transactionReference: cleanTrxRef,
        accountantName: accountant.name,
        originalFilename,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Member Self-Service: Get list of all submitted deposit receipts and their live review status.
 */
export async function getMyDeposits(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user?.memberId) return next(createError('A linked member profile is required.', 403));
    const member = await Member.findById(req.user.memberId).lean();
    if (!member) return next(createError('Member profile not found.', 404));

    const receipts = await PaymentReceipt.find({
      $or: [
        { uploadedBy: req.user._id },
        { 'memberMatch.selectedMemberId': member._id },
      ],
    })
      .sort({ uploadedAt: -1 })
      .limit(100)
      .lean();

    const formatted = receipts.map((r) => {
      // Extract target month if stored in notes or reference
      const notes = r.reviewedData?.notes || r.extractedData?.reference || '';
      const targetMatch = notes.match(/\[(?:মাস\/Target|Target Month):\s*([^\]]+)\]/i);
      const targetMonth = targetMatch ? targetMatch[1].trim() : null;

      return {
        _id: r._id,
        receiptId: r.receiptId,
        uploadedAt: r.uploadedAt,
        status: r.status,
        amount: r.reviewedData?.amount ?? r.extractedData?.amount ?? 0,
        paymentMethod: r.reviewedData?.paymentMethod || r.gateway || 'UNKNOWN',
        transactionReference: r.reviewedData?.transactionReference || r.extractedData?.transactionId || '',
        paymentDate: r.reviewedData?.paymentDate || r.extractedData?.date || r.uploadedAt,
        targetMonth,
        notes,
        originalFilename: r.originalFilename,
        hasSlip: r.mimeType ? !r.mimeType.includes('text/plain') : false,
        mimeType: r.mimeType,
        paymentId: r.paymentId || null,
        reviewedAt: r.reviewedAt || null,
      };
    });

    res.json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Member Self-Service: Stream member's own uploaded deposit slip image/file securely.
 * Enforces strict anti-IDOR check so members cannot access others' private slips.
 */
export async function getMyDepositSlip(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user?.memberId) return next(createError('A linked member profile is required.', 403));
    const receipt = await PaymentReceipt.findOne({ receiptId: req.params.receiptId });
    if (!receipt) return next(createError('Receipt document not found.', 404));

    // Anti-IDOR: Must be either the uploader or the matched member
    const isOwner =
      (receipt.uploadedBy && receipt.uploadedBy.toString() === req.user._id.toString()) ||
      (receipt.memberMatch?.selectedMemberId && receipt.memberMatch.selectedMemberId.toString() === req.user.memberId.toString());

    if (!isOwner) {
      return next(createError('Access denied: You can only view your own deposit slips.', 403));
    }

    const { stream, fullPath } = await ReceiptStorageService.getReadStream(receipt.storageKey);

    if (fullPath.endsWith('.pdf')) {
      res.setHeader('Content-Type', 'application/pdf');
    } else if (fullPath.endsWith('.webp')) {
      res.setHeader('Content-Type', 'image/webp');
    } else if (fullPath.endsWith('.png')) {
      res.setHeader('Content-Type', 'image/png');
    } else if (fullPath.endsWith('.jpg') || fullPath.endsWith('.jpeg')) {
      res.setHeader('Content-Type', 'image/jpeg');
    } else {
      res.setHeader('Content-Type', receipt.mimeType || 'application/octet-stream');
    }

    res.setHeader('Content-Disposition', `inline; filename="${receipt.originalFilename || 'slip.png'}"`);
    stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

/**
 * Member Self-Service: Get official payment receipt data with allocations.
 * Enforces anti-IDOR so members can only retrieve their own payment receipts.
 */
export async function getMyPaymentReceipt(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user?.memberId) return next(createError('A linked member profile is required.', 403));
    const { paymentId } = req.params;
    const details = await PaymentService.getPaymentDetails(paymentId);

    const paymentMemberId = details.payment?.memberId?._id
      ? details.payment.memberId._id.toString()
      : (details.payment?.memberId as any)?.toString();

    if (paymentMemberId !== req.user.memberId.toString()) {
      return next(createError('Access denied: You can only view your own payment receipts.', 403));
    }

    res.json({
      success: true,
      data: details,
    });
  } catch (error) {
    next(error);
  }
}


