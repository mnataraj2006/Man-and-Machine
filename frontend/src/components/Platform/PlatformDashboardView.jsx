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
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Database,
  Download,
  Dumbbell,
  FlaskConical,
  IndianRupee,
  Info,
  Layers,
  LifeBuoy,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Users,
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

const formatRelativeTime = (ts) => {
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

const HEALTH_STYLE = {
  OPERATIONAL: { badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', dot: 'bg-emerald-400', label: 'Operational' },
  DEGRADED: { badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30', dot: 'bg-amber-400', label: 'Degraded Performance' },
  PARTIAL_OUTAGE: { badge: 'bg-orange-500/15 text-orange-300 border-orange-500/30', dot: 'bg-orange-400', label: 'Partial Outage' },
  MAJOR_OUTAGE: { badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30', dot: 'bg-rose-400', label: 'Major Outage' },
  MAINTENANCE: { badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30', dot: 'bg-sky-400', label: 'Maintenance' },
  UNKNOWN: { badge: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30', dot: 'bg-zinc-400', label: 'Unknown' },
};

const INFRA_STATUS_STYLE = {
  OPERATIONAL: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
  DEGRADED: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
  OUTAGE: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
  NOT_MONITORED: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/25',
  UNKNOWN: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/25',
};

const INFRA_STATUS_LABEL = {
  OPERATIONAL: 'Operational',
  DEGRADED: 'Degraded',
  OUTAGE: 'Outage',
  NOT_MONITORED: 'Not Monitored',
  UNKNOWN: 'Unavailable',
};

function TrendDeltaBadge({ pct }) {
  if (pct === null || pct === undefined || Number.isNaN(Number(pct))) {
    return <span className="text-[11px] text-[#9CA0A8]">No prior baseline</span>;
  }
  const num = Number(pct);
  const positive = num >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold mm-tabular ${positive ? 'text-emerald-400' : 'text-rose-400'}`}>
      {positive ? <TrendingUp className="h-3 w-3" aria-hidden="true" /> : <TrendingDown className="h-3 w-3" aria-hidden="true" />}
      {positive ? '+' : ''}{num}% vs prev
    </span>
  );
}

function BarTrendChart({ title, subtitle, data = [], valueKey = 'value', valueFormatter = formatNumber, accentColor = '#F24B3D', emptyMessage = 'No activity recorded in this period' }) {
  const values = data.map((d) => Number(d[valueKey] || 0));
  const total = values.reduce((sum, v) => sum + v, 0);
  const maxVal = Math.max(...values, 0);
  const hasAnyData = total > 0 && maxVal > 0;

  return (
    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">{title}</h3>
          <p className="text-[11px] text-[#9CA0A8] mt-0.5">{subtitle}</p>
        </div>
        <span className="text-sm font-mono font-bold text-white mm-tabular shrink-0">
          {valueFormatter(total)}
        </span>
      </div>

      {data.length === 0 || !hasAnyData ? (
        <div className="h-32 rounded-lg border border-dashed border-[#24242C] bg-[#111114]/60 flex flex-col items-center justify-center text-center px-3">
          <span className="text-xs font-medium text-[#9CA0A8]">{emptyMessage}</span>
          <span className="text-[11px] text-[#6B7280] mt-0.5">0 recorded events in selected window</span>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono text-[#6B7280]">
            <span>Peak: {valueFormatter(maxVal)}</span>
            <span>0</span>
          </div>
          <div className="h-28 flex items-end gap-1 pt-1 border-b border-[#24242C] pb-0.5 overflow-hidden">
            {data.map((item) => {
              const val = Number(item[valueKey] || 0);
              const pct = val > 0 ? Math.max((val / maxVal) * 100, 6) : 0;
              return (
                <div
                  key={item.date}
                  title={`${item.label}: ${valueFormatter(val)}`}
                  className="flex-1 min-w-[2px] h-full flex items-end group relative"
                >
                  {val > 0 ? (
                    <div
                      className="w-full rounded-t transition-opacity group-hover:opacity-100 opacity-85"
                      style={{ height: `${pct}%`, backgroundColor: accentColor }}
                    />
                  ) : (
                    <div className="w-full h-[1px] bg-[#24242C]" />
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-[#9CA0A8]">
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
    <div className="space-y-5 motion-safe:animate-pulse">
      <div className="h-12 rounded-xl border border-[#202027] bg-[#16161A]" />
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="h-28 rounded-xl border border-[#202027] bg-[#16161A]" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="h-44 rounded-xl border border-[#202027] bg-[#16161A]" />
        <div className="h-44 rounded-xl border border-[#202027] bg-[#16161A]" />
      </div>
      <div className="h-64 rounded-xl border border-[#202027] bg-[#16161A]" />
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
  const healthMeta = HEALTH_STYLE[health.status] || HEALTH_STYLE.UNKNOWN;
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

  const filteredAlerts = useMemo(() => {
    if (alertSeverityFilter === 'all') return alerts;
    return alerts.filter((a) => a.severity === alertSeverityFilter);
  }, [alerts, alertSeverityFilter]);

  const alertCounts = useMemo(() => ({
    critical: alerts.filter((a) => a.severity === 'critical').length,
    warning: alerts.filter((a) => a.severity === 'warning').length,
    info: alerts.filter((a) => a.severity === 'info').length,
  }), [alerts]);

  const handleGymSort = (col) => {
    if (!onChangeGymQuery) return;
    const nextDir = gymQuery.gymSortBy === col && gymQuery.gymSortDir === 'desc' ? 'asc' : 'desc';
    onChangeGymQuery((prev) => ({ ...prev, gymSortBy: col, gymSortDir: nextDir, gymPage: 1 }));
  };

  const renderSortIcon = (col) => {
    if (gymQuery.gymSortBy !== col) return <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />;
    return gymQuery.gymSortDir === 'asc'
      ? <ArrowUp className="h-3 w-3 text-[#F24B3D]" aria-hidden="true" />
      : <ArrowDown className="h-3 w-3 text-[#F24B3D]" aria-hidden="true" />;
  };

  const primaryKpis = [
    {
      label: 'Total Registered Gyms',
      value: formatNumber(saas.totalGyms),
      sub: `${formatNumber(saas.suspendedGyms ?? 0)} suspended • ${formatNumber(saas.inactiveGyms ?? 0)} inactive`,
      tooltip: 'Total gym organizations registered in the selected environment scope.',
      section: 'tenants',
      icon: Building2,
      accent: 'text-white',
    },
    {
      label: 'Active Gyms',
      value: formatNumber(saas.activeGyms),
      sub: 'Current operational tenant accounts',
      tooltip: 'Gyms with ACTIVE platform status.',
      section: 'tenants',
      icon: CheckCircle2,
      accent: 'text-emerald-400',
    },
    {
      label: 'Paying Gyms',
      value: formatNumber(saas.payingGyms),
      sub: `ARPU: ${saas.arpu !== null && saas.arpu !== undefined ? formatCurrency(saas.arpu) : '—'}`,
      tooltip: 'Gyms with an ACTIVE paid SaaS subscription (excludes trials & sandbox in LIVE mode).',
      section: 'plans',
      icon: CreditCard,
      accent: 'text-emerald-400',
    },
    {
      label: 'Trial Gyms',
      value: formatNumber(saas.trialGyms),
      sub: `Conv: ${saas.trialToPaidRatePct !== null && saas.trialToPaidRatePct !== undefined ? `${saas.trialToPaidRatePct}%` : '—'}`,
      tooltip: 'Gyms currently in TRIALING subscription status.',
      section: 'tenants',
      icon: Clock,
      accent: 'text-sky-400',
    },
    {
      label: 'Monthly Recurring (MRR)',
      value: formatCurrency(saas.mrr),
      sub: 'Normalized recurring subscriptions',
      tooltip: 'Sum of normalized monthly recurring subscription values from ACTIVE paid plans. Excludes one-time charges & sandbox.',
      section: 'revenue',
      icon: IndianRupee,
      accent: 'text-[#F24B3D]',
    },
    {
      label: 'Annual Recurring (ARR)',
      value: formatCurrency(saas.arr),
      sub: 'Annualized MRR (MRR × 12)',
      tooltip: 'Annualized Monthly Recurring Revenue (12 × current MRR).',
      section: 'revenue',
      icon: TrendingUp,
      accent: 'text-white',
    },
  ];

  const secondaryMetrics = [
    { label: `New Gyms (${dateRange.from ? `${periodDays}d` : 'Period'})`, value: formatNumber(saas.newRegistrations), delta: saas.newRegistrationsPct, section: 'tenants' },
    { label: 'Expiring SaaS (7d)', value: formatNumber(saas.expiringSubscriptions), section: 'tenants', warn: (saas.expiringSubscriptions || 0) > 0 },
    { label: 'Expired SaaS', value: formatNumber(saas.expiredSubscriptions), section: 'tenants', warn: (saas.expiredSubscriptions || 0) > 0 },
    { label: 'Failed SaaS Payments', value: formatNumber(saas.failedPaymentsCount), section: 'revenue', danger: (saas.failedPaymentsCount || 0) > 0 },
    { label: 'Outstanding Invoices', value: `${formatNumber(saas.outstandingInvoicesCount)} (${formatCurrency(saas.outstandingInvoicesAmount)})`, section: 'revenue', warn: (saas.outstandingInvoicesCount || 0) > 0 },
    { label: 'Cancelled (Period)', value: formatNumber(saas.cancelledSubscriptions), section: 'tenants' },
    { label: 'Customer Churn Rate', value: saas.churnRatePct !== null && saas.churnRatePct !== undefined ? `${saas.churnRatePct}%` : '—', section: 'revenue' },
    { label: 'Trial-to-Paid Rate', value: saas.trialToPaidRatePct !== null && saas.trialToPaidRatePct !== undefined ? `${saas.trialToPaidRatePct}%` : '—', section: 'plans' },
  ];

  return (
    <div className="space-y-6">
      {/* 1. Page Header & Environment Controls */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 pb-4 border-b border-[#202027]">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="mm-page-title">Platform Overview</h1>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              environment === 'SANDBOX'
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : environment === 'ALL'
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            }`}>
              {environment === 'SANDBOX' && <FlaskConical className="h-3 w-3" aria-hidden="true" />}
              {environment === 'LIVE' ? 'Production Gyms' : environment === 'SANDBOX' ? 'Sandbox Test Gyms' : 'All Gyms (Split View)'}
            </span>
          </div>
          <p className="text-xs text-[#9CA0A8] mt-1">
            GymOS SaaS Command Center • Business performance, platform reliability, infrastructure &amp; gym ecosystem
            {lastRefreshedAt && (
              <span className="ml-2 font-mono text-[11px] text-[#6B7280]">
                • Last refreshed: {formatRelativeTime(lastRefreshedAt)}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onChangeEnvironment && (
            <select
              aria-label="Dashboard environment"
              value={environment}
              onChange={(e) => onChangeEnvironment(e.target.value)}
              className="min-h-[38px] rounded-lg border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 text-xs font-semibold text-white"
            >
              <option value="LIVE">Production Gyms</option>
              <option value="SANDBOX">Sandbox Test Gyms</option>
              <option value="ALL">All Gyms</option>
            </select>
          )}

          <div className="inline-flex items-center rounded-lg border border-[#2A2A32] bg-[#16161A] p-0.5 text-xs">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onChangePeriod(d)}
                className={`rounded-md px-2.5 py-1.5 font-semibold cursor-pointer transition ${
                  periodDays === d ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8] hover:text-white'
                }`}
              >
                {d}d
              </button>
            ))}
            <button
              type="button"
              onClick={() => onChangePeriod('custom')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-semibold cursor-pointer transition ${
                periodDays === 'custom' ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8] hover:text-white'
              }`}
            >
              <Calendar className="h-3 w-3" aria-hidden="true" /> Custom
            </button>
          </div>

          {periodDays === 'custom' && onChangeCustomRange && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Custom start date"
                value={customRange.from}
                onChange={(e) => onChangeCustomRange({ ...customRange, from: e.target.value })}
                className="min-h-[38px] rounded-lg border border-[#2A2A32] bg-[#16161A] px-2.5 py-1 text-xs text-white"
              />
              <span className="text-xs text-[#9CA0A8]">to</span>
              <input
                type="date"
                aria-label="Custom end date"
                value={customRange.to}
                onChange={(e) => onChangeCustomRange({ ...customRange, to: e.target.value })}
                className="min-h-[38px] rounded-lg border border-[#2A2A32] bg-[#16161A] px-2.5 py-1 text-xs text-white"
              />
            </div>
          )}

          <button
            type="button"
            disabled={exporting}
            onClick={onExportCsv}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 text-xs font-semibold text-[#C2C5CC] hover:text-white hover:border-[#F24B3D] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export Report'}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>

      {environment !== 'LIVE' && (
        <div className={`rounded-lg border px-4 py-2.5 flex items-center justify-between gap-3 text-xs ${
          environment === 'SANDBOX'
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            : 'border-sky-500/40 bg-sky-500/10 text-sky-200'
        }`}>
          <span className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
            {environment === 'SANDBOX'
              ? 'Viewing Sandbox Test Gyms only. Sandbox transactions and tenants are isolated from production revenue and customer KPIs.'
              : 'Viewing All Gyms. Production and Sandbox SaaS metrics are explicitly separated to prevent test data from inflating real MRR.'}
          </span>
          <button
            type="button"
            onClick={() => onChangeEnvironment('LIVE')}
            className="font-semibold underline shrink-0 cursor-pointer"
          >
            Switch to Production
          </button>
        </div>
      )}

      {loading && !dashboard && <DashboardSkeleton />}

      {!loading && error && !dashboard && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold uppercase text-rose-300">Unable to load platform overview</h2>
            <p className="text-xs text-rose-200/80">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {dashboard && (
        <>
          {error && (
            <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-rose-200">
              <span>Showing last known data — refresh failed: {error}</span>
              <button type="button" onClick={onRefresh} className="font-semibold underline cursor-pointer shrink-0">
                Retry
              </button>
            </div>
          )}

          {/* 2. Platform Health Summary Bar */}
          <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${healthMeta.badge}`}>
                <span className={`h-2 w-2 rounded-full ${healthMeta.dot}`} />
                Platform Status: {health.label || healthMeta.label}
              </span>
              <span className="text-xs text-[#C2C5CC]">
                Critical Incidents: <strong className="text-white mm-tabular">{health.criticalIncidents ?? 0}</strong>
              </span>
              {Array.isArray(health.degradedReasons) && health.degradedReasons.length > 0 && (
                <span className="text-xs text-amber-300">
                  Degraded: {health.degradedReasons.slice(0, 2).join(', ')}
                </span>
              )}
              {health.checkedAt && (
                <span className="text-[11px] font-mono text-[#9CA0A8]">
                  Checked: {formatRelativeTime(health.checkedAt)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSelectSection('health')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F24B3D] hover:underline cursor-pointer shrink-0"
            >
              System Health <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* 3. SaaS Business Performance */}
          <section className="space-y-3" aria-label="SaaS Business Performance">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">SaaS Business Performance</h2>
                <p className="text-[11px] text-[#9CA0A8]">
                  Current-state customer &amp; recurring revenue KPIs • Period metrics ({dateRange.from} to {dateRange.to})
                </p>
              </div>
              {saas.byEnvironment && (
                <div className="text-[11px] font-mono text-[#C2C5CC] bg-[#16161A] border border-[#2A2A32] rounded-lg px-3 py-1">
                  Prod MRR: <strong className="text-emerald-400">{formatCurrency(saas.byEnvironment.live?.mrr)}</strong>
                  <span className="mx-2 text-[#6B7280]">|</span>
                  Sandbox MRR: <strong className="text-amber-300">{formatCurrency(saas.byEnvironment.sandbox?.mrr)}</strong>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              {primaryKpis.map((kpi) => {
                const Icon = kpi.icon;
                return (
                  <button
                    key={kpi.label}
                    type="button"
                    title={kpi.tooltip}
                    onClick={() => onSelectSection(kpi.section)}
                    className="text-left rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 hover:border-[#F24B3D]/60 transition-colors cursor-pointer flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[11px] font-medium text-[#9CA0A8] flex items-center gap-1">
                        {kpi.label}
                        <Info className="h-3 w-3 text-[#6B7280]" aria-hidden="true" />
                      </span>
                      <Icon className="h-4 w-4 text-[#F24B3D] shrink-0" aria-hidden="true" />
                    </div>
                    <div className={`mt-2 text-2xl font-bold mm-tabular ${kpi.accent}`}>{kpi.value}</div>
                    <div className="mt-1 text-[11px] text-[#C2C5CC] mm-tabular truncate">{kpi.sub}</div>
                  </button>
                );
              })}
            </div>

            {/* Compact Secondary SaaS Metrics Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-y sm:divide-y-0 sm:divide-x divide-[#202027] rounded-xl border border-[#2A2A32] bg-[#111114] overflow-hidden">
              {secondaryMetrics.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => onSelectSection(m.section)}
                  className="text-left px-3 py-2.5 hover:bg-[#1E1E24] transition-colors cursor-pointer"
                >
                  <div className="text-[10px] font-medium text-[#9CA0A8] truncate">{m.label}</div>
                  <div className={`text-sm font-bold mm-tabular mt-0.5 ${
                    m.danger ? 'text-rose-400' : m.warn ? 'text-amber-300' : 'text-white'
                  }`}>
                    {m.value}
                  </div>
                  {m.delta !== undefined && (
                    <div className="mt-0.5">
                      <TrendDeltaBadge pct={m.delta} />
                    </div>
                  )}
                </button>
              ))}
            </div>

            {/* Explicitly Separated SaaS Revenue vs Gym Ecosystem Revenue */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#F24B3D]">GymOS SaaS Revenue</span>
                    <h3 className="text-xs font-bold text-white mt-0.5">Platform Subscriptions &amp; Billing Earned by GymOS</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectSection('revenue')}
                    className="text-xs font-semibold text-[#F24B3D] hover:underline cursor-pointer shrink-0"
                  >
                    SaaS Billing →
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1 border-t border-[#202027]">
                  <div>
                    <span className="text-[11px] text-[#9CA0A8] block">Collected (Period)</span>
                    <span className="text-base font-bold text-emerald-400 mm-tabular">{formatCurrency(saasRev.confirmedCollectedInPeriod)}</span>
                    <div className="mt-0.5"><TrendDeltaBadge pct={saasRev.confirmedCollectedInPeriodPct} /></div>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#9CA0A8] block">All-Time SaaS</span>
                    <span className="text-base font-bold text-white mm-tabular">{formatCurrency(saasRev.confirmedCollectedAllTime)}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#9CA0A8] block">Outstanding Invoices</span>
                    <span className="text-base font-bold text-amber-300 mm-tabular">{formatCurrency(saasRev.outstandingInvoicesAmount)}</span>
                    <span className="text-[10px] text-[#9CA0A8] block">{saasRev.outstandingInvoicesCount ?? 0} open</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#9CA0A8] block">Refunds (Period)</span>
                    <span className="text-base font-bold text-rose-300 mm-tabular">{formatCurrency(saasRev.refundedInPeriod)}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">Gym Ecosystem Revenue</span>
                    <h3 className="text-xs font-bold text-white mt-0.5">Member Collections Earned by Registered Gyms (Separate)</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectSection('tenants')}
                    className="text-xs font-semibold text-sky-400 hover:underline cursor-pointer shrink-0"
                  >
                    View Gyms →
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs pt-1 border-t border-[#202027]">
                  <div>
                    <span className="text-[11px] text-[#9CA0A8] block">Collected (Period)</span>
                    <span className="text-base font-bold text-emerald-400 mm-tabular">{formatCurrency(gymRev.confirmedCollectionsInPeriod)}</span>
                    <span className="text-[10px] text-[#9CA0A8] block">{formatNumber(gymRev.paymentCountInPeriod)} payments</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#9CA0A8] block">Current Month</span>
                    <span className="text-base font-bold text-white mm-tabular">{formatCurrency(gymRev.confirmedCollectionsMonth)}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#9CA0A8] block">All-Time Ecosystem</span>
                    <span className="text-base font-bold text-white mm-tabular">{formatCurrency(gymRev.confirmedCollectionsTotal)}</span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4. Requires Attention (Prioritized Alert Center) */}
          <section className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5 space-y-3" aria-label="Requires Attention">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">Requires Attention</h2>
                <span className="text-xs text-[#9CA0A8] mm-tabular">({alerts.length})</span>
              </div>
              {alerts.length > 0 && (
                <div className="inline-flex items-center gap-1 text-[11px]">
                  {[
                    { id: 'all', label: `All (${alerts.length})` },
                    { id: 'critical', label: `Critical (${alertCounts.critical})` },
                    { id: 'warning', label: `Warning (${alertCounts.warning})` },
                    { id: 'info', label: `Info (${alertCounts.info})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAlertSeverityFilter(tab.id)}
                      className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                        alertSeverityFilter === tab.id ? 'bg-[#D62E1F] text-white' : 'bg-[#111114] text-[#9CA0A8] hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredAlerts.length === 0 ? (
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 flex items-center gap-2.5 text-xs text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>No actionable platform alerts in this filter.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {filteredAlerts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onSelectSection(a.section || 'tenants')}
                    className="w-full text-left rounded-lg border border-[#2A2A32] bg-[#111114] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:border-[#F24B3D]/60 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {a.severity === 'critical' ? (
                        <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
                      ) : a.severity === 'warning' ? (
                        <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Info className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{a.title}</div>
                        <div className="text-[11px] text-[#9CA0A8] truncate">
                          {a.severity.toUpperCase()} • Scope: {a.scope || environment}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-[#9CA0A8] shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 5. Platform Infrastructure & Connectivity */}
          <section className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5 space-y-3" aria-label="Platform Infrastructure">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-[#F24B3D]" aria-hidden="true" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">Platform Infrastructure &amp; Connectivity</h2>
              </div>
              <button
                type="button"
                onClick={() => onSelectSection('health')}
                className="text-xs font-semibold text-[#F24B3D] hover:underline cursor-pointer"
              >
                Full Diagnostics →
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {infraItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectSection(item.section || 'health')}
                  className="text-left rounded-lg border border-[#24242C] bg-[#111114] p-3 hover:border-[#F24B3D]/50 transition-colors cursor-pointer space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{item.label}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold shrink-0 ${INFRA_STATUS_STYLE[item.status] || INFRA_STATUS_STYLE.UNKNOWN}`}>
                      {INFRA_STATUS_LABEL[item.status] || 'Unavailable'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9CA0A8] truncate">{item.summary}</div>
                </button>
              ))}
            </div>
          </section>

          {/* 6. Business Analytics (Tabbed) */}
          <section className="space-y-3" aria-label="Business Analytics">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">Business Analytics</h2>
                <p className="text-[11px] text-[#9CA0A8]">
                  Period window: {dateRange.from} to {dateRange.to} ({periodDays === 'custom' ? `${dateRange.from}–${dateRange.to}` : `${periodDays} days`})
                </p>
              </div>
              <div className="inline-flex flex-wrap rounded-lg border border-[#2A2A32] bg-[#16161A] p-1 text-xs">
                {[
                  { id: 'saas', label: 'SaaS Revenue & Growth' },
                  { id: 'plans', label: 'Plan Distribution' },
                  { id: 'ecosystem', label: 'Gym Ecosystem Trends' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAnalyticsTab(t.id)}
                    className={`rounded-md px-3 py-1 font-semibold cursor-pointer transition ${
                      analyticsTab === t.id ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8] hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {analyticsTab === 'saas' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <BarTrendChart
                  title="SaaS Revenue Trend"
                  subtitle={`Confirmed SaaS collections (${periodDays === 'custom' ? 'Custom' : `${periodDays}d`})`}
                  data={analytics.saasRevenueTrend || []}
                  valueFormatter={(v) => formatCurrency(v)}
                  accentColor="#10B981"
                  emptyMessage="No confirmed SaaS payments in this period"
                />
                <BarTrendChart
                  title="Gym Registration Trend"
                  subtitle={`New gym registrations (${periodDays === 'custom' ? 'Custom' : `${periodDays}d`})`}
                  data={analytics.gymRegistrationTrend || []}
                  valueKey="registrations"
                  accentColor="#F24B3D"
                  emptyMessage="No new gym registrations in this period"
                />
              </div>
            )}

            {analyticsTab === 'plans' && (
              <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-white mb-3">
                  Subscription Plan Distribution &amp; MRR Contribution
                </h3>
                {(analytics.planDistribution || []).length === 0 ? (
                  <p className="text-xs text-[#9CA0A8]">No subscription plans configured.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {(analytics.planDistribution || []).map((plan) => (
                      <div key={plan.planId} className="rounded-lg border border-[#24242C] bg-[#111114] p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white">{plan.planName}</span>
                          <span className="text-xs font-mono font-bold text-emerald-400">
                            {formatCurrency(plan.mrrContribution)}/mo
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[11px] text-[#9CA0A8] pt-1 border-t border-[#202027]">
                          <div>Total: <strong className="text-white mm-tabular">{plan.totalGyms}</strong></div>
                          <div>Paid: <strong className="text-emerald-400 mm-tabular">{plan.activeGyms}</strong></div>
                          <div>Trial: <strong className="text-sky-400 mm-tabular">{plan.trialingGyms}</strong></div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {analyticsTab === 'ecosystem' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <BarTrendChart
                  title="Membership Creations"
                  subtitle={`New: ${ecosystem.memberships?.newInPeriod ?? 0} • Renewals: ${ecosystem.memberships?.renewalsInPeriod ?? 0} • Imported: ${ecosystem.memberships?.importedInPeriod ?? 0}`}
                  data={analytics.gymEcosystemTrends?.membershipTrend || []}
                  accentColor="#F24B3D"
                />
                <BarTrendChart
                  title="Gym Collections Trend"
                  subtitle="Member payments collected by gyms"
                  data={analytics.gymEcosystemTrends?.gymRevenueTrend || []}
                  valueFormatter={(v) => formatCurrency(v)}
                  accentColor="#10B981"
                />
                <BarTrendChart
                  title="Attendance Activity"
                  subtitle="Daily member check-ins across gyms"
                  data={analytics.gymEcosystemTrends?.attendanceTrend || []}
                  accentColor="#F59E0B"
                />
              </div>
            )}
          </section>

          {/* 7. Gym Ecosystem Statistics */}
          <section className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5 space-y-3" aria-label="Gym Ecosystem Statistics">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">Gym Ecosystem</h2>
                <p className="text-[11px] text-[#9CA0A8]">
                  Operational metrics across registered gyms (deleted records excluded from current-state counts)
                </p>
              </div>
              {ecosystem.members?.unassignedBranch > 0 && (
                <span className="text-[11px] text-amber-300">
                  Note: {ecosystem.members.unassignedBranch} active member(s) have no branch assigned
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-lg border border-[#24242C] bg-[#111114] p-3">
                <div className="text-[11px] text-[#9CA0A8] flex items-center justify-between">
                  <span>Branches</span>
                  <Building2 className="h-3.5 w-3.5 text-[#F24B3D]" aria-hidden="true" />
                </div>
                <div className="text-lg font-bold text-white mm-tabular mt-1">{formatNumber(ecosystem.branches?.total)}</div>
                <div className="text-[11px] text-[#9CA0A8]">{ecosystem.branches?.active ?? 0} active • {ecosystem.branches?.inactive ?? 0} inactive</div>
              </div>
              <div className="rounded-lg border border-[#24242C] bg-[#111114] p-3">
                <div className="text-[11px] text-[#9CA0A8] flex items-center justify-between">
                  <span>Members</span>
                  <Users className="h-3.5 w-3.5 text-[#F24B3D]" aria-hidden="true" />
                </div>
                <div className="text-lg font-bold text-white mm-tabular mt-1">{formatNumber(ecosystem.members?.total)}</div>
                <div className="text-[11px] text-[#9CA0A8]">{ecosystem.members?.active ?? 0} active • {ecosystem.members?.inactive ?? 0} inactive</div>
              </div>
              <div className="rounded-lg border border-[#24242C] bg-[#111114] p-3">
                <div className="text-[11px] text-[#9CA0A8] flex items-center justify-between">
                  <span>Memberships</span>
                  <Layers className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                </div>
                <div className="text-lg font-bold text-emerald-400 mm-tabular mt-1">{formatNumber(ecosystem.memberships?.active)}</div>
                <div className="text-[11px] text-amber-300">{ecosystem.memberships?.expiringSoon ?? 0} expiring 7d • {ecosystem.memberships?.expired ?? 0} expired</div>
              </div>
              <div className="rounded-lg border border-[#24242C] bg-[#111114] p-3">
                <div className="text-[11px] text-[#9CA0A8] flex items-center justify-between">
                  <span>Staff &amp; Trainers</span>
                  <Dumbbell className="h-3.5 w-3.5 text-[#F24B3D]" aria-hidden="true" />
                </div>
                <div className="text-lg font-bold text-white mm-tabular mt-1">{formatNumber(ecosystem.staff?.totalEmployees)} / {formatNumber(ecosystem.staff?.trainers)}</div>
                <div className="text-[11px] text-[#9CA0A8]">{ecosystem.staff?.activeEmployees ?? 0} active staff</div>
              </div>
              <div className="rounded-lg border border-[#24242C] bg-[#111114] p-3">
                <div className="text-[11px] text-[#9CA0A8] flex items-center justify-between">
                  <span>Today&apos;s Attendance</span>
                  <CalendarCheck className="h-3.5 w-3.5 text-[#F24B3D]" aria-hidden="true" />
                </div>
                <div className="text-lg font-bold text-white mm-tabular mt-1">{formatNumber(ecosystem.attendanceToday?.checkIns)}</div>
                <div className="text-[11px] text-[#9CA0A8]">{ecosystem.attendanceToday?.currentlyActive ?? 0} inside gyms</div>
              </div>
              <div className="rounded-lg border border-[#24242C] bg-[#111114] p-3">
                <div className="text-[11px] text-[#9CA0A8] flex items-center justify-between">
                  <span>Gym Collections</span>
                  <IndianRupee className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                </div>
                <div className="text-lg font-bold text-emerald-400 mm-tabular mt-1">{formatCurrency(gymRev.confirmedCollectionsInPeriod)}</div>
                <div className="text-[11px] text-[#9CA0A8]">Month: {formatCurrency(gymRev.confirmedCollectionsMonth)}</div>
              </div>
            </div>
          </section>

          {/* 8. Gym & Branch Overview */}
          <section className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5 space-y-4" aria-label="Gym and Branch Overview">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">Gym &amp; Branch Overview</h2>
                <p className="text-[11px] text-[#9CA0A8]">
                  Registered gyms, subscription status, biometric fleet &amp; activity ({gymsOverview.pagination?.total ?? 0} total)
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
                  <Search className="h-3.5 w-3.5 text-[#9CA0A8] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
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
                    className="min-h-[34px] rounded-lg border border-[#2A2A32] bg-[#111114] pl-8 pr-3 py-1 text-xs text-white placeholder-[#6B7280]"
                  />
                </form>
                <select
                  aria-label="Filter gym status"
                  value={gymQuery.gymStatus}
                  onChange={(e) => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymStatus: e.target.value, gymPage: 1 }))}
                  className="min-h-[34px] rounded-lg border border-[#2A2A32] bg-[#111114] px-2.5 py-1 text-xs text-white"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="TRIALING">Trialing</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="EXPIRED">Expired</option>
                </select>
                <button
                  type="button"
                  onClick={() => onSelectSection('tenants')}
                  className="text-xs font-semibold text-[#F24B3D] hover:underline cursor-pointer shrink-0"
                >
                  View All Gyms →
                </button>
              </div>
            </div>

            {(gymsOverview.items || []).length === 0 ? (
              <div className="rounded-lg border border-[#24242C] bg-[#111114] p-6 text-center text-xs text-[#9CA0A8]">
                No gyms match the current environment or filter criteria.
              </div>
            ) : (
              <>
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                        <th className="py-2.5 pr-3">
                          <button type="button" onClick={() => handleGymSort('name')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Gym {renderSortIcon('name')}
                          </button>
                        </th>
                        <th className="py-2.5 pr-3">Env</th>
                        <th className="py-2.5 pr-3">Location</th>
                        <th className="py-2.5 pr-3">Plan / Sub</th>
                        <th className="py-2.5 pr-3">
                          <button type="button" onClick={() => handleGymSort('branches')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Branches {renderSortIcon('branches')}
                          </button>
                        </th>
                        <th className="py-2.5 pr-3">
                          <button type="button" onClick={() => handleGymSort('members')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Members {renderSortIcon('members')}
                          </button>
                        </th>
                        <th className="py-2.5 pr-3">Devices / Bridges</th>
                        <th className="py-2.5 pr-3">
                          <button type="button" onClick={() => handleGymSort('lastActivity')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Last Activity {renderSortIcon('lastActivity')}
                          </button>
                        </th>
                        <th className="py-2.5">
                          <button type="button" onClick={() => handleGymSort('status')} className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                            Status {renderSortIcon('status')}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {gymsOverview.items.map((g) => (
                        <tr
                          key={g.id}
                          onClick={() => onOpenTenant(g.id)}
                          className="border-b border-[#1E1E24] hover:bg-[#1E1E24] cursor-pointer transition-colors"
                        >
                          <td className="py-3 pr-3 font-semibold text-white">{g.name}</td>
                          <td className="py-3 pr-3">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              g.environment === 'SANDBOX' ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'
                            }`}>
                              {g.environment}
                            </span>
                          </td>
                          <td className="py-3 pr-3 text-[#C2C5CC]">{g.location}</td>
                          <td className="py-3 pr-3">
                            <div className="text-white font-medium">{g.planName}</div>
                            <div className="text-[10px] text-[#9CA0A8]">{g.subscriptionStatus}</div>
                          </td>
                          <td className="py-3 pr-3 font-mono">{g.branchCount}</td>
                          <td className="py-3 pr-3 font-mono">
                            {g.memberCount} <span className="text-[#9CA0A8]">({g.activeMemberships} act)</span>
                          </td>
                          <td className="py-3 pr-3 font-mono text-[11px]">
                            <span>{g.devicesOnline}/{g.devicesTotal} dev</span>
                            <span className="mx-1 text-[#6B7280]">•</span>
                            <span>{g.bridgesOnline}/{g.bridgesTotal} brg</span>
                          </td>
                          <td className="py-3 pr-3 font-mono text-[11px] text-[#9CA0A8]">{formatRelativeTime(g.lastActivityAt)}</td>
                          <td className="py-3">
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              g.status === 'ACTIVE' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                            }`}>
                              {g.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile / Tablet Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
                  {gymsOverview.items.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => onOpenTenant(g.id)}
                      className="text-left rounded-lg border border-[#2A2A32] bg-[#111114] p-3.5 space-y-2 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-white">{g.name}</div>
                          <div className="text-[11px] text-[#9CA0A8]">{g.location} • {g.planName} ({g.subscriptionStatus})</div>
                        </div>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          g.status === 'ACTIVE' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                        }`}>
                          {g.status}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] pt-1.5 border-t border-[#202027]">
                        <div><span className="text-[#9CA0A8] block">Branches</span><span className="font-mono text-white">{g.branchCount}</span></div>
                        <div><span className="text-[#9CA0A8] block">Members</span><span className="font-mono text-white">{g.memberCount}</span></div>
                        <div><span className="text-[#9CA0A8] block">Devices</span><span className="font-mono text-white">{g.devicesOnline}/{g.devicesTotal}</span></div>
                      </div>
                    </button>
                  ))}
                </div>

                {gymsOverview.pagination?.totalPages > 1 && (
                  <div className="flex items-center justify-between pt-2 border-t border-[#202027] text-xs text-[#9CA0A8]">
                    <span>
                      Page {gymsOverview.pagination.page} of {gymsOverview.pagination.totalPages}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page <= 1}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: Math.max(1, p.gymPage - 1) }))}
                        className="rounded-lg border border-[#2A2A32] px-2.5 py-1 disabled:opacity-40 cursor-pointer hover:text-white"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={gymsOverview.pagination.page >= gymsOverview.pagination.totalPages}
                        onClick={() => onChangeGymQuery && onChangeGymQuery((p) => ({ ...p, gymPage: p.gymPage + 1 }))}
                        className="rounded-lg border border-[#2A2A32] px-2.5 py-1 disabled:opacity-40 cursor-pointer hover:text-white"
                      >
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* 9. Recent Platform Activity + 10. Quick Actions */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="lg:col-span-2 rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5 space-y-3" aria-label="Recent Platform Activity">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#F24B3D]" aria-hidden="true" />
                  <h2 className="text-sm font-bold uppercase tracking-wider text-white">Recent Platform Activity</h2>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSection('audit')}
                  className="text-xs font-semibold text-[#F24B3D] hover:underline cursor-pointer"
                >
                  View All Activity →
                </button>
              </div>

              {recentActivity.length === 0 ? (
                <div className="text-xs text-[#9CA0A8] py-4">No recent platform activity recorded.</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {recentActivity.slice(0, 8).map((act) => (
                    <div
                      key={act.id}
                      className="rounded-lg border border-[#202027] bg-[#111114] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{act.type || 'Platform Event'}</div>
                        <div className="text-[11px] text-[#9CA0A8] truncate">
                          {act.name || 'Record'} • {act.branch || 'Platform'}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-[#9CA0A8] shrink-0">
                        {formatRelativeTime(act.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5 space-y-3" aria-label="Quick Actions">
              <h2 className="text-sm font-bold uppercase tracking-wider text-white">Quick Actions</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 text-xs">
                {[
                  { label: 'Manage Gyms', section: 'tenants', icon: Building2 },
                  { label: 'Plans & Subscriptions', section: 'plans', icon: CreditCard },
                  { label: 'SaaS Revenue & Invoices', section: 'revenue', icon: IndianRupee },
                  { label: 'System Health', section: 'health', icon: Database },
                  { label: 'Biometric Device Fleet', section: 'devices', icon: Wifi },
                  { label: 'Support Tickets', section: 'support', icon: LifeBuoy },
                  { label: 'Platform Settings', section: 'settings', icon: Settings },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.section}
                      type="button"
                      onClick={() => onSelectSection(item.section)}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#24242C] bg-[#111114] px-3 py-2 font-semibold text-[#D0D0D0] hover:border-[#F24B3D] hover:text-white cursor-pointer transition-colors"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Icon className="h-3.5 w-3.5 text-[#F24B3D] shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <ArrowRight className="h-3 w-3 text-[#6B7280] shrink-0" aria-hidden="true" />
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
