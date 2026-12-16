import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Plus,
  SlidersHorizontal,
  Columns3,
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  X,
  Eye,
  Edit3,
  Fingerprint,
  UserCheck,
  PauseCircle,
  Ban,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Users,
} from 'lucide-react';
import PortalActionMenu from '../Common/PortalActionMenu.jsx';
import SortDropdown, { SortColumnHeader } from '../Common/SortDropdown.jsx';
import TrainerAvatar, { resolveMediaUrl } from '../UI/TrainerAvatar.jsx';
import { SkeletonTable } from '../UI/LoadingSystem.jsx';
import useMediaQuery from '../../hooks/useMediaQuery.js';

export const DEFAULT_EMPLOYEE_COLUMNS = [
  { key: 'employee', label: 'Employee', visible: true, locked: true },
  { key: 'phone', label: 'Phone Number', visible: true },
  { key: 'department', label: 'Department', visible: true },
  { key: 'designation', label: 'Designation', visible: true },
  { key: 'branch', label: 'Branch', visible: true },
  { key: 'biometricStatus', label: 'Biometric Status', visible: true },
  { key: 'employmentStatus', label: 'Employee Status', visible: true },
  { key: 'biometricUserId', label: 'Biometric ID', visible: false },
  { key: 'joiningDate', label: 'Joining Date', visible: false },
  { key: 'email', label: 'Email', visible: false },
];

export const ACTIVE_EMPLOYEE_SORT_OPTIONS = [
  { id: 'createdAt_desc', label: 'Registration date (newest)', sortBy: 'createdAt', sortOrder: 'desc' },
  { id: 'createdAt_asc', label: 'Registration date (oldest)', sortBy: 'createdAt', sortOrder: 'asc' },
  { id: 'employeeId_asc', label: 'Employee ID (ascending)', sortBy: 'employeeId', sortOrder: 'asc' },
  { id: 'employeeId_desc', label: 'Employee ID (descending)', sortBy: 'employeeId', sortOrder: 'desc' },
  { id: 'fullName_asc', label: 'Employee name (A–Z)', sortBy: 'fullName', sortOrder: 'asc' },
  { id: 'fullName_desc', label: 'Employee name (Z–A)', sortBy: 'fullName', sortOrder: 'desc' },
  { id: 'joiningDate_desc', label: 'Joining date (newest)', sortBy: 'joiningDate', sortOrder: 'desc' },
  { id: 'joiningDate_asc', label: 'Joining date (oldest)', sortBy: 'joiningDate', sortOrder: 'asc' },
  { id: 'department_asc', label: 'Department (A–Z)', sortBy: 'department', sortOrder: 'asc' },
  { id: 'department_desc', label: 'Department (Z–A)', sortBy: 'department', sortOrder: 'desc' },
  { id: 'designation_asc', label: 'Designation', sortBy: 'designation', sortOrder: 'asc', singleDirection: true },
  { id: 'branch_asc', label: 'Branch', sortBy: 'branch', sortOrder: 'asc', singleDirection: true },
  { id: 'employmentStatus_asc', label: 'Employee status', sortBy: 'employmentStatus', sortOrder: 'asc', singleDirection: true },
  { id: 'biometricUserId_asc', label: 'Biometric ID', sortBy: 'biometricUserId', sortOrder: 'asc', singleDirection: true },
  { id: 'biometricEnrollmentStatus_asc', label: 'Biometric enrollment status', sortBy: 'biometricEnrollmentStatus', sortOrder: 'asc', singleDirection: true },
];

