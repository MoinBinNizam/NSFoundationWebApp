import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { formatMoney as money } from '../utils/formatters';
import { TableScrollControls } from '../components/TableScrollControls';
import { ModuleHeader } from '../components/ModuleHeader';
import { ModuleGuide } from '../components/ModuleGuide';
import {
  ArrowRight,
  BanknoteArrowDown,
  CircleDollarSign,
  Eye,
  Landmark,
  RefreshCw,
  Repeat2,
  TrendingDown,
  TrendingUp,
  WalletCards,
  X,
} from 'lucide-react';

interface Wallet {
  _id: string;
  name: string;
  accountNumber?: string;
  derivedBalance: number;
  totalInflow: number;
  totalOutflow: number;
  totalProceedsReceived: number;
  totalReinvested: number;
  totalLiquidated: number;
  projectCount?: number;
  totalPrincipalInvested?: number;
  totalPrincipalReturned?: number;
  totalProfitRealized?: number;
  totalLossRealized?: number;
  activePrincipal?: number;
}

interface Project {
  _id: string;
  projectId: string;
  name: string;
  status: string;
  externalEntity?: string;
}

interface Account {
  _id: string;
  name: string;
  accountType: string;
  channel: string;
  derivedBalance: number;
}

interface Chain {
  _id: string;
  isDerived?: boolean;
  sourceProjectId?: { projectId: string; name: string; status: string } | null;
  destinationProjectId: { projectId: string; name: string; status: string; totalFunded?: number };
  walletAccountId: { name: string; channel: string };
  newAccountantCustodyAccountId?: { name: string; channel: string };
  reinvestedAmount: number;
  newAccountantFunds: number;
  totalCapitalToDestination: number;
  principalReturned?: number;
  actualProfit?: number;
  actualLoss?: number;
  remainingPrincipal?: number;
  date: string;
  notes?: string;
  approvedBy?: { name: string; email: string };
}

interface AuditEvent {
  id: string;
  date: string;
  eventType: 'RETURN_TO_WALLET' | 'WALLET_REINVESTMENT' | 'WALLET_LIQUIDATION' | 'WALLET_MOVEMENT' | 'AUDIT_LOG';
  walletName: string;
  projectLabel: string;
  amount: number;
  principal: number;
  profit: number;
  loss: number;
  performedBy: string;
  description: string;
}

interface Movement {
  _id: string;
  movementType: 'IN' | 'OUT';
  amount: number;
  sourceType: string;
  description?: string;
  date: string;
  performedBy?: { name: string };
}

interface Stats {
  totalWalletHoldings: number;
  totalReinvestedProceeds: number;
  totalLiquidatedToAccountants: number;
  activeReinvestmentChains: number;
  totalWallets: number;
  totalReinvestmentEvents: number;
  totalInvestedPrincipal?: number;
  totalAccountantFunded?: number;
  totalPrincipalReturned?: number;
  totalActivePrincipal?: number;
  totalProfitRealized?: number;
  totalLossRealized?: number;
  netRealizedProfit?: number;
  totalProjectsCount?: number;
  reinvestedProjectsCount?: number;
}

interface AccountantImpact {
  accountantName: string;
  accountantType: string;
  currentBalance: number;
  investedOut: number;
  returnsIn: number;
  liquidatedIn: number;
  netImpact: number;
  accountsCount: number;
}

interface AccountImpact {
  accountId: string;
  accountName: string;
  channel: string;
  accountantName: string;
  accountantType: string;
  currentBalance: number;
  investedOut: number;
  returnsIn: number;
  liquidatedIn: number;
  netImpact: number;
}

interface ProjectFlow {
  _id: string;
  projectId: string;
  name: string;
  status: string;
  externalEntity: string;
  totalFunded: number;
  accountantFundedAmount: number;
  walletReinvestedAmount: number;
  principalReturned: number;
  actualProfit: number;
  actualLoss: number;
  remainingPrincipal: number;
  fundings: Array<{ accountName: string; accountantName: string; accountType: string; channel: string; amount: number; date: string }>;
  returns: Array<{ accountName: string; accountantName: string; accountType: string; principalReturned: number; actualProfit: number; actualLoss: number; totalReturn: number; date: string }>;
}

interface AccountantImpactResponse {
  accountants: AccountantImpact[];
  accounts: AccountImpact[];
  projectFlows: ProjectFlow[];
}

const today = () => new Date().toISOString().slice(0, 10);

const sanitizeClientText = (value: string, maxLen = 500) =>
  value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/<[^>]*>/g, '').trim().slice(0, maxLen);

