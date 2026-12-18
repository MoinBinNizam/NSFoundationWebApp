import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, getApiUrl, getAuthToken } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { useNavigate } from 'react-router-dom';
import { ModuleGuide } from '../components/ModuleGuide';
import { ModuleHeader } from '../components/ModuleHeader';
import { GoverningBodyStructureSection } from '../components/GoverningBodyStructureSection';
import { formatMoney as money } from '../utils/formatters';
import {
  Activity,
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Download,
  FileText,
  Landmark,
  Layers,
  Loader2,
  ReceiptText,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  WalletCards,
  X,
  CreditCard,
  Building2,
  PieChart,
  ArrowUpRight,
  AlertTriangle,
} from 'lucide-react';

type ReportType = 'collection' | 'custody' | 'investments' | 'expenses' | 'dues';

export interface TopDueMember {
  id: string;
  memberId: string;
  name: string;
  phone: string;
  principalDue: number;
  penaltyDue: number;
  cashoutDue: number;
  totalDue: number;
  overdueMonthsCount: number;
}

export interface ActiveProjectItem {
  id: string;
  projectId: string;
  name: string;
  category: string;
  partner: string;
  targetPrincipal: number;
  totalFunded: number;
  principalReturned: number;
  profitEarned: number;
  netOutstanding: number;
  timeProgressPercent: number;
  daysRemaining: number | null;
  maturityDate: string | null;
  startDate: string | null;
  expectedAnnualRoiPercent: number;
  status?: string;
  withdrawalRequestedAmount?: number;
  totalReturned?: number;
  remainingDue?: number;
  installmentCount?: number;
}

export interface CustodyChannelSummary {
  cashInHand: number;
  bankBalance: number;
  mfsBalance: number;
  walletBalance: number;
  totalLiquid: number;
}

export interface ShareMetrics {
  totalActiveMembers: number;
  totalActiveShares: number;
  monthlyShareTarget: number;
  advanceLiability: number;
  bookValuePerShare: number;
}

export interface MonthlyPulse {
  currentMonth: string;
  currentCollections: number;
  previousMonth: string | null;
  previousCollections: number;
  targetCollections: number;
  recoveryRate: number;
  growthPercent: number | null;
}

export interface ProfitLossPeriodItem {
  month: string;
  investmentProfit: number;
  investmentLoss: number;
  expenses: number;
  netProfitOrLoss: number;
}

export interface ProfitLossSummary {
  grossInvestmentProfit: number;
  investmentLoss: number;
  operationalExpenses: number;
  netFoundationProfitOrLoss: number;
  isProfit: boolean;
  profitMarginPercent: number;
  expenseRatioPercent: number | null;
  periodBreakdown: ProfitLossPeriodItem[];
}

interface Dashboard {
  roleScope: 'ORGANIZATION' | 'ACCOUNTANT';
  period: { startDate: string | null; endDate: string | null };
  metrics: {
    collection: { total: number; count: number; principal: number; penalty: number };
    expenses: { total: number; count: number };
    dues: { total: number; count: number; principal: number; penalty: number; cashout: number; cashoutMemberCount: number };
    custody: number;
    activeMembers: number;
    investments?: {
      totalCapitalInvested: number;
      activeProjectsCount: number;
      maturedProjectsCount?: number;
      proposedProjectsCount?: number;
      totalProjectsCount?: number;
      totalPrincipalReturned?: number;
      totalProfitRealized?: number;
      totalLosses?: number;
      netRealizedProfit: number;
      maturedProjectsProfit?: number;
      reinvestedProjectsProfit?: number;
      activeProjectsProfit?: number;
      allTimeProfitRealized?: number;
      overallROI?: number;
    } | null;
  };
  custodyByAccount: Array<{ name: string; channel: string; accountType?: string; balance: number; holderName?: string | null; holderAccountantType?: string | null }>;
  custodyByChannel?: CustodyChannelSummary;
  shareMetrics?: ShareMetrics;
  totalNetWorth?: number;
  bookValuePerShare?: number;
  monthlyPulse?: MonthlyPulse;
  topDueMembers?: TopDueMember[];
  activeProjectsDetailed?: ActiveProjectItem[];
  profitLossSummary?: ProfitLossSummary;
  trend: Array<{ month: string; collections: number; expenses: number; dues: number }>;
  comparisons: {
    period: { current: string; previous: string | null };
    collections: MetricComparison;
    expenses: MetricComparison;
    dues: MetricComparison;
    custody: MetricComparison;
  };
  alerts: {
    dueAging: Array<{ label: string; min: number; max: number; total: number; count: number }>;
    overdueMembers: number;
    lowBalanceThreshold: number;
    lowCustodyAccounts: Array<{ name: string; balance: number }>;
    investmentMaturities: Array<{ projectId: string; name: string; maturityDate: string; daysRemaining: number }>;
  };
  activityTotal: number;
  activityPagination: { page: number; limit: number; totalPages: number };
  recentActivity: Array<{
    id: string;
    action: string;
    entityName: string;
    reason?: string;
    createdAt: string;
    performedBy: string;
  }>;
}

interface MetricComparison {
  previous: number;
  change: number;
  percentage: number | null;
}

interface ReportData {
  type: ReportType;
  rows: Array<Record<string, unknown>>;
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

interface ActivityPage {
  items: Dashboard['recentActivity'];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const reportLabels: Record<ReportType, string> = {
  collection: 'Collection',
  custody: 'Custody',
  investments: 'Investments',
  expenses: 'Expenses',
  dues: 'Dues',
};

const formatActionName = (action: string) => {
  return action
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
};

const formatTimeAgo = (isoDate: string) => {
  try {
    const diffMs = Date.now() - new Date(isoDate).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    return new Date(isoDate).toLocaleDateString('en-BD', { month: 'short', day: 'numeric' });
  } catch {
    return new Date(isoDate).toLocaleDateString();
  }
};

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const { t } = usePreferences();
  const navigate = useNavigate();
  const isPrimary =
    user?.accountantType === 'PRIMARY' || user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  const [view, setView] = useState<'dashboard' | 'reports'>('dashboard');
  const [reportType, setReportType] = useState<ReportType>('collection');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [activityItems, setActivityItems] = useState<Dashboard['recentActivity']>([]);
  const [activityPage, setActivityPage] = useState(1);
  const [loadingMoreActivity, setLoadingMoreActivity] = useState(false);
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filter & Pagination States
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reportingYear, setReportingYear] = useState('ALL');
  const [reportingMonth, setReportingMonth] = useState('ALL');
  const applyReportingPeriod = (year: string, month: string) => {
    setReportingYear(year); setReportingMonth(month);
    if (year === 'ALL') { setStartDate(''); setEndDate(''); }
    else if (month === 'ALL') { setStartDate(`${year}-01-01`); setEndDate(`${year}-12-31`); }
    else { const padded = month.padStart(2, '0'); setStartDate(`${year}-${padded}-01`); setEndDate(`${year}-${padded}-${new Date(Number(year), Number(month), 0).getDate()}`); }
    setPage(1);
  };
  const [sortBy, setSortBy] = useState('date');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const query = useCallback(
    () =>
      new URLSearchParams(
        Object.entries({
          startDate,
          endDate,
          search,
          sortBy,
          sortDirection,
          page: String(page),
          limit: '10',
        }).filter(([, value]) => value)
      ).toString(),
    [startDate, endDate, search, sortBy, sortDirection, page]
  );

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await apiRequest<Dashboard>(`/reports/dashboard?${query()}`);
      setDashboard(result.data);
      setActivityItems(result.data.recentActivity);
      setActivityPage(result.data.activityPagination.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [query]);

