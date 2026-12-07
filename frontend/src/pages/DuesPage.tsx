import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  Eye,
  X,
  MessageCircle,
  Copy,
  Check,
  FileText,
  CheckCircle2,
  Phone,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { usePreferences } from '../context/PreferencesContext';
import { ModuleGuide } from '../components/ModuleGuide';
import { localizeMemberName } from '../i18n/translations';
import { ModuleHeader } from '../components/ModuleHeader';
import { TableScrollControls } from '../components/TableScrollControls';
import { formatMoney as money } from '../utils/formatters';

type Detail = {
  month: string;
  shareCount: number;
  principalDue: number;
  principalPaid?: number;
  duePrincipal?: number;
  penaltyDue: number;
  penaltyWaived: number;
};

type DueRow = {
  _id: string;
  shareCount?: number;
  member: {
    _id: string;
    memberId: string;
    name: string;
    phone: string;
    status?: string;
  };
  totalObligation?: number;
  totalPrincipalPaid?: number;
  principalDue: number;
  penaltyDue: number;
  cashoutDue: number;
  totalDue: number;
  details: Detail[];
};

type Dues = {
  availableYears: number[];
  summary: {
    total: number;
    principal: number;
    totalObligation?: number;
    totalPrincipalPaid?: number;
    penalty: number;
    cashout: number;
    currentPrincipal: number;
    previousPrincipal: number;
  };
  filters: { referencePeriod: string; previousPeriod: string };
  rows: DueRow[];
};

// Format phone number to international WhatsApp format (e.g. 88017XXXXXXXX)
function formatWhatsAppPhone(phone: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('0')) return '88' + digits;
  if (digits.length === 10) return '880' + digits;
  return digits;
}

// Generate tailored Bengali message for an individual member
function generateMemberNoticeText(row: DueRow, deadlineText: string = 'চলতি মাসের ১৫ তারিখের'): string {
  const memberName = row.member?.name || 'সদস্য';
  const memberId = row.member?.memberId || '';
  const monthNames = row.details?.map((d) => d.month).filter(Boolean);
  const monthsStr = monthNames && monthNames.length > 0 ? monthNames.join(', ') : 'চলতি বকেয়া';

  const totObligation = Number(row.totalObligation || 0);
  const pPaid = Number(row.totalPrincipalPaid || 0);
  const pDue = Number(row.principalDue || 0);
  const penDue = Number(row.penaltyDue || 0);
  const cashDue = Number(row.cashoutDue || 0);
  const totDue = Number(row.totalDue || 0);

  let text = `সম্মানিত সদস্য ${memberName} (আইডি: ${memberId}),\n`;
  text += `আসসালামু আলাইকুম। এনএস ফাউন্ডেশনের পক্ষ থেকে জানানো যাচ্ছে যে, আগামী ${deadlineText} মধ্যে আপনার সমিতির বকেয়া পরিশোধ করার জন্য বিনীত অনুরোধ করা হচ্ছে।\n\n`;
  text += `📊 আপনার হিসাব ও বকেয়ার বিবরণ:\n`;
  if (totObligation > 0) {
    text += `• মোট দেওয়ার কথা (ধার্যকৃত মূল চাঁদা): ৳ ${totObligation.toLocaleString('en-BD', { minimumFractionDigits: 2 })}\n`;
    text += `• মোট পরিশোধিত মূল চাঁদা: ৳ ${pPaid.toLocaleString('en-BD', { minimumFractionDigits: 2 })}\n`;
  }
  text += `• বর্তমান মূল চাঁদা বকেয়া: ৳ ${pDue.toLocaleString('en-BD', { minimumFractionDigits: 2 })}\n`;
  if (monthNames && monthNames.length > 0) {
    text += `• বকেয়া কিস্তির মাস (${monthNames.length} মাস): ${monthsStr}\n`;
  }
  if (penDue > 0) {
    text += `• বিলম্ব জরিমানা: ৳ ${penDue.toLocaleString('en-BD', { minimumFractionDigits: 2 })}\n`;
  }
  if (cashDue > 0) {
    text += `• বকেয়া ক্যাশআউট চার্জ: ৳ ${cashDue.toLocaleString('en-BD', { minimumFractionDigits: 2 })}\n`;
  }
  text += `───────────────────────\n`;
  text += `💰 সর্বমোট প্রদেয় বকেয়া: ৳ ${totDue.toLocaleString('en-BD', { minimumFractionDigits: 2 })}\n\n`;
  text += `পেমেন্ট সম্পন্ন করে অনুগ্রহ করে ট্রানজেকশন আইডি (TrxID) সহ রসিদ/স্ক্রিনশট পাঠিয়ে জমার বিষয়টি নিশ্চিত করুন।\n\n`;
  text += `ধন্যবাদান্তে,\nএনএস ফাউন্ডেশন`;

  return text;
}

