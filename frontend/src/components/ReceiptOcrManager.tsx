import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiRequest, getApiUrl, getAuthToken } from '../services/api';
import { usePreferences } from '../context/PreferencesContext';
import {
  Upload,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Sparkles,
  RefreshCw,
  X,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  Trash2,
  Users,
  Phone,
  Plus,
  Loader2,
  Send,
  Share2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';

export interface MemberOption {
  _id: string;
  memberId: string;
  name: string;
  phone: string;
  linkedPhones?: string[];
  status: string;
  cashoutDue?: number;
}

export interface CustodyOption {
  _id: string;
  name: string;
  accountType: string;
  channel: string;
  accountNumber?: string;
  cachedBalance: number;
}

export interface ReceiptItem {
  _id: string;
  receiptId: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  gateway: 'BKASH' | 'NAGAD' | 'BANK' | 'UNKNOWN';
  status: 'RECEIPT_UPLOADED' | 'PROCESSING' | 'EXTRACTED' | 'NEEDS_REVIEW' | 'READY_TO_POST' | 'POSTED' | 'OCR_FAILED' | 'MATCH_FAILED' | 'DUPLICATE_SUSPECTED';
  extractedData: {
    memberIdentifier: string | null;
    memberName: string | null;
    senderPhone: string | null;
    receiverAccount: string | null;
    amount: number | null;
    date: string | null;
    transactionId: string | null;
    reference: string | null;
    fee: number | null;
    rawText?: string;
    confidence: number;
    provider: string;
  };
  reviewedData?: {
    memberId?: string | null;
    custodyAccountId?: string | null;
    amount?: number;
    paymentDate?: string;
    paymentMethod?: string;
    cashoutChargePaid?: number;
    transactionReference?: string;
    notes?: string;
  };
  memberMatch?: {
    selectedMemberId: string | null;
    confidence: number;
    strategy: string;
    candidates: Array<{ memberId: string; name: string; phone: string; score: number }>;
  };
  custodyMatch?: {
    selectedCustodyAccountId: string | null;
    confidence: number;
    strategy: string;
    candidates: Array<{ custodyAccountId: string; name: string; accountNumber: string; channel: string; score: number }>;
  };
  duplicateCheck?: {
    isDuplicate: boolean;
    duplicateType: string;
    matchedReceiptId?: string | null;
    matchedPaymentId?: string | null;
    matchedTargetMonth?: string | null;
    details?: string | null;
    overrideReason?: string | null;
  };
  paymentId?: string | null;
  uploadedAt: string;
}

interface ReceiptOcrManagerProps {
  membersList: MemberOption[];
  custodyAccounts: CustodyOption[];
  initialReceiptId?: string;
  onInitialReceiptOpened?: () => void;
  onPaymentPosted?: (payment: any) => void;
  onShareReceipt?: (payment: any) => void;
  onClose?: () => void;
  isModalView?: boolean;
}

export const ReceiptOcrManager: React.FC<ReceiptOcrManagerProps> = ({
  membersList,
  custodyAccounts,
  initialReceiptId,
  onInitialReceiptOpened,
  onPaymentPosted,
  onShareReceipt,
  onClose,
  isModalView = false,
}) => {
  const { t } = usePreferences();
  const [receipts, setReceipts] = useState<ReceiptItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [memberFilter, setMemberFilter] = useState<string>('ALL');
  const [uploadMemberId, setUploadMemberId] = useState<string>('');
  const [selectedReceipt, setSelectedReceipt] = useState<ReceiptItem | null>(null);
  const [fileBlobUrl, setFileBlobUrl] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);

  // Review Form State
  const [reviewMemberId, setReviewMemberId] = useState<string>('');
  const [reviewCustodyId, setReviewCustodyId] = useState<string>('');
  const [reviewPaymentMethod, setReviewPaymentMethod] = useState<string>('BKASH');
  const [reviewAmount, setReviewAmount] = useState<string>('');
  const [reviewDate, setReviewDate] = useState<string>('');
  const [reviewTrxId, setReviewTrxId] = useState<string>('');
  const [reviewNotes, setReviewNotes] = useState<string>('');
  const [overrideReason, setOverrideReason] = useState<string>('');
  const [confirmDuplicateOverride, setConfirmDuplicateOverride] = useState<boolean>(false);
  const [allocationPreview, setAllocationPreview] = useState<any>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [removingReceiptId, setRemovingReceiptId] = useState<string | null>(null);
  const [pendingRemoveReceipt, setPendingRemoveReceipt] = useState<ReceiptItem | null>(null);
  const [linkingPhone, setLinkingPhone] = useState(false);
  const [phoneLinkSuccess, setPhoneLinkSuccess] = useState<string | null>(null);
  const [localLinkedPhones, setLocalLinkedPhones] = useState<Record<string, string[]>>({});
  const [receiptZoom, setReceiptZoom] = useState(1);
  const [zoomLightboxOpen, setZoomLightboxOpen] = useState(false);

  const handleLinkPhoneToMember = async (memberId: string, phone: string) => {
    if (!selectedReceipt || !memberId || !phone) return;
    setLinkingPhone(true);
    setActionError(null);
    try {
      await apiRequest<any>(`/payments/receipts/${selectedReceipt.receiptId}/link-sender-phone`, {
        method: 'POST',
        body: JSON.stringify({
          memberId,
          phone,
        }),
      });

      const digits = phone.replace(/\D/g, '');
      const normalized = digits.length > 11 ? digits.slice(-11) : digits;
      setLocalLinkedPhones((prev) => ({
        ...prev,
        [memberId]: [...(prev[memberId] || []), normalized],
      }));
      setPhoneLinkSuccess(phone);
      setTimeout(() => setPhoneLinkSuccess(null), 6000);
    } catch (err: any) {
      setActionError(err.message || 'Failed to link phone number to member profile.');
    } finally {
      setLinkingPhone(false);
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Fetch receipts list with status and member filtering
  const fetchReceipts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      if (memberFilter !== 'ALL') params.append('memberId', memberFilter);
      const query = params.toString() ? `?${params.toString()}` : '';

      const res = await apiRequest<any>(`/payments/receipts${query}`);
      const list = Array.isArray(res.data)
        ? res.data
        : res.data?.receipts || (Array.isArray(res) ? res : []);
      setReceipts(list);
      window.dispatchEvent(new CustomEvent('receipts:updated'));
    } catch (err: any) {
      console.error('Failed to fetch receipts:', err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, memberFilter]);

  useEffect(() => {
    fetchReceipts();
  }, [fetchReceipts]);

  const openedInitialRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialReceiptId || openedInitialRef.current === initialReceiptId) return;
    const match = receipts.find((r) => r.receiptId === initialReceiptId || r._id === initialReceiptId);
    if (match) {
      openedInitialRef.current = initialReceiptId;
      void openReview(match);
      onInitialReceiptOpened?.();
    } else if (!loading) {
      openedInitialRef.current = initialReceiptId;
      apiRequest<ReceiptItem>(`/payments/receipts/${initialReceiptId}`)
        .then((res) => {
          if (res.data) void openReview(res.data);
          onInitialReceiptOpened?.();
        })
        .catch(() => {
          onInitialReceiptOpened?.();
        });
    }
  }, [initialReceiptId, receipts, loading]);

  // Handle file upload (supports targetMemberId for pre-assignment)
  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadProgress(`Uploading ${files.length} receipt${files.length > 1 ? 's' : ''} & running OCR...`);
    setActionError(null);

    const formData = new FormData();
    for (let i = 0; i < files.length; i++) {
      formData.append('receipts', files[i]);
    }
    if (uploadMemberId) {
      formData.append('memberId', uploadMemberId);
    }

    try {
      const res = await apiRequest<any>('/payments/receipts', {
        method: 'POST',
        body: formData,
      });

      setUploadProgress(null);
      if (uploadMemberId && memberFilter !== uploadMemberId) {
        setMemberFilter(uploadMemberId);
      } else {
        await fetchReceipts();
      }

      // If single file uploaded, automatically open review
      const uploadedData = res.data;
      if (Array.isArray(uploadedData) && uploadedData.length === 1) {
        openReview(uploadedData[0]);
      } else if (uploadedData && !Array.isArray(uploadedData) && uploadedData.receiptId) {
        openReview(uploadedData);
      } else if (Array.isArray(uploadedData) && uploadedData.length > 1) {
        // Open the first uploaded receipt in stepper mode
        openReview(uploadedData[0]);
      }
    } catch (err: any) {
      setActionError(err.message || 'Failed to upload and extract receipt.');
      setUploadProgress(null);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Open Receipt in Review Modal
  const openReview = async (receipt: ReceiptItem) => {
    setSelectedReceipt(receipt);
    setActionError(null);
    setAllocationPreview(null);
    setConfirmDuplicateOverride(false);

    // Initial form values from review or extracted data
    const memberId =
      receipt.reviewedData?.memberId ||
      receipt.memberMatch?.selectedMemberId ||
      receipt.memberMatch?.candidates?.[0]?.memberId ||
      '';

    const custodyId =
      receipt.reviewedData?.custodyAccountId ||
      receipt.custodyMatch?.selectedCustodyAccountId ||
      receipt.custodyMatch?.candidates?.[0]?.custodyAccountId ||
      custodyAccounts[0]?._id ||
      '';

    const method =
      receipt.reviewedData?.paymentMethod ||
      (receipt.gateway === 'NAGAD' ? 'NAGAD' : receipt.gateway === 'BANK' ? 'BANK_TRANSFER' : 'BKASH');

    const amount = String(receipt.reviewedData?.amount || receipt.extractedData?.amount || '');
    const date = receipt.reviewedData?.paymentDate
      ? new Date(receipt.reviewedData.paymentDate).toISOString().split('T')[0]
      : receipt.extractedData?.date || new Date().toISOString().split('T')[0];

    const trxId = receipt.reviewedData?.transactionReference || receipt.extractedData?.transactionId || '';
    const notes = receipt.reviewedData?.notes || '';

    setReviewMemberId(memberId);
    setReviewCustodyId(custodyId);
    setReviewPaymentMethod(method);
    setReviewAmount(amount);
    setReviewDate(date);
    setReviewTrxId(trxId);
    setReviewNotes(notes);
    setOverrideReason(receipt.duplicateCheck?.overrideReason || '');

    // Fetch file blob for private viewing
    setLoadingFile(true);
    setFileBlobUrl(null);
    try {
      const token = getAuthToken();
      const response = await fetch(getApiUrl(`/payments/receipts/${receipt.receiptId}/file`), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.ok) {
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        setFileBlobUrl(url);
      }
    } catch (e) {
      console.error('Failed to load receipt file stream:', e);
    } finally {
      setLoadingFile(false);
    }

    // Automatically trigger allocation preview if member & amount present
    if (memberId && amount && Number(amount) > 0) {
      try {
        const prevRes = await apiRequest<any>(`/payments/receipts/${receipt.receiptId}/preview`, {
          method: 'POST',
        });
        if (prevRes.data) {
          setAllocationPreview(prevRes.data);
          if (prevRes.data.duplicateCheck) {
            setSelectedReceipt((prev) => (prev ? { ...prev, duplicateCheck: prevRes.data.duplicateCheck } : null));
          }
        }
      } catch (err) {
        // Fallback to /payments/preview
        try {
          const fallbackRes = await apiRequest<any>('/payments/preview', {
            method: 'POST',
            body: JSON.stringify({
              memberId,
              custodyAccountId: custodyId,
              paymentDate: date,
              totalAmount: Number(amount),
              paymentMethod: method,
            }),
          });
          if (fallbackRes.data) {
            setAllocationPreview(fallbackRes.data);
          }
        } catch (fbErr) {
          console.warn('Could not auto-generate preview:', fbErr);
        }
      }
    }
  };

  const closeReview = () => {
    setSelectedReceipt(null);
    if (fileBlobUrl) {
      URL.revokeObjectURL(fileBlobUrl);
      setFileBlobUrl(null);
    }
  };

  // Stepper navigation between receipts in current view
  const handleNavigateReceipt = (direction: 'prev' | 'next') => {
    if (!selectedReceipt || receipts.length === 0) return;
    const currentIndex = receipts.findIndex((r) => r.receiptId === selectedReceipt.receiptId);
    if (currentIndex < 0) return;

    const targetIndex = direction === 'prev' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex >= 0 && targetIndex < receipts.length) {
      openReview(receipts[targetIndex]);
    }
  };

  const handleRemoveReceipt = (receipt: ReceiptItem) => {
    if (receipt.status === 'POSTED') return;
    setPendingRemoveReceipt(receipt);
  };

  const executeRemoveReceipt = async () => {
    const receipt = pendingRemoveReceipt;
    if (!receipt || receipt.status === 'POSTED') return;

    setRemovingReceiptId(receipt.receiptId);
    setActionError(null);

    try {
      await apiRequest(`/payments/receipts/${receipt.receiptId}`, { method: 'DELETE' });
      setPendingRemoveReceipt(null);
      if (selectedReceipt?.receiptId === receipt.receiptId) {
        closeReview();
      }
      await fetchReceipts();
    } catch (err: any) {
      setActionError(err.message || 'Failed to remove the OCR receipt image.');
    } finally {
      setRemovingReceiptId(null);
    }
  };

  // Live preview calculation when inputs change
  const handleRecalculatePreview = async () => {
    if (!reviewMemberId || !reviewAmount || Number(reviewAmount) <= 0) return;
    try {
      if (selectedReceipt) {
        // First update receipt verification draft on server so preview checks the real member and date
        await apiRequest(`/payments/receipts/${selectedReceipt.receiptId}/review`, {
          method: 'PATCH',
          body: JSON.stringify({
            memberId: reviewMemberId,
            custodyAccountId: reviewCustodyId,
            paymentMethod: reviewPaymentMethod,
            amount: Number(reviewAmount),
            paymentDate: reviewDate ? new Date(reviewDate) : undefined,
            transactionReference: reviewTrxId,
            notes: reviewNotes,
          }),
        });

        const prevRes = await apiRequest<any>(`/payments/receipts/${selectedReceipt.receiptId}/preview`, {
          method: 'POST',
        });
        if (prevRes.data) {
          setAllocationPreview(prevRes.data);
          if (prevRes.data.duplicateCheck) {
            setSelectedReceipt((prev) => (prev ? { ...prev, duplicateCheck: prevRes.data.duplicateCheck } : null));
          }
        }
      } else {
        const prevRes = await apiRequest<any>('/payments/preview', {
          method: 'POST',
          body: JSON.stringify({
            memberId: reviewMemberId,
            custodyAccountId: reviewCustodyId,
            paymentDate: reviewDate,
            totalAmount: Number(reviewAmount),
            paymentMethod: reviewPaymentMethod,
          }),
        });
        if (prevRes.data) {
          setAllocationPreview(prevRes.data);
        }
      }
    } catch (err: any) {
      console.warn('Preview calculation error:', err);
    }
  };

  // Save reviewed receipt fields
  const handleSaveReview = async () => {
    if (!selectedReceipt) return;
    setSubmitting(true);
    setActionError(null);

    try {
      const res = await apiRequest<{ receipt: ReceiptItem }>(
        `/payments/receipts/${selectedReceipt.receiptId}/review`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            memberId: reviewMemberId || null,
            custodyAccountId: reviewCustodyId || null,
            paymentMethod: reviewPaymentMethod,
            amount: Number(reviewAmount) || null,
            paymentDate: reviewDate ? new Date(reviewDate) : undefined,
            transactionReference: reviewTrxId,
            notes: reviewNotes,
          }),
        }
      );

      setSelectedReceipt(res.data.receipt);
      await fetchReceipts();
    } catch (err: any) {
      setActionError(err.message || 'Failed to save review details.');
    } finally {
      setSubmitting(false);
    }
  };

  // Save review and seamlessly move to next receipt in queue
  const handleSaveAndNext = async () => {
    if (!selectedReceipt) return;
    setSubmitting(true);
    setActionError(null);

    try {
      await apiRequest<{ receipt: ReceiptItem }>(
        `/payments/receipts/${selectedReceipt.receiptId}/review`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            memberId: reviewMemberId || null,
            custodyAccountId: reviewCustodyId || null,
            paymentMethod: reviewPaymentMethod,
            amount: Number(reviewAmount) || null,
            paymentDate: reviewDate ? new Date(reviewDate) : undefined,
            transactionReference: reviewTrxId,
            notes: reviewNotes,
          }),
        }
      );

      // Fetch fresh queue
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      if (memberFilter !== 'ALL') params.append('memberId', memberFilter);
      const query = params.toString() ? `?${params.toString()}` : '';
      const listRes = await apiRequest<any>(`/payments/receipts${query}`);
      const updatedList: ReceiptItem[] = Array.isArray(listRes.data)
        ? listRes.data
        : listRes.data?.receipts || [];
      setReceipts(updatedList);

      const currentIndex = updatedList.findIndex((r) => r.receiptId === selectedReceipt.receiptId);
      if (currentIndex >= 0 && currentIndex < updatedList.length - 1) {
        openReview(updatedList[currentIndex + 1]);
      }
    } catch (err: any) {
      setActionError(err.message || 'Failed to save review details.');
    } finally {
      setSubmitting(false);
    }
  };

  // Post payment to authoritative ledger with duplicate prevention and auto-advancing stepper
  const handleConfirmAndPost = async (autoAdvance = true) => {
    if (!selectedReceipt) return;
    setSubmitting(true);
    setActionError(null);

    // Duplicate check enforcement
    if (selectedReceipt.duplicateCheck?.isDuplicate) {
      if (!confirmDuplicateOverride || !overrideReason.trim() || overrideReason.trim().length < 5) {
        setActionError(
          t('ডুপ্লিকেট সতর্কতা: ডুপ্লিকেট অনুমোদন চেকবক্স চিহ্নিত করুন এবং কমপক্ষে ৫ অক্ষরের কারণ লিখুন।')
        );
        setSubmitting(false);
        return;
      }
    }

    try {
      // If duplicate suspected, save override authorization first
      if (selectedReceipt.duplicateCheck?.isDuplicate && overrideReason.trim()) {
        await apiRequest(`/payments/receipts/${selectedReceipt.receiptId}/duplicate-override`, {
          method: 'POST',
          body: JSON.stringify({ reason: overrideReason.trim() }),
        });
      }

      // First ensure latest review fields are saved
      await apiRequest(`/payments/receipts/${selectedReceipt.receiptId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          memberId: reviewMemberId,
          custodyAccountId: reviewCustodyId,
          paymentMethod: reviewPaymentMethod,
          amount: Number(reviewAmount),
          paymentDate: reviewDate ? new Date(reviewDate) : undefined,
          transactionReference: reviewTrxId,
          notes: reviewNotes,
        }),
      });

      // Authoritative Post
      const postRes = await apiRequest<{ receipt: ReceiptItem; payment: any }>(
        `/payments/receipts/${selectedReceipt.receiptId}/post`,
        { method: 'POST' }
      );

      if (onPaymentPosted && postRes.data?.payment) {
        onPaymentPosted(postRes.data.payment);
      }

      // Re-fetch queue to see updated statuses
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      if (memberFilter !== 'ALL') params.append('memberId', memberFilter);
      const query = params.toString() ? `?${params.toString()}` : '';
      const listRes = await apiRequest<any>(`/payments/receipts${query}`);
      const updatedList: ReceiptItem[] = Array.isArray(listRes.data)
        ? listRes.data
        : listRes.data?.receipts || [];
      setReceipts(updatedList);

      if (autoAdvance) {
        // Find next unposted receipt in queue
        const remainingUnposted = updatedList.filter(
          (r) => r.receiptId !== selectedReceipt.receiptId && r.status !== 'POSTED'
        );
        if (remainingUnposted.length > 0) {
          openReview(remainingUnposted[0]);
        } else {
          closeReview();
        }
      } else {
        closeReview();
      }
    } catch (err: any) {
      setActionError(err.message || 'Failed to post payment to ledger.');
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'POSTED':
        return (
          <span className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0 whitespace-nowrap">
            <CheckCircle2 size={12} className="shrink-0" />
            <span>{t('Posted')}</span>
          </span>
        );
      case 'READY_TO_POST':
        return (
          <span className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20 shrink-0 whitespace-nowrap">
            <Sparkles size={12} className="shrink-0" />
            <span>{t('Ready to Post')}</span>
          </span>
        );
      case 'DUPLICATE_SUSPECTED':
        return (
          <span className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20 shrink-0 whitespace-nowrap">
            <ShieldAlert size={12} className="shrink-0" />
            <span>{t('Duplicate Suspected')}</span>
          </span>
        );
      case 'NEEDS_REVIEW':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0 whitespace-nowrap">
            <Clock size={12} className="shrink-0" />
            <span>{t('Needs Review')}</span>
          </span>
        );
    }
  };

  const getGatewayBadge = (gw: string) => {
    const color =
      gw === 'BKASH'
        ? 'text-pink-400 bg-pink-500/10 border-pink-500/20'
        : gw === 'NAGAD'
        ? 'text-orange-400 bg-orange-500/10 border-orange-500/20'
        : gw === 'BANK'
        ? 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20'
        : 'text-gray-400 bg-gray-500/10 border-gray-500/20';

    return <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${color}`}>{gw}</span>;
  };

  return (
    <div className={`space-y-6 ${isModalView ? 'p-2' : ''}`}>
      {/* Top Banner & Upload Section */}
      <div className="glass-card p-6 border border-white/10 rounded-2xl relative overflow-hidden bg-gradient-to-br from-slate-900/90 to-blue-950/40">
        {isModalView && onClose && (
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 transition-all absolute top-4 right-4"
          >
            <X size={20} />
          </button>
        )}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20">
              <Sparkles size={14} />
              <span>{t('Smart Optical Extraction')}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              {t('Payment Receipt OCR & Verification')}
            </h2>
            <p className="text-gray-400 text-sm max-w-xl">
              {t('Upload bKash, Nagad, or Bank deposit screenshots and PDFs. The system reads the transaction ID and amount, suggests the matching member, then lets you review before posting the receipt.')}
            </p>
            <p className="text-amber-300/80 text-xs max-w-xl">
              {t('You can permanently remove an OCR file before it is posted. Posted receipts stay protected as financial evidence.')}
            </p>
          </div>

          {/* Target Member Selection & Upload Button */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
            <div className="w-full sm:w-64">
              <label className="text-[11px] font-bold text-gray-300 uppercase tracking-wider block mb-1">
                {t('Target Member (Optional)')}
              </label>
              <select
                value={uploadMemberId}
                onChange={(e) => setUploadMemberId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-white/10 text-white text-xs font-medium focus:ring-2 focus:ring-blue-500"
              >
                <option value="">{t('-- Auto-match from Receipt --')}</option>
                {membersList.map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.memberId} - {m.name} ({m.phone})
                  </option>
                ))}
              </select>
            </div>

            <input
              type="file"
              ref={fileInputRef}
              multiple
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files)}
            />
            <div className="self-end sm:self-auto pt-0 sm:pt-4">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="w-full sm:w-auto px-6 py-2.5 sm:py-3 rounded-xl font-bold text-sm bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-500/25 hover:from-blue-500 hover:to-indigo-500 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {uploading ? (
                  <>
                    <RefreshCw size={18} className="animate-spin" />
                    <span>{t('Processing OCR...')}</span>
                  </>
                ) : (
                  <>
                    <Upload size={18} />
                    <span>{t('Upload Receipt(s)')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {uploadProgress && (
          <div className="mt-4 p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-300 text-xs flex items-center gap-2 animate-pulse">
            <RefreshCw size={14} className="animate-spin" />
            <span>{uploadProgress}</span>
          </div>
        )}

        {actionError && (
          <div className="mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
            <AlertTriangle size={14} />
            <span>{actionError}</span>
          </div>
        )}
      </div>

      {/* Filter Tabs & Member Filter & Refresh */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1 sm:pb-0 max-w-full no-scrollbar">
            {[
              { key: 'ALL', label: 'All' },
              { key: 'NEEDS_REVIEW', label: 'Needs Review' },
              { key: 'READY_TO_POST', label: 'Ready to Post' },
              { key: 'DUPLICATE_SUSPECTED', label: 'Duplicate' },
              { key: 'POSTED', label: 'Posted' },
            ].map((st) => (
              <button
                key={st.key}
                onClick={() => setStatusFilter(st.key)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                  statusFilter === st.key
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                    : 'bg-slate-900/60 text-gray-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <span>{t(st.label)}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 ml-0 sm:ml-2">
            <span className="text-xs text-gray-400 font-medium hidden sm:inline">{t('Filter by Member')}:</span>
            <select
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-white/10 text-gray-200 text-xs font-medium focus:ring-1 focus:ring-blue-500 max-w-[200px] truncate"
            >
              <option value="ALL">{t('All Members')}</option>
              {membersList.map((m) => (
                <option key={m._id} value={m._id}>
                  {m.memberId} - {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          onClick={fetchReceipts}
          disabled={loading}
          className="self-end md:self-auto px-3 py-1.5 rounded-lg bg-slate-900/60 text-gray-400 hover:text-white transition-all flex items-center gap-1.5 text-xs shrink-0"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>{t('Refresh')}</span>
        </button>
      </div>

      {/* Receipts Queue Table / Cards */}
      {loading ? (
        <div className="glass-card p-12 text-center text-gray-400 text-sm">
          <RefreshCw size={24} className="animate-spin mx-auto mb-3 text-blue-400" />
          {t('Loading receipts queue...')}
        </div>
      ) : receipts.length === 0 ? (
        <div className="glass-card p-12 text-center space-y-3">
          <FileText size={36} className="mx-auto text-gray-500 opacity-50" />
          <h3 className="text-base font-bold text-white">{t('No Receipts Found')}</h3>
          <p className="text-gray-400 text-xs max-w-sm mx-auto">
            {statusFilter === 'ALL'
              ? t('Upload a payment screenshot or bank receipt to start the auto-extraction workflow.')
              : `${t('No records match the current filters.')}`}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {receipts.map((rcpt) => {
            const matchedMember = membersList.find(
              (m) =>
                m._id === (rcpt.reviewedData?.memberId || rcpt.memberMatch?.selectedMemberId || rcpt.memberMatch?.candidates?.[0]?.memberId)
            );

            return (
              <div
                key={rcpt.receiptId}
                onClick={() => openReview(rcpt)}
                className="glass-card p-4 sm:p-5 border border-white/10 rounded-2xl hover:border-blue-500/40 transition-all cursor-pointer space-y-3 sm:space-y-4 group bg-slate-900/60 hover:bg-slate-900/90 overflow-hidden w-full max-w-full"
              >
                {/* Header: ID, Gateway, Status */}
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div className="shrink-0">{getGatewayBadge(rcpt.gateway)}</div>
                    <span
                      className="text-xs font-mono font-bold text-gray-300 truncate"
                      title={rcpt.receiptId}
                    >
                      {rcpt.receiptId.length > 16 ? `...${rcpt.receiptId.slice(-8)}` : rcpt.receiptId}
                    </span>
                  </div>
                  <div className="shrink-0 ml-auto flex items-center gap-1.5">
                    {getStatusBadge(rcpt.status)}
                    {rcpt.status === 'POSTED' && onShareReceipt && rcpt.paymentId && (
                      <button
                        type="button"
                        title={t('Share Confirmation Receipt')}
                        onClick={(event) => {
                          event.stopPropagation();
                          onShareReceipt({
                            _id: rcpt.paymentId,
                            receiptNumber: rcpt.reviewedData?.transactionReference || rcpt.receiptId,
                            memberId: {
                              name: matchedMember?.name,
                              memberId: matchedMember?.memberId,
                              phone: matchedMember?.phone,
                            },
                            paymentDate: rcpt.reviewedData?.paymentDate || rcpt.extractedData?.date || rcpt.uploadedAt,
                            totalAmount: rcpt.reviewedData?.amount || rcpt.extractedData?.amount || 0,
                            paymentMethod: rcpt.reviewedData?.paymentMethod || rcpt.gateway,
                            transactionReference: rcpt.reviewedData?.transactionReference,
                            status: 'POSTED',
                          });
                        }}
                        className="p-1.5 rounded-lg text-emerald-400 hover:text-emerald-200 hover:bg-emerald-500/15 transition-colors"
                      >
                        <Send size={15} />
                      </button>
                    )}
                    {rcpt.status !== 'POSTED' && (
                      <button
                        type="button"
                        aria-label={`Remove OCR receipt ${rcpt.receiptId}`}
                        title="Remove unposted OCR image"
                        disabled={removingReceiptId === rcpt.receiptId}
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleRemoveReceipt(rcpt);
                        }}
                        className="p-1.5 rounded-lg text-rose-300 hover:text-rose-100 hover:bg-rose-500/15 transition-colors disabled:opacity-50"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Amount & Date Card */}
                <div className="bg-slate-950/60 p-3 sm:p-3.5 rounded-xl border border-white/5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] text-gray-400 uppercase tracking-wider block">Amount</span>
                    <span className="text-base sm:text-lg font-black text-white truncate block">
                      ৳ {rcpt.reviewedData?.amount || rcpt.extractedData?.amount || '0'}
                    </span>
                  </div>
                  <div className="text-right min-w-0">
                    <span className="text-[11px] text-gray-400 uppercase tracking-wider block">Date</span>
                    <span className="text-xs font-medium text-gray-300 truncate block">
                      {rcpt.reviewedData?.paymentDate
                        ? new Date(rcpt.reviewedData.paymentDate).toLocaleDateString()
                        : rcpt.extractedData?.date || 'N/A'}
                    </span>
                  </div>
                </div>

                {/* Candidate Member */}
                <div className="space-y-1">
                  <span className="text-[11px] text-gray-400 uppercase tracking-wider block">Candidate Member</span>
                  {matchedMember ? (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className="w-6 h-6 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center text-[10px] font-bold shrink-0">
                          {matchedMember.name[0]}
                        </div>
                        <span className="text-xs font-bold text-white truncate">
                          {matchedMember.name}
                        </span>
                      </div>
                      <span className="text-[11px] text-blue-400 font-mono font-semibold shrink-0">
                        {matchedMember.memberId}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-amber-400/80 italic flex items-center gap-1">
                      <AlertTriangle size={12} className="shrink-0" />
                      <span>Member Unassigned</span>
                    </span>
                  )}
                </div>

                {/* TrxID / Ref */}
                <div className="flex items-center justify-between text-xs pt-1 border-t border-white/5 text-gray-400 gap-2">
                  <span className="truncate flex-1 min-w-0">
                    TrxID: <strong className="text-gray-200">{rcpt.extractedData?.transactionId || 'None'}</strong>
                  </span>
                  <span className="text-blue-400 font-bold group-hover:translate-x-1 transition-transform inline-flex items-center gap-1 shrink-0">
                    Review <ChevronRight size={14} />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* REVIEW & POST MODAL */}
      {selectedReceipt && (() => {
        const currentQueueIndex = receipts.findIndex((r) => r.receiptId === selectedReceipt.receiptId);
        const hasPrev = currentQueueIndex > 0;
        const hasNext = currentQueueIndex >= 0 && currentQueueIndex < receipts.length - 1;
        const isDuplicateSuspect = !!selectedReceipt.duplicateCheck?.isDuplicate;
        const isMonthAlreadyPaid = selectedReceipt.duplicateCheck?.duplicateType === 'MONTH_ALREADY_PAID';

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6 bg-slate-950/85 backdrop-blur-md overflow-y-auto">
            <div className="glass-card w-full max-w-5xl max-h-[94vh] flex flex-col rounded-3xl border border-white/15 shadow-2xl overflow-hidden bg-slate-900">
              {/* Modal Header with Stepper Controls */}
              <div className="px-4 sm:px-6 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 bg-slate-900/95">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 rounded-xl bg-blue-500/20 text-blue-400 shrink-0">
                    <Sparkles size={20} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base md:text-lg font-bold text-white flex flex-wrap items-center gap-2">
                      <span>{t('Review Payment Receipt')}</span>
                      <span className="text-xs font-mono text-gray-400 font-normal truncate max-w-[160px] sm:max-w-none">
                        ({selectedReceipt.receiptId.length > 20 ? `...${selectedReceipt.receiptId.slice(-10)}` : selectedReceipt.receiptId})
                      </span>
                    </h3>
                    <p className="text-xs text-gray-400 truncate sm:whitespace-normal">
                      {t('Verify extracted metadata against the original receipt before posting.')}
                    </p>
                  </div>
                </div>

                {/* Queue Stepper Controls & Close */}
                <div className="flex items-center gap-2 shrink-0">
                  {receipts.length > 1 && (
                    <div className="flex items-center gap-1.5 mr-1">
                      <span className="px-2.5 py-1 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-bold font-mono">
                        {currentQueueIndex >= 0 ? `${currentQueueIndex + 1} / ${receipts.length}` : ''}
                      </span>
                      <button
                        type="button"
                        disabled={!hasPrev || submitting}
                        onClick={() => handleNavigateReceipt('prev')}
                        className="p-1.5 rounded-lg bg-slate-800 text-gray-300 hover:text-white hover:bg-slate-700 disabled:opacity-30 disabled:pointer-events-none transition-all flex items-center gap-1 text-xs"
                        title={t('Previous Receipt')}
                      >
                        <ChevronLeft size={16} />
                        <span className="hidden md:inline">{t('Previous Receipt')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!hasNext || submitting}
                        onClick={() => handleNavigateReceipt('next')}
                        className="p-1.5 rounded-lg bg-slate-800 text-gray-300 hover:text-white hover:bg-slate-700 disabled:opacity-30 disabled:pointer-events-none transition-all flex items-center gap-1 text-xs"
                        title={t('Next Receipt')}
                      >
                        <span className="hidden md:inline">{t('Next Receipt')}</span>
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  )}

                  <button
                    onClick={closeReview}
                    className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 transition-all shrink-0"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Horizontal Mini-Queue Strip */}
              {receipts.length > 1 && (
                <div className="px-4 py-2 bg-slate-950/80 border-b border-white/5 flex items-center gap-2 overflow-x-auto no-scrollbar text-xs">
                  <span className="text-[11px] font-bold text-gray-400 shrink-0 uppercase tracking-wider flex items-center gap-1">
                    <Users size={12} />
                    {t('Receipt Queue')}:
                  </span>
                  {receipts.map((rcpt, idx) => {
                    const isSelected = rcpt.receiptId === selectedReceipt.receiptId;
                    const isDup = !!rcpt.duplicateCheck?.isDuplicate;
                    const isPosted = rcpt.status === 'POSTED';
                    return (
                      <button
                        key={rcpt.receiptId}
                        type="button"
                        onClick={() => openReview(rcpt)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all shrink-0 flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-blue-600 text-white font-bold ring-2 ring-blue-400'
                            : isPosted
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20'
                            : isDup
                            ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25'
                            : 'bg-slate-900 text-gray-300 hover:bg-slate-800 border border-white/5'
                        }`}
                      >
                        <span>#{idx + 1}</span>
                        <span className="truncate max-w-[90px]">{rcpt.originalFilename}</span>
                        {isPosted && <CheckCircle2 size={12} className="text-emerald-400 shrink-0" />}
                        {!isPosted && isDup && <AlertTriangle size={12} className="text-rose-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Modal Body: Split View (File vs Form) */}
              <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto divide-y lg:divide-y-0 lg:divide-x divide-white/10">
                {/* Left Column: Receipt Document Stream View (5 Cols) */}
                <div className="lg:col-span-5 p-5 bg-slate-950/60 flex flex-col space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
                      <FileText size={14} /> {t('Original Receipt')}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {fileBlobUrl && selectedReceipt.mimeType !== 'application/pdf' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setReceiptZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                            className="btn btn-secondary btn-sm px-2 py-1"
                            title={t('Zoom Out')}
                          >
                            <ZoomOut size={13} />
                          </button>
                          <span className="text-[11px] font-mono text-gray-300 px-1">{Math.round(receiptZoom * 100)}%</span>
                          <button
                            type="button"
                            onClick={() => setReceiptZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                            className="btn btn-secondary btn-sm px-2 py-1"
                            title={t('Zoom In')}
                          >
                            <ZoomIn size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setReceiptZoom(1)}
                            className="btn btn-secondary btn-sm px-2 py-1"
                            title={t('Reset')}
                          >
                            <RotateCcw size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setZoomLightboxOpen(true)}
                            className="btn btn-secondary btn-sm px-2 py-1 text-[11px]"
                            title={t('Full View')}
                          >
                            {t('Zoom')}
                          </button>
                        </>
                      )}
                      <span className="text-[11px] text-gray-400">
                        {(selectedReceipt.byteSize / 1024).toFixed(1)} KB
                      </span>
                    </div>
                  </div>

                  <div className="flex-1 min-h-[300px] max-h-[480px] rounded-2xl border border-white/10 bg-slate-900/80 overflow-auto flex items-center justify-center relative">
                    {loadingFile ? (
                      <div className="text-center text-gray-400 text-xs">
                        <RefreshCw size={20} className="animate-spin mx-auto mb-2 text-blue-400" />
                        Loading protected file...
                      </div>
                    ) : fileBlobUrl ? (
                      selectedReceipt.mimeType === 'application/pdf' ? (
                        <iframe src={fileBlobUrl} title="Receipt PDF" className="w-full h-full min-h-[400px]" />
                      ) : (
                        <img
                          src={fileBlobUrl}
                          alt="Receipt preview"
                          onClick={() => setZoomLightboxOpen(true)}
                          style={{ transform: `scale(${receiptZoom})`, transformOrigin: 'center center' }}
                          className="w-full h-full object-contain max-h-[460px] p-2 cursor-zoom-in transition-transform duration-150"
                        />
                      )
                    ) : (
                      <div className="text-center text-gray-500 text-xs p-4">
                        File stream preview unavailable.
                      </div>
                    )}
                  </div>

                  {/* Raw Extracted Text Accordion/Snippet */}
                  {selectedReceipt.extractedData?.rawText && (
                    <details className="text-xs bg-slate-900/60 p-3 rounded-xl border border-white/5">
                      <summary className="cursor-pointer font-bold text-gray-300 hover:text-white">
                        {t('Raw OCR Text Snippet')}
                      </summary>
                      <pre className="mt-2 text-[11px] text-gray-400 whitespace-pre-wrap font-mono max-h-32 overflow-y-auto">
                        {selectedReceipt.extractedData.rawText}
                      </pre>
                    </details>
                  )}
                </div>

                {/* Right Column: Interactive Review & Posting Form (7 Cols) */}
                <div className="lg:col-span-7 p-6 space-y-5 overflow-y-auto">
                  {/* Duplicate Alert Banner */}
                  {isDuplicateSuspect && (
                    <div className="p-4 rounded-2xl bg-rose-500/10 border-2 border-rose-500/40 space-y-3">
                      <div className="flex items-center gap-2 text-rose-400 font-bold text-xs uppercase tracking-wider">
                        <ShieldAlert size={18} className="shrink-0" />
                        <span>
                          {isMonthAlreadyPaid
                            ? t('Duplicate Installment Payment Detected')
                            : t('Suspected Duplicate Detected')}
                        </span>
                      </div>
                      <div className="text-xs text-rose-200/90 leading-relaxed space-y-1">
                        <p className="font-semibold">
                          {selectedReceipt.duplicateCheck?.details ||
                            (isMonthAlreadyPaid
                              ? t('সদস্যের এই মাসের কিস্তি ইতিমধ্যেই সম্পূর্ণরূপে পরিশোধিত। এই রিসিটটি ডুপ্লিকেট হতে পারে।')
                              : `This receipt matches an existing transaction (Type: ${selectedReceipt.duplicateCheck?.duplicateType}).`)}
                        </p>
                        {selectedReceipt.duplicateCheck?.matchedTargetMonth && (
                          <div className="text-[11px] text-rose-300 font-mono">
                            {t('Target Month')}: <strong>{selectedReceipt.duplicateCheck.matchedTargetMonth}</strong>
                          </div>
                        )}
                        {selectedReceipt.duplicateCheck?.matchedReceiptId && (
                          <div className="text-[11px] text-rose-300 font-mono">
                            কনফ্লিক্টিং রিসিট আইডি: {selectedReceipt.duplicateCheck.matchedReceiptId}
                          </div>
                        )}
                      </div>

                      {selectedReceipt.status !== 'POSTED' && (
                        <div className="pt-2 border-t border-rose-500/20 space-y-2">
                          <label className="flex items-start gap-2 cursor-pointer text-xs text-rose-200">
                            <input
                              type="checkbox"
                              checked={confirmDuplicateOverride}
                              onChange={(e) => setConfirmDuplicateOverride(e.target.checked)}
                              className="mt-0.5 rounded border-rose-500/40 text-rose-600 focus:ring-rose-500"
                            />
                            <span className="font-medium">
                              {t('Authorize Duplicate Override')}
                            </span>
                          </label>

                          {confirmDuplicateOverride && (
                            <div>
                              <label className="text-[11px] font-bold text-rose-300 uppercase tracking-wider block mb-1">
                                {t('Accountant Override Reason (Required)')}
                              </label>
                              <textarea
                                rows={2}
                                value={overrideReason}
                                onChange={(e) => setOverrideReason(e.target.value)}
                                placeholder="লিখুন কেন এই রিসিটটি বৈধ (যেমন: অগ্রিম চাঁদা / বিশেষ সমন্বয়)..."
                                className="w-full px-3 py-2 rounded-xl bg-slate-950/80 border border-rose-500/30 text-white text-xs focus:ring-1 focus:ring-rose-500"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Review Form Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Member Selection */}
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-xs font-bold text-gray-300 uppercase tracking-wider flex items-center justify-between">
                        <span>{t('Target Member')}</span>
                        {selectedReceipt.memberMatch?.confidence ? (
                          <span className="text-[11px] text-emerald-400 font-semibold lowercase">
                            {selectedReceipt.memberMatch.confidence}% match ({selectedReceipt.memberMatch.strategy})
                          </span>
                        ) : null}
                      </label>
                      <select
                        value={reviewMemberId}
                        onChange={(e) => {
                          setReviewMemberId(e.target.value);
                        }}
                        onBlur={handleRecalculatePreview}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-white text-xs font-medium focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="">-- Select Member --</option>
                        {membersList.map((m) => (
                          <option key={m._id} value={m._id}>
                            {m.memberId} - {m.name} ({m.phone})
                          </option>
                        ))}
                      </select>

                      {/* 1-Click Link Sender Phone to Member */}
                      {(() => {
                        const senderPhone = selectedReceipt.extractedData?.senderPhone?.trim();
                        if (!senderPhone || !reviewMemberId) return null;

                        const selectedMemberObj = membersList.find((m) => m._id === reviewMemberId);
                        const normalize = (val?: string | null) => {
                          if (!val) return '';
                          const digits = val.replace(/\D/g, '');
                          return digits.length > 11 ? digits.slice(-11) : digits;
                        };

                        const normSender = normalize(senderPhone);
                        if (!normSender || normSender.length < 10) return null;

                        const isPrimary = normalize(selectedMemberObj?.phone) === normSender;
                        const isLinked =
                          selectedMemberObj?.linkedPhones?.some((p) => normalize(p) === normSender) ||
                          localLinkedPhones[reviewMemberId]?.includes(normSender);

                        if (isPrimary || isLinked) {
                          return (
                            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium">
                              <CheckCircle2 size={13} className="shrink-0" />
                              <span>
                                {t('Sender Phone')}: <strong className="font-mono text-emerald-300">{senderPhone}</strong>{' '}
                                ({isPrimary ? t('Primary Phone') : t('Linked MFS Number')})
                              </span>
                            </div>
                          );
                        }

                        return (
                          <div className="mt-2 p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="text-xs">
                              <div className="font-semibold text-blue-200 flex items-center gap-1.5">
                                <Phone size={13} className="text-blue-400" />
                                <span>{t('Sender Phone')}: <strong className="font-mono text-white">{senderPhone}</strong></span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/30">
                                  {t('Not Linked')}
                                </span>
                              </div>
                              <p className="text-[11px] text-gray-300 mt-0.5">
                                {phoneLinkSuccess === senderPhone
                                  ? t('Phone linked to member successfully!')
                                  : t('This number is not in the member’s profile. Link it so future receipts are recognized instantly.')}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={linkingPhone}
                              onClick={() => handleLinkPhoneToMember(reviewMemberId, senderPhone)}
                              className="btn btn-secondary btn-sm bg-blue-600/25 hover:bg-blue-600/40 text-blue-200 border-blue-500/30 whitespace-nowrap text-xs flex items-center gap-1 self-start sm:self-center"
                            >
                              {linkingPhone ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                              <span>{linkingPhone ? t('Linking...') : t('Link Phone to Member')}</span>
                            </button>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Custody Account Selection */}
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-gray-300 uppercase tracking-wider block">
                        {t('Deposit Custody Account')}
                      </label>
                      <select
                        value={reviewCustodyId}
                        onChange={(e) => {
                          setReviewCustodyId(e.target.value);
                        }}
                        onBlur={handleRecalculatePreview}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-white text-xs font-medium focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="">-- Select Custody --</option>
                        {custodyAccounts.map((c) => (
                          <option key={c._id} value={c._id}>
                            {c.name} ({c.channel} - ৳{c.cachedBalance.toLocaleString()})
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Payment Method */}
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-gray-300 uppercase tracking-wider block">
                        {t('Payment Method')}
                      </label>
                      <select
                        value={reviewPaymentMethod}
                        onChange={(e) => setReviewPaymentMethod(e.target.value)}
                        onBlur={handleRecalculatePreview}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-white text-xs font-medium focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="BKASH">bKash</option>
                        <option value="NAGAD">Nagad</option>
                        <option value="BANK_TRANSFER">Bank Deposit / Transfer</option>
                        <option value="CASH">Cash</option>
                      </select>
                    </div>

                    {/* Total Amount */}
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-gray-300 uppercase tracking-wider block">
                        {t('Total Amount (৳)')}
                      </label>
                      <input
                        type="number"
                        value={reviewAmount}
                        onChange={(e) => setReviewAmount(e.target.value)}
                        onBlur={handleRecalculatePreview}
                        placeholder="e.g. 2000"
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-white text-xs font-bold focus:ring-2 focus:ring-blue-500"
                      >
                      </input>
                    </div>

                    {/* Payment Date */}
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-gray-300 uppercase tracking-wider block">
                        {t('Payment Date')}
                      </label>
                      <input
                        type="date"
                        value={reviewDate}
                        onChange={(e) => setReviewDate(e.target.value)}
                        onBlur={handleRecalculatePreview}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-white text-xs font-medium focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    {/* Transaction Reference / TrxID */}
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-xs font-bold text-gray-300 uppercase tracking-wider block">
                        {t('Transaction Reference / TrxID')}
                      </label>
                      <input
                        type="text"
                        value={reviewTrxId}
                        onChange={(e) => setReviewTrxId(e.target.value)}
                        placeholder="e.g. 9K72JLA89X"
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-white text-xs font-mono font-bold focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    {/* Notes */}
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-xs font-bold text-gray-300 uppercase tracking-wider block">
                        {t('Accountant Notes')}
                      </label>
                      <input
                        type="text"
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        placeholder="Optional notes regarding this deposit..."
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-white text-xs focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Allocation Preview & Target Month Status Card */}
                  {allocationPreview && (
                    <div className="bg-slate-950/70 p-4 rounded-2xl border border-blue-500/20 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-blue-400">
                        <span className="flex items-center gap-1.5">
                          <Sparkles size={14} />
                          {t('Authoritative Allocation Breakdown')}
                        </span>
                        <span>Total: ৳{Number(reviewAmount || 0).toLocaleString()}</span>
                      </div>

                      {/* Target Month & Allocation Status Banner */}
                      {allocationPreview.allocations && allocationPreview.allocations.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-slate-900/90 border border-white/10 space-y-1.5 text-xs">
                          <div className="text-[11px] font-bold text-gray-300 uppercase tracking-wider flex items-center justify-between">
                            <span>{t('Monthly Obligation & Due Status')}</span>
                            {allocationPreview.coverage && (
                              <span className="text-cyan-400 font-mono text-[11px]">
                                {allocationPreview.coverage.coversFrom === allocationPreview.coverage.coversTo
                                  ? allocationPreview.coverage.coversFrom
                                  : `${allocationPreview.coverage.coversFrom} → ${allocationPreview.coverage.coversTo}`}
                              </span>
                            )}
                          </div>
                          <div className="space-y-1">
                            {allocationPreview.allocations.map((alloc: any, i: number) => {
                              const isPrincipal = alloc.allocationType === 'PRINCIPAL';
                              const isAdvance = alloc.allocationType === 'ADVANCE';
                              const isPenalty = alloc.allocationType === 'PENALTY';
                              return (
                                <div
                                  key={i}
                                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-white/5 text-[11px]"
                                >
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                        isPrincipal
                                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                          : isAdvance
                                          ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                                          : isPenalty
                                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                          : 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                                      }`}
                                    >
                                      {alloc.targetMonth} · {t(isPrincipal ? 'Monthly Due' : isAdvance ? 'Advance Credit' : isPenalty ? 'Penalty' : alloc.allocationType)}
                                    </span>
                                    <span className="text-gray-300 truncate max-w-[200px] sm:max-w-xs">{alloc.description}</span>
                                  </div>
                                  <span className="font-mono font-bold text-white shrink-0">৳{Number(alloc.amount).toLocaleString()}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                        <div className="p-2 rounded-xl bg-slate-900 border border-white/5">
                          <span className="text-[10px] text-gray-400 block uppercase">{t('Principal')}</span>
                          <strong className="text-emerald-400 text-sm">
                            ৳{Number(allocationPreview.breakdown?.principalAmount || 0).toLocaleString()}
                          </strong>
                        </div>
                        <div className="p-2 rounded-xl bg-slate-900 border border-white/5">
                          <span className="text-[10px] text-gray-400 block uppercase">{t('Advance')}</span>
                          <strong className="text-cyan-400 text-sm">
                            ৳{Number(allocationPreview.breakdown?.advanceAmount || 0).toLocaleString()}
                          </strong>
                        </div>
                        <div className="p-2 rounded-xl bg-slate-900 border border-white/5">
                          <span className="text-[10px] text-gray-400 block uppercase">{t('Penalty')}</span>
                          <strong className="text-amber-400 text-sm">
                            ৳{Number(allocationPreview.breakdown?.penaltyAmount || 0).toLocaleString()}
                          </strong>
                        </div>
                        <div className="p-2 rounded-xl bg-slate-900 border border-white/5">
                          <span className="text-[10px] text-gray-400 block uppercase">{t('Fee Paid')}</span>
                          <strong className="text-purple-400 text-sm">
                            ৳{Number(allocationPreview.breakdown?.cashoutChargePaid || 0).toLocaleString()}
                          </strong>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Error Banner */}
                  {actionError && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
                      <AlertTriangle size={16} />
                      <span>{actionError}</span>
                    </div>
                  )}

                  {/* Actions Footer */}
                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-white/10">
                    {selectedReceipt.status !== 'POSTED' && (
                      <button
                        type="button"
                        disabled={removingReceiptId === selectedReceipt.receiptId || submitting}
                        onClick={() => void handleRemoveReceipt(selectedReceipt)}
                        className="px-3.5 py-2.5 rounded-xl text-xs font-bold text-rose-300 hover:text-rose-100 hover:bg-rose-500/10 transition-all flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {removingReceiptId === selectedReceipt.receiptId ? (
                          <RefreshCw size={14} className="animate-spin" />
                        ) : (
                          <Trash2 size={14} />
                        )}
                        <span>{t('Remove Image')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={closeReview}
                      className="px-3.5 py-2.5 rounded-xl text-xs font-bold text-gray-400 hover:text-white hover:bg-white/5 transition-all"
                    >
                      {t('Cancel')}
                    </button>

                    {selectedReceipt.status === 'POSTED' && onShareReceipt && selectedReceipt.paymentId && (
                      <button
                        type="button"
                        onClick={() => {
                          onShareReceipt({
                            _id: selectedReceipt.paymentId,
                            receiptNumber: selectedReceipt.reviewedData?.transactionReference || selectedReceipt.receiptId,
                            memberId: {
                              name: membersList.find((m) => m._id === reviewMemberId)?.name,
                              memberId: membersList.find((m) => m._id === reviewMemberId)?.memberId,
                              phone: membersList.find((m) => m._id === reviewMemberId)?.phone,
                            },
                            paymentDate: reviewDate,
                            totalAmount: Number(reviewAmount || 0),
                            paymentMethod: reviewPaymentMethod,
                            transactionReference: reviewTrxId,
                            status: 'POSTED',
                          });
                        }}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600/50 transition-all flex items-center gap-1.5"
                      >
                        <Share2 size={14} />
                        <span>{t('Share Confirmation Receipt')}</span>
                      </button>
                    )}

                    {selectedReceipt.status !== 'POSTED' && (
                      <>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={handleSaveReview}
                          className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-800 text-gray-200 hover:bg-slate-700 transition-all disabled:opacity-50"
                        >
                          {t('Save Verification')}
                        </button>

                        {hasNext && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={handleSaveAndNext}
                            className="px-4 py-2.5 rounded-xl text-xs font-bold bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-600/40 transition-all flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <span>{t('Save & Next')}</span>
                            <ChevronRight size={14} />
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={
                            submitting ||
                            !reviewMemberId ||
                            !reviewAmount ||
                            Number(reviewAmount) <= 0 ||
                            (isDuplicateSuspect &&
                              (!confirmDuplicateOverride || !overrideReason.trim() || overrideReason.trim().length < 5))
                          }
                          onClick={() => void handleConfirmAndPost(true)}
                          className="px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-lg shadow-emerald-500/20 transition-all flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {submitting ? (
                            <>
                              <RefreshCw size={14} className="animate-spin" />
                              <span>Posting to Ledger...</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 size={16} />
                              <span>{t('Confirm & Post Payment')}</span>
                              {hasNext && <ChevronRight size={14} />}
                            </>
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {pendingRemoveReceipt && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-content max-w-md p-6 sm:p-7 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                <Trash2 size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-white leading-snug">
                  {t('Remove Receipt Image?')}
                </h3>
                <p className="text-xs font-mono text-rose-300 mt-1 break-all">
                  {pendingRemoveReceipt.originalFilename}
                </p>
              </div>
            </div>

            <p className="text-sm text-gray-300 leading-relaxed">
              {t('Permanently remove this uploaded receipt image or PDF from the OCR queue? This deletes the source file and cannot be undone.')}
            </p>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-4 border-t border-white/10">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={removingReceiptId === pendingRemoveReceipt.receiptId}
                onClick={() => setPendingRemoveReceipt(null)}
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={removingReceiptId === pendingRemoveReceipt.receiptId}
                onClick={() => void executeRemoveReceipt()}
              >
                {removingReceiptId === pendingRemoveReceipt.receiptId
                  ? t('Removing...')
                  : t('Remove Image')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Zoom Modal for Receipt/Invoice Inspection */}
      {zoomLightboxOpen && fileBlobUrl && selectedReceipt && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/90 backdrop-blur-sm">
          <div className="bg-slate-900 border border-white/20 rounded-2xl max-w-4xl w-full p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10 mb-3 flex-wrap">
              <span className="text-sm font-bold text-white truncate max-w-md">
                {selectedReceipt.originalFilename}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setReceiptZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="btn btn-secondary btn-sm px-2"
                  title={t('Zoom Out')}
                >
                  <ZoomOut size={15} />
                </button>
                <span className="text-xs font-mono text-gray-300 px-1.5">{Math.round(receiptZoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setReceiptZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  className="btn btn-secondary btn-sm px-2"
                  title={t('Zoom In')}
                >
                  <ZoomIn size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptZoom(1)}
                  className="btn btn-secondary btn-sm px-2"
                  title={t('Reset')}
                >
                  <RotateCcw size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLightboxOpen(false)}
                  className="text-gray-400 hover:text-white p-1 ml-1"
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="max-h-[78vh] overflow-auto flex items-center justify-center bg-black/50 rounded-xl p-3 border border-slate-800">
              <img
                src={fileBlobUrl}
                alt="Zoomed Receipt"
                style={{ transform: `scale(${receiptZoom})`, transformOrigin: 'center center' }}
                className="max-h-[70vh] max-w-full object-contain rounded-lg transition-transform duration-150"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default ReceiptOcrManager;