  const loadReport = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await apiRequest<ReportData>(`/reports/data/${reportType}?${query()}`);
      setReport(result.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load report.');
    } finally {
      setLoading(false);
    }
  }, [query, reportType]);

  useEffect(() => {
    if (view === 'dashboard') loadDashboard();
    else loadReport();
  }, [view, loadDashboard, loadReport]);

  const changeReport = (type: ReportType) => {
    setReportType(type);
    setPage(1);
    setSearch('');
    setSortBy('date');
  };

  const openReport = (type: ReportType) => {
    setView('reports');
    changeReport(type);
  };

  const loadMoreActivity = async () => {
    const pagination = dashboard?.activityPagination;
    if (!pagination || loadingMoreActivity || activityPage >= pagination.totalPages) return;
    try {
      setLoadingMoreActivity(true);
      const result = await apiRequest<ActivityPage>(`/reports/activity?page=${activityPage + 1}&limit=${pagination.limit}`);
      setActivityItems((previous) => [...previous, ...result.data.items.filter((item) => !previous.some((existing) => existing.id === item.id))]);
      setActivityPage(result.data.pagination.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load older activity records.');
    } finally {
      setLoadingMoreActivity(false);
    }
  };

  const handleActivityScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
    if (scrollHeight - scrollTop - clientHeight < 140) void loadMoreActivity();
  };

  const exportCsv = async () => {
    try {
      const token = getAuthToken() || '';
      const response = await fetch(getApiUrl(`/reports/data/${reportType}/export?${query()}`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error('Could not export this report.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `ns-foundation-${reportType}-report.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export report.');
    }
  };

  const columns = report?.rows[0] ? Object.keys(report.rows[0]) : [];

  // Calculate total positive custody for distribution percentage
  const totalCustodySum =
    dashboard?.custodyByAccount.reduce((acc, a) => acc + Math.max(0, a.balance), 0) || 0;
  const accountantCustody = (dashboard?.custodyByAccount || [])
    .filter((account) => account.accountType === 'ACCOUNTANT_CUSTODY')
    .reduce<Array<{ name: string; accountantType?: string | null; balance: number; accounts: number }>>((groups, account) => {
      const name = account.holderName || t('Unassigned custody');
      const group = groups.find((item) => item.name === name);
      if (group) { group.balance += account.balance; group.accounts += 1; }
      else groups.push({ name, accountantType: account.holderAccountantType, balance: account.balance, accounts: 1 });
      return groups;
    }, []);
  const displayedActivity = activityItems.length ? activityItems : dashboard?.recentActivity || [];

  return (
    <div className="space-y-4 sm:space-y-5 max-w-7xl mx-auto pb-10">
      {/* Module Operational Guide */}
      <ModuleGuide moduleKey="DASHBOARD" defaultOpen={false} />

      {/* Header Banner */}
      <ModuleHeader
        icon={<BarChart3 size={22} />}
        eyebrow={t('Analytics')}
        title={view === 'dashboard' ? t('NS Foundation Dashboard') : t('Society Reports Workspace')}
        subtitle={
          view === 'dashboard'
            ? t('Real-time financial overview derived directly from immutable ledger projections.')
            : t('Search, sort, filter, and export auditable reports across all financial operations.')
        }
        accentColor="blue"
      />

      {/* Primary Top Bar: Navigation Tabs + Embedded Reporting Period Replacement + Refresh */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/10 pb-2.5">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 sm:gap-4 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            className={`pb-2.5 px-3 text-xs font-bold tracking-wider uppercase transition-all duration-200 border-b-2 flex items-center gap-2 whitespace-nowrap ${
              view === 'dashboard'
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-gray-400 hover:text-white'
            }`}
          >
            <BarChart3 size={15} />
            <span>{t('Dashboard Overview')}</span>
          </button>

          <button
            type="button"
            onClick={() => setView('reports')}
            className={`pb-2.5 px-3 text-xs font-bold tracking-wider uppercase transition-all duration-200 border-b-2 flex items-center gap-2 whitespace-nowrap ${
              view === 'reports'
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-gray-400 hover:text-white'
            }`}
          >
            <FileText size={15} />
            <span>{t('Reports & Exports')}</span>
          </button>
        </div>

        {/* Embedded Reporting Period Replacement Controls */}
        <div className="flex items-center gap-2 flex-wrap self-start md:self-auto">
          <div className="flex items-center gap-1.5 bg-slate-900/90 border border-white/15 rounded-xl px-2.5 py-1 shadow-sm">
            <Calendar size={13} className="text-blue-400 shrink-0" />
            <span className="text-[11px] font-bold text-gray-300 uppercase tracking-wider whitespace-nowrap">
              {t('Reporting Period:')}
            </span>
            <select
              aria-label={t('Reporting year')}
              className="bg-slate-900 border border-white/10 rounded-lg text-blue-300 text-xs font-bold focus:outline-none cursor-pointer py-1 px-2"
              value={reportingYear}
              onChange={(e) => applyReportingPeriod(e.target.value, reportingMonth)}
            >
              <option value="ALL" className="bg-slate-900 text-white">{t('All years')}</option>
              {Array.from({ length: 2030 - 2024 + 1 }, (_, index) => 2024 + index).map((year) => (
                <option key={year} value={year} className="bg-slate-900 text-white">{year}</option>
              ))}
            </select>
            <select
              aria-label={t('Reporting month')}
              disabled={reportingYear === 'ALL'}
              className="bg-slate-900 border border-white/10 rounded-lg text-blue-300 text-xs font-bold focus:outline-none cursor-pointer py-1 px-2 disabled:opacity-40"
              value={reportingMonth}
              onChange={(e) => applyReportingPeriod(reportingYear, e.target.value)}
            >
              <option value="ALL" className="bg-slate-900 text-white">{t('All months')}</option>
              {Array.from({ length: 12 }, (_, index) => (
                <option key={index + 1} value={index + 1} className="bg-slate-900 text-white">
                  {t(new Date(2024, index, 1).toLocaleString('en', { month: 'short' }))}
                </option>
              ))}
            </select>
          </div>

          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
                setReportingYear('ALL');
                setReportingMonth('ALL');
                setPage(1);
              }}
              className="text-xs text-rose-400 hover:text-rose-300 font-semibold px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20 transition-all flex items-center gap-1 shadow-sm"
              title={t('Clear Filter')}
            >
              <X size={13} />
              <span>{t('Clear Filter')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={view === 'dashboard' ? loadDashboard : loadReport}
            className="btn btn-secondary btn-sm flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider py-1.5 px-3"
            title={t('Refresh')}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin text-blue-400' : 'text-gray-400'} />
            <span className="hidden sm:inline">{t('Refresh')}</span>
          </button>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-400 hover:text-red-300">
            <X size={16} />
          </button>
        </div>
      )}

      {/* VIEW 1: DASHBOARD TAB */}
      {view === 'dashboard' ? (
        loading ? (
          <Loading />
        ) : (
          <div className="flex flex-col gap-5 sm:gap-6">
            {/* EXECUTIVE SECTION A: The 4 Pillars of Society Net Worth */}
            <div className="glass-card p-5 sm:p-6 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-blue-950/40 border border-blue-500/20 shadow-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
                    <Building2 size={17} />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-white tracking-wider uppercase flex flex-wrap items-center gap-2">
                      <span>{t('NS Foundation Executive Command Center')}</span>
                      <span className="inline-flex items-center justify-center text-center leading-tight text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        {t('System Operational')}
                      </span>
                    </h2>
                    <p className="text-xs text-gray-400">
                      {t('Combined valuation of liquid funds, active investments, and net receivables.')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <span className="text-[11px] font-bold text-gray-300 bg-white/5 border border-white/10 px-3 py-1 rounded-lg">
                    {t('Accounting Year')}: <b className="text-blue-400">{reportingYear === 'ALL' ? `2024–${new Date().getFullYear()}` : reportingYear}</b>
                  </span>
                </div>
              </div>

              {/* 4 Pillars Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
                {/* Pillar 1: Total Society Net Worth */}
                <div className="glass-card p-5 border-l-4 border-l-indigo-500 min-w-0 overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
                      <span>{t('Total Society Net Worth')}</span>
                      <PieChart size={18} className="text-indigo-400 shrink-0" />
                    </div>
                    <p className="summary-card-value text-white mt-2">
                      {money(dashboard?.totalNetWorth ?? ((dashboard?.metrics.custody || 0) + (dashboard?.metrics.investments?.totalCapitalInvested || 0) + (dashboard?.metrics.investments?.netRealizedProfit || 0) + (dashboard?.metrics.dues.total || 0)))}
                    </p>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-2 pt-2 border-t border-white/5 flex items-center justify-between">
                    <span>{t('Share Book Value')}:</span>
                    <b className="text-indigo-400 font-bold">{money(dashboard?.shareMetrics?.bookValuePerShare || dashboard?.bookValuePerShare || 0)}</b>
                  </div>
                </div>

                {/* Pillar 2: Total Liquid Custody */}
                <div className="glass-card p-5 border-l-4 border-l-blue-500 min-w-0 overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
                      <span>{t('Total Liquid Custody')}</span>
                      <Landmark size={18} className="text-blue-400 shrink-0" />
                    </div>
                    <p className="summary-card-value text-blue-400 mt-2">
                      {money(dashboard?.custodyByChannel?.totalLiquid ?? dashboard?.metrics.custody)}
                    </p>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-2 pt-2 border-t border-white/5 flex items-center justify-between">
                    <span>{dashboard?.custodyByAccount.length || 0} {t('active accounts')}</span>
                    <span className="text-blue-400 font-semibold">{t('Verified balance')}</span>
                  </div>
                </div>

                {/* Pillar 3: Total Investments & Returns */}
                <div className="glass-card p-5 border-l-4 border-l-emerald-500 min-w-0 overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
                      <span>{t('Total Investments & Returns')}</span>
                      <TrendingUp size={18} className="text-emerald-400 shrink-0" />
                    </div>
                    <p className="summary-card-value text-emerald-400 mt-2">
                      {money(((dashboard?.metrics.investments?.totalCapitalInvested || 0) + (dashboard?.metrics.investments?.netRealizedProfit || 0)))}
                    </p>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-2 pt-2 border-t border-white/5 flex items-center justify-between">
                    <span>{t('Net Realized Profit')}:</span>
                    <b className="text-emerald-400 font-bold">{money(dashboard?.metrics.investments?.netRealizedProfit || 0)}</b>
                  </div>
                </div>

                {/* Pillar 4: Total Outstanding Dues */}
                <div className="glass-card p-5 border-l-4 border-l-amber-500 min-w-0 overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
                      <span>{t('Total Outstanding Dues')}</span>
                      <DollarSign size={18} className="text-amber-400 shrink-0" />
                    </div>
                    <p className="summary-card-value text-amber-400 mt-2">
                      {money(dashboard?.metrics.dues.total)}
                    </p>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-2 pt-2 border-t border-white/5 flex items-center justify-between">
                    <span>{t('Overdue Members')}:</span>
                    <b className="text-amber-400 font-bold">{dashboard?.alerts.overdueMembers || 0} {t('members')}</b>
                  </div>
                </div>
              </div>

              {/* EXECUTIVE SECTION B: Liquid Cash by Channel Breakdown (হাতে নগদ, ব্যাংক ও বিকাশ) */}
              <div className="pt-2">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                      <Wallet size={17} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block truncate">
                        {t('Cash in Hand')}
                      </span>
                      <p className="text-sm sm:text-base font-extrabold text-white truncate">
                        {money(dashboard?.custodyByChannel?.cashInHand || 0)}
                      </p>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
                      <Landmark size={17} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block truncate">
                        {t('Bank Balance')}
                      </span>
                      <p className="text-sm sm:text-base font-extrabold text-white truncate">
                        {money(dashboard?.custodyByChannel?.bankBalance || 0)}
                      </p>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-pink-500/10 border border-pink-500/20 flex items-center justify-center text-pink-400 shrink-0">
                      <CreditCard size={17} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block truncate">
                        {t('Mobile Banking (MFS)')}
                      </span>
                      <p className="text-sm sm:text-base font-extrabold text-white truncate">
                        {money(dashboard?.custodyByChannel?.mfsBalance || 0)}
                      </p>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/60 border border-white/5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                      <Layers size={17} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block truncate">
                        {t('Project Wallets')}
                      </span>
                      <p className="text-sm sm:text-base font-extrabold text-white truncate">
                        {money(dashboard?.custodyByChannel?.walletBalance || 0)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* EXECUTIVE SECTION C: Shares & Capital Structure Pulse */}
              <div className="p-3.5 rounded-xl bg-slate-950/40 border border-white/5 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-6 flex-wrap">
                  <div>
                    <span className="text-gray-400 text-[11px] block">{t('Total Active Shares')}:</span>
                    <b className="text-white font-extrabold text-sm">{dashboard?.shareMetrics?.totalActiveShares ?? 0} {t('Shares')}</b>
                  </div>
                  <div className="h-6 w-px bg-white/10 hidden sm:block" />
                  <div>
                    <span className="text-gray-400 text-[11px] block">{t('Expected Monthly Capital')}:</span>
                    <b className="text-blue-300 font-extrabold text-sm">{money(dashboard?.shareMetrics?.monthlyShareTarget ?? 0)}</b>
                  </div>
                  <div className="h-6 w-px bg-white/10 hidden sm:block" />
                  <div>
                    <span className="text-gray-400 text-[11px] block">{t('Advance Liability')}:</span>
                    <b className="text-purple-300 font-extrabold text-sm">{money(dashboard?.shareMetrics?.advanceLiability || 0)}</b>
                  </div>
                </div>

                {dashboard?.monthlyPulse && (
                  <div className="flex items-center gap-3 w-full sm:w-auto">
                    <div className="w-full sm:w-44">
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="text-gray-400">{t('Collection Recovery Rate')}:</span>
                        <b className="text-emerald-400 font-bold">{dashboard.monthlyPulse.recoveryRate}%</b>
                      </div>
                      <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden mt-1 border border-white/5">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-500"
                          style={{ width: `${Math.min(100, Math.max(dashboard.monthlyPulse.recoveryRate, 4))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 1. Primary Metric KPI Cards (Contributions & Payments Cards Design) */}
            <div className="order-1 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-3">
              {/* Card 1: Total Collections */}
              <button type="button" onClick={() => openReport('collection')} className="glass-card w-full p-5 text-left border-l-4 border-l-emerald-500 hover:border-emerald-500/50 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-400/70">
                <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase tracking-wider">
                  <span>{t('Total Collections')}</span>
                  <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <ReceiptText size={18} />
                  </div>
                </div>
                <p className="summary-card-value text-white mt-3 tracking-tight">
                  {money(dashboard?.metrics.collection.total)}
                </p>
                <div className="flex items-center justify-between text-[11px] text-gray-400 mt-3 pt-2.5 border-t border-white/5">
                  <span>{dashboard?.metrics.collection.count || 0} {t('total receipts')}</span>
                  <span className="text-emerald-400 font-semibold">
                    {t('Principal')}: {money(dashboard?.metrics.collection.principal)}
                  </span>
                </div>
                <MetricDelta metric={dashboard?.comparisons.collections} label="vs prior month" />
              </button>

              {/* Card 2: Investments profits */}
              <button
                type="button"
                onClick={() => navigate('/investments')}
                className="glass-card w-full p-5 text-left border-l-4 border-l-teal-500 hover:border-teal-500/50 transition-all focus:outline-none focus:ring-2 focus:ring-teal-400/70"
                aria-label={t('Investments profits')}
              >
                <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase tracking-wider">
                  <span className="text-teal-300 font-bold">{t('Investments profits')}</span>
                  <div className="p-2 rounded-xl bg-teal-500/10 text-teal-400 border border-teal-500/20">
                    <TrendingUp size={18} />
                  </div>
                </div>
                <p className="summary-card-value text-teal-300 mt-3 tracking-tight">
                  {money(
                    dashboard?.metrics.investments
                      ? (dashboard.metrics.investments.totalProfitRealized ?? dashboard.metrics.investments.netRealizedProfit ?? 0)
                      : 0
                  )}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-1.5 border-t border-white/5 pt-2.5 text-[10px] text-gray-400">
                  <span className="truncate">
                    {t('Matured')}: <b className="text-emerald-300 font-bold">{money(dashboard?.metrics.investments?.maturedProjectsProfit || 0)}</b>
                  </span>
                  <span className="truncate text-right">
                    {t('Reinvested')}: <b className="text-cyan-300 font-bold">{money(dashboard?.metrics.investments?.reinvestedProjectsProfit || 0)}</b>
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-gray-400 mt-2">
                  <span>
                    {dashboard?.metrics.investments?.maturedProjectsCount || 0} {t('matured')} · {dashboard?.metrics.investments?.totalProjectsCount || 0} {t('projects')}
                  </span>
                  <span className="text-teal-400 font-semibold flex items-center gap-0.5 hover:underline">
                    <span>{t('View Portfolio')}</span>
                    <ArrowUpRight size={12} />
                  </span>
                </div>
              </button>

              {/* Card 2: Operational Expenses */}
              <button type="button" onClick={() => openReport('expenses')} className="glass-card w-full p-5 text-left border-l-4 border-l-rose-500 hover:border-rose-500/50 transition-all focus:outline-none focus:ring-2 focus:ring-rose-400/70">
                <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase tracking-wider">
                  <span>{t('Operational Expenses')}</span>
                  <div className="p-2 rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20">
                    <WalletCards size={18} />
                  </div>
                </div>
                <p className="summary-card-value text-white mt-3 tracking-tight">
                  {money(dashboard?.metrics.expenses.total)}
                </p>
                <div className="flex items-center justify-between text-[11px] text-gray-400 mt-3 pt-2.5 border-t border-white/5">
                  <span>{dashboard?.metrics.expenses.count || 0} {t('expense records')}</span>
                  <span className="text-rose-400 font-semibold">{t('Society overheads')}</span>
                </div>
                <MetricDelta metric={dashboard?.comparisons.expenses} label="vs prior month" />
              </button>

              {/* Card 3: Custody Reserves */}
              <button type="button" onClick={() => openReport('custody')} className="glass-card w-full p-5 text-left border-l-4 border-l-blue-500 hover:border-blue-500/50 transition-all focus:outline-none focus:ring-2 focus:ring-blue-400/70">
                <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase tracking-wider">
                  <span>
                    {dashboard?.roleScope === 'ORGANIZATION'
                      ? t('Total Society Custody')
                      : t('My Custody Holdings')}
                  </span>
                  <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
                    <Landmark size={18} />
                  </div>
                </div>
                <p className="summary-card-value text-white mt-3 tracking-tight">
                  {money(dashboard?.metrics.custody)}
                </p>
                <div className="flex items-center justify-between text-[11px] text-gray-400 mt-3 pt-2.5 border-t border-white/5">
                  <span>{dashboard?.custodyByAccount.length || 0} {t('active accounts')}</span>
                  <span className="text-blue-400 font-semibold">{t('Verified balance')}</span>
                </div>
                <MetricDelta metric={dashboard?.comparisons.custody} label="vs last month" />
              </button>

              {/* Card 4: Membership / Portfolio */}
              <div className="glass-card p-5 border-l-4 border-l-purple-500 hover:border-purple-500/50 transition-all">
                <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase tracking-wider">
                  <span>
                    {dashboard?.roleScope === 'ORGANIZATION'
                      ? t('Active Members')
                      : t('Investment Scope')}
                  </span>
                  <div className="p-2 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
                    <Users size={18} />
                  </div>
                </div>
                <p className="summary-card-value text-white mt-3 tracking-tight">
                  {dashboard?.roleScope === 'ORGANIZATION'
                      ? `${dashboard?.metrics.activeMembers || 0}`
                      : isPrimary
                      ? `${dashboard?.metrics.investments?.activeProjectsCount || 0} ${t('Projects')}`
                      : t('Restricted')}
                </p>
                <div className="flex items-center justify-between text-[11px] text-gray-400 mt-3 pt-2.5 border-t border-white/5">
                  <span>
                    {dashboard?.roleScope === 'ORGANIZATION'
                      ? t('In good standing')
                      : isPrimary
                        ? `${t('Capital')}: ${money(dashboard?.metrics.investments?.totalCapitalInvested)}`
                        : t('Primary accountant only')}
                  </span>
                  <span className="text-purple-400 font-semibold">
                    {dashboard?.roleScope === 'ORGANIZATION' ? t('Enrolled') : t('Authorized')}
                  </span>
                </div>
              </div>

              {/* Card 5: Total Penalties Collected */}
              <button type="button" onClick={() => navigate('/payments')} className="glass-card w-full p-5 text-left border-l-4 border-l-orange-500 hover:border-orange-500/50 transition-all focus:outline-none focus:ring-2 focus:ring-orange-400/70" aria-label={t('Total Penalties Collected')}>
                <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase tracking-wider">
                  <span>{t('Total Penalties Collected')}</span>
                  <div className="p-2 rounded-xl bg-orange-500/10 text-orange-400 border border-orange-500/20">
                    <Clock size={18} />
                  </div>
                </div>
                <p className="summary-card-value text-white mt-3 tracking-tight">
                  {money(dashboard?.metrics.collection.penalty)}
                </p>
                <div className="flex items-center justify-between text-[11px] text-gray-400 mt-3 pt-2.5 border-t border-white/5">
                  <span>{dashboard?.metrics.collection.count || 0} {t('total receipts')}</span>
                  <span className="text-orange-400 font-semibold">{t('Late fee fines')}</span>
                </div>
              </button>
              {/* Card 6: Total Dues */}
              <button type="button" onClick={() => navigate('/dues')} className="glass-card w-full sm:col-span-2 p-5 sm:p-6 text-left border-l-4 border-l-amber-500 hover:border-amber-500/50 transition-all focus:outline-none focus:ring-2 focus:ring-amber-400/70" aria-label={t('View detailed dues list')}>
                <div className="flex items-center justify-between text-gray-400 text-xs sm:text-sm font-semibold uppercase tracking-wider">
                  <span>{t('Total Dues')}</span>
                  <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <DollarSign size={18} />
                  </div>
                </div>
                <p className="summary-card-value text-white mt-3 tracking-tight">
                  {money(dashboard?.metrics.dues.total)}
                </p>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 border-t border-white/5 pt-3 text-xs sm:text-sm text-gray-300">
                  <div className="rounded-lg bg-white/[0.03] px-3 py-2 border border-white/5">
                    <span className="text-gray-400 block text-xs">{t('Principal')}</span>
                    <b className="text-blue-300 font-bold">{money(dashboard?.metrics.dues.principal)}</b>
                  </div>
                  <div className="rounded-lg bg-white/[0.03] px-3 py-2 border border-white/5">
                    <span className="text-gray-400 block text-xs">{t('Penalty')}</span>
                    <b className="text-rose-300 font-bold">{money(dashboard?.metrics.dues.penalty)}</b>
                  </div>
                  <div className="rounded-lg bg-white/[0.03] px-3 py-2 border border-white/5">
                    <span className="text-gray-400 block text-xs">{t('Cash-out')}</span>
                    <b className="text-amber-300 font-bold">{money(dashboard?.metrics.dues.cashout)}</b>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-gray-400 mt-3">
                  <span>{dashboard?.metrics.dues.count || 0} {t('outstanding ledger months')}</span>
                  <span className="text-amber-400 font-semibold">{dashboard?.metrics.dues.cashoutMemberCount || 0} {t('cash-out cases')}</span>
                </div>
                <MetricDelta metric={dashboard?.comparisons.dues} label="vs prior month" inverse />
              </button>
            </div>

            <FinancialTrendChart trend={dashboard?.trend || []} onOpenReport={openReport} />

            <ProfitLossPieChartSection
              summary={dashboard?.profitLossSummary}
              fallbackProfit={dashboard?.metrics.investments?.totalProfitRealized || 0}
              fallbackLoss={dashboard?.metrics.investments?.totalLosses || 0}
              fallbackExpenses={dashboard?.metrics.expenses.total || 0}
              showInvestments={isPrimary}
              onOpenReport={openReport}
            />

            <DashboardAlerts alerts={dashboard?.alerts} onOpenReport={openReport} showInvestments={isPrimary} />

            <GoverningBodyStructureSection className="order-5" />

            {/* 3. Operational Focus: Top Overdue Members & Active Investment Projects */}
            <div className="order-3 grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8">
              {/* Left Widget: Top Overdue Members List (শীর্ষ বকেয়া সদস্য তালিকা) */}
              <div className="glass-card p-5 sm:p-6 space-y-4 flex flex-col justify-between border-l-4 border-l-amber-500/80">
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
                        <AlertTriangle size={16} />
                      </div>
                      <div>
                        <h2 className="text-sm font-bold text-white uppercase tracking-wider flex flex-wrap items-center gap-2">
                          <span>{t('Top Overdue Members')}</span>
                          <span className="inline-flex items-center justify-center text-center leading-tight text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            {dashboard?.alerts.overdueMembers || 0} {t('members')}
                          </span>
                        </h2>
                        <p className="text-xs text-gray-400">
                          {t('Member-specific outstanding obligations requiring follow-up.')}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate('/dues')}
                      className="inline-flex items-center gap-1 text-xs font-bold text-amber-400 hover:text-amber-300 transition-colors self-start sm:self-auto"
                    >
                      <span>{t('View All Dues')}</span>
                      <ArrowUpRight size={14} />
                    </button>
                  </div>

                  <div className="mt-4 space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                    {dashboard?.topDueMembers && dashboard.topDueMembers.length > 0 ? (
                      dashboard.topDueMembers.map((member, idx) => (
                        <div
                          key={member.id}
                          className="p-3 rounded-xl bg-slate-900/60 border border-white/5 hover:border-amber-500/30 transition-all flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="inline-flex items-center justify-center font-mono text-[11px] font-bold text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2 py-1 min-w-[36px] shrink-0">
                              #{idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-xs sm:text-sm text-white truncate">{member.name}</span>
                                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-white/5 text-gray-300 border border-white/10">
                                  {member.memberId}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-gray-400 mt-0.5">
                                <span className="text-amber-400/90 font-semibold">{member.overdueMonthsCount} {t('Months Overdue')}</span>
                                {member.phone && <span>· {member.phone}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <p className="text-xs sm:text-sm font-black text-rose-400">
                              {money(member.totalDue)}
                            </p>
                            <span className="text-[10px] text-gray-400 block">
                              {t('Principal')}: {money(member.principalDue)}
                            </span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="p-8 text-center text-xs text-gray-400 flex flex-col items-center justify-center gap-2">
                        <ShieldCheck size={24} className="text-emerald-400" />
                        <span className="font-bold text-emerald-400">{t('All Members Up to Date')}</span>
                        <span className="text-gray-500">{t('No active overdue members recorded.')}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-white/5 flex items-center justify-between text-[11px] text-gray-400">
                  <span>{t('Total Dues')}: <b className="text-white">{money(dashboard?.metrics.dues.total)}</b></span>
                  <span className="text-amber-400 font-semibold">{dashboard?.metrics.dues.count || 0} {t('outstanding ledger months')}</span>
                </div>
              </div>

              {/* Right Widget: Active Investment Projects Tracker (চলমান বিনিয়োগ প্রকল্প ও প্রগ্রেস) */}
              <div className="glass-card p-5 sm:p-6 space-y-4 flex flex-col justify-between border-l-4 border-l-indigo-500/80">
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shrink-0">
                        <TrendingUp size={16} />
                      </div>
                      <div>
                        <h2 className="text-sm font-bold text-white uppercase tracking-wider flex flex-wrap items-center gap-2">
                          <span>{t('Active Investment Projects Tracker')}</span>
                          <span className="inline-flex items-center justify-center text-center leading-tight text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                            {dashboard?.activeProjectsDetailed?.length || dashboard?.metrics.investments?.activeProjectsCount || 0} {t('Projects')}
                          </span>
                        </h2>
                        <p className="text-xs text-gray-400">
                          {t('Live projects progress, capital deployed, and returned profit.')}
                        </p>
                      </div>
                    </div>

                    {isPrimary && (
                      <button
                        type="button"
                        onClick={() => navigate('/investments')}
                        className="inline-flex items-center gap-1 text-xs font-bold text-indigo-400 hover:text-indigo-300 transition-colors self-start sm:self-auto"
                      >
                        <span>{t('Portfolio')}</span>
                        <ArrowUpRight size={14} />
                      </button>
                    )}
                  </div>

                  <div className="mt-4 space-y-3 max-h-[380px] overflow-y-auto pr-1">
                    {dashboard?.activeProjectsDetailed && dashboard.activeProjectsDetailed.length > 0 ? (
                      dashboard.activeProjectsDetailed.map((project) => (
                        <div
                          key={project.id}
                          className="p-3.5 rounded-xl bg-slate-900/60 border border-white/5 hover:border-indigo-500/30 transition-all space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-xs sm:text-sm text-white truncate">{project.name}</span>
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                                  {project.projectId}
                                </span>
                                {project.status === 'WITHDRAWAL_REQUESTED' && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                    {t('Full Withdrawal Requested')}: {money(project.withdrawalRequestedAmount || 256490)}
                                  </span>
                                )}
                                {Boolean(project.installmentCount && project.installmentCount > 0) && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                    🍽️ {project.installmentCount} {t('Batches Returned')} ({money(project.totalReturned || 0)})
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-gray-400 mt-0.5 truncate">
                                {t('Partner Entity')}: <span className="text-gray-300 font-medium">{project.partner}</span> · {project.category}
                              </p>
                            </div>

                            <div className="text-right shrink-0">
                              <p className="text-xs sm:text-sm font-black text-emerald-400">
                                +{money(project.profitEarned)}
                              </p>
                              <span className="text-[10px] text-gray-400 block">
                                {t('Profit Earned')}
                              </span>
                            </div>
                          </div>

                          {/* Progress Bar & Timeline */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-gray-400">
                                {t('Time Progress')}: <b className="text-white">{project.timeProgressPercent}%</b>
                              </span>
                              <span className="text-indigo-300 font-semibold">
                                {project.daysRemaining !== null
                                  ? project.daysRemaining > 0
                                    ? `${project.daysRemaining} ${t('Days Remaining')}`
                                    : t('Matured')
                                  : t('Active')}
                              </span>
                            </div>
                            <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden border border-white/5">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-emerald-400 transition-all duration-500"
                                style={{ width: `${Math.min(100, Math.max(project.timeProgressPercent, 5))}%` }}
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/5 text-gray-400 flex-wrap gap-2">
                            <span>{t('Funded')}: <b className="text-white">{money(project.totalFunded)}</b></span>
                            {project.remainingDue !== undefined && project.remainingDue > 0 && (
                              <span>{t('Remaining Due')}: <b className="text-amber-300 font-bold">{money(project.remainingDue)}</b></span>
                            )}
                            <span>{t('Expected ROI')}: <b className="text-cyan-400">{project.expectedAnnualRoiPercent}%</b></span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="p-8 text-center text-xs text-gray-400 flex flex-col items-center justify-center gap-2">
                        <TrendingUp size={24} className="text-indigo-400" />
                        <span className="font-bold text-indigo-300">{t('No Active Projects')}</span>
                        <span className="text-gray-500">{t('All investment projects are currently matured or closed.')}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-white/5 flex items-center justify-between text-[11px] text-gray-400">
                  <span>{t('Total Capital Invested')}: <b className="text-white">{money(dashboard?.metrics.investments?.totalCapitalInvested || 0)}</b></span>
                  <span className="text-emerald-400 font-semibold">{t('Net Profit')}: {money(dashboard?.metrics.investments?.netRealizedProfit || 0)}</span>
                </div>
              </div>
            </div>

            {/* 4. Middle Section: Recent System Activity & Custody Distribution */}
            <div className="order-4 grid grid-cols-1 lg:grid-cols-5 gap-6 sm:gap-8">
              {/* Recent System Activity Card */}
              <div className="glass-card p-5 sm:p-6 space-y-4 lg:col-span-3 order-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
                      <Activity size={16} />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                        {t('Recent System Activity')}
                      </h2>
                      <p className="text-xs text-gray-400">
                        {t('Immutable audit log trail across all society operations')}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-gray-400 bg-slate-900/60 border border-white/5 px-2.5 py-1 rounded-full self-start sm:self-auto">
                    {displayedActivity.length} {t('of')} {dashboard?.activityTotal || 0} {t('Logs')}
                  </span>
                </div>

                <div
                  onScroll={handleActivityScroll}
                  className="max-h-[420px] space-y-3 overflow-y-auto overscroll-contain pr-1.5 pt-1"
                  aria-label="Recent system activity. Scroll to load older records."
                >
                  {displayedActivity.length ? (
                    displayedActivity.map((item, index) => {
                      const serialNo = Math.max(1, (dashboard?.activityTotal || displayedActivity.length) - index);
                      return (
                      <div
                        key={item.id}
                        className="p-3.5 sm:p-4 rounded-xl bg-slate-900/60 border border-white/5 hover:border-white/10 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-start sm:items-center gap-3 min-w-0">
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span
                              className="inline-flex items-center justify-center font-mono text-[11px] font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 rounded-lg px-2 py-1 min-w-[54px]"
                              title={`Serial Number ${serialNo}`}
                            >
                              SL #{String(serialNo).padStart(2, '0')}
                            </span>
                            <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 mt-0.5 sm:mt-0">
                              <Activity size={16} />
                            </div>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs sm:text-sm font-bold text-white">
                                {formatActionName(item.action)}
                              </span>
                              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                                {item.entityName}
                              </span>
                            </div>
                            <p className="text-xs text-gray-400 mt-1 truncate">
                              {item.reason ? `${item.reason} · ` : ''}
                              <span className="text-gray-300 font-medium">{t('By')} {item.performedBy}</span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t border-white/5 sm:border-t-0">
                          <span className="text-[11px] font-medium text-gray-400 flex items-center gap-1">
                            <Clock size={12} className="text-gray-500" />
                            {formatTimeAgo(item.createdAt)}
                          </span>
                        </div>
                      </div>
                      );
                    })
                  ) : (
                    <Empty text={t('No recent activity logged for this scope.')} />
                  )}
                  {activityPage < (dashboard?.activityPagination.totalPages || 1) && (
                    <div className="flex min-h-12 items-center justify-center border-t border-white/5 pt-3 text-xs text-gray-400">
                      {loadingMoreActivity ? <><Loader2 size={15} className="mr-2 animate-spin text-blue-400" />{t('Loading older activity…')}</> : t('Scroll to load 10 older records')}
                    </div>
                  )}
                  {activityPage >= (dashboard?.activityPagination.totalPages || 1) && displayedActivity.length > 0 && (
                    <p className="py-2 text-center text-[11px] font-medium text-gray-500">{t('All')} {dashboard?.activityTotal || displayedActivity.length} {t('activity records loaded.')}</p>
                  )}
                </div>
              </div>

              {/* Custody Distribution Card */}
              <div className="glass-card p-5 sm:p-6 space-y-4 lg:col-span-2 order-1">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                      <Landmark size={16} />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                        {t('Custody Distribution')}
                      </h2>
                      <p className="text-xs text-gray-400">{t('Available balance by payment method')}</p>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 px-2.5 py-1 rounded-full self-start sm:self-auto">
                    {money(totalCustodySum)}
                  </span>
                </div>

                <div className="max-h-[420px] space-y-3 overflow-y-auto overscroll-contain pr-1.5 pt-1">
                  {dashboard?.roleScope === 'ORGANIZATION' && accountantCustody.length > 0 && (
                    <div className="grid grid-cols-1 gap-3">
                      {accountantCustody.map((accountant) => {
                        const isAssistant = accountant.accountantType === 'ASSISTANT';
                        return (
                          <div
                            key={accountant.name}
                            className={`glass-card p-5 border-l-4 ${
                              isAssistant ? 'border-l-blue-500' : 'border-l-purple-500'
                            } min-w-0 overflow-hidden`}
                          >
                            <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
                              <span className="truncate">{accountant.name}</span>
                              <ShieldCheck
                                size={18}
                                className={`${isAssistant ? 'text-blue-400' : 'text-purple-400'} shrink-0`}
                              />
                            </div>
                            <p
                              className={`summary-card-value mt-2 ${
                                isAssistant ? 'text-blue-400' : 'text-purple-400'
                              }`}
                            >
                              {money(accountant.balance)}
                            </p>
                            <span className="text-[11px] text-gray-500 mt-1 block">
                              {accountant.accountantType === 'PRIMARY'
                                ? t('Primary Accountant')
                                : isAssistant
                                ? t('Assistant Accountant')
                                : t('Custody holder')}
                              {' · '}
                              {accountant.accounts} {t('accounts')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {dashboard?.custodyByAccount.length ? (
                    dashboard.custodyByAccount.map((account) => {
                      const percent =
                        totalCustodySum > 0
                          ? (Math.max(0, account.balance) / totalCustodySum) * 100
                          : 0;

                      return (
                        <div
                          key={account.name}
                          className="p-3.5 sm:p-4 rounded-xl bg-slate-900/60 border border-white/5 hover:border-white/10 transition-all space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
                                <Wallet size={15} />
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs sm:text-sm font-bold text-white truncate">
                                  {account.name}
                                </p>
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-400/90">
                                  {account.channel}
                                </span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-xs sm:text-sm font-extrabold text-white">
                                {money(account.balance)}
                              </p>
                              <span className="text-[10px] font-bold text-blue-400">
                                {percent.toFixed(1)}% {t('of total')}
                              </span>
                            </div>
                          </div>

                          {/* Responsive Custom Gradient Progress Bar */}
                          <div className="w-full bg-slate-800/80 rounded-full h-2 overflow-hidden border border-white/5">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-blue-500 via-cyan-400 to-teal-400 transition-all duration-500"
                              style={{ width: `${Math.min(100, Math.max(percent, 2))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <Empty text={t('No active custody accounts in this view.')} />
                  )}
                </div>
              </div>
            </div>

            {/* 3. Investment Snapshot is shown before operational activity for authorized users. */}
            {isPrimary && dashboard?.metrics.investments && (
              <div className="order-3 glass-card p-5 sm:p-6 space-y-5 border-l-4 border-l-indigo-500 hover:border-indigo-500/50 transition-all">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                      <TrendingUp size={18} />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                        <span>{t('Investment Portfolio Snapshot')}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                          {t('Live Portfolio')}
                        </span>
                      </h2>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {t('Investment amount, active projects and received profit')}
                      </p>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-indigo-300">
                    <ShieldCheck size={13} />
                    {t('Admin & Primary Accountant')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="glass-card p-5 border-l-4 border-l-indigo-500 min-w-0 overflow-hidden flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
                        <span>{t('Capital Invested')}</span>
                        <DollarSign size={18} className="text-indigo-400 shrink-0" />
                      </div>
                      <p className="summary-card-value text-white mt-2">
                        {money(dashboard.metrics.investments.totalCapitalInvested)}
                      </p>
                    </div>
                    <span className="text-[11px] text-gray-500 mt-1 block">
                      {t('Total principal invested in projects')}
                    </span>
                  </div>

                  <div className="glass-card p-5 border-l-4 border-l-cyan-500 min-w-0 overflow-hidden flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
                        <span>{t('Active Projects')}</span>
                        <Layers size={18} className="text-cyan-400 shrink-0" />
                      </div>
                      <p className="summary-card-value text-cyan-400 mt-2">
                        {dashboard.metrics.investments.activeProjectsCount} {t('Projects')}
                      </p>
                    </div>
                    <span className="text-[11px] text-gray-500 mt-1 block">
                      {t('Projects currently running')}
                    </span>
                  </div>

                  <div className="glass-card p-5 border-l-4 border-l-emerald-500 min-w-0 overflow-hidden flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
                        <span>{t('Realized Net Profit')}</span>
                        <Sparkles size={18} className="text-emerald-400 shrink-0" />
                      </div>
                      <p className="summary-card-value text-emerald-400 mt-2">
                        {money(dashboard.metrics.investments.netRealizedProfit)}
                      </p>
                    </div>
                    <span className="text-[11px] text-gray-500 mt-1 block">
                      {t('Total profit returned to the society')}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        /* VIEW 2: REPORTS WORKSPACE TAB */
        <div className="space-y-6">
          {/* Report Sub-Tabs */}
          <div className="flex border-b border-white/10 gap-2 overflow-x-auto no-scrollbar pb-3">
            {(
              [
                'collection',
                'custody',
                ...(isPrimary ? ['investments'] : []),
                'expenses',
                'dues',
              ] as ReportType[]
            ).map((type) => (
              <button
                key={type}
                onClick={() => changeReport(type)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all whitespace-nowrap flex items-center gap-1.5 ${reportType === type
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25'
                    : 'text-gray-400 hover:text-white bg-slate-900/60 border border-white/5'
                  }`}
              >
                <span>{t(reportLabels[type])}</span>
              </button>
            ))}
          </div>

          {/* Search & Export Action Bar */}
          <div className="glass-card p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                className="form-input text-xs sm:text-sm pl-9 pr-3 py-2 w-full"
                placeholder={`${t('Search')} ${t(reportLabels[reportType])} ${t('records…')}`}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </div>
            <button
              onClick={exportCsv}
              className="btn btn-primary btn-sm flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-wider w-full sm:w-auto"
            >
              <Download size={15} />
              <span>{t('Export CSV')}</span>
            </button>
          </div>

          {/* Table Container */}
          {loading ? (
            <Loading />
          ) : (
            <div className="glass-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="w-16 text-center font-bold">{t('SL NO')}</th>
                      {columns.map((column) => (
                        <th key={column}>
                          <button
                            onClick={() => {
                              setSortBy(column);
                              setSortDirection(
                                sortBy === column && sortDirection === 'desc' ? 'asc' : 'desc'
                              );
                              setPage(1);
                            }}
                            className="inline-flex items-center gap-1.5 capitalize hover:text-white font-bold"
                          >
                            <span>{column.replace(/([A-Z])/g, ' $1')}</span>
                            {sortBy === column && (
                              <span className="text-blue-400 font-extrabold">
                                {sortDirection === 'asc' ? '↑' : '↓'}
                              </span>
                            )}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report?.rows.length ? (
                      report.rows.map((row, index) => {
                        const offset = report?.pagination
                          ? (report.pagination.page - 1) * report.pagination.limit + index
                          : index;
                        const serialNo =
                          sortDirection === 'desc' && report?.pagination
                            ? report.pagination.total - offset
                            : offset + 1;

                        return (
                          <tr key={index} className="hover:bg-white/[0.02] transition-colors">
                            <td className="text-center font-mono text-xs font-bold text-gray-400">
                              <span className="inline-block px-2 py-0.5 rounded bg-white/5 border border-white/5 text-gray-300">
                                {String(serialNo).padStart(2, '0')}
                              </span>
                            </td>
                            {columns.map((column) => {
                              const val = row[column];
                              const isMoneyField =
                                typeof val === 'number' &&
                                /(total|amount|principal|penalty|profit|outstanding|balance|paid|advance|due|funded)/i.test(
                                  column
                                );

                              return (
                                <td
                                  key={column}
                                  className="max-w-[240px] truncate text-xs sm:text-sm text-gray-300"
                                  title={String(val ?? '')}
                                >
                                  {isMoneyField ? (
                                    <span className="font-semibold text-white">{money(val)}</span>
                                  ) : (
                                    String(val ?? '—')
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={Math.max(columns.length + 1, 1)}>
                          <Empty text={t('No records match the current filters.')} />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Responsive Pagination Bar */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 border-t border-white/10 text-xs text-gray-400">
                <span>
                  {t('Showing')} {report?.rows.length || 0} {t('of')} {report?.pagination.total || 0} {t('total records')}
                  ({t('10 per page')})
                </span>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                    disabled={(report?.pagination.page || 1) <= 1}
                    className="p-1.5 rounded-lg border border-white/10 bg-slate-900/80 text-gray-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-all"
                  >
                    <ChevronLeft size={16} />
                  </button>

                  <span className="px-2 font-semibold text-white">
                    {t('Page')} {report?.pagination.page || 1} {t('of')} {report?.pagination.totalPages || 1}
                  </span>

                  <button
                    onClick={() => setPage((value) => Math.min(report?.pagination.totalPages || 1, value + 1))}
                    disabled={(report?.pagination.page || 1) >= (report?.pagination.totalPages || 1)}
                    className="p-1.5 rounded-lg border border-white/10 bg-slate-900/80 text-gray-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-all"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const Loading = () => {
  const { t } = usePreferences();
  return <div className="glass-card flex min-h-60 flex-col items-center justify-center text-sm text-gray-400 gap-3 p-8">
    <Loader2 size={24} className="animate-spin text-blue-400" />
    <span className="font-medium tracking-wide">{t('Loading real-time financial ledger data…')}</span>
  </div>;
};

const Empty: React.FC<{ text: string }> = ({ text }) => (
  <div className="p-8 text-center text-sm text-gray-400 flex flex-col items-center justify-center gap-2">
    <Activity size={20} className="text-gray-600" />
    <span>{text}</span>
  </div>
);

const MetricDelta: React.FC<{
  metric?: MetricComparison;
  label: string;
  inverse?: boolean;
}> = ({ metric, label, inverse = false }) => {
  const { t } = usePreferences();
  if (!metric || metric.percentage === null) return <p className="mt-2 text-[10px] font-medium text-gray-500">{t('No prior-month comparison')}</p>;
  const isPositive = metric.change > 0;
  const beneficial = inverse ? !isPositive : isPositive;
  const color = beneficial ? 'text-emerald-400' : metric.change === 0 ? 'text-gray-400' : 'text-rose-400';
  return (
    <p className={`mt-2 text-[10px] font-bold ${color}`}>
      {metric.change === 0 ? t('No change') : `${isPositive ? '↑' : '↓'} ${Math.abs(metric.percentage).toFixed(1)}%`} <span className="font-medium text-gray-500">{t(label)}</span>
    </p>
  );
};

const DashboardAlerts: React.FC<{
  alerts?: Dashboard['alerts'];
  onOpenReport: (type: ReportType) => void;
  showInvestments: boolean;
}> = ({ alerts, onOpenReport, showInvestments }) => {
  const { t } = usePreferences();
  if (!alerts) return null;
  const criticalDue = alerts.dueAging.find((item) => item.label === '90+ days');
  const hasAlerts = Boolean(criticalDue?.count || alerts.overdueMembers || alerts.lowCustodyAccounts.length || (showInvestments && alerts.investmentMaturities.length));

  return (
    <section className="order-2 glass-card p-5 sm:p-6" aria-labelledby="operational-alerts-title">
      <div className="flex flex-col gap-2 border-b border-white/10 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="operational-alerts-title" className="text-sm font-bold uppercase tracking-wider text-white">{t('Operational alerts')}</h2>
          <p className="mt-1 text-xs text-gray-400">{t('Items that need management attention, calculated from live ledgers and project records.')}</p>
        </div>
        <span className={`self-start rounded-full border px-2.5 py-1 text-[11px] font-bold ${hasAlerts ? 'border-amber-500/30 bg-amber-500/10 text-amber-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>
          {hasAlerts ? t('Attention needed') : t('All clear')}
        </span>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <button type="button" onClick={() => onOpenReport('dues')} className="glass-card w-full p-5 border-l-4 border-l-amber-500 min-w-0 overflow-hidden text-left hover:border-amber-500/50 transition-all focus:outline-none focus:ring-2 focus:ring-amber-400/70">
          <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
            <span>{t('Due aging')}</span>
            <Clock size={18} className="text-amber-400 shrink-0" />
          </div>
          <p className="summary-card-value text-amber-400 mt-2">{money(criticalDue?.total || 0)}</p>
          <span className="text-[11px] text-gray-500 mt-1 block">{criticalDue?.count || 0} {t('ledger months over 90 days')} · {alerts.overdueMembers} {t('affected members')}</span>
          <div className="mt-3 flex gap-1" aria-hidden="true">
            {alerts.dueAging.map((item) => <span key={item.label} className="h-1.5 flex-1 rounded-full bg-amber-400/30" style={{ opacity: item.total > 0 ? 1 : 0.25 }} />)}
          </div>
        </button>

        <button type="button" onClick={() => onOpenReport('custody')} className="glass-card w-full p-5 border-l-4 border-l-blue-500 min-w-0 overflow-hidden text-left hover:border-blue-500/50 transition-all focus:outline-none focus:ring-2 focus:ring-blue-400/70">
          <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
            <span>{t('Low custody balances')}</span>
            <Landmark size={18} className="text-blue-400 shrink-0" />
          </div>
          <p className="summary-card-value text-blue-400 mt-2">{alerts.lowCustodyAccounts.length}</p>
          <span className="text-[11px] text-gray-500 mt-1 block">{t('Accounts at or below')} {money(alerts.lowBalanceThreshold)}</span>
          <p className="mt-2 truncate text-xs font-semibold text-blue-400">{alerts.lowCustodyAccounts.length ? alerts.lowCustodyAccounts.map((account) => account.name).join(' · ') : t('No low-balance accounts')}</p>
        </button>

        {showInvestments && (
          <button type="button" onClick={() => onOpenReport('investments')} className="glass-card w-full p-5 border-l-4 border-l-indigo-500 min-w-0 overflow-hidden text-left hover:border-indigo-500/50 transition-all focus:outline-none focus:ring-2 focus:ring-indigo-400/70">
            <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
              <span>{t('Maturity reminders')}</span>
              <TrendingUp size={18} className="text-indigo-400 shrink-0" />
            </div>
            <p className="summary-card-value text-indigo-400 mt-2">{alerts.investmentMaturities.length}</p>
            <span className="text-[11px] text-gray-500 mt-1 block">{t('Active projects maturing within 30 days')}</span>
            <p className="mt-2 max-w-full truncate text-xs font-semibold text-indigo-400">{alerts.investmentMaturities.length ? alerts.investmentMaturities.map((project) => `${project.name} (${project.daysRemaining}${t(' days')})`).join(' · ') : t('No upcoming maturities')}</p>
          </button>
        )}
      </div>
    </section>
  );
};

const FinancialTrendChart: React.FC<{
  trend: Array<{ month: string; collections: number; expenses: number; dues: number }>;
  onOpenReport: (type: ReportType) => void;
}> = ({ trend, onOpenReport }) => {
  const { t, language } = usePreferences();
  // Reserve enough horizontal space for every month label instead of silently
  // dropping labels from long reporting windows.
  const width = Math.max(720, trend.length * 64);
  const height = 250;
  const padding = { top: 18, right: 16, bottom: 36, left: 14 };
  const values = trend.flatMap((item) => [item.collections, item.expenses, item.dues]);
  const maxValue = Math.max(1, ...values);
  const graphWidth = width - padding.left - padding.right;
  const graphHeight = height - padding.top - padding.bottom;
  const point = (value: number, index: number) => {
    const x = trend.length > 1 ? padding.left + (graphWidth * index) / (trend.length - 1) : width / 2;
    const y = padding.top + graphHeight - (Math.max(0, value) / maxValue) * graphHeight;
    return `${x},${y}`;
  };
  const line = (key: 'collections' | 'expenses' | 'dues') => trend.map((item, index) => point(item[key], index)).join(' ');
  const formatMonth = (month: string) => {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-BD', { month: 'short', year: trend.length > 6 ? '2-digit' : undefined }).format(new Date(year, monthNumber - 1, 1));
  };
  const totalCollections = trend.reduce((sum, item) => sum + item.collections, 0);
  const totalExpenses = trend.reduce((sum, item) => sum + item.expenses, 0);
  const hasData = values.some((value) => value > 0);

  return (
    <section className="order-2 glass-card p-5 sm:p-6" aria-labelledby="financial-trend-title">
      <div className="flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-cyan-500/20 bg-cyan-500/10 text-cyan-400">
            <TrendingUp size={16} />
          </div>
          <div>
            <h2 id="financial-trend-title" className="text-sm font-bold uppercase tracking-wider text-white">{t('Financial performance trend')}</h2>
            <p className="mt-0.5 text-xs text-gray-400">{t('Monthly collections, expenses, and outstanding dues from the reporting window.')}</p>
          </div>
        </div>
        <span className={`self-start rounded-full border px-2.5 py-1 text-[11px] font-bold ${totalCollections - totalExpenses >= 0 ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/25 bg-rose-500/10 text-rose-300'}`}>
          {t('Net cash flow')} {money(totalCollections - totalExpenses)}
        </span>
      </div>

      <div className="mt-5 overflow-x-auto pb-2" role="img" aria-label="Line chart of monthly collections, expenses, and outstanding dues">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto min-w-[720px]" style={{ width }} preserveAspectRatio="none">
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padding.top + graphHeight * ratio;
            return <line key={ratio} x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="rgba(148,163,184,0.16)" strokeDasharray="4 5" />;
          })}
          {trend.length > 0 && (
            <>
              <polyline points={line('collections')} fill="none" stroke="#34D399" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              <polyline points={line('expenses')} fill="none" stroke="#FB7185" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              <polyline points={line('dues')} fill="none" stroke="#FBBF24" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              {trend.map((item, index) => {
                const [collectionX, collectionY] = point(item.collections, index).split(',');
                const [expenseX, expenseY] = point(item.expenses, index).split(',');
                const [duesX, duesY] = point(item.dues, index).split(',');
                const x = Number(collectionX);
                return (
                  <g key={item.month}>
                    <circle cx={collectionX} cy={collectionY} r="4" fill="#34D399"><title>{`${formatMonth(item.month)} collections: ${money(item.collections)}`}</title></circle>
                    <circle cx={expenseX} cy={expenseY} r="4" fill="#FB7185"><title>{`${formatMonth(item.month)} expenses: ${money(item.expenses)}`}</title></circle>
                    <circle cx={duesX} cy={duesY} r="4" fill="#FBBF24"><title>{`${formatMonth(item.month)} dues: ${money(item.dues)}`}</title></circle>
                    <text x={x} y={height - 12} textAnchor="middle" fill="#94A3B8" fontSize="11">{formatMonth(item.month)}</text>
                  </g>
                );
              })}
            </>
          )}
        </svg>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 text-[11px] font-semibold text-gray-400">
        <button type="button" onClick={() => onOpenReport('collection')} className="inline-flex min-h-0 items-center gap-1.5 rounded-md border border-transparent px-2 py-1 transition-colors hover:border-emerald-400/30 hover:bg-emerald-500/15 hover:text-emerald-200 focus:outline-none focus:ring-2 focus:ring-emerald-400/70"><i className="h-2 w-2 rounded-full bg-emerald-400" />{t('Collections')}</button>
        <button type="button" onClick={() => onOpenReport('expenses')} className="inline-flex min-h-0 items-center gap-1.5 rounded-md border border-transparent px-2 py-1 transition-colors hover:border-rose-400/30 hover:bg-rose-500/15 hover:text-rose-200 focus:outline-none focus:ring-2 focus:ring-rose-400/70"><i className="h-2 w-2 rounded-full bg-rose-400" />{t('Expenses')}</button>
        <button type="button" onClick={() => onOpenReport('dues')} className="inline-flex min-h-0 items-center gap-1.5 rounded-md border border-transparent px-2 py-1 transition-colors hover:border-amber-400/30 hover:bg-amber-500/15 hover:text-amber-200 focus:outline-none focus:ring-2 focus:ring-amber-400/70"><i className="h-2 w-2 rounded-full bg-amber-400" />{t('Outstanding dues')}</button>
        {!hasData && <span className="text-gray-500">{t('No financial activity in this reporting window.')}</span>}
      </div>
    </section>
  );
};

const ProfitLossPieChartSection: React.FC<{
  summary?: ProfitLossSummary;
  fallbackProfit: number;
  fallbackLoss: number;
  fallbackExpenses: number;
  showInvestments: boolean;
  onOpenReport: (type: ReportType) => void;
}> = ({ summary, fallbackProfit, fallbackLoss, fallbackExpenses, showInvestments, onOpenReport }) => {
  const { t, language } = usePreferences();
  const [activeSliceKey, setActiveSliceKey] = useState<string | null>(null);

  const grossProfit = summary?.grossInvestmentProfit ?? fallbackProfit;
  const invLoss = summary?.investmentLoss ?? fallbackLoss;
  const opExpenses = summary?.operationalExpenses ?? fallbackExpenses;
  const netProfitOrLoss = summary?.netFoundationProfitOrLoss ?? (grossProfit - invLoss - opExpenses);
  const isProfit = netProfitOrLoss >= 0;
  const profitMarginPercent = summary?.profitMarginPercent ?? (grossProfit > 0 ? Math.round(((netProfitOrLoss / grossProfit) * 100) * 100) / 100 : (netProfitOrLoss < 0 ? -100 : 0));
  const expenseRatioPercent = summary?.expenseRatioPercent ?? (grossProfit > 0 ? Math.round(((opExpenses / grossProfit) * 100) * 100) / 100 : null);

  const slices = [
    ...(showInvestments
      ? [
          {
            key: 'profit',
            label: isProfit ? 'Net Profit' : 'Investment Profit',
            amount: isProfit ? Math.max(0, netProfitOrLoss) : Math.max(0, grossProfit),
            color: '#10B981',
            dotClass: 'bg-emerald-400',
            textClass: 'text-emerald-400',
            barClass: 'bg-emerald-500',
            reportType: 'investments' as ReportType,
          },
        ]
      : []),
    {
      key: 'expenses',
      label: 'Operational Expenses',
      amount: Math.max(0, opExpenses),
      color: '#F59E0B',
      dotClass: 'bg-amber-400',
      textClass: 'text-amber-400',
      barClass: 'bg-amber-500',
      reportType: 'expenses' as ReportType,
    },
    ...(showInvestments
      ? [
          {
            key: 'loss',
            label: 'Investment Losses',
            amount: Math.max(0, invLoss),
            color: '#EF4444',
            dotClass: 'bg-rose-400',
            textClass: 'text-rose-400',
            barClass: 'bg-rose-500',
            reportType: 'investments' as ReportType,
          },
        ]
      : []),
  ];

  const totalVolume = slices.reduce((sum, s) => sum + s.amount, 0);
  const radius = 84;
  const circumference = 2 * Math.PI * radius;

  let cumulativePercent = 0;
  const computedSlices = slices.map((slice) => {
    const sharePercent = totalVolume > 0 ? (slice.amount / totalVolume) * 100 : 0;
    const strokeLength = (sharePercent / 100) * circumference;
    const strokeDashoffset = -((cumulativePercent / 100) * circumference);
    cumulativePercent += sharePercent;
    return {
      ...slice,
      sharePercent,
      strokeLength,
      strokeDashoffset,
    };
  });

  const activeSlice = computedSlices.find((s) => s.key === activeSliceKey) || null;
  const activePeriods = (summary?.periodBreakdown || []).filter(
    (p) => p.investmentProfit > 0 || p.investmentLoss > 0 || p.expenses > 0
  );
  const displayedPeriods = activePeriods.slice(-6);

  const formatMonthLabel = (month: string) => {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-BD', {
      month: 'short',
      year: '2-digit',
    }).format(new Date(year, monthNumber - 1, 1));
  };

  return (
    <section className="order-2 glass-card p-5 sm:p-6 space-y-6" aria-labelledby="profit-loss-pie-title">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-indigo-500/25 bg-indigo-500/10 text-indigo-400">
            <PieChart size={16} />
          </div>
          <div>
            <h2 id="profit-loss-pie-title" className="text-sm font-bold uppercase tracking-wider text-white">
              {t('Profit & Loss Distribution (Investments vs Expenses)')}
            </h2>
            <p className="mt-0.5 text-xs text-gray-400">
              {t('Real-time P&L composition, operating margin, and period breakdown for the selected reporting window.')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          <span
            className={`rounded-full border px-3 py-1 text-[11px] font-bold ${
              isProfit
                ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/15 text-rose-300'
            }`}
          >
            {isProfit ? t('Net Profit') : t('Net Loss')}: {money(netProfitOrLoss)}
          </span>
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-gray-300">
            {t('Margin')}: {profitMarginPercent.toFixed(1)}%
          </span>
        </div>
      </div>

      {/* Main Content: Interactive SVG Donut Chart + Breakdown & Period Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left: Interactive SVG Donut Chart */}
        <div className="lg:col-span-5 flex flex-col items-center justify-center p-4 rounded-2xl bg-slate-900/50 border border-white/10">
          <div className="relative w-64 h-64 flex items-center justify-center" role="img" aria-label={t('Profit and loss pie chart')}>
            <svg viewBox="0 0 210 210" className="w-full h-full -rotate-90 transform">
              {/* Background Track Ring */}
              <circle
                cx="105"
                cy="105"
                r={radius}
                fill="transparent"
                stroke="rgba(148, 163, 184, 0.14)"
                strokeWidth="18"
              />
              {totalVolume > 0 &&
                computedSlices.map((slice) => {
                  if (slice.amount <= 0) return null;
                  const isActive = activeSliceKey === slice.key;
                  const isDimmed = activeSliceKey !== null && !isActive;
                  if (isDimmed) return null;
                  return (
                    <circle
                      key={slice.key}
                      cx="105"
                      cy="105"
                      r={radius}
                      fill="transparent"
                      stroke={slice.color}
                      strokeWidth={isActive ? 23 : 18}
                      strokeDasharray={`${slice.strokeLength} ${circumference}`}
                      strokeDashoffset={isActive ? 0 : slice.strokeDashoffset}
                      className="cursor-pointer transition-all duration-500"
                      style={{
                        filter: isActive ? `drop-shadow(0 0 8px ${slice.color}66)` : 'none',
                      }}
                      onMouseEnter={() => setActiveSliceKey(slice.key)}
                      onMouseLeave={() => setActiveSliceKey(null)}
                      onClick={() => setActiveSliceKey((prev) => (prev === slice.key ? null : slice.key))}
                    >
                      <title>{`${t(slice.label)}: ${money(slice.amount)} (${slice.sharePercent.toFixed(1)}%)`}</title>
                    </circle>
                  );
                })}
            </svg>

            {/* Center Donut Callout */}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-10">
              {activeSlice ? (
                <>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-300">
                    {t(activeSlice.label)}
                  </span>
                  <span className="text-base sm:text-lg font-black mt-0.5 font-mono text-white">
                    {money(activeSlice.amount)}
                  </span>
                  <span className={`text-xs font-bold mt-0.5 ${activeSlice.textClass}`}>
                    {activeSlice.sharePercent.toFixed(1)}%
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-300">
                    {totalVolume === 0
                      ? t('No P&L Activity')
                      : isProfit
                      ? t('Net Profit')
                      : t('Net Loss')}
                  </span>
                  <span
                    className={`text-base sm:text-lg font-black mt-0.5 font-mono ${
                      totalVolume === 0 ? 'text-gray-300' : 'text-white'
                    }`}
                  >
                    {money(netProfitOrLoss)}
                  </span>
                  <span
                    className={`text-[11px] font-bold mt-0.5 ${
                      totalVolume === 0 ? 'text-gray-400' : isProfit ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {profitMarginPercent.toFixed(1)}% {t('margin')}
                  </span>
                </>
              )}
            </div>
          </div>

          <p className="text-[11px] text-gray-400 text-center mt-2">
            {t('Hover or tap any segment to inspect exact share and value')}
          </p>
        </div>

        {/* Right: Interactive Legend Cards + Efficiency KPIs + Period Breakdown */}
        <div className="lg:col-span-7 space-y-4">
          {/* Interactive Legend Breakdown */}
          <div className="space-y-2.5">
            {computedSlices.map((slice) => {
              const isActive = activeSliceKey === slice.key;
              return (
                <div
                  key={slice.key}
                  onMouseEnter={() => setActiveSliceKey(slice.key)}
                  onMouseLeave={() => setActiveSliceKey(null)}
                  className={`p-3 rounded-xl border transition-all cursor-pointer ${
                    isActive
                      ? 'bg-white/10 border-white/25'
                      : 'bg-slate-900/40 border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-3 h-3 rounded-full shrink-0 ${slice.dotClass}`} />
                      <span className="text-xs sm:text-sm font-semibold text-white truncate">
                        {t(slice.label)}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className={`text-sm font-extrabold font-mono ${slice.textClass}`}>
                        {money(slice.amount)}
                      </span>
                      <span className="text-xs font-bold text-gray-300 bg-white/5 px-2 py-0.5 rounded-md min-w-[52px] text-right font-mono">
                        {slice.sharePercent.toFixed(1)}%
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenReport(slice.reportType);
                        }}
                        className="text-gray-400 hover:text-white p-1 rounded hover:bg-white/10"
                        title={t('View full report')}
                        aria-label={t('View full report')}
                      >
                        <ArrowUpRight size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 w-full rounded-full bg-white/5 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${slice.barClass}`}
                      style={{ width: `${Math.min(100, slice.sharePercent)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Operating Efficiency Strip */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-slate-900/40 border border-white/10">
              <p className="text-[11px] text-gray-400 font-semibold uppercase tracking-wider">
                {t('Net Profit Margin')}
              </p>
              <p className={`text-lg font-black mt-1 font-mono ${isProfit ? 'text-emerald-400' : 'text-rose-400'}`}>
                {profitMarginPercent.toFixed(1)}%
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-900/40 border border-white/10">
              <p className="text-[11px] text-gray-400 font-semibold uppercase tracking-wider">
                {t('Expense-to-Profit Ratio')}
              </p>
              <p className="text-lg font-black mt-1 font-mono text-amber-400">
                {expenseRatioPercent !== null ? `${expenseRatioPercent.toFixed(1)}%` : t('N/A')}
              </p>
            </div>
          </div>

          {/* Period-over-Period P&L Mini Breakdown */}
          {displayedPeriods.length > 0 && (
            <div className="table-container">
              <table className="data-table min-w-[480px]">
                <thead>
                  <tr>
                    <th>{t('Period')}</th>
                    <th className="text-right">{t('Inv. Profit')}</th>
                    <th className="text-right">{t('Expenses')}</th>
                    <th className="text-right">{t('Inv. Loss')}</th>
                    <th className="text-right">{t('Net P&L')}</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedPeriods.map((item) => (
                    <tr key={item.month}>
                      <td className="font-semibold text-white">{formatMonthLabel(item.month)}</td>
                      <td className="text-right font-mono text-emerald-400">{money(item.investmentProfit)}</td>
                      <td className="text-right font-mono text-amber-400">{money(item.expenses)}</td>
                      <td className="text-right font-mono text-rose-400">{money(item.investmentLoss)}</td>
                      <td className={`text-right font-mono font-bold ${item.netProfitOrLoss >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {money(item.netProfitOrLoss)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