// Generate general announcement for WhatsApp / Facebook Messenger groups
function generateGroupNoticeText(deadlineText: string = 'চলতি মাসের ১৫ তারিখের', extraNote: string = ''): string {
  let text = `📢 জরুরি নোটিশ: মাসিক চাঁদা ও বকেয়া পরিশোধ সংক্রান্ত\n\n`;
  text += `সম্মানিত সদস্যবৃন্দ,\n`;
  text += `আসসালামু আলাইকুম। এনএস ফাউন্ডেশনের সকল সদস্যের সদয় অবগতির জন্য জানানো যাচ্ছে যে, চলতি মাসের নির্ধারিত মাসিক চাঁদা এবং পূর্বের যেকোনো বকেয়া আগামী ${deadlineText} মধ্যে পরিশোধ করার জন্য বিনীত অনুরোধ করা হচ্ছে।\n\n`;
  text += `💳 পেমেন্ট ও জমা নিশ্চিতকরণ:\n`;
  text += `• বিকাশ, নগদ বা ব্যাংক অ্যাকাউন্টের মাধ্যমে টাকা জমা দিন।\n`;
  text += `• টাকা পাঠানোর পর ট্রানজেকশন আইডি (TrxID) সহ পেমেন্ট রিসিটের স্ক্রিনশট বা ছবি মেসেঞ্জারে বা হোয়াটসঅ্যাপে পাঠিয়ে জমার বিষয়টি নিশ্চিত করুন।\n`;
  text += `• নির্ধারিত সময়ের পর জমা দিলে নীতিমালা অনুযায়ী বিলম্ব জরিমানা প্রযোজ্য হতে পারে।\n\n`;
  if (extraNote.trim()) {
    text += `📌 বিশেষ নির্দেশনা: ${extraNote.trim()}\n\n`;
  }
  text += `সমিতির সার্বিক শৃঙ্খলা ও অগ্রযাত্রায় আপনার সক্রিয় সহযোগিতা একান্ত কাম্য।\n\n`;
  text += `ধন্যবাদান্তে,\nহিসাব বিভাগ, এনএস ফাউন্ডেশন`;
  return text;
}

// Generate full dues list summary for copy/reporting
function generateAllDuesSummaryText(rows: DueRow[], totalSum: number): string {
  const today = new Date().toLocaleDateString('bn-BD', { year: 'numeric', month: 'long', day: 'numeric' });
  let text = `📋 এনএস ফাউন্ডেশন — সদস্য বকেয়া তালিকা\nতারিখ: ${today}\n───────────────────────\n`;
  rows.forEach((row, i) => {
    const p = Number(row.principalDue || 0);
    const pen = Number(row.penaltyDue || 0);
    const tot = Number(row.totalDue || 0);
    text += `${i + 1}. ${row.member.name} (${row.member.memberId}): ৳${tot.toLocaleString('en-BD')} (মূল: ৳${p.toLocaleString('en-BD')}${pen > 0 ? `, জরিমানা: ৳${pen.toLocaleString('en-BD')}` : ''})\n`;
  });
  text += `───────────────────────\n`;
  text += `💰 মোট বকেয়া সদস্য: ${rows.length} জন\n`;
  text += `সর্বমোট অনাদায়ী বকেয়া: ৳ ${Number(totalSum || 0).toLocaleString('en-BD', { minimumFractionDigits: 2 })}\n`;
  return text;
}

