import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  Download,
  IndianRupee,
  RefreshCw,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;
const formatDate = (val) =>
  val ? new Date(val).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

const DATE_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'thisMonth', label: 'This Month' },
  { id: 'lastMonth', label: 'Last Month' },
  { id: 'thisQuarter', label: 'This Quarter' },
  { id: 'thisYear', label: 'This Year' },
  { id: 'custom', label: 'Custom Range' },
];

function RevenueSkeleton() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-24 rounded-lg border border-[#202027] bg-[#16161A]" />
        ))}
      </div>
      <div className="h-56 rounded-lg border border-[#202027] bg-[#16161A]" />
      <div className="h-64 rounded-lg border border-[#202027] bg-[#16161A]" />
    </div>
  );
}

export default function PlatformRevenueView({
  report,
  paymentsData,
  invoices,
  loading,
  error,
  filters,
  onChangeFilter,
  onResetFilters,
  onRefresh,
  onExportCsv,
  onOpenTenant,
  onRefundPayment,
  onDownloadInvoice,
}) {
  const [refundTarget, setRefundTarget] = React.useState(null);
  const [refundAmount, setRefundAmount] = React.useState('');
  const [refundReason, setRefundReason] = React.useState('');
  const [refunding, setRefunding] = React.useState(false);
  const [refundError, setRefundError] = React.useState('');
  const summary = report?.summary || {};
  const collectionStatus = report?.collectionStatus || {};
  const trend = report?.trend || [];
  const byTenant = report?.byTenant || [];
  const topTenants = report?.topTenants || [];
  const byPlan = report?.byPlan || [];
  const byMethod = report?.byMethod || [];
  const recentRefunds = report?.recentRefunds || [];
  const insights = report?.insights || [];
  const filterOptions = report?.filterOptions || { tenants: [], plans: [], providers: ['RAZORPAY', 'SANDBOX', 'MANUAL'] };

  const payments = paymentsData?.items || [];
  const pagination = paymentsData?.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 };

  const maxTrend = Math.max(...trend.map((t) => Number(t.revenue || 0)), 1);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-[var(--text-primary)]">
            Platform revenue
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
            Monitor SaaS subscriptions, collections, transactions, and financial performance across gyms.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Revenue environment"
            value={filters.environment || 'LIVE'}
            onChange={(e) => onChangeFilter({ environment: e.target.value, page: 1 })}
            className="h-9 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 text-[13px] font-medium text-[var(--text-primary)]"
          >
            <option value="LIVE">Production</option>
            <option value="SANDBOX">Sandbox</option>
            <option value="ALL">All Environments</option>
          </select>

          <select
            aria-label="Revenue date range"
            value={filters.preset}
            onChange={(e) => onChangeFilter({ preset: e.target.value, page: 1 })}
            className="h-9 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 text-[13px] text-[var(--text-primary)]"
          >
            {DATE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onExportCsv}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BE2618] disabled:opacity-60 px-3.5 text-[13px] font-medium text-white cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* Custom Date Range Inputs */}
      {filters.preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#2A2A32] bg-[#16161A] p-3.5 text-xs">
          <label className="flex items-center gap-2 text-[#9CA0A8]">
            <span>From</span>
            <input
              type="date"
              value={filters.from}
              onChange={(e) => onChangeFilter({ from: e.target.value, page: 1 })}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 text-white"
            />
          </label>
          <label className="flex items-center gap-2 text-[#9CA0A8]">
            <span>To</span>
            <input
              type="date"
              value={filters.to}
              onChange={(e) => onChangeFilter({ to: e.target.value, page: 1 })}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 text-white"
            />
          </label>
        </div>
      )}

      {/* Loading State */}
      {loading && !report && <RevenueSkeleton />}

      {/* Error State (High-Contrast) */}
      {!loading && error && !report && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-[var(--bg-card)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--danger)]">Unable to load revenue data</h2>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1">{error}</p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BE2618] disabled:opacity-60 px-4 text-[13px] font-medium text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {report && (
        <>
          {error && (
            <div role="alert" className="rounded-lg border border-rose-500/40 bg-[var(--bg-card)] px-4 py-2.5 flex items-center justify-between gap-3 text-[13px] text-[var(--danger)]">
              <span>Showing last known revenue data — refresh failed: {error}</span>
              <button type="button" onClick={onRefresh} className="font-medium underline cursor-pointer shrink-0">
                Retry
              </button>
            </div>
          )}
          {/* Top 6 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <div className="flex items-center justify-between text-[11px] uppercase text-[#9CA0A8]">
                <span>Total Revenue</span>
                <IndianRupee className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-emerald-400">
                {formatCurrency(summary.totalRevenue)}
              </div>
              <div className="mt-1 text-[11px] flex items-center gap-1">
                {summary.growthPercent === null || summary.growthPercent === undefined ? (
                  <span className="text-[#9CA0A8]">
                    {summary.totalRevenue > 0 ? 'New revenue (no prior-period baseline)' : 'No previous-period revenue'}
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-0.5 font-semibold ${
                      summary.growthPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {summary.growthPercent >= 0 ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    {Math.abs(summary.growthPercent)}% vs previous period
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <div className="flex items-center justify-between text-[11px] uppercase text-[#9CA0A8]">
                <span>Net Revenue</span>
                <TrendingUp className="h-4 w-4 text-[#F24B3D]" />
              </div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-white">
                {formatCurrency(summary.netRevenue)}
              </div>
              <div className="mt-1 text-[11px] text-[#9CA0A8]">
                MRR: {formatCurrency(report.mrr)} • ARR: {formatCurrency(report.arr)}
              </div>
            </div>

            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <div className="flex items-center justify-between text-[11px] uppercase text-[#9CA0A8]">
                <span>Successful Payments</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-white">
                {summary.successfulPayments ?? 0}
              </div>
              <div className="mt-1 text-[11px] text-[#9CA0A8]">
                Avg Transaction: {formatCurrency(summary.averageTransaction)}
              </div>
            </div>

            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <div className="flex items-center justify-between text-[11px] uppercase text-[#9CA0A8]">
                <span>Average Transaction</span>
                <CreditCard className="h-4 w-4 text-[#F24B3D]" />
              </div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-white">
                {formatCurrency(summary.averageTransaction)}
              </div>
              <div className="mt-1 text-[11px] text-[#9CA0A8]">Settled CAPTURED payments</div>
            </div>

            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <div className="flex items-center justify-between text-[11px] uppercase text-[#9CA0A8]">
                <span>Refunds</span>
                <Activity className="h-4 w-4 text-rose-400" />
              </div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-rose-400">
                {formatCurrency(summary.refundsAmount)}
              </div>
              <div className="mt-1 text-[11px] text-[#9CA0A8]">
                {summary.refundCount ?? 0} refunds • {summary.refundRate ?? 0}% rate
              </div>
            </div>

            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <div className="flex items-center justify-between text-[11px] uppercase text-[#9CA0A8]">
                <span>Pending Payments</span>
                <AlertTriangle className="h-4 w-4 text-amber-400" />
              </div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-amber-400">
                {formatCurrency(summary.pendingAmount)}
              </div>
              <div className="mt-1 text-[11px] text-[#9CA0A8]">
                {summary.pendingCount ?? 0} pending • {summary.failedCount ?? 0} failed
              </div>
            </div>
          </div>

          {/* Empty Period State */}
          {summary.successfulPayments === 0 &&
          summary.pendingCount === 0 &&
          summary.failedCount === 0 &&
          summary.refundCount === 0 ? (
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-8 text-center space-y-3">
              <p className="text-sm font-bold text-white">No revenue recorded for this period.</p>
              <p className="text-xs text-[#9CA0A8]">Try selecting a wider date range or clearing filters.</p>
              <button
                type="button"
                onClick={() => onChangeFilter({ preset: 'thisYear', tenantId: '', planId: '', status: 'ALL', provider: 'ALL', page: 1 })}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-4 py-2 text-xs font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
              >
                Change Date Range
              </button>
            </div>
          ) : (
            <>
              {/* Revenue Trend Chart */}
              <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold uppercase text-white">Revenue Trend</h2>
                    <p className="text-[11px] text-[#9CA0A8]">Confirmed settled SaaS revenue over time</p>
                  </div>
                  <div className="inline-flex rounded-xl border border-[#2A2A32] bg-[#16161A] p-1 text-xs">
                    {['daily', 'weekly', 'monthly'].map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => onChangeFilter({ granularity: g })}
                        className={`rounded-lg px-3 py-1 font-semibold capitalize cursor-pointer ${
                          filters.granularity === g ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8] hover:text-white'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>

                {trend.length === 0 ? (
                  <div className="h-32 flex items-center justify-center text-xs text-[#9CA0A8]">
                    No settled transactions in this period.
                  </div>
                ) : (
                  <div className="h-40 flex items-end gap-1.5 border-b border-[#202027] pb-2 overflow-x-auto">
                    {trend.map((pt) => {
                      const pct = Math.max((Number(pt.revenue || 0) / maxTrend) * 100, 8);
                      return (
                        <div
                          key={pt.label}
                          title={`${pt.label}: ${formatCurrency(pt.revenue)} (${pt.count} txns)`}
                          className="flex-1 min-w-[16px] h-full flex flex-col justify-end items-center gap-1"
                        >
                          <div
                            className="w-full max-w-[32px] rounded-t bg-emerald-500/85 hover:bg-emerald-400 transition-all"
                            style={{ height: `${pct}%` }}
                          />
                          <span className="text-[11px] font-mono text-[#9CA0A8] truncate max-w-full">{pt.label}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collection Status, Payment Attention & Insights */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                  <h2 className="text-sm font-bold uppercase text-white">Collection Status</h2>
                  {[
                    ['Successful', collectionStatus.successful, 'text-emerald-400'],
                    ['Pending', collectionStatus.pending, 'text-amber-400'],
                    ['Failed', collectionStatus.failed, 'text-rose-400'],
                    ['Refunded', collectionStatus.refunded, 'text-[#C2C5CC]'],
                  ].map(([lbl, stat, cls]) => (
                    <div key={lbl} className="flex items-center justify-between border-b border-[#222] py-1.5">
                      <span className="text-[#D0D0D0]">{lbl} ({stat?.count ?? 0})</span>
                      <span className={`font-mono font-bold ${cls}`}>{formatCurrency(stat?.amount)}</span>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                  <h2 className="text-sm font-bold uppercase text-white">Payment Issues</h2>
                  {(summary.pendingCount || 0) === 0 && (summary.failedCount || 0) === 0 ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-300">
                      No payment issues requiring attention.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {summary.pendingCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onChangeFilter({ status: 'CREATED', page: 1 })}
                          className="w-full text-left rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-300 cursor-pointer"
                        >
                          Pending Payments: {summary.pendingCount} txns ({formatCurrency(summary.pendingAmount)})
                        </button>
                      )}
                      {summary.failedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onChangeFilter({ status: 'FAILED', page: 1 })}
                          className="w-full text-left rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-rose-300 cursor-pointer"
                        >
                          Failed Payments: {summary.failedCount} txns ({formatCurrency(summary.failedAmount)})
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                  <h2 className="text-sm font-bold uppercase text-white">Revenue Insights</h2>
                  {insights.length === 0 ? (
                    <p className="text-[#9CA0A8]">Insufficient data for period insights.</p>
                  ) : (
                    <ul className="space-y-2 text-[#C2C5CC]">
                      {insights.map((ins, i) => (
                        <li key={i} className="border-l-2 border-[#F24B3D] pl-2.5 py-0.5">
                          {ins}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Revenue by Tenant & By Plan & By Payment Method */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold uppercase text-white">Revenue by Tenant</h2>
                    <span className="text-[11px] text-[#9CA0A8]">Top {topTenants.length} highlighted</span>
                  </div>
                  {byTenant.length === 0 ? (
                    <p className="text-[#9CA0A8]">No tenant collections in this period.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                            <th className="py-2 pr-2">Tenant</th>
                            <th className="py-2 pr-2 text-right">Revenue</th>
                            <th className="py-2 pr-2 text-right">Txns</th>
                            <th className="py-2 text-right">Share</th>
                          </tr>
                        </thead>
                        <tbody>
                          {byTenant.map((t) => (
                            <tr
                              key={t.tenantId}
                              onClick={() => t.tenantId && onOpenTenant(t.tenantId)}
                              className="border-b border-[#1E1E24] hover:bg-[#1E1E24] cursor-pointer"
                            >
                              <td className="py-2.5 pr-2 font-semibold text-white">{t.name}</td>
                              <td className="py-2.5 pr-2 text-right font-mono text-emerald-400">
                                {formatCurrency(t.revenue)}
                              </td>
                              <td className="py-2.5 pr-2 text-right font-mono">{t.transactions}</td>
                              <td className="py-2.5 text-right font-mono">{t.sharePercent}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                    <h2 className="text-sm font-bold uppercase text-white">Revenue by Plan</h2>
                    {byPlan.length === 0 ? (
                      <p className="text-[#9CA0A8]">No plan revenue in this period.</p>
                    ) : (
                      <div className="space-y-2">
                        {byPlan.map((p) => (
                          <div key={p.planId || p.planName} className="flex items-center justify-between border-b border-[#222] py-1.5">
                            <div>
                              <span className="font-semibold text-white">{p.planName}</span>
                              <span className="text-[#9CA0A8]"> • {p.successfulPayments} txns (avg {formatCurrency(p.averageTransactionValue)})</span>
                            </div>
                            <span className="font-mono font-bold text-emerald-400">{formatCurrency(p.revenue)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                    <h2 className="text-sm font-bold uppercase text-white">Revenue by Payment Method</h2>
                    {byMethod.length === 0 ? (
                      <p className="text-[#9CA0A8]">No payment method breakdown available.</p>
                    ) : (
                      <div className="space-y-2">
                        {byMethod.map((m) => (
                          <div key={m.provider} className="flex items-center justify-between border-b border-[#222] py-1.5">
                            <span className="font-semibold text-white">
                              {m.provider} ({m.count} txns)
                            </span>
                            <span className="font-mono text-white">
                              {formatCurrency(m.amount)} ({m.percentage}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Recent Refunds (when present) */}
          {recentRefunds.length > 0 && (
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3 text-xs">
              <h2 className="text-sm font-bold uppercase text-white">Recent Refunds ({recentRefunds.length})</h2>
              <div className="space-y-2">
                {recentRefunds.map((r) => (
                  <div key={r._id} className="flex flex-wrap items-center justify-between border-b border-[#222] py-2 gap-2">
                    <div>
                      <span className="font-semibold text-white">{r.tenantId?.name || 'Tenant'}</span>
                      <span className="text-[#9CA0A8]"> • {r.planId?.name || 'Plan'} • {formatDate(r.refundedAt || r.createdAt)}</span>
                    </div>
                    <span className="font-mono text-rose-400">
                      Refunded {formatCurrency(r.refund?.amount || r.refundedAmount || r.amount)} / {formatCurrency(r.amount)}
                      {r.refund?.refundId ? ` (${r.refund.refundId})` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent Transactions + Search + Filters + Pagination */}
          <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold uppercase text-white">
                Transactions ({pagination.total ?? payments.length})
              </h2>
              <button
                type="button"
                onClick={onResetFilters}
                className="text-[11px] text-[#F24B3D] font-semibold hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="h-3.5 w-3.5 text-[#9CA0A8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={filters.search}
                  onChange={(e) => onChangeFilter({ search: e.target.value, page: 1 })}
                  placeholder="Search order ID, payment ID, tenant, plan..."
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] pl-8 pr-8 py-2 text-white"
                />
                {filters.search && (
                  <button
                    type="button"
                    aria-label="Clear transaction search"
                    onClick={() => onChangeFilter({ search: '', page: 1 })}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA0A8] hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <select
                aria-label="Filter transactions by status"
                value={filters.status}
                onChange={(e) => onChangeFilter({ status: e.target.value, page: 1 })}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              >
                <option value="ALL">All Statuses</option>
                <option value="CAPTURED">Successful</option>
                <option value="CREATED">Pending</option>
                <option value="FAILED">Failed</option>
                <option value="REFUNDED">Refunded</option>
              </select>

              <select
                aria-label="Filter transactions by method"
                value={filters.provider}
                onChange={(e) => onChangeFilter({ provider: e.target.value, page: 1 })}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              >
                <option value="ALL">All Methods</option>
                {(filterOptions.providers || []).map((pr) => (
                  <option key={pr} value={pr}>
                    {pr}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter transactions by tenant"
                value={filters.tenantId}
                onChange={(e) => onChangeFilter({ tenantId: e.target.value, page: 1 })}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              >
                <option value="">All Tenants</option>
                {(filterOptions.tenants || []).map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter transactions by environment"
                value={filters.environment || 'LIVE'}
                onChange={(e) => onChangeFilter({ environment: e.target.value, page: 1 })}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              >
                <option value="LIVE">Live Environment</option>
                <option value="SANDBOX">Sandbox Only</option>
                <option value="ALL">All Environments</option>
              </select>

              <select
                aria-label="Filter transactions by plan"
                value={filters.planId}
                onChange={(e) => onChangeFilter({ planId: e.target.value, page: 1 })}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              >
                <option value="">All Plans</option>
                {(filterOptions.plans || []).map((pl) => (
                  <option key={pl._id} value={pl._id}>
                    {pl.name}
                  </option>
                ))}
              </select>
            </div>

            {payments.length === 0 ? (
              <div className="py-6 text-center text-[#9CA0A8]">No transactions match the current filters.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                      <th className="py-2 pr-2">Date</th>
                      <th className="py-2 pr-2">Transaction</th>
                      <th className="py-2 pr-2">Tenant</th>
                      <th className="py-2 pr-2">Plan</th>
                      <th className="py-2 pr-2">Method</th>
                      <th className="py-2 pr-2 text-right">Amount</th>
                      <th className="py-2 pr-2">Status</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((p) => {
                      const alreadyRefunded = Number(p.refund?.amount || 0);
                      const remaining = Math.max(0, Number(p.amount || 0) - alreadyRefunded);
                      return (
                      <tr key={p._id} className="border-b border-[#1E1E24]">
                        <td className="py-2.5 pr-2 text-[#9CA0A8]">{formatDate(p.paidAt || p.createdAt)}</td>
                        <td className="py-2.5 pr-2 font-mono text-[11px] text-white">
                          {p.providerPaymentId || p.providerOrderId || p._id.slice(-8)}
                        </td>
                        <td className="py-2.5 pr-2 font-semibold text-white">{p.tenantId?.name || '—'}</td>
                        <td className="py-2.5 pr-2 text-[#C2C5CC]">{p.planId?.name || '—'}</td>
                        <td className="py-2.5 pr-2 font-mono">{p.provider}</td>
                        <td className="py-2.5 pr-2 text-right font-mono text-white">
                          {formatCurrency(p.amount)}
                        </td>
                        <td className="py-2.5 pr-2 font-mono text-[#F24B3D]">
                          {p.status}
                          {p.refund?.status === 'PENDING' && ' (REFUND PENDING)'}
                        </td>
                        <td className="py-2.5 text-right">
                          {p.status === 'CAPTURED' && remaining > 0 && p.refund?.status !== 'PENDING' && onRefundPayment ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRefundTarget({ ...p, remainingRefundable: remaining });
                                setRefundAmount(String(remaining));
                                setRefundReason('');
                                setRefundError('');
                              }}
                              className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                            >
                              Refund
                            </button>
                          ) : (
                            <span className="text-[#9CA0A8]">—</span>
                          )}
                        </td>
                      </tr>
                    );})}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-[#9CA0A8]">
              <span>
                Page {pagination.page} of {pagination.totalPages || 1} ({pagination.total ?? 0} total)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={filters.page <= 1}
                  onClick={() => onChangeFilter({ page: filters.page - 1 })}
                  className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={filters.page >= (pagination.totalPages || 1)}
                  onClick={() => onChangeFilter({ page: filters.page + 1 })}
                  className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          </div>

          {/* Recent Invoices */}
          {invoices && invoices.length > 0 && (
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-2 text-xs">
              <h2 className="text-sm font-bold uppercase text-white">Recent SaaS Invoices ({invoices.length})</h2>
              {invoices.slice(0, 10).map((inv) => (
                <div key={inv._id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222] py-2">
                  <span className="font-mono">
                    {inv.invoiceNumber} • {inv.tenantId?.name || 'Tenant'} • {inv.planName}
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-white">
                      {formatCurrency(inv.totalAmount)} ({inv.status})
                    </span>
                    {onDownloadInvoice && (
                      <button
                        type="button"
                        onClick={() => onDownloadInvoice(inv._id, `${inv.invoiceNumber || 'saas-invoice'}.html`)}
                        className="rounded-lg border border-[#2A2A32] px-2.5 py-1 text-[11px] text-[#C2C5CC] hover:border-[#F24B3D] hover:text-white cursor-pointer"
                      >
                        Download
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Refund Confirmation Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (refunding) return;
              const amt = Number(refundAmount);
              if (!Number.isFinite(amt) || amt <= 0 || amt > refundTarget.remainingRefundable) {
                setRefundError(`Refund amount must be between ₹1 and ₹${refundTarget.remainingRefundable}.`);
                return;
              }
              if (refundReason.trim().length < 3) {
                setRefundError('Please enter a refund reason (min 3 characters).');
                return;
              }
              setRefunding(true);
              setRefundError('');
              try {
                await onRefundPayment(refundTarget._id, { amount: amt, reason: refundReason.trim() });
                setRefundTarget(null);
              } catch (err) {
                setRefundError(err.message || 'Refund failed.');
              } finally {
                setRefunding(false);
              }
            }}
            className="w-full max-w-md rounded-xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold uppercase text-white">Issue SaaS Refund</h3>
              <button type="button" onClick={() => setRefundTarget(null)} className="text-[#9CA0A8] hover:text-white cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="text-[#C2C5CC] space-y-1">
              <div>Tenant: <strong className="text-white">{refundTarget.tenantId?.name || '—'}</strong></div>
              <div>Provider Ref: <strong className="font-mono text-white">{refundTarget.providerPaymentId || refundTarget.providerOrderId}</strong> ({refundTarget.environment || 'LIVE'})</div>
              <div>Max Refundable: <strong className="text-emerald-400">{formatCurrency(refundTarget.remainingRefundable)}</strong></div>
            </div>
            {refundError && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">{refundError}</div>}
            <div>
              <label className="block text-[#9CA0A8] mb-1">Refund Amount (INR) *</label>
              <input type="number" step="0.01" min="1" max={refundTarget.remainingRefundable} required value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-[#9CA0A8] mb-1">Reason *</label>
              <input required placeholder="Reason for full or partial refund *" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setRefundTarget(null)} className="rounded-lg border border-[#2A2A32] px-4 py-2 text-white cursor-pointer">Cancel</button>
              <button type="submit" disabled={refunding} className="rounded-lg bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50">
                {refunding ? 'Processing...' : 'Confirm Refund'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
