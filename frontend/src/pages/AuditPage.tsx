import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModuleHeader } from '../components/ModuleHeader';
import { ModuleGuide } from '../components/ModuleGuide';
import {
  ShieldCheck,
  RefreshCw,
  Search,
  Eye,
  Clock,
  User as UserIcon,
  Globe,
  FileText,
  Layers,
  X,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { usePreferences } from '../context/PreferencesContext';
import { TableScrollControls } from '../components/TableScrollControls';

type AuditItem = {
  _id: string;
  action: string;
  entityName: string;
  reason?: string;
  createdAt: string;
  performedBy?: { name?: string; email?: string; role?: string };
  beforeState?: unknown;
  afterState?: unknown;
  ipAddress?: string;
  userAgent?: string;
};

type Integrity = {
  passed: boolean;
  checkedAt: string;
  custody: { checked: number; variances: unknown[] };
  payments: { checked: number; variances: unknown[] };
  memberYearAccounts: { checked: number; variances: unknown[] };
};

const getActionBadgeClass = (action: string): string => {
  const upper = action.toUpperCase();
  if (upper.includes('DELETE') || upper.includes('PURGE') || upper.includes('VOID') || upper.includes('FAIL') || upper.includes('REVOKE')) {
    return 'badge badge-dropped';
  }
  if (upper.includes('UPDATE') || upper.includes('EDIT') || upper.includes('DEACTIVATE') || upper.includes('WAIVE')) {
    return 'badge badge-inactive';
  }
  if (upper.includes('CREATE') || upper.includes('APPROVE') || upper.includes('SYNC') || upper.includes('PASS') || upper.includes('POST')) {
    return 'badge badge-active';
  }
  return 'badge badge-role';
};

export const AuditPage: React.FC = () => {
  const { t, formatDate } = usePreferences();
  const [items, setItems] = useState<AuditItem[]>([]);
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalEvents, setTotalEvents] = useState(0);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [integrity, setIntegrity] = useState<Integrity | null>(null);
  const [selected, setSelected] = useState<AuditItem | null>(null);
  const tableContainerRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(
    async (targetPage: number = 1, append: boolean = false) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const params = new URLSearchParams({ page: String(targetPage), limit: '50' });
        if (entityFilter !== 'ALL') params.set('entityName', entityFilter);
        if (search.trim()) params.set('search', search.trim());

        const response = await apiRequest<{
          items: AuditItem[];
          pagination?: { page: number; limit: number; total: number; totalPages: number };
        }>(`/audit?${params.toString()}`);

        const nextItems = response.data.items || [];
        setItems((prev) => (append ? [...prev, ...nextItems] : nextItems));
        setPage(response.data.pagination?.page ?? targetPage);
        setTotalPages(response.data.pagination?.totalPages ?? 1);
        setTotalEvents(response.data.pagination?.total ?? nextItems.length);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('Unable to load the audit log.'));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [entityFilter, search, t]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void load(1, false);
    }, 200);
    return () => clearTimeout(timer);
  }, [load]);

  const handleLoadMore = () => {
    if (loading || loadingMore || page >= totalPages) return;
    void load(page + 1, true);
  };

  const handleTableScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 60) {
      handleLoadMore();
    }
  };

  const verify = async () => {
    setRunning(true);
    setError('');
    try {
      const response = await apiRequest<Integrity>('/audit/verify-integrity', { method: 'POST' });
      setIntegrity(response.data);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Integrity check failed.'));
    } finally {
      setRunning(false);
    }
  };

  const entityOptions = useMemo(() => {
    const unique = Array.from(new Set(items.map((item) => item.entityName).filter(Boolean)));
    return unique.sort();
  }, [items]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (entityFilter !== 'ALL' && item.entityName !== entityFilter) return false;
      if (!q) return true;
      return `${item.action} ${item.entityName} ${item.reason || ''} ${item.performedBy?.name || ''} ${item.performedBy?.role || ''} ${item.ipAddress || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [items, search, entityFilter]);

  return (
    <div className="space-y-6 max-w-7xl pb-10">
      <ModuleGuide moduleKey="AUDIT" defaultOpen={false} />
      {/* Header */}
      <ModuleHeader
        icon={<ShieldCheck size={22} />}
        eyebrow={t('Administrator workspace')}
        title={t('Audit & Security Log')}
        subtitle={t('Append-only operational evidence and read-only financial integrity checks.')}
        accentColor="blue"
        actions={
          <button className="btn btn-primary shrink-0" onClick={verify} disabled={running}>
            <ShieldCheck size={16} />
            <span>{running ? t('Running integrity check…') : t('Run System Integrity Audit')}</span>
          </button>
        }
      />

      {error && <div className="alert alert-error">{error}</div>}

      {/* Integrity Audit Result Banner */}
      {integrity && (
        <section
          className={`glass-card p-5 border ${
            integrity.passed ? 'border-emerald-500/30' : 'border-amber-500/40'
          }`}
        >
          <div className="flex items-start gap-3">
            <ShieldCheck
              className={`shrink-0 mt-0.5 ${integrity.passed ? 'text-emerald-400' : 'text-amber-400'}`}
            />
            <div className="min-w-0">
              <h2 className="font-bold text-white">
                {integrity.passed ? t('Integrity checks passed') : t('Integrity variances found')}
              </h2>
              <p className="text-sm text-gray-400 mt-0.5">
                {t('Checked')}{' '}
                {formatDate(integrity.checkedAt, {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                .{' '}
                {t('Custody:')} {integrity.custody.variances.length}/{integrity.custody.checked};{' '}
                {t('allocations:')} {integrity.payments.variances.length}/{integrity.payments.checked};{' '}
                {t('share finalization:')} {integrity.memberYearAccounts.variances.length}/
                {integrity.memberYearAccounts.checked} {t('variances.')}
              </p>
            </div>
          </div>
          {!integrity.passed && (
            <pre className="mt-4 overflow-auto rounded-lg bg-black/20 p-3 text-xs text-amber-200 font-mono">
              {JSON.stringify(integrity, null, 2)}
            </pre>
          )}
        </section>
      )}

      {/* Table Scroll Controls Bar (Outside & Above Table Card, matching other modules) */}
      <div className="hidden md:flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
          <FileText size={16} className="text-blue-400" />
          <span>{t('Immutable Audit Trail Records')}</span>
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 normal-case">
            {visible.length} / {totalEvents} {t('events')}
          </span>
        </h2>
        <TableScrollControls containerRef={tableContainerRef} />
      </div>

      {/* Main Audit Log Card */}
      <section className="glass-card overflow-hidden">
        {/* Toolbar: Search, Entity Filter, Count, Refresh */}
        <div className="p-4 border-b border-white/10 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                className="form-input pl-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('Search action, entity, reason, or actor')}
              />
            </div>
            <select
              className="form-select sm:w-52"
              value={entityFilter}
              onChange={(event) => setEntityFilter(event.target.value)}
              aria-label={t('Filter by entity')}
            >
              <option value="ALL">{t('All Entities')}</option>
              {entityOptions.map((entity) => (
                <option key={entity} value={entity}>
                  {t(entity)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3">
            <span className="text-xs font-semibold text-gray-400">
              {visible.length} / {totalEvents} {t('events')}
            </span>
            <button className="btn btn-secondary btn-sm shrink-0" onClick={() => void load(1, false)} disabled={loading}>
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              <span>{t('Refresh')}</span>
            </button>
          </div>
        </div>

        {/* Mobile Card View (< 768px): Every column visible without horizontal clipping */}
        <div className="md:hidden divide-y divide-white/10">
          {loading ? (
            <div className="p-8 text-center text-sm text-gray-400">{t('Loading audit events…')}</div>
          ) : visible.length ? (
            visible.map((item) => (
              <article key={item._id} className="p-4 space-y-3 hover:bg-white/[0.02] transition-colors">
                {/* Row 1: Action Badge & Timestamp */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={getActionBadgeClass(item.action)}>{t(item.action)}</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-gray-400">
                    <Clock size={12} className="shrink-0" />
                    {formatDate(item.createdAt, {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                {/* Row 2: Actor, Role & Entity */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center gap-1.5 text-gray-200">
                    <UserIcon size={13} className="text-blue-400 shrink-0" />
                    <span className="font-semibold">{item.performedBy?.name || t('System')}</span>
                    {item.performedBy?.role && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-gray-300 font-semibold">
                        {t(item.performedBy.role)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-gray-300">
                    <Layers size={13} className="text-indigo-400 shrink-0" />
                    <span className="text-gray-400">{t('Entity')}:</span>
                    <span className="font-mono font-semibold text-white">{t(item.entityName)}</span>
                  </div>
                </div>

                {/* Row 3: Reason (Full text, never truncated) */}
                <div className="p-2.5 rounded-lg bg-slate-900/50 border border-white/5 text-xs text-gray-300 leading-relaxed flex items-start gap-2">
                  <FileText size={13} className="text-gray-400 shrink-0 mt-0.5" />
                  <span>{item.reason ? t(item.reason) : t('No reason provided.')}</span>
                </div>

                {/* Row 4: IP Address & Details CTA */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-gray-400">
                    <Globe size={12} className="shrink-0" />
                    {item.ipAddress || t('not captured')}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setSelected(item)}
                  >
                    <Eye size={14} />
                    <span>{t('Details')}</span>
                  </button>
                </div>
              </article>
            ))
          ) : (
            <div className="p-8 text-center text-sm text-gray-400">{t('No matching audit events.')}</div>
          )}
        </div>

        {/* Desktop Table View (>= 768px): Wrapped multi-line columns with vertical & horizontal scroll */}
        <div className="hidden md:block">
          <div
            ref={tableContainerRef}
            onScroll={handleTableScroll}
            className="table-container max-h-[560px] overflow-y-auto overscroll-contain"
          >
            <table className="data-table w-full min-w-[740px]">
              <thead>
                <tr>
                  <th>{t('When')}</th>
                  <th>{t('Actor & Role')}</th>
                  <th>{t('Action')}</th>
                  <th>{t('Entity')}</th>
                  <th>{t('Reason')}</th>
                  <th>{t('IP Address')}</th>
                  <th className="text-right">{t('Details')}</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-gray-400">
                      {t('Loading audit events…')}
                    </td>
                  </tr>
                ) : visible.length ? (
                  visible.map((item) => (
                    <tr key={item._id}>
                      <td className="min-w-[130px] whitespace-nowrap font-mono text-xs text-gray-300 leading-snug align-top">
                        <div>
                          {formatDate(item.createdAt, {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="text-[11px] text-gray-500 mt-0.5">
                          {formatDate(item.createdAt, {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </td>
                      <td className="whitespace-normal break-words max-w-[155px] align-top">
                        <div className="font-semibold text-white text-xs leading-snug">
                          {item.performedBy?.name || t('System')}
                        </div>
                        {item.performedBy?.role && (
                          <div className="text-[10px] text-gray-400 font-semibold mt-0.5">
                            {t(item.performedBy.role)}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-normal min-w-[210px] max-w-[260px] align-top">
                        <span
                          className={`${getActionBadgeClass(item.action)} !inline-block !whitespace-normal [overflow-wrap:anywhere] text-left leading-snug max-w-[250px]`}
                        >
                          {t(item.action)}
                        </span>
                      </td>
                      <td className="whitespace-normal break-words max-w-[130px] font-mono text-xs text-gray-200 leading-snug align-top">
                        {t(item.entityName)}
                      </td>
                      <td className="text-xs text-gray-300 max-w-[260px] whitespace-normal break-words leading-relaxed align-top">
                        {item.reason ? t(item.reason) : '—'}
                      </td>
                      <td className="whitespace-nowrap font-mono text-xs text-gray-400 align-top">
                        {item.ipAddress || '—'}
                      </td>
                      <td className="text-right whitespace-nowrap align-top">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSelected(item)}
                        >
                          <Eye size={14} />
                          <span>{t('Details')}</span>
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-gray-400">
                      {t('No matching audit events.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Pagination / Load More Footer */}
        {page < totalPages && (
          <div className="p-3 border-t border-white/10 flex items-center justify-center bg-slate-950/40">
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="btn btn-secondary btn-sm"
            >
              {loadingMore ? t('Loading...') : `${t('Load More')} (${visible.length} / ${totalEvents})`}
            </button>
          </div>
        )}
      </section>

      {/* Audit Detail Modal */}
      {selected && (
        <div className="modal-overlay" onClick={() => setSelected(null)}>
          <section
            className="modal-content max-w-3xl p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div className="space-y-1">
                <span className={getActionBadgeClass(selected.action)}>{t(selected.action)}</span>
                <h2 className="text-lg font-bold text-white pt-1">{t(selected.entityName)}</h2>
                <p className="text-xs font-mono text-gray-400">
                  {formatDate(selected.createdAt, {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}{' '}
                  · {selected.performedBy?.name || t('System')}
                </p>
              </div>
              <button
                type="button"
                className="text-gray-400 hover:text-white p-1"
                onClick={() => setSelected(null)}
                aria-label={t('Close')}
              >
                <X size={20} />
              </button>
            </div>

            <p className="mt-4 text-sm text-gray-300 leading-relaxed">
              {selected.reason ? t(selected.reason) : t('No reason provided.')}
            </p>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  {t('Before')}
                </p>
                <pre className="overflow-auto max-h-64 rounded-lg bg-black/30 border border-white/10 p-3 text-xs text-gray-300 font-mono">
                  {JSON.stringify(selected.beforeState ?? null, null, 2)}
                </pre>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  {t('After')}
                </p>
                <pre className="overflow-auto max-h-64 rounded-lg bg-black/30 border border-white/10 p-3 text-xs text-gray-300 font-mono">
                  {JSON.stringify(selected.afterState ?? null, null, 2)}
                </pre>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-gray-400 font-mono">
              <span>
                {t('IP:')} {selected.ipAddress || t('not captured')}
              </span>
              <span className="truncate max-w-md" title={selected.userAgent || ''}>
                {t('User agent:')} {selected.userAgent || t('not captured')}
              </span>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
