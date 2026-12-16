import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Users,
  UserCheck,
  UserX,
  Fingerprint,
  Plus,
  Search,
  Eye,
  Edit3,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  CheckCircle2,
  X,
  MoreVertical,
  PauseCircle,
  Ban,
  Trash2,
  CalendarCheck,
} from 'lucide-react';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import { SkeletonTable } from '../../components/UI/LoadingSystem.jsx';
import TrainerAvatar, { resolveMediaUrl } from '../../components/UI/TrainerAvatar.jsx';
import EmployeeFormModal from '../../components/Admin/EmployeeFormModal.jsx';
import EmployeeStatusModal from '../../components/Admin/EmployeeStatusModal.jsx';
import BulkEmployeeJobModal from '../../components/Admin/BulkEmployeeJobModal.jsx';
import employeeService from '../../services/employeeService.js';
import biometricService from '../../services/biometricService.js';
import SortDropdown, { SortColumnHeader } from '../../components/Common/SortDropdown.jsx';

const EMPLOYEE_SORT_STORAGE_KEY = 'mm_employees_sort_state';

const ACTIVE_EMPLOYEE_SORT_OPTIONS = [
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

const DELETED_EMPLOYEE_SORT_OPTIONS = [
  { id: 'deletedAt_desc', label: 'Deletion date (newest)', sortBy: 'deletedAt', sortOrder: 'desc' },
  { id: 'deletedAt_asc', label: 'Deletion date (oldest)', sortBy: 'deletedAt', sortOrder: 'asc' },
  { id: 'employeeId_asc', label: 'Employee ID (ascending)', sortBy: 'employeeId', sortOrder: 'asc' },
  { id: 'employeeId_desc', label: 'Employee ID (descending)', sortBy: 'employeeId', sortOrder: 'desc' },
  { id: 'fullName_asc', label: 'Employee name (A–Z)', sortBy: 'fullName', sortOrder: 'asc' },
  { id: 'fullName_desc', label: 'Employee name (Z–A)', sortBy: 'fullName', sortOrder: 'desc' },
  { id: 'createdAt_desc', label: 'Registration date (newest)', sortBy: 'createdAt', sortOrder: 'desc' },
  { id: 'createdAt_asc', label: 'Registration date (oldest)', sortBy: 'createdAt', sortOrder: 'asc' },
];

function readSavedEmployeeSort() {
  try {
    const raw = sessionStorage.getItem(EMPLOYEE_SORT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        active: parsed.active || { sortBy: 'createdAt', sortOrder: 'desc' },
        deleted: parsed.deleted || { sortBy: 'deletedAt', sortOrder: 'desc' },
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    active: { sortBy: 'createdAt', sortOrder: 'desc' },
    deleted: { sortBy: 'deletedAt', sortOrder: 'desc' },
  };
}

const BIOMETRIC_BADGE_MAP = {
  NOT_LINKED: { label: 'Not configured', cls: 'bg-[#1E1E24] text-[#9A9A9A] border-[#2A2A32]' },
  LINKED: { label: 'Device user registered', cls: 'bg-sky-500/10 text-sky-400 border-sky-500/30' },
  PENDING_VERIFICATION: { label: 'Awaiting biometric enrollment', cls: 'bg-amber-500/10 text-amber-400 border-amber-500/30' },
  VERIFIED: { label: 'Enrolled', cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' },
  ERROR: { label: 'Sync failed', cls: 'bg-red-500/10 text-red-400 border-red-500/30' },
};

const ACCESS_STATUS_LABELS = {
  PENDING_RESTRICTION: { label: 'Pending access restriction', cls: 'text-amber-400' },
  PENDING_REVOCATION: { label: 'Pending access revocation', cls: 'text-amber-400' },
  PENDING_RESTORATION: { label: 'Pending access restoration', cls: 'text-sky-400' },
  UNSUPPORTED_DEVICE: { label: 'Device access control unsupported', cls: 'text-[#9CA0A8]' },
  SYNC_FAILED: { label: 'Access sync failed', cls: 'text-red-400' },
};

const STATUS_BADGE_MAP = {
  ACTIVE: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  ON_LEAVE: 'bg-sky-500/10 text-sky-400 border-sky-500/30',
  SUSPENDED: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
  INACTIVE: 'bg-[#1E1E24] text-[#9A9A9A] border-[#353535]',
  RESIGNED: 'bg-[#1E1E24] text-[#9A9A9A] border-[#353535]',
  TERMINATED: 'bg-red-500/10 text-red-400 border-red-500/30',
};

export default function Employees({ onNavigate }) {
  const { selectedBranch, branches } = useAdmin();

  const [viewMode, setViewMode] = useState('active'); // 'active' | 'deleted'
  const [overview, setOverview] = useState({
    totalEmployees: 0,
    activeEmployees: 0,
    suspendedEmployees: 0,
    inactiveEmployees: 0,
    deletedEmployees: 0,
    withoutBiometricId: 0,
    departments: [],
  });
  const [employees, setEmployees] = useState([]);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);

  // Filters & pagination
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState(selectedBranch || 'ALL');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState(() => {
    const st = String(searchParams.get('status') || '').toUpperCase();
    return ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'TERMINATED'].includes(st) ? st : 'ALL';
  });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [sortPrefs, setSortPrefs] = useState(readSavedEmployeeSort);
  const activeSort = viewMode === 'deleted' ? sortPrefs.deleted : sortPrefs.active;
  const sortBy = activeSort.sortBy;
  const sortOrder = activeSort.sortOrder;

  // Selection & Bulk actions
  const [selectedIds, setSelectedIds] = useState([]);
  const [selectAllMatching, setSelectAllMatching] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);

  // Modals
  const [formModal, setFormModal] = useState({ open: false, mode: 'create', employee: null });
  const [statusModal, setStatusModal] = useState({ open: false, employee: null, action: 'suspend' });
  const [bulkModal, setBulkModal] = useState({ open: false, action: null });

  useEffect(() => {
    setBranchFilter(selectedBranch || 'ALL');
    setPage(1);
  }, [selectedBranch]);

  useEffect(() => {
    try {
      sessionStorage.setItem(EMPLOYEE_SORT_STORAGE_KEY, JSON.stringify(sortPrefs));
    } catch {
      // ignore storage errors
    }
  }, [sortPrefs]);

  const handleSortChange = (field, explicitOrder = null) => {
    const modeKey = viewMode === 'deleted' ? 'deleted' : 'active';
    const current = sortPrefs[modeKey];
    let nextOrder = explicitOrder;
    if (nextOrder !== 'asc' && nextOrder !== 'desc') {
      if (current.sortBy === field) {
        nextOrder = current.sortOrder === 'asc' ? 'desc' : 'asc';
      } else {
        nextOrder =
          field === 'createdAt' || field === 'deletedAt' || field === 'joiningDate'
            ? 'desc'
            : 'asc';
      }
    }
    if (current.sortBy === field && current.sortOrder === nextOrder) return;
    setSortPrefs((prev) => ({
      ...prev,
      [modeKey]: { sortBy: field, sortOrder: nextOrder },
    }));
    setPage(1);
  };

  const handleResetSort = () => {
    const modeKey = viewMode === 'deleted' ? 'deleted' : 'active';
    const defaultSort =
      modeKey === 'deleted'
        ? { sortBy: 'deletedAt', sortOrder: 'desc' }
        : { sortBy: 'createdAt', sortOrder: 'desc' };
    if (
      sortPrefs[modeKey].sortBy === defaultSort.sortBy &&
      sortPrefs[modeKey].sortOrder === defaultSort.sortOrder
    ) {
      return;
    }
    setSortPrefs((prev) => ({ ...prev, [modeKey]: defaultSort }));
    setPage(1);
  };

  useEffect(() => {
    const closeMenu = () => setOpenMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  const loadDevices = useCallback(async () => {
    try {
      const res = await biometricService.getDevices({ branchId: branchFilter === 'ALL' ? '' : branchFilter });
      setDevices(res.devices || []);
    } catch {
      // Non-fatal
    }
  }, [branchFilter]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ovRes, listRes] = await Promise.all([
        employeeService.getOverview({ branchId: branchFilter }),
        employeeService.listEmployees({
          branchId: branchFilter,
          department: departmentFilter,
          employmentStatus: statusFilter,
          deletedOnly: viewMode === 'deleted' ? 'true' : undefined,
          search: search.trim(),
          sortBy,
          sortOrder,
          page,
          limit: 12,
        }),
      ]);
      setOverview({
        totalEmployees: ovRes.totalEmployees || 0,
        activeEmployees: ovRes.activeEmployees || 0,
        suspendedEmployees: ovRes.suspendedEmployees || 0,
        inactiveEmployees: ovRes.inactiveEmployees || 0,
        deletedEmployees: ovRes.deletedEmployees || 0,
        withoutBiometricId: ovRes.withoutBiometricId || 0,
        departments: ovRes.departments || [],
      });
      setEmployees(listRes.employees || []);
      setTotalPages(listRes.totalPages || 1);
      setTotalCount(listRes.total || 0);
    } catch (err) {
      setError(err.message || 'Failed to load employees.');
    } finally {
      setLoading(false);
    }
  }, [branchFilter, departmentFilter, statusFilter, viewMode, search, sortBy, sortOrder, page]);

  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 200);
    return () => clearTimeout(timer);
  }, [loadData]);

  const clearSelection = () => {
    setSelectedIds([]);
    setSelectAllMatching(false);
  };

  const switchViewMode = (mode) => {
    setViewMode(mode);
    setPage(1);
    clearSelection();
  };

  const handleViewEmployee = (emp) => {
    if (onNavigate) onNavigate(`/admin/employees/${emp._id}`);
  };

  const pageIds = employees.map((e) => e._id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));

  const toggleSelectAllOnPage = () => {
    if (allPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
      setSelectAllMatching(false);
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const toggleRow = (id) => {
    setSelectAllMatching(false);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const effectiveSelectedCount = selectAllMatching ? totalCount : selectedIds.length;

  return (
    <div className="space-y-6 min-w-0">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#1E1E24]">
        <div>
          <h1 className="mm-page-title text-xl sm:text-2xl">Employee Management</h1>
          <p className="text-xs sm:text-sm text-[#9CA0A8] mt-1">
            Manage staff lifecycle, branch assignments, and biometric access.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="inline-flex rounded-xl bg-[#16161A] border border-[#2A2A32] p-1">
            <button
              type="button"
              onClick={() => switchViewMode('active')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                viewMode === 'active' ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8] hover:text-white'
              }`}
            >
              Directory
            </button>
            <button
              type="button"
              onClick={() => switchViewMode('deleted')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                viewMode === 'deleted' ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8] hover:text-white'
              }`}
            >
              Deleted Employees ({overview.deletedEmployees})
            </button>
          </div>

          {viewMode === 'active' && (
            <button
              type="button"
              onClick={() => setFormModal({ open: true, mode: 'create', employee: null })}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#D62E1F] hover:bg-[#FF493B] text-white text-xs font-bold uppercase tracking-wider cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Employee</span>
            </button>
          )}
        </div>
      </div>

      {/* FEEDBACK */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
              : 'bg-red-500/10 border-red-500/35 text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{feedback.message}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI SUMMARY CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#9CA0A8] text-[11px] uppercase font-bold tracking-wider">
            <span>Total</span>
            <Users className="w-4 h-4 text-[#F24B3D]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#F5F5F7]">{overview.totalEmployees}</div>
        </div>

        <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#9CA0A8] text-[11px] uppercase font-bold tracking-wider">
            <span>Active</span>
            <UserCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-400">{overview.activeEmployees}</div>
        </div>

        <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#9CA0A8] text-[11px] uppercase font-bold tracking-wider">
            <span>Suspended</span>
            <PauseCircle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-amber-400">{overview.suspendedEmployees}</div>
        </div>

        <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#9CA0A8] text-[11px] uppercase font-bold tracking-wider">
            <span>Inactive / Term.</span>
            <UserX className="w-4 h-4 text-[#9A9A9A]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#9CA0A8]">{overview.inactiveEmployees}</div>
        </div>

        <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#9CA0A8] text-[11px] uppercase font-bold tracking-wider">
            <span>No Biometric</span>
            <Fingerprint className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-amber-400">{overview.withoutBiometricId}</div>
        </div>
      </div>

      {/* SEARCH & FILTERS */}
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-3.5 flex flex-wrap xl:flex-nowrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#9CA0A8] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, EMP ID, biometric ID..."
            className="mm-input pl-10"
          />
        </div>

        <select
          value={branchFilter}
          onChange={(e) => {
            setBranchFilter(e.target.value);
            setPage(1);
          }}
          className="mm-select w-full sm:w-auto sm:min-w-[140px]"
        >
          <option value="ALL">All Branches</option>
          {branches.map((b) => (
            <option key={b._id} value={b._id}>
              {b.city || b.name}
            </option>
          ))}
        </select>

        <select
          value={departmentFilter}
          onChange={(e) => {
            setDepartmentFilter(e.target.value);
            setPage(1);
          }}
          className="mm-select w-full sm:w-auto sm:min-w-[155px]"
        >
          <option value="ALL">All Departments</option>
          {overview.departments.map((dept) => (
            <option key={dept} value={dept}>
              {dept}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="mm-select w-full sm:w-auto sm:min-w-[135px]"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="ON_LEAVE">On leave</option>
          <option value="INACTIVE">Inactive</option>
          <option value="RESIGNED">Resigned</option>
          <option value="TERMINATED">Terminated</option>
        </select>

        <SortDropdown
          title={viewMode === 'deleted' ? 'Sort Deleted Employees' : 'Sort Employees'}
          options={viewMode === 'deleted' ? DELETED_EMPLOYEE_SORT_OPTIONS : ACTIVE_EMPLOYEE_SORT_OPTIONS}
          sortBy={sortBy}
          sortOrder={sortOrder}
          defaultSortBy={viewMode === 'deleted' ? 'deletedAt' : 'createdAt'}
          defaultSortOrder="desc"
          onChange={handleSortChange}
          onReset={handleResetSort}
          buttonHeightClass="h-[38px]"
        />
      </div>

      {/* BULK ACTION TOOLBAR */}
      {effectiveSelectedCount > 0 && (
        <div className="bg-[#16161A] border border-[#F24B3D]/40 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-[#F5F5F7]">
              {effectiveSelectedCount} employee{effectiveSelectedCount === 1 ? '' : 's'} selected
            </div>
            {allPageSelected && !selectAllMatching && totalCount > pageIds.length && (
              <button
                type="button"
                onClick={() => setSelectAllMatching(true)}
                className="text-[#F24B3D] hover:underline cursor-pointer"
              >
                Select all {totalCount} matching employees across all pages
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'active' ? (
              <>
                <button
                  type="button"
                  onClick={() => setBulkModal({ open: true, action: 'SUSPEND' })}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 font-semibold cursor-pointer"
                >
                  Suspend
                </button>
                <button
                  type="button"
                  onClick={() => setBulkModal({ open: true, action: 'REACTIVATE' })}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-semibold cursor-pointer"
                >
                  Reactivate
                </button>
                <button
                  type="button"
                  onClick={() => setBulkModal({ open: true, action: 'DELETE' })}
                  className="px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/35 text-red-300 font-semibold cursor-pointer"
                >
                  Delete
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setBulkModal({ open: true, action: 'RESTORE' })}
                  className="px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-300 font-semibold cursor-pointer"
                >
                  Restore
                </button>
                <button
                  type="button"
                  onClick={() => setBulkModal({ open: true, action: 'PERMANENT_DELETE' })}
                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold cursor-pointer"
                >
                  Permanently Delete
                </button>
              </>
            )}
            <button
              type="button"
              onClick={clearSelection}
              className="px-2.5 py-1.5 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-[#9CA0A8] hover:text-white cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* TABLE */}
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg overflow-visible">
        {loading && employees.length === 0 ? (
          <SkeletonTable
            rows={6}
            headers={['Select', 'Employee', 'Role & Department', 'Branch', 'Biometric', 'Status', 'Actions']}
            className="border-0 rounded-none"
          />
        ) : employees.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Users className="w-10 h-10 text-[#454545] mx-auto" />
            <div className="text-sm font-bold text-[#F5F5F7]">
              {viewMode === 'deleted' ? 'No deleted employees' : 'No employees found'}
            </div>
            <p className="text-xs text-[#9CA0A8] max-w-md mx-auto">
              {viewMode === 'deleted'
                ? 'Employees moved to Deleted Employees appear here for recovery or permanent removal.'
                : 'Adjust your search or filters, or add your first employee to start tracking workforce biometric attendance.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1020px]">
              <thead>
                <tr className="bg-[#141414] border-b border-[#2A2A2A] text-[11px] font-bold uppercase tracking-wider text-[#9CA0A8]">
                  <th className="py-3.5 px-4 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={allPageSelected}
                      onChange={toggleSelectAllOnPage}
                      className="rounded border-[#2A2A32] cursor-pointer"
                    />
                  </th>
                  <th className="py-3.5 px-3">
                    <SortColumnHeader
                      label="Employee ID"
                      field="employeeId"
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      onSort={handleSortChange}
                      theme="dark"
                      className="uppercase tracking-wider"
                    />
                  </th>
                  <th className="py-3.5 px-3">
                    <SortColumnHeader
                      label="Employee"
                      field="fullName"
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      onSort={handleSortChange}
                      theme="dark"
                      className="uppercase tracking-wider"
                    />
                  </th>
                  <th className="py-3.5 px-3">
                    {viewMode === 'deleted' ? (
                      'Department'
                    ) : (
                      <SortColumnHeader
                        label="Department"
                        field="department"
                        sortBy={sortBy}
                        sortOrder={sortOrder}
                        onSort={handleSortChange}
                        theme="dark"
                        className="uppercase tracking-wider"
                      />
                    )}
                  </th>
                  <th className="py-3.5 px-3">
                    {viewMode === 'deleted' ? (
                      'Designation'
                    ) : (
                      <SortColumnHeader
                        label="Designation"
                        field="designation"
                        sortBy={sortBy}
                        sortOrder={sortOrder}
                        onSort={handleSortChange}
                        theme="dark"
                        className="uppercase tracking-wider"
                      />
                    )}
                  </th>
                  <th className="py-3.5 px-3">
                    {viewMode === 'deleted' ? (
                      'Branch'
                    ) : (
                      <SortColumnHeader
                        label="Branch"
                        field="branch"
                        sortBy={sortBy}
                        sortOrder={sortOrder}
                        onSort={handleSortChange}
                        theme="dark"
                        className="uppercase tracking-wider"
                      />
                    )}
                  </th>
                  <th className="py-3.5 px-3">
                    <SortColumnHeader
                      label={viewMode === 'deleted' ? 'Deleted On' : 'Biometric'}
                      field={viewMode === 'deleted' ? 'deletedAt' : 'biometricEnrollmentStatus'}
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      onSort={handleSortChange}
                      theme="dark"
                      className="uppercase tracking-wider"
                    />
                  </th>
                  <th className="py-3.5 px-3">
                    {viewMode === 'deleted' ? (
                      'Previous Status'
                    ) : (
                      <SortColumnHeader
                        label="Status"
                        field="employmentStatus"
                        sortBy={sortBy}
                        sortOrder={sortOrder}
                        onSort={handleSortChange}
                        theme="dark"
                        className="uppercase tracking-wider"
                      />
                    )}
                  </th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E1E24] text-xs">
                {employees.map((emp) => {
                  const bioBadge = BIOMETRIC_BADGE_MAP[emp.biometricEnrollmentStatus] || BIOMETRIC_BADGE_MAP.NOT_LINKED;
                  const accessInfo = ACCESS_STATUS_LABELS[emp.biometricAccessStatus];
                  const statusCls = STATUS_BADGE_MAP[emp.employmentStatus] || STATUS_BADGE_MAP.INACTIVE;
                  const isChecked = selectAllMatching || selectedIds.includes(emp._id);

                  return (
                    <tr key={emp._id} className="hover:bg-[#1E1E1E] transition-colors">
                      <td className="py-3.5 px-4">
                        <input
                          type="checkbox"
                          aria-label={`Select ${emp.fullName}`}
                          checked={isChecked}
                          onChange={() => toggleRow(emp._id)}
                          className="rounded border-[#2A2A32] cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-3 font-mono font-bold text-[#F24B3D]">
                        <button
                          type="button"
                          onClick={() => handleViewEmployee(emp)}
                          className="hover:underline cursor-pointer"
                        >
                          {emp.employeeId}
                        </button>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-3">
                          <TrainerAvatar
                            src={resolveMediaUrl(emp.profilePhoto)}
                            name={emp.fullName}
                            size="sm"
                            rounded="rounded-xl"
                          />
                          <div>
                            <button
                              type="button"
                              onClick={() => handleViewEmployee(emp)}
                              className="font-bold text-[#F5F5F7] hover:text-[#F24B3D] text-left cursor-pointer"
                            >
                              {emp.fullName}
                            </button>
                            <div className="text-[11px] text-[#9CA0A8]">{emp.phone || 'Not provided'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-[#D4D4D4]">{emp.department}</td>
                      <td className="py-3.5 px-3 text-[#9CA0A8]">{emp.designation}</td>
                      <td className="py-3.5 px-3 text-[#D4D4D4]">{emp.branchId?.city || emp.branchId?.name || '—'}</td>

                      {viewMode === 'deleted' ? (
                        <td className="py-3.5 px-3 text-[#9CA0A8]">
                          {emp.deletedAt ? new Date(emp.deletedAt).toLocaleDateString('en-IN') : '—'}
                        </td>
                      ) : (
                        <td className="py-3.5 px-3">
                          <div className="flex flex-col gap-1">
                            <span className="font-mono font-semibold text-[#F5F5F7]">
                              {emp.biometricUserId || '—'}
                            </span>
                            <span className={`inline-flex items-center w-fit px-2 py-0.5 rounded-full text-[11px] font-bold border ${bioBadge.cls}`}>
                              {bioBadge.label}
                            </span>
                            {accessInfo && (
                              <span className={`text-[10px] font-medium ${accessInfo.cls}`}>
                                {accessInfo.label}
                              </span>
                            )}
                          </div>
                        </td>
                      )}

                      <td className="py-3.5 px-3">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase border ${statusCls}`}>
                          {viewMode === 'deleted' ? emp.previousEmploymentStatus || 'INACTIVE' : emp.employmentStatus}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end relative" onClick={(e) => e.stopPropagation()}>
                          {viewMode === 'deleted' ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setStatusModal({ open: true, employee: emp, action: 'restore' })}
                                className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-300 text-xs font-semibold cursor-pointer"
                              >
                                Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => setStatusModal({ open: true, employee: emp, action: 'permanent-delete' })}
                                className="px-2.5 py-1.5 rounded-lg bg-red-500/15 border border-red-500/35 text-red-300 text-xs font-semibold cursor-pointer"
                              >
                                Permanently Delete
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-label={`Actions for ${emp.fullName}`}
                                onClick={() => setOpenMenuId((cur) => (cur === emp._id ? null : emp._id))}
                                className="px-2.5 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2B2B2B] border border-[#2A2A32] text-[#F5F5F7] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <span>Actions</span>
                                <MoreVertical className="w-3.5 h-3.5 text-[#9CA0A8]" />
                              </button>

                              {openMenuId === emp._id && (
                                <div className="absolute right-0 top-9 z-40 w-52 rounded-lg bg-[#16161A] border border-[#2A2A32] shadow-xl py-1 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      handleViewEmployee(emp);
                                    }}
                                    className="w-full px-3 py-2 text-left text-[#F5F5F7] hover:bg-[#1E1E24] flex items-center gap-2 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5 text-[#9CA0A8]" />
                                    <span>View Profile</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setFormModal({ open: true, mode: 'edit', employee: emp });
                                    }}
                                    className="w-full px-3 py-2 text-left text-[#F5F5F7] hover:bg-[#1E1E24] flex items-center gap-2 cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5 text-[#9CA0A8]" />
                                    <span>Edit Employee</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      handleViewEmployee(emp);
                                    }}
                                    className="w-full px-3 py-2 text-left text-[#F5F5F7] hover:bg-[#1E1E24] flex items-center gap-2 cursor-pointer"
                                  >
                                    <Fingerprint className="w-3.5 h-3.5 text-[#9CA0A8]" />
                                    <span>Manage Biometric Access</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      handleViewEmployee(emp);
                                    }}
                                    className="w-full px-3 py-2 text-left text-[#F5F5F7] hover:bg-[#1E1E24] flex items-center gap-2 cursor-pointer"
                                  >
                                    <CalendarCheck className="w-3.5 h-3.5 text-[#9CA0A8]" />
                                    <span>View Attendance</span>
                                  </button>

                                  <div className="my-1 border-t border-[#2A2A32]" />

                                  {emp.employmentStatus === 'ACTIVE' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setStatusModal({ open: true, employee: emp, action: 'suspend' });
                                      }}
                                      className="w-full px-3 py-2 text-left text-amber-300 hover:bg-[#1E1E24] flex items-center gap-2 cursor-pointer"
                                    >
                                      <PauseCircle className="w-3.5 h-3.5" />
                                      <span>Suspend Employee</span>
                                    </button>
                                  )}

                                  {['SUSPENDED', 'INACTIVE'].includes(emp.employmentStatus) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setStatusModal({ open: true, employee: emp, action: 'reactivate' });
                                      }}
                                      className="w-full px-3 py-2 text-left text-emerald-300 hover:bg-[#1E1E24] flex items-center gap-2 cursor-pointer"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      <span>Reactivate Employee</span>
                                    </button>
                                  )}

                                  {emp.employmentStatus !== 'TERMINATED' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setStatusModal({ open: true, employee: emp, action: 'terminate' });
                                      }}
                                      className="w-full px-3 py-2 text-left text-red-300 hover:bg-[#1E1E24] flex items-center gap-2 cursor-pointer"
                                    >
                                      <Ban className="w-3.5 h-3.5" />
                                      <span>Terminate Employment</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setStatusModal({ open: true, employee: emp, action: 'delete' });
                                    }}
                                    className="w-full px-3 py-2 text-left text-red-400 hover:bg-[#1E1E24] flex items-center gap-2 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Delete Employee</span>
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* PAGINATION */}
        {!loading && totalPages > 1 && (
          <div className="px-4 py-3 bg-[#141414] border-t border-[#2A2A2A] flex items-center justify-between text-xs text-[#9CA0A8]">
            <span>
              Page <strong className="text-[#F5F5F7]">{page}</strong> of{' '}
              <strong className="text-[#F5F5F7]">{totalPages}</strong> ({totalCount} total)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-2 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-[#D4D4D4] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-2 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-[#D4D4D4] disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ADD / EDIT MODAL */}
      <EmployeeFormModal
        isOpen={formModal.open}
        mode={formModal.mode}
        employee={formModal.employee}
        branches={branches}
        devices={devices}
        defaultBranchId={branchFilter}
        onClose={() => setFormModal({ open: false, mode: 'create', employee: null })}
        onSuccess={(_emp, msg) => {
          setFeedback({ type: 'success', message: msg || 'Employee saved successfully.' });
          loadData();
        }}
      />

      {/* LIFECYCLE STATUS MODAL */}
      <EmployeeStatusModal
        isOpen={statusModal.open}
        employee={statusModal.employee}
        action={statusModal.action}
        onClose={() => setStatusModal({ open: false, employee: null, action: 'suspend' })}
        onSuccess={(_emp, msg) => {
          setFeedback({ type: 'success', message: msg || 'Employee status updated.' });
          clearSelection();
          loadData();
        }}
      />

      {/* BULK OPERATION MODAL */}
      <BulkEmployeeJobModal
        isOpen={bulkModal.open}
        action={bulkModal.action}
        selectedCount={effectiveSelectedCount}
        selectedIds={selectedIds}
        selectAllMatching={selectAllMatching}
        filters={{
          branchId: branchFilter,
          department: departmentFilter,
          employmentStatus: statusFilter,
          search: search.trim(),
        }}
        onClose={() => setBulkModal({ open: false, action: null })}
        onCompleted={() => {
          clearSelection();
          loadData();
        }}
      />
    </div>
  );
}
