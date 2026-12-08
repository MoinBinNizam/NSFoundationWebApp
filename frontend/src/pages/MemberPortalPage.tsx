import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  FileDown,
  ReceiptText,
  TrendingUp,
  Users,
  WalletCards,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Clock,
  PlusCircle,
  X,
  Send,
  Upload,
  Eye,
  Printer,
  Paperclip,
  XCircle,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { apiRequest, getApiUrl, getAuthToken } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { localizeMemberName } from '../i18n/translations';
import { useLogo } from '../context/LogoContext';
import { GoverningBodyStructureSection } from '../components/GoverningBodyStructureSection';
import { formatMoney as money } from '../utils/formatters';
import { downloadMemberReportImage } from '../utils/report-image';
import { PwaInstallCard } from '../components/PwaInstallCard';

type Portal = {
  member: {
    _id: string;
    memberId: string;
    name: string;
    phone: string;
    status: string;
    cashoutDue?: number;
  };
  currentShares: number;
  due: number;
  advance: number;
  payments: Array<{
    _id: string;
    receiptNumber: string;
    paymentDate: string;
    totalAmount: number;
    paymentMethod: string;
    status: string;
  }>;
  ledgers: Array<{
    _id: string;
    month: string;
    principalDue: number;
    penaltyDue: number;
    principalPaid: number;
    penaltyPaid: number;
    status: string;
  }>;
  summary?: {
    totalPayments: number;
    totalDues: number;
    totalPenaltyPaid: number;
    totalPenaltyDue: number;
    totalPrincipalDue?: number;
    cashoutDue?: number;
  };
};

type Transparency = {
  disclosure: {
    showCollections: boolean;
    showExpenses: boolean;
    showInvestmentProjects: boolean;
    showRealizedProfit: boolean;
    showExpectedProfit: boolean;
    allowAnnualProfitLossDownload: boolean;
  };
  collections?: number;
  expenses?: number;
  realizedProfit?: number;
  realizedLoss?: number;
  netRealizedProfit?: number;
  expectedProfit?: number;
  availableAnnualReportYears?: number[];
  projects?: Array<{
    projectId: string;
    name: string;
    category: string;
    status: string;
    maturityDate: string | null;
    totalFunded: number;
    expectedROI: number | null;
  }>;
};

type MemberDepositItem = {
  _id: string;
  receiptId: string;
  uploadedAt: string;
  status: string;
  amount: number;
  paymentMethod: string;
  transactionReference: string;
  paymentDate: string;
  targetMonth: string | null;
  notes: string;
  originalFilename: string;
  hasSlip: boolean;
  mimeType: string;
  paymentId: string | null;
  reviewedAt: string | null;
};

function receiptValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const receiptMoney = (value: number) =>
  `৳ ${Number(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const receiptPeriod = (value: string) => {
  const matched = /^(\d{4})-(\d{2})$/.exec(value);
  if (!matched) return value;
  return new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(Number(matched[1]), Number(matched[2]) - 1, 1))
  );
};

const receiptAmountInWords = (value: number) => {
  const underTwenty = [
    'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
    'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen',
    'eighteen', 'nineteen',
  ];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const asWords = (amount: number): string => {
    if (amount < 20) return underTwenty[amount];
    if (amount < 100) return `${tens[Math.floor(amount / 10)]}${amount % 10 ? `-${underTwenty[amount % 10]}` : ''}`;
    if (amount < 1000) return `${underTwenty[Math.floor(amount / 100)]} hundred${amount % 100 ? ` ${asWords(amount % 100)}` : ''}`;
    for (const [size, label] of [
      [1_000_000_000, 'billion'],
      [1_000_000, 'million'],
      [1_000, 'thousand'],
    ] as const) {
      if (amount >= size) return `${asWords(Math.floor(amount / size))} ${label}${amount % size ? ` ${asWords(amount % size)}` : ''}`;
    }
    return 'zero';
  };
  const cents = Math.round((Number(value) - Math.floor(Number(value))) * 100);
  const taka = Math.max(0, Math.floor(Number(value) || 0));
  const phrase = `${asWords(taka)} taka${cents ? ` and ${asWords(cents)} paisa` : ''} only`;
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
};

function createMemberReceiptDocument(payment: any, allocations: any[], logo: string | null) {
  const displayedAllocations = (allocations || []).slice(0, 12);
  const allocationRows = displayedAllocations
    .map(
      (a) => `
    <tr><td>${receiptValue(receiptPeriod(a.targetMonth))}</td><td>${receiptValue(a.allocationType)}</td><td class="amount">${receiptMoney(a.amount)}</td></tr>`
    )
    .join('');
  const extraAllocations =
    (allocations || []).length > displayedAllocations.length
      ? `<tr><td colspan="3" class="muted">আরও ${(allocations || []).length - displayedAllocations.length}টি বরাদ্দ অন্তর্ভুক্ত রয়েছে।</td></tr>`
      : '';
  const optionalLines = [
    payment.penaltyAmount > 0 ? ['বিলম্ব জরিমানা (Penalty)', payment.penaltyAmount] : null,
    payment.advanceAmount > 0 ? ['অতিরিক্ত অগ্রিম (Advance)', payment.advanceAmount] : null,
    payment.cashoutCharge > 0 ? ['ক্যাশআউট চার্জ (Cash-out)', payment.cashoutCharge] : null,
  ]
    .filter((line): line is [string, number] => line !== null)
    .map(
      ([label, amount]) => `<div class="line"><span>${label}</span><strong>${receiptMoney(amount)}</strong></div>`
    )
    .join('');

  return `<!doctype html><html lang="bn"><head><meta charset="utf-8"><title>Payment Receipt ${receiptValue(payment.receiptNumber)}</title><style>
    @page { size: A4 portrait; margin: 9mm; }
    * { box-sizing: border-box; } body { margin: 0; color: #152238; font: 10.5pt/1.32 Arial, "Noto Sans Bengali", sans-serif; }
    .receipt { width: 100%; max-width: 192mm; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10mm; page-break-inside: avoid; }
    h1 { margin: 0; font-size: 16pt; letter-spacing: .03em; } .subtitle, .muted { color: #64748b; font-size: 8.5pt; }
    .top { display: flex; justify-content: space-between; gap: 12mm; border-bottom: 2px solid #2563eb; padding-bottom: 5mm; } .brand { display: flex; gap: 4mm; align-items: center; } .logo { width: 22mm; height: 22mm; object-fit: contain; } .receipt-no { color: #1d4ed8; font-weight: 700; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; margin: 5mm 0; } .meta strong, .total strong { display: block; } .right { text-align: right; }
    table { width: 100%; border-collapse: collapse; margin: 4mm 0; font-size: 9pt; } th { background: #eff6ff; text-align: left; } th, td { padding: 2.1mm 2.5mm; border: 1px solid #cbd5e1; } .amount { text-align: right; white-space: nowrap; }
    .summary { margin-left: auto; width: 82mm; padding: 3.5mm; border: 1px solid #bfdbfe; border-radius: 6px; } .line, .total { display: flex; justify-content: space-between; gap: 8mm; padding: 1mm 0; } .total { margin-top: 2mm; padding-top: 2mm; border-top: 1px solid #94a3b8; font-size: 11pt; } .amount-words { margin-top: 2mm; color: #475569; font-size: 8.5pt; font-style: italic; }
    .footer { display: flex; justify-content: space-between; align-items: flex-end; gap: 8mm; margin-top: 7mm; padding-top: 4mm; border-top: 1px dashed #94a3b8; font-size: 8.5pt; } @media print { .receipt { border-color: #94a3b8; } }
  </style></head><body><main class="receipt">
    <header class="top"><div class="brand">${logo ? `<img class="logo" src="${receiptValue(logo)}" alt="NS Foundation logo">` : ''}<div><h1>NS FOUNDATION COOPERATIVE SOCIETY</h1><div class="subtitle">Official Member Contribution &amp; Payment Receipt</div></div></div><div class="right receipt-no">${receiptValue(payment.receiptNumber)}</div></header>
    <section class="meta"><div><div class="subtitle">Member</div><strong>${receiptValue(payment.memberId?.name)}</strong><div>${receiptValue(payment.memberId?.memberId)} · ${receiptValue(payment.memberId?.phone)}</div></div><div class="right"><div class="subtitle">Payment details</div><strong>${receiptValue(new Date(payment.paymentDate).toLocaleDateString())}</strong><div>${receiptValue(payment.paymentMethod)} · Received by ${receiptValue(payment.receiverId?.name || 'Accountant')}</div></div></section>
    <div class="subtitle">Accounting allocations</div><table><thead><tr><th>Period</th><th>Allocation type</th><th class="amount">Amount</th></tr></thead><tbody>${allocationRows}${extraAllocations}</tbody></table>
    <section class="summary"><div class="line"><span>Principal</span><strong>${receiptMoney(payment.principalAmount)}</strong></div>${optionalLines}<div class="total"><span>Total received</span><strong>${receiptMoney(payment.totalAmount)}</strong></div><div class="amount-words">${receiptValue(receiptAmountInWords(payment.totalAmount))}</div></section>
    <footer class="footer">
      <div>
        <span>Verified cooperative financial record</span>
      </div>
      <div style="text-align: center; min-width: 45mm;">
        <div style="height: 30px;"></div>
        <div style="border-top: 1px solid #94a3b8; padding-top: 3px; font-weight: 600;">Authorized Officer</div>
      </div>
    </footer>
  </main></body></html>`;
}

export const MemberPortalPage: React.FC = () => {
  const { user } = useAuth();
  const { t, language } = usePreferences();
  const isBn = language === 'bn';
  const { logo } = useLogo();
  const [data, setData] = useState<Portal | null>(null);
  const [transparency, setTransparency] = useState<Transparency | null>(null);
  const [deposits, setDeposits] = useState<MemberDepositItem[]>([]);
  const [error, setError] = useState('');
  const [downloadingImg, setDownloadingImg] = useState(false);
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [submittingDeposit, setSubmittingDeposit] = useState(false);
  const [depositSuccess, setDepositSuccess] = useState('');
  const [selectedLedgerYear, setSelectedLedgerYear] = useState<string>('ALL');

  // Slip file upload state
  const [slipFile, setSlipFile] = useState<{
    name: string;
    type: string;
    base64: string;
    preview: string;
    size: number;
  } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [modalError, setModalError] = useState('');
  const [previewZoomOpen, setPreviewZoomOpen] = useState(false);
  const [slipZoom, setSlipZoom] = useState(1);

  // Accountants list for deposit recipient selection
  const [accountants, setAccountants] = useState<Array<{ _id: string; name: string; accountantType?: string }>>([]);

  // Modal viewers state
  const [viewingSlip, setViewingSlip] = useState<{
    receiptId: string;
    filename: string;
    mimeType: string;
    url: string;
  } | null>(null);

  const [viewingReceipt, setViewingReceipt] = useState<{
    payment: any;
    allocations: any[];
  } | null>(null);

  // Deposit Form
  const [depositForm, setDepositForm] = useState({
    accountantId: '',
    amount: '',
    paymentMethod: 'BKASH',
    transactionReference: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    targetMonth: '',
    notes: '',
  });

  const fetchPortalData = async () => {
    try {
      const [portal, overview, myDeposits, accRes] = await Promise.all([
        apiRequest<Portal>('/member-portal/me'),
        apiRequest<Transparency>('/member-portal/organization-transparency'),
        apiRequest<MemberDepositItem[]>('/member-portal/my-deposits'),
        apiRequest<Array<{ _id: string; name: string; accountantType?: string }>>('/member-portal/accountants').catch(() => ({ data: [] })),
      ]);
      setData(portal.data);
      setTransparency(overview.data);
      if (myDeposits.data) setDeposits(myDeposits.data);
      if (accRes?.data) setAccountants(accRes.data);
    } catch (err: any) {
      setError(err.message || 'Error loading member portal data');
    }
  };

  useEffect(() => {
    fetchPortalData();
  }, []);

  const sanitizeInput = (val: string, maxLen: number) =>
    val
      .replace(/<[^>]*>/g, '')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim()
      .slice(0, maxLen);

  const handleFileSelect = (file: File) => {
    setModalError('');
    const allowedTypes = new Set(['image/jpeg', 'image/jpg', 'image/png']);
    const hasAllowedExt = /\.(jpe?g|png)$/i.test(file.name);
    if (!allowedTypes.has(file.type.toLowerCase()) || !hasAllowedExt) {
      setModalError(
        isBn
          ? 'শুধুমাত্র JPG, JPEG বা PNG ছবি আপলোড করা যাবে।'
          : 'Only JPG, JPEG, or PNG image files are allowed.'
      );
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setModalError(
        isBn
          ? 'ফাইলের আকার সর্বোচ্চ ১০ মেগাবাইট হতে পারবে।'
          : 'File size exceeds the 10MB limit.'
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      setSlipZoom(1);
      setSlipFile({
        name: file.name,
        type: file.type.toLowerCase() === 'image/png' ? 'image/png' : 'image/jpeg',
        base64,
        preview: base64,
        size: file.size,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    if (!depositForm.accountantId) {
      setModalError(
        isBn
          ? 'অনুগ্রহ করে যে হিসাবরক্ষকের কাছে টাকা পাঠিয়েছেন তাকে নির্বাচন করুন।'
          : 'Please select the Accountant who received your payment.'
      );
      return;
    }
    const parsedAmt = Number(depositForm.amount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || parsedAmt > 10_000_000) {
      setModalError(
        isBn
          ? 'সঠিক টাকার পরিমাণ (১ থেকে ১,০০,০০,০০০) উল্লেখ করুন।'
          : 'Please enter a valid amount between 1 and 10,000,000.'
      );
      return;
    }
    if (!slipFile) {
      setModalError(
        isBn
          ? 'পেমেন্ট রসিদ বা স্ক্রিনশট (JPG/JPEG/PNG) আপলোড করা বাধ্যতামূলক।'
          : 'Uploading a payment receipt or screenshot (JPG, JPEG, or PNG) is required.'
      );
      return;
    }
    try {
      setSubmittingDeposit(true);
      setError('');

      const payload = {
        accountantId: depositForm.accountantId,
        amount: parsedAmt,
        paymentMethod: depositForm.paymentMethod,
        transactionReference: sanitizeInput(depositForm.transactionReference, 100) || undefined,
        paymentDate: depositForm.paymentDate,
        targetMonth: sanitizeInput(depositForm.targetMonth, 60) || undefined,
        notes: sanitizeInput(depositForm.notes, 500) || undefined,
        slipFile: {
          name: sanitizeInput(slipFile.name, 120),
          type: slipFile.type,
          base64: slipFile.base64,
        },
      };

      await apiRequest('/member-portal/deposit-request', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setDepositSuccess(
        isBn
          ? 'আপনার পেমেন্ট স্লিপ সফলভাবে সাবমিট হয়েছে! হিসাবরক্ষক যাচাই করে লেজারে অনুমোদন করবেন।'
          : 'Your deposit slip was submitted successfully! The accountant will verify and approve it into the ledger.'
      );
      setShowDepositModal(false);
      setSlipFile(null);
      setSlipZoom(1);
      setDepositForm({
        accountantId: '',
        amount: '',
        paymentMethod: 'BKASH',
        transactionReference: '',
        paymentDate: new Date().toISOString().slice(0, 10),
        targetMonth: '',
        notes: '',
      });

      // Refresh list
      await fetchPortalData();
    } catch (err: any) {
      setModalError(err.message || (isBn ? 'পেমেন্ট স্লিপ সাবমিট করতে ব্যর্থ হয়েছে' : 'Failed to submit deposit'));
    } finally {
      setSubmittingDeposit(false);
    }
  };

  const handleViewSlip = async (receiptId: string, filename: string, mimeType: string) => {
    try {
      const token = getAuthToken() || '';
      const res = await fetch(getApiUrl(`/member-portal/my-deposits/${receiptId}/slip`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Could not load slip document');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setSlipZoom(1);
      setViewingSlip({ receiptId, filename, mimeType, url });
    } catch (err: any) {
      setError(err.message || 'Error opening slip');
    }
  };

  const handleCloseSlipModal = () => {
    if (viewingSlip?.url) {
      URL.revokeObjectURL(viewingSlip.url);
    }
    setViewingSlip(null);
  };

  const handleViewPaymentReceipt = async (paymentId: string) => {
    try {
      const res = await apiRequest<{ payment: any; allocations: any[] }>(
        `/member-portal/payments/${paymentId}/receipt`
      );
      setViewingReceipt(res.data);
    } catch (err: any) {
      setError(err.message || 'Could not fetch official payment receipt');
    }
  };

  const handlePrintReceipt = () => {
    if (!viewingReceipt) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      setError(
        isBn
          ? 'অফিশিয়াল পেমেন্ট রসিদ প্রিন্ট করতে অনুগ্রহ করে পপআপ (Popup) অনুমতি দিন।'
          : 'Please allow popups to print official payment receipts.'
      );
      return;
    }
    printWindow.document.write(
      createMemberReceiptDocument(
        viewingReceipt.payment,
        viewingReceipt.allocations,
        logo
      )
    );
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => printWindow.print(), 350);
  };

  const download = async (path: string, name: string) => {
    const token = getAuthToken() || '';
    const response = await fetch(getApiUrl(`/documents${path}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      setError('This document is not available to your account.');
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadReportImage = async () => {
    if (!data) return;
    try {
      setDownloadingImg(true);
      const computedSummary = {
        totalPayments:
          data.summary?.totalPayments ??
          data.payments.reduce((s, p) => s + (p.status !== 'CANCELLED' ? Number(p.totalAmount || 0) : 0), 0),
        totalDues: data.summary?.totalDues ?? Number(data.due + (data.member.cashoutDue || 0)),
        totalPenaltyPaid:
          data.summary?.totalPenaltyPaid ?? data.ledgers.reduce((s, l) => s + Number(l.penaltyPaid || 0), 0),
        totalPenaltyDue:
          data.summary?.totalPenaltyDue ??
          data.ledgers.reduce((s, l) => s + Math.max(0, Number(l.penaltyDue || 0) - Number(l.penaltyPaid || 0)), 0),
      };

      await downloadMemberReportImage({
        member: {
          ...data.member,
          currentShares: data.currentShares,
        },
        summary: computedSummary,
        payments: data.payments,
        logo,
      });
    } finally {
      setDownloadingImg(false);
    }
  };

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data || !transparency) return <div className="glass-card p-6 text-gray-400">Loading your member account…</div>;

  const disclosure = transparency.disclosure;

  // Derived financial summary
  const summaryTotalPayments =
    data.summary?.totalPayments ??
    data.payments.reduce((s, p) => s + (p.status !== 'CANCELLED' ? Number(p.totalAmount || 0) : 0), 0);
  const summaryTotalDues = data.summary?.totalDues ?? Number(data.due + (data.member.cashoutDue || 0));
  const summaryTotalPenaltyPaid =
    data.summary?.totalPenaltyPaid ?? data.ledgers.reduce((s, l) => s + Number(l.penaltyPaid || 0), 0);
  const summaryTotalPenaltyDue =
    data.summary?.totalPenaltyDue ??
    data.ledgers.reduce((s, l) => s + Math.max(0, Number(l.penaltyDue || 0) - Number(l.penaltyPaid || 0)), 0);
  const summaryCashoutDue = data.summary?.cashoutDue ?? Number(data.member?.cashoutDue || 0);

  // Unpaid/Due months for quick selection in modal
  const dueLedgers = (data.ledgers || []).filter((l) => {
    const totalDue = Number(l.principalDue || 0) + Number(l.penaltyDue || 0);
    const totalPaid = Number(l.principalPaid || 0) + Number(l.penaltyPaid || 0);
    return totalDue > totalPaid;
  });

  return (
    <div className="space-y-6 max-w-5xl">
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-blue-400">{t('Member self-service')}</p>
        <h1 className="text-3xl font-extrabold text-white mt-1">
          {t('Welcome,')} {localizeMemberName(data.member.name, language)}
        </h1>
        <p className="text-sm text-gray-400 mt-1">
          {data.member.memberId} · {t('Your shares, contributions, and account status.')}
        </p>
      </header>

      {/* PWA Mobile & Desktop App Hub */}
      <PwaInstallCard />

      {/* Top Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card icon={<Users />} label={t('Current shares')} value={String(data.currentShares)} />
        <Card icon={<WalletCards />} label={t('Outstanding due')} value={money(summaryTotalDues)} />
        <Card icon={<WalletCards />} label={t('Advance credit')} value={money(data.advance)} />
      </div>

      {depositSuccess && (
        <div className="alert alert-success flex items-center justify-between p-4 bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 rounded-xl animate-fadeIn">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={18} className="text-emerald-400" />
            <span>{depositSuccess}</span>
          </div>
          <button onClick={() => setDepositSuccess('')} className="text-emerald-400 hover:text-white">
            <X size={16} />
          </button>
        </div>
      )}

      {/* Official Actions & Annual Statement Section */}
      <section className="glass-card p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-white text-lg">{t('Member Quick Actions')}</h2>
            <p className="text-sm text-gray-400 mt-1">
              {isBn
                ? 'পেমেন্ট ডিপোজিট স্লিপ জমা দিন অথবা ব্যক্তিগত স্টেটমেন্ট ডাউনলোড করুন'
                : 'Submit your payment deposit slip or download your personal statement'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0 md:justify-end">
            <button
              type="button"
              className="btn btn-primary bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-2 shadow-lg shadow-emerald-600/20"
              onClick={() => {
                setModalError('');
                setShowDepositModal(true);
                setDepositSuccess('');
              }}
            >
              <PlusCircle size={16} />
              <span>{isBn ? 'পেমেন্ট স্লিপ জমা দিন' : 'Submit Deposit Slip'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary flex items-center gap-2"
              onClick={() => user?.memberId && download(`/members/${user.memberId}/statement.pdf`, 'my-member-statement.pdf')}
            >
              <FileDown size={16} />
              <span>{t('Download Statement PDF')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* MEMBER FINANCIAL POSITION TOTALS SUMMARY */}
      <section className="rounded-2xl border border-blue-500/30 bg-gradient-to-br from-slate-900/90 via-blue-950/20 to-slate-900/90 p-5 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <ReceiptText size={20} className="text-blue-400" />
              {t('Financial Totals & Balance Summary')}
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {t('Your payment totals, dues, and penalties breakdown')}
            </p>
          </div>
          <button
            type="button"
            disabled={downloadingImg}
            onClick={handleDownloadReportImage}
            className="btn btn-primary btn-sm flex items-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold shadow-md shadow-blue-500/20"
          >
            <ImageIcon size={16} />
            {downloadingImg ? t('Generating image...') : t('Download Report Image')}
          </button>
        </div>

        {/* Metric Cards: 4 default, 5 when member has Due Cash Out Charge */}
        <div className={`grid grid-cols-1 sm:grid-cols-2 ${summaryCashoutDue > 0 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-3`}>
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">
                {t('Total Paid')}
              </span>
              <CheckCircle2 size={16} className="text-emerald-400" />
            </div>
            <p className="summary-card-value text-white mt-2">{money(summaryTotalPayments)}</p>
            <p className="text-[11px] text-emerald-300/80 mt-1">
              {isBn ? 'সর্বমোট পরিশোধিত চাঁদা ও জমাকৃত অর্থ' : 'Total paid shares & contributions'}
            </p>
          </div>

          <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-400 uppercase tracking-wider">
                {t('Total Dues')}
              </span>
              <AlertCircle size={16} className="text-rose-400" />
            </div>
            <p className="summary-card-value text-white mt-2">{money(summaryTotalDues)}</p>
            <p className="text-[11px] text-rose-300/80 mt-1">
              {summaryCashoutDue > 0
                ? (isBn ? 'মূল বকেয়া + জরিমানা + ক্যাশআউট' : 'Principal + Penalty + Cashout Due')
                : (isBn ? 'মূল বকেয়া + জরিমানা + অন্যান্য' : 'Principal + Penalty + Other')}
            </p>
          </div>

          <div className="rounded-xl border border-blue-500/30 bg-blue-950/20 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-blue-400 uppercase tracking-wider">
                {t('Penalty Paid')}
              </span>
              <Clock size={16} className="text-blue-400" />
            </div>
            <p className="summary-card-value text-white mt-2">{money(summaryTotalPenaltyPaid)}</p>
            <p className="text-[11px] text-blue-300/80 mt-1">
              {isBn ? 'দেরির কারণে ইতিমধ্যে প্রদত্ত জরিমানা' : 'Late penalties already paid'}
            </p>
          </div>

          <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-400 uppercase tracking-wider">
                {t('Penalty Due')}
              </span>
              <AlertCircle size={16} className="text-amber-400" />
            </div>
            <p className="summary-card-value text-white mt-2">{money(summaryTotalPenaltyDue)}</p>
            <p className="text-[11px] text-amber-300/80 mt-1">
              {isBn ? 'অনাদায়ী বিলম্ব জরিমানার পরিমাণ' : 'Unpaid late penalty balance'}
            </p>
          </div>

          {summaryCashoutDue > 0 && (
            <div className="rounded-xl border border-fuchsia-500/30 bg-fuchsia-950/20 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-fuchsia-400 uppercase tracking-wider">
                  {t('Due Cash Out Charge')}
                </span>
                <AlertCircle size={16} className="text-fuchsia-400" />
              </div>
              <p className="summary-card-value text-white mt-2">{money(summaryCashoutDue)}</p>
              <p className="text-[11px] text-fuchsia-300/80 mt-1">
                {isBn ? 'অপরিশোধিত গেটওয়ে ক্যাশআউট ফি' : 'Unpaid gateway cashout fee'}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* MY SUBMITTED DEPOSITS & APPROVAL STATUS (আমার জমাকৃত পেমেন্ট স্লিপ ও অনুমোদন স্থিতি) */}
      <section className="glass-card p-5">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <div>
            <h2 className="font-bold text-white text-lg flex items-center gap-2">
              <Send size={18} className="text-emerald-400" />
              {isBn ? 'আমার জমাকৃত পেমেন্ট স্লিপ ও অনুমোদন অবস্থা' : 'My Submitted Deposit Slips & Approval Status'}
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {isBn ? 'আপনার প্রেরিত জমা রসিদ ও হিসাবরক্ষকের অনুমোদন অবস্থা' : 'Your submitted deposit receipts and accountant approval queue'}
            </p>
          </div>
          <span className="text-xs text-gray-400 font-medium bg-slate-800/80 px-2.5 py-1 rounded-lg border border-white/5">
            {isBn ? `মোট জমাদান: ${deposits.length} টি` : `Total Submitted: ${deposits.length}`}
          </span>
        </div>

        <div className="table-container">
          <table className="data-table min-w-[650px]">
            <thead>
              <tr>
                <th>{isBn ? 'জমার তারিখ' : 'Deposit Date'}</th>
                <th>{t('Target Month')}</th>
                <th>{isBn ? 'টাকার পরিমাণ' : 'Amount'}</th>
                <th>{isBn ? 'মাধ্যম ও TrxID' : 'Method & TrxID'}</th>
                <th>{isBn ? 'জমা স্লিপ' : 'Deposit Slip'}</th>
                <th>{t('Status')}</th>
                <th className="text-right">{isBn ? 'অ্যাকশন' : 'Action'}</th>
              </tr>
            </thead>
            <tbody>
              {deposits.length > 0 ? (
                deposits.map((item) => (
                  <tr key={item._id}>
                    <td className="whitespace-nowrap text-xs text-gray-300">
                      {new Date(item.paymentDate || item.uploadedAt).toLocaleDateString()}
                    </td>
                    <td className="whitespace-nowrap font-medium text-blue-300 text-xs">
                      {item.targetMonth ? `📅 ${item.targetMonth}` : (isBn ? 'সাধারণ জমা' : 'General Deposit')}
                    </td>
                    <td className="font-bold text-emerald-400 whitespace-nowrap">
                      {money(item.amount)}
                    </td>
                    <td className="text-xs text-gray-300 whitespace-nowrap">
                      <span className="font-semibold text-white">{item.paymentMethod}</span>
                      {item.transactionReference && (
                        <span className="block font-mono text-[11px] text-gray-400">
                          {item.transactionReference}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      {item.hasSlip ? (
                        <button
                          type="button"
                          onClick={() => handleViewSlip(item.receiptId, item.originalFilename, item.mimeType)}
                          className="btn btn-secondary btn-xs flex items-center gap-1.5 text-xs text-blue-300 hover:text-white"
                          title={isBn ? 'রসিদ স্লিপ দেখুন' : 'View deposit slip'}
                        >
                          <Eye size={13} />
                          {isBn ? 'স্লিপ দেখুন' : 'View Slip'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-gray-500 italic">{isBn ? 'স্লিপ নেই' : 'No slip'}</span>
                      )}
                    </td>
                    <td>
                      {item.status === 'POSTED' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                          <CheckCircle2 size={12} />
                          {isBn ? 'অনুমোদিত' : 'Approved'}
                        </span>
                      ) : item.status === 'REJECTED' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                          <XCircle size={12} />
                          {isBn ? 'প্রত্যাখ্যাত' : 'Rejected'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          <Clock size={12} />
                          {isBn ? 'অপেক্ষমান' : 'Pending'}
                        </span>
                      )}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {item.paymentId ? (
                        <button
                          type="button"
                          onClick={() => handleViewPaymentReceipt(item.paymentId!)}
                          className="btn btn-primary btn-xs flex items-center gap-1 ml-auto text-xs bg-blue-600 hover:bg-blue-500"
                        >
                          <ReceiptText size={13} />
                          {isBn ? 'অফিসিয়াল রশিদ' : 'Official Receipt'}
                        </button>
                      ) : (
                        <span className="text-xs text-gray-500">{isBn ? 'যাচাই চলছে' : 'Under Review'}</span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="text-center text-gray-500 py-8">
                    {isBn
                      ? 'আপনি এখনও কোনো পেমেন্ট স্লিপ জমা দেননি। উপরের "পেমেন্ট স্লিপ জমা দিন" বোতামে ক্লিক করে সহজে স্লিপ পাঠান।'
                      : 'You have not submitted any deposit slips yet. Click "Submit Deposit Slip" above to send one.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Contribution / Payment History Table */}
      <section className="glass-card p-5">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <h2 className="font-bold text-white flex items-center gap-2">
            <ReceiptText size={18} />
            {t('Contribution history')}
          </h2>
          <span className="text-xs text-gray-400 font-medium">
            {isBn ? `মোট পরিশোধিত ভাউচার: ${data.payments.length} টি` : `Total Paid Vouchers: ${data.payments.length}`}
          </span>
        </div>
        <div className="table-container">
          <table className="data-table min-w-[600px]">
            <thead>
              <tr>
                <th>{t('Date')}</th>
                <th className="min-w-[180px]">{t('Receipt #')}</th>
                <th className="min-w-[130px]">{t('Method')}</th>
                <th>{t('Amount')}</th>
                <th>{t('Status')}</th>
                <th className="text-right">রশিদ ভাউচার</th>
              </tr>
            </thead>
            <tbody>
              {data.payments.length ? (
                data.payments.map((p) => (
                  <tr key={p._id}>
                    <td>{new Date(p.paymentDate).toLocaleDateString()}</td>
                    <td className="font-mono text-blue-300 font-semibold pr-6 whitespace-nowrap">{p.receiptNumber}</td>
                    <td className="whitespace-nowrap">{p.paymentMethod}</td>
                    <td className="font-semibold text-emerald-400">{money(p.totalAmount)}</td>
                    <td>
                      <span className={`badge ${p.status === 'PAID' ? 'badge-active' : 'badge-inactive'}`}>
                        {p.status}
                      </span>
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={() => handleViewPaymentReceipt(p._id)}
                        className="btn btn-secondary btn-xs inline-flex items-center gap-1.5 text-xs text-blue-300 hover:text-white"
                        title="অফিসিয়াল রশিদ দেখুন ও প্রিন্ট করুন"
                      >
                        <Eye size={13} />
                        রশিদ দেখুন
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="text-center text-gray-500 py-8">
                    No contributions have been recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Yearly Account Summary */}
      {(() => {
        const yearMap = new Map<string, { year: string; due: number; paid: number; penaltyPaid: number; months: number }>();
        for (const l of data.ledgers) {
          const yr = (l.month || '').slice(0, 4) || '2024';
          const cur = yearMap.get(yr) || { year: yr, due: 0, paid: 0, penaltyPaid: 0, months: 0 };
          cur.due += Number(l.principalDue || 0) + Number(l.penaltyDue || 0);
          cur.paid += Number(l.principalPaid || 0) + Number(l.penaltyPaid || 0);
          cur.penaltyPaid += Number(l.penaltyPaid || 0);
          cur.months += 1;
          yearMap.set(yr, cur);
        }
        const yearlyRows = Array.from(yearMap.values()).sort((a, b) => b.year.localeCompare(a.year));
        const ledgerYears = yearlyRows.map((r) => r.year);

        return (
          <>
            <section className="glass-card p-5">
              <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
                <div>
                  <h2 className="font-bold text-white text-lg flex items-center gap-2">
                    <BarChart3 size={18} className="text-indigo-400" />
                    {isBn ? 'বাৎসরিক হিসাব সারসংক্ষেপ' : 'Yearly Account Summary'}
                  </h2>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {isBn
                      ? 'প্রতি বছরের মোট প্রদেয়, পরিশোধিত অর্থ ও বকেয়া অবস্থা'
                      : 'Annual obligation, total paid, and balance summary by year'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm flex items-center gap-1.5 text-xs"
                    onClick={() => user?.memberId && download(`/members/${user.memberId}/statement.pdf`, `member-statement-${data.member.memberId}.pdf`)}
                  >
                    <FileDown size={14} />
                    <span>{t('Download Statement PDF')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={downloadingImg}
                    onClick={handleDownloadReportImage}
                    className="btn btn-primary btn-sm flex items-center gap-1.5 text-xs"
                  >
                    <ImageIcon size={14} />
                    <span>{downloadingImg ? t('Generating image...') : t('Download Report Image')}</span>
                  </button>
                </div>
              </div>
              <div className="table-container">
                <table className="data-table min-w-[580px]">
                  <thead>
                    <tr>
                      <th>{t('Year')}</th>
                      <th>{isBn ? 'মাস সংখ্যা' : 'Months'}</th>
                      <th>{t('Due')}</th>
                      <th>{t('Paid')}</th>
                      <th>{t('Penalty Paid')}</th>
                      <th>{isBn ? 'অবশিষ্ট বকেয়া' : 'Remaining Due'}</th>
                      <th>{t('Status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearlyRows.length > 0 ? yearlyRows.map((yr) => {
                      const rem = Math.max(0, yr.due - yr.paid);
                      return (
                        <tr key={yr.year}>
                          <td className="font-bold text-white font-mono">{yr.year}</td>
                          <td className="text-gray-300">{yr.months}</td>
                          <td className="text-rose-300 font-semibold">{money(yr.due)}</td>
                          <td className="text-emerald-400 font-semibold">{money(yr.paid)}</td>
                          <td className="text-blue-300">{money(yr.penaltyPaid)}</td>
                          <td className={rem > 0 ? 'text-amber-300 font-bold' : 'text-gray-400'}>{money(rem)}</td>
                          <td>
                            <span className={`badge ${rem <= 0 ? 'badge-active' : 'badge-inactive'}`}>
                              {rem <= 0 ? (isBn ? 'পরিশোধিত' : 'SETTLED') : (isBn ? 'বকেয়া' : 'DUE')}
                            </span>
                          </td>
                        </tr>
                      );
                    }) : (
                      <tr>
                        <td colSpan={7} className="text-center text-gray-500 py-6">
                          {isBn ? 'কোনো বাৎসরিক তথ্য পাওয়া যায়নি।' : 'No yearly ledger records found.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Monthly Account Status */}
            <section className="glass-card p-5">
              <div className="flex items-center justify-between flex-wrap gap-3 mb-2">
                <div>
                  <h2 className="font-bold text-white">{t('Monthly account status')}</h2>
                  <span className="text-xs text-gray-400">
                    {isBn ? 'প্রতি মাসের চাঁদা ও কিস্তির বিবরণী' : 'Month-by-month contribution & installment ledger'}
                  </span>
                </div>
                {ledgerYears.length > 0 && (
                  <select
                    aria-label={t('Year')}
                    value={selectedLedgerYear}
                    onChange={(e) => setSelectedLedgerYear(e.target.value)}
                    className="form-select text-xs py-1.5 px-3"
                  >
                    <option value="ALL">{isBn ? 'সকল বছর' : 'All Years'}</option>
                    {ledgerYears.map((yr) => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                )}
              </div>
              <div className="table-container mt-4">
                <table className="data-table min-w-[580px]">
                  <thead>
                    <tr>
                      <th>{t('Month')}</th>
                      <th>{t('Due')}</th>
                      <th>{t('Paid')}</th>
                      <th>{t('Status')}</th>
                      <th className="text-right">{isBn ? 'অ্যাকশন' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.ledgers
                      .filter((l) => selectedLedgerYear === 'ALL' || (l.month || '').startsWith(selectedLedgerYear))
                      .map((l) => {
                        const totalDue = Number(l.principalDue || 0) + Number(l.penaltyDue || 0);
                        const totalPaid = Number(l.principalPaid || 0) + Number(l.penaltyPaid || 0);
                        const isOverdue = totalDue > totalPaid;
                        const remainingDue = Math.max(0, totalDue - totalPaid);

                        return (
                          <tr key={l._id}>
                            <td className="font-medium text-white">{l.month}</td>
                            <td className="text-rose-300 font-semibold">{money(totalDue)}</td>
                            <td className="text-emerald-400 font-semibold">{money(totalPaid)}</td>
                            <td>
                              <span className={`badge ${!isOverdue ? 'badge-active' : 'badge-inactive'}`}>
                                {l.status}
                              </span>
                            </td>
                            <td className="text-right">
                              {isOverdue && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDepositForm({
                                      ...depositForm,
                                      targetMonth: l.month,
                                      amount: String(remainingDue),
                                    });
                                    setShowDepositModal(true);
                                  }}
                                  className="btn btn-primary btn-xs inline-flex items-center gap-1 text-xs bg-emerald-600 hover:bg-emerald-500 text-white"
                                >
                                  <PlusCircle size={12} />
                                  {isBn ? 'জমা দিন' : 'Deposit'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        );
      })()}

      {/* Transparency Section */}
      <section className="glass-card p-5">
        <div className="flex gap-2 items-center">
          <BarChart3 size={19} className="text-emerald-300" />
          <div>
            <h2 className="font-bold text-white">{t('NS Foundation today')}</h2>
            <p className="text-sm text-gray-400 mt-1">
              {isBn
                ? 'সুপার অ্যাডমিন কর্তৃক অনুমোদিত সংগঠনের সামগ্রিক আর্থিক তথ্য (অন্যান্য সদস্যদের ব্যক্তিগত তথ্য এখানে অন্তর্ভুক্ত নয়)।'
                : 'Organization-level information approved by the Super Admin. It does not include other Members’ personal records.'}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-5">
          {disclosure.showCollections && (
            <Card icon={<WalletCards />} label={t('Organization collections')} value={money(transparency.collections || 0)} />
          )}
          {disclosure.showExpenses && (
            <Card icon={<ReceiptText />} label={t('Organization expenses')} value={money(transparency.expenses || 0)} />
          )}
          {disclosure.showRealizedProfit && (
            <Card
              icon={<TrendingUp />}
              label={t('Net realized profit')}
              value={money(transparency.netRealizedProfit || 0)}
              note={
                isBn
                  ? `লাভ ${money(transparency.realizedProfit || 0)} · ক্ষতি ${money(transparency.realizedLoss || 0)}`
                  : `Profit ${money(transparency.realizedProfit || 0)} · Loss ${money(transparency.realizedLoss || 0)}`
              }
            />
          )}
          {disclosure.showExpectedProfit && (
            <Card
              icon={<TrendingUp />}
              label={t('Expected active-project profit')}
              value={money(transparency.expectedProfit || 0)}
              note={isBn ? 'সম্ভাব্য প্রাক্কলিত হিসাব; নিশ্চিত নয়।' : 'Projection only; not guaranteed.'}
            />
          )}
        </div>
        {disclosure.showInvestmentProjects && (
          <div className="table-container mt-5">
            <table className="data-table min-w-[700px]">
              <thead>
                <tr>
                  <th>{t('Project')}</th>
                  <th>{t('Status')}</th>
                  <th>{t('Invested')}</th>
                  <th>{t('Expected ROI')}</th>
                  <th>{t('Maturity')}</th>
                </tr>
              </thead>
              <tbody>
                {transparency.projects?.length ? (
                  transparency.projects.map((project) => (
                    <tr key={project.projectId}>
                      <td>
                        <strong>{project.name}</strong>
                        <span className="block text-xs text-gray-400">
                          {project.projectId} · {project.category}
                        </span>
                      </td>
                      <td>
                        <span className="badge badge-active">{project.status}</span>
                      </td>
                      <td>{money(project.totalFunded)}</td>
                      <td>{project.expectedROI === null ? 'Not set' : `${project.expectedROI}%`}</td>
                      <td>{project.maturityDate ? new Date(project.maturityDate).toLocaleDateString() : 'Not scheduled'}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="text-center text-gray-500 py-7">
                      {isBn
                        ? 'এখনও কোনো সক্রিয় বা সমাপ্ত বিনিয়োগ প্রকল্প পাওয়া যায়নি।'
                        : 'No active or matured projects are available yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {disclosure.allowAnnualProfitLossDownload && (
          <div className="mt-5 pt-5 border-t border-white/10">
            <h3 className="font-semibold text-white">{t('Annual profit & loss reports')}</h3>
            <p className="text-xs text-gray-400 mt-1">
              {isBn
                ? 'শুধুমাত্র চূড়ান্ত ও লককৃত বার্ষিক প্রতিবেদন এখানে ডাউনলোডের জন্য পাওয়া যাবে।'
                : 'Only final, locked annual reports are available. Audit packs and operational detail remain restricted.'}
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              {transparency.availableAnnualReportYears?.length ? (
                transparency.availableAnnualReportYears.map((year) => (
                  <button
                    key={year}
                    className="btn btn-secondary btn-sm"
                    onClick={() => download(`/annual/${year}/report.pdf`, `annual-profit-loss-${year}.pdf`)}
                  >
                    <FileDown size={14} />
                    {year} PDF
                  </button>
                ))
              ) : (
                <span className="text-sm text-gray-500">
                  {isBn ? 'এখনও কোনো লককৃত বার্ষিক প্রতিবেদন তৈরি হয়নি।' : 'No locked annual report is available yet.'}
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      <GoverningBodyStructureSection />

      {/* MEMBER DEPOSIT SUBMISSION MODAL */}
      {showDepositModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
          <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl relative">
            <button
              onClick={() => {
                setShowDepositModal(false);
                setSlipFile(null);
              }}
              className="absolute top-4 right-4 text-gray-400 hover:text-white"
            >
              <X size={20} />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                <PlusCircle size={22} />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">
                  {isBn ? 'পেমেন্ট স্লিপ জমা দিন' : 'Submit Deposit Slip'}
                </h3>
                <p className="text-xs text-gray-400">
                  {isBn
                    ? 'বিকাশ, নগদ বা ব্যাংক জমার রশিদ ও তথ্য পাঠান'
                    : 'Send your bKash, Nagad, or bank deposit receipt and details'}
                </p>
              </div>
            </div>

            {modalError && (
              <div className="alert alert-error mb-4 text-xs flex items-center justify-between">
                <span>{modalError}</span>
                <button type="button" onClick={() => setModalError('')} className="ml-2 hover:text-white">
                  <X size={14} />
                </button>
              </div>
            )}

            <form onSubmit={handleDepositSubmit} className="space-y-4">
              {/* Quick Select Due Months */}
              {dueLedgers.length > 0 && (
                <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800">
                  <label className="block text-xs font-semibold text-amber-300 mb-1.5 flex items-center gap-1.5">
                    <Clock size={13} />
                    {isBn ? 'বকেয়া মাসসমূহ (দ্রুত সিলেক্ট করতে ক্লিক করুন):' : 'Due Months (click to quick-select):'}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {dueLedgers.map((dl) => {
                      const remaining = Math.max(
                        0,
                        Number(dl.principalDue || 0) +
                          Number(dl.penaltyDue || 0) -
                          (Number(dl.principalPaid || 0) + Number(dl.penaltyPaid || 0))
                      );
                      const isSelected = depositForm.targetMonth === dl.month;
                      return (
                        <button
                          key={dl._id}
                          type="button"
                          onClick={() => {
                            setDepositForm({
                              ...depositForm,
                              targetMonth: dl.month,
                              amount: remaining > 0 ? String(remaining) : depositForm.amount,
                            });
                          }}
                          className={`text-xs px-2.5 py-1 rounded-lg border font-medium transition-all ${
                            isSelected
                              ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                              : 'bg-slate-900 text-gray-300 border-slate-700 hover:border-emerald-500/60'
                          }`}
                        >
                          📅 {dl.month} ({isBn ? 'বকেয়া:' : 'Due:'} {money(remaining)})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Required Accountant Selection */}
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  {isBn ? 'কোন হিসাবরক্ষকের কাছে পাঠানো হয়েছে *' : 'Sent To (Select Accountant) *'}
                </label>
                <select
                  required
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500"
                  value={depositForm.accountantId}
                  onChange={(e) => setDepositForm({ ...depositForm, accountantId: e.target.value })}
                >
                  <option value="">{isBn ? '-- হিসাবরক্ষক নির্বাচন করুন --' : '-- Select Accountant --'}</option>
                  {accountants.map((acc) => {
                    const roleLabel =
                      acc.accountantType === 'PRIMARY'
                        ? isBn
                          ? 'প্রাইমারি হিসাবরক্ষক'
                          : 'Primary Accountant'
                        : acc.accountantType === 'ASSISTANT'
                        ? isBn
                          ? 'সহকারী হিসাবরক্ষক'
                          : 'Assistant Accountant'
                        : isBn
                        ? 'হিসাবরক্ষক'
                        : 'Accountant';
                    return (
                      <option key={acc._id} value={acc._id}>
                        {localizeMemberName(acc.name, language)} ({roleLabel})
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Target Month input */}
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  {isBn ? 'টার্গেটেড মাস (কোন মাসের জন্য জমা)' : 'Target Month'}
                </label>
                <input
                  type="text"
                  maxLength={60}
                  placeholder={isBn ? 'যেমন: 2026-10 অথবা অক্টোবর ২০২৬' : 'e.g., 2026-10 or October 2026'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500"
                  value={depositForm.targetMonth}
                  onChange={(e) => setDepositForm({ ...depositForm, targetMonth: e.target.value })}
                />
              </div>

              {/* Amount */}
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  {isBn ? 'টাকার পরিমাণ (৳) *' : 'Amount (৳) *'}
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  max="10000000"
                  step="0.01"
                  placeholder={isBn ? 'যেমন: 2000' : 'e.g., 2000'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500 font-semibold"
                  value={depositForm.amount}
                  onChange={(e) => setDepositForm({ ...depositForm, amount: e.target.value })}
                />
              </div>

              {/* Payment Method */}
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  {isBn ? 'পেমেন্ট মাধ্যম *' : 'Payment Method *'}
                </label>
                <select
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500"
                  value={depositForm.paymentMethod}
                  onChange={(e) => setDepositForm({ ...depositForm, paymentMethod: e.target.value })}
                >
                  <option value="BKASH">{isBn ? 'বিকাশ (bKash)' : 'bKash'}</option>
                  <option value="NAGAD">{isBn ? 'নগদ (Nagad)' : 'Nagad'}</option>
                  <option value="BANK_TRANSFER">{isBn ? 'ব্যাংক স্থানান্তর (Bank Transfer)' : 'Bank Transfer'}</option>
                  <option value="CASH">{isBn ? 'ক্যাশ জমা (Cash)' : 'Cash'}</option>
                </select>
              </div>

              {/* Transaction Reference (Optional) */}
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  {isBn ? 'ট্রানজেকশন আইডি / ব্যাংক ভাউচার নং (ঐচ্ছিক)' : 'Transaction ID / Bank Voucher No. (Optional)'}
                </label>
                <input
                  type="text"
                  maxLength={100}
                  placeholder={isBn ? 'যেমন: BLA1234567 বা ব্যাংক ডিপোজিট স্লিপ নং' : 'e.g., BLA1234567 or bank deposit slip no.'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500 font-mono"
                  value={depositForm.transactionReference}
                  onChange={(e) => setDepositForm({ ...depositForm, transactionReference: e.target.value })}
                />
              </div>

              {/* Payment Date */}
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  {isBn ? 'পেমেন্টের তারিখ' : 'Payment Date'}
                </label>
                <input
                  type="date"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500"
                  value={depositForm.paymentDate}
                  onChange={(e) => setDepositForm({ ...depositForm, paymentDate: e.target.value })}
                />
              </div>

              {/* Real Slip / Receipt Upload Section (Required, JPG/JPEG/PNG only) */}
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Paperclip size={13} className="text-emerald-400" />
                    {isBn ? 'রসিদ বা পেমেন্ট স্ক্রিনশট আপলোড *' : 'Upload Receipt / Payment Screenshot *'}
                  </span>
                  <span className="text-[11px] text-gray-500">
                    {isBn ? 'JPG, JPEG, PNG (সর্বোচ্চ ১০ MB)' : 'JPG, JPEG, PNG (Max 10 MB)'}
                  </span>
                </label>

                {!slipFile ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      if (e.dataTransfer.files?.[0]) handleFileSelect(e.dataTransfer.files[0]);
                    }}
                    onClick={() => document.getElementById('slip-input-file')?.click()}
                    className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
                      dragActive
                        ? 'border-emerald-500 bg-emerald-950/30'
                        : 'border-slate-700 hover:border-emerald-500/60 bg-slate-950'
                    }`}
                  >
                    <input
                      id="slip-input-file"
                      type="file"
                      accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                      className="hidden"
                      onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
                    />
                    <Upload size={22} className="mx-auto text-gray-400 mb-1" />
                    <p className="text-xs text-gray-300 font-medium">
                      {isBn
                        ? 'ক্লিক করে ছবি সিলেক্ট করুন অথবা এখানে ড্র্যাগ করুন'
                        : 'Click to select an image or drag & drop here'}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {isBn
                        ? 'বিকাশ/নগদ সফল পেমেন্টের স্ক্রিনশট বা ব্যাংকের জমা রশিদ (JPG/PNG)'
                        : 'bKash/Nagad screenshot or bank deposit slip image (JPG/PNG)'}
                    </p>
                  </div>
                ) : (
                  <div className="bg-slate-950 border border-emerald-500/40 rounded-xl p-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => {
                          setSlipZoom(1);
                          setPreviewZoomOpen(true);
                        }}
                        className="relative group flex-shrink-0 rounded-lg overflow-hidden border border-slate-700"
                        title={isBn ? 'জুম করে দেখুন' : 'Zoom image'}
                      >
                        <img
                          src={slipFile.preview}
                          alt="Slip Preview"
                          className="w-12 h-12 object-cover"
                        />
                        <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                          <ZoomIn size={14} />
                        </span>
                      </button>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{slipFile.name}</p>
                        <p className="text-[11px] text-gray-400">
                          {(slipFile.size / 1024).toFixed(1)} KB · {isBn ? 'প্রস্তুত' : 'Ready'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSlipZoom(1);
                          setPreviewZoomOpen(true);
                        }}
                        className="text-blue-400 hover:text-blue-300 p-1.5 rounded-lg hover:bg-blue-500/10"
                        title={isBn ? 'জুম করে দেখুন' : 'Zoom image'}
                      >
                        <ZoomIn size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSlipFile(null)}
                        className="text-gray-400 hover:text-rose-400 p-1.5 rounded-lg hover:bg-rose-500/10"
                        title={isBn ? 'ফাইল মুছে ফেলুন' : 'Remove file'}
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  {isBn ? 'অতিরিক্ত বিবরণ / মন্তব্য (ঐচ্ছিক)' : 'Additional Notes / Remarks (Optional)'}
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  placeholder={isBn ? 'যেমন: অক্টোবর মাসের নিয়মিত চাঁদা ও বিকাশ খরচ' : 'e.g., Monthly contribution and bKash charge'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500"
                  value={depositForm.notes}
                  onChange={(e) => setDepositForm({ ...depositForm, notes: e.target.value })}
                />
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setShowDepositModal(false);
                    setSlipFile(null);
                    setModalError('');
                  }}
                  className="btn btn-secondary px-4 py-2 text-sm"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submittingDeposit}
                  className="btn btn-primary bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-5 py-2 text-sm flex items-center gap-2"
                >
                  <Send size={15} />
                  {submittingDeposit
                    ? isBn
                      ? 'জমা হচ্ছে...'
                      : 'Submitting...'
                    : isBn
                    ? 'পেমেন্ট রিকোয়েস্ট পাঠান'
                    : 'Submit Deposit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRE-UPLOAD SLIP ZOOM MODAL */}
      {previewZoomOpen && slipFile?.preview && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/90 backdrop-blur-sm animate-fadeIn">
          <div className="bg-slate-900 border border-white/20 rounded-2xl max-w-3xl w-full p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10 mb-3">
              <span className="text-sm font-bold text-white truncate">{slipFile.name}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSlipZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="btn btn-secondary btn-sm px-2"
                  title={isBn ? 'জুম আউট' : 'Zoom Out'}
                >
                  <ZoomOut size={15} />
                </button>
                <span className="text-xs font-mono text-gray-300 px-1.5">{Math.round(slipZoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setSlipZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  className="btn btn-secondary btn-sm px-2"
                  title={isBn ? 'জুম ইন' : 'Zoom In'}
                >
                  <ZoomIn size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setSlipZoom(1)}
                  className="btn btn-secondary btn-sm px-2"
                  title={isBn ? 'রিসেট' : 'Reset'}
                >
                  <RotateCcw size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewZoomOpen(false)}
                  className="text-gray-400 hover:text-white p-1 ml-1"
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="max-h-[75vh] overflow-auto flex items-center justify-center bg-black/50 rounded-xl p-3 border border-slate-800">
              <img
                src={slipFile.preview}
                alt="Zoomed Slip Preview"
                style={{ transform: `scale(${slipZoom})`, transformOrigin: 'center center' }}
                className="max-h-[65vh] max-w-full object-contain rounded-lg transition-transform duration-150"
              />
            </div>
          </div>
        </div>
      )}

      {/* SLIP IMAGE VIEWER MODAL */}
      {viewingSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fadeIn">
          <div className="bg-slate-900 border border-white/20 rounded-2xl max-w-3xl w-full p-5 shadow-2xl relative">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10 mb-4 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <Paperclip size={18} className="text-blue-400 shrink-0" />
                <h3 className="text-sm font-bold text-white truncate max-w-md">
                  {isBn ? 'জমাকৃত স্লিপ:' : 'Submitted Slip:'} {viewingSlip.filename}
                </h3>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!viewingSlip.mimeType.includes('pdf') && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSlipZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                      className="btn btn-secondary btn-sm px-2"
                      title={isBn ? 'জুম আউট' : 'Zoom Out'}
                    >
                      <ZoomOut size={15} />
                    </button>
                    <span className="text-xs font-mono text-gray-300 px-1.5">{Math.round(slipZoom * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => setSlipZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                      className="btn btn-secondary btn-sm px-2"
                      title={isBn ? 'জুম ইন' : 'Zoom In'}
                    >
                      <ZoomIn size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSlipZoom(1)}
                      className="btn btn-secondary btn-sm px-2"
                      title={isBn ? 'রিসেট' : 'Reset'}
                    >
                      <RotateCcw size={14} />
                    </button>
                  </>
                )}
                <button onClick={handleCloseSlipModal} className="text-gray-400 hover:text-white p-1 ml-1">
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="max-h-[70vh] overflow-auto flex items-center justify-center bg-black/40 rounded-xl p-2 border border-slate-800">
              {viewingSlip.mimeType.includes('pdf') ? (
                <iframe
                  src={viewingSlip.url}
                  title="Deposit Slip PDF"
                  className="w-full h-[60vh] rounded-lg"
                />
              ) : (
                <img
                  src={viewingSlip.url}
                  alt="Deposit Slip"
                  style={{ transform: `scale(${slipZoom})`, transformOrigin: 'center center' }}
                  className="max-h-[60vh] max-w-full object-contain rounded-lg transition-transform duration-150"
                />
              )}
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-800 mt-4">
              <a
                href={viewingSlip.url}
                download={viewingSlip.filename || 'deposit-slip.png'}
                className="btn btn-primary btn-sm flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500"
              >
                <FileDown size={14} />
                {isBn ? 'ডাউনলোড' : 'Download'}
              </a>
              <button
                type="button"
                onClick={handleCloseSlipModal}
                className="btn btn-secondary btn-sm"
              >
                {isBn ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OFFICIAL PAYMENT RECEIPT VIEWER MODAL */}
      {viewingReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fadeIn">
          <div className="bg-slate-900 border border-white/20 rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl relative">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white font-bold">
                  <ReceiptText size={22} />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-white">Payment Receipt</h3>
                  <p className="text-xs text-blue-400 font-mono">
                    {viewingReceipt.payment.receiptNumber}
                  </p>
                </div>
              </div>
              <button onClick={() => setViewingReceipt(null)} className="text-gray-400 hover:text-white">
                <X size={20} />
              </button>
            </div>

            {/* Printable Content */}
            <div className="p-4 bg-slate-950 rounded-xl border border-white/10 space-y-4 text-xs">
              {/* Header */}
              <div className="text-center pb-3 border-b border-white/10">
                {logo && <img src={logo} alt="NS Foundation Logo" className="h-10 mx-auto mb-2 object-contain" />}
                <h4 className="text-sm font-black text-white tracking-wide uppercase">
                  NS FOUNDATION COOPERATIVE SOCIETY
                </h4>
                <p className="text-[11px] text-gray-400">
                  Official Member Contribution & Payment Receipt
                </p>
              </div>

              {/* Meta */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-gray-500 uppercase font-bold text-[10px] block">সদস্যের তথ্য</span>
                  <p className="font-bold text-white text-sm">{viewingReceipt.payment.memberId?.name}</p>
                  <p className="text-gray-400 font-mono">{viewingReceipt.payment.memberId?.memberId}</p>
                  <p className="text-gray-400">{viewingReceipt.payment.memberId?.phone}</p>
                </div>
                <div className="text-right">
                  <span className="text-gray-500 uppercase font-bold text-[10px] block">পেমেন্ট বিবরণ</span>
                  <p className="font-mono text-gray-300">
                    {new Date(viewingReceipt.payment.paymentDate).toLocaleDateString()}
                  </p>
                  <p className="text-gray-300 font-semibold">{viewingReceipt.payment.paymentMethod}</p>
                  <p className="text-gray-400">
                    Receiver: {viewingReceipt.payment.receiverId?.name || 'Accountant'}
                  </p>
                </div>
              </div>

              {/* Allocations table */}
              <div>
                <span className="text-gray-400 uppercase font-bold text-[10px] block mb-1.5">
                  হিসাব লেজার বরাদ্দ (Allocations):
                </span>
                <div className="rounded-lg border border-white/10 overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-white/5 text-gray-400">
                      <tr>
                        <th className="p-2">মাস/Period</th>
                        <th className="p-2">খাত/Type</th>
                        <th className="p-2 text-right">পরিমাণ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {viewingReceipt.allocations?.map((a: any, i: number) => (
                        <tr key={i}>
                          <td className="p-2 font-mono text-blue-400">{receiptPeriod(a.targetMonth)}</td>
                          <td className="p-2 text-gray-300">{a.allocationType}</td>
                          <td className="p-2 text-right font-bold text-white">৳ {a.amount?.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Financial summary breakdown */}
              <div className="p-3 bg-white/5 rounded-lg space-y-1">
                <div className="flex justify-between text-gray-300">
                  <span>মূল চাঁদা (Principal):</span>
                  <span>৳ {viewingReceipt.payment.principalAmount?.toLocaleString()}</span>
                </div>
                {viewingReceipt.payment.penaltyAmount > 0 && (
                  <div className="flex justify-between text-rose-400">
                    <span>বিলম্ব জরিমানা (Late Penalty):</span>
                    <span>৳ {viewingReceipt.payment.penaltyAmount?.toLocaleString()}</span>
                  </div>
                )}
                {viewingReceipt.payment.advanceAmount > 0 && (
                  <div className="flex justify-between text-purple-400">
                    <span>অতিরিক্ত অগ্রিম (Advance):</span>
                    <span>৳ {viewingReceipt.payment.advanceAmount?.toLocaleString()}</span>
                  </div>
                )}
                {viewingReceipt.payment.cashoutCharge > 0 && (
                  <div className="flex justify-between text-amber-400">
                    <span>ক্যাশআউট চার্জ (Cashout Charge):</span>
                    <span>৳ {viewingReceipt.payment.cashoutCharge?.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between text-white font-bold text-sm pt-2 border-t border-white/10 mt-1">
                  <span>সর্বমোট পরিশোধ (Total Received):</span>
                  <span className="text-emerald-400">
                    ৳ {viewingReceipt.payment.totalAmount?.toLocaleString()}
                  </span>
                </div>
                <p className="text-[11px] text-gray-400 italic pt-1">
                  {receiptAmountInWords(viewingReceipt.payment.totalAmount)}
                </p>
              </div>
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-3 pt-4 border-t border-slate-800 mt-4">
              <button
                type="button"
                onClick={handlePrintReceipt}
                className="btn btn-primary btn-sm flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500"
              >
                <Printer size={15} />
                প্রিন্ট করুন / Print Voucher
              </button>
              <button
                type="button"
                onClick={() => setViewingReceipt(null)}
                className="btn btn-secondary btn-sm"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const Card = ({
  icon,
  label,
  value,
  note,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  note?: string;
}) => (
  <div className="rounded-xl border border-white/10 bg-slate-900/50 p-5">
    <div className="text-blue-300">{icon}</div>
    <p className="text-sm text-gray-400 mt-3">{label}</p>
    <p className="text-2xl font-extrabold text-white mt-1">{value}</p>
    {note && <p className="text-xs text-gray-500 mt-2">{note}</p>}
  </div>
);
