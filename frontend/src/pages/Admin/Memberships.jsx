import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

const VALID_URL_STATUSES = new Set([
  'ACTIVE',
  'EXPIRING_SOON',
  'EXPIRED',
  'FROZEN',
  'PAUSED',
  'UPCOMING',
  'PENDING',
  'CANCELLED',
  'PENDING_PAYMENT',
]);
import {
  Search,
  Plus,
  ClipboardList,
  SlidersHorizontal,
  Columns3,
  LayoutList,
  LayoutGrid,
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  X,
  Eye,
  User,
  RefreshCw,
  ArrowUpCircle,
  Clock,
  ArrowRightLeft,
  Pause,
  Play,
  IndianRupee,
  Bell,
  Ban,
  Fingerprint,
  ArrowUpDown,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Download,
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import { SkeletonTable } from '../../components/UI/LoadingSystem.jsx';
import PortalActionMenu from '../../components/Common/PortalActionMenu.jsx';
import useMediaQuery from '../../hooks/useMediaQuery.js';
import MembershipRenewalModal from '../../components/Admin/MembershipRenewalModal.jsx';
import UpgradeMembershipModal from '../../components/Admin/UpgradeMembershipModal.jsx';
import MembershipDetailsDrawer, {
  extractMemberInfo,
  extractBranchName,
} from '../../components/Admin/MembershipDetailsDrawer.jsx';

const STORAGE_PREFIX = 'gymos_memberships';

const DEFAULT_COLUMNS = [
  { key: 'member', label: 'Member', visible: true, locked: true },
  { key: 'plan', label: 'Membership Plan', visible: true },
  { key: 'branch', label: 'Branch', visible: true },
  { key: 'startDate', label: 'Start Date', visible: true },
  { key: 'expiryDate', label: 'Expiry Date', visible: true },
  { key: 'fee', label: 'Membership Fee', visible: true },
  { key: 'status', label: 'Status', visible: true },
  { key: 'biometric', label: 'Biometric Access', visible: false },
];

function formatReadableDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function formatINR(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '—';
  return `₹${num.toLocaleString('en-IN')}`;
}

function getEffectiveStatus(m) {
  return String(m.effectiveStatus || m.status || 'ACTIVE').toUpperCase();
}

function getStatusBadge(status) {
  const st = String(status || '').toUpperCase();
  switch (st) {
    case 'ACTIVE':
      return { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'EXPIRING_SOON':
      return { label: 'Expiring Soon', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'UPCOMING':
      return { label: 'Upcoming', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'FROZEN':
    case 'PAUSED':
      return { label: 'Frozen', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'EXPIRED':
      return { label: 'Expired', cls: 'bg-red-50 text-red-700 border-red-200' };
    case 'CANCELLED':
      return { label: 'Cancelled', cls: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]' };
    default:
      return { label: st || 'Unknown', cls: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]' };
  }
}

function computeFallbackExpiryLabel(m) {
  if (m.expiryLabel) return m.expiryLabel;
  const st = getEffectiveStatus(m);
  if (st === 'CANCELLED') return 'Cancelled';
  if (st === 'FROZEN' || st === 'PAUSED') return 'Membership frozen';
  if (!m.expiryDate) return '';
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const expStr = new Date(m.expiryDate).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const diffDays = Math.round((new Date(expStr) - new Date(todayStr)) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Expires today';
  if (diffDays === 1) return '1 day remaining';
  if (diffDays > 1) return `${diffDays} days remaining`;
  const ago = Math.abs(diffDays);
  return ago === 1 ? 'Expired 1 day ago' : `Expired ${ago} days ago`;
}

function resolveFeeDisplay(m) {
  const fin = m.financials || {};
  const feeStatus =
    fin.feeStatus ||
    m.feeStatus ||
    (m.isFree ? 'FREE' : m.feeNotRecorded ? 'NOT_RECORDED' : null);

  if (feeStatus === 'FREE' || m.isFree === true || m.planId?.isFree === true) {
    return { kind: 'FREE', main: 'Free', sub: 'No charge', cls: 'text-emerald-700' };
  }

  const rawFee = fin.finalAgreedFee ?? m.finalAmount ?? m.price ?? m.amount;
  const hasExplicitDiscountZero =
    feeStatus === 'DISCOUNTED_ZERO' || (Number(fin.discountAmount ?? m.discountAmount ?? 0) > 0 && Number(rawFee) === 0);

  if (hasExplicitDiscountZero) {
    return { kind: 'DISCOUNTED_ZERO', main: '₹0', sub: '100% discounted', cls: 'text-[var(--text-primary)]' };
  }

  if (
    feeStatus === 'NOT_RECORDED' ||
    m.feeNotRecorded === true ||
    rawFee === null ||
    rawFee === undefined ||
    (!m.financials && Number(rawFee) === 0)
  ) {
    return { kind: 'NOT_RECORDED', main: 'Fee not recorded', sub: 'Legacy / unrecorded', cls: 'text-amber-700' };
  }

  const agreed = Number(rawFee);
  const paid = fin.amountPaid ?? m.paidAmount ?? m.amountPaid;
  const outstanding = fin.outstandingAmount ?? m.outstandingAmount ?? (paid !== undefined && paid !== null ? Math.max(0, agreed - Number(paid)) : null);
  const payStatus =
    fin.paymentStatus ||
    (outstanding !== null
      ? outstanding <= 0 && Number(paid || 0) >= agreed
        ? 'PAID'
        : Number(paid || 0) > 0
          ? 'PARTIAL'
          : 'UNPAID'
      : null);

  let sub = 'Payment status unavailable';
  let subCls = 'text-[var(--text-muted)]';
  if (payStatus === 'PAID') {
    sub = 'Paid in full';
    subCls = 'text-emerald-700';
  } else if (payStatus === 'PARTIAL') {
    sub = `Paid ${formatINR(paid)} • Due ${formatINR(outstanding)}`;
    subCls = 'text-amber-700';
  } else if (payStatus === 'UNPAID' || (outstanding !== null && outstanding > 0)) {
    sub = `Unpaid • Due ${formatINR(outstanding ?? agreed)}`;
    subCls = 'text-red-700';
  }

  return { kind: 'RECORDED', main: formatINR(agreed), sub, cls: 'text-[var(--text-primary)]', subCls, outstanding };
}

function ModalShell({ title, subtitle, onClose, maxWidth = 'max-w-lg', footer, children }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      <div
        className={`bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)] rounded-xl shadow-lg w-full ${maxWidth} max-h-[92vh] flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--border-primary)] flex items-start justify-between gap-3 shrink-0 bg-[var(--bg-card)]">
          <div>
            <h2 className="text-[18px] font-semibold text-[var(--text-primary)] leading-snug">{title}</h2>
            {subtitle && <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 bg-[var(--bg-secondary)]">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-[var(--border-primary)] bg-[var(--bg-card)] flex items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Memberships({ onNavigate }) {
  const navigate = useNavigate();
  const { branches = [], selectedBranch = 'ALL' } = useAdmin();

  const goTo = useCallback(
    (path) => {
      setOpenMenuId(null);
      setShowColumnSettings(false);
      if (typeof onNavigate === 'function') {
        onNavigate(path);
      } else {
        navigate(path);
      }
    },
    [onNavigate, navigate]
  );

  // Data & fetch state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [memberships, setMemberships] = useState([]);
  const [summary, setSummary] = useState({
    totalMemberships: 0,
    activeMemberships: 0,
    expiringSoonMemberships: 0,
    expiredMemberships: 0,
    frozenMemberships: 0,
    upcomingMemberships: 0,
  });
  const [plans, setPlans] = useState([]);
  const [clientsList, setClientsList] = useState([]);

  // Filters, search, sort, pagination
  const [searchParams, setSearchParams] = useSearchParams();
  const urlStatusRaw = String(searchParams.get('status') || '').toUpperCase();
  const initialUrlStatus = VALID_URL_STATUSES.has(urlStatusRaw) ? urlStatusRaw : 'ALL';
  const initialUrlSearch = searchParams.get('search') || '';

  const [searchInput, setSearchInput] = useState(initialUrlSearch);
  const [appliedSearch, setAppliedSearch] = useState(initialUrlSearch);
  const [branchFilter, setBranchFilter] = useState(selectedBranch || 'ALL');
  const [planFilter, setPlanFilter] = useState('ALL');
  const [statusFilter, setStatusFilterState] = useState(initialUrlStatus);
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('ALL');
  const [startDateFrom, setStartDateFrom] = useState('');
  const [startDateTo, setStartDateTo] = useState('');
  const [expiryDateFrom, setExpiryDateFrom] = useState('');
  const [expiryDateTo, setExpiryDateTo] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [sortBy, setSortBy] = useState('expiryDate');
  const [sortOrder, setSortOrder] = useState('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // View preferences
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem(`${STORAGE_PREFIX}_view`) || 'list';
    } catch {
      return 'list';
    }
  });
  const [density, setDensity] = useState(() => {
    try {
      return localStorage.getItem(`${STORAGE_PREFIX}_density`) || 'comfortable';
    } catch {
      return 'comfortable';
    }
  });
  const [columns, setColumns] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}_cols`) || 'null');
      if (Array.isArray(saved) && saved.length > 0) {
        const byKey = new Map(saved.map((c) => [c.key, c]));
        const merged = saved
          .filter((c) => DEFAULT_COLUMNS.some((d) => d.key === c.key))
          .map((c) => ({ ...DEFAULT_COLUMNS.find((d) => d.key === c.key), visible: Boolean(c.visible) }));
        for (const d of DEFAULT_COLUMNS) {
          if (!byKey.has(d.key)) merged.push(d);
        }
        return merged;
      }
    } catch {
      // ignore
    }
    return DEFAULT_COLUMNS;
  });

  // UI controls
  const [showColumnSettings, setShowColumnSettings] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [reminderBusyId, setReminderBusyId] = useState(null);
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [selectedIds, setSelectedIds] = useState([]);
  const [toast, setToast] = useState(null);
  const colMenuRef = useRef(null);
  const fetchSeqRef = useRef(0);
  const abortControllerRef = useRef(null);

  // Modals & Drawers
  const [drawerState, setDrawerState] = useState({ open: false, membership: null, tab: 'overview' });
  const [renewalTarget, setRenewalTarget] = useState(null);
  const [upgradeTarget, setUpgradeTarget] = useState(null);

  // Assign / Change Plan modal
  const [assignModal, setAssignModal] = useState({ open: false, mode: 'ASSIGN', membership: null });
  const [assignForm, setAssignForm] = useState({
    userId: '',
    branchId: '',
    planId: '',
    startDate: new Date().toISOString().slice(0, 10),
    discountType: 'NONE',
    discountValue: '',
    paymentOption: 'PAID_IN_FULL',
    amountPaid: '',
    paymentMethod: 'CASH',
    notes: '',
  });
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState('');
  const assignIdempotencyRef = useRef(null);

  // Extend modal
  const [extendTarget, setExtendTarget] = useState(null);
  const [extendForm, setExtendForm] = useState({
    additionalDays: 7,
    reason: '',
    isComplimentary: true,
    additionalCharge: '',
    paymentMethod: 'CASH',
  });
  const [extendBusy, setExtendBusy] = useState(false);
  const [extendError, setExtendError] = useState('');

  // Freeze / Resume modal
  const [freezeTarget, setFreezeTarget] = useState(null); // { membership, action: 'FREEZE' | 'RESUME' }
  const [freezeReason, setFreezeReason] = useState('');
  const [freezeBusy, setFreezeBusy] = useState(false);
  const [freezeError, setFreezeError] = useState('');

  // Record Payment modal
  const [paymentTarget, setPaymentTarget] = useState(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    paymentMethod: 'CASH',
    paymentDate: new Date().toISOString().slice(0, 10),
    transactionReference: '',
    notes: '',
  });
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const paymentIdempotencyRef = useRef(null);

  // Cancel confirmation modal
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');

  const showToast = useCallback((type, message) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    setBranchFilter(selectedBranch || 'ALL');
    setPage(1);
  }, [selectedBranch]);

  // Sync URL query params -> filter state (supports browser back/forward & deep links)
  useEffect(() => {
    const raw = String(searchParams.get('status') || '').toUpperCase();
    const nextStatus = VALID_URL_STATUSES.has(raw) ? raw : 'ALL';
    setStatusFilterState((prev) => {
      if (prev !== nextStatus) {
        setPage(1);
        return nextStatus;
      }
      return prev;
    });
    const nextSearch = searchParams.get('search') || '';
    if (nextSearch !== appliedSearch) {
      setSearchInput(nextSearch);
      setAppliedSearch(nextSearch);
      setPage(1);
    }
  }, [searchParams]);

  const setStatusFilter = useCallback(
    (nextStatus) => {
      const normalized = VALID_URL_STATUSES.has(nextStatus) ? nextStatus : 'ALL';
      setStatusFilterState(normalized);
      const nextParams = new URLSearchParams(searchParams);
      if (normalized === 'ALL') nextParams.delete('status');
      else nextParams.set('status', normalized);
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setAppliedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_PREFIX}_view`, viewMode);
    } catch {}
  }, [viewMode]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_PREFIX}_density`, density);
    } catch {}
  }, [density]);

  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_PREFIX}_cols`, JSON.stringify(columns));
    } catch {}
  }, [columns]);

  useEffect(() => {
    const closeMenus = () => {
      setOpenMenuId(null);
      setShowColumnSettings(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') closeMenus();
    };
    document.addEventListener('click', closeMenus);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', closeMenus);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    setSelectedIds([]);
  }, [page, pageSize, branchFilter, statusFilter, planFilter]);

  const fetchMemberships = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++fetchSeqRef.current;

    setLoading(true);
    setError('');
    try {
      const res = await adminService.getMemberships(
        {
          page,
          limit: pageSize,
          search: appliedSearch || undefined,
          branchId: branchFilter !== 'ALL' ? branchFilter : undefined,
          planId: planFilter !== 'ALL' ? planFilter : undefined,
          status: statusFilter !== 'ALL' ? statusFilter : undefined,
          paymentStatus: paymentStatusFilter !== 'ALL' ? paymentStatusFilter : undefined,
          startDateFrom: startDateFrom || undefined,
          startDateTo: startDateTo || undefined,
          expiryFrom: expiryDateFrom || undefined,
          expiryTo: expiryDateTo || undefined,
          sortBy,
          sortOrder,
        },
        { signal: controller.signal, skipCache: true }
      );

      if (controller.signal.aborted || seq !== fetchSeqRef.current) return;

      const list = res.memberships || [];
      setMemberships(list);
      setTotalCount(res.total ?? list.length);
      setTotalPages(Math.max(1, res.totalPages || Math.ceil((res.total ?? list.length) / pageSize) || 1));
      if (res.summary) {
        setSummary({
          totalMemberships: res.summary.totalMemberships ?? res.total ?? list.length,
          activeMemberships: res.summary.activeMemberships ?? 0,
          expiringSoonMemberships: res.summary.expiringSoonMemberships ?? 0,
          expiredMemberships: res.summary.expiredMemberships ?? 0,
          frozenMemberships: res.summary.frozenMemberships ?? 0,
          upcomingMemberships: res.summary.upcomingMemberships ?? 0,
        });
      } else {
        setSummary({
          totalMemberships: res.total ?? list.length,
          activeMemberships: null,
          expiringSoonMemberships: null,
          expiredMemberships: null,
          frozenMemberships: null,
          upcomingMemberships: null,
        });
      }
    } catch (err) {
      if (controller.signal.aborted || seq !== fetchSeqRef.current) return;
      setError(err.message || 'Failed to load memberships.');
      setSummary({
        totalMemberships: null,
        activeMemberships: null,
        expiringSoonMemberships: null,
        expiredMemberships: null,
        frozenMemberships: null,
        upcomingMemberships: null,
      });
    } finally {
      if (!controller.signal.aborted && seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [
    page,
    pageSize,
    appliedSearch,
    branchFilter,
    planFilter,
    statusFilter,
    paymentStatusFilter,
    startDateFrom,
    startDateTo,
    expiryDateFrom,
    expiryDateTo,
    sortBy,
    sortOrder,
  ]);

  useEffect(() => {
    fetchMemberships();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchMemberships]);

  // Load plans & clients for filters and assignment
  useEffect(() => {
    let active = true;
    Promise.all([
      adminService.getMembershipPlans({ limit: 100 }).catch(() => ({ plans: [] })),
      adminService.getClients({ limit: 100 }).catch(() => ({ clients: [] })),
    ]).then(([plansRes, clientsRes]) => {
      if (!active) return;
      setPlans(plansRes.plans || []);
      setClientsList(clientsRes.clients || []);
    });
    return () => {
      active = false;
    };
  }, []);

  const hasActiveFilters = Boolean(
    appliedSearch ||
      branchFilter !== 'ALL' ||
      planFilter !== 'ALL' ||
      statusFilter !== 'ALL' ||
      paymentStatusFilter !== 'ALL' ||
      startDateFrom ||
      startDateTo ||
      expiryDateFrom ||
      expiryDateTo
  );

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setBranchFilter('ALL');
    setPlanFilter('ALL');
    setStatusFilter('ALL');
    setPaymentStatusFilter('ALL');
    setStartDateFrom('');
    setStartDateTo('');
    setExpiryDateFrom('');
    setExpiryDateTo('');
    setPage(1);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('status');
    nextParams.delete('search');
    setSearchParams(nextParams, { replace: true });
  };

  const handleSort = (colKey) => {
    if (sortBy === colKey) {
      setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(colKey);
      setSortOrder('asc');
    }
    setPage(1);
  };

  // Column customization
  const visibleColumns = useMemo(() => columns.filter((c) => c.visible || c.locked), [columns]);

  const toggleColumn = (key) => {
    setColumns((prev) => prev.map((c) => (c.key === key && !c.locked ? { ...c, visible: !c.visible } : c)));
  };

  const moveColumn = (idx, dir) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= columns.length) return;
    setColumns((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  // Selection
  const pageIds = useMemo(() => memberships.map((m) => m._id).filter(Boolean), [memberships]);
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));

  const toggleSelectAll = () => {
    if (allOnPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...pageIds])]);
    }
  };

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleExportSelectedCsv = () => {
    const selectedRows = memberships.filter((m) => selectedIds.includes(m._id));
    if (selectedRows.length === 0) return;
    const headers = ['Member Name', 'Member ID', 'Phone', 'Plan', 'Branch', 'Start Date', 'Expiry Date', 'Fee', 'Status'];
    const csvRows = [headers.join(',')];
    selectedRows.forEach((m) => {
      const member = extractMemberInfo(m);
      const fee = resolveFeeDisplay(m);
      const row = [
        `"${(member.name || 'Member unavailable').replace(/"/g, '""')}"`,
        `"${member.clientId || ''}"`,
        `"${member.phone || ''}"`,
        `"${(m.plan?.name || m.planId?.name || m.planName || '').replace(/"/g, '""')}"`,
        `"${extractBranchName(m, branches).replace(/"/g, '""')}"`,
        `"${formatReadableDate(m.startDate)}"`,
        `"${formatReadableDate(m.expiryDate)}"`,
        `"${fee.main}"`,
        `"${getStatusBadge(getEffectiveStatus(m)).label}"`,
      ];
      csvRows.push(row.join(','));
    });
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `memberships-export-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Assign / Change Plan Pricing Calculation
  const selectedAssignPlan = useMemo(
    () => plans.find((p) => String(p._id) === String(assignForm.planId)) || null,
    [plans, assignForm.planId]
  );

  const assignPricing = useMemo(() => {
    if (!selectedAssignPlan) {
      return { basePrice: 0, joiningFee: 0, discountAmount: 0, finalFee: 0, isFree: false };
    }
    const isFree = Boolean(selectedAssignPlan.isFree || selectedAssignPlan.pricingSummary?.pricingStatus === 'FREE');
    if (isFree) {
      return { basePrice: 0, joiningFee: 0, discountAmount: 0, finalFee: 0, isFree: true };
    }
    const bp = selectedAssignPlan.branchPricing?.find(
      (b) => String(b.branchId?._id || b.branchId) === String(assignForm.branchId)
    );
    const basePrice = Number(bp?.finalPrice ?? bp?.basePrice ?? selectedAssignPlan.price ?? 0);
    const joiningFee = Number(bp?.joiningFee ?? 0);
    const gross = basePrice + joiningFee;
    let discountAmount = 0;
    const dVal = Number(assignForm.discountValue || 0);
    if (assignForm.discountType === 'PERCENTAGE' && dVal > 0) {
      discountAmount = Math.round((gross * Math.min(100, dVal)) / 100);
    } else if (assignForm.discountType === 'FIXED' && dVal > 0) {
      discountAmount = Math.min(gross, dVal);
    }
    return {
      basePrice,
      joiningFee,
      discountAmount,
      finalFee: Math.max(0, gross - discountAmount),
      isFree: false,
    };
  }, [selectedAssignPlan, assignForm.branchId, assignForm.discountType, assignForm.discountValue]);

  const openAssignModal = (mode = 'ASSIGN', membership = null) => {
    assignIdempotencyRef.current = `assign-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const memberInfo = membership ? extractMemberInfo(membership) : null;
    const defaultClient = clientsList[0] || {};
    const userId = memberInfo?.id || defaultClient.id || defaultClient._id || '';
    const branchId =
      membership?.branchId?._id ||
      membership?.branchId ||
      defaultClient.branch?._id ||
      defaultClient.branchId ||
      (branchFilter !== 'ALL' ? branchFilter : branches[0]?._id) ||
      '';
    const planId = membership?.planId?._id || membership?.planId || plans[0]?._id || '';
    setAssignForm({
      userId,
      branchId,
      planId,
      startDate: new Date().toISOString().slice(0, 10),
      discountType: 'NONE',
      discountValue: '',
      paymentOption: 'PAID_IN_FULL',
      amountPaid: '',
      paymentMethod: 'CASH',
      notes: '',
    });
    setAssignError('');
    setAssignModal({ open: true, mode, membership });
  };

  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (assignBusy) return;
    if (!assignForm.userId || !assignForm.planId || !assignForm.branchId) {
      setAssignError('Please select a member, branch, and membership plan.');
      return;
    }
    setAssignBusy(true);
    setAssignError('');
    try {
      const paid = assignPricing.isFree
        ? 0
        : assignForm.paymentOption === 'PAID_IN_FULL'
        ? assignPricing.finalFee
        : assignForm.paymentOption === 'UNPAID'
        ? 0
        : Number(assignForm.amountPaid || 0);

      await adminService.createClientMembership(
        {
          userId: assignForm.userId,
          branchId: assignForm.branchId,
          planId: assignForm.planId,
          planName: selectedAssignPlan?.name,
          durationDays: selectedAssignPlan?.durationDays || 30,
          amount: assignPricing.finalFee,
          isFree: assignPricing.isFree,
          discountType: assignForm.discountType,
          discountValue: Number(assignForm.discountValue || 0),
          amountPaid: paid,
          paymentMethod: assignForm.paymentMethod,
          startDate: assignForm.startDate,
          notes: assignForm.notes.trim(),
          replaceMembershipId: assignModal.mode === 'CHANGE_PLAN' ? assignModal.membership?._id : undefined,
        },
        assignIdempotencyRef.current
      );
      setAssignModal({ open: false, mode: 'ASSIGN', membership: null });
      showToast(
        'success',
        assignModal.mode === 'CHANGE_PLAN'
          ? 'Membership plan updated successfully.'
          : 'Membership assigned successfully.'
      );
      fetchMemberships();
    } catch (err) {
      setAssignError(err.message || 'Failed to save membership.');
    } finally {
      setAssignBusy(false);
    }
  };

  // Extend Membership
  const openExtendModal = (m) => {
    setExtendTarget(m);
    setExtendForm({
      additionalDays: 7,
      reason: '',
      isComplimentary: true,
      additionalCharge: '',
      paymentMethod: 'CASH',
    });
    setExtendError('');
  };

  const handleExtendSubmit = async (e) => {
    e.preventDefault();
    if (!extendTarget || extendBusy) return;
    const days = Number(extendForm.additionalDays);
    if (!Number.isFinite(days) || days < 1) {
      setExtendError('Enter at least 1 additional day.');
      return;
    }
    setExtendBusy(true);
    setExtendError('');
    try {
      await adminService.extendMembership(extendTarget._id, {
        additionalDays: days,
        reason: extendForm.reason.trim() || 'Membership extension',
        additionalCharge: extendForm.isComplimentary ? 0 : Number(extendForm.additionalCharge || 0),
        paymentMethod: extendForm.paymentMethod,
      });
      setExtendTarget(null);
      showToast('success', `Membership extended by ${days} day(s).`);
      fetchMemberships();
    } catch (err) {
      setExtendError(err.message || 'Failed to extend membership.');
    } finally {
      setExtendBusy(false);
    }
  };

  // Freeze / Resume
  const openFreezeModal = (m, action) => {
    setFreezeTarget({ membership: m, action });
    setFreezeReason('');
    setFreezeError('');
  };

  const handleFreezeSubmit = async (e) => {
    e.preventDefault();
    if (!freezeTarget || freezeBusy) return;
    setFreezeBusy(true);
    setFreezeError('');
    try {
      if (freezeTarget.action === 'FREEZE') {
        await adminService.freezeMembership(freezeTarget.membership._id, {
          reason: freezeReason.trim() || 'Member requested freeze',
        });
        showToast('success', 'Membership frozen. Biometric access updated.');
      } else {
        await adminService.resumeMembership(freezeTarget.membership._id, {
          reason: freezeReason.trim() || 'Membership resumed',
        });
        showToast('success', 'Membership resumed. Biometric access restored.');
      }
      setFreezeTarget(null);
      fetchMemberships();
    } catch (err) {
      setFreezeError(err.message || 'Failed to update freeze status.');
    } finally {
      setFreezeBusy(false);
    }
  };

  // Record Payment
  const openRecordPaymentModal = (m) => {
    paymentIdempotencyRef.current = `pay-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const fee = resolveFeeDisplay(m);
    setPaymentTarget(m);
    setPaymentForm({
      amount: fee.outstanding > 0 ? String(fee.outstanding) : '',
      paymentMethod: 'CASH',
      paymentDate: new Date().toISOString().slice(0, 10),
      transactionReference: '',
      notes: '',
    });
    setPaymentError('');
  };

  const handleRecordPaymentSubmit = async (e) => {
    e.preventDefault();
    if (!paymentTarget || paymentBusy) return;
    const amt = Number(paymentForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPaymentError('Enter a valid payment amount greater than ₹0.');
      return;
    }
    const targetFee = resolveFeeDisplay(paymentTarget);
    if (
      targetFee.kind === 'RECORDED' &&
      targetFee.outstanding !== null &&
      targetFee.outstanding !== undefined &&
      amt > targetFee.outstanding
    ) {
      setPaymentError(`Amount cannot exceed the outstanding balance of ${formatINR(targetFee.outstanding)}.`);
      return;
    }
    setPaymentBusy(true);
    setPaymentError('');
    try {
      await adminService.recordMembershipPayment(
        paymentTarget._id,
        {
          amount: amt,
          paymentMethod: paymentForm.paymentMethod,
          paymentDate: paymentForm.paymentDate,
          transactionReference: paymentForm.transactionReference.trim(),
          notes: paymentForm.notes.trim(),
        },
        paymentIdempotencyRef.current
      );
      setPaymentTarget(null);
      showToast('success', `Payment of ${formatINR(amt)} recorded.`);
      fetchMemberships();
    } catch (err) {
      setPaymentError(err.message || 'Failed to record payment.');
    } finally {
      setPaymentBusy(false);
    }
  };

  // Send Renewal Reminder
  const handleSendReminder = async (m) => {
    if (!m?._id || reminderBusyId === m._id) return;
    setReminderBusyId(m._id);
    try {
      await adminService.sendMembershipReminder(m._id, {});
      showToast('success', 'Renewal reminder sent to member.');
    } catch (err) {
      showToast('error', err.message || 'Failed to send renewal reminder.');
    } finally {
      setReminderBusyId(null);
    }
  };

  // Cancel Membership
  const handleCancelSubmit = async (e) => {
    e.preventDefault();
    if (!cancelTarget || cancelBusy) return;
    setCancelBusy(true);
    setCancelError('');
    try {
      await adminService.updateClientMembershipStatus(cancelTarget._id, {
        action: 'CANCEL',
        status: 'CANCELLED',
        reason: cancelReason.trim() || 'Cancelled by admin',
      });
      setCancelTarget(null);
      showToast('success', 'Membership cancelled.');
      fetchMemberships();
    } catch (err) {
      setCancelError(err.message || 'Failed to cancel membership.');
    } finally {
      setCancelBusy(false);
    }
  };

  const handleOpenMemberProfile = (m) => {
    const member = extractMemberInfo(m);
    if (member.id) {
      goTo(`/admin/clients?memberId=${encodeURIComponent(member.id)}`);
    } else if (member.clientId) {
      goTo(`/admin/clients?search=${encodeURIComponent(member.clientId)}`);
    } else {
      goTo('/admin/clients');
    }
  };

  const summaryItems = [
    { key: 'ALL', label: 'Total Memberships', value: summary.totalMemberships, cls: 'text-[var(--text-primary)]' },
    { key: 'ACTIVE', label: 'Active Memberships', value: summary.activeMemberships, cls: 'text-emerald-700' },
    { key: 'EXPIRING_SOON', label: 'Expiring Soon', value: summary.expiringSoonMemberships, cls: 'text-amber-700' },
    { key: 'EXPIRED', label: 'Expired Memberships', value: summary.expiredMemberships, cls: 'text-red-700' },
    { key: 'FROZEN', label: 'Frozen Memberships', value: summary.frozenMemberships, cls: 'text-sky-700' },
  ];

  const quickPills = [
    { key: 'ALL', label: 'All' },
    { key: 'ACTIVE', label: 'Active' },
    { key: 'EXPIRING_SOON', label: 'Expiring Soon' },
    { key: 'EXPIRED', label: 'Expired' },
    { key: 'FROZEN', label: 'Frozen' },
    { key: 'UPCOMING', label: 'Upcoming' },
  ];

  const cellPad = density === 'compact' ? 'py-2.5 px-4' : 'py-3.5 px-4';
  const startRow = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(page * pageSize, totalCount);

  const renderActionMenu = (m) => {
    const isOpen = openMenuId === m._id;
    const st = getEffectiveStatus(m);
    const isFrozen = st === 'FROZEN' || st === 'PAUSED';
    const isCancelled = st === 'CANCELLED';
    const isExpiringOrExpired = st === 'EXPIRED' || st === 'EXPIRING_SOON';
    const fee = resolveFeeDisplay(m);
    const isFreeOrZero = fee.kind === 'FREE' || fee.kind === 'DISCOUNTED_ZERO';
    const isPaidInFull = fee.kind === 'RECORDED' && fee.outstanding !== null && fee.outstanding !== undefined && fee.outstanding <= 0;
    const paymentDisabledReason = isFreeOrZero
      ? 'Free / ₹0 plan — no payment due'
      : isPaidInFull
        ? 'Paid in full — no balance due'
        : null;
    const isSendingReminder = reminderBusyId === m._id;

    return (
      <div className="inline-flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
        {isExpiringOrExpired && !isCancelled && (
          <button
            type="button"
            onClick={() => setRenewalTarget(m)}
            className="px-2.5 py-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            Renew
          </button>
        )}

        <PortalActionMenu
          open={isOpen}
          onOpenChange={(nextOpen) => {
            if (nextOpen) setShowColumnSettings(false);
            setOpenMenuId(nextOpen ? m._id : null);
          }}
          menuWidth={248}
          ariaLabel="Membership actions"
          trigger={
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              onClick={() => {
                setShowColumnSettings(false);
                setOpenMenuId(isOpen ? null : m._id);
              }}
              aria-label="Membership actions"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          }
        >
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  setDrawerState({ open: true, membership: m, tab: 'overview' });
                }}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Eye className="w-4 h-4 text-slate-400" />
                View Membership
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  handleOpenMemberProfile(m);
                }}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <User className="w-4 h-4 text-slate-400" />
                View Member Profile
              </button>
              {!isCancelled && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      setRenewalTarget(m);
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4 text-slate-400" />
                    Renew Membership
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      setUpgradeTarget(m);
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <ArrowUpCircle className="w-4 h-4 text-slate-400" />
                    Upgrade Membership
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      openExtendModal(m);
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Clock className="w-4 h-4 text-slate-400" />
                    Extend Membership
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      openAssignModal('CHANGE_PLAN', m);
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <ArrowRightLeft className="w-4 h-4 text-slate-400" />
                    Change Membership Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      openFreezeModal(m, isFrozen ? 'RESUME' : 'FREEZE');
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {isFrozen ? (
                      <Play className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Pause className="w-4 h-4 text-slate-400" />
                    )}
                    {isFrozen ? 'Resume Membership' : 'Freeze Membership'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(paymentDisabledReason)}
                    title={paymentDisabledReason || 'Record payment against this membership'}
                    onClick={() => {
                      if (paymentDisabledReason) return;
                      setOpenMenuId(null);
                      openRecordPaymentModal(m);
                    }}
                    className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-left ${
                      paymentDisabledReason
                        ? 'text-slate-400 cursor-not-allowed opacity-75'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer'
                    }`}
                  >
                    <IndianRupee className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block">Record Payment</span>
                      {paymentDisabledReason && (
                        <span className="block text-[11px] font-normal text-slate-400 leading-tight">
                          {paymentDisabledReason}
                        </span>
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isSendingReminder}
                    onClick={() => {
                      setOpenMenuId(null);
                      handleSendReminder(m);
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
                  >
                    <Bell className="w-4 h-4 text-slate-400" />
                    {isSendingReminder ? 'Sending Reminder...' : 'Send Renewal Reminder'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  setDrawerState({ open: true, membership: m, tab: 'biometric' });
                }}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap"
              >
                <Fingerprint className="w-4 h-4 text-slate-400 shrink-0" />
                View Biometric Access Status
              </button>
              {!isCancelled && (
                <>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      setCancelTarget(m);
                      setCancelReason('');
                      setCancelError('');
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Ban className="w-4 h-4 text-red-500" />
                    Cancel Membership
                  </button>
                </>
              )}
        </PortalActionMenu>
      </div>
    );
  };

  const renderCell = (colKey, m) => {
    const member = extractMemberInfo(m);
    const memberName = member.name || 'Member unavailable';
    const unifiedId = member.clientId;
    const photoUrl = member.photoUrl;
    const branchName = extractBranchName(m, branches);
    const planName = m.plan?.name || m.planId?.name || m.planName || '—';
    const statusBadge = getStatusBadge(getEffectiveStatus(m));
    const fee = resolveFeeDisplay(m);
    const expiryLabel = computeFallbackExpiryLabel(m);
    const bio = m.biometricSummary || m.biometricAccess || {};

    switch (colKey) {
      case 'member':
        return (
          <div className="flex items-center gap-3 min-w-[210px]">
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={memberName}
                className="w-9 h-9 rounded-full object-cover border border-[var(--border-primary)] shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-[#D62E1F] font-semibold text-sm shrink-0">
                {member.name ? member.name.trim()[0]?.toUpperCase() : '?'}
              </div>
            )}
            <div className="min-w-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenMemberProfile(m);
                }}
                className={`text-[15px] font-semibold leading-snug truncate block text-left cursor-pointer ${
                  member.hasValidClient ? 'text-[var(--text-primary)] hover:text-[#D62E1F]' : 'text-[var(--text-muted)]'
                }`}
              >
                {memberName}
              </button>
              <div className="text-[13px] text-[var(--text-muted)] leading-tight truncate">
                {unifiedId ? `ID: ${unifiedId}` : 'Member ID unavailable'}
                {member.phone ? ` • ${member.phone}` : ''}
              </div>
            </div>
          </div>
        );
      case 'plan':
        return (
          <span className="text-[14px] font-medium text-[var(--text-primary)] block max-w-[200px] truncate" title={planName}>
            {planName}
          </span>
        );
      case 'branch':
        return <span className="text-[14px] text-[var(--text-secondary)] whitespace-nowrap">{branchName}</span>;
      case 'startDate':
        return <span className="text-[14px] text-[var(--text-secondary)] whitespace-nowrap">{formatReadableDate(m.startDate)}</span>;
      case 'expiryDate':
        return (
          <div className="whitespace-nowrap">
            <div className="text-[14px] font-medium text-[var(--text-primary)]">{formatReadableDate(m.expiryDate)}</div>
            {expiryLabel && <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{expiryLabel}</div>}
          </div>
        );
      case 'fee':
        return (
          <div className="whitespace-nowrap">
            <div className={`text-[16px] font-semibold leading-tight ${fee.cls}`}>{fee.main}</div>
            <div className={`text-[12px] mt-0.5 ${fee.subCls || 'text-[var(--text-muted)]'}`}>{fee.sub}</div>
          </div>
        );
      case 'status':
        return (
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border whitespace-nowrap ${statusBadge.cls}`}>
            {statusBadge.label}
          </span>
        );
      case 'biometric':
        return (
          <span className="text-[13px] text-[var(--text-secondary)] whitespace-nowrap">
            {bio.eligibility === 'ELIGIBLE'
              ? 'Eligible'
              : bio.eligibility === 'FROZEN'
              ? 'Frozen'
              : bio.eligibility === 'RESTRICTED'
              ? 'Restricted'
              : 'Not Enrolled'}
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div
      className="bg-[var(--bg-card)] text-[var(--text-primary)] rounded-xl border border-[var(--border-primary)] shadow-sm overflow-hidden min-w-0"
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-[14px] font-medium ${
            toast.type === 'error'
              ? 'bg-red-50 text-red-800 border-red-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <XCircle className="w-4 h-4 text-red-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="ml-1 text-slate-400 hover:text-[var(--text-secondary)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Page Header */}
      <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[var(--border-primary)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="text-[26px] sm:text-[28px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">
                Memberships
              </h1>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[13px] font-medium bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                {summary.totalMemberships === null ? '—' : `${summary.totalMemberships} total`}
              </span>
            </div>
            <p className="mt-1 text-[14px] text-[var(--text-secondary)] leading-relaxed">
              Manage member memberships, renewals, expirations, and gym access.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => goTo('/admin/membership-plans')}
              className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-[14px] font-medium transition-colors cursor-pointer"
            >
              <ClipboardList className="w-4 h-4 text-[var(--text-muted)]" />
              Membership Plans
            </button>
            <button
              type="button"
              onClick={() => openAssignModal('ASSIGN')}
              className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Assign Membership
            </button>
          </div>
        </div>

        {/* 2. Compact Clickable Summary Strip */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-5 border border-[var(--border-primary)] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] bg-[var(--bg-secondary)] overflow-hidden">
          {summaryItems.map((item) => {
            const active = statusFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setStatusFilter(item.key);
                  setPage(1);
                }}
                className={`px-4 py-3 text-left transition-colors cursor-pointer ${
                  active ? 'bg-[var(--bg-card)] ring-1 ring-inset ring-[#D62E1F]' : 'hover:bg-[var(--bg-card)]'
                }`}
              >
                <div className="text-[13px] font-medium text-[var(--text-muted)]">{item.label}</div>
                <div className={`mt-0.5 text-[26px] font-semibold leading-tight ${item.cls}`}>
                  {loading && item.value === 0
                    ? '—'
                    : item.value === null || item.value === undefined
                    ? '—'
                    : item.value}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Toolbar */}
      <div className="px-5 sm:px-6 py-3.5 bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search member, ID, phone, ref, or plan..."
                aria-label="Search memberships"
                className="w-full min-h-[38px] pl-9 pr-8 py-1.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 focus:border-[#D62E1F]"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[var(--text-secondary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => {
                setBranchFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[38px] px-3 py-1.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-secondary)] focus:outline-none focus:border-[#D62E1F] cursor-pointer"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name || b.city}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by membership plan"
              value={planFilter}
              onChange={(e) => {
                setPlanFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[38px] px-3 py-1.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-secondary)] focus:outline-none focus:border-[#D62E1F] cursor-pointer"
            >
              <option value="ALL">All Membership Plans</option>
              {plans.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAdvancedFilters((v) => !v)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium border cursor-pointer ${
                showAdvancedFilters
                  ? 'bg-[var(--bg-elevated)] border-slate-400 text-[var(--text-primary)]'
                  : 'bg-[var(--bg-card)] border-[var(--border-primary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters
            </button>

            <div className="relative" ref={colMenuRef} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  setShowColumnSettings((v) => !v);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Columns3 className="w-3.5 h-3.5" />
                Columns
              </button>
              {showColumnSettings && (
                <div className="absolute right-0 top-full mt-1.5 z-40 w-64 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl shadow-lg p-3 space-y-2">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <span className="text-[13px] font-semibold text-[var(--text-primary)]">Customize Columns</span>
                    <button
                      type="button"
                      onClick={() => setColumns(DEFAULT_COLUMNS)}
                      className="text-[12px] font-medium text-[#D62E1F] hover:underline cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-1">
                    {columns.map((col, idx) => (
                      <div key={col.key} className="flex items-center justify-between gap-2 py-1 px-1 rounded hover:bg-[var(--bg-hover)]">
                        <label className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)] cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={col.visible || col.locked}
                            disabled={col.locked}
                            onChange={() => toggleColumn(col.key)}
                            className="w-4 h-4 accent-[#D62E1F] rounded"
                          />
                          <span>{col.label}</span>
                        </label>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveColumn(idx, -1)}
                            className="p-1 text-slate-400 hover:text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer"
                            aria-label={`Move ${col.label} up`}
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === columns.length - 1}
                            onClick={() => moveColumn(idx, 1)}
                            className="p-1 text-slate-400 hover:text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer"
                            aria-label={`Move ${col.label} down`}
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {viewMode === 'list' && (
              <button
                type="button"
                onClick={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}
                className="min-h-[38px] hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                {density === 'comfortable' ? 'Comfortable' : 'Compact'}
              </button>
            )}

            <div className="inline-flex rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
              <button
                type="button"
                aria-label="List view"
                onClick={() => setViewMode('list')}
                className={`min-h-[36px] px-2.5 flex items-center justify-center cursor-pointer ${
                  viewMode === 'list' ? 'bg-[var(--bg-elevated)] text-[#D62E1F]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutList className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Grid view"
                onClick={() => setViewMode('grid')}
                className={`min-h-[36px] px-2.5 flex items-center justify-center border-l border-[var(--border-primary)] cursor-pointer ${
                  viewMode === 'grid' ? 'bg-[var(--bg-elevated)] text-[#D62E1F]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Quick Status Pills + Clear Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {quickPills.map((p) => {
              const active = statusFilter === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setStatusFilter(p.key);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-md text-[13px] font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D62E1F] text-white border-[#D62E1F]'
                      : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#D62E1F] hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear Filters
            </button>
          )}
        </div>

        {/* Advanced Filters */}
        {showAdvancedFilters && (
          <div className="p-4 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-[13px]">
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Payment Status</label>
              <select
                value={paymentStatusFilter}
                onChange={(e) => {
                  setPaymentStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
              >
                <option value="ALL">All Payment Statuses</option>
                <option value="PAID">Paid</option>
                <option value="PARTIAL">Partially Paid</option>
                <option value="UNPAID">Unpaid</option>
                <option value="FREE">Free</option>
                <option value="NOT_RECORDED">Fee Not Recorded</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Start Date From</label>
              <input
                type="date"
                value={startDateFrom}
                onChange={(e) => {
                  setStartDateFrom(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Start Date To</label>
              <input
                type="date"
                value={startDateTo}
                onChange={(e) => {
                  setStartDateTo(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Expiry From</label>
              <input
                type="date"
                value={expiryDateFrom}
                onChange={(e) => {
                  setExpiryDateFrom(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Expiry To</label>
              <input
                type="date"
                value={expiryDateTo}
                onChange={(e) => {
                  setExpiryDateTo(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Contextual Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="mx-5 sm:mx-6 mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-[13px]">
          <div className="flex items-center gap-3">
            <span className="font-semibold">{selectedIds.length} membership(s) selected</span>
            <button type="button" onClick={() => setSelectedIds([])} className="text-slate-300 hover:text-white underline cursor-pointer">
              Clear selection
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportSelectedCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 font-medium cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Selected
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="p-5 sm:p-6">
        {error ? (
          <div className="p-5 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 text-[14px] text-red-800">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={fetchMemberships}
              className="px-3.5 py-2 rounded-lg bg-[var(--bg-card)] border border-red-200 text-red-700 text-[13px] font-medium hover:bg-red-100 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : loading && memberships.length === 0 ? (
          <SkeletonTable
            rows={8}
            headers={['Member', 'Plan', 'Branch', 'Start Date', 'Expiry Date', 'Status']}
            className="border-0 rounded-none"
          />
        ) : memberships.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <div className="text-[16px] font-semibold text-[var(--text-primary)]">No memberships found</div>
            <p className="text-[14px] text-[var(--text-muted)] max-w-md mx-auto">
              {hasActiveFilters
                ? 'Try adjusting your search or clearing active filters to see all memberships.'
                : 'Assign a membership plan to a member to get started.'}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={handleClearFilters}
                className="px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[14px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Clear Filters
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAssignModal('ASSIGN')}
                className="px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold cursor-pointer"
              >
                Assign Membership
              </button>
            )}
          </div>
        ) : (
          <>
            {isDesktop ? (
              viewMode === 'list' ? (
                <div className="border border-[var(--border-primary)] rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-secondary)] border-b border-[var(--border-primary)]">
                    <tr>
                      <th className="py-3 px-4 w-10">
                        <input
                          type="checkbox"
                          checked={allOnPageSelected}
                          onChange={toggleSelectAll}
                          aria-label="Select all memberships on page"
                          className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer"
                        />
                      </th>
                      {visibleColumns.map((col) => {
                        const sortable = ['member', 'plan', 'startDate', 'expiryDate', 'fee', 'status'].includes(col.key);
                        return (
                          <th
                            key={col.key}
                            className="py-3 px-4 text-[13px] font-semibold text-[var(--text-secondary)] whitespace-nowrap"
                          >
                            {sortable ? (
                              <button
                                type="button"
                                onClick={() => handleSort(col.key)}
                                className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                {col.label}
                                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                              </button>
                            ) : (
                              col.label
                            )}
                          </th>
                        );
                      })}
                      <th className="py-3 px-4 text-[13px] font-semibold text-[var(--text-secondary)] text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-secondary)] bg-[var(--bg-card)]">
                    {memberships.map((m) => (
                      <tr
                        key={m._id}
                        onClick={() => setDrawerState({ open: true, membership: m, tab: 'overview' })}
                        className="hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        <td className={cellPad} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(m._id)}
                            onChange={() => toggleSelectOne(m._id)}
                            aria-label="Select membership"
                            className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer"
                          />
                        </td>
                        {visibleColumns.map((col) => (
                          <td key={col.key} className={cellPad}>
                            {renderCell(col.key, m)}
                          </td>
                        ))}
                        <td className={`${cellPad} text-right`}>{renderActionMenu(m)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                {memberships.map((m) => {
                  const fee = resolveFeeDisplay(m);
                  const st = getStatusBadge(getEffectiveStatus(m));
                  const branchDisplay = extractBranchName(m, branches);
                  return (
                    <div
                      key={m._id}
                      onClick={() => setDrawerState({ open: true, membership: m, tab: 'overview' })}
                      className="border border-[var(--border-primary)] rounded-xl p-4 bg-[var(--bg-card)] hover:border-[var(--border-primary)] transition-colors space-y-3 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        {renderCell('member', m)}
                        {renderActionMenu(m)}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div>
                          <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                            {m.plan?.name || m.planId?.name || m.planName || '—'}
                          </div>
                          <div className="text-[12px] text-[var(--text-muted)]">
                            {branchDisplay}
                          </div>
                        </div>
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${st.cls}`}>
                          {st.label}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[13px]">
                        <div>
                          <div className="text-[12px] text-[var(--text-muted)]">Start</div>
                          <div className="font-medium text-[var(--text-primary)]">{formatReadableDate(m.startDate)}</div>
                        </div>
                        <div>
                          <div className="text-[12px] text-[var(--text-muted)]">Expiry</div>
                          <div className="font-medium text-[var(--text-primary)]">{formatReadableDate(m.expiryDate)}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{computeFallbackExpiryLabel(m)}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-[12px] text-[var(--text-muted)]">Fee</div>
                          <div className={`text-[15px] font-semibold ${fee.cls}`}>{fee.main}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
            ) : (
            <div className="space-y-3">
              {memberships.map((m) => {
                const fee = resolveFeeDisplay(m);
                const st = getStatusBadge(getEffectiveStatus(m));
                return (
                  <div
                    key={m._id}
                    onClick={() => setDrawerState({ open: true, membership: m, tab: 'overview' })}
                    className="border border-[var(--border-primary)] rounded-xl p-4 bg-[var(--bg-card)] space-y-3 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      {renderCell('member', m)}
                      {renderActionMenu(m)}
                    </div>
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {m.plan?.name || m.planId?.name || m.planName || '—'}
                      </span>
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${st.cls}`}>
                        {st.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[13px] text-[var(--text-secondary)] pt-2 border-t border-slate-100">
                      <div>
                        <div>Exp: {formatReadableDate(m.expiryDate)}</div>
                        <div className="text-[12px] text-[var(--text-muted)]">{computeFallbackExpiryLabel(m)}</div>
                      </div>
                      <div className="text-right">
                        <div className={`text-[15px] font-semibold ${fee.cls}`}>{fee.main}</div>
                        <div className={`text-[11px] ${fee.subCls || 'text-[var(--text-muted)]'}`}>{fee.sub}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            )}

            {/* Pagination */}
            <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-[var(--border-primary)] text-[13px] text-[var(--text-secondary)]">
              <div className="flex items-center gap-3">
                <span>
                  Showing <strong className="text-[var(--text-primary)]">{startRow}</strong>–<strong className="text-[var(--text-primary)]">{endRow}</strong> of{' '}
                  <strong className="text-[var(--text-primary)]">{totalCount}</strong>
                </span>
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="px-2.5 py-1 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-secondary)] cursor-pointer"
                >
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Prev
                </button>
                <span className="px-3 font-medium text-[var(--text-primary)]">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Details Drawer */}
      <MembershipDetailsDrawer
        isOpen={drawerState.open}
        membershipId={drawerState.membership?._id}
        initialMembership={drawerState.membership}
        branches={branches}
        initialTab={drawerState.tab}
        onClose={() => setDrawerState({ open: false, membership: null, tab: 'overview' })}
        onViewMemberProfile={handleOpenMemberProfile}
        onRenew={(m) => {
          setDrawerState({ open: false, membership: null, tab: 'overview' });
          setRenewalTarget(m);
        }}
        onExtend={(m) => {
          setDrawerState({ open: false, membership: null, tab: 'overview' });
          openExtendModal(m);
        }}
        onFreeze={(m) => {
          setDrawerState({ open: false, membership: null, tab: 'overview' });
          openFreezeModal(m, 'FREEZE');
        }}
        onResume={(m) => {
          setDrawerState({ open: false, membership: null, tab: 'overview' });
          openFreezeModal(m, 'RESUME');
        }}
        onRecordPayment={(m) => {
          setDrawerState({ open: false, membership: null, tab: 'overview' });
          openRecordPaymentModal(m);
        }}
        onSendReminder={handleSendReminder}
        onCancel={(m) => {
          setDrawerState({ open: false, membership: null, tab: 'overview' });
          setCancelTarget(m);
        }}
      />

      {/* Renewal Modal */}
      {renewalTarget && (
        <MembershipRenewalModal
          isOpen={Boolean(renewalTarget)}
          onClose={() => setRenewalTarget(null)}
          membershipId={renewalTarget._id}
          clientProfileId={renewalTarget.clientProfileId?._id || renewalTarget.clientProfileId}
          userId={renewalTarget.userId?._id || renewalTarget.userId}
          onNavigate={goTo}
          onSuccess={() => {
            showToast('success', 'Membership renewed successfully.');
            fetchMemberships();
          }}
        />
      )}

      {/* Assign / Change Plan Modal */}
      {assignModal.open && (
        <ModalShell
          title={assignModal.mode === 'CHANGE_PLAN' ? 'Change Membership Plan' : 'Assign Membership'}
          subtitle="Select member, branch, plan, start date, and payment details."
          onClose={() => setAssignModal({ open: false, mode: 'ASSIGN', membership: null })}
          maxWidth="max-w-xl"
          footer={
            <>
              <button
                type="button"
                onClick={() => setAssignModal({ open: false, mode: 'ASSIGN', membership: null })}
                className="min-h-[40px] px-4 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[14px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="assign-membership-form"
                disabled={assignBusy}
                className="min-h-[40px] px-5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {assignBusy ? 'Saving...' : assignModal.mode === 'CHANGE_PLAN' ? 'Save Plan Change' : 'Assign Membership'}
              </button>
            </>
          }
        >
          <form id="assign-membership-form" onSubmit={handleAssignSubmit} className="space-y-4">
            {assignError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[13px] text-red-700">{assignError}</div>
            )}

            <div>
              <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Member</label>
              <select
                value={assignForm.userId}
                disabled={assignModal.mode === 'CHANGE_PLAN'}
                onChange={(e) => setAssignForm((f) => ({ ...f, userId: e.target.value }))}
                className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
              >
                <option value="">Select a member...</option>
                {assignModal.mode === 'CHANGE_PLAN' &&
                  assignForm.userId &&
                  !clientsList.some((c) => String(c.id || c._id) === String(assignForm.userId)) && (
                    <option value={assignForm.userId}>
                      {extractMemberInfo(assignModal.membership).name || 'Selected Member'}
                      {extractMemberInfo(assignModal.membership).clientId
                        ? ` (${extractMemberInfo(assignModal.membership).clientId})`
                        : ''}
                    </option>
                  )}
                {clientsList.map((c) => (
                  <option key={c.id || c._id} value={c.id || c._id}>
                    {c.name} {c.clientId ? `(${c.clientId})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Branch</label>
                <select
                  value={assignForm.branchId}
                  onChange={(e) => setAssignForm((f) => ({ ...f, branchId: e.target.value }))}
                  className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                >
                  <option value="">Select branch...</option>
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.name || b.city}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Start Date</label>
                <input
                  type="date"
                  value={assignForm.startDate}
                  onChange={(e) => setAssignForm((f) => ({ ...f, startDate: e.target.value }))}
                  className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Membership Plan</label>
              <select
                value={assignForm.planId}
                onChange={(e) => setAssignForm((f) => ({ ...f, planId: e.target.value }))}
                className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
              >
                <option value="">Select membership plan...</option>
                {plans.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} ({p.durationDays || 30} days)
                  </option>
                ))}
              </select>
            </div>

            {!assignPricing.isFree && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Discount Type</label>
                    <select
                      value={assignForm.discountType}
                      onChange={(e) => setAssignForm((f) => ({ ...f, discountType: e.target.value }))}
                      className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                    >
                      <option value="NONE">No Discount</option>
                      <option value="FIXED">Fixed (₹)</option>
                      <option value="PERCENTAGE">Percentage (%)</option>
                    </select>
                  </div>
                  {assignForm.discountType !== 'NONE' && (
                    <div>
                      <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Discount Value</label>
                      <input
                        type="number"
                        min="0"
                        value={assignForm.discountValue}
                        onChange={(e) => setAssignForm((f) => ({ ...f, discountValue: e.target.value }))}
                        className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Payment Status</label>
                    <select
                      value={assignForm.paymentOption}
                      onChange={(e) => setAssignForm((f) => ({ ...f, paymentOption: e.target.value }))}
                      className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                    >
                      <option value="PAID_IN_FULL">Paid in Full</option>
                      <option value="PARTIAL">Partial Payment</option>
                      <option value="UNPAID">Unpaid (Due Later)</option>
                    </select>
                  </div>
                  {assignForm.paymentOption === 'PARTIAL' && (
                    <div>
                      <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Amount Paid (₹)</label>
                      <input
                        type="number"
                        min="0"
                        value={assignForm.amountPaid}
                        onChange={(e) => setAssignForm((f) => ({ ...f, amountPaid: e.target.value }))}
                        className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="p-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] flex items-center justify-between text-[14px]">
              <span className="font-medium text-[var(--text-secondary)]">Final Agreed Fee</span>
              <span className="text-[16px] font-semibold text-[var(--text-primary)]">
                {assignPricing.isFree ? 'Free (₹0)' : formatINR(assignPricing.finalFee)}
              </span>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Extend Membership Modal */}
      {extendTarget && (
        <ModalShell
          title="Extend Membership"
          subtitle="Add extra days to the current expiry date."
          onClose={() => setExtendTarget(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="min-h-[40px] px-4 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[14px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="extend-membership-form"
                disabled={extendBusy}
                className="min-h-[40px] px-5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {extendBusy ? 'Extending...' : 'Save Extension'}
              </button>
            </>
          }
        >
          <form id="extend-membership-form" onSubmit={handleExtendSubmit} className="space-y-4">
            {extendError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[13px] text-red-700">{extendError}</div>
            )}
            <div>
              <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Additional Days</label>
              <input
                type="number"
                min="1"
                value={extendForm.additionalDays}
                onChange={(e) => setExtendForm((f) => ({ ...f, additionalDays: e.target.value }))}
                className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
              />
              {extendTarget?.expiryDate && Number(extendForm.additionalDays) >= 1 && (
                <p className="mt-1.5 text-[12px] text-[var(--text-secondary)]">
                  Current expiry: <strong>{formatReadableDate(extendTarget.expiryDate)}</strong> → New expiry:{' '}
                  <strong className="text-emerald-700">
                    {formatReadableDate(
                      new Date(
                        Math.max(new Date(extendTarget.expiryDate).getTime(), Date.now()) +
                          Number(extendForm.additionalDays) * 86400000
                      )
                    )}
                  </strong>
                </p>
              )}
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Reason</label>
              <input
                type="text"
                value={extendForm.reason}
                onChange={(e) => setExtendForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="e.g., Travel compensation, gym maintenance"
                className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
              />
            </div>
            <label className="flex items-center gap-2 text-[14px] text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={extendForm.isComplimentary}
                onChange={(e) => setExtendForm((f) => ({ ...f, isComplimentary: e.target.checked }))}
                className="w-4 h-4 accent-[#D62E1F] rounded"
              />
              Complimentary extension (no additional charge)
            </label>
            {!extendForm.isComplimentary && (
              <div>
                <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Additional Charge (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={extendForm.additionalCharge}
                  onChange={(e) => setExtendForm((f) => ({ ...f, additionalCharge: e.target.value }))}
                  className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                />
              </div>
            )}
          </form>
        </ModalShell>
      )}

      {/* Freeze / Resume Dialog */}
      {freezeTarget && (
        <ModalShell
          title={freezeTarget.action === 'FREEZE' ? 'Freeze Membership' : 'Resume Membership'}
          subtitle={
            freezeTarget.action === 'FREEZE'
              ? 'Temporarily pause membership validity and restrict biometric door access.'
              : 'Reactivate this membership and restore biometric door access.'
          }
          onClose={() => setFreezeTarget(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setFreezeTarget(null)}
                className="min-h-[40px] px-4 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[14px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="freeze-membership-form"
                disabled={freezeBusy}
                className="min-h-[40px] px-5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {freezeBusy
                  ? 'Updating...'
                  : freezeTarget.action === 'FREEZE'
                  ? 'Confirm Freeze'
                  : 'Confirm Resume'}
              </button>
            </>
          }
        >
          <form id="freeze-membership-form" onSubmit={handleFreezeSubmit} className="space-y-4">
            {freezeError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[13px] text-red-700">{freezeError}</div>
            )}
            <div>
              <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Reason / Notes</label>
              <textarea
                rows={3}
                value={freezeReason}
                onChange={(e) => setFreezeReason(e.target.value)}
                placeholder="Optional note..."
                className="w-full p-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
              />
            </div>
          </form>
        </ModalShell>
      )}

      {/* Record Payment Modal */}
      {paymentTarget && (
        <ModalShell
          title="Record Membership Payment"
          subtitle="Record a full or partial payment against this membership."
          onClose={() => setPaymentTarget(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="min-h-[40px] px-4 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[14px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="record-payment-form"
                disabled={paymentBusy}
                className="min-h-[40px] px-5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {paymentBusy ? 'Recording...' : 'Save Payment'}
              </button>
            </>
          }
        >
          <form id="record-payment-form" onSubmit={handleRecordPaymentSubmit} className="space-y-4">
            {paymentError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[13px] text-red-700">{paymentError}</div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Amount (₹)</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm((f) => ({ ...f, amount: e.target.value }))}
                  className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Payment Method</label>
                <select
                  value={paymentForm.paymentMethod}
                  onChange={(e) => setPaymentForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                  className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Payment Date</label>
                <input
                  type="date"
                  value={paymentForm.paymentDate}
                  onChange={(e) => setPaymentForm((f) => ({ ...f, paymentDate: e.target.value }))}
                  className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Reference (Optional)</label>
                <input
                  type="text"
                  value={paymentForm.transactionReference}
                  onChange={(e) => setPaymentForm((f) => ({ ...f, transactionReference: e.target.value }))}
                  placeholder="UPI / Card ref"
                  className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Notes</label>
              <input
                type="text"
                value={paymentForm.notes}
                onChange={(e) => setPaymentForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full min-h-[40px] px-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
              />
            </div>
          </form>
        </ModalShell>
      )}

      {/* Cancel Membership Confirmation */}
      {cancelTarget && (
        <ModalShell
          title="Cancel Membership"
          subtitle="This will mark the membership as cancelled. Biometric access is only restricted if no other valid membership remains active."
          onClose={() => setCancelTarget(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="min-h-[40px] px-4 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[14px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Keep Membership
              </button>
              <button
                type="submit"
                form="cancel-membership-form"
                disabled={cancelBusy}
                className="min-h-[40px] px-5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {cancelBusy ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </>
          }
        >
          <form id="cancel-membership-form" onSubmit={handleCancelSubmit} className="space-y-4">
            {cancelError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[13px] text-red-700">{cancelError}</div>
            )}
            <div>
              <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">Cancellation Reason</label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason for cancellation..."
                className="w-full p-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
              />
            </div>
          </form>
        </ModalShell>
      )}

      {upgradeTarget && (
        <UpgradeMembershipModal
          membership={upgradeTarget}
          plans={plans}
          onClose={() => setUpgradeTarget(null)}
          onSuccess={() => {
            if (typeof fetchMemberships === 'function') fetchMemberships();
          }}
        />
      )}
    </div>
  );
}
