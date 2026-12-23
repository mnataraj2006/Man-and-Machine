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
    return `Background schedulers require attention (${count})`;
  }
  if (raw === 'MONGODB_DISCONNECTED') return 'Database connection interrupted';
  if (raw.startsWith('REDIS_')) return 'Redis cache degraded';
  if (raw.startsWith('OUTBOX_DEAD_LETTER:')) return `${raw.split(':')[1] || ''} failed outbox jobs`;
  if (raw.startsWith('FAILED_WEBHOOKS:')) return `${raw.split(':')[1] || ''} failed payment webhooks`;
  if (raw === 'HIGH_5XX_ERROR_RATE') return 'Elevated API error rate';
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
      label: 'Degraded Performance',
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
    return <span className="text-[12px] text-[var(--text-muted)]">No prior baseline</span>;
  }
  const num = Number(pct);
  const positive = num >= 0;
  return (
    <span className={`inline-flex items-center gap-1 text-[12px] font-medium mm-tabular ${positive ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
      {positive ? <TrendingUp className="h-3 w-3" aria-hidden="true" /> : <TrendingDown className="h-3 w-3" aria-hidden="true" />}
      {positive ? '+' : ''}{num}% vs previous period
    </span>
  );
}

function CleanBarChart({
  title,
  subtitle,
  data = [],
  valueKey = 'value',
  valueFormatter = formatNumber,
  barColor = '#D62E1F',
  emptyText = 'No activity recorded in this period',
}) {
  const values = data.map((d) => Number(d[valueKey] || 0));
  const total = values.reduce((sum, v) => sum + v, 0);
  const maxVal = Math.max(...values, 0);
  const hasData = total > 0 && maxVal > 0;
  const midVal = Math.round(maxVal / 2);

  return (
    <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-medium text-[var(--text-primary)]">{title}</h3>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">{subtitle}</p>
        </div>
        <span className="text-[18px] font-semibold text-[var(--text-primary)] mm-tabular shrink-0">
          {valueFormatter(total)}
        </span>
      </div>

      {data.length === 0 || !hasData ? (
        <div className="h-36 rounded-lg border border-dashed border-[var(--border-primary)] bg-[var(--bg-elevated)] flex flex-col items-center justify-center text-center px-4">
          <p className="text-[13px] font-medium text-[var(--text-secondary)]">{emptyText}</p>
          <p className="text-[12px] text-[var(--text-muted)] mt-1">Zero recorded events in the selected window</p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2 items-stretch">
            <div className="flex flex-col justify-between text-[11px] text-[var(--text-muted)] mm-tabular py-0.5 select-none min-w-[36px] text-right">
              <span>{valueFormatter(maxVal)}</span>
              <span>{valueFormatter(midVal)}</span>
              <span>0</span>
            </div>

            <div className="relative flex-1 h-32 flex items-end gap-1 border-b border-[var(--border-primary)]">
              <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-[var(--border-secondary)]" />
              <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-[var(--border-secondary)]" />
              {data.map((item) => {
                const val = Number(item[valueKey] || 0);
                const pct = val > 0 ? Math.max((val / maxVal) * 100, 4) : 0;
                return (
                  <div
                    key={item.date}
                    title={`${item.label}: ${valueFormatter(val)}`}
                    className="relative z-10 flex-1 min-w-[3px] h-full flex items-end group"
                  >
                    {val > 0 && (
                      <div
                        className="w-full rounded-t-[2px] transition-opacity opacity-90 group-hover:opacity-100"
                        style={{ height: `${pct}%`, backgroundColor: barColor }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pl-11">
            <span>{data[0]?.label}</span>
            <span>{data[Math.floor(data.length / 2)]?.label}</span>
            <span>{data[data.length - 1]?.label}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 motion-safe:animate-pulse">
      <div className="h-12 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)]" />
      <div className="h-28 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)]" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="h-36 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)]" />
        <div className="h-36 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)]" />
      </div>
      <div className="h-64 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)]" />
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
    if (gymQuery.gymSortBy !== col) return <ArrowUpDown className="h-3 w-3 opacity-45" aria-hidden="true" />;
    return gymQuery.gymSortDir === 'asc'
      ? <ArrowUp className="h-3 w-3 text-[#D62E1F]" aria-hidden="true" />
      : <ArrowDown className="h-3 w-3 text-[#D62E1F]" aria-hidden="true" />;
  };

  const primaryKpis = [
    {
      label: 'Registered gyms',
      value: formatNumber(saas.totalGyms),
      sub: `${formatNumber(saas.suspendedGyms ?? 0)} suspended · ${formatNumber(saas.inactiveGyms ?? 0)} inactive`,
      tooltip: 'Total gym organizations registered in the selected environment.',
      section: 'tenants',
    },
    {
      label: 'Active gyms',
      value: formatNumber(saas.activeGyms),
      sub: 'Operational accounts',
      tooltip: 'Gyms with active platform account status.',
      section: 'tenants',
    },
    {
      label: 'Paying gyms',
      value: formatNumber(saas.payingGyms),
      sub: saas.arpu !== null && saas.arpu !== undefined ? `ARPU: ${formatCurrency(saas.arpu)}` : 'No active paid plans',
      tooltip: 'Gyms on an active paid SaaS subscription.',
      section: 'plans',
    },
    {
      label: 'Trial gyms',
      value: formatNumber(saas.trialGyms),
      sub: saas.trialToPaidRatePct !== null && saas.trialToPaidRatePct !== undefined ? `Conversion: ${saas.trialToPaidRatePct}%` : 'Trialing accounts',
      tooltip: 'Gyms currently in trial subscription status.',
      section: 'tenants',
    },
    {
      label: isSandbox ? 'Sandbox MRR' : 'Monthly recurring revenue',
      value: formatCurrency(saas.mrr),
      sub: isSandbox ? 'Simulated monthly recurring' : 'Recurring monthly subscriptions',
      tooltip: 'Normalized monthly recurring revenue from active paid subscriptions.',
      section: 'revenue',
    },
    {
      label: isSandbox ? 'Sandbox ARR' : 'Annual recurring revenue',
      value: formatCurrency(saas.arr),
      sub: 'Annualized MRR (12×)',
      tooltip: 'Annualized Monthly Recurring Revenue (MRR × 12).',
      section: 'revenue',
    },
  ];

  const secondaryMetrics = [
    { label: `New gyms (${periodDays === 'custom' ? 'period' : `${periodDays}d`})`, value: formatNumber(saas.newRegistrations), section: 'tenants' },
    { label: 'Upcoming renewals (7d)', value: formatNumber(saas.expiringSubscriptions), section: 'tenants' },
    { label: 'Expired subscriptions', value: formatNumber(saas.expiredSubscriptions), section: 'tenants' },
    { label: 'Failed payments', value: formatNumber(saas.failedPaymentsCount), section: 'revenue', alert: (saas.failedPaymentsCount || 0) > 0 },
    { label: 'Outstanding invoices', value: `${formatNumber(saas.outstandingInvoicesCount)} (${formatCurrency(saas.outstandingInvoicesAmount)})`, section: 'revenue' },
    { label: 'Cancellations', value: formatNumber(saas.cancelledSubscriptions), section: 'tenants' },
    { label: 'Customer churn', value: saas.churnRatePct !== null && saas.churnRatePct !== undefined ? `${saas.churnRatePct}%` : '—', section: 'revenue' },
    { label: 'Trial conversion', value: saas.trialToPaidRatePct !== null && saas.trialToPaidRatePct !== undefined ? `${saas.trialToPaidRatePct}%` : '—', section: 'plans' },
  ];

  return (
    <div className="space-y-6">
      {/* 1. Compact Sticky Single-Row Desktop Header with Opaque Background */}
      <header className="sticky top-0 z-20 bg-[var(--bg-primary)] pt-1 flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[var(--border-primary)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-[var(--text-primary)]">
              Platform overview
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--text-secondary)]">
              {isSandbox && <FlaskConical className="h-3 w-3 text-[#B45309]" aria-hidden="true" />}
              {environment === 'LIVE' ? 'Production' : environment === 'SANDBOX' ? 'Sandbox' : 'All gyms'}
            </span>
          </div>
          <p className="text-[13px] text-[var(--text-muted)] mt-1">
            SaaS business performance, platform health, infrastructure, and gym ecosystem
            {lastRefreshedAt && (
              <span className="ml-2 text-[var(--text-muted)]">· Updated {formatTimestamp(lastRefreshedAt)}</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
          {onChangeEnvironment && (
            <select
              aria-label="Dashboard environment"
              value={environment}
              onChange={(e) => onChangeEnvironment(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 text-[13px] font-medium text-[var(--text-primary)] focus:outline-none focus:border-[#D62E1F]"
            >
              <option value="LIVE">Production Gyms</option>
              <option value="SANDBOX">Sandbox Test Gyms</option>
              <option value="ALL">All Gyms</option>
            </select>
          )}

          <div className="inline-flex items-center rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-0.5 text-[13px]">
            {[7, 30, 90].map((d) => {
              const active = periodDays === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChangePeriod(d)}
                  className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs border border-[var(--border-primary)]'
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
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                periodDays === 'custom'
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs border border-[var(--border-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" /> Custom
            </button>
          </div>

          {periodDays === 'custom' && onChangeCustomRange && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Custom start date"
                value={customRange.from}
                onChange={(e) => onChangeCustomRange({ ...customRange, from: e.target.value })}
                className="h-9 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] text-[var(--text-primary)]"
              />
              <span className="text-[12px] text-[var(--text-muted)]">to</span>
              <input
                type="date"
                aria-label="Custom end date"
                value={customRange.to}
                onChange={(e) => onChangeCustomRange({ ...customRange, to: e.target.value })}
                className="h-9 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] text-[var(--text-primary)]"
              />
            </div>
          )}

          <button
            type="button"
            disabled={exporting}
            onClick={onExportCsv}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export'}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BE2618] px-3.5 text-[13px] font-medium text-white cursor-pointer transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" /> Refresh
          </button>
        </div>
      </header>

      {/* Compact Persistent Environment Indicator */}
      {environment !== 'LIVE' && (
        <div
          className="rounded-md border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] bg-[var(--banner-warning-bg)] border-[var(--banner-warning-border)] text-[var(--banner-warning-text)]"
        >
          <span className="flex items-center gap-1.5 font-medium">
            <FlaskConical
              className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]"
              aria-hidden="true"
            />
            {isSandbox
              ? 'Sandbox mode — Test gyms and simulated revenue only.'
              : 'All gyms view — Production and sandbox metrics separated.'}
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
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-[var(--danger)]">Unable to load platform overview</h2>
            <p className="text-[13px] text-[var(--text-secondary)]">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-4 text-[13px] font-medium text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {dashboard && (
        <>
          {error && (
            <div role="alert" className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-[13px] text-[var(--danger)]">
              <span>Showing last known data — refresh failed: {error}</span>
              <button type="button" onClick={onRefresh} className="font-medium underline cursor-pointer shrink-0">
                Retry
              </button>
            </div>
          )}

          {/* 2. Platform Health Summary Strip */}
          <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${healthMeta.pill}`}>
                <span className={`h-2 w-2 rounded-full ${healthMeta.dot}`} />
                {health.label || healthMeta.label}
              </span>
              <span className="text-[13px] text-[var(--text-secondary)]">
                Critical incidents: <strong className="font-semibold text-[var(--text-primary)] mm-tabular">{health.criticalIncidents ?? 0}</strong>
              </span>
              {humanDegradedReasons.length > 0 && (
                <span
                  title={(health.degradedReasons || []).join(', ')}
                  className="text-[13px] font-medium text-[var(--warning)]"
                >
                  {humanDegradedReasons.slice(0, 2).join(' · ')}
                </span>
              )}
              {health.checkedAt && (
                <span className="text-[12px] text-[var(--text-muted)]">
                  Checked {formatTimestamp(health.checkedAt)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSelectSection('health')}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0"
            >
              View system health <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* 2b. Compact Phase 4 Biometric Fleet & Migration Overview Strip (non-blocking, error-isolated) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
            <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  <Server className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span>Biometric Fleet &amp; Connect</span>
                  <span className="text-[10px] font-normal text-[var(--text-muted)]">(Platform-wide)</span>
                </div>
                {fleetSummary.status === 'loading' ? (
                  <div className="text-[var(--text-muted)] mt-0.5">Loading fleet telemetry…</div>
                ) : fleetSummary.status === 'error' ? (
                  <div className="text-[var(--danger)] mt-0.5">Fleet summary unavailable</div>
                ) : (
                  <div className="text-[var(--text-muted)] mt-0.5 mm-tabular">
                    Devices: <strong className="text-[var(--text-primary)]">{formatNumber(fleetSummary.data?.counts?.online)}</strong> online / {formatNumber(fleetSummary.data?.counts?.totalDevices)} total
                    {' · '}Bridges: <strong className="text-[var(--text-primary)]">{formatNumber(fleetSummary.data?.counts?.onlineBridges)}</strong> online
                    {' · '}Outdated: <strong className={fleetSummary.data?.counts?.outdatedBridges > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]'}>{formatNumber(fleetSummary.data?.counts?.outdatedBridges)}</strong>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onSelectSection('devices')}
                className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0"
              >
                Fleet
              </button>
            </div>
            <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  <GitMerge className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span>Migration Oversight</span>
                  <span className="text-[10px] font-normal text-[var(--text-muted)]">(Platform-wide)</span>
                </div>
                {migrationSummary.status === 'loading' ? (
                  <div className="text-[var(--text-muted)] mt-0.5">Loading migration sessions…</div>
                ) : migrationSummary.status === 'error' ? (
                  <div className="text-[var(--danger)] mt-0.5">Migration summary unavailable</div>
                ) : (
                  <div className="text-[var(--text-muted)] mt-0.5 mm-tabular">
                    Sessions tracked: <strong className="text-[var(--text-primary)]">{formatNumber(migrationSummary.data?.total)}</strong>
                    {' · '}Pending enrollments: <strong className="text-[var(--text-primary)]">{fleetSummary.status === 'ok' ? formatNumber(fleetSummary.data?.counts?.pendingEnrollments) : '—'}</strong>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onSelectSection('operations')}
                className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0"
              >
                Operations
              </button>
            </div>
          </div>

          {/* 3. SaaS Performance */}
          <section className="space-y-4" aria-label="SaaS performance">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">SaaS performance</h2>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  Current customer base &amp; recurring revenue · Period window {dateRange.from} to {dateRange.to}
                </p>
              </div>
              {saas.byEnvironment && (
                <div className="text-[12px] text-[var(--text-secondary)] mm-tabular">
                  Production MRR: <strong className="font-semibold text-[var(--text-primary)]">{formatCurrency(saas.byEnvironment.live?.mrr)}</strong>
                  <span className="mx-2 text-[var(--border-primary)]">·</span>
                  Sandbox MRR: <strong className="font-semibold text-[var(--warning)]">{formatCurrency(saas.byEnvironment.sandbox?.mrr)}</strong>
                </div>
              )}
            </div>

            {/* Primary 6-KPI Unified Panel */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
              {primaryKpis.map((kpi) => (
                <button
                  key={kpi.label}
                  type="button"
                  title={kpi.tooltip}
                  onClick={() => onSelectSection(kpi.section)}
                  className="text-left px-5 py-4 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[13px] font-medium text-[var(--text-secondary)]">{kpi.label}</span>
                    <Info className="h-3.5 w-3.5 text-[var(--text-muted)] opacity-60 shrink-0" aria-hidden="true" />
                  </div>
                  <div className="mt-2.5 text-[28px] leading-none font-semibold tracking-tight text-[var(--text-primary)] mm-tabular">
                    {kpi.value}
                  </div>
                  <div className="mt-2 text-[12px] text-[var(--text-muted)] leading-snug">{kpi.sub}</div>
                </button>
              ))}
            </div>

            {/* Secondary Statistics Panel */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
              {secondaryMetrics.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => onSelectSection(m.section)}
                  className="text-left px-5 py-3.5 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer border-b border-[var(--border-secondary)] sm:border-b-0"
                >
                  <div className="text-[12px] font-medium text-[var(--text-muted)]">{m.label}</div>
                  <div className={`mt-1 text-[18px] font-semibold mm-tabular ${m.alert ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'}`}>
                    {m.value}
                  </div>
                </button>
              ))}
            </div>

            {/* Separated Revenue Panels */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
                      {isSandbox ? 'GymOS sandbox revenue (simulated)' : 'GymOS revenue'}
                    </h3>
                    <p className="text-[12px] text-[var(--text-muted)]">Platform subscription &amp; billing collections</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectSection('revenue')}
                    className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0"
                  >
                    Billing details →
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-[var(--border-secondary)]">
                  <div>
                    <span className="text-[12px] text-[var(--text-muted)] block">Period collections</span>
                    <span className="mt-1 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular block">
                      {formatCurrency(saasRev.confirmedCollectedInPeriod)}
                    </span>
                    <div className="mt-0.5"><DeltaLabel pct={saasRev.confirmedCollectedInPeriodPct} /></div>
                  </div>
                  <div>
                    <span className="text-[12px] text-[var(--text-muted)] block">All-time collections</span>
                    <span className="mt-1 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular block">
                      {formatCurrency(saasRev.confirmedCollectedAllTime)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[12px] text-[var(--text-muted)] block">Outstanding invoices</span>
                    <span className="mt-1 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular block">
                      {formatCurrency(saasRev.outstandingInvoicesAmount)}
                    </span>
                    <span className="text-[12px] text-[var(--text-muted)]">{saasRev.outstandingInvoicesCount ?? 0} open</span>
                  </div>
                  <div>
                    <span className="text-[12px] text-[var(--text-muted)] block">Refunds</span>
                    <span className="mt-1 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular block">
                      {formatCurrency(saasRev.refundedInPeriod)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-medium text-[var(--text-primary)]">Gym ecosystem revenue</h3>
                    <p className="text-[12px] text-[var(--text-muted)]">Member collections earned by registered gyms</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectSection('tenants')}
                    className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0"
                  >
                    View gyms →
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-4 pt-3 border-t border-[var(--border-secondary)]">
                  <div>
                    <span className="text-[12px] text-[var(--text-muted)] block">Period collections</span>
                    <span className="mt-1 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular block">
                      {formatCurrency(gymRev.confirmedCollectionsInPeriod)}
                    </span>
                    <span className="text-[12px] text-[var(--text-muted)]">{formatNumber(gymRev.paymentCountInPeriod)} payments</span>
                  </div>
                  <div>
                    <span className="text-[12px] text-[var(--text-muted)] block">Current month</span>
                    <span className="mt-1 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular block">
                      {formatCurrency(gymRev.confirmedCollectionsMonth)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[12px] text-[var(--text-muted)] block">All-time collections</span>
                    <span className="mt-1 text-[18px] font-semibold text-[var(--text-primary)] mm-tabular block">
                      {formatCurrency(gymRev.confirmedCollectionsTotal)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4. Requires Attention (Operational Inbox) */}
          <section className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Requires attention">
            <div className="px-5 py-3.5 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">Requires attention</h2>
                <span className="text-[13px] text-[var(--text-muted)] mm-tabular">({alerts.length})</span>
              </div>
              {alerts.length > 0 && (
                <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] p-0.5 border border-[var(--border-primary)] text-[12px]">
                  {[
                    { id: 'all', label: `All (${alerts.length})` },
                    { id: 'critical', label: `Critical (${alertCounts.critical})` },
                    { id: 'warning', label: `Warning (${alertCounts.warning})` },
                    { id: 'info', label: `Information (${alertCounts.info})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAlertSeverityFilter(tab.id)}
                      className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                        alertSeverityFilter === tab.id
                          ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs border border-[var(--border-primary)]'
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
              <div className="px-5 py-4 flex items-center gap-2.5 text-[13px] text-[var(--success)]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>No actionable platform alerts in this view.</span>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-secondary)]">
                {filteredAlerts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onSelectSection(a.section || 'tenants')}
                    className="w-full text-left px-5 py-3 flex items-center justify-between gap-3 text-[13px] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {a.severity === 'critical' ? (
                        <AlertCircle className="h-4 w-4 text-[var(--danger)] shrink-0" aria-hidden="true" />
                      ) : a.severity === 'warning' ? (
                        <AlertTriangle className="h-4 w-4 text-[var(--warning)] shrink-0" aria-hidden="true" />
                      ) : (
                        <Info className="h-4 w-4 text-[var(--info)] shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-medium text-[var(--text-primary)] truncate">{a.title}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-[12px] text-[var(--text-muted)]">
                      <span>{a.scope || environment}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 5. Infrastructure & Connectivity (Service Health Table) */}
          <section className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Infrastructure and connectivity">
            <div className="px-5 py-3.5 border-b border-[var(--border-secondary)] flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">Infrastructure &amp; connectivity</h2>
              <button
                type="button"
                onClick={() => onSelectSection('health')}
                className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                Full diagnostics →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--border-secondary)] text-left text-[12px] font-medium text-[var(--text-muted)]">
                    <th className="py-2.5 pl-5 pr-3">Service</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 pr-5">Current information</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {infraItems.map((item) => {
                    const meta = getInfraMeta(item.status, isLight);
                    return (
                      <tr
                        key={item.key}
                        onClick={() => onSelectSection(item.section || 'health')}
                        className="hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 pl-5 pr-3 font-medium text-[var(--text-primary)] whitespace-nowrap">{item.label}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-2 text-[12px] font-medium ${meta.text}`}>
                            <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 pl-3 pr-5 text-[var(--text-secondary)]">{item.summary || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* 6. Business Analytics */}
          <section className="space-y-4" aria-label="Business analytics">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">Business analytics</h2>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  {dateRange.from} to {dateRange.to} ({periodDays === 'custom' ? 'custom range' : `${periodDays} days`})
                </p>
              </div>
              <div className="inline-flex flex-wrap rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-0.5 text-[13px]">
                {[
                  { id: 'saas', label: 'SaaS revenue & growth' },
                  { id: 'plans', label: 'Plan distribution' },
                  { id: 'ecosystem', label: 'Gym ecosystem' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAnalyticsTab(t.id)}
                    className={`rounded-md px-3 py-1 font-medium cursor-pointer transition-colors ${
                      analyticsTab === t.id
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs border border-[var(--border-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {analyticsTab === 'saas' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <CleanBarChart
                  title="SaaS revenue trend"
                  subtitle={`Confirmed SaaS collections (${periodDays === 'custom' ? 'custom' : `${periodDays}d`})`}
                  data={analytics.saasRevenueTrend || []}
                  valueFormatter={(v) => formatCurrency(v)}
                  barColor="#10B981"
                  emptyText="No confirmed SaaS payments in this period"
                />
                <CleanBarChart
                  title="Gym registrations"
                  subtitle={`New gym organizations (${periodDays === 'custom' ? 'custom' : `${periodDays}d`})`}
                  data={analytics.gymRegistrationTrend || []}
                  valueKey="registrations"
                  barColor="#D62E1F"
                  emptyText="No new gym registrations in this period"
                />
              </div>
            )}

            {analyticsTab === 'plans' && (
              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
                <h3 className="text-[14px] font-medium text-[var(--text-primary)]">Subscription plan distribution</h3>
                {(analytics.planDistribution || []).length === 0 ? (
                  <p className="text-[13px] text-[var(--text-muted)]">No subscription plans configured.</p>
                ) : (
                  <div className="space-y-3">
                    {(() => {
                      const list = analytics.planDistribution || [];
                      const maxGyms = Math.max(...list.map((p) => p.totalGyms || 0), 1);
                      return list.map((plan) => {
                        const pct = Math.round(((plan.totalGyms || 0) / maxGyms) * 100);
                        return (
                          <div key={plan.planId} className="space-y-1.5">
                            <div className="flex items-center justify-between text-[13px]">
                              <span className="font-medium text-[var(--text-primary)]">{plan.planName}</span>
                              <span className="text-[var(--text-secondary)] mm-tabular">
                                {plan.totalGyms} gyms ({plan.activeGyms} paid · {plan.trialingGyms} trial) ·{' '}
                                <strong className="text-[var(--text-primary)]">{formatCurrency(plan.mrrContribution)}/mo</strong>
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-[var(--bg-muted)] overflow-hidden">
                              <div className="h-full rounded-full bg-[#D62E1F]" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>
            )}

            {analyticsTab === 'ecosystem' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <CleanBarChart
                  title="Membership creations"
                  subtitle={`New: ${ecosystem.memberships?.newInPeriod ?? 0} · Renewals: ${ecosystem.memberships?.renewalsInPeriod ?? 0} · Imported: ${ecosystem.memberships?.importedInPeriod ?? 0}`}
                  data={analytics.gymEcosystemTrends?.membershipTrend || []}
                  barColor="#D62E1F"
                />
                <CleanBarChart
                  title="Gym collections"
                  subtitle="Member payments collected by gyms"
                  data={analytics.gymEcosystemTrends?.gymRevenueTrend || []}
                  valueFormatter={(v) => formatCurrency(v)}
                  barColor="#10B981"
                />
                <CleanBarChart
                  title="Attendance activity"
                  subtitle="Daily member check-ins"
                  data={analytics.gymEcosystemTrends?.attendanceTrend || []}
                  barColor="#F59E0B"
                />
              </div>
            )}
          </section>

          {/* 7. Gym Ecosystem (Unified Statistics Panel) */}
          <section className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Gym ecosystem">
            <div className="px-5 py-3.5 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">Gym ecosystem</h2>
                <p className="text-[12px] text-[var(--text-muted)]">Operational totals across registered gyms (soft-deleted records excluded)</p>
              </div>
              {ecosystem.members?.unassignedBranch > 0 && (
                <span className="text-[12px] font-medium text-[var(--warning)]">
                  {ecosystem.members.unassignedBranch} active member(s) without branch assignment
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)]">
              <div className="p-4">
                <div className="text-[12px] text-[var(--text-muted)]">Branches</div>
                <div className="mt-1 text-[20px] font-semibold text-[var(--text-primary)] mm-tabular">{formatNumber(ecosystem.branches?.total)}</div>
                <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{ecosystem.branches?.active ?? 0} active · {ecosystem.branches?.inactive ?? 0} inactive</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[var(--text-muted)]">Members</div>
                <div className="mt-1 text-[20px] font-semibold text-[var(--text-primary)] mm-tabular">{formatNumber(ecosystem.members?.total)}</div>
                <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{ecosystem.members?.active ?? 0} active · {ecosystem.members?.inactive ?? 0} inactive</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[var(--text-muted)]">Active memberships</div>
                <div className="mt-1 text-[20px] font-semibold text-[var(--text-primary)] mm-tabular">{formatNumber(ecosystem.memberships?.active)}</div>
                <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{ecosystem.memberships?.expiringSoon ?? 0} expiring in 7d · {ecosystem.memberships?.expired ?? 0} expired</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[var(--text-muted)]">Employees &amp; trainers</div>
                <div className="mt-1 text-[20px] font-semibold text-[var(--text-primary)] mm-tabular">{formatNumber(ecosystem.staff?.totalEmployees)} / {formatNumber(ecosystem.staff?.trainers)}</div>
                <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{ecosystem.staff?.activeEmployees ?? 0} active staff</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[var(--text-muted)]">Today&apos;s attendance</div>
                <div className="mt-1 text-[20px] font-semibold text-[var(--text-primary)] mm-tabular">{formatNumber(ecosystem.attendanceToday?.checkIns)}</div>
                <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{ecosystem.attendanceToday?.currentlyActive ?? 0} inside gyms</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[var(--text-muted)]">Gym collections</div>
                <div className="mt-1 text-[20px] font-semibold text-[var(--text-primary)] mm-tabular">{formatCurrency(gymRev.confirmedCollectionsInPeriod)}</div>
                <div className="text-[12px] text-[var(--text-muted)] mt-0.5">Month: {formatCurrency(gymRev.confirmedCollectionsMonth)}</div>
              </div>
            </div>
          </section>

          {/* 8. Gyms & Branches Table */}
          <section className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Gyms and branches">
            <div className="px-5 py-4 border-b border-[var(--border-secondary)] flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">Gyms &amp; branches</h2>
                <p className="text-[12px] text-[var(--text-muted)]">
                  {gymsOverview.pagination?.total ?? 0} registered gym(s) in current scope
                </p>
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
                    className="h-8 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                  />
                </form>
                <select
                  aria-label="Filter gym status"
                  value={gymQuery.gymStatus}
                  onChange={(e) => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymStatus: e.target.value, gymPage: 1 }))}
                  className="h-8 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-2.5 text-[13px] text-[var(--text-primary)]"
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
                  className="text-[13px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0 ml-1"
                >
                  View all gyms →
                </button>
              </div>
            </div>

            {(gymsOverview.items || []).length === 0 ? (
              <div className="p-8 text-center text-[13px] text-[var(--text-muted)]">
                No gyms match the current environment or filter criteria.
              </div>
            ) : (
              <>
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--border-secondary)] text-left text-[12px] font-medium text-[var(--text-muted)]">
                        <th className="py-2.5 pl-5 pr-3">
                          <button type="button" onClick={() => handleGymSort('name')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Gym {renderSortIcon('name')}
                          </button>
                        </th>
                        <th className="py-2.5 px-3">Environment</th>
                        <th className="py-2.5 px-3">Location</th>
                        <th className="py-2.5 px-3">Plan &amp; subscription</th>
                        <th className="py-2.5 px-3 text-right">
                          <button type="button" onClick={() => handleGymSort('branches')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Branches {renderSortIcon('branches')}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button type="button" onClick={() => handleGymSort('members')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Members {renderSortIcon('members')}
                          </button>
                        </th>
                        <th className="py-2.5 px-3">Connectivity</th>
                        <th className="py-2.5 px-3">
                          <button type="button" onClick={() => handleGymSort('lastActivity')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Last activity {renderSortIcon('lastActivity')}
                          </button>
                        </th>
                        <th className="py-2.5 pl-3 pr-5">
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
                          <td className="py-3 pl-5 pr-3 font-medium text-[var(--text-primary)]">{g.name}</td>
                          <td className="py-3 px-3 text-[12px] text-[var(--text-secondary)]">
                            {g.environment === 'SANDBOX' ? 'Sandbox' : 'Production'}
                          </td>
                          <td className="py-3 px-3 text-[var(--text-secondary)]">{g.location}</td>
                          <td className="py-3 px-3">
                            <span className="text-[var(--text-primary)]">{g.planName}</span>
                            <span className="text-[12px] text-[var(--text-muted)] ml-1.5">({g.subscriptionStatus})</span>
                          </td>
                          <td className="py-3 px-3 text-right mm-tabular text-[var(--text-primary)]">{g.branchCount}</td>
                          <td className="py-3 px-3 text-right mm-tabular text-[var(--text-primary)]">
                            {g.memberCount} <span className="text-[var(--text-muted)]">({g.activeMemberships} active)</span>
                          </td>
                          <td className="py-3 px-3 text-[12px] text-[var(--text-secondary)] mm-tabular">
                            {g.devicesOnline}/{g.devicesTotal} devices · {g.bridgesOnline}/{g.bridgesTotal} bridges
                          </td>
                          <td className="py-3 px-3 text-[12px] text-[var(--text-muted)]">{formatTimestamp(g.lastActivityAt)}</td>
                          <td className="py-3 pl-3 pr-5">
                            <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${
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
                      className="w-full text-left p-4 space-y-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-medium text-[var(--text-primary)]">{g.name}</span>
                        <span className={`text-[12px] font-medium ${g.status === 'ACTIVE' ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                          {g.status}
                        </span>
                      </div>
                      <div className="text-[12px] text-[var(--text-muted)]">
                        {g.location} · {g.planName} ({g.subscriptionStatus})
                      </div>
                      <div className="text-[12px] text-[var(--text-secondary)] mm-tabular">
                        {g.branchCount} branches · {g.memberCount} members · {g.devicesOnline}/{g.devicesTotal} devices
                      </div>
                    </button>
                  ))}
                </div>

                {gymsOverview.pagination?.totalPages > 1 && (
                  <div className="flex items-center justify-between px-5 py-3 border-t border-[var(--border-secondary)] text-[12px] text-[var(--text-muted)]">
                    <span>Page {gymsOverview.pagination.page} of {gymsOverview.pagination.totalPages}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page <= 1}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: Math.max(1, p.gymPage - 1) }))}
                        className="rounded-md border border-[var(--border-primary)] px-2 py-1 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page >= gymsOverview.pagination.totalPages}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: p.gymPage + 1 }))}
                        className="rounded-md border border-[var(--border-primary)] px-2 py-1 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                      >
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* 9. Recent Activity + 10. Quick Actions */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="lg:col-span-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Recent activity">
              <div className="px-5 py-3.5 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
                <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">Recent activity</h2>
                <button
                  type="button"
                  onClick={() => onSelectSection('audit')}
                  className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  View all activity →
                </button>
              </div>

              {recentActivity.length === 0 ? (
                <div className="px-5 py-6 text-[13px] text-[var(--text-muted)]">No recent platform activity recorded.</div>
              ) : (
                <div className="divide-y divide-[var(--border-secondary)]">
                  {recentActivity.slice(0, 6).map((act) => (
                    <div key={act.id} className="px-5 py-3 flex items-center justify-between gap-3 text-[13px]">
                      <div className="flex items-center gap-3 min-w-0">
                        <Activity className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <span className="font-medium text-[var(--text-primary)]">{act.type || 'Platform event'}</span>
                          <span className="text-[var(--text-muted)] ml-2">
                            {act.name || 'Record'} · {act.branch || 'Platform'}
                          </span>
                        </div>
                      </div>
                      <span className="text-[12px] text-[var(--text-muted)] shrink-0">{formatTimestamp(act.timestamp)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden" aria-label="Quick actions">
              <div className="px-5 py-3.5 border-b border-[var(--border-secondary)]">
                <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">Quick actions</h2>
              </div>
              <div className="divide-y divide-[var(--border-secondary)] text-[13px]">
                {[
                  { label: 'Manage gyms', section: 'tenants', icon: Building2 },
                  { label: 'Plans & subscriptions', section: 'plans', icon: CreditCard },
                  { label: 'SaaS revenue & invoices', section: 'revenue', icon: IndianRupee },
                  { label: 'System health', section: 'health', icon: Database },
                  { label: 'Biometric device fleet', section: 'devices', icon: Wifi },
                  { label: 'Support tickets', section: 'support', icon: LifeBuoy },
                  { label: 'Platform settings', section: 'settings', icon: Settings },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.section}
                      type="button"
                      onClick={() => onSelectSection(item.section)}
                      className="w-full px-5 py-2.5 flex items-center justify-between gap-2 font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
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
