import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Plus,
  Download,
  Upload,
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
  Edit,
  CreditCard,
  IndianRupee,
  CalendarCheck,
  Fingerprint,
  UserPlus,
  UserCheck,
  Archive,
  Bell,
  AlertTriangle,
  Check,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Trash2,
} from 'lucide-react';
import PortalActionMenu from '../Common/PortalActionMenu.jsx';
import DeletedMembersPanel from './DeletedMembersPanel.jsx';
import useMediaQuery from '../../hooks/useMediaQuery.js';

export const DEFAULT_COLUMNS = [
  { key: 'member', label: 'Member', visible: true, locked: true },
  { key: 'phone', label: 'Phone Number', visible: true },
  { key: 'branch', label: 'Branch', visible: true },
  { key: 'plan', label: 'Membership Plan', visible: true },
  { key: 'membershipStatus', label: 'Membership Status', visible: true },
  { key: 'expiryDate', label: 'Expiry Date', visible: true },
  { key: 'biometricStatus', label: 'Biometric Status', visible: true },
  { key: 'email', label: 'Email', visible: false },
  { key: 'trainer', label: 'Trainer', visible: false },
  { key: 'joiningDate', label: 'Joining Date', visible: false },
  { key: 'accountStatus', label: 'Account Status', visible: false },
  { key: 'registrationSource', label: 'Registration Source', visible: false },
  { key: 'lastAttendance', label: 'Last Attendance', visible: false },
  { key: 'outstandingPayment', label: 'Outstanding Payment', visible: false },
];

export const MEMBER_SORT_OPTIONS = [
  { id: 'createdAt_desc', label: 'Recently added', sortBy: 'createdAt', sortOrder: 'desc' },
  { id: 'createdAt_asc', label: 'Oldest added', sortBy: 'createdAt', sortOrder: 'asc' },
  { id: 'name_asc', label: 'Member name (A–Z)', sortBy: 'name', sortOrder: 'asc' },
  { id: 'name_desc', label: 'Member name (Z–A)', sortBy: 'name', sortOrder: 'desc' },
  { id: 'clientId_asc', label: 'Member ID (ascending)', sortBy: 'clientId', sortOrder: 'asc' },
  { id: 'clientId_desc', label: 'Member ID (descending)', sortBy: 'clientId', sortOrder: 'desc' },
  { id: 'expiryDate_asc', label: 'Expiry date (earliest first)', sortBy: 'expiryDate', sortOrder: 'asc' },
  { id: 'expiryDate_desc', label: 'Expiry date (latest first)', sortBy: 'expiryDate', sortOrder: 'desc' },
  { id: 'lastAttendanceAt_desc', label: 'Last attendance (most recent first)', sortBy: 'lastAttendanceAt', sortOrder: 'desc' },
  { id: 'lastAttendanceAt_asc', label: 'Last attendance (oldest first)', sortBy: 'lastAttendanceAt', sortOrder: 'asc' },
  { id: 'membershipStatus_asc', label: 'Membership status', sortBy: 'membershipStatus', sortOrder: 'asc' },
  { id: 'biometricStatus_asc', label: 'Biometric enrollment status', sortBy: 'biometricStatus', sortOrder: 'asc' },
];

const SORTABLE_COLUMN_FIELDS = {
  member: 'name',
  email: 'email',
  joiningDate: 'createdAt',
  expiryDate: 'expiryDate',
  lastAttendance: 'lastAttendanceAt',
  membershipStatus: 'membershipStatus',
  biometricStatus: 'biometricStatus',
};

const formatReadableDate = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
};