export const ReinvestmentsPage: React.FC = () => {
  const { user } = useAuth();
  const { t, language } = usePreferences();
  const canOperate =
    user?.role === 'ADMIN' ||
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'ACCOUNTANT' ||
    user?.role === 'INVESTMENT_MANAGER';
  const [tab, setTab] = useState<'wallets' | 'chains' | 'audit' | 'accountantFlow'>('wallets');
  const [stats, setStats] = useState<Stats | null>(null);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [chains, setChains] = useState<Chain[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [impactData, setImpactData] = useState<AccountantImpactResponse | null>(null);
  const auditTableRef = useRef<HTMLDivElement>(null);
  const projectFlowTableRef = useRef<HTMLDivElement>(null);
  const ledgerTableRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reinvestWallet, setReinvestWallet] = useState<Wallet | null>(null);
  const [liquidateWallet, setLiquidateWallet] = useState<Wallet | null>(null);
  const [ledgerWallet, setLedgerWallet] = useState<Wallet | null>(null);
  const [ledger, setLedger] = useState<Movement[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [reinvestForm, setReinvestForm] = useState({ sourceProjectId: '', destinationProjectId: '', amount: '', freshAmount: '', accountantAccountId: '', date: today(), notes: '' });
  const [liquidateForm, setLiquidateForm] = useState({ accountId: '', amount: '', date: today(), notes: '' });

  const formatDate = (value?: string) => {
    if (!value) return '—';
    try {
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return '—';
      return d.toLocaleDateString(language === 'bn' ? 'bn-BD' : 'en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return '—';
    }
  };

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [statsResult, walletsResult, projectsResult, accountsResult, chainsResult, auditResult, impactResult] = await Promise.all([
        apiRequest<Stats>('/reinvestments/stats'),
        apiRequest<Wallet[]>('/reinvestments/wallets'),
        apiRequest<Project[]>('/investments/projects'),
        apiRequest<Account[]>('/custody/accounts?isActive=true'),
        apiRequest<Chain[]>('/reinvestments/chains'),
        apiRequest<AuditEvent[]>('/reinvestments/audit?limit=120'),
        apiRequest<AccountantImpactResponse>('/reinvestments/accountant-impact'),
      ]);
      setStats(statsResult.data);
      setWallets(walletsResult.data);
      setProjects(projectsResult.data);
      setAccounts(accountsResult.data);
      setChains(chainsResult.data);
      setAuditEvents(auditResult.data || []);
      setImpactData(impactResult.data || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Unable to load project wallet data.'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!notice && !error) return;
    const timer = window.setTimeout(() => { setNotice(null); setError(null); }, 6000);
    return () => window.clearTimeout(timer);
  }, [notice, error]);

  const openReinvest = (wallet: Wallet) => {
    setReinvestWallet(wallet);
    setReinvestForm({ sourceProjectId: '', destinationProjectId: '', amount: String(wallet.derivedBalance || ''), freshAmount: '', accountantAccountId: '', date: today(), notes: '' });
  };

  const openLiquidate = (wallet: Wallet) => {
    setLiquidateWallet(wallet);
    setLiquidateForm({ accountId: '', amount: String(wallet.derivedBalance || ''), date: today(), notes: '' });
  };

  const openLedger = async (wallet: Wallet) => {
    setLedgerWallet(wallet);
    setLedger([]);
    try {
      setLedgerLoading(true);
      const result = await apiRequest<Movement[]>(`/reinvestments/wallets/${wallet._id}/ledger?limit=100`);
      setLedger(result.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load wallet ledger.');
    } finally {
      setLedgerLoading(false);
    }
  };

  const submitReinvestment = async (event: React.FormEvent) => {
    event.preventDefault();
    const walletAmount = Number(reinvestForm.amount);
    const freshAmount = Number(reinvestForm.freshAmount || 0);
    if (!reinvestWallet || !reinvestForm.sourceProjectId || !reinvestForm.destinationProjectId) {
      setError(t('Select the source and destination projects, then enter a wallet amount.'));
      return;
    }
    if (reinvestForm.sourceProjectId === reinvestForm.destinationProjectId) {
      setError(t('Source and destination projects must be different.'));
      return;
    }
    if (!Number.isFinite(walletAmount) || walletAmount <= 0 || walletAmount > reinvestWallet.derivedBalance) {
      setError(t('Amount must be greater than 0 and within available balance.'));
      return;
    }
    if (!Number.isFinite(freshAmount) || freshAmount < 0) {
      setError(t('Amount must be greater than 0 and within available balance.'));
      return;
    }
    if (freshAmount > 0) {
      if (!reinvestForm.accountantAccountId) {
        setError(t('Select an accountant custody account for the fresh top-up.'));
        return;
      }
      const acc = accountantAccounts.find((a) => a._id === reinvestForm.accountantAccountId);
      if (acc && freshAmount > acc.derivedBalance) {
        setError(t('Fresh top-up cannot exceed the selected custody account balance.'));
        return;
      }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reinvestForm.date)) {
      setError(t('Please enter a valid date.'));
      return;
    }
    try {
      setSaving(true);
      const result = await apiRequest('/reinvestments/execute', {
        method: 'POST',
        body: JSON.stringify({
          sourceProjectId: reinvestForm.sourceProjectId,
          destinationProjectId: reinvestForm.destinationProjectId,
          walletAccountId: reinvestWallet._id,
          reinvestedAmount: walletAmount,
          newAccountantFunds: freshAmount,
          newAccountantCustodyAccountId: reinvestForm.accountantAccountId || undefined,
          date: reinvestForm.date,
          notes: sanitizeClientText(reinvestForm.notes, 500),
        }),
      });
      setNotice(result.message || t('Reinvestment recorded successfully.'));
      setReinvestWallet(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Unable to execute reinvestment.'));
    } finally { setSaving(false); }
  };

  const submitLiquidation = async (event: React.FormEvent) => {
    event.preventDefault();
    const liqAmount = Number(liquidateForm.amount);
    if (!liquidateWallet || !liquidateForm.accountId) {
      setError(t('Select a destination accountant account and enter an amount.'));
      return;
    }
    if (!Number.isFinite(liqAmount) || liqAmount <= 0 || liqAmount > liquidateWallet.derivedBalance) {
      setError(t('Amount must be greater than 0 and within available balance.'));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(liquidateForm.date)) {
      setError(t('Please enter a valid date.'));
      return;
    }
    try {
      setSaving(true);
      const result = await apiRequest('/reinvestments/liquidate', {
        method: 'POST',
        body: JSON.stringify({
          walletAccountId: liquidateWallet._id,
          destinationAccountId: liquidateForm.accountId,
          amount: liqAmount,
          date: liquidateForm.date,
          notes: sanitizeClientText(liquidateForm.notes, 500),
        }),
      });
      setNotice(result.message || t('Wallet liquidation completed.'));
      setLiquidateWallet(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Unable to liquidate wallet funds.'));
    } finally { setSaving(false); }
  };

  const accountantAccounts = accounts.filter((account) => account.accountType === 'ACCOUNTANT_CUSTODY');
  const activeProjects = projects.filter((project) => !['CLOSED', 'DEFAULTED'].includes(project.status));
  const statCards: Array<{ label: string; value: number | undefined; subtext: string; icon: React.ElementType; color: string; borderClass: string; valueColor?: string }> = [
    {
      label: 'In organization wallets',
      value: stats?.totalWalletHoldings,
      subtext: `${stats?.totalWallets ?? wallets.length} ${t('external wallets')}`,
      icon: WalletCards,
      color: 'text-purple-400',
      borderClass: 'border-l-purple-500',
      valueColor: 'text-purple-400',
    },
    {
      label: 'Total Invested Principal',
      value: stats?.totalInvestedPrincipal,
      subtext: `${stats?.totalProjectsCount ?? projects.length} ${t('total projects')}`,
      icon: CircleDollarSign,
      color: 'text-emerald-400',
      borderClass: 'border-l-emerald-500',
      valueColor: 'text-emerald-400',
    },
    {
      label: 'Reinvested proceeds',
      value: stats?.totalReinvestedProceeds,
      subtext: `${stats?.activeReinvestmentChains ?? chains.length} ${t('capital chains')}`,
      icon: Repeat2,
      color: 'text-blue-400',
      borderClass: 'border-l-blue-500',
      valueColor: 'text-blue-400',
    },
    {
      label: 'Principal Returned',
      value: stats?.totalPrincipalReturned,
      subtext: `${t('Active Principal')}: ${money(stats?.totalActivePrincipal ?? 0)}`,
      icon: Landmark,
      color: 'text-cyan-400',
      borderClass: 'border-l-cyan-500',
      valueColor: 'text-white',
    },
    {
      label: 'Net Realized Profit',
      value: stats?.netRealizedProfit,
      subtext: `${t('Profit')}: ${money(stats?.totalProfitRealized ?? 0)} · ${t('Loss')}: ${money(stats?.totalLossRealized ?? 0)}`,
      icon: (stats?.netRealizedProfit ?? 0) >= 0 ? TrendingUp : TrendingDown,
      color: (stats?.netRealizedProfit ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400',
      borderClass: (stats?.netRealizedProfit ?? 0) >= 0 ? 'border-l-emerald-500' : 'border-l-rose-500',
      valueColor: (stats?.netRealizedProfit ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400',
    },
    {
      label: 'Liquidated to accountants',
      value: stats?.totalLiquidatedToAccountants,
      subtext: `${auditEvents.length} ${t('audit events')}`,
      icon: BanknoteArrowDown,
      color: 'text-amber-400',
      borderClass: 'border-l-amber-500',
      valueColor: 'text-amber-400',
    },
  ];

  return <div className="space-y-6">
    <ModuleGuide moduleKey="REINVESTMENTS" defaultOpen={false} />
    <ModuleHeader
      icon={<Repeat2 size={22} />}
      eyebrow={t('Reinvestment Operations')}
      title={t('Project Wallets & Reinvestment')}
      subtitle={t('Keep external partner proceeds separate, trace their lineage, and reinvest or liquidate them with a complete ledger trail.')}
      accentColor="emerald"
      actions={
        <button onClick={load} disabled={loading} className="btn-secondary inline-flex items-center justify-center gap-2">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          {t('Refresh')}
        </button>
      }
    />

    {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>}
    {notice && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}

    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {statCards.map(({ label, value, subtext, icon: Icon, color, borderClass, valueColor }) => (
        <div key={label} className={`glass-card p-5 border-l-4 ${borderClass} min-w-0 overflow-hidden`}>
          <div className="flex items-center justify-between text-gray-400 text-xs font-semibold uppercase">
            <span>{t(label)}</span>
            <Icon size={18} className={`shrink-0 ${color}`} />
          </div>
          <p className={`summary-card-value mt-2 ${valueColor || 'text-white'}`}>{money(Number(value ?? 0))}</p>
          <span className="text-[11px] text-gray-500 mt-1 block truncate" title={subtext}>{subtext}</span>
        </div>
      ))}
    </div>

    <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
      {([
        ['wallets', 'Organization Wallets'],
        ['chains', 'Reinvestment Chains'],
        ['audit', 'Reinvestment Audit'],
        ['accountantFlow', 'Accountant & Project Flow'],
      ] as const).map(([key, label]) => (
        <button
          key={key}
          onClick={() => setTab(key)}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition ${tab === key ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}
        >
          {t(label)}
        </button>
      ))}
    </div>

    {tab === 'wallets' && <div className="grid gap-4 lg:grid-cols-2">
      {loading ? <div className="col-span-full py-12 text-center text-sm text-gray-400">{t('Loading wallets…')}</div> : wallets.length === 0 ? <div className="col-span-full rounded-xl border border-dashed border-white/15 p-10 text-center text-sm text-gray-400">{t('No external wallet accounts exist yet. Record a project return to an external wallet, or create one from Accountant Custody.')}</div> : wallets.map((wallet) => <div key={wallet._id} className="glass-card p-5 min-w-0 overflow-hidden">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-semibold text-white">{wallet.name}</p>
            <p className="mt-1 text-xs text-gray-500">{wallet.accountNumber || t('External partner wallet')} · {wallet.projectCount ?? 0} {t('linked projects')}</p>
          </div>
          <div className="rounded-lg bg-violet-500/10 p-2 text-violet-300"><WalletCards size={20} /></div>
        </div>
        <p className="mt-4 summary-card-value text-white">{money(wallet.derivedBalance)}</p>
        <p className="mt-1 text-xs text-gray-500">{t('Live balance: ledger inflows less outflows')}</p>
        <div className="mt-4 grid grid-cols-3 gap-2 border-y border-white/10 py-3.5 text-center">
          <div><p className="text-[10px] uppercase text-gray-500">{t('Proceeds')}</p><p className="mt-1 text-sm font-semibold text-emerald-300">{money(wallet.totalProceedsReceived)}</p></div>
          <div><p className="text-[10px] uppercase text-gray-500">{t('Reinvested')}</p><p className="mt-1 text-sm font-semibold text-blue-300">{money(wallet.totalReinvested)}</p></div>
          <div><p className="text-[10px] uppercase text-gray-500">{t('Liquidated')}</p><p className="mt-1 text-sm font-semibold text-amber-300">{money(wallet.totalLiquidated)}</p></div>
        </div>
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center rounded-xl bg-white/[0.02] border border-white/5 p-2.5">
          <div><p className="text-[10px] text-gray-500">{t('Invested')}</p><p className="text-xs font-bold text-white">{money(wallet.totalPrincipalInvested ?? 0)}</p></div>
          <div><p className="text-[10px] text-gray-500">{t('Returned')}</p><p className="text-xs font-bold text-cyan-300">{money(wallet.totalPrincipalReturned ?? 0)}</p></div>
          <div><p className="text-[10px] text-gray-500">{t('Profit')}</p><p className="text-xs font-bold text-emerald-300">+{money(wallet.totalProfitRealized ?? 0)}</p></div>
          <div><p className="text-[10px] text-gray-500">{t('Loss')}</p><p className="text-xs font-bold text-rose-300">{money(wallet.totalLossRealized ?? 0)}</p></div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2.5 pt-1">
          <button onClick={() => openLedger(wallet)} className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"><Eye size={14} />{t('Ledger')}</button>
          {canOperate && <>
            <button onClick={() => openReinvest(wallet)} disabled={wallet.derivedBalance <= 0} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-100 shadow-sm transition-colors hover:bg-emerald-500/25 focus:outline-none focus:ring-2 focus:ring-emerald-400/40 disabled:cursor-not-allowed disabled:opacity-45"><Repeat2 size={14} />{t('Reinvest')}</button>
            <button onClick={() => openLiquidate(wallet)} disabled={wallet.derivedBalance <= 0} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-100 shadow-sm transition-colors hover:bg-amber-500/25 focus:outline-none focus:ring-2 focus:ring-amber-400/40 disabled:cursor-not-allowed disabled:opacity-45"><BanknoteArrowDown size={14} />{t('Liquidate')}</button>
          </>}
        </div>
      </div>)}
    </div>}

    {tab === 'chains' && <div className="glass-card overflow-hidden">
      <div className="border-b border-white/10 px-5 py-4 flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="font-semibold text-white">{t('Capital lineage')}</h3>
          <p className="mt-1 text-xs text-gray-400">{chains.length} {t('recorded reinvestment & wallet-funded project chains')}</p>
        </div>
      </div>
      <div className="divide-y divide-white/10">{loading ? <p className="p-8 text-center text-sm text-gray-400">{t('Loading…')}</p> : chains.length === 0 ? <p className="p-8 text-center text-sm text-gray-400">{t('No wallet reinvestment has been recorded yet.')}</p> : chains.map((chain) => <div key={chain._id} className="p-5 hover:bg-white/[0.02] transition-colors">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {chain.sourceProjectId ? (
              <span className="rounded bg-gray-800 px-2.5 py-1.5 font-medium text-gray-200">{chain.sourceProjectId.projectId} · {chain.sourceProjectId.name}</span>
            ) : (
              <span className="rounded bg-gray-800/80 px-2.5 py-1.5 text-xs font-medium text-gray-300">{t('Pooled Wallet Proceeds')}</span>
            )}
            <ArrowRight size={16} className="text-gray-500" />
            <span className="rounded bg-violet-500/10 px-2.5 py-1.5 text-violet-200 border border-violet-500/20">{chain.walletAccountId?.name}</span>
            <ArrowRight size={16} className="text-gray-500" />
            <span className="rounded bg-emerald-500/10 px-2.5 py-1.5 font-medium text-emerald-200 border border-emerald-500/20">{chain.destinationProjectId?.projectId} · {chain.destinationProjectId?.name}</span>
            {chain.destinationProjectId?.status && (
              <span className="badge badge-active text-[10px]">{chain.destinationProjectId.status}</span>
            )}
          </div>
          <div className="text-left lg:text-right">
            <p className="font-bold text-white">{money(chain.totalCapitalToDestination)}</p>
            <p className="text-xs text-gray-500">{formatDate(chain.date)}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-gray-400">
          <span>{t('Wallet proceeds')}: <b className="text-blue-300">{money(chain.reinvestedAmount)}</b></span>
          {chain.newAccountantFunds > 0 && <span>{t('Fresh top-up')}: <b className="text-white">{money(chain.newAccountantFunds)}</b>{chain.newAccountantCustodyAccountId?.name ? ` (${chain.newAccountantCustodyAccountId.name})` : ''}</span>}
          <span>{t('Principal Returned')}: <b className="text-cyan-300">{money(chain.principalReturned ?? 0)}</b></span>
          <span>{t('Profit')}: <b className="text-emerald-300">+{money(chain.actualProfit ?? 0)}</b></span>
          {(chain.actualLoss ?? 0) > 0 && <span>{t('Loss')}: <b className="text-rose-300">-{money(chain.actualLoss ?? 0)}</b></span>}
          <span>{t('Remaining Principal')}: <b className="text-amber-300">{money(chain.remainingPrincipal ?? 0)}</b></span>
        </div>
        {chain.notes && <p className="mt-2 text-xs text-gray-500">{chain.notes}</p>}
      </div>)}</div>
    </div>}

    {tab === 'audit' && <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-white">{t('Immutable reinvestment & return audit')}</h3>
          <p className="text-xs text-gray-400">{auditEvents.length} {t('recorded events across wallets, returns, and reinvestments')}</p>
        </div>
        <TableScrollControls containerRef={auditTableRef} />
      </div>
      <div ref={auditTableRef} className="table-container glass-card overflow-x-auto">
        <table className="data-table min-w-[980px]">
          <thead>
            <tr>
              <th className="w-16 text-center">{t('SL NO')}</th>
              <th>{t('Date')}</th>
              <th>{t('Event Type')}</th>
              <th>{t('Wallet / Source')}</th>
              <th>{t('Project')}</th>
              <th>{t('Principal')}</th>
              <th>{t('Profit / Loss')}</th>
              <th>{t('Total Amount')}</th>
              <th>{t('Performed By')}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={9} className="text-center py-8 text-gray-400">{t('Loading…')}</td></tr>
            ) : auditEvents.length === 0 ? (
              <tr><td colSpan={9} className="text-center py-8 text-gray-400">{t('No audit events recorded yet.')}</td></tr>
            ) : (
              auditEvents.map((ev, index) => (
                <tr key={ev.id}>
                  <td className="text-center font-mono text-xs font-semibold text-gray-400">{auditEvents.length - index}</td>
                  <td className="font-mono text-xs text-gray-300 whitespace-nowrap">{formatDate(ev.date)}</td>
                  <td>
                    <span className={`badge text-[10px] ${
                      ev.eventType === 'RETURN_TO_WALLET' ? 'badge-active' :
                      ev.eventType === 'WALLET_REINVESTMENT' ? 'badge-role' :
                      ev.eventType === 'WALLET_LIQUIDATION' ? 'badge-inactive' : 'badge-active'
                    }`}>
                      {t(ev.eventType.replace(/_/g, ' '))}
                    </span>
                  </td>
                  <td className="text-xs font-medium text-violet-300" data-localization-skip>{ev.walletName}</td>
                  <td>
                    <div className="text-xs font-semibold text-white" data-localization-skip>{ev.projectLabel}</div>
                    {ev.description && <div className="text-[11px] text-gray-400 truncate max-w-[240px]" title={ev.description}>{ev.description}</div>}
                  </td>
                  <td className="font-mono text-xs text-gray-200">{money(ev.principal)}</td>
                  <td className="font-mono text-xs">
                    {ev.profit > 0 && <span className="text-emerald-300">+{money(ev.profit)}</span>}
                    {ev.loss > 0 && <span className="text-rose-300 ml-1">-{money(ev.loss)}</span>}
                    {ev.profit === 0 && ev.loss === 0 && <span className="text-gray-500">—</span>}
                  </td>
                  <td className="font-mono text-xs font-bold text-white">{money(ev.amount)}</td>
                  <td className="text-xs text-gray-400" data-localization-skip>{ev.performedBy}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>}

    {tab === 'accountantFlow' && (
      <div className="space-y-6">
        <div className="space-y-3">
          <h3 className="text-sm sm:text-base font-bold text-white">{t('Accountant Custody Impact')}</h3>
          <div className="grid gap-4 lg:grid-cols-2">
            {(impactData?.accountants || []).map((acc) => (
              <div key={acc.accountantName} className="glass-card p-5 min-w-0 overflow-hidden space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-white text-base" data-localization-skip>{acc.accountantName}</p>
                    <p className="text-xs text-gray-400">{acc.accountantType === 'PRIMARY' ? t('Primary Accountant') : t('Assistant Accountant')} · {acc.accountsCount} {t('accounts')}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-gray-400 uppercase">{t('Current Custody Balance')}</p>
                    <p className="summary-card-value text-white">{money(acc.currentBalance)}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl bg-white/[0.02] border border-white/10 p-3 text-center">
                  <div>
                    <p className="text-[10px] text-gray-400">{t('Invested Out')}</p>
                    <p className="text-xs font-bold text-rose-300 mt-1">-{money(acc.investedOut)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-gray-400">{t('Returns In')}</p>
                    <p className="text-xs font-bold text-emerald-300 mt-1">+{money(acc.returnsIn)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-gray-400">{t('Liquidated In')}</p>
                    <p className="text-xs font-bold text-cyan-300 mt-1">+{money(acc.liquidatedIn)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-gray-400">{t('Net Impact')}</p>
                    <p className={`text-xs font-bold mt-1 ${acc.netImpact >= 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {acc.netImpact >= 0 ? '+' : ''}{money(acc.netImpact)}
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5 border-t border-white/10 pt-3">
                  {(impactData?.accounts || []).filter((a) => a.accountantName === acc.accountantName).map((a) => (
                    <div key={a.accountId} className="flex items-center justify-between text-xs gap-2">
                      <span className="text-gray-300 truncate" data-localization-skip>{a.accountName} ({a.channel})</span>
                      <span className="font-mono font-semibold text-white shrink-0">{money(a.currentBalance)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">{t('Project & Accountant Flow')}</h3>
              <p className="text-xs text-gray-400">{(impactData?.projectFlows || []).length} {t('total projects')}</p>
            </div>
            <TableScrollControls containerRef={projectFlowTableRef} />
          </div>
          <div ref={projectFlowTableRef} className="table-container glass-card overflow-x-auto">
            <table className="data-table min-w-[1080px]">
              <thead>
                <tr>
                  <th className="w-16 text-center">{t('SL NO')}</th>
                  <th>{t('Project')}</th>
                  <th>{t('Invested By (Accountant)')}</th>
                  <th>{t('Wallet Reinvested')}</th>
                  <th>{t('Total Capital')}</th>
                  <th>{t('Principal Returned')}</th>
                  <th>{t('Profit / Loss')}</th>
                  <th>{t('Remaining Principal')}</th>
                  <th>{t('Returned To (Accountant / Wallet)')}</th>
                </tr>
              </thead>
              <tbody>
                {(impactData?.projectFlows || []).map((pf, index) => (
                  <tr key={pf._id}>
                    <td className="text-center font-mono text-xs font-semibold text-gray-400">
                      {(impactData?.projectFlows?.length || 0) - index}
                    </td>
                    <td>
                      <div className="text-xs font-bold text-white" data-localization-skip>{pf.projectId} · {pf.name}</div>
                      <span className="badge badge-active text-[10px] mt-1">{pf.status}</span>
                    </td>
                    <td className="text-xs">
                      {pf.fundings.length === 0 ? (
                        <span className="text-gray-400">{pf.accountantFundedAmount > 0 ? money(pf.accountantFundedAmount) : '—'}</span>
                      ) : (
                        <div className="space-y-1">
                          {pf.fundings.map((f, i) => (
                            <div key={i} className="text-[11px]">
                              <span className="font-semibold text-blue-300" data-localization-skip>{f.accountantName}</span>
                              <span className="text-gray-400"> ({f.accountName}): </span>
                              <span className="font-mono text-white">{money(f.amount)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="font-mono text-xs text-violet-300">{money(pf.walletReinvestedAmount)}</td>
                    <td className="font-mono text-xs font-bold text-white">{money(pf.totalFunded)}</td>
                    <td className="font-mono text-xs text-cyan-300">{money(pf.principalReturned)}</td>
                    <td className="font-mono text-xs">
                      {pf.actualProfit > 0 && <span className="text-emerald-300">+{money(pf.actualProfit)}</span>}
                      {pf.actualLoss > 0 && <span className="text-rose-300 ml-1">-{money(pf.actualLoss)}</span>}
                      {pf.actualProfit === 0 && pf.actualLoss === 0 && <span className="text-gray-500">—</span>}
                    </td>
                    <td className="font-mono text-xs text-amber-300">{money(pf.remainingPrincipal)}</td>
                    <td className="text-xs">
                      {pf.returns.length === 0 ? (
                        <span className="text-gray-500">—</span>
                      ) : (
                        <div className="space-y-1">
                          {pf.returns.map((r, i) => (
                            <div key={i} className="text-[11px]">
                              <span className="font-semibold text-emerald-300" data-localization-skip>{r.accountName}</span>
                              <span className="font-mono text-white"> ({money(r.totalReturn)})</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    )}

    {reinvestWallet && (
      <Modal title={`${t('Reinvest from')} ${reinvestWallet.name}`} onClose={() => setReinvestWallet(null)}>
        <form onSubmit={submitReinvestment} className="space-y-4">
          <div className="rounded-xl border border-violet-400/25 bg-violet-500/10 px-4 py-3 text-xs text-violet-100 flex items-center justify-between gap-2">
            <span>{t('Current balance')}:</span>
            <b className="font-mono text-sm text-white">{money(reinvestWallet.derivedBalance)}</b>
          </div>
          <Select label={t('Source matured project')} selectLabel={t('Select…')} value={reinvestForm.sourceProjectId} onChange={(value) => setReinvestForm({ ...reinvestForm, sourceProjectId: value })} options={projects.map((project) => [project._id, `${project.projectId} — ${project.name}`])} />
          <Select label={t('Destination project')} selectLabel={t('Select…')} value={reinvestForm.destinationProjectId} onChange={(value) => setReinvestForm({ ...reinvestForm, destinationProjectId: value })} options={activeProjects.map((project) => [project._id, `${project.projectId} — ${project.name}`])} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label={t('Wallet amount')} type="number" min="0.01" max={reinvestWallet.derivedBalance} value={reinvestForm.amount} onChange={(value) => setReinvestForm({ ...reinvestForm, amount: value })} />
            <Input label={t('Fresh accountant top-up (optional)')} type="number" min="0" value={reinvestForm.freshAmount} onChange={(value) => setReinvestForm({ ...reinvestForm, freshAmount: value })} />
          </div>
          {Number(reinvestForm.freshAmount) > 0 && (
            <Select label={t('Top-up custody account')} selectLabel={t('Select…')} value={reinvestForm.accountantAccountId} onChange={(value) => setReinvestForm({ ...reinvestForm, accountantAccountId: value })} options={accountantAccounts.map((account) => [account._id, `${account.name} (${money(account.derivedBalance)})`])} />
          )}
          <Input label={t('Date')} type="date" value={reinvestForm.date} onChange={(value) => setReinvestForm({ ...reinvestForm, date: value })} />
          <TextArea label={t('Notes')} value={reinvestForm.notes} onChange={(value) => setReinvestForm({ ...reinvestForm, notes: value })} />
          <div className="flex justify-end gap-3 pt-2 border-t border-white/10">
            <button type="button" onClick={() => setReinvestWallet(null)} className="btn btn-secondary">{t('Cancel')}</button>
            <Submit saving={saving} label={t('Record reinvestment')} savingLabel={t('Saving…')} />
          </div>
        </form>
      </Modal>
    )}
    {liquidateWallet && (
      <Modal title={`${t('Liquidate')} — ${liquidateWallet.name}`} onClose={() => setLiquidateWallet(null)}>
        <form onSubmit={submitLiquidation} className="space-y-4">
          <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span>{t('Current balance')}:</span>
              <b className="font-mono text-sm text-white">{money(liquidateWallet.derivedBalance)}</b>
            </div>
            <p className="text-[11px] text-amber-200/80">{t('This creates a linked OUT movement from the external wallet and IN movement to accountant custody. It is not income.')}</p>
          </div>
          <Select label={t('Destination accountant custody')} selectLabel={t('Select…')} value={liquidateForm.accountId} onChange={(value) => setLiquidateForm({ ...liquidateForm, accountId: value })} options={accountantAccounts.map((account) => [account._id, `${account.name} (${money(account.derivedBalance)})`])} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label={t('Amount')} type="number" min="0.01" max={liquidateWallet.derivedBalance} value={liquidateForm.amount} onChange={(value) => setLiquidateForm({ ...liquidateForm, amount: value })} />
            <Input label={t('Date')} type="date" value={liquidateForm.date} onChange={(value) => setLiquidateForm({ ...liquidateForm, date: value })} />
          </div>
          <TextArea label={t('Purpose / notes')} value={liquidateForm.notes} onChange={(value) => setLiquidateForm({ ...liquidateForm, notes: value })} />
          <div className="flex justify-end gap-3 pt-2 border-t border-white/10">
            <button type="button" onClick={() => setLiquidateWallet(null)} className="btn btn-secondary">{t('Cancel')}</button>
            <Submit saving={saving} label={t('Liquidate to accountant custody')} savingLabel={t('Saving…')} />
          </div>
        </form>
      </Modal>
    )}
    {ledgerWallet && (
      <Modal title={`${ledgerWallet.name} — ${t('Ledger')}`} onClose={() => setLedgerWallet(null)} wide>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm">
            <div className="text-gray-300">
              {t('Current balance')}: <b className="font-mono text-white ml-1">{money(ledgerWallet.derivedBalance)}</b>
              <span className="text-xs text-gray-400 ml-3">({ledger.length} {t('records')})</span>
            </div>
            <TableScrollControls containerRef={ledgerTableRef} />
          </div>
          <div ref={ledgerTableRef} className="table-container glass-card max-h-[55vh] overflow-auto">
            {ledgerLoading ? (
              <p className="p-8 text-center text-sm text-gray-400">{t('Loading ledger…')}</p>
            ) : ledger.length === 0 ? (
              <p className="p-8 text-center text-sm text-gray-400">{t('No movements recorded.')}</p>
            ) : (
              <table className="data-table min-w-[700px]">
                <thead>
                  <tr>
                    <th className="w-16 text-center">{t('SL NO')}</th>
                    <th>{t('Date')}</th>
                    <th>{t('Type')}</th>
                    <th>{t('Amount')}</th>
                    <th>{t('Source')}</th>
                    <th>{t('Description')}</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.map((movement, index) => (
                    <tr key={movement._id}>
                      <td className="text-center font-mono text-xs font-semibold text-gray-400">{ledger.length - index}</td>
                      <td className="font-mono text-xs text-gray-300 whitespace-nowrap">{formatDate(movement.date)}</td>
                      <td>
                        <span className={`badge text-[10px] ${movement.movementType === 'IN' ? 'badge-active' : 'badge-dropped'}`}>
                          {movement.movementType}
                        </span>
                      </td>
                      <td className="font-mono font-semibold text-white whitespace-nowrap">{money(movement.amount)}</td>
                      <td className="text-xs text-gray-300">{t(movement.sourceType.replace(/_/g, ' '))}</td>
                      <td className="text-xs text-gray-400">{movement.description || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="flex justify-end pt-2 border-t border-white/10">
            <button type="button" onClick={() => setLedgerWallet(null)} className="btn btn-secondary">{t('Close')}</button>
          </div>
        </div>
      </Modal>
    )}
  </div>;
};

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }> = ({ title, onClose, children, wide }) => (
  <div className="modal-overlay" onClick={onClose}>
    <div className={`modal-content ${wide ? '!max-w-4xl' : 'max-w-lg'} p-0 overflow-hidden`} onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4 sm:px-6">
        <h3 className="text-base sm:text-lg font-bold text-white truncate" data-localization-skip>{title}</h3>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-gray-400 hover:bg-white/10 hover:text-white shrink-0" aria-label="Close"><X size={19} /></button>
      </div>
      <div className="p-5 sm:p-6 overflow-y-auto max-h-[calc(90dvh-72px)]">{children}</div>
    </div>
  </div>
);
const Select: React.FC<{ label: string; selectLabel: string; value: string; onChange: (value: string) => void; options: Array<[string, string]> }> = ({ label, selectLabel, value, onChange, options }) => <label className="block"><span className="mb-1.5 block text-xs font-semibold text-gray-300">{label}</span><select required value={value} onChange={(event) => onChange(event.target.value)} className="form-select w-full"><option value="">{selectLabel}</option>{options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>;
const Input: React.FC<{ label: string; type: string; value: string; onChange: (value: string) => void; min?: string | number; max?: string | number }> = ({ label, type, value, onChange, min, max }) => <label className="block"><span className="mb-1.5 block text-xs font-semibold text-gray-300">{label}</span><input required={type !== 'number' || min !== 0} type={type} step={type === 'number' ? '0.01' : undefined} min={min} max={max} value={value} onChange={(event) => onChange(event.target.value)} className="form-input w-full" /></label>;
const TextArea: React.FC<{ label: string; value: string; onChange: (value: string) => void }> = ({ label, value, onChange }) => <label className="block"><span className="mb-1.5 block text-xs font-semibold text-gray-300">{label}</span><textarea maxLength={500} value={value} onChange={(event) => onChange(event.target.value)} rows={3} className="form-input w-full resize-y" /></label>;
const Submit: React.FC<{ saving: boolean; label: string; savingLabel: string }> = ({ saving, label, savingLabel }) => <button disabled={saving} type="submit" className="btn btn-primary flex items-center justify-center gap-2">{saving && <RefreshCw size={16} className="animate-spin" />}{saving ? savingLabel : label}</button>;
