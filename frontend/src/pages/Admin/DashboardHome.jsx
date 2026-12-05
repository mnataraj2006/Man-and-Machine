import React, { useState, useEffect, useRef } from 'react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { getChartTheme } from '../../utils/chartTheme.js';
import {
  Users,
  CreditCard,
  AlertTriangle,
  Dumbbell,
  CalendarCheck,
  TrendingUp,
  Clock,
  ClipboardList,
  Plus,
  RefreshCw,
  Building,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ArrowRight,
  ExternalLink,
  MessageCircle,
  Search,
  X,
} from 'lucide-react';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import MembershipRenewalModal from '../../components/Admin/MembershipRenewalModal.jsx';
import ConfiguredKpiGrid from '../../components/Admin/ConfiguredKpiGrid.jsx';
import ConfiguredRemindersPanel from '../../components/Admin/ConfiguredRemindersPanel.jsx';
import {
  DEFAULT_DASHBOARD_VALUES_CLIENT,
  DEFAULT_REMINDER_LISTS_CLIENT,
} from '../../config/dashboardWidgetRegistry.js';
import adminService from '../../services/adminService.js';
import whatsappService from '../../services/whatsappService.js';

export default function DashboardHome({ onNavigate }) {
  const { selectedBranch, branches, hasFeature } = useAdmin();
  const canManageMemberships = hasFeature ? hasFeature('MEMBERSHIP_MANAGEMENT') : true;
  const canManageClients = hasFeature ? hasFeature('CLIENT_MANAGEMENT') : true;
  const { resolvedTheme } = useTheme();
  const chartTheme = getChartTheme(resolvedTheme);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState('thisMonth');
  const [data, setData] = useState(null);
  const [configuredSummary, setConfiguredSummary] = useState(null);
  const [error, setError] = useState(null);
  const [whatsappSummary, setWhatsappSummary] = useState(null);
  const [plans, setPlans] = useState([]);

  // Renew Membership Member Search & Renewal Modal state
  const [isRenewSearchOpen, setIsRenewSearchOpen] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [memberSearchResults, setMemberSearchResults] = useState([]);
  const [memberSearchLoading, setMemberSearchLoading] = useState(false);
  const [memberSearchError, setMemberSearchError] = useState('');
  const [renewalTarget, setRenewalTarget] = useState(null);
  const searchInputRef = useRef(null);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, summaryRes, waRes, plansRes] = await Promise.all([
        adminService.getDashboardOverview(selectedBranch, range),
        adminService.getConfiguredDashboardSummary(selectedBranch).catch(() => null),
        whatsappService.summary().catch(() => ({ summary: null })),
        adminService.getMembershipPlans().catch(() => ({ plans: [] })),
      ]);
      setData(res);
      setConfiguredSummary(summaryRes);
      setWhatsappSummary(waRes?.summary || null);
      setPlans(plansRes?.plans || []);
    } catch (err) {
      setError(err.message || 'Failed to load dashboard metrics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [selectedBranch, range]);

  // Member search for Renew membership modal
  useEffect(() => {
    if (!isRenewSearchOpen) return;
    setTimeout(() => searchInputRef.current?.focus(), 50);
    const timer = setTimeout(() => {
      setMemberSearchLoading(true);
      setMemberSearchError('');
      adminService
        .getClients({
          search: memberSearchQuery.trim() || undefined,
          branchId: selectedBranch !== 'ALL' ? selectedBranch : undefined,
          limit: 20,
        })
        .then((res) => {
          setMemberSearchResults(res?.clients || []);
        })
        .catch((err) => {
          setMemberSearchError(err.message || 'Failed to search members');
        })
        .finally(() => {
          setMemberSearchLoading(false);
        });
    }, 200);
    return () => clearTimeout(timer);
  }, [isRenewSearchOpen, memberSearchQuery, selectedBranch]);

  useEffect(() => {
    if (!isRenewSearchOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsRenewSearchOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isRenewSearchOpen]);

  useEffect(() => {
    const onLiveAttendance = () => {
      fetchData();
    };
    window.addEventListener('mm:attendance-updated', onLiveAttendance);
    return () => window.removeEventListener('mm:attendance-updated', onLiveAttendance);
  });

  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="space-y-6">
      {/* Top Operational Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#111114] border border-[#2A2A32] rounded-xl p-5">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-xs text-[#9CA0A8] font-mono">
            <span>{todayFormatted}</span>
          </div>
          <h2 className="mm-page-title">Gym Business Overview</h2>
          <p className="text-xs text-[#C2C5CC]">
            Managing{' '}
            <strong className="text-[#F5F5F7]">
              {selectedBranch === 'ALL'
                ? branches.length > 0
                  ? `All ${branches.length} Branches (${branches.map((b) => b.city || b.name).filter(Boolean).slice(0, 4).join(', ')})`
                  : 'All Branches'
                : `${branches.find((b) => b._id === selectedBranch)?.city || branches.find((b) => b._id === selectedBranch)?.name || 'Selected'} Branch`}
            </strong>
          </p>
        </div>

        {/* Quick Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {canManageClients && (
            <button
              type="button"
              onClick={() => onNavigate?.('/admin/clients?add=1')}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-md text-xs font-semibold bg-[#D62E1F] hover:bg-[#B82518] text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D62E1F]/40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add member</span>
            </button>
          )}

          {canManageMemberships && (
            <button
              type="button"
              onClick={() => {
                setMemberSearchQuery('');
                setIsRenewSearchOpen(true);
              }}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-md text-xs font-semibold bg-[#16161A] hover:bg-[#1E1E24] text-[#F5F5F7] border border-[#2A2A32] hover:border-[#D62E1F] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D62E1F]/40 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Renew membership</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!loading) fetchData();
            }}
            disabled={loading}
            aria-label="Refresh dashboard metrics"
            className="h-9 w-9 inline-flex items-center justify-center rounded-md bg-[#16161A] hover:bg-[#1E1E24] text-[#C2C5CC] hover:text-white border border-[#2A2A32] disabled:opacity-60 cursor-pointer"
            title="Refresh metrics"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Error Notice & Retry */}
      {error && (
        <div role="alert" className="bg-red-500/10 border border-red-500/35 rounded-xl p-4 flex items-center justify-between gap-3 text-red-200">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold text-red-200">Dashboard Data Sync Error</p>
              <p className="text-xs text-red-200/80">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchData}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-xs font-semibold text-red-200 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Time Range Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-medium text-[#9CA0A8]">Analytics Period</span>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Analytics time period">
          {[
            { id: 'today', label: 'Today' },
            { id: '7days', label: 'Last 7 Days' },
            { id: '30days', label: 'Last 30 Days' },
            { id: 'thisMonth', label: 'This Month' },
            { id: 'lastMonth', label: 'Last Month' },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setRange(btn.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                range === btn.id
                  ? 'bg-[#D62E1F] text-white'
                  : 'bg-[#16161A] text-[#C2C5CC] hover:text-[#F5F5F7] border border-[#2A2A32]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading dashboard metrics">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-28 rounded-xl bg-[#16161A] border border-[#202027]" />
            ))}
          </div>
          <div className="h-56 rounded-xl bg-[#16161A] border border-[#202027]" />
        </div>
      ) : (
        <>
          {/* Configured KPIs */}
          <ConfiguredKpiGrid
            dashboardValues={configuredSummary?.configuration?.dashboardValues || DEFAULT_DASHBOARD_VALUES_CLIENT}
            values={
              configuredSummary?.values || {
                totalMemberCount: data?.kpis?.totalClients ?? 0,
                activeMemberCount: data?.kpis?.activeMembers ?? 0,
                membershipExpiryCount: data?.kpis?.expiredMemberships ?? 0,
                presentMemberCount: data?.kpis?.todayAttendance ?? 0,
                monthCollection: data?.kpis?.monthlyRevenue ?? 0,
                pendingBalance: data?.kpis?.pendingPaymentsTotal ?? 0,
                activeStaffCount: data?.kpis?.activeTrainers ?? 0,
              }
            }
            onNavigate={onNavigate}
          />

          {/* Secondary Operational Strip (Divider-separated 4-column bar, avoids extra card boxes) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#202027] rounded-xl border border-[#2A2A32] bg-[#16161A] overflow-hidden">
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('/admin/trainers')}
              className="p-4 text-left hover:bg-[#1E1E24] transition-colors cursor-pointer flex flex-col gap-1"
            >
              <span className="text-xs font-medium text-[#9CA0A8]">Total Trainers</span>
              <span className="mm-kpi-value">{data?.kpis?.totalTrainers ?? 0}</span>
              <span className="text-xs text-[#C2C5CC]">
                {data?.kpis?.activeTrainers !== undefined ? `${data.kpis.activeTrainers} Active Coaches` : 'Active Coaches'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('/admin/finance/expenses')}
              className="p-4 text-left hover:bg-[#1E1E24] transition-colors cursor-pointer flex flex-col gap-1"
            >
              <span className="text-xs font-medium text-[#9CA0A8]">Expenses (Month)</span>
              <span className="mm-kpi-value">₹{(data?.kpis?.monthlyExpenses ?? 0).toLocaleString('en-IN')}</span>
              <span className="text-xs text-[#C2C5CC]">View expense ledger &rarr;</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('/admin/finance/summary')}
              className="p-4 text-left hover:bg-[#1E1E24] transition-colors cursor-pointer flex flex-col gap-1"
            >
              <span className="text-xs font-medium text-[#9CA0A8]">Net Revenue (Month)</span>
              <span className="mm-kpi-value text-emerald-400">₹{(data?.kpis?.netRevenue ?? 0).toLocaleString('en-IN')}</span>
              <span className="text-xs text-[#C2C5CC]">Finance summary &rarr;</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('/admin/membership-plans')}
              className="p-4 text-left hover:bg-[#1E1E24] transition-colors cursor-pointer flex flex-col gap-1"
            >
              <span className="text-xs font-medium text-[#9CA0A8]">Active Plans</span>
              <span className="mm-kpi-value">{plans?.filter((p) => p.isActive).length || plans?.length || 0}</span>
              <span className="text-xs text-[#F24B3D]">Manage plan catalog &rarr;</span>
            </button>
          </div>
        </>
      )}

      <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#D62E1F]/12 border border-[#F24B3D]/35 flex items-center justify-center shrink-0">
            <MessageCircle className="w-4 h-4 text-[#F24B3D]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#F5F5F7]">WhatsApp Messaging</p>
            <p className="text-xs text-[#9CA0A8]">
              {whatsappSummary ? "Today's communication activity" : 'No WhatsApp messages sent yet.'}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-4 text-center text-xs mm-tabular">
          <div><b className="block text-[#F5F5F7]">{whatsappSummary?.messagesToday || 0}</b><span className="text-[#9CA0A8]">Sent</span></div>
          <div><b className="block text-emerald-400">{whatsappSummary?.delivered || 0}</b><span className="text-[#9CA0A8]">Delivered</span></div>
          <div><b className="block text-[#F5F5F7]">{whatsappSummary?.read || 0}</b><span className="text-[#9CA0A8]">Read</span></div>
          <div><b className="block text-red-400">{whatsappSummary?.failed || 0}</b><span className="text-[#9CA0A8]">Failed</span></div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate?.('/admin/settings/whatsapp/logs')}
          className="text-xs font-semibold text-[#F24B3D] hover:underline cursor-pointer"
        >
          View Logs
        </button>
      </div>

      {/* ── CHARTS & ANALYTICS SECTION ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Chart 1: Monthly Revenue Trend */}
        <div className="lg:col-span-2 bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3
                className="text-sm font-bold uppercase tracking-wider text-[#F5F5F7]"
                style={{ fontFamily: "'Barlow', sans-serif" }}
              >
                Monthly Revenue Performance (Confirmed Paid)
              </h3>
              <p className="text-[11px] text-[#9CA0A8]">Confirmed revenue collections across past 6 months</p>
            </div>
            <span className="text-xs font-mono text-[#F24B3D]">INR (₹)</span>
          </div>

          {/* SVG Visual Bar Chart */}
          <div className="h-48 flex items-end justify-between gap-3 pt-6 border-b pb-3" style={{ borderColor: chartTheme.grid }}>
            {data?.charts?.revenueChart?.map((item, idx) => {
              const maxRev = Math.max(...data.charts.revenueChart.map((c) => c.revenue), 10000);
              const heightPercent = Math.max((item.revenue / maxRev) * 100, 6);

              return (
                <div key={idx} className="flex-1 flex flex-col items-center gap-2 group relative">
                  {/* Tooltip */}
                  <div
                    className="absolute -top-8 opacity-0 group-hover:opacity-100 transition-opacity text-[11px] font-bold py-1 px-2 rounded border pointer-events-none whitespace-nowrap z-10"
                    style={{
                      backgroundColor: chartTheme.tooltipBg,
                      color: chartTheme.tooltipText,
                      borderColor: chartTheme.tooltipBorder,
                    }}
                  >
                    ₹{item.revenue.toLocaleString()}
                  </div>

                  <div
                    className="w-full max-w-[40px] rounded-t-md relative flex items-end h-36 overflow-hidden"
                    style={{ backgroundColor: chartTheme.track }}
                  >
                    <div
                      className="w-full rounded-t-md transition-all duration-500 group-hover:brightness-110"
                      style={{ height: `${heightPercent}%`, background: chartTheme.barGradient }}
                    />
                  </div>
                  <span className="text-[11px] font-mono uppercase" style={{ color: chartTheme.mutedText }}>
                    {item.month}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Chart 2: Branch-wise Active Memberships */}
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5 flex flex-col justify-between">
          <div className="mb-4">
            <h3
              className="text-sm font-bold uppercase tracking-wider text-[#F5F5F7]"
              style={{ fontFamily: "'Barlow', sans-serif" }}
            >
              Branch Comparison
            </h3>
            <p className="text-[11px] text-[#9CA0A8]">Active athletes across operational hubs</p>
          </div>

          <div className="space-y-4 my-auto">
            {data?.charts?.branchComparison?.map((b, idx) => {
              const totalActiveAll =
                data.charts.branchComparison.reduce((s, curr) => s + curr.activeCount, 0) || 1;
              const percent = Math.round((b.activeCount / totalActiveAll) * 100);

              return (
                <div key={idx} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#F5F5F7]">{b.city} Branch</span>
                    <span className="font-mono text-[#F24B3D]">{b.activeCount} active</span>
                  </div>
                  <div className="w-full h-2.5 bg-[#1E1E24] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#D62E1F] rounded-full transition-all duration-700"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-[#9CA0A8]">
                    <span>Total registered: {b.clientCount}</span>
                    <span>Monthly: ₹{b.monthlyRevenue.toLocaleString()}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onNavigate && onNavigate('/admin/branches')}
            className="w-full mt-4 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider bg-[#1E1E24] hover:bg-[#2A2A32] text-[#F5F5F7] transition-colors cursor-pointer"
          >
            <span>View Branch Specifications</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ── SECONDARY VISUALIZATIONS ROW ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Daily Attendance (Last 7 Days) */}
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3
                className="text-sm font-bold uppercase tracking-wider text-[#F5F5F7]"
                style={{ fontFamily: "'Barlow', sans-serif" }}
              >
                Daily Attendance Trend
              </h3>
              <p className="text-[11px] text-[#9CA0A8]">Gym visits recorded in the last 7 days</p>
            </div>
            <CalendarCheck className="w-4 h-4 text-[#F24B3D]" />
          </div>

          <div className="h-32 flex items-end justify-between gap-2 pt-2">
            {data?.charts?.dailyAttendanceChart?.map((day, idx) => {
              const maxAtt = Math.max(...data.charts.dailyAttendanceChart.map((d) => d.count), 5);
              const height = Math.max((day.count / maxAtt) * 100, 8);

              return (
                <div key={idx} className="flex-1 flex flex-col items-center gap-2">
                  <div
                    className="w-full max-w-[32px] rounded-t relative flex items-end h-24 overflow-hidden"
                    style={{ backgroundColor: chartTheme.track }}
                  >
                    <div
                      className="w-full rounded-t transition-all duration-500"
                      style={{ height: `${height}%`, backgroundColor: chartTheme.accent }}
                    />
                  </div>
                  <span className="text-[11px] font-mono" style={{ color: chartTheme.mutedText }}>{day.day}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Membership Status Distribution */}
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3
                className="text-sm font-bold uppercase tracking-wider text-[#F5F5F7]"
                style={{ fontFamily: "'Barlow', sans-serif" }}
              >
                Membership Portfolio Breakdown
              </h3>
              <p className="text-[11px] text-[#9CA0A8]">Client status ratio across database</p>
            </div>
            <CreditCard className="w-4 h-4 text-[#F24B3D]" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {data?.charts?.membershipDistribution?.map((item, idx) => (
              <div key={idx} className="bg-[#1E1E24] border border-[#2A2A32] rounded-xl p-3 flex flex-col">
                <span className="text-[11px] font-mono text-[#9CA0A8] uppercase">{item.status}</span>
                <span
                  className="text-lg font-bold text-[#F5F5F7] mt-1"
                  style={{ fontFamily: "'Barlow', sans-serif" }}
                >
                  {item.count}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── ALERTS & RECENT ACTIVITY DUAL GRID ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Configured Reminders & Action Lists (2 cols) */}
        <ConfiguredRemindersPanel
          reminderConfig={configuredSummary?.configuration?.reminderLists || DEFAULT_REMINDER_LISTS_CLIENT}
          reminders={
            configuredSummary?.reminders || {
              membershipExpiry7: data?.alerts?.expiringIn7Days || [],
            }
          }
          onNavigate={onNavigate}
        />

        {/* Right: Recent Activity Timeline (1 col) */}
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3
              className="text-sm font-bold uppercase tracking-wider text-[#F5F5F7]"
              style={{ fontFamily: "'Barlow', sans-serif" }}
            >
              Recent Gym Events
            </h3>
            <span className="text-[11px] font-mono text-[#F24B3D] uppercase">Live Feed</span>
          </div>

          <div className="space-y-3.5">
            {data?.activities?.length > 0 ? (
              data.activities.map((act) => (
                <div key={act.id} className="flex items-start gap-3 border-l-2 border-[#2A2A32] pl-3 py-0.5">
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-[#F5F5F7]">{act.title}</span>
                    <span className="text-[11px] text-[#9CA0A8] mt-0.5">{act.description}</span>
                    <span className="text-[11px] font-mono text-[#F24B3D] mt-1">
                      {new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} •{' '}
                      {new Date(act.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="py-8 text-center text-xs text-[#9CA0A8]">No recent events recorded.</div>
            )}
          </div>
        </div>
      </div>

      {/* ── MEMBER SEARCH MODAL FOR RENEW MEMBERSHIP ── */}
      {isRenewSearchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="renew-search-title"
          onClick={() => setIsRenewSearchOpen(false)}
        >
          <div
            className="bg-white text-[#141418] border border-[#E2E4E9] rounded-lg shadow-xl w-full max-w-xl max-h-[86vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[#E2E4E9] bg-[#FAFAFB]">
              <div>
                <h3 id="renew-search-title" className="text-sm sm:text-base font-semibold text-[#141418]">
                  Renew membership
                </h3>
                <p className="text-xs text-[#52525E]">
                  Search by member name, member ID, or mobile number to select a member.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsRenewSearchOpen(false)}
                aria-label="Close member search"
                className="p-1.5 rounded-md text-[#52525E] hover:text-[#141418] hover:bg-[#EAECEF] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-[#E2E4E9] bg-white">
              <div className="relative">
                <Search className="w-4 h-4 text-[#52525E] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  placeholder="Search member name, ID, or mobile number..."
                  className="w-full h-10 pl-9 pr-3 rounded-md border border-[#D1D5DB] bg-white text-sm text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 focus:border-[#D62E1F]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 sm:p-4 bg-[#F8F9FA] space-y-2">
              {memberSearchError ? (
                <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
                  {memberSearchError}
                </div>
              ) : memberSearchLoading ? (
                <div className="py-8 text-center text-xs text-[#52525E]">Searching members...</div>
              ) : memberSearchResults.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#52525E]">
                  No matching members found in the selected branch.
                </div>
              ) : (
                memberSearchResults.map((c) => {
                  const mem = c.membership;
                  const memStatus = mem?.status || 'NO ACTIVE MEMBERSHIP';
                  const expStr = mem?.expiryDate
                    ? new Date(mem.expiryDate).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })
                    : '—';
                  return (
                    <button
                      key={c.profileId || c.id || c._id}
                      type="button"
                      onClick={() => {
                        setIsRenewSearchOpen(false);
                        setRenewalTarget({
                          clientProfileId: c.profileId || c._id || null,
                          userId: c.userId || c.id || null,
                        });
                      }}
                      className="w-full text-left p-3 rounded-md bg-white border border-[#E2E4E9] hover:border-[#D62E1F] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-semibold text-[#141418] truncate">{c.name}</div>
                        <div className="text-xs text-[#52525E] truncate">
                          {c.clientId ? `ID: ${c.clientId} · ` : ''}
                          {c.phone || 'No mobile'} · {c.branch?.name || c.branch?.city || 'Branch'}
                        </div>
                        <div className="text-xs text-[#52525E]">
                          Plan: <span className="font-medium text-[#141418]">{mem?.planName || 'None'}</span> · Expiry:{' '}
                          <span className="font-medium text-[#141418]">{expStr}</span>
                        </div>
                      </div>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded border border-[#E2E4E9] bg-[#FAFAFB] text-[#141418] shrink-0">
                        {memStatus}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── AUTHORITATIVE MEMBERSHIP RENEWAL WORKFLOW ── */}
      <MembershipRenewalModal
        isOpen={Boolean(renewalTarget)}
        onClose={() => setRenewalTarget(null)}
        clientProfileId={renewalTarget?.clientProfileId}
        userId={renewalTarget?.userId}
        onSuccess={() => fetchData()}
        onNavigate={onNavigate}
      />
    </div>
  );
}