const getRemainingDaysText = (expiryDate, status) => {
  if (!expiryDate || status === 'NO_MEMBERSHIP') return null;
  const diffDays = Math.ceil((new Date(expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return `Expired ${Math.abs(diffDays)}d ago`;
  if (diffDays === 0) return 'Expires today';
  if (diffDays === 1) return '1 day left';
  return `${diffDays} days left`;
};

const getMembershipBadge = (membership) => {
  if (!membership) {
    return { label: 'No Membership', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
  const st = String(membership.status || '').toUpperCase();
  if (st === 'EXPIRING_SOON' || membership.isExpiringSoon) {
    return { label: 'Expiring Soon', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  }
  if (st === 'ACTIVE') {
    return { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  if (st === 'FROZEN') {
    return { label: 'Frozen', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
  }
  if (st === 'PENDING' || st === 'PENDING_PAYMENT') {
    return { label: 'Pending Payment', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  }
  if (st === 'EXPIRED' || membership.isExpired) {
    return { label: 'Expired', cls: 'bg-red-50 text-red-700 border-red-200' };
  }
  if (st === 'CANCELLED') {
    return { label: 'Cancelled', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
  return { label: 'No Membership', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
};

const getBiometricBadge = (bioStatus) => {
  switch (bioStatus) {
    case 'ENROLLED':
      return { label: 'Enrolled', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'ENROLLMENT_REQUIRED':
      return { label: 'Enrollment Required', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'SYNC_PENDING':
      return { label: 'Sync Pending', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'SYNC_FAILED':
      return { label: 'Sync Failed', cls: 'bg-red-50 text-red-700 border-red-200' };
    case 'NOT_CONFIGURED':
    default:
      return { label: 'Not Configured', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
};

const getAccountStatusLabel = (status) => {
  switch (status) {
    case 'ACTIVE':
      return { label: 'Account Active', cls: 'text-emerald-700 bg-emerald-50 border-emerald-200' };
    case 'PENDING_ACTIVATION':
      return { label: 'Invitation Pending', cls: 'text-amber-800 bg-amber-50 border-amber-200' };
    case 'SUSPENDED':
      return { label: 'Suspended', cls: 'text-red-700 bg-red-50 border-red-200' };
    case 'INACTIVE':
      return { label: 'Archived', cls: 'text-slate-600 bg-slate-100 border-slate-200' };
    case 'NOT_CREATED':
    default:
      return { label: 'Account Not Created', cls: 'text-slate-600 bg-slate-100 border-slate-200' };
  }
};

export default function MemberDirectoryView({
  clients,
  summary,
  totalCount,
  page,
  totalPages,
  pageSize,
  setPage,
  setPageSize,
  sortBy,
  sortOrder,
  onSortChange,
  onResetSort,
  loading,
  error,
  onRetry,
  search,
  setSearch,
  branchFilter,
  setBranchFilter,
  membershipStatus,
  setMembershipStatus,
  accountStatus,
  setAccountStatus,
  trainerFilter,
  setTrainerFilter,
  biometricStatusFilter,
  setBiometricStatusFilter,
  registrationSourceFilter,
  setRegistrationSourceFilter,
  planFilter,
  setPlanFilter,
  joiningDateFrom,
  setJoiningDateFrom,
  joiningDateTo,
  setJoiningDateTo,
  expiryDateFrom,
  setExpiryDateFrom,
  expiryDateTo,
  setExpiryDateTo,
  hasActiveFilters,
  onResetFilters,
  branches,
  plans,
  activeTrainers,
  actionFeedback,
  setActionFeedback,
  onNavigate,
  onExportCsv,
  onOpenAddMember,
  onViewProfile,
  onEditMember,
  onRenewMembership,
  onAssignMembership,
  onRecordPayment,
  onManageBiometric,
  onAssignTrainer,
  onToggleAccountStatus,
  onCreateOnlineAccount,
  onArchiveSingleMember,
  onBulkExport,
  onBulkAssignTrainer,
  onBulkSyncBiometric,
  onBulkSendReminders,
  onBulkArchive,
  onDeleteSingleMember,
  onBulkDelete,
  onMemberRestored,
  onFeedback,
  userRole = 'ADMIN',
  biometricDevices = [],
  storageKeyPrefix = 'gymos_members',
}) {
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem(`${storageKeyPrefix}_view`) || 'list';
    } catch {
      return 'list';
    }
  });
  const [density, setDensity] = useState(() => {
    try {
      return localStorage.getItem(`${storageKeyPrefix}_density`) || 'comfortable';
    } catch {
      return 'comfortable';
    }
  });
  const [columns, setColumns] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`${storageKeyPrefix}_cols`) || 'null');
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

  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [showColumnSettings, setShowColumnSettings] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [selectAllMatching, setSelectAllMatching] = useState(false);
  const [directoryTab, setDirectoryTab] = useState('ACTIVE');

  // Bulk modals state
  const [bulkTrainerOpen, setBulkTrainerOpen] = useState(false);
  const [bulkTrainerId, setBulkTrainerId] = useState('');
  const [bulkBioOpen, setBulkBioOpen] = useState(false);
  const [bulkDeviceIds, setBulkDeviceIds] = useState([]);
  const [bulkArchiveOpen, setBulkArchiveOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkBioResult, setBulkBioResult] = useState(null);

  const colMenuRef = useRef(null);
  const sortMenuRef = useRef(null);

  useEffect(() => {
    const clear = () => {
      setSelectedIds([]);
      setSelectAllMatching(false);
    };
    window.addEventListener('mm:clear-member-selection', clear);
    return () => window.removeEventListener('mm:clear-member-selection', clear);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(`${storageKeyPrefix}_view`, viewMode);
    } catch {}
  }, [viewMode, storageKeyPrefix]);

  useEffect(() => {
    try {
      localStorage.setItem(`${storageKeyPrefix}_density`, density);
    } catch {}
  }, [density, storageKeyPrefix]);

  useEffect(() => {
    try {
      localStorage.setItem(`${storageKeyPrefix}_cols`, JSON.stringify(columns));
    } catch {}
  }, [columns, storageKeyPrefix]);

  useEffect(() => {
    const closeMenus = () => {
      setOpenRowMenuId(null);
      setShowSortMenu(false);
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

  // Clear selection on page change
  useEffect(() => {
    setSelectedIds([]);
  }, [page, pageSize, branchFilter, membershipStatus]);

  const visibleColumns = columns.filter((c) => c.visible || c.locked);

  const toggleColumn = (key) => {
    setColumns((prev) =>
      prev.map((c) => (c.key === key && !c.locked ? { ...c, visible: !c.visible } : c))
    );
  };

  const moveColumn = (index, dir) => {
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= columns.length) return;
    setColumns((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const resetColumns = () => {
    setColumns(DEFAULT_COLUMNS);
  };
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  const pageItemIds = clients.map((c) => c.id || c._id).filter(Boolean);
  const allOnPageSelected = pageItemIds.length > 0 && pageItemIds.every((id) => selectedIds.includes(id));

  const toggleSelectAllPage = () => {
    if (allOnPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageItemIds.includes(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...pageItemIds])]);
    }
  };

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedMembers = clients.filter((c) => selectedIds.includes(c.id || c._id));

  const startIndex = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(totalCount, page * pageSize);

  const summaryItems = [
    { key: 'ALL', label: 'Total Members', value: summary?.totalMembers ?? totalCount, accent: 'text-slate-900' },
    { key: 'ACTIVE', label: 'Active Members', value: summary?.activeMembers ?? 0, accent: 'text-emerald-700' },
    { key: 'EXPIRING_SOON', label: 'Expiring Soon', value: summary?.expiringSoon ?? 0, accent: 'text-amber-700' },
    { key: 'EXPIRED', label: 'Expired Members', value: summary?.expiredMembers ?? 0, accent: 'text-red-700' },
    { key: 'NO_MEMBERSHIP', label: 'No Membership', value: summary?.noMembership ?? 0, accent: 'text-slate-600' },
  ];

  const quickStatusPills = [
    { key: 'ALL', label: 'All Members' },
    { key: 'ACTIVE', label: 'Active' },
    { key: 'EXPIRING_SOON', label: 'Expiring Soon' },
    { key: 'EXPIRED', label: 'Expired' },
    { key: 'NO_MEMBERSHIP', label: 'No Membership' },
  ];

  const renderCell = (colKey, c) => {
    const mBadge = getMembershipBadge(c.membership);
    const bioBadge = getBiometricBadge(c.biometricStatus);
    const accBadge = getAccountStatusLabel(c.status);
    const remainingText = c.membership?.expiryDate
      ? getRemainingDaysText(c.membership.expiryDate, c.membership.status)
      : null;

    switch (colKey) {
      case 'member':
        return (
          <div className="flex items-center gap-3 min-w-[200px]">
            {c.profilePhoto?.url ? (
              <img
                src={c.profilePhoto.url}
                alt={c.name}
                className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-[#D62E1F] font-semibold text-sm shrink-0">
                {c.name ? c.name.trim()[0].toUpperCase() : 'M'}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-slate-900 leading-snug truncate">
                {c.name}
              </div>
              <div className="text-[13px] text-slate-500 leading-tight">
                ID: {c.clientId || '—'}
              </div>
            </div>
          </div>
        );
      case 'phone':
        return <span className="text-[14px] text-slate-700 whitespace-nowrap">{c.phone || '—'}</span>;
      case 'branch':
        return (
          <span className="text-[14px] text-slate-700 whitespace-nowrap">
            {c.branch?.name || c.branch?.city || '—'}
          </span>
        );
      case 'plan':
        return (
          <span
            className="text-[14px] font-medium text-slate-800 block max-w-[220px] truncate"
            title={c.membership?.planName || 'No active plan'}
          >
            {c.membership?.planName || '—'}
          </span>
        );
      case 'membershipStatus':
        return (
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[12px] font-medium border whitespace-nowrap ${mBadge.cls}`}>
            {mBadge.label}
          </span>
        );
      case 'expiryDate':
        return c.membership?.expiryDate ? (
          <div className="whitespace-nowrap">
            <div className="text-[14px] text-slate-800">{formatReadableDate(c.membership.expiryDate)}</div>
            {remainingText && <div className="text-[12px] text-slate-500">{remainingText}</div>}
          </div>
        ) : (
          <span className="text-[14px] text-slate-400">—</span>
        );
      case 'biometricStatus':
        return (
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[12px] font-medium border whitespace-nowrap ${bioBadge.cls}`}>
            {bioBadge.label}
          </span>
        );
      case 'email':
        return <span className="text-[13px] text-slate-600">{c.email || '—'}</span>;
      case 'trainer':
        return <span className="text-[14px] text-slate-700">{c.trainer?.name || '—'}</span>;
      case 'joiningDate':
        return <span className="text-[13px] text-slate-600 whitespace-nowrap">{formatReadableDate(c.joiningDate || c.createdAt)}</span>;
      case 'accountStatus':
        return (
          <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-medium border whitespace-nowrap ${accBadge.cls}`}>
            {accBadge.label}
          </span>
        );
      case 'registrationSource':
        return (
          <span className="text-[13px] text-slate-600">
            {c.registrationSource === 'WALK_IN' || c.status === 'NOT_CREATED' ? 'Walk-in' : 'Online Account'}
          </span>
        );
      case 'lastAttendance':
        return <span className="text-[13px] text-slate-600 whitespace-nowrap">{formatReadableDate(c.lastAttendanceAt)}</span>;
      case 'outstandingPayment':
        return c.outstandingAmount > 0 ? (
          <span className="text-[14px] font-medium text-red-700 whitespace-nowrap">
            ₹{Number(c.outstandingAmount).toLocaleString('en-IN')}
          </span>
        ) : (
          <span className="text-[13px] text-slate-400">—</span>
        );
      default:
        return null;
    }
  };

  const renderMemberMenu = (c, triggerButton) => {
    const memberId = c.id || c._id;
    const isNotCreated = c.accountAccessStatus === 'NOT_CREATED' || c.status === 'NOT_CREATED';
    const isOpen = openRowMenuId === memberId;
    return (
      <PortalActionMenu
        open={isOpen}
        onOpenChange={(nextOpen) => setOpenRowMenuId(nextOpen ? memberId : null)}
        menuWidth={224}
        ariaLabel={`Actions for ${c.name}`}
        trigger={triggerButton}
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onViewProfile(memberId);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Eye className="w-4 h-4 text-slate-400" />
          View Profile
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onEditMember(c);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Edit className="w-4 h-4 text-slate-400" />
          Edit Member
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            if (c.membership) onRenewMembership(c);
            else onAssignMembership(c);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <CreditCard className="w-4 h-4 text-slate-400" />
          {c.membership ? 'Renew Membership' : 'Assign Membership'}
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onViewProfile(memberId, 'membership');
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <CreditCard className="w-4 h-4 text-slate-400" />
          View Membership
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onRecordPayment(c);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <IndianRupee className="w-4 h-4 text-slate-400" />
          Record Payment
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onViewProfile(memberId, 'payments');
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <IndianRupee className="w-4 h-4 text-slate-400" />
          View Payment History
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onViewProfile(memberId, 'attendance');
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <CalendarCheck className="w-4 h-4 text-slate-400" />
          View Attendance
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onManageBiometric(c);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Fingerprint className="w-4 h-4 text-slate-400" />
          Manage Biometric Access
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onAssignTrainer(c);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <UserPlus className="w-4 h-4 text-slate-400" />
          Assign Trainer
        </button>
        {isNotCreated ? (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenRowMenuId(null);
              onCreateOnlineAccount(c);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <UserCheck className="w-4 h-4 text-slate-400" />
            Create Online Account
          </button>
        ) : (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenRowMenuId(null);
              onToggleAccountStatus(c);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <UserCheck className="w-4 h-4 text-slate-400" />
            {c.status === 'ACTIVE' ? 'Suspend Account' : 'Activate Online Account'}
          </button>
        )}
        <div className="my-1 border-t border-slate-100" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onArchiveSingleMember(c);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Archive className="w-4 h-4 text-slate-400" />
          Archive Member
        </button>
        {onDeleteSingleMember && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenRowMenuId(null);
              onDeleteSingleMember(c);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-red-600 hover:bg-red-50 cursor-pointer"
          >
            <Trash2 className="w-4 h-4 text-red-500" />
            Delete Member
          </button>
        )}
      </PortalActionMenu>
    );
  };

  const [deletedTabCount, setDeletedTabCount] = useState(null);
  const effectiveDeletedCount = deletedTabCount !== null ? deletedTabCount : (summary?.deletedMembers ?? 0);

  return (
    <div
      className="bg-white text-slate-900 rounded-xl border border-slate-200 p-4 sm:p-6 space-y-5 min-w-0"
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      {/* ── 3. COMPACT PAGE HEADER ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-[26px] sm:text-[28px] font-bold text-slate-900 tracking-tight leading-tight">
              Members
            </h1>
            <span className="text-[13px] font-medium text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-md">
              {summary?.totalMembers ?? totalCount} registered
            </span>
          </div>
          <p className="text-[13px] text-slate-600 mt-1">
            Manage member profiles, active plans, attendance, and biometric door access.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/admin/migration?scenario=SOFTWARE_ONLY&category=MEMBERS')}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-[14px] font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4 text-slate-500" />
              Import Members
            </button>
          )}
          <button
            type="button"
            onClick={onExportCsv}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-[14px] font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={onOpenAddMember}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-[14px] font-semibold text-white bg-[#D62E1F] hover:bg-[#B82518] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Member
          </button>
        </div>
      </div>

      {/* ── DIRECTORY VIEW TABS (MEMBERS vs DELETED) ── */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setDirectoryTab('ACTIVE')}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
            directoryTab === 'ACTIVE'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <span>Members</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
              directoryTab === 'ACTIVE' ? 'bg-white/15 text-white' : 'bg-slate-200 text-slate-700'
            }`}
          >
            {summary?.totalMembers ?? 0}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            setOpenRowMenuId(null);
            setDirectoryTab('DELETED');
          }}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
            directoryTab === 'DELETED'
              ? 'bg-[#D62E1F] text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Deleted Members</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
              directoryTab === 'DELETED' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
            }`}
          >
            {effectiveDeletedCount}
          </span>
        </button>
      </div>

      {/* ── FEEDBACK BANNER ── */}
      {actionFeedback && (
        <div
          role="status"
          className={`rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-[13px] border ${
            actionFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{actionFeedback.message}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {directoryTab === 'DELETED' ? (
        <DeletedMembersPanel
          branches={branches}
          onMemberRestored={onMemberRestored}
          onDeletedCountChange={(cnt) => setDeletedTabCount(cnt)}
          onFeedback={onFeedback}
          userRole={userRole}
        />
      ) : (
        <>
          {/* ── 4. COMPACT HORIZONTAL MEMBERSHIP STATISTICS ── */}
      <div className="grid grid-cols-2 sm:grid-cols-5 border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/60 overflow-hidden">
        {summaryItems.map((item) => {
          const isSelected = membershipStatus === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setMembershipStatus(item.key);
                setPage(1);
              }}
              className={`px-4 py-3 text-left transition-colors cursor-pointer ${
                isSelected ? 'bg-white ring-1 ring-inset ring-[#D62E1F]' : 'hover:bg-white'
              }`}
            >
              <div className="text-[12px] font-medium text-slate-500">{item.label}</div>
              <div className={`text-[26px] font-semibold leading-tight mt-0.5 ${item.accent}`}>
                {item.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* ── 5. COMPACT SEARCH, FILTERS & VIEW TOOLBAR ── */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Search + Branch */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-0 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, member ID, phone, or email..."
                aria-label="Search members"
                className="w-full min-h-[38px] pl-9 pr-9 py-1.5 bg-white border border-slate-300 rounded-lg text-[14px] text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#D62E1F] focus:ring-1 focus:ring-[#D62E1F]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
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
              className="min-h-[38px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-[14px] text-slate-700 focus:outline-none focus:border-[#D62E1F] cursor-pointer"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name || b.city}
                </option>
              ))}
            </select>
          </div>

          {/* Controls: Advanced Filters, Columns, Density, List/Grid */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAdvancedFilters((p) => !p)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium border cursor-pointer ${
                showAdvancedFilters
                  ? 'bg-slate-100 border-slate-400 text-slate-900'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters
            </button>

            <div className="relative" ref={sortMenuRef} onClick={(e) => e.stopPropagation()}>
              {(() => {
                const activeSortOption = MEMBER_SORT_OPTIONS.find(
                  (opt) => opt.sortBy === sortBy && opt.sortOrder === sortOrder
                );
                const isCustomSort = sortBy !== 'createdAt' || sortOrder !== 'desc';
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSortMenu((p) => !p);
                        setShowColumnSettings(false);
                      }}
                      aria-haspopup="listbox"
                      aria-expanded={showSortMenu}
                      aria-label={
                        activeSortOption
                          ? `Sort by: ${activeSortOption.label}`
                          : 'Sort by'
                      }
                      className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium border cursor-pointer ${
                        showSortMenu || isCustomSort
                          ? 'bg-red-50/60 border-[#D62E1F]/40 text-[#D62E1F]'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                      <span>Sort by</span>
                      {isCustomSort && activeSortOption && (
                        <span className="hidden md:inline text-[12px] font-normal text-slate-600 max-w-[130px] truncate">
                          · {activeSortOption.label}
                        </span>
                      )}
                    </button>
                    {showSortMenu && (
                      <div
                        role="listbox"
                        aria-label="Sort members"
                        className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-30 w-72 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-lg shadow-lg p-2 space-y-1"
                      >
                        <div className="flex items-center justify-between px-2 py-1.5 border-b border-slate-100">
                          <span className="text-[13px] font-semibold text-slate-900">Sort Members</span>
                          <button
                            type="button"
                            onClick={() => {
                              if (onResetSort) onResetSort();
                              else onSortChange('createdAt', 'desc');
                              setShowSortMenu(false);
                            }}
                            disabled={!isCustomSort}
                            className="inline-flex items-center gap-1 text-[12px] font-medium text-[#D62E1F] hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-default"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Reset to Default
                          </button>
                        </div>
                        <div className="max-h-72 overflow-y-auto py-0.5 space-y-0.5">
                          {MEMBER_SORT_OPTIONS.map((opt) => {
                            const isSelected =
                              opt.sortBy === sortBy &&
                              (opt.sortBy === 'membershipStatus' || opt.sortBy === 'biometricStatus'
                                ? true
                                : opt.sortOrder === sortOrder);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => {
                                  onSortChange(opt.sortBy, opt.sortOrder);
                                  setShowSortMenu(false);
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left text-[13px] transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-red-50 text-[#D62E1F] font-semibold'
                                    : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span className="truncate">{opt.label}</span>
                                {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[#D62E1F]" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            <div className="relative" ref={colMenuRef} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => {
                  setShowColumnSettings((p) => !p);
                  setShowSortMenu(false);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Columns3 className="w-3.5 h-3.5" />
                Columns
              </button>
              {showColumnSettings && (
                <div className="absolute right-0 top-full mt-1.5 z-30 w-72 bg-white border border-slate-200 rounded-lg shadow-lg p-3 space-y-2">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <span className="text-[13px] font-semibold text-slate-900">Customize Columns</span>
                    <button
                      type="button"
                      onClick={resetColumns}
                      className="text-[12px] font-medium text-[#D62E1F] hover:underline cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-1">
                    {columns.map((col, idx) => (
                      <div key={col.key} className="flex items-center justify-between gap-2 py-1 px-1 rounded hover:bg-slate-50">
                        <label className="flex items-center gap-2 text-[13px] text-slate-700 cursor-pointer flex-1">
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
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                            aria-label={`Move ${col.label} up`}
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === columns.length - 1}
                            onClick={() => moveColumn(idx, 1)}
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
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
                className="min-h-[38px] hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                title="Toggle row density"
              >
                {density === 'comfortable' ? 'Comfortable' : 'Compact'}
              </button>
            )}

            <div className="inline-flex rounded-lg border border-slate-300 bg-white overflow-hidden">
              <button
                type="button"
                aria-label="List view"
                onClick={() => setViewMode('list')}
                className={`min-h-[36px] px-2.5 flex items-center justify-center cursor-pointer ${
                  viewMode === 'list' ? 'bg-slate-100 text-[#D62E1F]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutList className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Grid view"
                onClick={() => setViewMode('grid')}
                className={`min-h-[36px] px-2.5 flex items-center justify-center border-l border-slate-300 cursor-pointer ${
                  viewMode === 'grid' ? 'bg-slate-100 text-[#D62E1F]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Quick Membership Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {quickStatusPills.map((p) => {
              const active = membershipStatus === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setMembershipStatus(p.key);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-md text-[13px] font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D62E1F] text-white border-[#D62E1F]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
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
              onClick={onResetFilters}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#D62E1F] hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Filters
            </button>
          )}
        </div>

        {/* Advanced Filters Panel */}
        {showAdvancedFilters && (
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[13px]">
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Trainer</label>
              <select
                value={trainerFilter}
                onChange={(e) => {
                  setTrainerFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">All Trainers</option>
                <option value="UNASSIGNED">No Trainer Assigned</option>
                {activeTrainers.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Account Status</label>
              <select
                value={accountStatus}
                onChange={(e) => {
                  setAccountStatus(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">All Account Statuses</option>
                <option value="ACTIVE">Account Active</option>
                <option value="PENDING_ACTIVATION">Invitation Pending</option>
                <option value="NOT_CREATED">Account Not Created</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="INACTIVE">Archived</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Biometric Status</label>
              <select
                value={biometricStatusFilter}
                onChange={(e) => {
                  setBiometricStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">All Biometric Statuses</option>
                <option value="ENROLLED">Enrolled</option>
                <option value="ENROLLMENT_REQUIRED">Enrollment Required</option>
                <option value="SYNC_PENDING">Sync Pending</option>
                <option value="SYNC_FAILED">Sync Failed</option>
                <option value="NOT_CONFIGURED">Not Configured</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Registration Source</label>
              <select
                value={registrationSourceFilter}
                onChange={(e) => {
                  setRegistrationSourceFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">All Sources</option>
                <option value="USER">Online Account</option>
                <option value="WALKIN">Walk-in</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Membership Plan</label>
              <select
                value={planFilter}
                onChange={(e) => {
                  setPlanFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">All Plans</option>
                {(plans || []).map((p) => (
                  <option key={p._id} value={p.name}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Joined From</label>
              <input
                type="date"
                value={joiningDateFrom}
                onChange={(e) => {
                  setJoiningDateFrom(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Expiry From</label>
              <input
                type="date"
                value={expiryDateFrom}
                onChange={(e) => {
                  setExpiryDateFrom(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Expiry To</label>
              <input
                type="date"
                value={expiryDateTo}
                onChange={(e) => {
                  setExpiryDateTo(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              />
            </div>
          </div>
        )}
      </div>

      {/* ── 10. CONTEXTUAL BULK ACTION TOOLBAR ── */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-[13px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold">
              {selectAllMatching
                ? `All ${totalCount} matching member(s) selected`
                : `${selectedIds.length} member(s) selected on this page`}
            </span>
            {allOnPageSelected && totalCount > clients.length && !selectAllMatching && (
              <button
                type="button"
                onClick={() => setSelectAllMatching(true)}
                className="text-amber-300 hover:text-amber-200 underline font-medium cursor-pointer"
              >
                Select all {totalCount} matching members across pages
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedIds([]);
                setSelectAllMatching(false);
              }}
              className="text-slate-300 hover:text-white underline cursor-pointer"
            >
              Clear selection
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onBulkExport(selectedMembers)}
              className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 font-medium cursor-pointer"
            >
              Export Selected
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkBioResult(null);
                setBulkDeviceIds([]);
                setBulkBioOpen(true);
              }}
              className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 font-medium cursor-pointer"
            >
              Sync to Biometric
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkTrainerId('');
                setBulkTrainerOpen(true);
              }}
              className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 font-medium cursor-pointer"
            >
              Assign Trainer
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={async () => {
                setBulkBusy(true);
                await onBulkSendReminders(selectedIds);
                setBulkBusy(false);
              }}
              className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 font-medium cursor-pointer"
            >
              Send Reminders
            </button>
            <button
              type="button"
              onClick={() => setBulkArchiveOpen(true)}
              className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 font-medium cursor-pointer"
            >
              Archive Selected
            </button>
            {onBulkDelete && (
              <button
                type="button"
                onClick={() => onBulkDelete({ memberIds: selectedIds, selectAllMatching })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#D62E1F] hover:bg-[#B82518] font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Selected
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── ERROR STATE ── */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-red-800 text-[13px]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="px-3.5 py-1.5 rounded-md bg-white border border-red-300 text-red-700 text-[13px] font-medium hover:bg-red-50 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* ── LOADING SKELETON / EMPTY / LIST OR GRID ── */}
      {loading ? (
        <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
          {[...Array(6)].map((_, idx) => (
            <div key={idx} className="p-4 flex items-center gap-4 animate-pulse">
              <div className="w-9 h-9 rounded-full bg-slate-200" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 bg-slate-200 rounded w-1/4" />
                <div className="h-3 bg-slate-100 rounded w-1/6" />
              </div>
              <div className="h-3.5 bg-slate-100 rounded w-24 hidden sm:block" />
              <div className="h-3.5 bg-slate-100 rounded w-20 hidden md:block" />
            </div>
          ))}
        </div>
      ) : clients.length === 0 ? (
        <div className="border border-slate-200 rounded-lg py-12 px-4 text-center space-y-3 bg-slate-50/50">
          <p className="text-[15px] font-semibold text-slate-900">No members found</p>
          <p className="text-[13px] text-slate-600">
            No members match your current search or filter criteria.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        /* ── GRID VIEW ── */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {clients.map((c) => {
            const memberId = c.id || c._id;
            const mBadge = getMembershipBadge(c.membership);
            const bioBadge = getBiometricBadge(c.biometricStatus);
            const isSelected = selectedIds.includes(memberId);
            return (
              <div
                key={memberId}
                onClick={() => onViewProfile(memberId)}
                className={`border rounded-lg p-4 bg-white hover:border-slate-300 transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                  isSelected ? 'border-[#D62E1F] ring-1 ring-[#D62E1F]' : 'border-slate-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelectOne(memberId)}
                        aria-label={`Select ${c.name}`}
                        className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer shrink-0"
                      />
                      <div className="w-9 h-9 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-[#D62E1F] font-semibold text-sm shrink-0">
                        {c.name ? c.name.trim()[0].toUpperCase() : 'M'}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold text-slate-900 truncate">{c.name}</h3>
                        <p className="text-[13px] text-slate-500">ID: {c.clientId || '—'}</p>
                      </div>
                    </div>
                    {renderMemberMenu(
                      c,
                      <button
                        type="button"
                        aria-label={`Actions for ${c.name}`}
                        aria-haspopup="menu"
                        aria-expanded={openRowMenuId === memberId}
                        onClick={() => setOpenRowMenuId((prev) => (prev === memberId ? null : memberId))}
                        className="p-1.5 rounded-md hover:bg-slate-100 text-slate-500 cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 text-[13px] text-slate-600 pt-1 border-t border-slate-100">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Branch</span>
                      <span className="font-medium text-slate-800">{c.branch?.name || c.branch?.city || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Plan</span>
                      <span className="font-medium text-slate-800 truncate max-w-[140px]" title={c.membership?.planName || ''}>
                        {c.membership?.planName || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Expiry</span>
                      <span className="text-slate-800">{formatReadableDate(c.membership?.expiryDate)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <span className={`px-2 py-0.5 rounded-md text-[12px] font-medium border ${mBadge.cls}`}>
                      {mBadge.label}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md text-[12px] font-medium border ${bioBadge.cls}`}>
                      {bioBadge.label}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onViewProfile(memberId);
                  }}
                  className="w-full min-h-[34px] rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[13px] font-medium text-slate-700 cursor-pointer"
                >
                  View Profile
                </button>
              </div>
            );
          })}
        </div>
      ) : isDesktop ? (
          <div className="border border-slate-200 rounded-lg overflow-x-auto bg-white">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                <tr className="text-[13px] font-semibold text-slate-600">
                  <th className="py-3 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={toggleSelectAllPage}
                      aria-label="Select all members on this page"
                      className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer"
                    />
                  </th>
                  {visibleColumns.map((col) => {
                    const sortField = SORTABLE_COLUMN_FIELDS[col.key] || null;
                    const sortable = Boolean(sortField);
                    const isActiveSort = sortable && sortBy === sortField;
                    return (
                      <th key={col.key} className="py-3 px-3 whitespace-nowrap">
                        {sortable ? (
                          <button
                            type="button"
                            onClick={() => onSortChange(sortField)}
                            className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ${
                              isActiveSort ? 'text-[#D62E1F]' : ''
                            }`}
                          >
                            <span>{col.label}</span>
                            {isActiveSort ? (
                              sortOrder === 'asc' ? (
                                <ArrowUp className="w-3.5 h-3.5 text-[#D62E1F]" />
                              ) : (
                                <ArrowDown className="w-3.5 h-3.5 text-[#D62E1F]" />
                              )
                            ) : (
                              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                            )}
                          </button>
                        ) : (
                          col.label
                        )}
                      </th>
                    );
                  })}
                  <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {clients.map((c) => {
                  const memberId = c.id || c._id;
                  const isSelected = selectedIds.includes(memberId);
                  const rowPad = density === 'compact' ? 'py-2' : 'py-3.5';
                  return (
                    <tr
                      key={memberId}
                      onClick={() => onViewProfile(memberId)}
                      className={`transition-colors cursor-pointer ${
                        isSelected ? 'bg-red-50/40' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className={`${rowPad} pl-4 pr-2`} onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(memberId)}
                          aria-label={`Select ${c.name}`}
                          className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer"
                        />
                      </td>
                      {visibleColumns.map((col) => (
                        <td key={col.key} className={`${rowPad} px-3`}>
                          {renderCell(col.key, c)}
                        </td>
                      ))}
                      <td className={`${rowPad} pl-3 pr-4 text-right`} onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-end gap-1.5 relative">
                          <button
                            type="button"
                            onClick={() => onViewProfile(memberId)}
                            className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[13px] font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                          >
                            View Profile
                          </button>
                          {renderMemberMenu(
                            c,
                            <button
                              type="button"
                              aria-label={`More actions for ${c.name}`}
                              aria-haspopup="menu"
                              aria-expanded={openRowMenuId === memberId}
                              onClick={() => setOpenRowMenuId((prev) => (prev === memberId ? null : memberId))}
                              className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 cursor-pointer"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
      ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {clients.map((c) => {
              const memberId = c.id || c._id;
              const mBadge = getMembershipBadge(c.membership);
              const bioBadge = getBiometricBadge(c.biometricStatus);
              const isSelected = selectedIds.includes(memberId);
              return (
                <div
                  key={memberId}
                  onClick={() => onViewProfile(memberId)}
                  className={`border rounded-lg p-4 bg-white space-y-3 cursor-pointer ${
                    isSelected ? 'border-[#D62E1F] ring-1 ring-[#D62E1F]' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelectOne(memberId)}
                        aria-label={`Select ${c.name}`}
                        className="w-4 h-4 accent-[#D62E1F] rounded shrink-0"
                      />
                      <div className="w-9 h-9 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-[#D62E1F] font-semibold text-sm shrink-0">
                        {c.name ? c.name.trim()[0].toUpperCase() : 'M'}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-slate-900 truncate">{c.name}</div>
                        <div className="text-[13px] text-slate-500">
                          ID: {c.clientId || '—'} · {c.phone || '—'}
                        </div>
                      </div>
                    </div>
                    {renderMemberMenu(
                      c,
                      <button
                        type="button"
                        aria-label={`Actions for ${c.name}`}
                        aria-haspopup="menu"
                        aria-expanded={openRowMenuId === memberId}
                        onClick={() => setOpenRowMenuId((prev) => (prev === memberId ? null : memberId))}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md border border-slate-200 text-slate-600 cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] pt-2 border-t border-slate-100">
                    <span className="font-medium text-slate-700 truncate">{c.membership?.planName || 'No Plan'}</span>
                    <span className="text-slate-500">{formatReadableDate(c.membership?.expiryDate)}</span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <span className={`px-2 py-0.5 rounded-md text-[12px] font-medium border ${mBadge.cls}`}>{mBadge.label}</span>
                    <span className={`px-2 py-0.5 rounded-md text-[12px] font-medium border ${bioBadge.cls}`}>{bioBadge.label}</span>
                  </div>
                </div>
              );
            })}
          </div>
      )}

      {/* ── 11. PAGINATION FOOTER ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 text-[13px] text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Showing <strong className="text-slate-900">{startIndex}–{endIndex}</strong> of{' '}
            <strong className="text-slate-900">{totalCount}</strong> members
          </span>
          <label className="inline-flex items-center gap-1.5">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-md border border-slate-300 bg-white text-slate-800 text-[13px]"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[34px] px-3 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-4 h-4" />
            Previous
          </button>
          <span className="px-2 font-medium text-slate-800">
            Page {page} of {Math.max(1, totalPages)}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="min-h-[34px] px-3 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
          >
            Next
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
        </>
      )}

      {/* ── BULK ASSIGN TRAINER MODAL ── */}
      {bulkTrainerOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" onClick={() => !bulkBusy && setBulkTrainerOpen(false)}>
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[18px] font-semibold text-slate-900">Assign Trainer to {selectedIds.length} Member(s)</h3>
            <select
              value={bulkTrainerId}
              onChange={(e) => setBulkTrainerId(e.target.value)}
              className="w-full min-h-[40px] px-3 border border-slate-300 rounded-lg text-[14px] text-slate-800"
            >
              <option value="">Select a trainer...</option>
              <option value="UNASSIGNED">Unassign Trainer</option>
              {activeTrainers.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={bulkBusy} onClick={() => setBulkTrainerOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-[14px] font-medium text-slate-700 cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={!bulkTrainerId || bulkBusy}
                onClick={async () => {
                  setBulkBusy(true);
                  await onBulkAssignTrainer(selectedIds, bulkTrainerId);
                  setBulkBusy(false);
                  setBulkTrainerOpen(false);
                  setSelectedIds([]);
                }}
                className="px-4 py-2 rounded-lg bg-[#D62E1F] text-white text-[14px] font-semibold disabled:opacity-45 cursor-pointer"
              >
                {bulkBusy ? 'Assigning...' : 'Apply'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── BULK BIOMETRIC SYNC MODAL ── */}
      {bulkBioOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" onClick={() => !bulkBusy && setBulkBioOpen(false)}>
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-semibold text-slate-900">Sync {selectedIds.length} Member(s) to Biometric Devices</h3>
              <button type="button" onClick={() => setBulkBioOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[13px] text-slate-600">
              Select active biometric machines. Unified member IDs are preserved and duplicate mappings are prevented.
            </p>
            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
              {biometricDevices.filter((d) => d.isActive && !d.isDeleted).length === 0 ? (
                <div className="p-4 text-[13px] text-slate-500 text-center">No active biometric devices available.</div>
              ) : (
                biometricDevices
                  .filter((d) => d.isActive && !d.isDeleted)
                  .map((d) => (
                    <label key={d._id} className="flex items-center justify-between p-3 text-[13px] hover:bg-slate-50 cursor-pointer">
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={bulkDeviceIds.includes(d._id)}
                          onChange={() =>
                            setBulkDeviceIds((prev) =>
                              prev.includes(d._id) ? prev.filter((x) => x !== d._id) : [...prev, d._id]
                            )
                          }
                          className="w-4 h-4 accent-[#D62E1F]"
                        />
                        <span className="font-medium text-slate-900">{d.deviceName}</span>
                        <span className="text-slate-500">({d.serialNumber})</span>
                      </div>
                      <span className="text-[12px] text-slate-500">{d.branchId?.city || 'Branch'}</span>
                    </label>
                  ))
              )}
            </div>
            {bulkBioResult && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[13px] space-y-1">
                <div className="font-semibold text-slate-900">{bulkBioResult.message}</div>
                <div className="text-slate-600">
                  Queued: {bulkBioResult.queued} · Completed: {bulkBioResult.completed} · Failed: {bulkBioResult.failed} · Skipped: {bulkBioResult.skipped}
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={bulkBusy} onClick={() => setBulkBioOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-[14px] font-medium text-slate-700 cursor-pointer">
                Close
              </button>
              <button
                type="button"
                disabled={bulkDeviceIds.length === 0 || bulkBusy}
                onClick={async () => {
                  setBulkBusy(true);
                  const res = await onBulkSyncBiometric(selectedIds, bulkDeviceIds);
                  if (res) setBulkBioResult(res);
                  setBulkBusy(false);
                }}
                className="px-4 py-2 rounded-lg bg-[#D62E1F] text-white text-[14px] font-semibold disabled:opacity-45 cursor-pointer"
              >
                {bulkBusy ? 'Syncing...' : 'Start Sync'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── BULK ARCHIVE CONFIRM MODAL ── */}
      {bulkArchiveOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" onClick={() => !bulkBusy && setBulkArchiveOpen(false)}>
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[18px] font-semibold text-slate-900">Archive {selectedIds.length} Member(s)?</h3>
            <p className="text-[13px] text-slate-600">
              Archived members will be marked inactive and will no longer have active portal access. Historical attendance, memberships, and payment records will remain intact.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={bulkBusy} onClick={() => setBulkArchiveOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-[14px] font-medium text-slate-700 cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={async () => {
                  setBulkBusy(true);
                  await onBulkArchive(selectedIds);
                  setBulkBusy(false);
                  setBulkArchiveOpen(false);
                  setSelectedIds([]);
                }}
                className="px-4 py-2 rounded-lg bg-[#D62E1F] text-white text-[14px] font-semibold disabled:opacity-45 cursor-pointer"
              >
                {bulkBusy ? 'Archiving...' : 'Archive Members'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
