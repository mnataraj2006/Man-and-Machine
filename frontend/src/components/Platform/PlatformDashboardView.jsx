import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Database,
  Download,
  FlaskConical,
  GitMerge,
  IndianRupee,
  Info,
  LifeBuoy,
  RefreshCw,
  Search,
  Server,
  Settings,
  TrendingDown,
  TrendingUp,
  Wifi,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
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

const formatDegradedReason = (reason) => {
  const raw = String(reason || '').trim();
  if (!raw) return '';
  if (raw.startsWith('SCHEDULERS_ATTENTION:')) {
    const count = raw.replace('SCHEDULERS_ATTENTION:', '').split(',').filter(Boolean).length;
    return `${count} scheduler${count === 1 ? '' : 's'} need attention`;
  }
  if (raw === 'MONGODB_DISCONNECTED') return 'Database disconnected';
  if (raw.startsWith('REDIS_')) return 'Redis not configured';
  if (raw.startsWith('OUTBOX_DEAD_LETTER:')) return `${raw.split(':')[1] || ''} dead-letter jobs`;
  if (raw.startsWith('FAILED_WEBHOOKS:')) return `${raw.split(':')[1] || ''} failed webhooks`;
  if (raw === 'HIGH_5XX_ERROR_RATE') return 'Elevated 5xx error rate';
  return raw.replace(/_/g, ' ').toLowerCase();
};

function getHealthMeta(status, isLight) {
  const map = {
    OPERATIONAL: {
      pill: isLight ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
      dot: 'bg-emerald-500',
      label: 'Operational',
    },
    DEGRADED: {
      pill: isLight ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-amber-500/10 text-amber-300 border-amber-500/25',
      dot: 'bg-amber-500',
      label: 'Degraded',
    },
    PARTIAL_OUTAGE: {
      pill: isLight ? 'bg-orange-50 text-orange-800 border-orange-200' : 'bg-orange-500/10 text-orange-300 border-orange-500/25',
      dot: 'bg-orange-500',
      label: 'Partial Outage',
    },
    MAJOR_OUTAGE: {
      pill: isLight ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-rose-500/10 text-rose-300 border-rose-500/25',
      dot: 'bg-rose-500',
      label: 'Major Outage',
    },
    MAINTENANCE: {
      pill: isLight ? 'bg-sky-50 text-sky-800 border-sky-200' : 'bg-sky-500/10 text-sky-300 border-sky-500/25',
      dot: 'bg-sky-500',
      label: 'Maintenance',
    },
    UNKNOWN: {
      pill: isLight ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-zinc-500/10 text-zinc-300 border-zinc-500/25',
      dot: 'bg-slate-400',
      label: 'Unknown',
    },
  };
  return map[status] || map.UNKNOWN;
}

function getInfraMeta(status, isLight) {
  const map = {
    OPERATIONAL: { dot: 'bg-emerald-500', text: isLight ? 'text-emerald-700' : 'text-emerald-300', label: 'Operational' },
    DEGRADED: { dot: 'bg-amber-500', text: isLight ? 'text-amber-700' : 'text-amber-300', label: 'Degraded' },
    OUTAGE: { dot: 'bg-rose-500', text: isLight ? 'text-rose-700' : 'text-rose-300', label: 'Outage' },
    NOT_MONITORED: { dot: 'bg-slate-400', text: 'text-[var(--text-muted)]', label: 'Not configured' },
    UNKNOWN: { dot: 'bg-slate-400', text: 'text-[var(--text-muted)]', label: 'Unavailable' },
  };
  return map[status] || map.UNKNOWN;
}

function DeltaLabel({ pct }) {
  if (pct === null || pct === undefined || Number.isNaN(Number(pct))) {
    return <span className="text-[11px] text-[var(--text-muted)]">No baseline</span>;
  }
  const num = Number(pct);
  const positive = num >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-medium mm-tabular ${positive ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
      {positive ? <TrendingUp className="h-3 w-3" aria-hidden="true" /> : <TrendingDown className="h-3 w-3" aria-hidden="true" />}
      {positive ? '+' : ''}{num}%
    </span>
  );
}

/**
 * Deduplicates Y-axis integer ticks so small datasets (e.g. max=1) show [1, 0]
 * instead of repeated [1, 1, 0].
 */
function buildYAxisTicks(maxVal, isInteger = true) {
  if (maxVal <= 0) return [0];
  if (isInteger && maxVal === 1) return [1, 0];
  const mid = Math.round(maxVal / 2);
  const ticks = [maxVal, mid, 0];
  return ticks.filter((v, i, arr) => i === 0 || v !== arr[i - 1]);
}

