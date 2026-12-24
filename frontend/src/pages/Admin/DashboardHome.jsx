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
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Receipt,
  UserPlus,
  Wallet,
  Eye,
  EyeOff,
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
  { id: '7days', label: '7 Days' },
  { id: '30days', label: '30 Days' },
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

const DASH_PREFS_KEY = 'gymos_admin_dashboard_layout_v2';
const DEFAULT_LAYOUT_ORDER = ['row3', 'row4', 'row5'];
const DEFAULT_PREFS = {
  density: 'compact',
  order: DEFAULT_LAYOUT_ORDER,
  hidden: {},
};

function loadLayoutPrefs() {
  try {
    const raw = localStorage.getItem(DASH_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    const validOrder = Array.isArray(parsed.order)
      ? parsed.order.filter((k) => DEFAULT_LAYOUT_ORDER.includes(k))
      : [];
    const order = [...validOrder, ...DEFAULT_LAYOUT_ORDER.filter((k) => !validOrder.includes(k))];
    return {
      density: parsed.density === 'comfortable' ? 'comfortable' : 'compact',
      order,
      hidden: parsed.hidden && typeof parsed.hidden === 'object' ? parsed.hidden : {},
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function formatCurrency(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return `₹${Number(val).toLocaleString('en-IN')}`;
}

function formatCompactCurrency(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (Math.abs(n) >= 1000) return `₹${Math.round(n / 1000)}k`;
  return `₹${n}`;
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
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

function formatHourLabel(hour) {
  if (hour === 0) return '12a';
  if (hour === 12) return '12p';
  return hour > 12 ? `${hour - 12}p` : `${hour}a`;
}

function DonutChart({ items = [], size = 128 }) {
  const total = items.reduce((sum, item) => sum + (item.count || 0), 0);
  if (total === 0) return null;

  const strokeWidth = 16;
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
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Membership record status distribution">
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
        <span className="text-lg font-semibold text-[var(--text-primary)] mm-tabular">
          {total.toLocaleString('en-IN')}
        </span>
        <span className="text-[11px] text-[var(--text-muted)]">Records</span>
      </div>
    </div>
  );
}

const SECTION_LABELS = {
  row3: 'Financial Performance & Needs Attention',
  row4: 'Membership Intelligence & Attendance',
  row5: 'Recent Activity & Gym Operations',
};

export default function DashboardHome({ onNavigate }) {
  const { selectedBranch, branches, hasFeature } = useAdmin();
  const canManageMemberships = hasFeature ? hasFeature('MEMBERSHIP_MANAGEMENT') : true;
  const canManageClients = hasFeature ? hasFeature('CLIENT_MANAGEMENT') : true;
  const hasBiometricFeature = hasFeature ? hasFeature('BIOMETRIC_INTEGRATION') : true;
  const hasFinanceFeature = hasFeature ? hasFeature('FINANCIAL_ANALYTICS') : true;
  const hasWhatsappFeature = hasFeature ? hasFeature('WHATSAPP_NOTIFICATIONS') : false;

  const [range, setRange] = useState('thisMonth');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  const initialOverviewSnap = useMemo(
    () => adminService.getDashboardSnapshot(selectedBranch, 'thisMonth'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const initialSummarySnap = useMemo(
    () => adminService.getConfiguredDashboardSummarySnapshot(selectedBranch),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [loading, setLoading] = useState(!initialOverviewSnap?.data);
  const [refreshing, setRefreshing] = useState(Boolean(initialOverviewSnap?.isStale));
  const [data, setData] = useState(initialOverviewSnap?.data || null);
  const [configuredSummary, setConfiguredSummary] = useState(initialSummarySnap?.data || null);
  const [error, setError] = useState(null);
  const [whatsappSummary, setWhatsappSummary] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(
    initialOverviewSnap?.fetchedAt ? new Date(initialOverviewSnap.fetchedAt) : null
  );
  const [isStaleSnapshot, setIsStaleSnapshot] = useState(Boolean(initialOverviewSnap?.isStale));
  const [bgRefreshError, setBgRefreshError] = useState(false);
  const activeScopeRef = useRef({ branch: selectedBranch, range: 'thisMonth', customStart: '', customEnd: '' });
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Dashboard Customization popover
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [layoutPrefs, setLayoutPrefs] = useState(loadLayoutPrefs);

  // Renew Membership Modal state
  const [isRenewSearchOpen, setIsRenewSearchOpen] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [memberSearchResults, setMemberSearchResults] = useState([]);
  const [memberSearchLoading, setMemberSearchLoading] = useState(false);
  const [memberSearchError, setMemberSearchError] = useState('');
  const [renewalTarget, setRenewalTarget] = useState(null);

  const searchInputRef = useRef(null);
  const abortControllerRef = useRef(null);
  const debounceTimerRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(DASH_PREFS_KEY, JSON.stringify(layoutPrefs));
    } catch {}
  }, [layoutPrefs]);

  const fetchData = useCallback(
    async ({ isBackground = false, skipCache = false } = {}) => {
      if (range === 'custom' && (!customStart || !customEnd)) return;

      if (abortControllerRef.current) abortControllerRef.current.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const scopeToken = { branch: selectedBranch, range, customStart, customEnd };
      activeScopeRef.current = scopeToken;
      const isSameActiveScope = () =>
        isMountedRef.current &&
        !controller.signal.aborted &&
        activeScopeRef.current.branch === scopeToken.branch &&
        activeScopeRef.current.range === scopeToken.range &&
        activeScopeRef.current.customStart === scopeToken.customStart &&
        activeScopeRef.current.customEnd === scopeToken.customEnd;

      const existingSnap = !skipCache
        ? adminService.getDashboardSnapshot(selectedBranch, range, {
            startDate: range === 'custom' ? customStart : undefined,
            endDate: range === 'custom' ? customEnd : undefined,
          })
        : null;

      if (existingSnap?.data && !isBackground) {
        setData(existingSnap.data);
        setIsStaleSnapshot(Boolean(existingSnap.isStale));
        setLoading(false);
        setRefreshing(Boolean(existingSnap.isStale));
      } else if (isBackground || existingSnap?.data) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      // Independent secondary fetches: never block primary overview paint
      adminService
        .getConfiguredDashboardSummary(selectedBranch, [], {
          skipCache,
          onUpdate: (freshSummary) => {
            if (isSameActiveScope()) setConfiguredSummary(freshSummary);
          },
        })
        .then((summaryRes) => {
          if (isSameActiveScope() && summaryRes) setConfiguredSummary(summaryRes);
        })
        .catch(() => {});

      if (hasWhatsappFeature) {
        whatsappService
          .summary()
          .then((waRes) => {
            if (isSameActiveScope()) setWhatsappSummary(waRes?.summary || null);
          })
          .catch(() => {});
      } else {
        setWhatsappSummary(null);
      }

      let returnedStale = false;
      try {
        const meta = await adminService.getDashboardOverview(selectedBranch, range, {
          startDate: range === 'custom' ? customStart : undefined,
          endDate: range === 'custom' ? customEnd : undefined,
          signal: controller.signal,
          skipCache,
          forceRefresh: skipCache,
          withMeta: true,
          onUpdate: (freshOverview, freshMeta) => {
            if (isSameActiveScope()) {
              setData(freshOverview);
              setIsStaleSnapshot(false);
              setBgRefreshError(false);
              setLastUpdated(freshMeta?.fetchedAt ? new Date(freshMeta.fetchedAt) : new Date());
              setRefreshing(false);
            }
          },
          onBgError: () => {
            if (isSameActiveScope()) {
              setBgRefreshError(true);
              setRefreshing(false);
            }
          },
        });

        if (!isSameActiveScope() || meta?.superseded) return;
        returnedStale = Boolean(meta.isStale);
        setData(meta.data);
        setIsStaleSnapshot(returnedStale);
        if (returnedStale) setRefreshing(true);
        else setBgRefreshError(false);
        setLastUpdated(meta.fetchedAt ? new Date(meta.fetchedAt) : null);
      } catch (err) {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        if (isSameActiveScope()) {
          setError(err.message || 'Failed to load dashboard metrics');
        }
      } finally {
        if (!controller.signal.aborted && isMountedRef.current) {
          setLoading(false);
          if (!returnedStale) setRefreshing(false);
        }
      }
    },
    [selectedBranch, range, customStart, customEnd, hasWhatsappFeature]
  );

  // Swap immediately to target scope's cached snapshot (or clear if absent) on branch/range switch
  useEffect(() => {
    const scopeSnap = adminService.getDashboardSnapshot(selectedBranch, range, {
      startDate: range === 'custom' ? customStart : undefined,
      endDate: range === 'custom' ? customEnd : undefined,
    });
    const summarySnap = adminService.getConfiguredDashboardSummarySnapshot(selectedBranch);
    setData(scopeSnap?.data || null);
    setConfiguredSummary(summarySnap?.data || null);
    setIsStaleSnapshot(Boolean(scopeSnap?.isStale));
    setBgRefreshError(false);
    setLastUpdated(scopeSnap?.fetchedAt ? new Date(scopeSnap.fetchedAt) : null);
  }, [selectedBranch, range, customStart, customEnd]);

  useEffect(() => {
    const hasCurrent = Boolean(
      adminService.getDashboardSnapshot(selectedBranch, range, {
        startDate: range === 'custom' ? customStart : undefined,
        endDate: range === 'custom' ? customEnd : undefined,
      })?.data
    );
    fetchData({ isBackground: hasCurrent });
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, [fetchData, selectedBranch, range, customStart, customEnd]);

  // Debounced live refresh events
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

  // Renew Membership search debounce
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
        .then((res) => setMemberSearchResults(res?.clients || []))
        .catch((err) => setMemberSearchError(err.message || 'Failed to search members'))
        .finally(() => setMemberSearchLoading(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [isRenewSearchOpen, memberSearchQuery, selectedBranch]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (isRenewSearchOpen) setIsRenewSearchOpen(false);
        if (customizeOpen) setCustomizeOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isRenewSearchOpen, customizeOpen]);

  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString('en-IN', {
        weekday: 'short',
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
    return found ? `${found.city || found.name}` : 'Selected Branch';
  }, [selectedBranch, branches]);

  const kpis = data?.kpis || {};
  const charts = data?.charts || {};
  const alerts = data?.alerts || {};
  const bio = data?.biometricHealth || null;
  const canViewFinance = hasFinanceFeature && data?.permissions?.canViewFinance !== false;
  const savedCfg = configuredSummary?.configuration || null;
  const cfgSections = savedCfg?.sections || {
    financialOverview: true,
    actionRequired: true,
    biometricHealth: true,
    recentActivity: true,
    staffSummary: true,
  };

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

  const extraReminderConfig = useMemo(() => {
    const cfg = { ...(configuredSummary?.configuration?.reminderLists || DEFAULT_REMINDER_LISTS_CLIENT) };
    if (cfg.membershipExpiry7) cfg.membershipExpiry7 = { ...cfg.membershipExpiry7, enabled: false };
    return cfg;
  }, [configuredSummary]);
  const hasExtraRemindersEnabled = useMemo(
    () => Object.values(extraReminderConfig).some((v) => v?.enabled),
    [extraReminderConfig]
  );

  // Charts derived values
  const revenueChart = charts.revenueChart || [];
  const hasRevenueData = revenueChart.some((r) => (r.revenue || 0) > 0);
  const maxRevenue = Math.max(...revenueChart.map((r) => r.revenue || 0), 1);

  const dailyAttendanceChart = charts.dailyAttendanceChart || [];
  const hasAttendanceData = dailyAttendanceChart.some((d) => (d.count || 0) > 0 || (d.checkInEvents || 0) > 0);
  const maxAttendance = Math.max(...dailyAttendanceChart.map((d) => d.count || 0), 1);

  const peakHoursToday = charts.peakHoursToday || [];
  const maxPeakHour = Math.max(...peakHoursToday.map((h) => h.count || 0), 1);

  const membershipDistribution = charts.membershipDistribution || [];
  const totalMembershipRecords = membershipDistribution.reduce((sum, item) => sum + (item.count || 0), 0);

  const paymentMethodBreakdown = kpis.paymentMethodBreakdown || [];
  const totalMethodAmount = paymentMethodBreakdown.reduce((sum, m) => sum + (Number(m.total || m.amount) || 0), 0) || 1;

  const branchComparison = charts.branchComparison || [];
  const isMultiBranchView = selectedBranch === 'ALL' && branchComparison.length > 1;

  // Prioritized Operational Action Centre (never lumps all historical expired records as urgent!)
  const { urgentItems, secondaryItems } = useMemo(() => {
    const urgent = [];
    const secondary = [];

    if ((alerts.expiringTodayCount || 0) > 0) {
      urgent.push({
        id: 'exp-today',
        label: 'Memberships expiring today',
        count: alerts.expiringTodayCount,
        priority: 'Urgent',
        tone: 'danger',
        action: 'Renew',
        route: buildAdminUrl(ADMIN_ROUTES.MEMBERSHIPS, { status: 'EXPIRING_SOON' }),
      });
    }
    if (hasBiometricFeature && (bio?.offlineDevices || 0) > 0) {
      urgent.push({
        id: 'bio-offline',
        label: 'Offline biometric devices',
        count: bio.offlineDevices,
        priority: 'Urgent',
        tone: 'danger',
        action: 'Diagnose',
        route: buildAdminUrl(ADMIN_ROUTES.BIOMETRIC, { tab: 'devices', status: 'OFFLINE' }),
      });
    }
    if (hasBiometricFeature && bio?.bridgeStatus === 'DISCONNECTED') {
      urgent.push({
        id: 'bridge-down',
        label: 'GymOS Connect disconnected',
        count: 1,
        priority: 'Urgent',
        tone: 'danger',
        action: 'Troubleshoot',
        route: buildAdminUrl(ADMIN_ROUTES.BIOMETRIC, { tab: 'diagnostics', sub: 'health' }),
      });
    }
    if (canViewFinance && (alerts.pendingPaymentsCount || 0) > 0) {
      urgent.push({
        id: 'pending-pay',
        label: `Unpaid invoices (${formatCurrency(kpis.pendingPaymentsTotal)})`,
        count: alerts.pendingPaymentsCount,
        priority: 'High',
        tone: 'warning',
        action: 'Collect',
        route: ADMIN_ROUTES.FINANCE_INVOICES,
      });
    }
    if ((alerts.expiring7DaysCount || 0) > 0) {
      secondary.push({
        id: 'exp-7d',
        label: 'Expiring within 7 days',
        count: alerts.expiring7DaysCount,
        priority: 'Upcoming',
        tone: 'warning',
        action: 'View',
        route: buildAdminUrl(ADMIN_ROUTES.MEMBERSHIPS, { status: 'EXPIRING_SOON' }),
      });
    }
    if (hasBiometricFeature && (bio?.failedSyncOperations || 0) > 0) {
      secondary.push({
        id: 'bio-sync-fail',
        label: 'Biometric sync / command failures',
        count: bio.failedSyncOperations,
        priority: 'Review',
        tone: 'warning',
        action: 'Inspect',
        route: buildAdminUrl(ADMIN_ROUTES.BIOMETRIC, { tab: 'diagnostics', sub: 'health' }),
      });
    }
    if ((alerts.expiredTotalCount || 0) > 0) {
      secondary.push({
        id: 'expired',
        label: 'Historical expired memberships',
        count: alerts.expiredTotalCount,
        priority: 'Win-back',
        tone: 'neutral',
        action: 'Browse',
        route: buildAdminUrl(ADMIN_ROUTES.MEMBERSHIPS, { status: 'EXPIRED' }),
      });
    }

    return { urgentItems: urgent, secondaryItems: secondary };
  }, [alerts, canViewFinance, kpis.pendingPaymentsTotal, hasBiometricFeature, bio]);

  // Expiring soon list preview (prioritize expiring soonest over historical expired)
  const upcomingRenewals = useMemo(() => {
    const expiring = (alerts.expiringIn7Days || []).map((item) => ({ ...item, urgency: 'EXPIRING' }));
    if (expiring.length >= 4) return expiring.slice(0, 4);
    const expired = (alerts.expiredMemberships || []).map((item) => ({ ...item, urgency: 'EXPIRED' }));
    return [...expiring, ...expired].slice(0, 4);
  }, [alerts.expiringIn7Days, alerts.expiredMemberships]);

  // Authoritative GymOS Connect human-readable label (matches Diagnostics redesign!)
  const connectHealth = useMemo(() => {
    if (!bio) return { label: 'Unavailable', tone: 'neutral' };
    if (bio.bridgeStatus === 'NOT_CONFIGURED') return { label: 'Setup Required', tone: 'neutral' };
    if (bio.bridgeStatus === 'DISCONNECTED') return { label: 'Connection Lost', tone: 'danger' };
    if ((bio.failedSyncOperations || 0) > 0) return { label: 'Attention Required', tone: 'warning' };
    if ((bio.pendingSyncOperations || 0) > 0) return { label: 'Synchronizing', tone: 'warning' };
    return { label: 'Connected', tone: 'success' };
  }, [bio]);

  const isCompact = layoutPrefs.density === 'compact';
  const sectionPad = isCompact ? 'p-3.5 sm:p-4' : 'p-5';
  const gridGap = isCompact ? 'gap-3.5' : 'gap-5';

  const moveSection = (key, dir) => {
    setLayoutPrefs((prev) => {
      const next = [...prev.order];
      const idx = next.indexOf(key);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, order: next };
    });
  };

  const toggleSection = (key) => {
    setLayoutPrefs((prev) => ({
      ...prev,
      hidden: { ...prev.hidden, [key]: !prev.hidden[key] },
    }));
  };

  const renderActionRow = (row) => {
    const badgeCls =
      row.tone === 'danger'
        ? 'bg-rose-500/10 text-rose-500 border-rose-500/30'
        : row.tone === 'warning'
          ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]';
    return (
      <li key={row.id}>
        <button
          type="button"
          onClick={() => onNavigate?.(row.route)}
          className="w-full py-2 px-2 -mx-2 flex items-center justify-between gap-2 text-left rounded-md hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <div className="min-w-0 flex items-center gap-2">
            <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold border mm-tabular shrink-0 ${badgeCls}`}>
              {row.count}
            </span>
            <span className="text-xs text-[var(--text-primary)] truncate">{row.label}</span>
          </div>
          <span className="text-[11px] font-medium text-[var(--accent-primary)] shrink-0 inline-flex items-center gap-0.5">
            {row.action}
            <ArrowRight className="w-3 h-3" aria-hidden="true" />
          </span>
        </button>
      </li>
    );
  };

  const renderRow3 = () => {
    if (layoutPrefs.hidden.row3) return null;
    const showFinance = canViewFinance && cfgSections.financialOverview !== false;
    const showAttention = cfgSections.actionRequired !== false;
    if (!showFinance && !showAttention) return null;

    return (
      <section key="row3" aria-label="Financial performance and operational alerts" className={`grid grid-cols-1 lg:grid-cols-12 ${gridGap}`}>
        {/* Financial Performance (~65%) */}
        {showFinance && (
          <div className={`${showAttention ? 'lg:col-span-8' : 'lg:col-span-12'} bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg ${sectionPad} flex flex-col gap-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Financial Performance
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Actual paid receipts vs invoiced &middot; Period: {data?.period?.label || 'This Month'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/finance/summary')}
                className="text-xs font-medium text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Financial Reports</span>
                <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>

            {/* Compact financial breakdown strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-xs">
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Collected</span>
                <span className="font-semibold text-[var(--text-primary)] mm-tabular">
                  {formatCurrency(kpis.periodCollections)}
                </span>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Invoiced</span>
                <span className="font-semibold text-[var(--text-primary)] mm-tabular">
                  {formatCurrency(kpis.periodInvoiced)}
                </span>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Expenses</span>
                <span className="font-semibold text-[var(--text-primary)] mm-tabular">
                  {formatCurrency(kpis.periodExpenses)}
                </span>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Refunds</span>
                <span className={`font-semibold mm-tabular ${(kpis.periodRefunds || 0) > 0 ? 'text-rose-500' : 'text-[var(--text-primary)]'}`}>
                  {formatCurrency(kpis.periodRefunds)}
                </span>
              </div>
              <div className="px-3 py-2 col-span-2 sm:col-span-1">
                <span className="text-[11px] text-[var(--text-muted)] block">Net Operating</span>
                <span className={`font-semibold mm-tabular ${(kpis.periodNetOperatingIncome ?? 0) >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {formatCurrency(kpis.periodNetOperatingIncome)}
                </span>
              </div>
            </div>

            {/* Chart + Payment Methods */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end pt-1">
              <div className="md:col-span-8">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>6-Month Collections Trend (INR)</span>
                  <span className="mm-tabular">Peak: {hasRevenueData ? formatCompactCurrency(maxRevenue) : '—'}</span>
                </div>
                {revenueChart.length === 0 || !hasRevenueData ? (
                  <div className="h-32 flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-primary)] rounded-md">
                    No confirmed collections recorded in the last 6 months.
                  </div>
                ) : (
                  <div className="h-32 flex items-end justify-between gap-2.5 pt-4 border-b border-[var(--border-primary)] pb-1.5">
                    {revenueChart.map((item, idx) => {
                      const heightPct = item.revenue > 0 ? Math.max((item.revenue / maxRevenue) * 100, 6) : 2;
                      return (
                        <div key={`${item.year}-${item.month}-${idx}`} className="flex-1 flex flex-col items-center gap-1 group relative h-full justify-end">
                          <div className="absolute -top-2 opacity-0 group-hover:opacity-100 transition-opacity text-[11px] font-semibold py-0.5 px-1.5 rounded bg-[var(--bg-tooltip)] text-white pointer-events-none whitespace-nowrap z-10 mm-tabular">
                            {item.month} {item.year}: {formatCurrency(item.revenue)}
                          </div>
                          <div className="w-full max-w-[40px] h-24 rounded-t bg-[var(--chart-track)] flex items-end overflow-hidden">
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

              <div className="md:col-span-4 space-y-2">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">Payment Methods (Period)</div>
                {paymentMethodBreakdown.length === 0 || paymentMethodBreakdown.every((m) => !(m.total || m.amount)) ? (
                  <div className="text-xs text-[var(--text-muted)] py-4">No payments in selected period.</div>
                ) : (
                  <div className="space-y-2">
                    {paymentMethodBreakdown
                      .filter((m) => (m.total || m.amount || 0) > 0)
                      .slice(0, 4)
                      .map((m) => {
                        const amt = Number(m.total || m.amount || 0);
                        const pct = Math.round((amt / totalMethodAmount) * 100);
                        return (
                          <div key={m.method || m.name || m._id} className="space-y-0.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[var(--text-secondary)] truncate">{m.label || m.method || m.name || 'Other'}</span>
                              <span className="font-medium text-[var(--text-primary)] mm-tabular shrink-0">{formatCompactCurrency(amt)}</span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-[var(--chart-track)] overflow-hidden">
                              <div className="h-full rounded-full bg-[var(--accent-solid)]" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Needs Attention (~35%) */}
        {showAttention && (
          <div className={`${showFinance ? 'lg:col-span-4' : 'lg:col-span-12'} bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg ${sectionPad} flex flex-col justify-between gap-3`}>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Needs Attention</h3>
                {urgentItems.length > 0 ? (
                  <span className="text-[11px] font-semibold text-rose-500 mm-tabular">
                    {urgentItems.length} urgent
                  </span>
                ) : (
                  <span className="text-[11px] font-medium text-emerald-500">Clear</span>
                )}
              </div>

              {urgentItems.length === 0 && secondaryItems.length === 0 ? (
                <div className="py-5 text-center space-y-1">
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto" aria-hidden="true" />
                  <p className="text-xs font-medium text-[var(--text-primary)]">All operations normal</p>
                  <p className="text-[11px] text-[var(--text-muted)]">No urgent expiries, unpaid invoices, or device alerts.</p>
                </div>
              ) : (
                <>
                  {urgentItems.length > 0 && (
                    <ul className="divide-y divide-[var(--border-secondary)]">{urgentItems.map(renderActionRow)}</ul>
                  )}
                  {secondaryItems.length > 0 && (
                    <div className={urgentItems.length > 0 ? 'pt-2 border-t border-[var(--border-secondary)]' : ''}>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
                        Upcoming &amp; Follow-up
                      </div>
                      <ul className="divide-y divide-[var(--border-secondary)]">{secondaryItems.map(renderActionRow)}</ul>
                    </div>
                  )}
                </>
              )}
            </div>

            {upcomingRenewals.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-secondary)] space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[var(--text-muted)]">Next Renewals</span>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('/admin/memberships')}
                    className="text-[var(--accent-primary)] font-medium hover:underline cursor-pointer"
                  >
                    View all
                  </button>
                </div>
                <div className="space-y-1">
                  {upcomingRenewals.slice(0, 3).map((item) => {
                    const expDate = item.expiryDate
                      ? new Date(item.expiryDate).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          timeZone: 'Asia/Kolkata',
                        })
                      : '—';
                    return (
                      <button
                        key={item._id}
                        type="button"
                        onClick={() =>
                          onNavigate?.(
                            item.memberCode ? `/admin/clients?search=${encodeURIComponent(item.memberCode)}` : '/admin/clients'
                          )
                        }
                        className="w-full flex items-center justify-between gap-2 text-xs py-1 px-1.5 -mx-1.5 rounded hover:bg-[var(--bg-hover)] text-left cursor-pointer"
                      >
                        <span className="text-[var(--text-primary)] truncate">{item.memberName}</span>
                        <span className={`text-[11px] mm-tabular shrink-0 ${item.urgency === 'EXPIRED' ? 'text-rose-500' : 'text-amber-500'}`}>
                          {item.urgency === 'EXPIRED' ? `Exp ${expDate}` : `Due ${expDate}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    );
  };

  const renderRow4 = () => {
    if (layoutPrefs.hidden.row4) return null;
    return (
      <section key="row4" aria-label="Membership intelligence and attendance analytics" className={`grid grid-cols-1 lg:grid-cols-2 ${gridGap}`}>
        {/* Membership Intelligence */}
        <div className={`bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg ${sectionPad} flex flex-col justify-between gap-3`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Membership Intelligence</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Account status vs membership status (distinct dimensions)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate?.('/admin/memberships')}
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              Memberships &rarr;
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2.5 py-2">
              <span className="text-[11px] text-[var(--text-muted)] block">Total Profiles</span>
              <span className="font-semibold text-sm text-[var(--text-primary)] mm-tabular">
                {(kpis.totalClients ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2.5 py-2">
              <span className="text-[11px] text-[var(--text-muted)] block">Active Accounts</span>
              <span className="font-semibold text-sm text-[var(--text-primary)] mm-tabular">
                {(kpis.activeProfiles ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2.5 py-2">
              <span className="text-[11px] text-[var(--text-muted)] block">Active Plans</span>
              <span className="font-semibold text-sm text-emerald-500 mm-tabular">
                {(kpis.activeMembers ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2.5 py-2">
              <span className="text-[11px] text-[var(--text-muted)] block">Expired Plans</span>
              <span className="font-semibold text-sm text-amber-500 mm-tabular">
                {(kpis.expiredMemberships ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            {totalMembershipRecords > 0 && <DonutChart items={membershipDistribution} size={116} />}
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 flex-1 w-full text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">No Plan Yet</span>
                <span className="font-semibold text-[var(--text-primary)] mm-tabular">
                  {kpis.membersWithoutMembership ?? '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Frozen</span>
                <span className="font-semibold text-[var(--text-primary)] mm-tabular">
                  {kpis.frozenMemberships ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">New ({data?.period?.label || 'Period'})</span>
                <span className="font-semibold text-[var(--text-primary)] mm-tabular">
                  {kpis.periodNewMembershipsCount ?? kpis.periodRegistrations ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Renewals</span>
                <span className="font-semibold text-[var(--text-primary)] mm-tabular">
                  {kpis.periodRenewalsCount ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Expiring (7d)</span>
                <span className="font-semibold text-amber-500 mm-tabular">
                  {alerts.expiring7DaysCount ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Total Records</span>
                <span className="font-semibold text-[var(--text-primary)] mm-tabular">
                  {totalMembershipRecords.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Attendance Analytics */}
        <div className={`bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg ${sectionPad} flex flex-col justify-between gap-3`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Attendance Analytics</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Live today &amp; last {dailyAttendanceChart.length || 7} days unique visitors
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate?.(ADMIN_ROUTES.ATTENDANCE)}
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              Attendance &rarr;
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2.5 py-2">
              <span className="text-[11px] text-[var(--text-muted)] block">Unique Today</span>
              <span className="font-semibold text-sm text-[var(--text-primary)] mm-tabular">
                {kpis.todayUniqueCheckIns ?? 0}
              </span>
            </div>
            <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2.5 py-2">
              <span className="text-[11px] text-[var(--text-muted)] block">Scan Events</span>
              <span className="font-semibold text-sm text-[var(--text-primary)] mm-tabular">
                {kpis.todayTotalScanEvents ?? kpis.todayCheckInEvents ?? 0}
              </span>
            </div>
            <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2.5 py-2">
              <span className="text-[11px] text-[var(--text-muted)] block">Staff Today</span>
              <span className="font-semibold text-sm text-[var(--text-primary)] mm-tabular">
                {kpis.todayEmployeeCheckIns ?? 0}
              </span>
            </div>
            <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2.5 py-2">
              <span className="text-[11px] text-[var(--text-muted)] block">Occupancy</span>
              <span className="font-semibold text-sm text-[var(--text-primary)] mm-tabular">
                {kpis.currentlyInside !== null && kpis.currentlyInside !== undefined ? kpis.currentlyInside : '—'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className={peakHoursToday.length > 0 ? 'sm:col-span-8' : 'sm:col-span-12'}>
              {dailyAttendanceChart.length === 0 || !hasAttendanceData ? (
                <div className="h-28 flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-primary)] rounded-md">
                  No member check-ins recorded in this period.
                </div>
              ) : (
                <div className="h-28 flex items-end justify-between gap-1.5 pt-4 border-b border-[var(--border-primary)] pb-1">
                  {dailyAttendanceChart.map((day) => {
                    const heightPct = day.count > 0 ? Math.max((day.count / maxAttendance) * 100, 8) : 2;
                    return (
                      <div key={day.date} className="flex-1 flex flex-col items-center gap-1 group relative h-full justify-end">
                        <div className="absolute -top-2 opacity-0 group-hover:opacity-100 transition-opacity text-[10px] font-semibold py-0.5 px-1.5 rounded bg-[var(--bg-tooltip)] text-white pointer-events-none whitespace-nowrap z-10 mm-tabular">
                          {day.dateLabel}: {day.count} unique
                        </div>
                        <div className="w-full max-w-[26px] h-20 rounded-t bg-[var(--chart-track)] flex items-end overflow-hidden">
                          <div
                            className="w-full rounded-t"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: day.count > 0 ? 'var(--accent-solid)' : 'transparent',
                            }}
                          />
                        </div>
                        <span className="text-[10px] text-[var(--text-muted)]">{day.day}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {peakHoursToday.length > 0 && (
              <div className="sm:col-span-4 space-y-1">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">Peak Hours Today</div>
                <div className="space-y-1">
                  {[...peakHoursToday]
                    .sort((a, b) => b.count - a.count)
                    .slice(0, 3)
                    .map((h) => (
                      <div key={h.hour} className="flex items-center gap-2 text-[11px]">
                        <span className="w-7 text-[var(--text-muted)] mm-tabular">{formatHourLabel(h.hour)}</span>
                        <div className="flex-1 h-1.5 rounded-full bg-[var(--chart-track)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${Math.round((h.count / maxPeakHour) * 100)}%` }}
                          />
                        </div>
                        <span className="w-5 text-right font-medium text-[var(--text-primary)] mm-tabular">{h.count}</span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  };

  const renderRow5 = () => {
    if (layoutPrefs.hidden.row5) return null;
    const showActivity = cfgSections.recentActivity !== false;
    const showOps = cfgSections.biometricHealth !== false || cfgSections.staffSummary !== false;
    if (!showActivity && !showOps) return null;

    return (
      <section key="row5" aria-label="Recent activity and gym operations" className={`grid grid-cols-1 lg:grid-cols-12 ${gridGap}`}>
        {/* Recent Activity */}
        {showActivity && (
          <div className={`${showOps ? 'lg:col-span-7' : 'lg:col-span-12'} bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg ${sectionPad}`}>
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Recent Activity</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate?.(ADMIN_ROUTES.ATTENDANCE)}
                className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                View All &rarr;
              </button>
            </div>
            {data?.activities?.length > 0 ? (
              <ul className="divide-y divide-[var(--border-secondary)]">
                {data.activities.slice(0, 7).map((act) => (
                  <li key={act.id} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => act.route && onNavigate?.(act.route)}
                        className="text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] truncate block text-left cursor-pointer"
                      >
                        {act.title}
                      </button>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {act.description} &middot; {act.branchName}
                      </div>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0 mm-tabular">
                      {formatRelativeTime(act.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="py-6 text-center text-xs text-[var(--text-muted)]">No recent gym activity recorded yet.</div>
            )}
          </div>
        )}

        {/* Gym Operations & Quick Actions */}
        {showOps && (
          <div className={`${showActivity ? 'lg:col-span-5' : 'lg:col-span-12'} bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg ${sectionPad} flex flex-col justify-between gap-3`}>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Gym Operations</h3>
                {hasBiometricFeature && bio && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${
                      connectHealth.tone === 'success'
                        ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
                        : connectHealth.tone === 'warning'
                          ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                          : connectHealth.tone === 'danger'
                            ? 'bg-rose-500/10 text-rose-500 border-rose-500/30'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]'
                    }`}
                  >
                    {connectHealth.tone === 'danger' ? <WifiOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
                    <span>Connect: {connectHealth.label}</span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onNavigate?.('/admin/trainers')}
                  className="text-left rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] p-2.5 cursor-pointer"
                >
                  <span className="text-[11px] text-[var(--text-muted)] block">Active Trainers</span>
                  <span className="text-sm font-semibold text-[var(--text-primary)] mm-tabular">{kpis.activeTrainers ?? 0}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate?.(buildAdminUrl(ADMIN_ROUTES.EMPLOYEES, { status: 'ACTIVE' }))}
                  className="text-left rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] p-2.5 cursor-pointer"
                >
                  <span className="text-[11px] text-[var(--text-muted)] block">Active Staff</span>
                  <span className="text-sm font-semibold text-[var(--text-primary)] mm-tabular">{kpis.activeEmployees ?? 0}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate?.('/admin/clients')}
                  className="text-left rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] p-2.5 cursor-pointer"
                >
                  <span className="text-[11px] text-[var(--text-muted)] block">Enquiries</span>
                  <span className="text-sm font-semibold text-[var(--text-primary)] mm-tabular">{kpis.newEnquiries ?? 0}</span>
                </button>
                {hasBiometricFeature && bio && (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('/admin/biometric')}
                      className="text-left rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] p-2.5 cursor-pointer"
                    >
                      <span className="text-[11px] text-[var(--text-muted)] block">Devices Online</span>
                      <span className="text-sm font-semibold text-[var(--text-primary)] mm-tabular">
                        <span className="text-emerald-500">{bio.onlineDevices}</span> / {bio.totalDevices}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate?.(buildAdminUrl(ADMIN_ROUTES.BIOMETRIC, { tab: 'diagnostics', sub: 'health' }))}
                      className="text-left rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] p-2.5 cursor-pointer"
                    >
                      <span className="text-[11px] text-[var(--text-muted)] block">Sync Queue</span>
                      <span className={`text-sm font-semibold mm-tabular ${(bio.failedSyncOperations || 0) > 0 ? 'text-amber-500' : 'text-[var(--text-primary)]'}`}>
                        {bio.pendingSyncOperations ?? 0} / {bio.failedSyncOperations ?? 0}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate?.(buildAdminUrl(ADMIN_ROUTES.BIOMETRIC, { tab: 'diagnostics', sub: 'health' }))}
                      className="text-left rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] p-2.5 cursor-pointer"
                    >
                      <span className="text-[11px] text-[var(--text-muted)] block">Last Sync</span>
                      <span className="text-xs font-medium text-[var(--text-primary)] flex items-center gap-1 mt-0.5">
                        <Clock className="w-3 h-3 text-[var(--text-muted)]" />
                        {formatRelativeTime(bio.lastSyncAt)}
                      </span>
                    </button>
                  </>
                )}
              </div>

              {/* Multi-branch quick comparison when viewing All Branches */}
              {isMultiBranchView && (
                <div className="pt-2 border-t border-[var(--border-secondary)] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-[var(--text-muted)] flex items-center gap-1">
                      <Building2 className="w-3 h-3" /> Branch Performance
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('/admin/branches')}
                      className="text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      Branches
                    </button>
                  </div>
                  <div className="space-y-1">
                    {branchComparison.slice(0, 4).map((b) => (
                      <div key={b.branchId} className="flex items-center justify-between text-xs">
                        <span className="text-[var(--text-primary)] truncate">{b.city || b.name}</span>
                        <span className="text-[var(--text-muted)] mm-tabular">
                          {b.activeCount} active
                          {canViewFinance && b.monthlyRevenue !== null ? ` · ${formatCompactCurrency(b.monthlyRevenue)}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Actions */}
            <div className="pt-2.5 border-t border-[var(--border-secondary)]">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1.5">
                Quick Actions
              </div>
              <div className="flex flex-wrap gap-1.5">
                {canManageClients && (
                  <button
                    type="button"
                    onClick={() => onNavigate?.('/admin/clients?add=1')}
                    className="h-7 px-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" /> Member
                  </button>
                )}
                {canViewFinance && (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('/admin/payments')}
                      className="h-7 px-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Wallet className="w-3 h-3" /> Payment
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('/admin/finance/invoices')}
                      className="h-7 px-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Receipt className="w-3 h-3" /> Invoice
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate?.(ADMIN_ROUTES.EMPLOYEES)}
                  className="h-7 px-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Users className="w-3 h-3" /> Staff
                </button>
                {hasBiometricFeature && (
                  <button
                    type="button"
                    onClick={() => onNavigate?.(ADMIN_ROUTES.BIOMETRIC)}
                    className="h-7 px-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Fingerprint className="w-3 h-3" /> Biometric
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    );
  };

  const sectionRenderers = { row3: renderRow3, row4: renderRow4, row5: renderRow5 };

  return (
    <div className={isCompact ? 'space-y-3.5' : 'space-y-5'}>
      {/* ── ROW 1: COMPACT INTEGRATED HEADER ── */}
      <header className="pb-3 border-b border-[var(--border-primary)] space-y-2.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] leading-tight">
              Business Overview
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
              {todayFormatted} &middot; {selectedBranchLabel}
              {lastUpdated && (
                <span>
                  {' '}
                  &middot; Updated {lastUpdated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 relative">
            <BackgroundRefreshIndicator active={refreshing && Boolean(data)} label="Updating…" />
            {canManageClients && (
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/clients?add=1')}
                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-md text-xs font-semibold bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white transition-colors cursor-pointer"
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
                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-md text-xs font-medium bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-primary)] transition-colors cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                <span>Renew</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setCustomizeOpen((v) => !v)}
              className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-primary)] cursor-pointer transition-colors"
              title="Customize dashboard layout"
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
              className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-primary)] disabled:opacity-60 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>

            {/* Quick Customize Popover */}
            {customizeOpen && (
              <div className="absolute right-0 top-full mt-1.5 z-40 w-72 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] shadow-xl p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--text-primary)]">Customize Layout</span>
                  <button
                    type="button"
                    onClick={() => setCustomizeOpen(false)}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div>
                  <span className="text-[11px] text-[var(--text-muted)] block mb-1">Density</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {['compact', 'comfortable'].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setLayoutPrefs((p) => ({ ...p, density: d }))}
                        className={`h-7 rounded border text-xs font-medium capitalize cursor-pointer ${
                          layoutPrefs.density === d
                            ? 'bg-[var(--accent-solid)] text-white border-[var(--accent-solid)]'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] text-[var(--text-muted)] block">Sections &amp; Order</span>
                  {layoutPrefs.order.map((key, idx) => (
                    <div key={key} className="flex items-center justify-between gap-2 py-1 px-2 rounded bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                      <span className="truncate text-[var(--text-primary)] text-[11px]">{SECTION_LABELS[key]}</span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveSection(key, -1)}
                          className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                          title="Move up"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === layoutPrefs.order.length - 1}
                          onClick={() => moveSection(key, 1)}
                          className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                          title="Move down"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSection(key)}
                          className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                          title={layoutPrefs.hidden[key] ? 'Show section' : 'Hide section'}
                        >
                          {layoutPrefs.hidden[key] ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[var(--border-secondary)]">
                  <button
                    type="button"
                    onClick={() => setLayoutPrefs(DEFAULT_PREFS)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset default
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomizeOpen(false);
                      onNavigate?.(ADMIN_ROUTES.VALUE_CONFIGURATION);
                    }}
                    className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                  >
                    Widget settings &rarr;
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Date Range Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Date range selector">
            {RANGE_OPTIONS.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setRange(btn.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  range === btn.id
                    ? 'bg-[var(--accent-solid)] text-white'
                    : 'bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)]'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
          {range === 'custom' ? (
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Start date"
                className="h-7 px-2 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
              />
              <span className="text-[var(--text-muted)]">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="End date"
                className="h-7 px-2 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
              />
            </div>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">
              Date filter applies to period analytics; active counts &amp; device health are live.
            </span>
          )}
        </div>
      </header>

      {/* Error Banner */}
      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 flex items-center justify-between gap-3 text-xs text-rose-500">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => fetchData({ skipCache: true })}
            className="h-7 px-2.5 rounded border border-rose-500/40 font-medium cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <DashboardSkeleton />
      ) : (
        <ContentReveal className={isCompact ? 'space-y-3.5' : 'space-y-5'}>
          {/* ── ROW 2: UNIFIED 4-KPI PRIMARY STRIP ── */}
          <section
            aria-label="Primary business metrics"
            className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] overflow-hidden"
          >
            {/* 1. Active Memberships */}
            <button
              type="button"
              onClick={() => onNavigate?.(buildAdminUrl(ADMIN_ROUTES.CLIENTS, { membershipStatus: 'ACTIVE' }))}
              className={`text-left ${isCompact ? 'px-4 py-3' : 'px-5 py-4'} hover:bg-[var(--bg-hover)] transition-colors cursor-pointer`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Active Memberships</span>
                <span className="text-[10px] text-[var(--text-muted)]">Live</span>
              </div>
              <div className="text-2xl font-semibold text-emerald-500 mt-1 mm-tabular">
                {(kpis.activeMembers ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 mm-tabular">
                {(kpis.activeProfiles ?? 0).toLocaleString('en-IN')} active profiles &middot; {alerts.expiring7DaysCount ?? 0} expiring in 7d
              </div>
            </button>

            {/* 2. Collections for Selected Period */}
            <button
              type="button"
              onClick={() => onNavigate?.(canViewFinance ? '/admin/payments' : ADMIN_ROUTES.MEMBERSHIPS)}
              className={`text-left ${isCompact ? 'px-4 py-3' : 'px-5 py-4'} hover:bg-[var(--bg-hover)] transition-colors cursor-pointer`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Collections ({data?.period?.label || 'Period'})
                </span>
                <TrendingUp className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              </div>
              <div className="text-2xl font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                {canViewFinance ? formatCurrency(kpis.periodCollections) : '—'}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 mm-tabular">
                {canViewFinance && kpis.collectionsChangePct !== null && kpis.collectionsChangePct !== undefined ? (
                  <span className={kpis.collectionsChangePct >= 0 ? 'text-emerald-500' : 'text-rose-500'}>
                    {kpis.collectionsChangePct >= 0 ? '+' : ''}
                    {kpis.collectionsChangePct}% {data?.period?.prevLabel}
                  </span>
                ) : (
                  <span>{canViewFinance ? 'Paid receipts in period' : 'Finance access restricted'}</span>
                )}
              </div>
            </button>

            {/* 3. Today's Check-ins */}
            <button
              type="button"
              onClick={() => onNavigate?.(buildAdminUrl(ADMIN_ROUTES.ATTENDANCE, { datePreset: 'TODAY', eventType: 'CHECK_IN' }))}
              className={`text-left ${isCompact ? 'px-4 py-3' : 'px-5 py-4'} hover:bg-[var(--bg-hover)] transition-colors cursor-pointer`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Today&apos;s Check-ins</span>
                <CalendarCheck className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              </div>
              <div className="text-2xl font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                {(kpis.todayUniqueCheckIns ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 mm-tabular">
                {kpis.todayTotalScanEvents ?? kpis.todayCheckInEvents ?? 0} scans &middot;{' '}
                {kpis.currentlyInside !== null && kpis.currentlyInside !== undefined
                  ? `${kpis.currentlyInside} inside`
                  : 'Occupancy unavailable'}
              </div>
            </button>

            {/* 4. Outstanding Payments */}
            <button
              type="button"
              onClick={() => onNavigate?.('/admin/finance/invoices')}
              className={`text-left ${isCompact ? 'px-4 py-3' : 'px-5 py-4'} hover:bg-[var(--bg-hover)] transition-colors cursor-pointer`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Outstanding Payments</span>
                <AlertTriangle
                  className={`w-3.5 h-3.5 ${canViewFinance && (kpis.pendingPaymentsTotal || 0) > 0 ? 'text-amber-500' : 'text-[var(--text-muted)]'}`}
                  aria-hidden="true"
                />
              </div>
              <div className={`text-2xl font-semibold mt-1 mm-tabular ${canViewFinance && (kpis.pendingPaymentsTotal || 0) > 0 ? 'text-amber-500' : 'text-[var(--text-primary)]'}`}>
                {canViewFinance ? formatCurrency(kpis.pendingPaymentsTotal) : '—'}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 mm-tabular">
                {canViewFinance
                  ? (kpis.pendingPayments ?? 0) === 0
                    ? 'No unpaid invoices'
                    : `${kpis.pendingPayments} unpaid invoice${kpis.pendingPayments === 1 ? '' : 's'}`
                  : 'Finance access restricted'}
              </div>
            </button>
          </section>

          {/* Extra Configured KPIs */}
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

          {/* Ordered Rows 3, 4, 5 */}
          {layoutPrefs.order.map((key) => sectionRenderers[key]?.())}

          {/* Extra Configured Reminder Lists */}
          {hasExtraRemindersEnabled && (
            <ConfiguredRemindersPanel
              reminderConfig={extraReminderConfig}
              reminderOrder={savedCfg?.reminderOrder || []}
              reminders={configuredSummary?.reminders || {}}
              onNavigate={onNavigate}
              hasFeature={hasFeature}
            />
          )}

          {/* Conditional WhatsApp Summary */}
          {hasWhatsappFeature && whatsappSummary && (whatsappSummary.messagesToday > 0 || whatsappSummary.delivered > 0) && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <MessageCircle className="w-4 h-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">WhatsApp Today</p>
                  <p className="text-[11px] text-[var(--text-muted)]">Messaging delivery summary</p>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-4 text-center text-xs mm-tabular">
                <div><b className="block text-[var(--text-primary)]">{whatsappSummary.messagesToday || 0}</b><span className="text-[var(--text-muted)]">Sent</span></div>
                <div><b className="block text-emerald-500">{whatsappSummary.delivered || 0}</b><span className="text-[var(--text-muted)]">Delivered</span></div>
                <div><b className="block text-[var(--text-primary)]">{whatsappSummary.read || 0}</b><span className="text-[var(--text-muted)]">Read</span></div>
                <div><b className="block text-rose-500">{whatsappSummary.failed || 0}</b><span className="text-[var(--text-muted)]">Failed</span></div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/settings/whatsapp/logs')}
                className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                View Logs
              </button>
            </div>
          )}
        </ContentReveal>
      )}

      {/* ── RENEW MEMBERSHIP SEARCH MODAL (Theme-aware) ── */}
      {isRenewSearchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="renew-search-title"
          onClick={() => setIsRenewSearchOpen(false)}
        >
          <div
            className="bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)] rounded-lg shadow-xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]">
              <div>
                <h3 id="renew-search-title" className="text-sm font-semibold text-[var(--text-primary)]">Renew Membership</h3>
                <p className="text-xs text-[var(--text-muted)]">Search by name, member ID, or mobile number.</p>
              </div>
              <button
                type="button"
                onClick={() => setIsRenewSearchOpen(false)}
                aria-label="Close member search"
                className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 border-b border-[var(--border-secondary)]">
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  placeholder="Search member name, ID, or mobile..."
                  className="w-full h-9 pl-9 pr-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-[var(--bg-secondary)]">
              {memberSearchError ? (
                <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">{memberSearchError}</div>
              ) : memberSearchLoading ? (
                <div className="py-8 text-center text-xs text-[var(--text-muted)]">Searching members...</div>
              ) : memberSearchResults.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-muted)]">No matching members found in the selected branch.</div>
              ) : (
                memberSearchResults.map((c) => {
                  const mem = c.membership;
                  const memStatus = mem?.status || 'NO ACTIVE MEMBERSHIP';
                  const expStr = mem?.expiryDate
                    ? new Date(mem.expiryDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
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
                      className="w-full text-left p-3 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{c.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate">
                          {c.clientId ? `ID: ${c.clientId} · ` : ''}
                          {c.phone || 'No mobile'} · {c.branch?.name || c.branch?.city || 'Branch'}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          Plan: <span className="font-medium text-[var(--text-secondary)]">{mem?.planName || 'None'}</span> · Expiry: {expStr}
                        </div>
                      </div>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shrink-0">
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

      {/* ── AUTHORITATIVE RENEWAL WORKFLOW ── */}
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
