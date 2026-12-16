import React, { useMemo, useState } from 'react';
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
  IndianRupee,
  Info,
  LifeBuoy,
  RefreshCw,
  Search,
  Settings,
  TrendingDown,
  TrendingUp,
  Wifi,
} from 'lucide-react';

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

const HEALTH_META = {
  OPERATIONAL: { pill: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25', dot: 'bg-emerald-400', label: 'Operational' },
  DEGRADED: { pill: 'bg-amber-500/10 text-amber-300 border-amber-500/25', dot: 'bg-amber-400', label: 'Degraded Performance' },
  PARTIAL_OUTAGE: { pill: 'bg-orange-500/10 text-orange-300 border-orange-500/25', dot: 'bg-orange-400', label: 'Partial Outage' },
  MAJOR_OUTAGE: { pill: 'bg-rose-500/10 text-rose-300 border-rose-500/25', dot: 'bg-rose-400', label: 'Major Outage' },
  MAINTENANCE: { pill: 'bg-sky-500/10 text-sky-300 border-sky-500/25', dot: 'bg-sky-400', label: 'Maintenance' },
  UNKNOWN: { pill: 'bg-zinc-500/10 text-zinc-300 border-zinc-500/25', dot: 'bg-zinc-400', label: 'Unknown' },
};

const INFRA_STATUS = {
  OPERATIONAL: { dot: 'bg-emerald-400', text: 'text-emerald-300', label: 'Operational' },
  DEGRADED: { dot: 'bg-amber-400', text: 'text-amber-300', label: 'Degraded' },
  OUTAGE: { dot: 'bg-rose-400', text: 'text-rose-300', label: 'Outage' },
  NOT_MONITORED: { dot: 'bg-zinc-500', text: 'text-[#9CA0A8]', label: 'Not configured' },
  UNKNOWN: { dot: 'bg-zinc-500', text: 'text-[#9CA0A8]', label: 'Unavailable' },
};

function DeltaLabel({ pct }) {
  if (pct === null || pct === undefined || Number.isNaN(Number(pct))) {
    return <span className="text-[12px] text-[#8E939D]">No prior baseline</span>;
  }
  const num = Number(pct);
  const positive = num >= 0;
  return (
    <span className={`inline-flex items-center gap-1 text-[12px] font-medium mm-tabular ${positive ? 'text-emerald-400' : 'text-rose-400'}`}>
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
    <div className="rounded-lg border border-[#24242C] bg-[#16161A] p-5 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-medium text-white">{title}</h3>
          <p className="text-[12px] text-[#8E939D] mt-0.5">{subtitle}</p>
        </div>
        <span className="text-[18px] font-semibold text-white mm-tabular shrink-0">
          {valueFormatter(total)}
        </span>
      </div>

      {data.length === 0 || !hasData ? (
        <div className="h-36 rounded-lg border border-dashed border-[#26262F] bg-[#121216] flex flex-col items-center justify-center text-center px-4">
          <p className="text-[13px] font-medium text-[#A1A6B0]">{emptyText}</p>
          <p className="text-[12px] text-[#6E737D] mt-1">Zero recorded events in the selected window</p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2 items-stretch">
            {/* Y-axis labels */}
            <div className="flex flex-col justify-between text-[11px] text-[#6E737D] mm-tabular py-0.5 select-none min-w-[36px] text-right">
              <span>{valueFormatter(maxVal)}</span>
              <span>{valueFormatter(midVal)}</span>
              <span>0</span>
            </div>

            {/* Chart area with subtle horizontal gridlines */}
            <div className="relative flex-1 h-32 flex items-end gap-1 border-b border-[#26262F]">
              <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-[#202028]" />
              <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-[#202028]" />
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

          <div className="flex items-center justify-between text-[11px] text-[#8E939D] pl-11">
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
      <div className="h-12 rounded-lg border border-[#22222A] bg-[#16161A]" />
      <div className="h-28 rounded-lg border border-[#22222A] bg-[#16161A]" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="h-36 rounded-lg border border-[#22222A] bg-[#16161A]" />
        <div className="h-36 rounded-lg border border-[#22222A] bg-[#16161A]" />
      </div>
      <div className="h-64 rounded-lg border border-[#22222A] bg-[#16161A]" />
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
  const [alertSeverityFilter, setAlertSeverityFilter] = useState('all');
  const [searchDraft, setSearchDraft] = useState(gymQuery.gymSearch || '');

  const health = dashboard?.platformHealth || { status: 'UNKNOWN', label: 'Unknown', criticalIncidents: 0, degradedReasons: [] };
  const healthMeta = HEALTH_META[health.status] || HEALTH_META.UNKNOWN;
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
    <div className="space-y-7">
      {/* 1. Compact Header */}
      <header className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-5 border-b border-[#22222A]">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-white">
              Platform overview
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2A2A32] bg-[#16161A] px-2.5 py-0.5 text-[12px] font-medium text-[#C2C5CC]">
              {isSandbox && <FlaskConical className="h-3 w-3 text-amber-400" aria-hidden="true" />}
              {environment === 'LIVE' ? 'Production' : environment === 'SANDBOX' ? 'Sandbox' : 'All gyms'}
            </span>
          </div>
          <p className="text-[13px] text-[#8E939D] mt-1">
            SaaS business performance, platform health, infrastructure, and gym ecosystem
            {lastRefreshedAt && (
              <span className="ml-2 text-[#6E737D]">· Updated {formatTimestamp(lastRefreshedAt)}</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onChangeEnvironment && (
            <select
              aria-label="Dashboard environment"
              value={environment}
              onChange={(e) => onChangeEnvironment(e.target.value)}
              className="h-9 rounded-lg border border-[#2A2A32] bg-[#16161A] px-3 text-[13px] font-medium text-white focus:outline-none focus:border-[#D62E1F]"
            >
              <option value="LIVE">Production Gyms</option>
              <option value="SANDBOX">Sandbox Test Gyms</option>
              <option value="ALL">All Gyms</option>
            </select>
          )}

          <div className="inline-flex items-center rounded-lg border border-[#2A2A32] bg-[#16161A] p-0.5 text-[13px]">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onChangePeriod(d)}
                className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                  periodDays === d ? 'bg-[#26262F] text-white' : 'text-[#8E939D] hover:text-white'
                }`}
              >
                {d}d
              </button>
            ))}
            <button
              type="button"
              onClick={() => onChangePeriod('custom')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                periodDays === 'custom' ? 'bg-[#26262F] text-white' : 'text-[#8E939D] hover:text-white'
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
                className="h-9 rounded-lg border border-[#2A2A32] bg-[#16161A] px-2.5 text-[12px] text-white"
              />
              <span className="text-[12px] text-[#8E939D]">to</span>
              <input
                type="date"
                aria-label="Custom end date"
                value={customRange.to}
                onChange={(e) => onChangeCustomRange({ ...customRange, to: e.target.value })}
                className="h-9 rounded-lg border border-[#2A2A32] bg-[#16161A] px-2.5 text-[12px] text-white"
              />
            </div>
          )}

          <button
            type="button"
            disabled={exporting}
            onClick={onExportCsv}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#16161A] px-3 text-[13px] font-medium text-[#D1D5DB] hover:text-white hover:border-[#3A3A46] disabled:opacity-50 cursor-pointer transition-colors"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export'}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BE2618] px-3.5 text-[13px] font-medium text-white cursor-pointer transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" /> Refresh
          </button>
        </div>
      </header>

      {/* Accessible Sandbox / All-Environments Banner */}
      {environment !== 'LIVE' && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-950/35 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[13px] text-amber-100">
          <span className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
            {isSandbox
              ? 'Sandbox environment — Viewing test gyms and simulated financial activity.'
              : 'All gyms view — Production and sandbox SaaS metrics are reported separately.'}
          </span>
          <button
            type="button"
            onClick={() => onChangeEnvironment('LIVE')}
            className="rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[12px] font-medium text-amber-100 hover:bg-amber-500/25 cursor-pointer shrink-0"
          >
            Switch to Production
          </button>
        </div>
      )}

      {loading && !dashboard && <DashboardSkeleton />}

      {!loading && error && !dashboard && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-rose-200">Unable to load platform overview</h2>
            <p className="text-[13px] text-rose-200/80">{error}</p>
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
            <div role="alert" className="rounded-lg border border-rose-500/35 bg-rose-950/30 px-4 py-2.5 flex items-center justify-between gap-3 text-[13px] text-rose-100">
              <span>Showing last known data — refresh failed: {error}</span>
              <button type="button" onClick={onRefresh} className="font-medium underline cursor-pointer shrink-0">
                Retry
              </button>
            </div>
          )}

          {/* 2. Platform Health Summary Strip */}
          <div className="rounded-lg border border-[#24242C] bg-[#16161A] px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${healthMeta.pill}`}>
                <span className={`h-2 w-2 rounded-full ${healthMeta.dot}`} />
                {health.label || healthMeta.label}
              </span>
              <span className="text-[13px] text-[#A1A6B0]">
                Critical incidents: <strong className="font-semibold text-white mm-tabular">{health.criticalIncidents ?? 0}</strong>
              </span>
              {humanDegradedReasons.length > 0 && (
                <span
                  title={(health.degradedReasons || []).join(', ')}
                  className="text-[13px] text-amber-300"
                >
                  {humanDegradedReasons.slice(0, 2).join(' · ')}
                </span>
              )}
              {health.checkedAt && (
                <span className="text-[12px] text-[#6E737D]">
                  Checked {formatTimestamp(health.checkedAt)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSelectSection('health')}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#D1D5DB] hover:text-white cursor-pointer shrink-0"
            >
              View system health <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* 3. SaaS Performance (Grouped KPI Panel + Secondary Grid) */}
          <section className="space-y-4" aria-label="SaaS performance">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-[17px] font-semibold text-white">SaaS performance</h2>
                <p className="text-[12px] text-[#8E939D] mt-0.5">
                  Current customer base &amp; recurring revenue · Period window {dateRange.from} to {dateRange.to}
                </p>
              </div>
              {saas.byEnvironment && (
                <div className="text-[12px] text-[#A1A6B0] mm-tabular">
                  Production MRR: <strong className="font-semibold text-white">{formatCurrency(saas.byEnvironment.live?.mrr)}</strong>
                  <span className="mx-2 text-[#4A4E57]">·</span>
                  Sandbox MRR: <strong className="font-semibold text-amber-300">{formatCurrency(saas.byEnvironment.sandbox?.mrr)}</strong>
                </div>
              )}
            </div>

            {/* Primary 6-KPI Unified Panel */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#22222A] rounded-lg border border-[#24242C] bg-[#16161A] overflow-hidden">
              {primaryKpis.map((kpi) => (
                <button
                  key={kpi.label}
                  type="button"
                  title={kpi.tooltip}
                  onClick={() => onSelectSection(kpi.section)}
                  className="text-left p-4 hover:bg-[#1B1B21] transition-colors cursor-pointer flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[13px] font-medium text-[#9CA0A8]">{kpi.label}</span>
                    <Info className="h-3.5 w-3.5 text-[#525660] shrink-0" aria-hidden="true" />
                  </div>
                  <div className="mt-2.5 text-[28px] leading-none font-semibold tracking-tight text-white mm-tabular">
                    {kpi.value}
                  </div>
                  <div className="mt-2 text-[12px] text-[#8E939D] leading-snug">{kpi.sub}</div>
                </button>
              ))}
            </div>

            {/* Secondary Metrics Responsive Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#22222A] rounded-lg border border-[#24242C] bg-[#131317] overflow-hidden">
              {secondaryMetrics.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => onSelectSection(m.section)}
                  className="text-left px-4 py-3 hover:bg-[#19191F] transition-colors cursor-pointer border-b border-[#22222A] sm:border-b-0"
                >
                  <div className="text-[12px] text-[#8E939D]">{m.label}</div>
                  <div className={`mt-1 text-[18px] font-semibold mm-tabular ${m.alert ? 'text-rose-400' : 'text-white'}`}>
                    {m.value}
                  </div>
                </button>
              ))}
            </div>

            {/* Separated Revenue Panels */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-lg border border-[#24242C] bg-[#16161A] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-medium text-white">
                      {isSandbox ? 'GymOS sandbox revenue (simulated)' : 'GymOS revenue'}
                    </h3>
                    <p className="text-[12px] text-[#8E939D]">Platform subscription &amp; billing collections</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectSection('revenue')}
                    className="text-[12px] font-medium text-[#D1D5DB] hover:text-white cursor-pointer shrink-0"
                  >
                    Billing details →
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-[#22222A]">
                  <div>
                    <span className="text-[12px] text-[#8E939D] block">Period collections</span>
                    <span className="mt-1 text-[18px] font-semibold text-white mm-tabular block">
                      {formatCurrency(saasRev.confirmedCollectedInPeriod)}
                    </span>
                    <div className="mt-0.5"><DeltaLabel pct={saasRev.confirmedCollectedInPeriodPct} /></div>
                  </div>
                  <div>
                    <span className="text-[12px] text-[#8E939D] block">All-time collections</span>
                    <span className="mt-1 text-[18px] font-semibold text-white mm-tabular block">
                      {formatCurrency(saasRev.confirmedCollectedAllTime)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[12px] text-[#8E939D] block">Outstanding invoices</span>
                    <span className="mt-1 text-[18px] font-semibold text-white mm-tabular block">
                      {formatCurrency(saasRev.outstandingInvoicesAmount)}
                    </span>
                    <span className="text-[12px] text-[#8E939D]">{saasRev.outstandingInvoicesCount ?? 0} open</span>
                  </div>
                  <div>
                    <span className="text-[12px] text-[#8E939D] block">Refunds</span>
                    <span className="mt-1 text-[18px] font-semibold text-white mm-tabular block">
                      {formatCurrency(saasRev.refundedInPeriod)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[#24242C] bg-[#16161A] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-medium text-white">Gym ecosystem revenue</h3>
                    <p className="text-[12px] text-[#8E939D]">Member collections earned by registered gyms</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectSection('tenants')}
                    className="text-[12px] font-medium text-[#D1D5DB] hover:text-white cursor-pointer shrink-0"
                  >
                    View gyms →
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-4 pt-3 border-t border-[#22222A]">
                  <div>
                    <span className="text-[12px] text-[#8E939D] block">Period collections</span>
                    <span className="mt-1 text-[18px] font-semibold text-white mm-tabular block">
                      {formatCurrency(gymRev.confirmedCollectionsInPeriod)}
                    </span>
                    <span className="text-[12px] text-[#8E939D]">{formatNumber(gymRev.paymentCountInPeriod)} payments</span>
                  </div>
                  <div>
                    <span className="text-[12px] text-[#8E939D] block">Current month</span>
                    <span className="mt-1 text-[18px] font-semibold text-white mm-tabular block">
                      {formatCurrency(gymRev.confirmedCollectionsMonth)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[12px] text-[#8E939D] block">All-time collections</span>
                    <span className="mt-1 text-[18px] font-semibold text-white mm-tabular block">
                      {formatCurrency(gymRev.confirmedCollectionsTotal)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4. Requires Attention (Operational Inbox) */}
          <section className="rounded-lg border border-[#24242C] bg-[#16161A] overflow-hidden" aria-label="Requires attention">
            <div className="px-5 py-3.5 border-b border-[#22222A] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-[17px] font-semibold text-white">Requires attention</h2>
                <span className="text-[13px] text-[#8E939D] mm-tabular">({alerts.length})</span>
              </div>
              {alerts.length > 0 && (
                <div className="inline-flex items-center gap-1 text-[12px]">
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
                        alertSeverityFilter === tab.id ? 'bg-[#26262F] text-white' : 'text-[#8E939D] hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredAlerts.length === 0 ? (
              <div className="px-5 py-4 flex items-center gap-2.5 text-[13px] text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>No actionable platform alerts in this view.</span>
              </div>
            ) : (
              <div className="divide-y divide-[#22222A]">
                {filteredAlerts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onSelectSection(a.section || 'tenants')}
                    className="w-full text-left px-5 py-3 flex items-center justify-between gap-3 text-[13px] hover:bg-[#1B1B21] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {a.severity === 'critical' ? (
                        <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
                      ) : a.severity === 'warning' ? (
                        <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Info className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-medium text-white truncate">{a.title}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-[12px] text-[#8E939D]">
                      <span>{a.scope || environment}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 5. Infrastructure & Connectivity (Clean Service Matrix Table) */}
          <section className="rounded-lg border border-[#24242C] bg-[#16161A] overflow-hidden" aria-label="Infrastructure and connectivity">
            <div className="px-5 py-3.5 border-b border-[#22222A] flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-semibold text-white">Infrastructure &amp; connectivity</h2>
              <button
                type="button"
                onClick={() => onSelectSection('health')}
                className="text-[12px] font-medium text-[#D1D5DB] hover:text-white cursor-pointer"
              >
                Full diagnostics →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-[#22222A] text-left text-[12px] font-medium text-[#8E939D]">
                    <th className="py-2.5 pl-5 pr-3">Service</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 pr-5">Current information</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#202028]">
                  {infraItems.map((item) => {
                    const meta = INFRA_STATUS[item.status] || INFRA_STATUS.UNKNOWN;
                    return (
                      <tr
                        key={item.key}
                        onClick={() => onSelectSection(item.section || 'health')}
                        className="hover:bg-[#1B1B21] transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 pl-5 pr-3 font-medium text-white whitespace-nowrap">{item.label}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-2 text-[12px] font-medium ${meta.text}`}>
                            <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 pl-3 pr-5 text-[#A1A6B0]">{item.summary || '—'}</td>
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
                <h2 className="text-[17px] font-semibold text-white">Business analytics</h2>
                <p className="text-[12px] text-[#8E939D] mt-0.5">
                  {dateRange.from} to {dateRange.to} ({periodDays === 'custom' ? 'custom range' : `${periodDays} days`})
                </p>
              </div>
              <div className="inline-flex flex-wrap rounded-lg border border-[#2A2A32] bg-[#16161A] p-0.5 text-[13px]">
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
                      analyticsTab === t.id ? 'bg-[#26262F] text-white' : 'text-[#8E939D] hover:text-white'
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
              <div className="rounded-lg border border-[#24242C] bg-[#16161A] p-5 space-y-4">
                <h3 className="text-[14px] font-medium text-white">Subscription plan distribution</h3>
                {(analytics.planDistribution || []).length === 0 ? (
                  <p className="text-[13px] text-[#8E939D]">No subscription plans configured.</p>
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
                              <span className="font-medium text-white">{plan.planName}</span>
                              <span className="text-[#A1A6B0] mm-tabular">
                                {plan.totalGyms} gyms ({plan.activeGyms} paid · {plan.trialingGyms} trial) ·{' '}
                                <strong className="text-white">{formatCurrency(plan.mrrContribution)}/mo</strong>
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-[#22222A] overflow-hidden">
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
          <section className="rounded-lg border border-[#24242C] bg-[#16161A] overflow-hidden" aria-label="Gym ecosystem">
            <div className="px-5 py-3.5 border-b border-[#22222A] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[17px] font-semibold text-white">Gym ecosystem</h2>
                <p className="text-[12px] text-[#8E939D]">Operational totals across registered gyms (soft-deleted records excluded)</p>
              </div>
              {ecosystem.members?.unassignedBranch > 0 && (
                <span className="text-[12px] text-amber-300">
                  {ecosystem.members.unassignedBranch} active member(s) without branch assignment
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#22222A]">
              <div className="p-4">
                <div className="text-[12px] text-[#8E939D]">Branches</div>
                <div className="mt-1 text-[20px] font-semibold text-white mm-tabular">{formatNumber(ecosystem.branches?.total)}</div>
                <div className="text-[12px] text-[#8E939D] mt-0.5">{ecosystem.branches?.active ?? 0} active · {ecosystem.branches?.inactive ?? 0} inactive</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[#8E939D]">Members</div>
                <div className="mt-1 text-[20px] font-semibold text-white mm-tabular">{formatNumber(ecosystem.members?.total)}</div>
                <div className="text-[12px] text-[#8E939D] mt-0.5">{ecosystem.members?.active ?? 0} active · {ecosystem.members?.inactive ?? 0} inactive</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[#8E939D]">Active memberships</div>
                <div className="mt-1 text-[20px] font-semibold text-white mm-tabular">{formatNumber(ecosystem.memberships?.active)}</div>
                <div className="text-[12px] text-[#8E939D] mt-0.5">{ecosystem.memberships?.expiringSoon ?? 0} expiring in 7d · {ecosystem.memberships?.expired ?? 0} expired</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[#8E939D]">Employees &amp; trainers</div>
                <div className="mt-1 text-[20px] font-semibold text-white mm-tabular">{formatNumber(ecosystem.staff?.totalEmployees)} / {formatNumber(ecosystem.staff?.trainers)}</div>
                <div className="text-[12px] text-[#8E939D] mt-0.5">{ecosystem.staff?.activeEmployees ?? 0} active staff</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[#8E939D]">Today&apos;s attendance</div>
                <div className="mt-1 text-[20px] font-semibold text-white mm-tabular">{formatNumber(ecosystem.attendanceToday?.checkIns)}</div>
                <div className="text-[12px] text-[#8E939D] mt-0.5">{ecosystem.attendanceToday?.currentlyActive ?? 0} inside gyms</div>
              </div>
              <div className="p-4">
                <div className="text-[12px] text-[#8E939D]">Gym collections</div>
                <div className="mt-1 text-[20px] font-semibold text-white mm-tabular">{formatCurrency(gymRev.confirmedCollectionsInPeriod)}</div>
                <div className="text-[12px] text-[#8E939D] mt-0.5">Month: {formatCurrency(gymRev.confirmedCollectionsMonth)}</div>
              </div>
            </div>
          </section>

          {/* 8. Gyms & Branches Table */}
          <section className="rounded-lg border border-[#24242C] bg-[#16161A] overflow-hidden" aria-label="Gyms and branches">
            <div className="px-5 py-4 border-b border-[#22222A] flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-semibold text-white">Gyms &amp; branches</h2>
                <p className="text-[12px] text-[#8E939D]">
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
                  <Search className="h-3.5 w-3.5 text-[#6E737D] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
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
                    className="h-8 rounded-lg border border-[#2A2A32] bg-[#121216] pl-8 pr-3 text-[13px] text-white placeholder-[#6E737D]"
                  />
                </form>
                <select
                  aria-label="Filter gym status"
                  value={gymQuery.gymStatus}
                  onChange={(e) => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymStatus: e.target.value, gymPage: 1 }))}
                  className="h-8 rounded-lg border border-[#2A2A32] bg-[#121216] px-2.5 text-[13px] text-white"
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
                  className="text-[13px] font-medium text-[#D1D5DB] hover:text-white cursor-pointer shrink-0 ml-1"
                >
                  View all gyms →
                </button>
              </div>
            </div>

            {(gymsOverview.items || []).length === 0 ? (
              <div className="p-8 text-center text-[13px] text-[#8E939D]">
                No gyms match the current environment or filter criteria.
              </div>
            ) : (
              <>
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="border-b border-[#22222A] text-left text-[12px] font-medium text-[#8E939D]">
                        <th className="py-2.5 pl-5 pr-3">
                          <button type="button" onClick={() => handleGymSort('name')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Gym {renderSortIcon('name')}
                          </button>
                        </th>
                        <th className="py-2.5 px-3">Environment</th>
                        <th className="py-2.5 px-3">Location</th>
                        <th className="py-2.5 px-3">Plan &amp; subscription</th>
                        <th className="py-2.5 px-3 text-right">
                          <button type="button" onClick={() => handleGymSort('branches')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Branches {renderSortIcon('branches')}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button type="button" onClick={() => handleGymSort('members')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Members {renderSortIcon('members')}
                          </button>
                        </th>
                        <th className="py-2.5 px-3">Connectivity</th>
                        <th className="py-2.5 px-3">
                          <button type="button" onClick={() => handleGymSort('lastActivity')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Last activity {renderSortIcon('lastActivity')}
                          </button>
                        </th>
                        <th className="py-2.5 pl-3 pr-5">
                          <button type="button" onClick={() => handleGymSort('status')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Status {renderSortIcon('status')}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#202028]">
                      {gymsOverview.items.map((g) => (
                        <tr
                          key={g.id}
                          onClick={() => onOpenTenant(g.id)}
                          className="hover:bg-[#1B1B21] cursor-pointer transition-colors"
                        >
                          <td className="py-3 pl-5 pr-3 font-medium text-white">{g.name}</td>
                          <td className="py-3 px-3 text-[12px] text-[#A1A6B0]">
                            {g.environment === 'SANDBOX' ? 'Sandbox' : 'Production'}
                          </td>
                          <td className="py-3 px-3 text-[#C2C5CC]">{g.location}</td>
                          <td className="py-3 px-3">
                            <span className="text-white">{g.planName}</span>
                            <span className="text-[12px] text-[#8E939D] ml-1.5">({g.subscriptionStatus})</span>
                          </td>
                          <td className="py-3 px-3 text-right mm-tabular text-white">{g.branchCount}</td>
                          <td className="py-3 px-3 text-right mm-tabular text-white">
                            {g.memberCount} <span className="text-[#8E939D]">({g.activeMemberships} active)</span>
                          </td>
                          <td className="py-3 px-3 text-[12px] text-[#A1A6B0] mm-tabular">
                            {g.devicesOnline}/{g.devicesTotal} devices · {g.bridgesOnline}/{g.bridgesTotal} bridges
                          </td>
                          <td className="py-3 px-3 text-[12px] text-[#8E939D]">{formatTimestamp(g.lastActivityAt)}</td>
                          <td className="py-3 pl-3 pr-5">
                            <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${
                              g.status === 'ACTIVE' ? 'text-emerald-400' : 'text-rose-400'
                            }`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${g.status === 'ACTIVE' ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                              {g.status === 'ACTIVE' ? 'Active' : g.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile / Tablet Adaptive Rows */}
                <div className="divide-y divide-[#202028] lg:hidden">
                  {gymsOverview.items.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => onOpenTenant(g.id)}
                      className="w-full text-left p-4 space-y-1.5 hover:bg-[#1B1B21] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-medium text-white">{g.name}</span>
                        <span className={`text-[12px] font-medium ${g.status === 'ACTIVE' ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {g.status}
                        </span>
                      </div>
                      <div className="text-[12px] text-[#8E939D]">
                        {g.location} · {g.planName} ({g.subscriptionStatus})
                      </div>
                      <div className="text-[12px] text-[#A1A6B0] mm-tabular">
                        {g.branchCount} branches · {g.memberCount} members · {g.devicesOnline}/{g.devicesTotal} devices
                      </div>
                    </button>
                  ))}
                </div>

                {gymsOverview.pagination?.totalPages > 1 && (
                  <div className="flex items-center justify-between px-5 py-3 border-t border-[#22222A] text-[12px] text-[#8E939D]">
                    <span>Page {gymsOverview.pagination.page} of {gymsOverview.pagination.totalPages}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page <= 1}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: Math.max(1, p.gymPage - 1) }))}
                        className="rounded-md border border-[#2A2A32] px-2 py-1 disabled:opacity-40 cursor-pointer hover:text-white"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page >= gymsOverview.pagination.totalPages}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: p.gymPage + 1 }))}
                        className="rounded-md border border-[#2A2A32] px-2 py-1 disabled:opacity-40 cursor-pointer hover:text-white"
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
            <section className="lg:col-span-2 rounded-lg border border-[#24242C] bg-[#16161A] overflow-hidden" aria-label="Recent activity">
              <div className="px-5 py-3.5 border-b border-[#22222A] flex items-center justify-between gap-2">
                <h2 className="text-[17px] font-semibold text-white">Recent activity</h2>
                <button
                  type="button"
                  onClick={() => onSelectSection('audit')}
                  className="text-[12px] font-medium text-[#D1D5DB] hover:text-white cursor-pointer"
                >
                  View all activity →
                </button>
              </div>

              {recentActivity.length === 0 ? (
                <div className="px-5 py-6 text-[13px] text-[#8E939D]">No recent platform activity recorded.</div>
              ) : (
                <div className="divide-y divide-[#202028]">
                  {recentActivity.slice(0, 6).map((act) => (
                    <div key={act.id} className="px-5 py-3 flex items-center justify-between gap-3 text-[13px]">
                      <div className="flex items-center gap-3 min-w-0">
                        <Activity className="h-3.5 w-3.5 text-[#8E939D] shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <span className="font-medium text-white">{act.type || 'Platform event'}</span>
                          <span className="text-[#8E939D] ml-2">
                            {act.name || 'Record'} · {act.branch || 'Platform'}
                          </span>
                        </div>
                      </div>
                      <span className="text-[12px] text-[#8E939D] shrink-0">{formatTimestamp(act.timestamp)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-lg border border-[#24242C] bg-[#16161A] overflow-hidden" aria-label="Quick actions">
              <div className="px-5 py-3.5 border-b border-[#22222A]">
                <h2 className="text-[17px] font-semibold text-white">Quick actions</h2>
              </div>
              <div className="divide-y divide-[#202028] text-[13px]">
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
                      className="w-full px-5 py-2.5 flex items-center justify-between gap-2 font-medium text-[#D1D5DB] hover:bg-[#1B1B21] hover:text-white cursor-pointer transition-colors"
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="h-3.5 w-3.5 text-[#8E939D] shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-[#6E737D] shrink-0" aria-hidden="true" />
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
