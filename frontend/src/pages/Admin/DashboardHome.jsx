import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Users,
  CreditCard,
  AlertTriangle,
  CalendarCheck,
  TrendingUp,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  MessageCircle,
  Search,
  X,
  Plus,
  Fingerprint,
  Wifi,
  WifiOff,
  Clock,
  Activity,
  Building2,
  SlidersHorizontal,
} from 'lucide-react';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import MembershipRenewalModal from '../../components/Admin/MembershipRenewalModal.jsx';
import ConfiguredKpiGrid from '../../components/Admin/ConfiguredKpiGrid.jsx';
import ConfiguredRemindersPanel from '../../components/Admin/ConfiguredRemindersPanel.jsx';
import { DEFAULT_REMINDER_LISTS_CLIENT } from '../../config/dashboardWidgetRegistry.js';
import { ADMIN_ROUTES, buildAdminUrl } from '../../config/adminRoutes.js';
import { DashboardSkeleton, BackgroundRefreshIndicator, ContentReveal } from '../../components/UI/LoadingSystem.jsx';
import adminService from '../../services/adminService.js';
import whatsappService from '../../services/whatsappService.js';

const RANGE_OPTIONS = [
  { id: 'today', label: 'Today' },
  { id: '7days', label: 'Last 7 Days' },
  { id: '30days', label: 'Last 30 Days' },
  { id: 'thisMonth', label: 'This Month' },
  { id: 'lastMonth', label: 'Last Month' },
  { id: 'custom', label: 'Custom' },
];

const STATUS_COLORS = {
  ACTIVE: '#087C61',
  EXPIRED: '#B91C1C',
  FROZEN: '#2563EB',
  PAUSED: '#B76A19',
  PENDING: '#64748B',
  CANCELLED: '#94A3B8',
};

function formatCurrency(val) {
  if (val === null || val === undefined) return '—';
  return `₹${Number(val).toLocaleString('en-IN')}`;
}

function formatRelativeTime(iso) {
  if (!iso) return 'Never';
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return 'Just now';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function DonutChart({ items = [] }) {
  const total = items.reduce((sum, item) => sum + (item.count || 0), 0);
  if (total === 0) return null;

  const size = 148;
  const strokeWidth = 20;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let accumulated = 0;
  const segments = items
    .filter((i) => i.count > 0)
    .map((item) => {
      const fraction = item.count / total;
      const dashLength = fraction * circumference;
      const dashOffset = -accumulated * circumference;
      accumulated += fraction;
      return {
        ...item,
        dashArray: `${dashLength} ${circumference - dashLength}`,
        dashOffset,
        color: STATUS_COLORS[item.status] || '#64748B',
      };
    });

  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Membership status distribution chart">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border-primary)"
          strokeWidth={strokeWidth}
        />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {segments.map((seg) => (
            <circle
              key={seg.status}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={strokeWidth}
              strokeDasharray={seg.dashArray}
              strokeDashoffset={seg.dashOffset}
              strokeLinecap="butt"
            />
          ))}
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <span className="text-xl font-semibold text-[var(--text-primary)] mm-tabular">
          {total.toLocaleString('en-IN')}
        </span>
        <span className="text-[11px] text-[var(--text-muted)]">Total</span>
      </div>
    </div>
  );
}