function CompactBarChart({
  title,
  subtitle,
  data = [],
  valueKey = 'value',
  valueFormatter = formatNumber,
  isInteger = false,
  barColor = '#D62E1F',
  emptyText = 'No activity in selected window',
  heightClass = 'h-32',
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const values = data.map((d) => Number(d[valueKey] || 0));
  const total = values.reduce((sum, v) => sum + v, 0);
  const maxVal = Math.max(...values, 0);
  const hasData = total > 0 && maxVal > 0;
  const yTicks = useMemo(() => buildYAxisTicks(maxVal, isInteger), [maxVal, isInteger]);
  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="flex flex-col gap-2 min-w-0">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold text-[var(--text-primary)] truncate">{title}</h3>
          <p className="text-[11px] text-[var(--text-muted)] truncate">{subtitle}</p>
        </div>
        <div className="text-right shrink-0">
          <span className="text-[15px] font-semibold text-[var(--text-primary)] mm-tabular block leading-tight">
            {hovered ? valueFormatter(Number(hovered[valueKey] || 0)) : valueFormatter(total)}
          </span>
          <span className="text-[10px] text-[var(--text-muted)] block leading-tight">
            {hovered ? hovered.label : 'Period total'}
          </span>
        </div>
      </div>

      {data.length === 0 || !hasData ? (
        <div className={`${heightClass} rounded border border-dashed border-[var(--border-primary)] bg-[var(--bg-elevated)] flex flex-col items-center justify-center text-center px-3`}>
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">{emptyText}</p>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">0 recorded events in this period</p>
        </div>
      ) : (
        <div className="space-y-1">
          <div className="flex gap-2 items-stretch">
            <div className="flex flex-col justify-between text-[10px] text-[var(--text-muted)] mm-tabular py-0.5 select-none min-w-[38px] text-right leading-none">
              {yTicks.map((t) => (
                <span key={t}>{valueFormatter(t)}</span>
              ))}
            </div>

            <div className={`relative flex-1 ${heightClass} flex items-end gap-[2px] border-b border-[var(--border-primary)]`}>
              {yTicks.length >= 2 && (
                <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-[var(--border-secondary)]" />
              )}
              {yTicks.length === 3 && (
                <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--border-secondary)]" />
              )}
              {data.map((item, idx) => {
                const val = Number(item[valueKey] || 0);
                const pct = val > 0 ? Math.max((val / maxVal) * 100, 6) : 0;
                const isActive = hoveredIdx === idx;
                return (
                  <button
                    key={item.date || idx}
                    type="button"
                    aria-label={`${item.label}: ${valueFormatter(val)}`}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx(null)}
                    className="relative z-10 flex-1 min-w-[3px] h-full flex items-end cursor-default focus:outline-none"
                  >
                    {val > 0 && (
                      <div
                        className={`w-full rounded-t-[2px] transition-opacity ${isActive ? 'opacity-100 ring-1 ring-[var(--text-primary)]/20' : 'opacity-85 hover:opacity-100'}`}
                        style={{ height: `${pct}%`, backgroundColor: barColor }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] pl-[46px] mm-tabular">
            <span>{data[0]?.label}</span>
            {data.length > 2 && <span>{data[Math.floor(data.length / 2)]?.label}</span>}
            <span>{data[data.length - 1]?.label}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-3 motion-safe:animate-pulse">
      <div className="h-9 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)]" />
      <div className="h-20 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)]" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-8 h-64 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)]" />
        <div className="lg:col-span-4 h-64 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)]" />
      </div>
      <div className="h-32 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)]" />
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
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';

  const [analyticsTab, setAnalyticsTab] = useState('saas');
  const [alertSeverityFilter, setAlertSeverityFilter] = useState('all');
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
  const healthMeta = getHealthMeta(health.status, isLight);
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

  const filteredAlerts = useMemo(() => {
    if (alertSeverityFilter === 'all') return alerts;
    return alerts.filter((a) => a.severity === alertSeverityFilter);
  }, [alerts, alertSeverityFilter]);

  const alertCounts = useMemo(() => ({
    critical: alerts.filter((a) => a.severity === 'critical').length,
    warning: alerts.filter((a) => a.severity === 'warning').length,
    info: alerts.filter((a) => a.severity === 'info').length,
  }), [alerts]);

  const humanDegradedReasons = useMemo(
    () => (health.degradedReasons || []).map(formatDegradedReason).filter(Boolean),
    [health.degradedReasons]
  );

  const handleGymSort = (col) => {
    if (!onChangeGymQuery) return;
    const nextDir = gymQuery.gymSortBy === col && gymQuery.gymSortDir === 'desc' ? 'asc' : 'desc';
    onChangeGymQuery((prev) => ({ ...prev, gymSortBy: col, gymSortDir: nextDir, gymPage: 1 }));
  };

  const renderSortIcon = (col) => {
    if (gymQuery.gymSortBy !== col) return <ArrowUpDown className="h-3 w-3 opacity-40" aria-hidden="true" />;
    return gymQuery.gymSortDir === 'asc'
      ? <ArrowUp className="h-3 w-3 text-[#D62E1F]" aria-hidden="true" />
      : <ArrowDown className="h-3 w-3 text-[#D62E1F]" aria-hidden="true" />;
  };

  const primaryKpis = [
    {
      label: 'Registered gyms',
      value: formatNumber(saas.totalGyms),
      sub: `${formatNumber(saas.suspendedGyms ?? 0)} susp. · ${formatNumber(saas.inactiveGyms ?? 0)} inact.`,
      tooltip: 'Active/non-archived gyms in the selected environment.',
      section: 'tenants',
    },
    {
      label: 'Active gyms',
      value: formatNumber(saas.activeGyms),
      sub: `${formatNumber(saas.newRegistrations ?? 0)} new (${periodDays === 'custom' ? 'window' : `${periodDays}d`})`,
      tooltip: 'Gyms with active platform status.',
      section: 'tenants',
    },
    {
      label: 'Paying gyms',
      value: formatNumber(saas.payingGyms),
      sub: saas.arpu !== null && saas.arpu !== undefined ? `ARPU ${formatCurrency(saas.arpu)}` : 'No paid plans',
      tooltip: 'Gyms on an active paid SaaS subscription.',
      section: 'plans',
    },
    {
      label: 'Trial gyms',
      value: formatNumber(saas.trialGyms),
      sub: saas.trialToPaidRatePct !== null && saas.trialToPaidRatePct !== undefined ? `${saas.trialToPaidRatePct}% conv.` : 'Trialing',
      tooltip: 'Gyms currently in trial status.',
      section: 'tenants',
    },
    {
      label: isSandbox ? 'Sandbox MRR' : 'MRR',
      value: formatCurrency(saas.mrr),
      sub: saas.byEnvironment
        ? isSandbox
          ? `Live ${formatCurrency(saas.byEnvironment.live?.mrr)}`
          : `Sbx ${formatCurrency(saas.byEnvironment.sandbox?.mrr)}`
        : isSandbox
          ? 'Simulated'
          : 'Recurring monthly',
      tooltip: 'Normalized monthly recurring revenue from active paid subscriptions.',
      section: 'revenue',
    },
    {
      label: isSandbox ? 'Sandbox ARR' : 'ARR',
      value: formatCurrency(saas.arr),
      sub: 'Annualized (12×)',
      tooltip: 'Annualized Monthly Recurring Revenue (MRR × 12).',
      section: 'revenue',
    },
  ];

  const inlineMetrics = [
    { label: 'Renewals (7d)', value: formatNumber(saas.expiringSubscriptions), section: 'tenants' },
    { label: 'Expired', value: formatNumber(saas.expiredSubscriptions), section: 'tenants' },
    { label: 'Failed pay', value: formatNumber(saas.failedPaymentsCount), section: 'revenue', alert: (saas.failedPaymentsCount || 0) > 0 },
    { label: 'Open invoices', value: `${formatNumber(saasRev.outstandingInvoicesCount ?? saas.outstandingInvoicesCount ?? 0)} · ${formatCurrency(saasRev.outstandingInvoicesAmount ?? saas.outstandingInvoicesAmount ?? 0)}`, section: 'revenue' },
    { label: 'Cancelled', value: formatNumber(saas.cancelledSubscriptions), section: 'tenants' },
    { label: 'Churn', value: saas.churnRatePct !== null && saas.churnRatePct !== undefined ? `${saas.churnRatePct}%` : '—', section: 'revenue' },
  ];

  const fleetCounts = fleetSummary.data?.counts || {};
  const fleetOk = fleetSummary.status === 'ok';
  const migOk = migrationSummary.status === 'ok';

  return (
    <div className="space-y-3.5">
      {/* 1. Compact Sticky Header */}
      <header className="sticky top-0 z-20 bg-[var(--bg-primary)] pt-0.5 pb-2.5 border-b border-[var(--border-primary)] flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div className="min-w-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h1 className="text-[20px] leading-tight font-semibold tracking-tight text-[var(--text-primary)]">
            Platform overview
          </h1>
          <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${
            isSandbox
              ? 'border-[var(--banner-warning-border)] bg-[var(--banner-warning-bg)] text-[var(--banner-warning-text)]'
              : 'border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-secondary)]'
          }`}>
            {isSandbox && <FlaskConical className="h-3 w-3" aria-hidden="true" />}
            {environment === 'LIVE' ? 'Production' : environment === 'SANDBOX' ? 'Sandbox' : 'All gyms'}
          </span>
          <span className="text-[11px] text-[var(--text-muted)] mm-tabular">
            {dateRange.from && dateRange.to ? `${dateRange.from} – ${dateRange.to}` : 'Current window'}
            {lastRefreshedAt && ` · Updated ${formatTimestamp(lastRefreshedAt)}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {onChangeEnvironment && (
            <select
              aria-label="Dashboard environment"
              value={environment}
              onChange={(e) => onChangeEnvironment(e.target.value)}
              className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] focus:outline-none focus:border-[#D62E1F]"
            >
              <option value="LIVE">Production Gyms</option>
              <option value="SANDBOX">Sandbox Test Gyms</option>
              <option value="ALL">All Gyms</option>
            </select>
          )}

          <div className="inline-flex items-center rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-0.5 text-[12px]">
            {[7, 30, 90].map((d) => {
              const active = periodDays === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChangePeriod(d)}
                  className={`rounded px-2 py-0.5 font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                  }`}
                >
                  {d}d
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onChangePeriod('custom')}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium cursor-pointer transition-colors ${
                periodDays === 'custom'
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              <Calendar className="h-3 w-3" aria-hidden="true" /> Custom
            </button>
          </div>

          {periodDays === 'custom' && onChangeCustomRange && (
            <div className="flex items-center gap-1">
              <input
                type="date"
                aria-label="Custom start date"
                value={customRange.from}
                onChange={(e) => onChangeCustomRange({ ...customRange, from: e.target.value })}
                className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2 text-[11px] text-[var(--text-primary)]"
              />
              <span className="text-[11px] text-[var(--text-muted)]">–</span>
              <input
                type="date"
                aria-label="Custom end date"
                value={customRange.to}
                onChange={(e) => onChangeCustomRange({ ...customRange, to: e.target.value })}
                className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2 text-[11px] text-[var(--text-primary)]"
              />
            </div>
          )}

          <button
            type="button"
            disabled={exporting}
            onClick={onExportCsv}
            className="h-8 inline-flex items-center gap-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export'}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="h-8 inline-flex items-center gap-1 rounded-md bg-[#D62E1F] hover:bg-[#BE2618] px-3 text-[12px] font-medium text-white cursor-pointer transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" /> Refresh
          </button>
        </div>
      </header>

      {/* Compact Non-Live Indicator */}
      {environment !== 'LIVE' && (
        <div className="rounded border px-3 py-1 flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[var(--banner-warning-bg)] border-[var(--banner-warning-border)] text-[var(--banner-warning-text)]">
          <span className="flex items-center gap-1.5 font-medium">
            <FlaskConical className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
            {isSandbox
              ? 'Sandbox mode — Test gyms and simulated revenue only. Production totals exclude sandbox data.'
              : 'All gyms view — Production and sandbox accounts combined (archived gyms excluded from totals).'}
          </span>
          <button
            type="button"
            onClick={() => onChangeEnvironment('LIVE')}
            className="rounded border border-[var(--banner-warning-border)] bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-semibold text-[var(--banner-warning-text)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0 transition-colors"
          >
            Switch to Production
          </button>
        </div>
      )}

      {loading && !dashboard && <DashboardSkeleton />}

      {!loading && error && !dashboard && (
        <div className="rounded-md border border-rose-500/35 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold text-[var(--danger)]">Unable to load platform overview</h2>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="h-8 inline-flex items-center gap-1.5 rounded-md bg-[#D62E1F] px-3 text-[12px] font-medium text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {dashboard && (
        <>
          {error && (
            <div role="alert" className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 flex items-center justify-between gap-3 text-[12px] text-[var(--danger)]">
              <span>Showing last known data — refresh failed: {error}</span>
              <button type="button" onClick={onRefresh} className="font-semibold underline cursor-pointer shrink-0">Retry</button>
            </div>
          )}

          {/* 2. Platform Health & Critical Status Strip */}
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 min-w-0">
              <span className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold ${healthMeta.pill}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${healthMeta.dot}`} />
                {health.label || healthMeta.label}
              </span>
              <span className="text-[var(--text-secondary)] mm-tabular">
                Critical: <strong className={health.criticalIncidents > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'}>{health.criticalIncidents ?? 0}</strong>
              </span>
              <span className="text-[var(--text-secondary)] mm-tabular">
                Warnings: <strong className={alertCounts.warning > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]'}>{alertCounts.warning}</strong>
              </span>
              {humanDegradedReasons.length > 0 && (
                <span title={(health.degradedReasons || []).join(', ')} className="text-[var(--warning)] font-medium truncate">
                  · {humanDegradedReasons.slice(0, 2).join(' · ')}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSelectSection('health')}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0"
            >
              System health <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          {/* 3. Essential SaaS KPIs (Single Unified Panel + Inline Operational Bar) */}
          <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="SaaS performance">
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[var(--border-secondary)]">
              {primaryKpis.map((kpi) => (
                <button
                  key={kpi.label}
                  type="button"
                  title={kpi.tooltip}
                  onClick={() => onSelectSection(kpi.section)}
                  className="text-left px-3.5 py-3 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer flex flex-col justify-between min-w-0"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-medium text-[var(--text-muted)] truncate">{kpi.label}</span>
                    <Info className="h-3 w-3 text-[var(--text-muted)] opacity-50 shrink-0" aria-hidden="true" />
                  </div>
                  <div className="mt-1.5 text-[22px] leading-none font-semibold tracking-tight text-[var(--text-primary)] mm-tabular">
                    {kpi.value}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-muted)] truncate">{kpi.sub}</div>
                </button>
              ))}
            </div>
            <div className="border-t border-[var(--border-secondary)] bg-[var(--bg-elevated)]/60 px-3.5 py-1.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px]">
              {inlineMetrics.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => onSelectSection(m.section)}
                  className="inline-flex items-center gap-1.5 hover:underline cursor-pointer"
                >
                  <span className="text-[var(--text-muted)]">{m.label}:</span>
                  <strong className={`font-semibold mm-tabular ${m.alert ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'}`}>
                    {m.value}
                  </strong>
                </button>
              ))}
            </div>
          </section>

          {/* 4. Side-by-Side Primary Row: Revenue Analytics + Requires Attention */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
            {/* Revenue & Business Analytics */}
            <section className="lg:col-span-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] flex flex-col overflow-hidden" aria-label="Revenue and business analytics">
              <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Revenue &amp; growth analytics</h2>
                  <span className="text-[11px] text-[var(--text-muted)] hidden sm:inline">
                    ({periodDays === 'custom' ? 'custom' : `${periodDays}d`})
                  </span>
                </div>
                <div className="inline-flex rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                  {[
                    { id: 'saas', label: 'SaaS & Signups' },
                    { id: 'plans', label: 'Plans' },
                    { id: 'ecosystem', label: 'Ecosystem' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setAnalyticsTab(t.id)}
                      className={`rounded px-2.5 py-0.5 font-medium cursor-pointer transition-colors ${
                        analyticsTab === t.id
                          ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 flex-1">
                {analyticsTab === 'saas' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <CompactBarChart
                      title={isSandbox ? 'Sandbox SaaS collections' : 'SaaS revenue trend'}
                      subtitle="Confirmed subscription payments"
                      data={analytics.saasRevenueTrend || []}
                      valueFormatter={(v) => formatCurrency(v)}
                      barColor="#10B981"
                      emptyText="No confirmed SaaS payments"
                    />
                    <CompactBarChart
                      title="Gym registrations"
                      subtitle="New gym organizations"
                      data={analytics.gymRegistrationTrend || []}
                      valueKey="registrations"
                      isInteger
                      barColor="#D62E1F"
                      emptyText="No new gym registrations"
                    />
                  </div>
                )}

                {analyticsTab === 'plans' && (
                  <div className="space-y-2.5">
                    {(analytics.planDistribution || []).length === 0 ? (
                      <p className="text-[12px] text-[var(--text-muted)] py-6 text-center">No subscription plans configured.</p>
                    ) : (
                      (() => {
                        const list = analytics.planDistribution || [];
                        const maxGyms = Math.max(...list.map((p) => p.totalGyms || 0), 1);
                        return list.map((plan) => {
                          const pct = Math.round(((plan.totalGyms || 0) / maxGyms) * 100);
                          return (
                            <div key={plan.planId} className="space-y-1">
                              <div className="flex items-center justify-between text-[12px]">
                                <span className="font-medium text-[var(--text-primary)]">{plan.planName}</span>
                                <span className="text-[var(--text-secondary)] mm-tabular">
                                  {plan.totalGyms} gyms ({plan.activeGyms} paid · {plan.trialingGyms} trial) ·{' '}
                                  <strong className="text-[var(--text-primary)]">{formatCurrency(plan.mrrContribution)}/mo</strong>
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-[var(--bg-muted)] overflow-hidden">
                                <div className="h-full rounded-full bg-[#D62E1F]" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        });
                      })()
                    )}
                  </div>
                )}

                {analyticsTab === 'ecosystem' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <CompactBarChart
                      title="Memberships"
                      subtitle={`+${ecosystem.memberships?.newInPeriod ?? 0} new · ${ecosystem.memberships?.renewalsInPeriod ?? 0} ren.`}
                      data={analytics.gymEcosystemTrends?.membershipTrend || []}
                      isInteger
                      barColor="#D62E1F"
                    />
                    <CompactBarChart
                      title="Gym collections"
                      subtitle="Member payments"
                      data={analytics.gymEcosystemTrends?.gymRevenueTrend || []}
                      valueFormatter={(v) => formatCurrency(v)}
                      barColor="#10B981"
                    />
                    <CompactBarChart
                      title="Attendance"
                      subtitle="Daily check-ins"
                      data={analytics.gymEcosystemTrends?.attendanceTrend || []}
                      isInteger
                      barColor="#F59E0B"
                    />
                  </div>
                )}
              </div>

              {/* Compact Revenue Summary Footer (replaces 2 separate tall cards) */}
              <div className="border-t border-[var(--border-secondary)] bg-[var(--bg-elevated)]/40 px-4 py-2.5 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-x-4 gap-y-2 text-[11px]">
                <div>
                  <span className="text-[var(--text-muted)] block whitespace-nowrap">{isSandbox ? 'Sandbox period' : 'SaaS period'}</span>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <strong className="text-[13px] font-semibold text-[var(--text-primary)] mm-tabular">{formatCurrency(saasRev.confirmedCollectedInPeriod)}</strong>
                    <DeltaLabel pct={saasRev.confirmedCollectedInPeriodPct} />
                  </div>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block whitespace-nowrap">SaaS all-time</span>
                  <strong className="text-[13px] font-semibold text-[var(--text-primary)] mm-tabular block mt-0.5">{formatCurrency(saasRev.confirmedCollectedAllTime)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block whitespace-nowrap">Refunds</span>
                  <strong className="text-[13px] font-semibold text-[var(--text-primary)] mm-tabular block mt-0.5">{formatCurrency(saasRev.refundedInPeriod)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block whitespace-nowrap">Member period</span>
                  <strong className="text-[13px] font-semibold text-[var(--text-primary)] mm-tabular block mt-0.5">{formatCurrency(gymRev.confirmedCollectionsInPeriod)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block whitespace-nowrap">Member month</span>
                  <strong className="text-[13px] font-semibold text-[var(--text-primary)] mm-tabular block mt-0.5">{formatCurrency(gymRev.confirmedCollectionsMonth)}</strong>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <span className="text-[var(--text-muted)] block whitespace-nowrap">Member total</span>
                    <strong className="text-[13px] font-semibold text-[var(--text-primary)] mm-tabular block mt-0.5">{formatCurrency(gymRev.confirmedCollectionsTotal)}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectSection('revenue')}
                    className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0"
                  >
                    Ledger →
                  </button>
                </div>
              </div>
            </section>

            {/* Requires Attention (Side-by-side Inbox) */}
            <section className="lg:col-span-4 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] flex flex-col overflow-hidden" aria-label="Requires attention">
              <div className="px-3.5 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Requires attention</h2>
                  <span className="rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] mm-tabular">
                    {alerts.length}
                  </span>
                </div>
                {alerts.length > 0 && (
                  <div className="inline-flex items-center rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-0.5 text-[10px]">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'critical', label: `Crit (${alertCounts.critical})` },
                      { id: 'warning', label: `Warn (${alertCounts.warning})` },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setAlertSeverityFilter(tab.id)}
                        className={`rounded px-1.5 py-0.5 font-medium cursor-pointer transition-colors ${
                          alertSeverityFilter === tab.id
                            ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {filteredAlerts.length === 0 ? (
                <div className="flex-1 p-5 flex flex-col items-center justify-center text-center gap-1.5">
                  <CheckCircle2 className="h-5 w-5 text-[var(--success)]" aria-hidden="true" />
                  <p className="text-[12px] font-medium text-[var(--text-primary)]">All clear</p>
                  <p className="text-[11px] text-[var(--text-muted)]">No actionable alerts in this view.</p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-secondary)] flex-1 max-h-[260px] overflow-y-auto">
                  {filteredAlerts.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onSelectSection(a.section || 'tenants')}
                      className="w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-2.5 text-[12px] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        {a.severity === 'critical' ? (
                          <AlertCircle className="h-3.5 w-3.5 text-[var(--danger)] shrink-0 mt-0.5" aria-hidden="true" />
                        ) : a.severity === 'warning' ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-[var(--warning)] shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <Info className="h-3.5 w-3.5 text-[var(--info)] shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <span className="font-medium text-[var(--text-primary)] block leading-snug">{a.title}</span>
                          <span className="text-[10px] text-[var(--text-muted)] uppercase tracking-wide">{a.scope || environment}</span>
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* 5. Consolidated Operational Health (Infrastructure + Biometric Fleet & Connect + Migrations) */}
          <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Operational health">
            <div className="px-4 py-2 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Operational health &amp; fleet telemetry</h2>
              <button
                type="button"
                onClick={() => onSelectSection('health')}
                className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                Full diagnostics →
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-secondary)]">
              {/* Core Infrastructure */}
              <div className="lg:col-span-6 p-3.5 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Core infrastructure</div>
                <div className="divide-y divide-[var(--border-secondary)]">
                  {infraItems.map((item) => {
                    const meta = getInfraMeta(item.status, isLight);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => onSelectSection(item.section || 'health')}
                        className="w-full text-left py-1.5 flex items-center justify-between gap-3 text-[12px] hover:bg-[var(--bg-hover)] rounded px-1.5 -mx-1.5 transition-colors cursor-pointer"
                      >
                        <span className="font-medium text-[var(--text-primary)] whitespace-nowrap">{item.label}</span>
                        <span className="text-[var(--text-muted)] truncate flex-1 text-right hidden sm:inline">{item.summary || '—'}</span>
                        <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium shrink-0 ${meta.text}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                          {meta.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Biometric Fleet & GymOS Connect */}
              <div className="lg:col-span-3 p-3.5 flex flex-col justify-between gap-2.5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      <Server className="h-3 w-3" aria-hidden="true" /> Biometric Fleet
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">(Platform-wide)</span>
                  </div>
                  {fleetSummary.status === 'loading' ? (
                    <div className="text-[12px] text-[var(--text-muted)] py-2">Loading fleet telemetry…</div>
                  ) : fleetSummary.status === 'error' ? (
                    <div className="text-[12px] text-[var(--danger)] py-2">Fleet summary unavailable</div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded border border-[var(--border-secondary)] bg-[var(--bg-elevated)]/50 px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block">Devices online</span>
                        <strong className="text-[14px] font-semibold text-[var(--text-primary)] mm-tabular">
                          {formatNumber(fleetCounts.online)} / {formatNumber(fleetCounts.totalDevices)}
                        </strong>
                      </div>
                      <div className="rounded border border-[var(--border-secondary)] bg-[var(--bg-elevated)]/50 px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block">Bridges online</span>
                        <strong className="text-[14px] font-semibold text-[var(--text-primary)] mm-tabular">
                          {formatNumber(fleetCounts.onlineBridges)}
                        </strong>
                      </div>
                      <div className="rounded border border-[var(--border-secondary)] bg-[var(--bg-elevated)]/50 px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block">Outdated bridges</span>
                        <strong className={`text-[14px] font-semibold mm-tabular ${(fleetCounts.outdatedBridges || 0) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]'}`}>
                          {formatNumber(fleetCounts.outdatedBridges)}
                        </strong>
                      </div>
                      <div className="rounded border border-[var(--border-secondary)] bg-[var(--bg-elevated)]/50 px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block">Failed cmds</span>
                        <strong className={`text-[14px] font-semibold mm-tabular ${(fleetCounts.failedCommands || 0) > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'}`}>
                          {formatNumber(fleetCounts.failedCommands ?? 0)}
                        </strong>
                      </div>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSection('devices')}
                  className="text-left text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  Manage device fleet →
                </button>
              </div>

              {/* Migration Oversight */}
              <div className="lg:col-span-3 p-3.5 flex flex-col justify-between gap-2.5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      <GitMerge className="h-3 w-3" aria-hidden="true" /> Migrations
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">(Platform-wide)</span>
                  </div>
                  {migrationSummary.status === 'loading' ? (
                    <div className="text-[12px] text-[var(--text-muted)] py-2">Loading migrations…</div>
                  ) : migrationSummary.status === 'error' ? (
                    <div className="text-[12px] text-[var(--danger)] py-2">Migration summary unavailable</div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded border border-[var(--border-secondary)] bg-[var(--bg-elevated)]/50 px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block">Sessions tracked</span>
                        <strong className="text-[14px] font-semibold text-[var(--text-primary)] mm-tabular">
                          {formatNumber(migrationSummary.data?.total)}
                        </strong>
                      </div>
                      <div className="rounded border border-[var(--border-secondary)] bg-[var(--bg-elevated)]/50 px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block">Pending enrolls</span>
                        <strong className="text-[14px] font-semibold text-[var(--text-primary)] mm-tabular">
                          {fleetOk ? formatNumber(fleetCounts.pendingEnrollments) : '—'}
                        </strong>
                      </div>
                    </div>
                  )}
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {migOk ? 'Cross-tenant migration and biometric enrollment oversight.' : 'Retry refresh to restore telemetry.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSection('operations')}
                  className="text-left text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  Open operations →
                </button>
              </div>
            </div>
          </section>

          {/* 6. Gym Ecosystem Compact Summary */}
          <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Gym ecosystem">
            <div className="px-4 py-2 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Gym ecosystem</h2>
                <span className="text-[11px] text-[var(--text-muted)]">Active non-archived operational totals</span>
              </div>
              {ecosystem.members?.unassignedBranch > 0 && (
                <span className="text-[11px] font-medium text-[var(--warning)]">
                  {ecosystem.members.unassignedBranch} member(s) unassigned to branch
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)]">
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">Branches</div>
                <div className="mt-0.5 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular leading-tight">{formatNumber(ecosystem.branches?.total)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{ecosystem.branches?.active ?? 0} active · {ecosystem.branches?.inactive ?? 0} inact.</div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">Members</div>
                <div className="mt-0.5 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular leading-tight">{formatNumber(ecosystem.members?.total)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{ecosystem.members?.active ?? 0} active · {ecosystem.members?.inactive ?? 0} inact.</div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">Memberships</div>
                <div className="mt-0.5 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular leading-tight">{formatNumber(ecosystem.memberships?.active)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{ecosystem.memberships?.expiringSoon ?? 0} exp. 7d · {ecosystem.memberships?.expired ?? 0} expired</div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">Staff / Trainers</div>
                <div className="mt-0.5 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular leading-tight">{formatNumber(ecosystem.staff?.totalEmployees)} / {formatNumber(ecosystem.staff?.trainers)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{ecosystem.staff?.activeEmployees ?? 0} active staff</div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">Today&apos;s attendance</div>
                <div className="mt-0.5 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular leading-tight">{formatNumber(ecosystem.attendanceToday?.checkIns)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{ecosystem.attendanceToday?.currentlyActive ?? 0} inside now</div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">Collections (month)</div>
                <div className="mt-0.5 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular leading-tight">{formatCurrency(gymRev.confirmedCollectionsMonth)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{formatNumber(gymRev.paymentCountInPeriod)} payments</div>
              </div>
            </div>
          </section>

          {/* 7. Gym Directory */}
          <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Gyms and branches">
            <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Gyms &amp; branches</h2>
                <span className="text-[11px] text-[var(--text-muted)] mm-tabular">{gymsOverview.pagination?.total ?? 0} in scope</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (onChangeGymQuery) onChangeGymQuery((p) => ({ ...p, gymSearch: searchDraft, gymPage: 1 }));
                  }}
                  className="relative"
                >
                  <Search className="h-3 w-3 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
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
                    className="h-7 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] pl-7 pr-2.5 text-[12px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[#D62E1F]"
                  />
                </form>
                <select
                  aria-label="Filter gym status"
                  value={gymQuery.gymStatus}
                  onChange={(e) => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymStatus: e.target.value, gymPage: 1 }))}
                  className="h-7 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-2 text-[12px] text-[var(--text-primary)]"
                >
                  <option value="ALL">All statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="TRIALING">Trialing</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="EXPIRED">Expired</option>
                </select>
                <button
                  type="button"
                  onClick={() => onSelectSection('tenants')}
                  className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0 ml-1"
                >
                  View all →
                </button>
              </div>
            </div>

            {(gymsOverview.items || []).length === 0 ? (
              <div className="p-6 text-center text-[12px] text-[var(--text-muted)]">
                No gyms match the current environment or filter criteria.
              </div>
            ) : (
              <>
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-[12px]">
                    <thead>
                      <tr className="border-b border-[var(--border-secondary)] text-left text-[11px] font-medium text-[var(--text-muted)] bg-[var(--bg-elevated)]/40">
                        <th className="py-2 pl-4 pr-3">
                          <button type="button" onClick={() => handleGymSort('name')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Gym {renderSortIcon('name')}
                          </button>
                        </th>
                        <th className="py-2 px-2.5">Env</th>
                        <th className="py-2 px-2.5">Location</th>
                        <th className="py-2 px-2.5">Plan</th>
                        <th className="py-2 px-2.5 text-right">
                          <button type="button" onClick={() => handleGymSort('branches')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Branches {renderSortIcon('branches')}
                          </button>
                        </th>
                        <th className="py-2 px-2.5 text-right">
                          <button type="button" onClick={() => handleGymSort('members')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Members {renderSortIcon('members')}
                          </button>
                        </th>
                        <th className="py-2 px-2.5">Connectivity</th>
                        <th className="py-2 px-2.5">
                          <button type="button" onClick={() => handleGymSort('lastActivity')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Last activity {renderSortIcon('lastActivity')}
                          </button>
                        </th>
                        <th className="py-2 pl-2.5 pr-4">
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
                          className="hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                        >
                          <td className="py-2 pl-4 pr-3 font-medium text-[var(--text-primary)]">{g.name}</td>
                          <td className="py-2 px-2.5">
                            <span className={`text-[10px] font-medium rounded border px-1.5 py-0.5 ${
                              g.environment === 'SANDBOX'
                                ? 'border-[var(--banner-warning-border)] bg-[var(--banner-warning-bg)] text-[var(--banner-warning-text)]'
                                : 'border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                            }`}>
                              {g.environment === 'SANDBOX' ? 'Sandbox' : 'Live'}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-[var(--text-secondary)]">{g.location}</td>
                          <td className="py-2 px-2.5">
                            <span className="text-[var(--text-primary)]">{g.planName}</span>
                            <span className="text-[11px] text-[var(--text-muted)] ml-1">({g.subscriptionStatus})</span>
                          </td>
                          <td className="py-2 px-2.5 text-right mm-tabular text-[var(--text-primary)]">{g.branchCount}</td>
                          <td className="py-2 px-2.5 text-right mm-tabular text-[var(--text-primary)]">
                            {g.memberCount} <span className="text-[var(--text-muted)]">({g.activeMemberships})</span>
                          </td>
                          <td className="py-2 px-2.5 text-[11px] text-[var(--text-secondary)] mm-tabular">
                            {g.devicesOnline}/{g.devicesTotal} dev · {g.bridgesOnline}/{g.bridgesTotal} br
                          </td>
                          <td className="py-2 px-2.5 text-[11px] text-[var(--text-muted)] mm-tabular">{formatTimestamp(g.lastActivityAt)}</td>
                          <td className="py-2 pl-2.5 pr-4">
                            <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                              g.status === 'ACTIVE' ? 'text-[var(--success)]' : 'text-[var(--danger)]'
                            }`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${g.status === 'ACTIVE' ? 'bg-[var(--success)]' : 'bg-[var(--danger)]'}`} />
                              {g.status === 'ACTIVE' ? 'Active' : g.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile / Tablet Adaptive Rows */}
                <div className="divide-y divide-[var(--border-secondary)] lg:hidden">
                  {gymsOverview.items.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => onOpenTenant(g.id)}
                      className="w-full text-left px-3.5 py-2.5 space-y-1 hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-[var(--text-primary)]">{g.name}</span>
                        <span className={`text-[11px] font-medium ${g.status === 'ACTIVE' ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                          {g.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {g.environment === 'SANDBOX' ? 'Sandbox' : 'Live'} · {g.location} · {g.planName} ({g.subscriptionStatus})
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] mm-tabular">
                        {g.branchCount} br · {g.memberCount} members · {g.devicesOnline}/{g.devicesTotal} devices
                      </div>
                    </button>
                  ))}
                </div>

                {gymsOverview.pagination?.totalPages > 1 && (
                  <div className="flex items-center justify-between px-4 py-2 border-t border-[var(--border-secondary)] text-[11px] text-[var(--text-muted)]">
                    <span>Page {gymsOverview.pagination.page} of {gymsOverview.pagination.totalPages}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page <= 1}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: Math.max(1, p.gymPage - 1) }))}
                        className="rounded border border-[var(--border-primary)] px-1.5 py-0.5 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page >= gymsOverview.pagination.totalPages}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: p.gymPage + 1 }))}
                        className="rounded border border-[var(--border-primary)] px-1.5 py-0.5 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                      >
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* 8. Recent Activity + Quick Actions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            <section className="lg:col-span-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Recent activity">
              <div className="px-4 py-2 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Recent activity</h2>
                <button
                  type="button"
                  onClick={() => onSelectSection('audit')}
                  className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  View all →
                </button>
              </div>
              {recentActivity.length === 0 ? (
                <div className="px-4 py-4 text-[12px] text-[var(--text-muted)]">No recent platform activity recorded.</div>
              ) : (
                <div className="divide-y divide-[var(--border-secondary)]">
                  {recentActivity.slice(0, 6).map((act) => (
                    <div key={act.id} className="px-4 py-2 flex items-center justify-between gap-3 text-[12px]">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Activity className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                        <span className="font-medium text-[var(--text-primary)] shrink-0">{act.type || 'Event'}</span>
                        <span className="text-[var(--text-muted)] truncate">
                          {act.name || 'Record'} · {act.branch || 'Platform'}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)] mm-tabular shrink-0">{formatTimestamp(act.timestamp)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="lg:col-span-4 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Quick actions">
              <div className="px-4 py-2 border-b border-[var(--border-secondary)]">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Quick actions</h2>
              </div>
              <div className="p-2.5 grid grid-cols-2 gap-1.5 text-[12px]">
                {[
                  { label: 'Gyms', section: 'tenants', icon: Building2 },
                  { label: 'Plans', section: 'plans', icon: CreditCard },
                  { label: 'Revenue', section: 'revenue', icon: IndianRupee },
                  { label: 'Health', section: 'health', icon: Database },
                  { label: 'Device fleet', section: 'devices', icon: Wifi },
                  { label: 'Support', section: 'support', icon: LifeBuoy },
                  { label: 'Audit logs', section: 'audit', icon: Activity },
                  { label: 'Settings', section: 'settings', icon: Settings },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.section}
                      type="button"
                      onClick={() => onSelectSection(item.section)}
                      className="px-2.5 py-2 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)]/40 hover:bg-[var(--bg-hover)] flex items-center gap-2 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                    >
                      <Icon className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
