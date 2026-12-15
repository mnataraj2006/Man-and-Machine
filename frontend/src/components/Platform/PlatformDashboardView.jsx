import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarCheck,
  CheckCircle2,
  CreditCard,
  Download,
  Dumbbell,
  IndianRupee,
  LifeBuoy,
  RefreshCw,
  Settings,
  ShieldAlert,
  Users,
} from 'lucide-react';

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

function TrendCard({ title, subtitle, data = [], valueFormatter = (v) => v, accentColor = '#F24B3D' }) {
  const maxVal = Math.max(...data.map((d) => Number(d.value || 0)), 1);
  const total = data.reduce((sum, d) => sum + Number(d.value || 0), 0);

  return (
    <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">{title}</h3>
          <p className="text-[11px] text-[#9CA0A8] mt-0.5">{subtitle}</p>
        </div>
        <span className="text-xs font-mono font-bold text-[#F24B3D] shrink-0">
          {valueFormatter(total)}
        </span>
      </div>

      {data.length === 0 ? (
        <div className="h-28 flex items-center justify-center text-xs text-[#9CA0A8]">
          No activity in this period
        </div>
      ) : (
        <div className="h-28 flex items-end gap-1 pt-2 border-b border-[#202027] pb-1 overflow-hidden">
          {data.map((item) => {
            const val = Number(item.value || 0);
            const pct = val > 0 ? Math.max((val / maxVal) * 100, 8) : 4;
            return (
              <div
                key={item.date}
                title={`${item.label}: ${valueFormatter(val)}`}
                className="flex-1 min-w-[2px] h-full flex items-end group relative"
              >
                <div
                  className="w-full rounded-t transition-all"
                  style={{
                    height: `${pct}%`,
                    backgroundColor: val > 0 ? accentColor : '#242424',
                    opacity: val > 0 ? 0.9 : 0.6,
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {data.length > 0 && (
        <div className="flex items-center justify-between text-[11px] font-mono text-[#9CA0A8]">
          <span>{data[0]?.label}</span>
          <span>{data[Math.floor(data.length / 2)]?.label}</span>
          <span>{data[data.length - 1]?.label}</span>
        </div>
      )}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="h-28 rounded-lg border border-[#202027] bg-[#16161A]" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div key={idx} className="h-52 rounded-lg border border-[#202027] bg-[#16161A]" />
        ))}
      </div>
      <div className="h-64 rounded-lg border border-[#202027] bg-[#16161A]" />
    </div>
  );
}

export default function PlatformDashboardView({
  dashboard,
  loading,
  error,
  periodDays,
  onChangePeriod,
  environment = 'LIVE',
  onChangeEnvironment,
  onRefresh,
  onExportCsv,
  onSelectSection,
  onOpenTenant,
}) {
  const todayLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const summary = dashboard?.summary || {};
  const branches = dashboard?.branches || [];
  const alerts = dashboard?.alerts || [];
  const recentActivity = dashboard?.recentActivity || [];
  const businessOverview = dashboard?.businessOverview || {};

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[#202027]">
        <div>
          <h1 className="mm-page-title">Platform Overview</h1>
          <p className="text-xs text-[#9CA0A8] mt-0.5">
            {todayLabel} • Multi-tenant gyms, SaaS MRR, fleet health &amp; alerts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onChangeEnvironment && (
            <select
              aria-label="Dashboard environment"
              value={environment}
              onChange={(e) => onChangeEnvironment(e.target.value)}
              className="min-h-[40px] rounded-lg border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs font-semibold text-white"
            >
              <option value="LIVE">Live Gyms Only</option>
              <option value="SANDBOX">Sandbox Test Gyms</option>
              <option value="ALL">All Environments</option>
            </select>
          )}
          <button
            type="button"
            onClick={onExportCsv}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#C2C5CC] hover:text-white hover:border-[#F24B3D] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export SaaS CSV
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>

      {/* Loading State */}
      {loading && !dashboard && <DashboardSkeleton />}

      {/* Error State */}
      {!loading && error && !dashboard && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold uppercase text-rose-300">
              Unable to load platform dashboard
            </h2>
            <p className="text-xs text-rose-200/80">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Main Content */}
      {dashboard && (
        <>
          {/* Inline refresh error banner if stale data is visible */}
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-red-200">
              <span>Unable to refresh latest platform metrics: {error}</span>
              <button
                type="button"
                onClick={onRefresh}
                className="font-semibold underline cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Primary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => onSelectSection('tenants')}
              className="text-left rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 hover:border-[#F24B3D]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9CA0A8]">Total Branches</span>
                <Building2 className="h-4 w-4 text-[#F24B3D]" aria-hidden="true" />
              </div>
              <div className="mt-1.5 mm-kpi-value">
                {summary.branches?.total ?? 0}
              </div>
              <div className="mt-1 text-xs text-[#C2C5CC] mm-tabular">
                {summary.branches?.active ?? 0} Active • {summary.branches?.inactive ?? 0} Inactive
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('tenants')}
              className="text-left rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 hover:border-[#F24B3D]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9CA0A8]">Total Members</span>
                <Users className="h-4 w-4 text-[#F24B3D]" aria-hidden="true" />
              </div>
              <div className="mt-1.5 mm-kpi-value">
                {summary.members?.total ?? 0}
              </div>
              <div className="mt-1 text-xs text-[#C2C5CC] mm-tabular">
                {summary.members?.active ?? 0} Active • {summary.members?.inactive ?? 0} Suspended/Inactive
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('tenants')}
              className="text-left rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 hover:border-[#F24B3D]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9CA0A8]">Active Memberships</span>
                <CreditCard className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              </div>
              <div className="mt-1.5 mm-kpi-value text-emerald-400">
                {summary.memberships?.active ?? 0}
              </div>
              <div className="mt-1 text-xs text-amber-300 mm-tabular">
                {summary.memberships?.expiringSoon ?? 0} Expiring within 7 days
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('tenants')}
              className="text-left rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 hover:border-[#F24B3D]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9CA0A8]">Employees &amp; Trainers</span>
                <Dumbbell className="h-4 w-4 text-[#F24B3D]" aria-hidden="true" />
              </div>
              <div className="mt-1.5 mm-kpi-value">
                {summary.staff?.totalEmployees ?? 0} / {summary.staff?.trainers ?? 0}
              </div>
              <div className="mt-1 text-xs text-[#C2C5CC] mm-tabular">
                {summary.staff?.activeEmployees ?? 0} Active Employees • {summary.staff?.trainers ?? 0} Trainers
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('devices')}
              className="text-left rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 hover:border-[#F24B3D]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9CA0A8]">Today&apos;s Attendance</span>
                <CalendarCheck className="h-4 w-4 text-[#F24B3D]" aria-hidden="true" />
              </div>
              <div className="mt-1.5 mm-kpi-value">
                {summary.attendanceToday?.checkIns ?? 0}
              </div>
              <div className="mt-1 text-xs text-[#C2C5CC] mm-tabular">
                {summary.attendanceToday?.uniqueMembers ?? 0} Unique • {summary.attendanceToday?.currentlyActive ?? 0} Active Inside
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('revenue')}
              className="text-left rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 hover:border-[#F24B3D]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9CA0A8]">Revenue Collected</span>
                <IndianRupee className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              </div>
              <div className="mt-1.5 mm-kpi-value text-emerald-400">
                {formatCurrency(summary.revenue?.gymCollectedTotal)}
              </div>
              <div className="mt-1 text-xs text-[#C2C5CC] mm-tabular">
                This Month: {formatCurrency(summary.revenue?.gymCurrentMonth)} • SaaS MRR: {formatCurrency(summary.revenue?.mrr)}
              </div>
            </button>
          </div>

          {/* SaaS Tenants & Support Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#202027] rounded-xl border border-[#2A2A32] bg-[#111114] overflow-hidden">
            <button
              type="button"
              onClick={() => onSelectSection('tenants')}
              className="text-left px-4 py-3.5 flex items-center justify-between hover:bg-[#1E1E24] transition-colors cursor-pointer"
            >
              <div>
                <div className="text-xs font-medium text-[#9CA0A8]">Total Gyms / Active</div>
                <div className="text-lg font-bold mm-tabular text-white">
                  {businessOverview.totalTenants ?? 0} / {businessOverview.tenantStatusCounts?.ACTIVE ?? 0}
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[#9CA0A8]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onSelectSection('devices')}
              className="text-left px-4 py-3.5 flex items-center justify-between hover:bg-[#1E1E24] transition-colors cursor-pointer"
            >
              <div>
                <div className="text-xs font-medium text-[#9CA0A8]">Biometric Devices (Online/Total)</div>
                <div className="text-lg font-bold mm-tabular text-white">
                  {businessOverview.onlineDevices ?? 0} / {businessOverview.totalBiometricDevices ?? 0}
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[#9CA0A8]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onSelectSection('support')}
              className="text-left px-4 py-3.5 flex items-center justify-between hover:bg-[#1E1E24] transition-colors cursor-pointer"
            >
              <div>
                <div className="text-xs font-medium text-[#9CA0A8]">Open Support Tickets</div>
                <div className="text-lg font-bold mm-tabular text-amber-300">
                  {businessOverview.openSupportTickets ?? 0}
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[#9CA0A8]" aria-hidden="true" />
            </button>
          </div>

          {/* Platform Activity / Trends */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                Platform Trends
              </h2>
              <div className="inline-flex rounded-xl border border-[#2A2A32] bg-[#16161A] p-1 text-xs">
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onChangePeriod(d)}
                    className={`rounded-lg px-3 py-1 font-semibold cursor-pointer transition ${
                      periodDays === d ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8] hover:text-white'
                    }`}
                  >
                    {d} days
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <TrendCard
                title="Membership Trend"
                subtitle={`New memberships (${periodDays}d)`}
                data={dashboard.membershipTrends || []}
              />
              <TrendCard
                title="Revenue Trend"
                subtitle={`Confirmed collections (${periodDays}d)`}
                data={dashboard.revenueTrends || []}
                valueFormatter={formatCurrency}
                accentColor="#10B981"
              />
              <TrendCard
                title="Attendance Trend"
                subtitle={`Daily check-ins (${periodDays}d)`}
                data={dashboard.attendanceTrends || []}
                accentColor="#F59E0B"
              />
            </div>
          </div>

          {/* Branches Overview */}
          <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">Branches</h2>
                <p className="text-[11px] text-[#9CA0A8]">
                  Live member, membership, check-in, and monthly revenue breakdown
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectSection('tenants')}
                className="text-xs font-semibold text-[#F24B3D] hover:underline cursor-pointer"
              >
                Manage Tenants →
              </button>
            </div>

            {branches.length === 0 ? (
              <div className="rounded-xl border border-[#202027] bg-[#16161A] p-6 text-center space-y-2">
                <p className="text-xs font-semibold text-white">No branches registered yet</p>
                <p className="text-[11px] text-[#9CA0A8]">
                  Once gyms register or branches are added, they will appear here with live metrics.
                </p>
                <button
                  type="button"
                  onClick={() => onSelectSection('tenants')}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
                >
                  Open Tenants &amp; Onboarding
                </button>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                        <th className="py-2.5 pr-3">Branch</th>
                        <th className="py-2.5 pr-3">Location</th>
                        <th className="py-2.5 pr-3">Members</th>
                        <th className="py-2.5 pr-3">Active Memberships</th>
                        <th className="py-2.5 pr-3">Today</th>
                        <th className="py-2.5 pr-3">Month Revenue</th>
                        <th className="py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {branches.map((b) => (
                        <tr
                          key={b.id}
                          onClick={() => (b.tenantId ? onOpenTenant(b.tenantId) : onSelectSection('tenants'))}
                          className="border-b border-[#1E1E24] hover:bg-[#1E1E24] cursor-pointer transition-colors"
                        >
                          <td className="py-3 pr-3 font-semibold text-white">{b.name}</td>
                          <td className="py-3 pr-3 text-[#C2C5CC]">{b.location}</td>
                          <td className="py-3 pr-3 font-mono">{b.activeMembers}</td>
                          <td className="py-3 pr-3 font-mono">{b.activeMemberships}</td>
                          <td className="py-3 pr-3 font-mono">{b.todayCheckIns}</td>
                          <td className="py-3 pr-3 font-mono text-emerald-400">
                            {formatCurrency(b.monthRevenue)}
                          </td>
                          <td className="py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${
                                b.isActive
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-rose-500/15 text-rose-400'
                              }`}
                            >
                              {b.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="grid grid-cols-1 gap-3 md:hidden">
                  {branches.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => (b.tenantId ? onOpenTenant(b.tenantId) : onSelectSection('tenants'))}
                      className="text-left rounded-xl border border-[#2A2A32] bg-[#16161A] p-3.5 space-y-2 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-white">{b.name}</div>
                          <div className="text-[11px] text-[#9CA0A8]">{b.location}</div>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${
                            b.isActive
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-rose-500/15 text-rose-400'
                          }`}
                        >
                          {b.status}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] pt-1 border-t border-[#202027]">
                        <div>
                          <span className="text-[#9CA0A8] block">Members</span>
                          <span className="font-mono text-white">{b.activeMembers}</span>
                        </div>
                        <div>
                          <span className="text-[#9CA0A8] block">Memberships</span>
                          <span className="font-mono text-white">{b.activeMemberships}</span>
                        </div>
                        <div>
                          <span className="text-[#9CA0A8] block">Today</span>
                          <span className="font-mono text-white">{b.todayCheckIns}</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Requires Attention + Recent Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                  Requires Attention
                </h2>
              </div>

              {alerts.length === 0 ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-center gap-2.5 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Everything looks good</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {alerts.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onSelectSection(a.section || 'tenants')}
                      className="w-full text-left rounded-xl border border-[#2A2A2A] bg-[#16161A] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:border-[#F24B3D]/60 cursor-pointer"
                    >
                      <span className="flex items-center gap-2 text-white">
                        <AlertTriangle
                          className={`h-3.5 w-3.5 shrink-0 ${
                            a.severity === 'danger'
                              ? 'text-rose-400'
                              : a.severity === 'warning'
                              ? 'text-amber-400'
                              : 'text-sky-400'
                          }`}
                        />
                        {a.title}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-[#9CA0A8] shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#F24B3D]" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                  Recent Activity
                </h2>
              </div>

              {recentActivity.length === 0 ? (
                <div className="text-xs text-[#9CA0A8] py-4">No recent platform activity recorded.</div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {recentActivity.map((act) => (
                    <div
                      key={act.id}
                      className="rounded-xl border border-[#202027] bg-[#16161A] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{act.type}</div>
                        <div className="text-[11px] text-[#9CA0A8] truncate">
                          {act.name} • {act.branch}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-[#9CA0A8] shrink-0">
                        {new Date(act.timestamp).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Quick Actions */}
          <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">Quick Actions</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              {[
                { label: 'View Tenants', section: 'tenants', icon: Building2 },
                { label: 'Plans & Billing', section: 'plans', icon: CreditCard },
                { label: 'Revenue & Invoices', section: 'revenue', icon: IndianRupee },
                { label: 'Biometric Fleet', section: 'devices', icon: Activity },
                { label: 'Support Tickets', section: 'support', icon: LifeBuoy },
                { label: 'Platform Settings', section: 'settings', icon: Settings },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.section}
                    type="button"
                    onClick={() => onSelectSection(item.section)}
                    className="flex items-center gap-2 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2.5 font-semibold text-[#D0D0D0] hover:border-[#F24B3D] hover:text-white cursor-pointer transition-colors"
                  >
                    <Icon className="h-3.5 w-3.5 text-[#F24B3D] shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