export const DELETED_EMPLOYEE_SORT_OPTIONS = [
  { id: 'deletedAt_desc', label: 'Deletion date (newest)', sortBy: 'deletedAt', sortOrder: 'desc' },
  { id: 'deletedAt_asc', label: 'Deletion date (oldest)', sortBy: 'deletedAt', sortOrder: 'asc' },
  { id: 'employeeId_asc', label: 'Employee ID (ascending)', sortBy: 'employeeId', sortOrder: 'asc' },
  { id: 'employeeId_desc', label: 'Employee ID (descending)', sortBy: 'employeeId', sortOrder: 'desc' },
  { id: 'fullName_asc', label: 'Employee name (A–Z)', sortBy: 'fullName', sortOrder: 'asc' },
  { id: 'fullName_desc', label: 'Employee name (Z–A)', sortBy: 'fullName', sortOrder: 'desc' },
  { id: 'createdAt_desc', label: 'Registration date (newest)', sortBy: 'createdAt', sortOrder: 'desc' },
  { id: 'createdAt_asc', label: 'Registration date (oldest)', sortBy: 'createdAt', sortOrder: 'asc' },
];

const SORTABLE_COLUMN_FIELDS = {
  employee: 'fullName',
  department: 'department',
  designation: 'designation',
  branch: 'branch',
  biometricStatus: 'biometricEnrollmentStatus',
  employmentStatus: 'employmentStatus',
  biometricUserId: 'biometricUserId',
  joiningDate: 'joiningDate',
};

