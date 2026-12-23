import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import platformPhase4Service from '../../services/platformPhase4Service.js';

const formatCurrency = (val, currency = 'INR') => {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const symbol = currency === 'USD' ? '$' : '₹';
  return `${symbol}${Number(val).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

const formatNumber = (val) => {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return Number(val).toLocaleString('en-IN');
};

const formatTimestamp = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const STATUS_DOT = {
  OPERATIONAL: { dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400', label: 'Operational' },
  HEALTHY: { dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400', label: 'Healthy' },
  DEGRADED: { dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400', label: 'Degraded' },
  PARTIAL_OUTAGE: { dot: 'bg-orange-500', text: 'text-orange-700 dark:text-orange-400', label: 'Partial outage' },
  MAJOR_OUTAGE: { dot: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-400', label: 'Critical outage' },
  OUTAGE: { dot: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-400', label: 'Outage' },
  MAINTENANCE: { dot: 'bg-sky-500', text: 'text-sky-700 dark:text-sky-400', label: 'Maintenance' },
  NOT_MONITORED: { dot: 'bg-slate-400', text: 'text-[var(--text-muted)]', label: 'Not configured' },
  UNKNOWN: { dot: 'bg-slate-400', text: 'text-[var(--text-muted)]', label: 'Unknown' },
};

const getStatusMeta = (status) => STATUS_DOT[status] || STATUS_DOT.UNKNOWN;

function DeltaInline({ pct }) {
  if (pct === null || pct === undefined || Number.isNaN(Number(pct))) return null;
  const num = Number(pct);
  const up = num >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[12px] font-medium tabular-nums ${up ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
      {up ? <TrendingUp className="h-3 w-3" aria-hidden="true" /> : <TrendingDown className="h-3 w-3" aria-hidden="true" />}
      {up ? '+' : ''}{num}% vs prior
    </span>
  );
}

function buildTicks(maxVal, isInteger = false) {
  if (maxVal <= 0) return [0];
  if (isInteger && maxVal === 1) return [1, 0];
  const mid = Math.round(maxVal / 2);
  return [maxVal, mid, 0].filter((v, i, arr) => i === 0 || v !== arr[i - 1]);
}

/**
 * Dominant Revenue Visualization (SVG bar + baseline, restrained emerald/red accent,
 * sparse-data compact rendering, interactive hover/focus readout).
 */
function RevenueChart({
  data = [],
  valueKey = 'value',
  valueFormatter = formatCurrency,
  isInteger = false,
  accentColor = '#10B981',
  height = 176,
  emptyLabel = 'No recorded transactions in this period',
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const values = data.map((d) => Number(d[valueKey] || 0));
  const total = values.reduce((s, v) => s + v, 0);
  const nonZero = data.filter((d) => Number(d[valueKey] || 0) > 0);
  const maxVal = Math.max(...values, 0);
  const ticks = useMemo(() => buildTicks(maxVal, isInteger), [maxVal, isInteger]);
  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  // Empty state: compact hairline notice, never a giant empty box
  if (data.length === 0 || total === 0) {
    return (
      <div className="py-8 border-y border-dashed border-[var(--border-primary)] text-center">
        <p className="text-[13px] font-medium text-[var(--text-secondary)]">{emptyLabel}</p>
        <p className="text-[12px] text-[var(--text-muted)] mt-0.5">Select a wider date range or check another environment.</p>
      </div>
    );
  }

  // Sparse state (only 1 non-zero day): compact milestone strip instead of vast empty chart
  if (nonZero.length === 1) {
    const entry = nonZero[0];
    const amt = Number(entry[valueKey] || 0);
    return (
      <div className="py-6 border-y border-[var(--border-secondary)] space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <div className="text-[12px] text-[var(--text-muted)]">Single recorded day · {entry.label}</div>
            <div className="text-[24px] font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
              {valueFormatter(amt)}
            </div>
          </div>
          <span className="text-[12px] text-[var(--text-muted)] tabular-nums">
            {data[0]?.label} – {data[data.length - 1]?.label}
          </span>
        </div>
        <div className="relative h-2 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
          <div className="h-full rounded-full" style={{ width: '100%', backgroundColor: accentColor, opacity: 0.85 }} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[12px] min-h-[18px]">
        <span className="text-[var(--text-muted)]">
          {hovered ? (
            <>
              <strong className="font-semibold text-[var(--text-primary)] tabular-nums">{valueFormatter(Number(hovered[valueKey] || 0))}</strong>
              <span className="ml-2">on {hovered.label}</span>
            </>
          ) : (
            <span>Period total: <strong className="font-medium text-[var(--text-primary)] tabular-nums">{valueFormatter(total)}</strong> · {nonZero.length} active day{nonZero.length === 1 ? '' : 's'}</span>
          )}
        </span>
      </div>

      <div className="flex gap-2.5 items-stretch">
        <div className="flex flex-col justify-between text-[11px] text-[var(--text-muted)] tabular-nums text-right min-w-[44px] py-0.5 leading-none select-none">
          {ticks.map((t) => <span key={t}>{valueFormatter(t)}</span>)}
        </div>
        <div
          className="relative flex-1 flex items-end gap-[3px] border-b border-[var(--border-primary)]"
          style={{ height: `${height}px` }}
        >
          {ticks.length >= 2 && (
            <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-[var(--border-secondary)]" />
          )}
          {ticks.length === 3 && (
            <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--border-secondary)]" />
          )}
          {data.map((item, idx) => {
            const val = Number(item[valueKey] || 0);
            const pct = val > 0 ? Math.max((val / maxVal) * 100, 4) : 0;
            const active = hoveredIdx === idx;
            return (
              <button
                key={item.date || idx}
                type="button"
                aria-label={`${item.label}: ${valueFormatter(val)}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
                className="relative z-10 flex-1 min-w-[3px] h-full flex items-end focus:outline-none cursor-default"
              >
                {val > 0 && (
                  <div
                    className={`w-full rounded-t-[2px] transition-opacity ${active ? 'opacity-100' : 'opacity-85 hover:opacity-100'}`}
                    style={{ height: `${pct}%`, backgroundColor: accentColor }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pl-[54px] tabular-nums">
        <span>{data[0]?.label}</span>
        {data.length > 2 && <span>{data[Math.floor(data.length / 2)]?.label}</span>}
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-8 motion-safe:animate-pulse">
      <div className="h-24 border-b border-[var(--border-primary)]" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 h-48 rounded bg-[var(--bg-elevated)]" />
        <div className="lg:col-span-4 h-48 rounded bg-[var(--bg-elevated)]" />
      </div>
      <div className="h-40 rounded bg-[var(--bg-elevated)]" />
    </div>
  );
}

export default function PlatformDashboardView({
  dashboard,
  loading,
  error,
  periodDays,
  customRange = { from: '', to: '' },
  onChangePeriod,
  onChangeCustomRange,
  environment = 'LIVE',
  onChangeEnvironment,
  gymQuery = { gymSearch: '', gymStatus: 'ALL', gymSortBy: 'lastActivity', gymSortDir: 'desc', gymPage: 1, gymLimit: 8 },
  onChangeGymQuery,
  lastRefreshedAt,
  exporting = false,
  onRefresh,
  onExportCsv,
  onSelectSection,
  onOpenTenant,
}) {
  const [analyticsTab, setAnalyticsTab] = useState('saas');
  const [alertFilter, setAlertFilter] = useState('all');
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [searchDraft, setSearchDraft] = useState(gymQuery.gymSearch || '');
  const [fleetSummary, setFleetSummary] = useState({ status: 'loading', data: null });
  const [migrationSummary, setMigrationSummary] = useState({ status: 'loading', data: null });

  useEffect(() => {
    let active = true;
    setFleetSummary({ status: 'loading', data: null });
    setMigrationSummary({ status: 'loading', data: null });
    Promise.allSettled([
      platformPhase4Service.getFleetOverview(),
      platformPhase4Service.listMigrations({ limit: 5 }),
    ]).then(([fl, mg]) => {
      if (!active) return;
      if (fl.status === 'fulfilled') setFleetSummary({ status: 'ok', data: fl.value });
      else setFleetSummary({ status: 'error', data: null });
      if (mg.status === 'fulfilled') setMigrationSummary({ status: 'ok', data: mg.value });
      else setMigrationSummary({ status: 'error', data: null });
    });
    return () => { active = false; };
  }, [lastRefreshedAt, environment]);

  const health = dashboard?.platformHealth || { status: 'UNKNOWN', label: 'Unknown', criticalIncidents: 0, degradedReasons: [] };
  const healthMeta = getStatusMeta(health.status);
  const saas = dashboard?.saasBusiness || {};
  const saasRev = dashboard?.saasRevenue || {};
  const gymRev = dashboard?.gymEcosystemRevenue || {};
  const alerts = dashboard?.alerts || [];
  const infraItems = dashboard?.infrastructure?.items || [];
  const analytics = dashboard?.analytics || {};
  const ecosystem = dashboard?.gymEcosystem || {};
  const gymsOverview = dashboard?.gymsOverview || { items: [], pagination: { page: 1, totalPages: 1, total: 0 } };
  const recentActivity = dashboard?.recentActivity || [];
  const dateRange = dashboard?.dateRange || {};
  const isSandbox = environment === 'SANDBOX';
  const fleetCounts = fleetSummary.data?.counts || {};
  const fleetOk = fleetSummary.status === 'ok';
  const migOk = migrationSummary.status === 'ok';

  const alertCounts = useMemo(() => ({
    critical: alerts.filter((a) => a.severity === 'critical').length,
    warning: alerts.filter((a) => a.severity === 'warning').length,
    info: alerts.filter((a) => a.severity === 'info').length,
  }), [alerts]);

  const filteredAlerts = useMemo(() => {
    const list = alertFilter === 'all' ? alerts : alerts.filter((a) => a.severity === alertFilter);
    return showAllAlerts ? list : list.slice(0, 6);
  }, [alerts, alertFilter, showAllAlerts]);

  const totalFilteredAlerts = alertFilter === 'all'
    ? alerts.length
    : alerts.filter((a) => a.severity === alertFilter).length;

  const handleGymSort = (col) => {
    if (!onChangeGymQuery) return;
    const nextDir = gymQuery.gymSortBy === col && gymQuery.gymSortDir === 'desc' ? 'asc' : 'desc';
    onChangeGymQuery((prev) => ({ ...prev, gymSortBy: col, gymSortDir: nextDir, gymPage: 1 }));
  };

  const renderSortIcon = (col) => {
    if (gymQuery.gymSortBy !== col) return <ArrowUpDown className="h-3 w-3 opacity-35" aria-hidden="true" />;
    return gymQuery.gymSortDir === 'asc'
      ? <ArrowUp className="h-3 w-3 text-[#D62E1F]" aria-hidden="true" />
      : <ArrowDown className="h-3 w-3 text-[#D62E1F]" aria-hidden="true" />;
  };

  const envLabel = environment === 'LIVE' ? 'Production' : environment === 'SANDBOX' ? 'Sandbox' : 'All gyms';
  const envDot = isSandbox ? 'bg-amber-500' : environment === 'LIVE' ? 'bg-emerald-500' : 'bg-sky-500';

  return (
    <div className="space-y-8 pb-6">
      {/* 1. EXECUTIVE HEADER — open on canvas, understated toolbar */}
      <header className="pb-5 border-b border-[var(--border-primary)] flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] sm:text-[28px] leading-tight font-semibold tracking-tight text-[var(--text-primary)]">
              Platform overview
            </h1>
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
              <span className={`h-2 w-2 rounded-full ${envDot}`} aria-hidden="true" />
              {envLabel}
            </span>
          </div>
          <p className="text-[13px] text-[var(--text-muted)]">
            {isSandbox
              ? 'Simulated test gyms and sandbox billing only.'
              : environment === 'ALL'
              ? 'Combined production and sandbox snapshot (archived gyms excluded).'
              : 'Live customer performance, recurring revenue, and platform operations.'}
            {lastRefreshedAt && <span className="ml-2 tabular-nums">· Updated {formatTimestamp(lastRefreshedAt)}</span>}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onChangeEnvironment && (
            <select
              aria-label="Dashboard environment"
              value={environment}
              onChange={(e) => onChangeEnvironment(e.target.value)}
              className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] focus:outline-none"
            >
              <option value="LIVE">Production gyms</option>
              <option value="SANDBOX">Sandbox test gyms</option>
              <option value="ALL">All gyms</option>
            </select>
          )}

          <div className="inline-flex items-center rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-0.5 text-[12px]">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onChangePeriod(d)}
                className={`rounded px-2.5 py-0.5 font-medium cursor-pointer transition-colors ${
                  periodDays === d
                    ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {d}d
              </button>
            ))}
            <button
              type="button"
              onClick={() => onChangePeriod('custom')}
              className={`rounded px-2.5 py-0.5 font-medium cursor-pointer transition-colors ${
                periodDays === 'custom'
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              Custom
            </button>
          </div>

          {periodDays === 'custom' && onChangeCustomRange && (
            <div className="flex items-center gap-1">
              <input
                type="date"
                aria-label="Custom start date"
                value={customRange.from}
                onChange={(e) => onChangeCustomRange({ ...customRange, from: e.target.value })}
                className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2 text-[12px] text-[var(--text-primary)]"
              />
              <span className="text-[12px] text-[var(--text-muted)]">–</span>
              <input
                type="date"
                aria-label="Custom end date"
                value={customRange.to}
                onChange={(e) => onChangeCustomRange({ ...customRange, to: e.target.value })}
                className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2 text-[12px] text-[var(--text-primary)]"
              />
            </div>
          )}

          <button
            type="button"
            disabled={exporting}
            onClick={onExportCsv}
            className="h-8 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            {exporting ? 'Exporting…' : 'Export'}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            className="h-8 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[var(--text-muted)] ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>

      {loading && !dashboard && <DashboardSkeleton />}

      {!loading && error && !dashboard && (
        <div className="py-5 px-4 rounded-md border border-rose-500/30 bg-rose-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold text-[var(--danger)]">Unable to load platform overview</h2>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[12px] font-medium text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {dashboard && (
        <>
          {error && (
            <div role="alert" className="text-[13px] text-[var(--danger)] pb-3 border-b border-rose-500/30 flex items-center justify-between gap-3">
              <span>Showing last known data — refresh failed: {error}</span>
              <button type="button" onClick={onRefresh} className="font-medium underline cursor-pointer shrink-0">Retry</button>
            </div>
          )}

          {/* 2. BUSINESS PERFORMANCE — asymmetric hierarchy (NOT 6 equal KPI boxes) */}
          <section aria-label="Business performance" className="grid grid-cols-1 lg:grid-cols-12 gap-8 pb-7 border-b border-[var(--border-primary)]">
            {/* Primary Financial Figures */}
            <div className="lg:col-span-7 space-y-5">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-[13px] font-medium text-[var(--text-muted)]">Financial performance</h2>
                <button
                  type="button"
                  onClick={() => onSelectSection('revenue')}
                  className="text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Open revenue ledger →
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 items-end">
                <button
                  type="button"
                  onClick={() => onSelectSection('revenue')}
                  className="text-left group cursor-pointer"
                  title="Normalized monthly recurring revenue from active paid subscriptions"
                >
                  <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                    {isSandbox ? 'Sandbox MRR' : 'Monthly recurring revenue'}
                  </div>
                  <div className="mt-1.5 text-[34px] leading-none font-semibold tracking-tight text-[var(--text-primary)] tabular-nums group-hover:text-[var(--accent-primary)] transition-colors">
                    {formatCurrency(saas.mrr)}
                  </div>
                  <div className="mt-2 text-[12px] text-[var(--text-muted)] tabular-nums">
                    {saas.byEnvironment
                      ? isSandbox
                        ? `Live: ${formatCurrency(saas.byEnvironment.live?.mrr)}`
                        : `Sandbox: ${formatCurrency(saas.byEnvironment.sandbox?.mrr)}`
                      : isSandbox
                      ? 'Simulated recurring'
                      : 'Active paid plans'}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectSection('revenue')}
                  className="text-left group cursor-pointer"
                >
                  <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Period collections ({periodDays === 'custom' ? 'custom' : `${periodDays}d`})
                  </div>
                  <div className="mt-1.5 text-[28px] leading-none font-semibold tracking-tight text-[var(--text-primary)] tabular-nums group-hover:text-[var(--accent-primary)] transition-colors">
                    {formatCurrency(saasRev.confirmedCollectedInPeriod)}
                  </div>
                  <div className="mt-2 min-h-[18px]">
                    <DeltaInline pct={saasRev.confirmedCollectedInPeriodPct} />
                    {(saasRev.confirmedCollectedInPeriodPct === null || saasRev.confirmedCollectedInPeriodPct === undefined) && (
                      <span className="text-[12px] text-[var(--text-muted)] tabular-nums">All-time {formatCurrency(saasRev.confirmedCollectedAllTime)}</span>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectSection('revenue')}
                  className="text-left group cursor-pointer"
                >
                  <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                    {isSandbox ? 'Sandbox ARR' : 'Annual recurring revenue'}
                  </div>
                  <div className="mt-1.5 text-[24px] leading-none font-semibold tracking-tight text-[var(--text-primary)] tabular-nums group-hover:text-[var(--accent-primary)] transition-colors">
                    {formatCurrency(saas.arr)}
                  </div>
                  <div className="mt-2 text-[12px] text-[var(--text-muted)] tabular-nums">
                    ARPU {saas.arpu !== null && saas.arpu !== undefined ? formatCurrency(saas.arpu) : '—'}
                  </div>
                </button>
              </div>
            </div>

            {/* Customer Metrics & Subscription Health */}
            <div className="lg:col-span-5 lg:border-l lg:border-[var(--border-secondary)] lg:pl-8 space-y-5">
              <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-3 gap-x-4 gap-y-4">
                {[
                  { label: 'Registered gyms', value: formatNumber(saas.totalGyms), section: 'tenants' },
                  { label: 'Active gyms', value: formatNumber(saas.activeGyms), section: 'tenants' },
                  { label: 'Paying gyms', value: formatNumber(saas.payingGyms), section: 'plans' },
                  { label: 'Trial gyms', value: formatNumber(saas.trialGyms), section: 'tenants' },
                  { label: 'New registrations', value: formatNumber(saas.newRegistrations), section: 'tenants' },
                ].map((m) => (
                  <button
                    key={m.label}
                    type="button"
                    onClick={() => onSelectSection(m.section)}
                    className="text-left cursor-pointer group"
                  >
                    <div className="text-[11px] text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]">{m.label}</div>
                    <div className="mt-0.5 text-[22px] leading-tight font-semibold text-[var(--text-primary)] tabular-nums">{m.value}</div>
                  </button>
                ))}
              </div>

              <div className="pt-3.5 border-t border-[var(--border-secondary)] flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px]">
                <span className="text-[var(--text-muted)]">Renewals (7d): <strong className="text-[var(--text-primary)] font-medium tabular-nums">{formatNumber(saas.expiringSubscriptions)}</strong></span>
                <span className="text-[var(--text-muted)]">Expired: <strong className="text-[var(--text-primary)] font-medium tabular-nums">{formatNumber(saas.expiredSubscriptions)}</strong></span>
                <span className="text-[var(--text-muted)]">Failed payments: <strong className={`font-medium tabular-nums ${(saas.failedPaymentsCount || 0) > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'}`}>{formatNumber(saas.failedPaymentsCount)}</strong></span>
                <span className="text-[var(--text-muted)]">Outstanding invoices: <strong className="text-[var(--text-primary)] font-medium tabular-nums">{formatNumber(saasRev.outstandingInvoicesCount ?? saas.outstandingInvoicesCount ?? 0)} ({formatCurrency(saasRev.outstandingInvoicesAmount ?? saas.outstandingInvoicesAmount ?? 0)})</strong></span>
                <span className="text-[var(--text-muted)]">Cancellations: <strong className="text-[var(--text-primary)] font-medium tabular-nums">{formatNumber(saas.cancelledSubscriptions)}</strong></span>
                <span className="text-[var(--text-muted)]">Churn: <strong className="text-[var(--text-primary)] font-medium tabular-nums">{saas.churnRatePct !== null && saas.churnRatePct !== undefined ? `${saas.churnRatePct}%` : '—'}</strong></span>
              </div>
            </div>
          </section>

          {/* 3. REVENUE & GROWTH ANALYTICS — dominant left chart + compact supporting right column */}
          <section aria-label="Revenue and growth analytics" className="pb-7 border-b border-[var(--border-primary)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Revenue &amp; growth</h2>
                <span className="text-[12px] text-[var(--text-muted)] tabular-nums">{dateRange.from} – {dateRange.to}</span>
              </div>
              <div className="flex items-center gap-5 border-b border-[var(--border-secondary)] text-[13px]">
                {[
                  { id: 'saas', label: 'Revenue & registrations' },
                  { id: 'plans', label: 'Plan distribution' },
                  { id: 'ecosystem', label: 'Gym ecosystem' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAnalyticsTab(t.id)}
                    className={`pb-2 -mb-px border-b-2 font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      analyticsTab === t.id
                        ? 'border-[#D62E1F] text-[var(--text-primary)]'
                        : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {analyticsTab === 'saas' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-8 space-y-2">
                  <div className="flex items-baseline justify-between">
                    <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                      {isSandbox ? 'Sandbox SaaS collections' : 'SaaS subscription revenue'}
                    </h3>
                    <span className="text-[12px] text-[var(--text-muted)]">Refunds: {formatCurrency(saasRev.refundedInPeriod)}</span>
                  </div>
                  <RevenueChart
                    data={analytics.saasRevenueTrend || []}
                    valueFormatter={formatCurrency}
                    accentColor="#10B981"
                    height={180}
                    emptyLabel="No confirmed SaaS payments in this period"
                  />
                </div>

                <div className="lg:col-span-4 space-y-5">
                  <div className="space-y-2">
                    <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">Gym registrations</h3>
                    <RevenueChart
                      data={analytics.gymRegistrationTrend || []}
                      valueKey="registrations"
                      valueFormatter={formatNumber}
                      isInteger
                      accentColor="#D62E1F"
                      height={112}
                      emptyLabel="No new gym registrations"
                    />
                  </div>

                  <div className="pt-4 border-t border-[var(--border-secondary)] space-y-2 text-[12px]">
                    <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">Revenue separation</div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-secondary)]">GymOS SaaS (all-time)</span>
                      <strong className="font-semibold text-[var(--text-primary)] tabular-nums">{formatCurrency(saasRev.confirmedCollectedAllTime)}</strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-secondary)]">Customer gym collections (period)</span>
                      <strong className="font-semibold text-[var(--text-primary)] tabular-nums">{formatCurrency(gymRev.confirmedCollectionsInPeriod)}</strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-secondary)]">Customer gym collections (all-time)</span>
                      <strong className="font-semibold text-[var(--text-primary)] tabular-nums">{formatCurrency(gymRev.confirmedCollectionsTotal)}</strong>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {analyticsTab === 'plans' && (
              <div className="max-w-3xl space-y-3">
                {(analytics.planDistribution || []).length === 0 ? (
                  <p className="text-[13px] text-[var(--text-muted)] py-6">No subscription plans configured.</p>
                ) : (() => {
                  const list = analytics.planDistribution || [];
                  const maxGyms = Math.max(...list.map((p) => p.totalGyms || 0), 1);
                  return list.map((plan) => (
                    <div key={plan.planId} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-medium text-[var(--text-primary)]">{plan.planName}</span>
                        <span className="text-[var(--text-secondary)] tabular-nums">
                          {plan.totalGyms} gyms ({plan.activeGyms} paid · {plan.trialingGyms} trial) · <strong className="text-[var(--text-primary)]">{formatCurrency(plan.mrrContribution)}/mo</strong>
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                        <div className="h-full rounded-full bg-[#D62E1F]" style={{ width: `${Math.round(((plan.totalGyms || 0) / maxGyms) * 100)}%` }} />
                      </div>
                    </div>
                  ));
                })()}
              </div>
            )}

            {analyticsTab === 'ecosystem' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div>
                  <h3 className="text-[13px] font-semibold text-[var(--text-primary)] mb-2">Membership creations</h3>
                  <RevenueChart data={analytics.gymEcosystemTrends?.membershipTrend || []} valueFormatter={formatNumber} isInteger accentColor="#D62E1F" height={120} />
                </div>
                <div>
                  <h3 className="text-[13px] font-semibold text-[var(--text-primary)] mb-2">Gym collections</h3>
                  <RevenueChart data={analytics.gymEcosystemTrends?.gymRevenueTrend || []} valueFormatter={formatCurrency} accentColor="#10B981" height={120} />
                </div>
                <div>
                  <h3 className="text-[13px] font-semibold text-[var(--text-primary)] mb-2">Attendance activity</h3>
                  <RevenueChart data={analytics.gymEcosystemTrends?.attendanceTrend || []} valueFormatter={formatNumber} isInteger accentColor="#F59E0B" height={120} />
                </div>
              </div>
            )}
          </section>

          {/* 4. OPERATIONAL COMMAND CENTER — unified inbox + integrated health & fleet telemetry */}
          <section aria-label="Operational command center" className="grid grid-cols-1 lg:grid-cols-12 gap-8 pb-7 border-b border-[var(--border-primary)]">
            {/* Operational Inbox */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Operational inbox</h2>
                  <span className="text-[12px] text-[var(--text-muted)] tabular-nums">({alerts.length})</span>
                </div>
                <div className="flex items-center gap-3 text-[12px]">
                  {[
                    { id: 'all', label: `All (${alerts.length})` },
                    { id: 'critical', label: `Critical (${alertCounts.critical})` },
                    { id: 'warning', label: `Warning (${alertCounts.warning})` },
                    { id: 'info', label: `Info (${alertCounts.info})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => { setAlertFilter(tab.id); setShowAllAlerts(false); }}
                      className={`cursor-pointer font-medium transition-colors ${
                        alertFilter === tab.id ? 'text-[var(--text-primary)] underline underline-offset-4 decoration-[#D62E1F]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredAlerts.length === 0 ? (
                <div className="py-6 border-y border-[var(--border-secondary)] text-[13px] text-[var(--text-secondary)] flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  <span>No actionable alerts in this severity view.</span>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-secondary)] border-y border-[var(--border-secondary)]">
                  {filteredAlerts.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onSelectSection(a.section || 'tenants')}
                      className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)]/60 -mx-2 px-2 rounded transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            a.severity === 'critical' ? 'bg-rose-500' : a.severity === 'warning' ? 'bg-amber-500' : 'bg-sky-500'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">{a.title}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 text-[12px] text-[var(--text-muted)]">
                        <span>{a.scope || environment}</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {totalFilteredAlerts > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllAlerts((v) => !v)}
                  className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  {showAllAlerts ? 'Show fewer alerts' : `View all ${totalFilteredAlerts} alerts`}
                </button>
              )}
            </div>

            {/* Integrated Platform Health & Fleet Telemetry */}
            <div className="lg:col-span-5 lg:border-l lg:border-[var(--border-secondary)] lg:pl-8 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Platform health</h2>
                  <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${healthMeta.text}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${healthMeta.dot}`} aria-hidden="true" />
                    {health.label || healthMeta.label}
                  </span>
                </div>
                <button type="button" onClick={() => onSelectSection('health')} className="text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
                  Diagnostics →
                </button>
              </div>

              <div className="divide-y divide-[var(--border-secondary)] border-y border-[var(--border-secondary)] text-[13px]">
                {infraItems.map((item) => {
                  const meta = getStatusMeta(item.status);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onSelectSection(item.section || 'health')}
                      className="w-full py-2 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)]/60 -mx-1.5 px-1.5 rounded cursor-pointer transition-colors"
                    >
                      <span className="font-medium text-[var(--text-primary)] whitespace-nowrap">{item.label}</span>
                      <span className="text-[12px] text-[var(--text-muted)] truncate flex-1 text-right hidden sm:inline">{item.summary || '—'}</span>
                      <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium shrink-0 ${meta.text}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
                        {meta.label}
                      </span>
                    </button>
                  );
                })}

                {/* Integrated Biometric Fleet Row (Platform-wide) */}
                <button
                  type="button"
                  onClick={() => onSelectSection('devices')}
                  className="w-full py-2 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)]/60 -mx-1.5 px-1.5 rounded cursor-pointer transition-colors"
                >
                  <span className="font-medium text-[var(--text-primary)] whitespace-nowrap">
                    Biometric fleet <span className="text-[11px] font-normal text-[var(--text-muted)]">(Platform-wide)</span>
                  </span>
                  {fleetSummary.status === 'loading' ? (
                    <span className="text-[12px] text-[var(--text-muted)]">Loading…</span>
                  ) : fleetSummary.status === 'error' ? (
                    <span className="text-[12px] text-[var(--danger)]">Unavailable</span>
                  ) : (
                    <span className="text-[12px] text-[var(--text-secondary)] tabular-nums truncate text-right">
                      {formatNumber(fleetCounts.online)}/{formatNumber(fleetCounts.totalDevices)} dev · {formatNumber(fleetCounts.onlineBridges)} br · {formatNumber(fleetCounts.outdatedBridges)} outdated
                    </span>
                  )}
                </button>

                {/* Integrated Migrations Row (Platform-wide) */}
                <button
                  type="button"
                  onClick={() => onSelectSection('operations')}
                  className="w-full py-2 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)]/60 -mx-1.5 px-1.5 rounded cursor-pointer transition-colors"
                >
                  <span className="font-medium text-[var(--text-primary)] whitespace-nowrap">
                    Migrations <span className="text-[11px] font-normal text-[var(--text-muted)]">(Platform-wide)</span>
                  </span>
                  {migrationSummary.status === 'loading' ? (
                    <span className="text-[12px] text-[var(--text-muted)]">Loading…</span>
                  ) : migrationSummary.status === 'error' ? (
                    <span className="text-[12px] text-[var(--danger)]">Unavailable</span>
                  ) : (
                    <span className="text-[12px] text-[var(--text-secondary)] tabular-nums truncate text-right">
                      {migOk ? `${formatNumber(migrationSummary.data?.total)} tracked` : '—'} · {fleetOk ? `${formatNumber(fleetCounts.pendingEnrollments)} pending enrolls` : '—'}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* 5. GYM ECOSYSTEM — open horizontal summary band (no 6 identical cards) */}
          <section aria-label="Gym ecosystem" className="pb-7 border-b border-[var(--border-primary)] space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Gym ecosystem</h2>
              {ecosystem.members?.unassignedBranch > 0 ? (
                <span className="text-[12px] font-medium text-[var(--warning)]">
                  {ecosystem.members.unassignedBranch} active member(s) unassigned to branch
                </span>
              ) : (
                <span className="text-[12px] text-[var(--text-muted)]">Operational totals across active gyms</span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-4">
              {[
                { label: 'Branches', value: formatNumber(ecosystem.branches?.total), sub: `${ecosystem.branches?.active ?? 0} active` },
                { label: 'Members', value: formatNumber(ecosystem.members?.total), sub: `${ecosystem.members?.active ?? 0} active · ${ecosystem.members?.inactive ?? 0} inactive` },
                { label: 'Active memberships', value: formatNumber(ecosystem.memberships?.active), sub: `${ecosystem.memberships?.expiringSoon ?? 0} expiring in 7d` },
                { label: 'Employees / trainers', value: `${formatNumber(ecosystem.staff?.totalEmployees)} / ${formatNumber(ecosystem.staff?.trainers)}`, sub: `${ecosystem.staff?.activeEmployees ?? 0} active staff` },
                { label: "Today's attendance", value: formatNumber(ecosystem.attendanceToday?.checkIns), sub: `${ecosystem.attendanceToday?.currentlyActive ?? 0} currently inside` },
                { label: 'Gym collections (month)', value: formatCurrency(gymRev.confirmedCollectionsMonth), sub: `${formatNumber(gymRev.paymentCountInPeriod)} payments` },
              ].map((stat) => (
                <div key={stat.label}>
                  <div className="text-[12px] text-[var(--text-muted)]">{stat.label}</div>
                  <div className="mt-0.5 text-[22px] font-semibold text-[var(--text-primary)] tabular-nums leading-tight">{stat.value}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{stat.sub}</div>
                </div>
              ))}
            </div>
          </section>

          {/* 6. CUSTOMER DIRECTORY — clean GitHub/Linear borderless-row table */}
          <section aria-label="Customer directory" className="pb-7 border-b border-[var(--border-primary)] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Customer directory</h2>
                <span className="text-[12px] text-[var(--text-muted)] tabular-nums">{gymsOverview.pagination?.total ?? 0} gyms</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (onChangeGymQuery) onChangeGymQuery((p) => ({ ...p, gymSearch: searchDraft, gymPage: 1 }));
                  }}
                  className="relative"
                >
                  <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="text"
                    value={searchDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchDraft(val);
                      if (val === '' && onChangeGymQuery) onChangeGymQuery((p) => ({ ...p, gymSearch: '', gymPage: 1 }));
                    }}
                    placeholder="Search gyms…"
                    aria-label="Search gyms"
                    className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] pl-8 pr-2.5 text-[12px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                  />
                </form>
                <select
                  aria-label="Filter gym status"
                  value={gymQuery.gymStatus}
                  onChange={(e) => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymStatus: e.target.value, gymPage: 1 }))}
                  className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] text-[var(--text-primary)]"
                >
                  <option value="ALL">All statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="TRIALING">Trialing</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="EXPIRED">Expired</option>
                </select>
                <button type="button" onClick={() => onSelectSection('tenants')} className="text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer ml-1">
                  View all →
                </button>
              </div>
            </div>

            {(gymsOverview.items || []).length === 0 ? (
              <div className="py-8 text-center text-[13px] text-[var(--text-muted)] border-y border-[var(--border-secondary)]">
                No gyms match the current environment or filter criteria.
              </div>
            ) : (
              <>
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="text-left text-[12px] text-[var(--text-muted)] border-y border-[var(--border-primary)]">
                        <th className="py-2 pr-3 font-medium">
                          <button type="button" onClick={() => handleGymSort('name')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Gym {renderSortIcon('name')}
                          </button>
                        </th>
                        <th className="py-2 px-3 font-medium">Environment</th>
                        <th className="py-2 px-3 font-medium">Location</th>
                        <th className="py-2 px-3 font-medium">Plan &amp; status</th>
                        <th className="py-2 px-3 font-medium text-right">
                          <button type="button" onClick={() => handleGymSort('branches')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Branches {renderSortIcon('branches')}
                          </button>
                        </th>
                        <th className="py-2 px-3 font-medium text-right">
                          <button type="button" onClick={() => handleGymSort('members')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Members {renderSortIcon('members')}
                          </button>
                        </th>
                        <th className="py-2 px-3 font-medium">Devices</th>
                        <th className="py-2 px-3 font-medium">
                          <button type="button" onClick={() => handleGymSort('lastActivity')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Last activity {renderSortIcon('lastActivity')}
                          </button>
                        </th>
                        <th className="py-2 pl-3 font-medium">
                          <button type="button" onClick={() => handleGymSort('status')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Status {renderSortIcon('status')}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-secondary)]">
                      {gymsOverview.items.map((g) => (
                        <tr
                          key={g.id}
                          onClick={() => onOpenTenant(g.id)}
                          className="hover:bg-[var(--bg-hover)]/70 cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">{g.name}</td>
                          <td className="py-2.5 px-3 text-[12px] text-[var(--text-secondary)]">
                            {g.environment === 'SANDBOX' ? 'Sandbox' : 'Production'}
                          </td>
                          <td className="py-2.5 px-3 text-[var(--text-secondary)]">{g.location}</td>
                          <td className="py-2.5 px-3">
                            <span className="text-[var(--text-primary)]">{g.planName}</span>
                            <span className="text-[12px] text-[var(--text-muted)] ml-1.5">{g.subscriptionStatus}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-primary)]">{g.branchCount}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-primary)]">
                            {g.memberCount} <span className="text-[var(--text-muted)]">({g.activeMemberships} active)</span>
                          </td>
                          <td className="py-2.5 px-3 text-[12px] text-[var(--text-secondary)] tabular-nums">
                            {g.devicesOnline}/{g.devicesTotal} dev · {g.bridgesOnline}/{g.bridgesTotal} br
                          </td>
                          <td className="py-2.5 px-3 text-[12px] text-[var(--text-muted)] tabular-nums">{formatTimestamp(g.lastActivityAt)}</td>
                          <td className="py-2.5 pl-3">
                            <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${
                              g.status === 'ACTIVE' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                            }`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${g.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-rose-500'}`} aria-hidden="true" />
                              {g.status === 'ACTIVE' ? 'Active' : g.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile / Tablet Adaptive Rows */}
                <div className="divide-y divide-[var(--border-secondary)] border-y border-[var(--border-secondary)] lg:hidden">
                  {gymsOverview.items.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => onOpenTenant(g.id)}
                      className="w-full text-left py-3 space-y-1 hover:bg-[var(--bg-hover)]/60 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-medium text-[var(--text-primary)]">{g.name}</span>
                        <span className={`text-[12px] font-medium ${g.status === 'ACTIVE' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                          {g.status === 'ACTIVE' ? 'Active' : g.status}
                        </span>
                      </div>
                      <div className="text-[12px] text-[var(--text-muted)]">
                        {g.environment === 'SANDBOX' ? 'Sandbox' : 'Production'} · {g.location} · {g.planName} ({g.subscriptionStatus})
                      </div>
                      <div className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                        {g.branchCount} branches · {g.memberCount} members · {g.devicesOnline}/{g.devicesTotal} devices
                      </div>
                    </button>
                  ))}
                </div>

                {gymsOverview.pagination?.totalPages > 1 && (
                  <div className="flex items-center justify-between pt-2 text-[12px] text-[var(--text-muted)]">
                    <span>Page {gymsOverview.pagination.page} of {gymsOverview.pagination.totalPages}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page <= 1}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: Math.max(1, p.gymPage - 1) }))}
                        className="rounded border border-[var(--border-primary)] px-2 py-1 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page >= gymsOverview.pagination.totalPages}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: p.gymPage + 1 }))}
                        className="rounded border border-[var(--border-primary)] px-2 py-1 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                      >
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* 7. RECENT ACTIVITY TIMELINE & TEXT SHORTCUTS */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8" aria-label="Recent activity and shortcuts">
            <div className="lg:col-span-8 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Recent activity</h2>
                <button type="button" onClick={() => onSelectSection('audit')} className="text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
                  Audit log →
                </button>
              </div>
              {recentActivity.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)] py-3">No recent platform activity recorded.</p>
              ) : (
                <ol className="relative border-l border-[var(--border-secondary)] ml-1.5 pl-5 space-y-3">
                  {recentActivity.slice(0, 6).map((act) => (
                    <li key={act.id} className="relative flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 text-[13px]">
                      <span className="absolute -left-[24px] top-[7px] h-1.5 w-1.5 rounded-full bg-[var(--text-muted)]" aria-hidden="true" />
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--text-primary)]">{act.type || 'Event'}</span>
                        <span className="text-[var(--text-muted)] ml-2">{act.name || 'Record'} · {act.branch || 'Platform'}</span>
                      </div>
                      <span className="text-[12px] text-[var(--text-muted)] tabular-nums shrink-0">{formatTimestamp(act.timestamp)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <div className="lg:col-span-4 lg:border-l lg:border-[var(--border-secondary)] lg:pl-8 space-y-3">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Shortcuts</h2>
              <div className="divide-y divide-[var(--border-secondary)] border-y border-[var(--border-secondary)] text-[13px]">
                {[
                  { label: 'Manage gyms', section: 'tenants' },
                  { label: 'Plans & subscriptions', section: 'plans' },
                  { label: 'Revenue & invoices', section: 'revenue' },
                  { label: 'System health', section: 'health' },
                  { label: 'Device fleet', section: 'devices' },
                  { label: 'Support tickets', section: 'support' },
                  { label: 'Platform settings', section: 'settings' },
                ].map((item) => (
                  <button
                    key={item.section}
                    type="button"
                    onClick={() => onSelectSection(item.section)}
                    className="w-full py-2 flex items-center justify-between text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors group"
                  >
                    <span>{item.label}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)] opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