export const DuesPage: React.FC = () => {
  const { t, language } = usePreferences();
  const [data, setData] = useState<Dues | null>(null);
  const [year, setYear] = useState('ALL');
  const [month, setMonth] = useState('ALL');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'OVERDUE' | 'ALL'>('OVERDUE');
  const [selected, setSelected] = useState<DueRow | null>(null);
  const [loading, setLoading] = useState(true);

  // Group Notice Modal State
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [deadlineText, setDeadlineText] = useState('চলতি মাসের ১৫ তারিখের');
  const [extraNote, setExtraNote] = useState('');

  // Toast State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);

  // Table horizontal scroll ref
  const duesTableRef = useRef<HTMLDivElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3000);
  };

  const copyText = async (text: string, successMsg: string, rowId?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      if (rowId) {
        setCopiedRowId(rowId);
        setTimeout(() => setCopiedRowId((c) => (c === rowId ? null : c)), 2000);
      }
      showToast(successMsg);
    } catch {
      showToast('কপি করতে ব্যর্থ হয়েছে। অনুগ্রহ করে টেক্সট সিলেক্ট করে কপি করুন।');
    }
  };

  const handleOpenWhatsApp = (row: DueRow) => {
    const text = generateMemberNoticeText(row, deadlineText);
    const cleanPhone = formatWhatsAppPhone(row.member?.phone || '');
    const encoded = encodeURIComponent(text);

    if (cleanPhone) {
      window.open(`https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`, '_blank');
      showToast(`${row.member.name}-এর জন্য হোয়াটসঅ্যাপ নোটিশ ওপেন হয়েছে`);
    } else {
      // If phone is missing, copy message and alert user
      void copyText(text, 'সদস্যের ফোন নম্বর নেই, মেসেজটি ক্লিপবোর্ডে কপি করা হয়েছে যাতে আপনি মেসেঞ্জারে পাঠাতে পারেন।');
      window.open(`https://api.whatsapp.com/send?text=${encoded}`, '_blank');
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (year !== 'ALL') params.set('year', year);
      if (month !== 'ALL') params.set('month', month);
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'OVERDUE') params.set('statusFilter', statusFilter);
      const response = await apiRequest<Dues>(`/payments/dues?${params}`);
      setData(response.data);
    } finally {
      setLoading(false);
    }
  }, [year, month, search, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <ModuleGuide moduleKey="DUES" defaultOpen={false} />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 bg-slate-900 border border-emerald-500/50 shadow-2xl shadow-emerald-500/20 text-white px-5 py-3.5 rounded-xl text-sm font-medium animate-in fade-in slide-in-from-bottom-5">
          <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
          <button
            onClick={() => setToastMessage(null)}
            className="ml-2 text-gray-400 hover:text-white"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header Section with Quick Actions */}
      <ModuleHeader
        icon={<FileText size={22} />}
        eyebrow={t('Payment overview')}
        title={t('Outstanding Dues')}
        subtitle={t(
          'Automated comprehensive calculation of member share contributions, collected capital, and active dues from 2024 to date.'
        )}
        accentColor="amber"
        actions={
          <>
            <button
              type="button"
              onClick={() => setGroupModalOpen(true)}
              className="btn btn-secondary flex items-center gap-2 bg-gradient-to-r from-blue-600/20 to-indigo-600/20 hover:from-blue-600/30 hover:to-indigo-600/30 border border-blue-500/30 text-blue-200 text-sm font-semibold shadow-md"
            >
              <MessageCircle size={16} className="text-blue-400" />
              <span>{t('Group Notice')} (WhatsApp / Messenger)</span>
            </button>

            <button
              type="button"
              disabled={!data?.rows.length}
              onClick={() => {
                if (!data?.rows.length) return;
                const text = generateAllDuesSummaryText(data.rows, data.summary.total);
                void copyText(text, t('All dues summary copied to clipboard!'));
              }}
              className="btn btn-secondary flex items-center gap-2 border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-gray-200 text-sm font-semibold"
            >
              <FileText size={16} className="text-amber-400" />
              <span>{t('Copy All Dues Summary')}</span>
            </button>
          </>
        }
      />

      {/* Filter Bar */}
      <div className="glass-card p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center">
        <input
          className="form-input flex-1"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('Search member ID, name, or phone...')}
        />
        <div className="flex items-center gap-2">
          <select
            className="form-select lg:w-44"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          >
            <option value="ALL">{t('All Time (To Date)')}</option>
            {(data?.availableYears || []).map((item) => (
              <option key={item} value={item}>{t(`Year ${item}`)}</option>
            ))}
          </select>
          <select
            className="form-select lg:w-36"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          >
            <option value="ALL">{t('All months')}</option>
            {Array.from({ length: 12 }, (_, index) => (
              <option key={index + 1} value={index + 1}>
                {t(new Date(2024, index, 1).toLocaleString('en', { month: 'long' }))}
              </option>
            ))}
          </select>
        </div>

        {/* Status Filter Toggle */}
        <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => setStatusFilter('OVERDUE')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              statusFilter === 'OVERDUE'
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            {t('Overdue Members Only')} ({data?.rows.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              statusFilter === 'ALL'
                ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40 shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            {t('All Active Members')}
          </button>
        </div>
      </div>

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <div className="glass-card p-5 border-l-4 border-l-rose-500 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
            <span>{t('Total Due')}</span>
            <FileText size={18} className="text-rose-400 shrink-0" />
          </div>
          <p className="summary-card-value text-rose-400 mt-2">{money(Number(data?.summary.total || 0))}</p>
          <span className="text-[11px] text-gray-500 mt-1 block">{t('Principal Due + Late Penalty + Charges')}</span>
        </div>
        <div className="glass-card p-5 border-l-4 border-l-blue-500 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
            <span>{t('Principal due')}</span>
            <Sparkles size={18} className="text-blue-400 shrink-0" />
          </div>
          <p className="summary-card-value text-blue-400 mt-2">{money(Number(data?.summary.principal || 0))}</p>
          <span className="text-[11px] text-gray-500 mt-1 block">{t('Total uncollected share principal')}</span>
        </div>
        <div className="glass-card p-5 border-l-4 border-l-emerald-500 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
            <span>{t('Total Obligation')}</span>
            <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
          </div>
          <p className="summary-card-value text-white mt-2">{money(Number(data?.summary.totalObligation || 0))}</p>
          <span className="text-[11px] text-gray-500 mt-1 block">{t('Total assessed share contributions to date')}</span>
        </div>
        <div className="glass-card p-5 border-l-4 border-l-teal-500 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
            <span>{t('Principal Paid')}</span>
            <Check size={18} className="text-teal-400 shrink-0" />
          </div>
          <p className="summary-card-value text-emerald-400 mt-2">{money(Number(data?.summary.totalPrincipalPaid || 0))}</p>
          <span className="text-[11px] text-gray-500 mt-1 block">{t('Total share principal deposited by members')}</span>
        </div>
        <div className="glass-card p-5 border-l-4 border-l-amber-500 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
            <span>{t('Penalty & Charges')}</span>
            <FileText size={18} className="text-amber-400 shrink-0" />
          </div>
          <p className="summary-card-value text-amber-400 mt-2">
            {money(Number(data?.summary.penalty || 0) + Number(data?.summary.cashout || 0))}
          </p>
          <span className="text-[11px] text-gray-500 mt-1 block">
            {t('Late Penalty')}: {money(Number(data?.summary.penalty || 0))} · {t('Charges')}: {money(Number(data?.summary.cashout || 0))}
          </span>
        </div>
      </div>

      {/* Dues Table Header with Scroll Controls */}
      <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
        <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
          <span>{t('Dues Schedule & Member Obligation')}</span>
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
            {data?.rows.length ?? 0} {t('records')}
          </span>
        </h3>
        <TableScrollControls containerRef={duesTableRef} />
      </div>

      {/* Dues Table */}
      <div ref={duesTableRef} className="table-container glass-card overflow-x-auto">
        <table className="data-table min-w-[1020px]">
          <thead>
            <tr>
              <th className="w-16 text-center">{t('SL NO')}</th>
              <th>{t('Member')}</th>
              <th className="text-center">{t('Share')}</th>
              <th>{t('Total Obligation (To Date)')}</th>
              <th>{t('Principal Paid')}</th>
              <th>{t('Months due')}</th>
              <th>{t('Principal due')}</th>
              <th>{t('Penalty & Cashout')}</th>
              <th>{t('Total Due')}</th>
              <th className="text-center min-w-[200px]">{t('Notice & Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={10} className="text-center py-10 text-gray-400">
                  {t('Loading outstanding dues...')}
                </td>
              </tr>
            ) : !data?.rows.length ? (
              <tr>
                <td colSpan={10} className="text-center py-10 text-gray-400">
                  {t('No outstanding dues match the selected filters.')}
                </td>
              </tr>
            ) : (
              data.rows.map((row, index) => {
                const isCopied = copiedRowId === row._id;
                const reverseSerial = data.rows.length - index;
                return (
                  <tr key={row._id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="text-center font-mono text-xs font-semibold text-gray-400">
                      {reverseSerial}
                    </td>
                    <td>
                      <div className="flex flex-col">
                        <strong className="text-white font-semibold">{localizeMemberName(row.member.name, language)}</strong>
                        <div className="flex items-center gap-2 text-xs text-gray-400 mt-0.5">
                          <span className="font-mono text-blue-300">{row.member.memberId}</span>
                          {row.member.phone && (
                            <span className="flex items-center gap-1 text-slate-400">
                              <Phone size={10} />
                              {row.member.phone}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="text-center font-bold text-amber-300">
                      {row.shareCount ?? 0}
                    </td>
                    <td className="font-medium text-slate-300">
                      {money(row.totalObligation || 0)}
                    </td>
                    <td className="font-medium text-emerald-300">
                      {money(row.totalPrincipalPaid || 0)}
                    </td>
                    <td>
                      {row.details.length ? (
                        <span className="badge badge-inactive">
                          {row.details.length} {t('Months')}
                        </span>
                      ) : (
                        <span className="badge badge-success text-[10px]">
                          পরিশোধিত
                        </span>
                      )}
                    </td>
                    <td className="font-bold text-blue-300">{money(row.principalDue)}</td>
                    <td className="text-amber-300 text-xs">
                      {money((row.penaltyDue || 0) + (row.cashoutDue || 0))}
                    </td>
                    <td className="font-bold text-rose-200 text-base">{money(row.totalDue)}</td>
                    <td>
                      <div className="flex items-center justify-center gap-1.5 flex-nowrap">
                        {/* 1-Click WhatsApp Button */}
                        <button
                          type="button"
                          onClick={() => handleOpenWhatsApp(row)}
                          title={`${row.member.name}-কে হোয়াটসঅ্যাপে মেসেজ পাঠান`}
                          className="px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 hover:bg-emerald-800/40 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm shadow-emerald-900/30"
                        >
                          <MessageCircle size={14} className="text-emerald-400" />
                          <span>WhatsApp</span>
                        </button>

                        {/* 1-Click Messenger / Clipboard Copy Button */}
                        <button
                          type="button"
                          onClick={() => {
                            const text = generateMemberNoticeText(row, deadlineText);
                            void copyText(
                              text,
                              `${row.member.name}-এর জন্য মেসেঞ্জার নোটিশ কপি হয়েছে! মেসেঞ্জারে পেস্ট করুন।`,
                              row._id
                            );
                          }}
                          title="ফেসবুক মেসেঞ্জারে পাঠানোর জন্য নোটিশ কপি করুন"
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm ${
                            isCopied
                              ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                              : 'border-blue-500/40 bg-blue-950/40 hover:bg-blue-800/40 text-blue-300 shadow-blue-900/30'
                          }`}
                        >
                          {isCopied ? (
                            <Check size={14} className="text-emerald-400" />
                          ) : (
                            <Copy size={14} className="text-blue-400" />
                          )}
                          <span>{isCopied ? 'কপি হয়েছে' : 'Messenger'}</span>
                        </button>

                        {/* View Details Modal Button */}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm p-1.5 text-gray-400 hover:text-white"
                          title={t('View')}
                          onClick={() => setSelected(row)}
                        >
                          <Eye size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* GROUP NOTICE GENERATOR MODAL */}
      {groupModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content max-w-2xl bg-slate-900 border border-slate-700 shadow-2xl">
            <div className="p-5 border-b border-white/10 flex justify-between items-center">
              <div>
                <h2 className="font-bold text-white text-lg flex items-center gap-2">
                  <MessageCircle size={20} className="text-blue-400" />
                  {t('Monthly Payment Notice Generator')}
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  হোয়াটসঅ্যাপ ও ফেসবুক মেসেঞ্জার গ্রুপে পাঠানোর সাধারণ মাসিক নোটিশ
                </p>
              </div>
              <button onClick={() => setGroupModalOpen(false)} className="text-gray-400 hover:text-white">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-300 mb-1">
                    {t('Payment Deadline')}
                  </label>
                  <input
                    type="text"
                    value={deadlineText}
                    onChange={(e) => setDeadlineText(e.target.value)}
                    className="form-input text-sm"
                    placeholder="যেমন: চলতি মাসের ১৫ তারিখের"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-300 mb-1">
                    অতিরিক্ত বিশেষ দ্রষ্টব্য (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={extraNote}
                    onChange={(e) => setExtraNote(e.target.value)}
                    className="form-input text-sm"
                    placeholder="যেমন: বিকাশ ০১৭১২-XXXXXX নম্বরে সেন্ড মানি করুন"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                    <Sparkles size={14} className="text-amber-400" />
                    {t('Notice Preview')} (গ্রুপে যেভাবে যাবে)
                  </span>
                  <span className="text-[11px] text-gray-500">বাংলা ইউনিকোড সমর্থিত</span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-xs font-sans text-gray-200 whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                  {generateGroupNoticeText(deadlineText, extraNote)}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    const text = generateGroupNoticeText(deadlineText, extraNote);
                    const encoded = encodeURIComponent(text);
                    window.open(`https://api.whatsapp.com/send?text=${encoded}`, '_blank');
                  }}
                  className="btn btn-secondary flex items-center gap-2 border-emerald-500/40 text-emerald-300 hover:bg-emerald-950/40 text-xs font-semibold"
                >
                  <MessageCircle size={15} className="text-emerald-400" />
                  <span>WhatsApp গ্রুপে পাঠান</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const text = generateGroupNoticeText(deadlineText, extraNote);
                      void copyText(text, 'গ্রুপ নোটিশ ক্লিপবোর্ডে কপি হয়েছে! ফেসবুক মেসেঞ্জার বা হোয়াটসঅ্যাপ গ্রুপে পেস্ট করুন।');
                    }}
                    className="btn btn-primary flex items-center gap-2 text-xs font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500"
                  >
                    <Copy size={15} />
                    <span>{t('Copy Notice')} (ক্লিপবোর্ডে কপি)</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary text-xs"
                    onClick={() => setGroupModalOpen(false)}
                  >
                    {t('Close')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MEMBER DETAILS & ACTIONS MODAL */}
      {selected && (
        <div className="modal-overlay">
          <div className="modal-content max-w-2xl bg-slate-900 border border-slate-700 shadow-2xl">
            <div className="p-5 border-b border-white/10 flex justify-between items-center">
              <div>
                <h2 className="font-bold text-white text-lg flex items-center gap-2">
                  <span>{localizeMemberName(selected.member.name, language)}</span>
                  <span className="text-xs font-mono font-normal text-blue-400 bg-blue-950/60 border border-blue-500/30 px-2 py-0.5 rounded">
                    {selected.member.memberId}
                  </span>
                </h2>
                <p className="text-xs text-gray-400 mt-1">
                  মোট শেয়ার: {selected.shareCount ?? 1} টি · মোবাইল: {selected.member.phone || 'যুক্ত নেই'}
                </p>
              </div>
              <button onClick={() => setSelected(null)} className="text-gray-400 hover:text-white">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Stat Tiles in Modal */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="glass-card p-3 border border-emerald-500/20 bg-emerald-500/5 rounded-xl">
                  <p className="text-[10px] uppercase font-bold text-emerald-400">মোট ধার্যকৃত চাঁদা</p>
                  <p className="text-lg font-black text-emerald-200 mt-1">{money(selected.totalObligation || 0)}</p>
                  <p className="text-[10px] text-gray-400">শুরু থেকে আজ পর্যন্ত</p>
                </div>
                <div className="glass-card p-3 border border-teal-500/20 bg-teal-500/5 rounded-xl">
                  <p className="text-[10px] uppercase font-bold text-teal-400">পরিশোধিত প্রিন্সিপাল</p>
                  <p className="text-lg font-black text-teal-200 mt-1">{money(selected.totalPrincipalPaid || 0)}</p>
                  <p className="text-[10px] text-gray-400">আদায়কৃত মূল চাঁদা</p>
                </div>
                <div className="glass-card p-3 border border-blue-500/20 bg-blue-500/5 rounded-xl">
                  <p className="text-[10px] uppercase font-bold text-blue-400">বকেয়া মূল চাঁদা</p>
                  <p className="text-lg font-black text-blue-200 mt-1">{money(selected.principalDue)}</p>
                  <p className="text-[10px] text-gray-400">অনাদায়ী প্রিন্সিপাল</p>
                </div>
                <div className="glass-card p-3 border border-rose-500/30 bg-rose-500/10 rounded-xl">
                  <p className="text-[10px] uppercase font-bold text-rose-400">সর্বমোট প্রদেয়</p>
                  <p className="text-lg font-black text-rose-200 mt-1">{money(selected.totalDue)}</p>
                  <p className="text-[10px] text-gray-400">মূল + জরিমানা + চার্জ</p>
                </div>
              </div>

              {/* Quick Notice Send Bar */}
              <div className="bg-gradient-to-r from-slate-950 to-slate-900 p-3.5 rounded-xl border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-gray-300">সদস্যকে সরাসরি বকেয়া নোটিশ পাঠান:</p>
                  <p className="text-[11px] text-gray-400">
                    খাতভিত্তিক মূল চাঁদা, বিলম্ব জরিমানা ও ক্যাশআউট চার্জ স্বয়ংক্রিয়ভাবে থাকবে।
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenWhatsApp(selected)}
                    className="px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/50 hover:bg-emerald-900/50 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                  >
                    <MessageCircle size={14} className="text-emerald-400" />
                    <span>WhatsApp</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const text = generateMemberNoticeText(selected, deadlineText);
                      void copyText(
                        text,
                        `${selected.member.name}-এর জন্য নোটিশ কপি হয়েছে! মেসেঞ্জারে পেস্ট করুন।`
                      );
                    }}
                    className="px-3 py-1.5 rounded-lg border border-blue-500/40 bg-blue-950/50 hover:bg-blue-900/50 text-blue-300 text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                  >
                    <Copy size={14} className="text-blue-400" />
                    <span>Messenger Copy</span>
                  </button>
                </div>
              </div>

              {/* Message Preview Box */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-300 flex items-center gap-1">
                    <Sparkles size={13} className="text-amber-400" />
                    প্রস্তুতকৃত নোটিশ টেক্সট:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const text = generateMemberNoticeText(selected, deadlineText);
                      void copyText(text, 'নোটিশ টেক্সট কপি হয়েছে!');
                    }}
                    className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
                  >
                    <Copy size={12} />
                    <span>কপি</span>
                  </button>
                </div>
                <div className="text-xs font-sans text-gray-300 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
                  {generateMemberNoticeText(selected, deadlineText)}
                </div>
              </div>

              <div className="border-t border-slate-800 pt-3">
                <p className="text-xs font-semibold text-gray-300 mb-2">
                  বকেয়া কিস্তির মাস ও নির্ধারিত চাঁদার পুঙ্খানুপুঙ্খ বিবরণ ({selected.details.length} মাস):
                </p>
                <div className="table-container max-h-56 overflow-y-auto">
                  <table className="data-table text-xs">
                    <thead>
                      <tr>
                        <th>{t('Month')}</th>
                        <th className="text-center">শেয়ার</th>
                        <th>ধার্যকৃত চাঁদা</th>
                        <th>পরিশোধিত</th>
                        <th>বাকি চাঁদা</th>
                        <th>বিলম্ব জরিমানা</th>
                        <th>মওকুফ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.details.map((item) => (
                        <tr key={item.month}>
                          <td className="font-mono font-bold text-white">{item.month}</td>
                          <td className="text-center font-bold text-amber-300">{item.shareCount}</td>
                          <td>{money(item.principalDue)}</td>
                          <td className="text-emerald-400">{money(item.principalPaid || 0)}</td>
                          <td className="font-bold text-blue-300">{money(item.duePrincipal ?? item.principalDue)}</td>
                          <td className="text-amber-300">{money(item.penaltyDue)}</td>
                          <td className="text-gray-400">{money(item.penaltyWaived)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {selected.cashoutDue > 0 && (
                <p className="rounded-lg border border-fuchsia-400/20 bg-fuchsia-400/5 p-3 text-xs text-fuchsia-100 flex items-center justify-between">
                  <span>{t('Separately recorded cash-out charge due:')}</span>
                  <strong className="text-fuchsia-300">{money(selected.cashoutDue)}</strong>
                </p>
              )}

              <div className="flex justify-end pt-2 border-t border-slate-800">
                <button
                  type="button"
                  className="btn btn-secondary text-xs"
                  onClick={() => setSelected(null)}
                >
                  {t('Close')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