const getStatusBadge = (status) => {
  switch (String(status || '').toUpperCase()) {
    case 'ACTIVE':
      return { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'ON_LEAVE':
      return { label: 'On Leave', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'SUSPENDED':
      return { label: 'Suspended', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'TERMINATED':
      return { label: 'Terminated', cls: 'bg-red-50 text-red-700 border-red-200' };
    case 'RESIGNED':
      return { label: 'Resigned', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    default:
      return { label: 'Inactive', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
};

const getBiometricBadge = (status) => {
  switch (String(status || '').toUpperCase()) {
    case 'VERIFIED':
      return { label: 'Enrolled', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'PENDING_VERIFICATION':
      return { label: 'Awaiting Scan', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'LINKED':
      return { label: 'Device Ready', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'ERROR':
      return { label: 'Sync Failed', cls: 'bg-red-50 text-red-700 border-red-200' };
    default:
      return { label: 'Not Configured', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
};

const ACCESS_STATUS_LABELS = {
  PENDING_RESTRICTION: { label: 'Restricting access', cls: 'text-amber-700' },
  PENDING_REVOCATION: { label: 'Revoking access', cls: 'text-amber-700' },
  PENDING_RESTORATION: { label: 'Restoring access', cls: 'text-sky-700' },
  UNSUPPORTED_DEVICE: { label: 'Manual device', cls: 'text-slate-500' },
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

export default function EmployeeDirectoryView({
  viewMode,
  onSwitchViewMode,
  overview,
  employees,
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
  departmentFilter,
  setDepartmentFilter,
  designationFilter,
  setDesignationFilter,
  statusFilter,
  setStatusFilter,
  biometricFilter,
  setBiometricFilter,
  quickFilterKey,
  onSelectQuickFilter,
  hasActiveFilters,
  onResetFilters,
  branches = [],
  feedback,
  setFeedback,
  selectedIds,
  selectAllMatching,
  setSelectAllMatching,
  onToggleRow,
  onToggleSelectAllPage,
  onClearSelection,
  onOpenAddEmployee,
  onViewEmployee,
  onEditEmployee,
  onOpenStatusModal,
  onSyncBiometric,
  onDeleteEmployee,
  onRestoreEmployee,
  onPermanentDeleteEmployee,
  onOpenBulkModal,
  storageKeyPrefix = 'gymos_employee_dir_v1',
}) {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [density, setDensity] = useState(() => {
    try {
      return localStorage.getItem(`${storageKeyPrefix}_density`) || 'comfortable';
    } catch {
      return 'comfortable';
    }
  });
  const [columns, setColumns] = useState(() => {
    try {
      const saved = localStorage.getItem(`${storageKeyPrefix}_cols`);
      if (saved) {
        const parsed = JSON.parse(saved);
        const valid = parsed
          .filter((c) => DEFAULT_EMPLOYEE_COLUMNS.some((d) => d.key === c.key))
          .map((c) => ({ ...DEFAULT_EMPLOYEE_COLUMNS.find((d) => d.key === c.key), visible: Boolean(c.visible) }));
        for (const d of DEFAULT_EMPLOYEE_COLUMNS) {
          if (!valid.some((v) => v.key === d.key)) valid.push(d);
        }
        if (valid.length > 0) return valid;
      }
    } catch {}
    return DEFAULT_EMPLOYEE_COLUMNS;
  });

  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [showColumnSettings, setShowColumnSettings] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState(null);
  const colMenuRef = useRef(null);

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

  const visibleColumns = columns.filter((c) => c.visible || c.locked);

  const toggleColumn = (key) => {
    setColumns((prev) =>
      prev.map((c) => (c.key === key && !c.locked ? { ...c, visible: !c.visible } : c))
    );
  };

  const moveColumn = (idx, dir) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= columns.length) return;
    setColumns((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const pageIds = employees.map((e) => e._id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
  const effectiveSelectedCount = selectAllMatching ? totalCount : selectedIds.length;

  const summaryItems = [
    { key: 'ALL', label: 'Total Employees', value: overview.totalEmployees ?? 0, accent: 'text-slate-900' },
    { key: 'ACTIVE', label: 'Active Employees', value: overview.activeEmployees ?? 0, accent: 'text-emerald-700' },
    { key: 'SUSPENDED', label: 'Suspended Employees', value: overview.suspendedEmployees ?? 0, accent: 'text-amber-700' },
    { key: 'INACTIVE_OR_TERMINATED', label: 'Inactive / Terminated', value: overview.inactiveEmployees ?? 0, accent: 'text-red-700' },
    { key: 'NO_BIOMETRIC', label: 'No Biometric', value: overview.withoutBiometricId ?? 0, accent: 'text-slate-700' },
  ];

  const quickFilterPills = [
    { key: 'ALL', label: 'All Employees' },
    { key: 'ACTIVE', label: 'Active' },
    { key: 'SUSPENDED', label: 'Suspended' },
    { key: 'INACTIVE_OR_TERMINATED', label: 'Inactive / Terminated' },
    { key: 'NO_BIOMETRIC', label: 'No Biometric' },
  ];

  const renderEmployeeCell = (emp, colKey) => {
    switch (colKey) {
      case 'employee': {
        return (
          <div className="flex items-center gap-3 min-w-[200px]">
            <TrainerAvatar
              name={emp.fullName}
              src={resolveMediaUrl(emp.profilePhoto)}
              size="sm"
            />
            <div className="min-w-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onViewEmployee(emp);
                }}
                className="text-[14px] font-semibold text-slate-900 hover:text-[#D62E1F] transition-colors truncate block text-left cursor-pointer"
              >
                {emp.fullName}
              </button>
              <div className="text-[12px] font-mono text-slate-500 mt-0.5 truncate">
                {emp.employeeId || '—'}
              </div>
            </div>
          </div>
        );
      }
      case 'phone':
        return <span className="text-[13px] text-slate-700 whitespace-nowrap">{emp.phone || '—'}</span>;
      case 'department':
        return <span className="text-[13px] text-slate-700 whitespace-nowrap">{emp.department || '—'}</span>;
      case 'designation':
        return <span className="text-[13px] text-slate-700 whitespace-nowrap">{emp.designation || '—'}</span>;
      case 'branch':
        return (
          <span className="text-[13px] text-slate-700 whitespace-nowrap">
            {emp.branchId?.city || emp.branchId?.name || '—'}
          </span>
        );
      case 'biometricStatus': {
        const bio = getBiometricBadge(emp.biometricEnrollmentStatus);
        const accessInfo = ACCESS_STATUS_LABELS[emp.biometricAccessStatus];
        return (
          <div className="space-y-0.5 whitespace-nowrap">
            <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-medium border ${bio.cls}`}>
              {bio.label}
            </span>
            {emp.biometricUserId && (
              <div className="text-[11px] font-mono text-slate-500">
                PIN {emp.biometricUserId}
                {emp.assignedDeviceId?.deviceName ? ` · ${emp.assignedDeviceId.deviceName}` : ''}
              </div>
            )}
            {accessInfo && (
              <div className={`text-[11px] ${accessInfo.cls}`}>{accessInfo.label}</div>
            )}
          </div>
        );
      }
      case 'employmentStatus': {
        const st = getStatusBadge(emp.employmentStatus);
        return (
          <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-medium border whitespace-nowrap ${st.cls}`}>
            {st.label}
          </span>
        );
      }
      case 'biometricUserId':
        return <span className="text-[13px] font-mono text-slate-700 whitespace-nowrap">{emp.biometricUserId || '—'}</span>;
      case 'joiningDate':
        return <span className="text-[13px] text-slate-600 whitespace-nowrap">{formatReadableDate(emp.joiningDate)}</span>;
      case 'email':
        return <span className="text-[13px] text-slate-600 whitespace-nowrap">{emp.email || '—'}</span>;
      default:
        return '—';
    }
  };

  const renderRowMenu = (emp) => {
    const isMenuOpen = openRowMenuId === emp._id;
    const isActive = emp.employmentStatus === 'ACTIVE';
    const isTerminated = ['TERMINATED', 'RESIGNED'].includes(emp.employmentStatus);

    return (
      <PortalActionMenu
        open={isMenuOpen}
        onClose={() => setOpenRowMenuId(null)}
        trigger={
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpenRowMenuId(isMenuOpen ? null : emp._id);
            }}
            aria-label={`Actions for ${emp.fullName}`}
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        }
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onViewEmployee(emp);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer text-left"
        >
          <Eye className="w-4 h-4 text-slate-400" />
          View Profile
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onEditEmployee(emp);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer text-left"
        >
          <Edit3 className="w-4 h-4 text-slate-400" />
          Edit Employee
        </button>
        {emp.biometricUserId && emp.assignedDeviceId && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenRowMenuId(null);
              onSyncBiometric(emp);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer text-left"
          >
            <Fingerprint className="w-4 h-4 text-slate-400" />
            Sync Biometric
          </button>
        )}
        <div className="my-1 border-t border-slate-100" />
        {isActive ? (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenRowMenuId(null);
              onOpenStatusModal(emp, 'suspend');
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-amber-700 hover:bg-amber-50 cursor-pointer text-left"
          >
            <PauseCircle className="w-4 h-4" />
            Suspend Employee
          </button>
        ) : (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenRowMenuId(null);
              onOpenStatusModal(emp, 'reactivate');
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-emerald-700 hover:bg-emerald-50 cursor-pointer text-left"
          >
            <UserCheck className="w-4 h-4" />
            Activate Employee
          </button>
        )}
        {!isTerminated && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenRowMenuId(null);
              onOpenStatusModal(emp, 'terminate');
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-red-600 hover:bg-red-50 cursor-pointer text-left"
          >
            <Ban className="w-4 h-4" />
            Terminate
          </button>
        )}
        <div className="my-1 border-t border-slate-100" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenRowMenuId(null);
            onDeleteEmployee(emp);
          }}
          className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium text-red-600 hover:bg-red-50 cursor-pointer text-left"
        >
          <Trash2 className="w-4 h-4 text-red-500" />
          Delete Employee
        </button>
      </PortalActionMenu>
    );
  };

  const startIdx = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIdx = Math.min(totalCount, page * pageSize);

  return (
    <div
      className="bg-white text-slate-900 rounded-xl border border-slate-200 p-4 sm:p-6 space-y-5 min-w-0"
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      {/* ── PAGE HEADER ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-[26px] sm:text-[28px] font-bold text-slate-900 tracking-tight leading-tight">
              Employees
            </h1>
            <span className="text-[13px] font-medium text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-md">
              {overview.totalEmployees ?? totalCount} registered
            </span>
          </div>
          <p className="text-[13px] text-slate-600 mt-1">
            Manage employee profiles, branch assignments, status lifecycle, and biometric door access.
          </p>
        </div>

        {viewMode === 'active' && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAddEmployee}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-[14px] font-semibold text-white bg-[#D62E1F] hover:bg-[#B82518] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Employee
            </button>
          </div>
        )}
      </div>

      {/* ── DIRECTORY VIEW TABS (EMPLOYEES vs DELETED EMPLOYEES) ── */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => onSwitchViewMode('active')}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
            viewMode === 'active'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <span>Employees</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
              viewMode === 'active' ? 'bg-white/15 text-white' : 'bg-slate-200 text-slate-700'
            }`}
          >
            {overview.totalEmployees ?? 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenRowMenuId(null);
            onSwitchViewMode('deleted');
          }}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
            viewMode === 'deleted'
              ? 'bg-[#D62E1F] text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Deleted Employees</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
              viewMode === 'deleted' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
            }`}
          >
            {overview.deletedEmployees ?? 0}
          </span>
        </button>
      </div>

      {/* ── FEEDBACK & ERROR BANNERS ── */}
      {feedback && (
        <div
          role="status"
          className={`rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-[13px] border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-[13px] border bg-red-50 border-red-200 text-red-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="text-[12px] font-semibold underline cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* ── COMPACT HORIZONTAL STATISTICS SECTION (ACTIVE MODE) ── */}
      {viewMode === 'active' && (
        <div className="grid grid-cols-2 sm:grid-cols-5 border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/60 overflow-hidden">
          {summaryItems.map((item) => {
            const isSelected = quickFilterKey === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelectQuickFilter(item.key)}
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
      )}

      {/* ── SEARCH, FILTERS & VIEW TOOLBAR ── */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Search + Branch */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-0 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name, employee ID, biometric ID, or phone..."
                aria-label="Search employees"
                className="w-full min-h-[38px] pl-9 pr-9 py-1.5 bg-white border border-slate-300 rounded-lg text-[14px] text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#D62E1F] focus:ring-1 focus:ring-[#D62E1F]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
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

          {/* Controls: Filters, Sort by, Columns, Density */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {viewMode === 'active' && (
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
            )}

            <SortDropdown
              title={viewMode === 'deleted' ? 'Sort Deleted Employees' : 'Sort Employees'}
              options={viewMode === 'deleted' ? DELETED_EMPLOYEE_SORT_OPTIONS : ACTIVE_EMPLOYEE_SORT_OPTIONS}
              sortBy={sortBy}
              sortOrder={sortOrder}
              defaultSortBy={viewMode === 'deleted' ? 'deletedAt' : 'createdAt'}
              defaultSortOrder="desc"
              onChange={onSortChange}
              onReset={onResetSort}
            />

            {viewMode === 'active' && (
              <div className="relative" ref={colMenuRef} onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setShowColumnSettings((p) => !p)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Columns3 className="w-3.5 h-3.5" />
                  Columns
                </button>
                {showColumnSettings && (
                  <div className="absolute right-0 top-full mt-1.5 z-50 w-72 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-lg shadow-lg p-3 space-y-2">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="text-[13px] font-semibold text-slate-900">Customize Columns</span>
                      <button
                        type="button"
                        onClick={() => setColumns(DEFAULT_EMPLOYEE_COLUMNS)}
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
            )}

            {isDesktop && (
              <select
                aria-label="Table density"
                value={density}
                onChange={(e) => setDensity(e.target.value)}
                className="min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-700 cursor-pointer"
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            )}
          </div>
        </div>

        {/* Quick-filter pills */}
        {viewMode === 'active' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {quickFilterPills.map((p) => {
                const active = quickFilterKey === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => onSelectQuickFilter(p.key)}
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
        )}

        {/* Advanced Filters Dropdown Panel */}
        {viewMode === 'active' && showAdvancedFilters && (
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[13px]">
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Department</label>
              <select
                value={departmentFilter}
                onChange={(e) => {
                  setDepartmentFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">All Departments</option>
                {(overview.departments || []).map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Designation</label>
              <select
                value={designationFilter}
                onChange={(e) => {
                  setDesignationFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">All Designations</option>
                {(overview.designations || []).map((des) => (
                  <option key={des} value={des}>
                    {des}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Employment Status</label>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="ON_LEAVE">On Leave</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="INACTIVE">Inactive</option>
                <option value="RESIGNED">Resigned</option>
                <option value="TERMINATED">Terminated</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-600 mb-1">Biometric Status</label>
              <select
                value={biometricFilter}
                onChange={(e) => {
                  setBiometricFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[36px] px-2.5 bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">All Biometric Statuses</option>
                <option value="VERIFIED">Enrolled</option>
                <option value="PENDING_VERIFICATION">Awaiting Scan</option>
                <option value="LINKED">Device Ready</option>
                <option value="ERROR">Sync Failed</option>
                <option value="NO_BIOMETRIC">No Biometric ID</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* ── BULK ACTION TOOLBAR ── */}
      {effectiveSelectedCount > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900">
              {effectiveSelectedCount} employee{effectiveSelectedCount === 1 ? '' : 's'} selected
            </span>
            {allPageSelected && !selectAllMatching && totalCount > pageIds.length && (
              <button
                type="button"
                onClick={() => setSelectAllMatching(true)}
                className="text-[#D62E1F] font-medium hover:underline cursor-pointer"
              >
                Select all {totalCount} matching
              </button>
            )}
            <button
              type="button"
              onClick={onClearSelection}
              className="text-slate-500 hover:text-slate-800 underline cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'active' ? (
              <>
                <button
                  type="button"
                  onClick={() => onOpenBulkModal('SUSPEND')}
                  className="px-3 py-1.5 rounded-md border border-amber-200 bg-amber-50 text-amber-800 font-medium hover:bg-amber-100 cursor-pointer"
                >
                  Suspend
                </button>
                <button
                  type="button"
                  onClick={() => onOpenBulkModal('ACTIVATE')}
                  className="px-3 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 font-medium hover:bg-emerald-100 cursor-pointer"
                >
                  Activate
                </button>
                <button
                  type="button"
                  onClick={() => onOpenBulkModal('SYNC_BIOMETRIC')}
                  className="px-3 py-1.5 rounded-md border border-sky-200 bg-sky-50 text-sky-800 font-medium hover:bg-sky-100 cursor-pointer"
                >
                  Biometric Sync
                </button>
                <button
                  type="button"
                  onClick={() => onOpenBulkModal('SOFT_DELETE')}
                  className="px-3 py-1.5 rounded-md border border-red-200 bg-red-50 text-red-700 font-medium hover:bg-red-100 cursor-pointer"
                >
                  Delete
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenBulkModal('RESTORE')}
                  className="px-3 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 font-medium hover:bg-emerald-100 cursor-pointer"
                >
                  Restore Selected
                </button>
                <button
                  type="button"
                  onClick={() => onOpenBulkModal('PERMANENT_DELETE')}
                  className="px-3 py-1.5 rounded-md border border-red-200 bg-red-50 text-red-700 font-medium hover:bg-red-100 cursor-pointer"
                >
                  Delete Permanently
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── TABLE / MOBILE CARDS / LOADING / EMPTY ── */}
      {loading ? (
        <SkeletonTable rows={6} columns={7} />
      ) : employees.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 py-14 px-6 text-center">
          <Users className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <div className="text-[15px] font-semibold text-slate-900">
            {viewMode === 'deleted' ? 'No deleted employees' : 'No employees found'}
          </div>
          <p className="text-[13px] text-slate-500 mt-1 max-w-md mx-auto">
            {viewMode === 'deleted'
              ? 'Deleted employees appear here for recovery or permanent removal.'
              : 'Adjust your search or filters, or add a new employee to get started.'}
          </p>
          {viewMode === 'active' && hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Filters
            </button>
          )}
        </div>
      ) : !isDesktop ? (
        <div className="space-y-2.5">
          {employees.map((emp) => {
            const isSelected = selectAllMatching || selectedIds.includes(emp._id);
            const statusInfo = getStatusBadge(
              viewMode === 'deleted' ? emp.previousEmploymentStatus || 'INACTIVE' : emp.employmentStatus
            );
            const bioInfo = getBiometricBadge(emp.biometricEnrollmentStatus);

            return (
              <div
                key={emp._id}
                className={`rounded-lg border p-3.5 space-y-2.5 transition-colors ${
                  isSelected ? 'border-[#D62E1F] bg-red-50/20' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleRow(emp._id)}
                      aria-label={`Select ${emp.fullName}`}
                      className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer shrink-0"
                    />
                    <TrainerAvatar name={emp.fullName} src={resolveMediaUrl(emp.profilePhoto)} size="sm" />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onViewEmployee(emp)}
                        className="text-[14px] font-semibold text-slate-900 hover:text-[#D62E1F] truncate block text-left cursor-pointer"
                      >
                        {emp.fullName}
                      </button>
                      <div className="text-[12px] font-mono text-slate-500">
                        {emp.employeeId} · {emp.phone || '—'}
                      </div>
                    </div>
                  </div>
                  {viewMode === 'active' && renderRowMenu(emp)}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-600">
                  <span>{emp.department || '—'}</span>
                  <span>·</span>
                  <span>{emp.designation || '—'}</span>
                  <span>·</span>
                  <span>{emp.branchId?.city || emp.branchId?.name || '—'}</span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-medium border ${statusInfo.cls}`}>
                      {statusInfo.label}
                    </span>
                    {viewMode === 'active' ? (
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-medium border ${bioInfo.cls}`}>
                        {bioInfo.label}
                      </span>
                    ) : (
                      <span className="text-[12px] text-slate-500">
                        Deleted {formatReadableDate(emp.deletedAt)}
                      </span>
                    )}
                  </div>

                  {viewMode === 'deleted' && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onRestoreEmployee(emp)}
                        className="px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-[12px] font-medium cursor-pointer"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => onPermanentDeleteEmployee(emp)}
                        className="px-2.5 py-1 rounded-md border border-red-200 bg-red-50 text-red-700 text-[12px] font-medium cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : viewMode === 'deleted' ? (
        <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr className="text-[13px] font-semibold text-slate-600">
                <th className="py-3 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={onToggleSelectAllPage}
                    aria-label="Select all deleted employees on this page"
                    className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer"
                  />
                </th>
                <th className="py-3 px-3 whitespace-nowrap">
                  <SortColumnHeader
                    label="Employee"
                    field="fullName"
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={onSortChange}
                  />
                </th>
                <th className="py-3 px-3 whitespace-nowrap">Department &amp; Role</th>
                <th className="py-3 px-3 whitespace-nowrap">Branch</th>
                <th className="py-3 px-3 whitespace-nowrap">
                  <SortColumnHeader
                    label="Deleted On"
                    field="deletedAt"
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                    onSort={onSortChange}
                  />
                </th>
                <th className="py-3 px-3 whitespace-nowrap">Previous Status</th>
                <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((emp) => {
                const isSelected = selectAllMatching || selectedIds.includes(emp._id);
                const prevStatus = getStatusBadge(emp.previousEmploymentStatus || 'INACTIVE');
                const rowPad = density === 'compact' ? 'py-2' : 'py-3.5';
                return (
                  <tr
                    key={emp._id}
                    className={`transition-colors ${isSelected ? 'bg-red-50/40' : 'hover:bg-slate-50'}`}
                  >
                    <td className={`${rowPad} pl-4 pr-2`}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleRow(emp._id)}
                        aria-label={`Select ${emp.fullName}`}
                        className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer"
                      />
                    </td>
                    <td className={`${rowPad} px-3`}>{renderEmployeeCell(emp, 'employee')}</td>
                    <td className={`${rowPad} px-3`}>
                      <div className="text-[13px] font-medium text-slate-800">{emp.department || '—'}</div>
                      <div className="text-[12px] text-slate-500">{emp.designation || '—'}</div>
                    </td>
                    <td className={`${rowPad} px-3`}>{renderEmployeeCell(emp, 'branch')}</td>
                    <td className={`${rowPad} px-3 text-[13px] text-slate-600 whitespace-nowrap`}>
                      {formatReadableDate(emp.deletedAt)}
                    </td>
                    <td className={`${rowPad} px-3`}>
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-medium border ${prevStatus.cls}`}>
                        {prevStatus.label}
                      </span>
                    </td>
                    <td className={`${rowPad} pl-3 pr-4 text-right whitespace-nowrap`}>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onRestoreEmployee(emp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-[12px] font-medium hover:bg-emerald-100 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => onPermanentDeleteEmployee(emp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 bg-red-50 text-red-700 text-[12px] font-medium hover:bg-red-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="border border-slate-200 rounded-lg overflow-x-auto bg-white">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr className="text-[13px] font-semibold text-slate-600">
                <th className="py-3 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={onToggleSelectAllPage}
                    aria-label="Select all employees on this page"
                    className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer"
                  />
                </th>
                {visibleColumns.map((col) => {
                  const sortField = SORTABLE_COLUMN_FIELDS[col.key] || null;
                  return (
                    <th key={col.key} className="py-3 px-3 whitespace-nowrap">
                      {sortField ? (
                        <SortColumnHeader
                          label={col.label}
                          field={sortField}
                          sortBy={sortBy}
                          sortOrder={sortOrder}
                          onSort={onSortChange}
                        />
                      ) : (
                        col.label
                      )}
                    </th>
                  );
                })}
                <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap sticky right-0 bg-slate-50">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((emp) => {
                const isSelected = selectAllMatching || selectedIds.includes(emp._id);
                const rowPad = density === 'compact' ? 'py-2' : 'py-3.5';
                return (
                  <tr
                    key={emp._id}
                    onClick={() => onViewEmployee(emp)}
                    className={`transition-colors cursor-pointer ${
                      isSelected ? 'bg-red-50/40' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className={`${rowPad} pl-4 pr-2`} onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleRow(emp._id)}
                        aria-label={`Select ${emp.fullName}`}
                        className="w-4 h-4 accent-[#D62E1F] rounded cursor-pointer"
                      />
                    </td>
                    {visibleColumns.map((col) => (
                      <td key={col.key} className={`${rowPad} px-3`}>
                        {renderEmployeeCell(emp, col.key)}
                      </td>
                    ))}
                    <td
                      className={`${rowPad} pl-3 pr-4 text-right whitespace-nowrap sticky right-0 ${
                        isSelected ? 'bg-red-50/40' : 'bg-white'
                      }`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {renderRowMenu(emp)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── PAGINATION FOOTER ── */}
      {totalCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 text-[13px] text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Showing <strong className="text-slate-900">{startIdx}</strong>–
              <strong className="text-slate-900">{endIdx}</strong> of{' '}
              <strong className="text-slate-900">{totalCount}</strong>
            </span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-md border border-slate-300 bg-white text-[13px] text-slate-700 cursor-pointer"
            >
              <option value={15}>15 / page</option>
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
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-default"
            >
              <ChevronLeft className="w-4 h-4" />
              Prev
            </button>
            <span className="px-2.5 text-[13px] font-medium text-slate-700">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-default"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