export default function DashboardHome({ onNavigate }) {
  const { selectedBranch, branches, hasFeature } = useAdmin();
  const canManageMemberships = hasFeature ? hasFeature('MEMBERSHIP_MANAGEMENT') : true;
  const canManageClients = hasFeature ? hasFeature('CLIENT_MANAGEMENT') : true;
  const hasBiometricFeature = hasFeature ? hasFeature('BIOMETRIC_INTEGRATION') : true;
  const hasFinanceFeature = hasFeature ? hasFeature('FINANCIAL_ANALYTICS') : true;
  const hasWhatsappFeature = hasFeature ? hasFeature('WHATSAPP_NOTIFICATIONS') : false;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [range, setRange] = useState('thisMonth');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [data, setData] = useState(null);
  const [configuredSummary, setConfiguredSummary] = useState(null);
  const [error, setError] = useState(null);
  const [whatsappSummary, setWhatsappSummary] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  // Renew Membership Member Search & Renewal Modal state
  const [isRenewSearchOpen, setIsRenewSearchOpen] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [memberSearchResults, setMemberSearchResults] = useState([]);
  const [memberSearchLoading, setMemberSearchLoading] = useState(false);
  const [memberSearchError, setMemberSearchError] = useState('');
  const [renewalTarget, setRenewalTarget] = useState(null);
  const searchInputRef = useRef(null);
  const abortControllerRef = useRef(null);
  const debounceTimerRef = useRef(null);

  const fetchData = useCallback(
    async ({ isBackground = false, skipCache = false } = {}) => {
      if (range === 'custom' && (!customStart || !customEnd)) {
        return;
      }

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (isBackground) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const [res, summaryRes, waRes] = await Promise.all([
          adminService.getDashboardOverview(selectedBranch, range, {
            startDate: range === 'custom' ? customStart : undefined,
            endDate: range === 'custom' ? customEnd : undefined,
            signal: controller.signal,
            skipCache,
          }),
          adminService.getConfiguredDashboardSummary(selectedBranch).catch(() => null),
          hasWhatsappFeature ? whatsappService.summary().catch(() => ({ summary: null })) : Promise.resolve({ summary: null }),
        ]);

        if (controller.signal.aborted) return;
        setData(res);
        setConfiguredSummary(summaryRes);
        setWhatsappSummary(waRes?.summary || null);
        setLastUpdated(new Date());
      } catch (err) {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        setError(err.message || 'Failed to load dashboard metrics');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [selectedBranch, range, customStart, customEnd, hasWhatsappFeature]
  );

  // Clear stale scope data immediately when switching branches so another branch's numbers never flash
  useEffect(() => {
    setData(null);
  }, [selectedBranch]);

  useEffect(() => {
    fetchData({ isBackground: Boolean(data) });
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchData]);

  // Debounced real-time updates (with proper cleanup & dependency array)
  useEffect(() => {
    const scheduleRefresh = () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        fetchData({ isBackground: true, skipCache: true });
      }, 800);
    };
    window.addEventListener('mm:attendance-updated', scheduleRefresh);
    window.addEventListener('mm:dashboard-updated', scheduleRefresh);
    return () => {
      window.removeEventListener('mm:attendance-updated', scheduleRefresh);
      window.removeEventListener('mm:dashboard-updated', scheduleRefresh);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [fetchData]);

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

  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      }),
    []
  );

  const selectedBranchLabel = useMemo(() => {
    if (selectedBranch === 'ALL') {
      return branches.length > 0 ? `All Branches (${branches.length})` : 'All Branches';
    }
    const found = branches.find((b) => b._id === selectedBranch);
    return found ? `${found.city || found.name} Branch` : 'Selected Branch';
  }, [selectedBranch, branches]);

  const kpis = data?.kpis || {};
  const charts = data?.charts || {};
  const alerts = data?.alerts || {};
  const bio = data?.biometricHealth || null;
  const canViewFinance = hasFinanceFeature && data?.permissions?.canViewFinance !== false;
  const savedCfg = configuredSummary?.configuration || null;
  const cfgCharts = savedCfg?.charts || { revenueTrend: true, membershipStatus: true, attendanceTrend: true, branchComparison: true };
  const cfgSections = savedCfg?.sections || { financialOverview: true, actionRequired: true, biometricHealth: true, recentActivity: true, staffSummary: true };
  const extraConfiguredValues = useMemo(() => {
    const dv = savedCfg?.dashboardValues || {};
    const primaryKeys = new Set(['totalMemberCount', 'activeMemberCount', 'presentMemberCount', 'membershipExpiryCount']);
    const out = {};
    for (const [k, v] of Object.entries(dv)) {
      if (v && !primaryKeys.has(k)) out[k] = true;
    }
    return out;
  }, [savedCfg]);
  const hasExtraConfiguredKpis = Object.keys(extraConfiguredValues).length > 0;

  const revenueChart = charts.revenueChart || [];
  const hasRevenueData = revenueChart.some((r) => (r.revenue || 0) > 0);
  const maxRevenue = Math.max(...revenueChart.map((r) => r.revenue || 0), 1);

  const dailyAttendanceChart = charts.dailyAttendanceChart || [];
  const hasAttendanceData = dailyAttendanceChart.some((d) => (d.count || 0) > 0 || (d.checkInEvents || 0) > 0);
  const maxAttendance = Math.max(...dailyAttendanceChart.map((d) => d.count || 0), 1);

  const membershipDistribution = charts.membershipDistribution || [];
  const totalMembershipRecords = membershipDistribution.reduce((sum, item) => sum + (item.count || 0), 0);

  const branchComparison = charts.branchComparison || [];
  const isMultiBranchView = selectedBranch === 'ALL' && branchComparison.length > 1;

  // Action Required summary rows
  const actionRows = useMemo(() => {
    const rows = [];
    if ((alerts.expiringTodayCount || 0) > 0) {
      rows.push({
        id: 'exp-today',
        label: 'Memberships expiring today',
        count: alerts.expiringTodayCount,
        tone: 'warning',
        route: buildAdminUrl(ADMIN_ROUTES.MEMBERSHIPS, { status: 'EXPIRING_SOON' }),
      });
    }
    if ((alerts.expiring7DaysCount || 0) > 0) {
      rows.push({
        id: 'exp-7d',
        label: 'Memberships expiring within 7 days',
        count: alerts.expiring7DaysCount,
        tone: 'warning',
        route: buildAdminUrl(ADMIN_ROUTES.MEMBERSHIPS, { status: 'EXPIRING_SOON' }),
      });
    }
    if ((alerts.expiredTotalCount || 0) > 0) {
      rows.push({
        id: 'expired',
        label: 'Expired memberships requiring renewal',
        count: alerts.expiredTotalCount,
        tone: 'danger',
        route: buildAdminUrl(ADMIN_ROUTES.MEMBERSHIPS, { status: 'EXPIRED' }),
      });
    }
    if (canViewFinance && (alerts.pendingPaymentsCount || 0) > 0) {
      rows.push({
        id: 'pending-pay',
        label: `Outstanding payment invoices (${formatCurrency(kpis.pendingPaymentsTotal)})`,
        count: alerts.pendingPaymentsCount,
        tone: 'warning',
        route: ADMIN_ROUTES.FINANCE_INVOICES,
      });
    }
    if (hasBiometricFeature && (bio?.offlineDevices || 0) > 0) {
      rows.push({
        id: 'bio-offline',
        label: 'Offline biometric devices',
        count: bio.offlineDevices,
        tone: 'danger',
        route: buildAdminUrl(ADMIN_ROUTES.BIOMETRIC, { tab: 'devices', status: 'OFFLINE' }),
      });
    }
    if (hasBiometricFeature && (bio?.failedSyncOperations || 0) > 0) {
      rows.push({
        id: 'bio-sync-fail',
        label: 'Biometric synchronization failures',
        count: bio.failedSyncOperations,
        tone: 'danger',
        route: buildAdminUrl(ADMIN_ROUTES.BIOMETRIC, { tab: 'sync' }),
      });
    }
    return rows;
  }, [alerts, canViewFinance, kpis.pendingPaymentsTotal, hasBiometricFeature, bio]);

  // Urgency-sorted renewal reminders (expiring today/soonest first, then recently expired)
  const renewalReminders = useMemo(() => {
    const expiring = (alerts.expiringIn7Days || []).map((item) => ({ ...item, urgency: 'EXPIRING' }));
    const expired = (alerts.expiredMemberships || []).map((item) => ({ ...item, urgency: 'EXPIRED' }));
    return [...expiring, ...expired].slice(0, 10);
  }, [alerts.expiringIn7Days, alerts.expiredMemberships]);

  const totalRenewalAlerts = (alerts.expiring7DaysCount || 0) + (alerts.expiredTotalCount || 0);

  // Additional configured reminder lists (excluding membershipExpiry7 which is already rendered cleanly)
  const extraReminderConfig = useMemo(() => {
    const cfg = { ...(configuredSummary?.configuration?.reminderLists || DEFAULT_REMINDER_LISTS_CLIENT) };
    if (cfg.membershipExpiry7) {
      cfg.membershipExpiry7 = { ...cfg.membershipExpiry7, enabled: false };
    }
    return cfg;
  }, [configuredSummary]);

  const hasExtraRemindersEnabled = useMemo(
    () => Object.values(extraReminderConfig).some((v) => v?.enabled),
    [extraReminderConfig]
  );

  return (
    <div className="space-y-6">
      {/* ── SECTION A: COMPACT DASHBOARD HEADER ── */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col gap-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Business Overview
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              {todayFormatted} &middot; {selectedBranchLabel}
              {lastUpdated && (
                <span className="text-[var(--text-muted)]">
                  {' '}
                  &middot; Updated {lastUpdated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <BackgroundRefreshIndicator active={refreshing && Boolean(data)} label="Updating…" />
            {canManageClients && (
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/clients?add=1')}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-semibold bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Member</span>
              </button>
            )}

            {canManageMemberships && (
              <button
                type="button"
                onClick={() => {
                  setMemberSearchQuery('');
                  setIsRenewSearchOpen(true);
                }}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-semibold bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-primary)] transition-colors cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                <span>Renew Membership</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate?.(ADMIN_ROUTES.VALUE_CONFIGURATION)}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-primary)] cursor-pointer transition-colors"
              title="Customize dashboard widgets, charts, and reminders"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Customize</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!loading && !refreshing) fetchData({ isBackground: Boolean(data), skipCache: true });
              }}
              disabled={loading || refreshing}
              aria-label="Refresh dashboard"
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-primary)] disabled:opacity-60 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {/* Date Range Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-secondary)]">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date range selector">
            {RANGE_OPTIONS.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setRange(btn.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  range === btn.id
                    ? 'bg-[var(--accent-solid)] text-white'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)]'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {range === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                <span>From</span>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-8 px-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                <span>To</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-8 px-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Error Notice & Retry */}
      {error && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-center justify-between gap-3 text-red-800"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-[var(--danger)] shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold">Unable to load dashboard data</p>
              <p className="text-xs text-red-700">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fetchData({ skipCache: true })}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--bg-card)] border border-red-200 hover:bg-red-100 text-xs font-semibold text-red-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {loading && !data ? (
        <DashboardSkeleton />
      ) : (
        <ContentReveal className="space-y-6">
          {/* ── SECTION B: PRIMARY BUSINESS KPIS ── */}
          <section aria-labelledby="primary-kpis-heading">
            <div className="flex items-center justify-between mb-3">
              <h3 id="primary-kpis-heading" className="text-base font-semibold text-[var(--text-primary)]">
                Membership &amp; Attendance Snapshot
              </h3>
              <span className="text-xs text-[var(--text-muted)]">Current live state</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* 1. Total Members */}
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/clients')}
                className="text-left bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] rounded-lg p-4 shadow-[var(--shadow-card)] transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">Total Members</span>
                  <Users className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
                </div>
                <div className="mt-2.5">
                  <div className="text-[28px] sm:text-[30px] font-semibold leading-tight text-[var(--text-primary)] mm-tabular">
                    {(kpis.totalClients ?? 0).toLocaleString('en-IN')}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1 mm-tabular">
                    {kpis.activeProfiles ?? 0} active profiles
                  </div>
                </div>
              </button>

              {/* 2. Active Members */}
              <button
                type="button"
                onClick={() => onNavigate?.(buildAdminUrl(ADMIN_ROUTES.CLIENTS, { membershipStatus: 'ACTIVE' }))}
                className="text-left bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] rounded-lg p-4 shadow-[var(--shadow-card)] transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">Active Members</span>
                  <CheckCircle2 className="w-4 h-4 text-[var(--success)]" aria-hidden="true" />
                </div>
                <div className="mt-2.5">
                  <div className="text-[28px] sm:text-[30px] font-semibold leading-tight text-[var(--success)] mm-tabular">
                    {(kpis.activeMembers ?? 0).toLocaleString('en-IN')}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1">
                    Valid active memberships
                  </div>
                </div>
              </button>

              {/* 3. Today's Check-ins */}
              <button
                type="button"
                onClick={() => onNavigate?.(buildAdminUrl(ADMIN_ROUTES.ATTENDANCE, { datePreset: 'TODAY', eventType: 'CHECK_IN' }))}
                className="text-left bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] rounded-lg p-4 shadow-[var(--shadow-card)] transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">Today&apos;s Check-ins</span>
                  <CalendarCheck className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
                </div>
                <div className="mt-2.5">
                  <div className="text-[28px] sm:text-[30px] font-semibold leading-tight text-[var(--text-primary)] mm-tabular">
                    {(kpis.todayUniqueCheckIns ?? 0).toLocaleString('en-IN')}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1 mm-tabular">
                    {kpis.todayCheckInEvents ?? 0} scan events &middot;{' '}
                    {kpis.currentlyInside !== null && kpis.currentlyInside !== undefined
                      ? `${kpis.currentlyInside} inside now`
                      : 'Occupancy unavailable'}
                  </div>
                </div>
              </button>

              {/* 4. Expired Memberships */}
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/memberships?status=EXPIRED')}
                className="text-left bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] rounded-lg p-4 shadow-[var(--shadow-card)] transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">Expired Memberships</span>
                  <AlertTriangle
                    className={`w-4 h-4 ${(kpis.expiredMemberships ?? 0) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-muted)]'}`}
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-2.5">
                  <div
                    className={`text-[28px] sm:text-[30px] font-semibold leading-tight mm-tabular ${
                      (kpis.expiredMemberships ?? 0) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {(kpis.expiredMemberships ?? 0).toLocaleString('en-IN')}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1 mm-tabular">
                    {alerts.expiring7DaysCount ?? 0} expiring within 7 days
                  </div>
                </div>
              </button>
            </div>
          </section>

          {/* Additional Configured KPIs from Dashboard Customization */}
          {hasExtraConfiguredKpis && (
            <section aria-label="Custom configured metrics">
              <ConfiguredKpiGrid
                dashboardValues={extraConfiguredValues}
                kpiOrder={savedCfg?.kpiOrder || []}
                values={configuredSummary?.values || {}}
                onNavigate={onNavigate}
                hasFeature={hasFeature}
              />
            </section>
          )}

          {/* ── SECTION C: FINANCIAL OVERVIEW ── */}
          {canViewFinance && cfgSections.financialOverview !== false && (
            <section aria-labelledby="financial-overview-heading">
              <div className="flex items-center justify-between mb-3">
                <h3 id="financial-overview-heading" className="text-base font-semibold text-[var(--text-primary)]">
                  Financial Overview
                </h3>
                <span className="text-xs text-[var(--text-muted)]">
                  Period: {data?.period?.label || 'This Month'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => onNavigate?.('/admin/payments')}
                  className="text-left bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] rounded-lg p-4 shadow-[var(--shadow-card)] transition-colors cursor-pointer"
                >
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Confirmed Collections</div>
                  <div className="text-[28px] font-semibold leading-tight text-[var(--text-primary)] mt-2 mm-tabular">
                    {formatCurrency(kpis.periodCollections)}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1 mm-tabular">
                    {kpis.collectionsChangePct !== null && kpis.collectionsChangePct !== undefined ? (
                      <span className={kpis.collectionsChangePct >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>
                        {kpis.collectionsChangePct >= 0 ? '+' : ''}
                        {kpis.collectionsChangePct}% {data?.period?.prevLabel}
                      </span>
                    ) : (
                      <span>Paid receipts in period</span>
                    )}
                    {(kpis.periodRefunds || 0) > 0 && ` · Refunds: ${formatCurrency(kpis.periodRefunds)}`}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate?.('/admin/finance/expenses')}
                  className="text-left bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] rounded-lg p-4 shadow-[var(--shadow-card)] transition-colors cursor-pointer"
                >
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Expenses</div>
                  <div className="text-[28px] font-semibold leading-tight text-[var(--text-primary)] mt-2 mm-tabular">
                    {formatCurrency(kpis.periodExpenses)}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1">
                    Active expenses ({data?.period?.label || 'This Month'})
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate?.('/admin/finance/invoices')}
                  className="text-left bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] rounded-lg p-4 shadow-[var(--shadow-card)] transition-colors cursor-pointer"
                >
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Outstanding Payments</div>
                  <div
                    className={`text-[28px] font-semibold leading-tight mt-2 mm-tabular ${
                      (kpis.pendingPaymentsTotal || 0) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {formatCurrency(kpis.pendingPaymentsTotal)}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1 mm-tabular">
                    {(kpis.pendingPayments ?? 0) === 0
                      ? 'No unpaid invoices'
                      : `${kpis.pendingPayments} unpaid invoice${kpis.pendingPayments === 1 ? '' : 's'}`}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate?.('/admin/finance/summary')}
                  className="text-left bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] rounded-lg p-4 shadow-[var(--shadow-card)] transition-colors cursor-pointer"
                >
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Net Operating Income</div>
                  <div
                    className={`text-[28px] font-semibold leading-tight mt-2 mm-tabular ${
                      (kpis.periodNetOperatingIncome ?? 0) >= 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'
                    }`}
                  >
                    {formatCurrency(kpis.periodNetOperatingIncome)}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1">
                    Collections &minus; Refunds &minus; Expenses
                  </div>
                </button>
              </div>
            </section>
          )}

          {/* ── SECTION D: ACTION REQUIRED & EXPIRY REMINDERS ── */}
          {cfgSections.actionRequired !== false && (
          <section aria-labelledby="action-required-heading" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 id="action-required-heading" className="text-base font-semibold text-[var(--text-primary)]">
                    Action Required
                  </h3>
                  {actionRows.length > 0 && (
                    <span className="text-xs font-medium text-[var(--warning)] mm-tabular">
                      {actionRows.length} item{actionRows.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                {actionRows.length === 0 ? (
                  <div className="py-6 text-center flex flex-col items-center gap-2">
                    <CheckCircle2 className="w-7 h-7 text-[var(--success)]" aria-hidden="true" />
                    <p className="text-sm font-medium text-[var(--text-primary)]">All operations normal</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      No urgent expiries, overdue invoices, or device alerts.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-secondary)]">
                    {actionRows.map((row) => (
                      <li key={row.id}>
                        <button
                          type="button"
                          onClick={() => onNavigate?.(row.route)}
                          className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)] px-2 -mx-2 rounded-md transition-colors cursor-pointer"
                        >
                          <span className="text-[13px] text-[var(--text-primary)]">{row.label}</span>
                          <span
                            className={`text-xs font-semibold px-2 py-0.5 rounded mm-tabular shrink-0 ${
                              row.tone === 'danger'
                                ? 'bg-red-50 text-[var(--danger)] border border-red-200'
                                : 'bg-amber-50 text-[var(--warning)] border border-amber-200'
                            }`}
                          >
                            {row.count}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="pt-3 mt-3 border-t border-[var(--border-secondary)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Today: {alerts.expiringTodayCount ?? 0} &middot; Tomorrow: {alerts.expiringTomorrowCount ?? 0}</span>
                <button
                  type="button"
                  onClick={() => onNavigate?.('/admin/memberships')}
                  className="font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  Open Memberships &rarr;
                </button>
              </div>
            </div>

            {/* Renewal Reminders (Urgency-Sorted, Real Names) */}
            <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    Membership Renewal Reminders
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mm-tabular">
                    {totalRenewalAlerts > 0
                      ? `Showing ${renewalReminders.length} of ${totalRenewalAlerts} expiring or expired memberships`
                      : 'No memberships expiring in the next 7 days'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate?.('/admin/memberships')}
                  className="text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  View All &rarr;
                </button>
              </div>

              {renewalReminders.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                  All active memberships are in good standing.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {renewalReminders.map((item) => {
                    const isExpired = item.urgency === 'EXPIRED';
                    const expDate = item.expiryDate
                      ? new Date(item.expiryDate).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          timeZone: 'Asia/Kolkata',
                        })
                      : '—';
                    const memberLink = item.memberCode
                      ? `/admin/clients?search=${encodeURIComponent(item.memberCode)}`
                      : '/admin/clients';
                    return (
                      <div
                        key={item._id}
                        className="p-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onNavigate?.(memberLink)}
                            className="text-[13px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] truncate block text-left cursor-pointer"
                          >
                            {item.memberName}
                          </button>
                          <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                            {item.planName}
                            {item.branchName ? ` · ${item.branchName}` : ''}
                            {item.memberCode ? ` · ${item.memberCode}` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded mm-tabular ${
                              isExpired
                                ? 'bg-red-50 text-[var(--danger)] border border-red-200'
                                : 'bg-amber-50 text-[var(--warning)] border border-amber-200'
                            }`}
                          >
                            {isExpired ? `Expired ${expDate}` : `Due ${expDate}`}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
          )}

          {/* ── SECTION E: BUSINESS ANALYTICS (2x2 GRID) ── */}
          {(cfgCharts.revenueTrend !== false || cfgCharts.membershipStatus !== false || cfgCharts.attendanceTrend !== false || cfgCharts.branchComparison !== false) && (
          <section aria-labelledby="analytics-heading" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 1. Collections Trend */}
            {cfgCharts.revenueTrend !== false && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 id="analytics-heading" className="text-base font-semibold text-[var(--text-primary)]">
                    Collections Trend
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Confirmed paid receipts over the last 6 months (INR)
                  </p>
                </div>
                <TrendingUp className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
              </div>

              {!canViewFinance ? (
                <div className="h-44 flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-primary)] rounded-md">
                  Financial analytics require finance viewing permissions.
                </div>
              ) : revenueChart.length === 0 || !hasRevenueData ? (
                <div className="h-44 flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-primary)] rounded-md">
                  No confirmed collections recorded in the last 6 months.
                </div>
              ) : (
                <div className="h-44 flex items-end justify-between gap-3 pt-6 border-b border-[var(--border-primary)] pb-2">
                  {revenueChart.map((item, idx) => {
                    const heightPct = item.revenue > 0 ? Math.max((item.revenue / maxRevenue) * 100, 6) : 2;
                    return (
                      <div key={`${item.year}-${item.month}-${idx}`} className="flex-1 flex flex-col items-center gap-2 group relative h-full justify-end">
                        <div
                          className="absolute -top-2 opacity-0 group-hover:opacity-100 transition-opacity text-[11px] font-semibold py-1 px-2 rounded bg-[var(--bg-tooltip)] text-white pointer-events-none whitespace-nowrap z-10 mm-tabular"
                        >
                          {item.month} {item.year}: {formatCurrency(item.revenue)}
                        </div>
                        <div className="w-full max-w-[38px] h-32 rounded-t bg-[var(--chart-track)] flex items-end overflow-hidden">
                          <div
                            className="w-full rounded-t transition-all duration-300"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: item.revenue > 0 ? 'var(--accent-solid)' : 'transparent',
                            }}
                          />
                        </div>
                        <span className="text-[11px] text-[var(--text-muted)]">{item.month}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}

            {/* 2. Membership Status (Donut Chart) */}
            {cfgCharts.membershipStatus !== false && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">Membership Status</h3>
                  <p className="text-xs text-[var(--text-muted)] mm-tabular">
                    {totalMembershipRecords.toLocaleString('en-IN')} total membership records
                  </p>
                </div>
                <CreditCard className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
              </div>

              {totalMembershipRecords === 0 ? (
                <div className="h-44 flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-primary)] rounded-md">
                  No membership records found for this scope.
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-6 my-auto">
                  <DonutChart items={membershipDistribution} />
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 flex-1 w-full">
                    {membershipDistribution.map((item) => (
                      <div key={item.status} className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: STATUS_COLORS[item.status] || '#64748B' }}
                          />
                          <span>{item.label}</span>
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] mm-tabular">
                          {item.count.toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            )}

            {/* 3. Daily Attendance Trend */}
            {cfgCharts.attendanceTrend !== false && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">Daily Attendance Trend</h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Unique member check-ins per day (last {dailyAttendanceChart.length || 7} days)
                  </p>
                </div>
                <CalendarCheck className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
              </div>

              {dailyAttendanceChart.length === 0 || !hasAttendanceData ? (
                <div className="h-40 flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-primary)] rounded-md">
                  No member check-ins recorded in this period.
                </div>
              ) : (
                <div className="h-40 flex items-end justify-between gap-2 pt-6 border-b border-[var(--border-primary)] pb-2">
                  {dailyAttendanceChart.map((day) => {
                    const heightPct = day.count > 0 ? Math.max((day.count / maxAttendance) * 100, 8) : 2;
                    return (
                      <div key={day.date} className="flex-1 flex flex-col items-center gap-2 group relative h-full justify-end">
                        <div
                          className="absolute -top-2 opacity-0 group-hover:opacity-100 transition-opacity text-[11px] font-semibold py-1 px-2 rounded bg-[var(--bg-tooltip)] text-white pointer-events-none whitespace-nowrap z-10 mm-tabular"
                        >
                          {day.dateLabel}: {day.count} unique ({day.checkInEvents} in / {day.checkOutEvents} out)
                        </div>
                        <div className="w-full max-w-[30px] h-28 rounded-t bg-[var(--chart-track)] flex items-end overflow-hidden">
                          <div
                            className="w-full rounded-t transition-all duration-300"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: day.count > 0 ? 'var(--accent-solid)' : 'transparent',
                            }}
                          />
                        </div>
                        <span className="text-[11px] text-[var(--text-muted)]">{day.day}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}

            {/* 4. Branch Comparison (or Single Branch Overview) */}
            {cfgCharts.branchComparison !== false && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    {isMultiBranchView ? 'Branch Comparison' : 'Branch Overview'}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    {isMultiBranchView
                      ? `Active members, check-ins, and collections (${data?.period?.label || 'This Month'})`
                      : `Operational summary for ${selectedBranchLabel}`}
                  </p>
                </div>
                <Building2 className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
              </div>

              {branchComparison.length === 0 ? (
                <div className="h-40 flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-primary)] rounded-md">
                  No active branches configured.
                </div>
              ) : isMultiBranchView ? (
                <div className="space-y-3 my-auto">
                  {branchComparison.map((b) => {
                    const totalActiveAll = branchComparison.reduce((s, curr) => s + (curr.activeCount || 0), 0) || 1;
                    const pct = Math.round(((b.activeCount || 0) / totalActiveAll) * 100);
                    return (
                      <div key={b.branchId} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">{b.city || b.name}</span>
                          <span className="text-[var(--text-secondary)] mm-tabular">
                            {b.activeCount} active &middot; {b.attendanceCount} check-ins
                            {canViewFinance && b.monthlyRevenue !== null ? ` · ${formatCurrency(b.monthlyRevenue)}` : ''}
                          </span>
                        </div>
                        <div className="w-full h-2 bg-[var(--chart-track)] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[var(--accent-solid)] rounded-full transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3 my-auto py-4">
                  <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                    <div className="text-xs text-[var(--text-muted)]">Registered</div>
                    <div className="text-lg font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                      {kpis.totalClients ?? 0}
                    </div>
                  </div>
                  <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                    <div className="text-xs text-[var(--text-muted)]">Active</div>
                    <div className="text-lg font-semibold text-[var(--success)] mt-1 mm-tabular">
                      {kpis.activeMembers ?? 0}
                    </div>
                  </div>
                  <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                    <div className="text-xs text-[var(--text-muted)]">Trainers</div>
                    <div className="text-lg font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                      {kpis.activeTrainers ?? 0}
                    </div>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => onNavigate?.('/admin/branches')}
                className="w-full mt-4 flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-primary)] transition-colors cursor-pointer"
              >
                <span>View Branch Details</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            )}
          </section>
          )}

          {/* ── SECTION F: BIOMETRIC & GYMOS CONNECT HEALTH ── */}
          {hasBiometricFeature && bio && cfgSections.biometricHealth !== false && (
            <section
              aria-labelledby="biometric-health-heading"
              className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <Fingerprint className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
                  <h3 id="biometric-health-heading" className="text-base font-semibold text-[var(--text-primary)]">
                    Biometric &amp; GymOS Connect Health
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium border ${
                      bio.bridgeStatus === 'CONNECTED'
                        ? 'bg-emerald-50 text-[var(--success)] border-emerald-200'
                        : bio.bridgeStatus === 'DISCONNECTED'
                          ? 'bg-red-50 text-[var(--danger)] border-red-200'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]'
                    }`}
                  >
                    {bio.bridgeStatus === 'CONNECTED' ? (
                      <Wifi className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <WifiOff className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>
                      {bio.bridgeStatus === 'CONNECTED'
                        ? 'Bridge Connected'
                        : bio.bridgeStatus === 'DISCONNECTED'
                          ? 'Bridge Offline'
                          : 'Bridge Not Configured'}
                    </span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate?.('/admin/biometric')}
                    className="px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-primary)] cursor-pointer"
                  >
                    Manage Biometric Devices
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('/admin/biometric?tab=bridge')}
                    className="px-3 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] cursor-pointer"
                  >
                    View Connection Status
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('/admin/biometric?tab=sync')}
                    className="px-3 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] cursor-pointer"
                  >
                    View Synchronization Details
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                  <div className="text-xs text-[var(--text-muted)]">Registered Devices</div>
                  <div className="text-lg font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                    {bio.totalDevices}
                  </div>
                </div>
                <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                  <div className="text-xs text-[var(--text-muted)]">Online</div>
                  <div className="text-lg font-semibold text-[var(--success)] mt-1 mm-tabular">
                    {bio.onlineDevices}
                  </div>
                </div>
                <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                  <div className="text-xs text-[var(--text-muted)]">Offline</div>
                  <div
                    className={`text-lg font-semibold mt-1 mm-tabular ${
                      bio.offlineDevices > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {bio.offlineDevices}
                  </div>
                </div>
                <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                  <div className="text-xs text-[var(--text-muted)]">Last Heartbeat</div>
                  <div className="text-sm font-semibold text-[var(--text-primary)] mt-1.5 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    <span>{formatRelativeTime(bio.lastBridgeHeartbeatAt)}</span>
                  </div>
                </div>
                <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                  <div className="text-xs text-[var(--text-muted)]">Last Sync</div>
                  <div className="text-sm font-semibold text-[var(--text-primary)] mt-1.5">
                    {formatRelativeTime(bio.lastSyncAt)}
                  </div>
                </div>
                <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                  <div className="text-xs text-[var(--text-muted)]">Sync Queue</div>
                  <div className="text-sm font-semibold text-[var(--text-primary)] mt-1.5 mm-tabular">
                    {bio.pendingSyncOperations} pending
                    {bio.failedSyncOperations > 0 && (
                      <span className="text-[var(--danger)]"> &middot; {bio.failedSyncOperations} failed</span>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* ── SECTION G: RECENT ACTIVITY & EXTRA REMINDERS ── */}
          {(cfgSections.recentActivity !== false || hasExtraRemindersEnabled) && (
          <section aria-labelledby="recent-activity-heading" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {cfgSections.recentActivity !== false && (
            <div
              className={`${
                hasExtraRemindersEnabled ? 'lg:col-span-1' : 'lg:col-span-3'
              } bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)]`}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
                  <h3 id="recent-activity-heading" className="text-base font-semibold text-[var(--text-primary)]">
                    Recent Activity
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate?.('/admin/attendance')}
                  className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  View All &rarr;
                </button>
              </div>

              {data?.activities?.length > 0 ? (
                <ul className="divide-y divide-[var(--border-secondary)]">
                  {data.activities.map((act) => (
                    <li key={act.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => act.route && onNavigate?.(act.route)}
                          className="text-[13px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] truncate block text-left cursor-pointer"
                        >
                          {act.title}
                        </button>
                        <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                          {act.description} &middot; {act.branchName}
                        </div>
                      </div>
                      <span className="text-xs text-[var(--text-muted)] shrink-0 mm-tabular">
                        {formatRelativeTime(act.timestamp)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                  No recent gym activity recorded yet.
                </div>
              )}
            </div>
            )}

            {hasExtraRemindersEnabled && (
              <div className={cfgSections.recentActivity !== false ? 'lg:col-span-2' : 'lg:col-span-3'}>
                <ConfiguredRemindersPanel
                  reminderConfig={extraReminderConfig}
                  reminderOrder={savedCfg?.reminderOrder || []}
                  reminders={configuredSummary?.reminders || {}}
                  onNavigate={onNavigate}
                  hasFeature={hasFeature}
                />
              </div>
            )}
          </section>
          )}

          {/* ── SECTION H: STAFF & OPERATIONAL SUMMARY ── */}
          {cfgSections.staffSummary !== false && (
          <section
            aria-label="Staff and operational summary"
            className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-[var(--shadow-card)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] grid grid-cols-2 lg:grid-cols-4 overflow-hidden"
          >
            <button
              type="button"
              onClick={() => onNavigate?.('/admin/trainers')}
              className="p-4 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <div className="text-xs font-medium text-[var(--text-secondary)]">Active Trainers</div>
              <div className="text-xl font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                {kpis.activeTrainers ?? 0}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5 mm-tabular">
                {kpis.totalTrainers ?? 0} total trainers
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.(buildAdminUrl(ADMIN_ROUTES.EMPLOYEES, { status: 'ACTIVE' }))}
              className="p-4 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <div className="text-xs font-medium text-[var(--text-secondary)]">Active Employees</div>
              <div className="text-xl font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                {kpis.activeEmployees ?? 0}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5">Staff directory</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.('/admin/clients')}
              className="p-4 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <div className="text-xs font-medium text-[var(--text-secondary)]">Today&apos;s Registrations</div>
              <div className="text-xl font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                {kpis.todayRegistrations ?? 0}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5 mm-tabular">
                {kpis.periodRegistrations ?? 0} in selected period
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.('/admin/clients')}
              className="p-4 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <div className="text-xs font-medium text-[var(--text-secondary)]">Open Enquiries</div>
              <div className="text-xl font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                {kpis.newEnquiries ?? 0}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5">Pending follow-up</div>
            </button>
          </section>
          )}

          {/* Conditional WhatsApp Summary (only when feature enabled & active) */}
          {hasWhatsappFeature && whatsappSummary && (whatsappSummary.messagesToday > 0 || whatsappSummary.delivered > 0) && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-3">
                <MessageCircle className="w-4 h-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">WhatsApp Messaging</p>
                  <p className="text-xs text-[var(--text-muted)]">Today&apos;s communication summary</p>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-4 text-center text-xs mm-tabular">
                <div>
                  <b className="block text-[var(--text-primary)]">{whatsappSummary.messagesToday || 0}</b>
                  <span className="text-[var(--text-muted)]">Sent</span>
                </div>
                <div>
                  <b className="block text-[var(--success)]">{whatsappSummary.delivered || 0}</b>
                  <span className="text-[var(--text-muted)]">Delivered</span>
                </div>
                <div>
                  <b className="block text-[var(--text-primary)]">{whatsappSummary.read || 0}</b>
                  <span className="text-[var(--text-muted)]">Read</span>
                </div>
                <div>
                  <b className="block text-[var(--danger)]">{whatsappSummary.failed || 0}</b>
                  <span className="text-[var(--text-muted)]">Failed</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/settings/whatsapp/logs')}
                className="text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                View Logs
              </button>
            </div>
          )}
        </ContentReveal>
      )}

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
            className="bg-[var(--bg-card)] text-[#141418] border border-[#E2E4E9] rounded-lg shadow-md w-full max-w-xl max-h-[86vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[#E2E4E9] bg-[#FAFAFB]">
              <div>
                <h3 id="renew-search-title" className="text-sm sm:text-base font-semibold text-[#141418]">
                  Renew Membership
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

            <div className="p-4 border-b border-[#E2E4E9] bg-[var(--bg-card)]">
              <div className="relative">
                <Search className="w-4 h-4 text-[#52525E] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  placeholder="Search member name, ID, or mobile number..."
                  className="w-full h-10 pl-9 pr-3 rounded-md border border-[#D1D5DB] bg-[var(--bg-card)] text-sm text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 focus:border-[#D62E1F]"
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
                      className="w-full text-left p-3 rounded-md bg-[var(--bg-card)] border border-[#E2E4E9] hover:border-[#D62E1F] transition-colors flex items-center justify-between gap-3 cursor-pointer"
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
        onSuccess={() => fetchData({ isBackground: true, skipCache: true })}
        onNavigate={onNavigate}
      />
    </div>
  );
}
