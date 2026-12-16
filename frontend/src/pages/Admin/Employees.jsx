import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import EmployeeDirectoryView from '../../components/Admin/EmployeeDirectoryView.jsx';
import EmployeeFormModal from '../../components/Admin/EmployeeFormModal.jsx';
import EmployeeStatusModal from '../../components/Admin/EmployeeStatusModal.jsx';
import BulkEmployeeJobModal from '../../components/Admin/BulkEmployeeJobModal.jsx';
import employeeService from '../../services/employeeService.js';
import biometricService from '../../services/biometricService.js';

const EMPLOYEE_SORT_STORAGE_KEY = 'mm_employees_sort_state';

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
    designations: [],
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
  const [designationFilter, setDesignationFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState(() => {
    const st = String(searchParams.get('status') || '').toUpperCase();
    return ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'TERMINATED'].includes(st) ? st : 'ALL';
  });
  const [biometricFilter, setBiometricFilter] = useState('ALL');
  const [quickFilterKey, setQuickFilterKey] = useState(() => {
    const st = String(searchParams.get('status') || '').toUpperCase();
    return ['ACTIVE', 'SUSPENDED'].includes(st) ? st : 'ALL';
  });

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [sortPrefs, setSortPrefs] = useState(readSavedEmployeeSort);
  const activeSort = viewMode === 'deleted' ? sortPrefs.deleted : sortPrefs.active;
  const sortBy = activeSort.sortBy;
  const sortOrder = activeSort.sortOrder;

  // Selection & Bulk actions
  const [selectedIds, setSelectedIds] = useState([]);
  const [selectAllMatching, setSelectAllMatching] = useState(false);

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

  const loadDevices = useCallback(async () => {
    try {
      const res = await biometricService.getDevices({ branchId: branchFilter === 'ALL' ? '' : branchFilter });
      setDevices(res.devices || []);
    } catch {
      // Non-fatal
    }
  }, [branchFilter]);

  const effectiveEmploymentStatus =
    quickFilterKey === 'ACTIVE'
      ? 'ACTIVE_GROUP'
      : quickFilterKey === 'INACTIVE_OR_TERMINATED'
        ? 'INACTIVE_OR_TERMINATED'
        : quickFilterKey === 'SUSPENDED'
          ? 'SUSPENDED'
          : statusFilter;

  const effectiveBiometricStatus =
    quickFilterKey === 'NO_BIOMETRIC' ? 'NO_BIOMETRIC' : biometricFilter;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ovRes, listRes] = await Promise.all([
        employeeService.getOverview({ branchId: branchFilter }),
        employeeService.listEmployees({
          branchId: branchFilter,
          department: viewMode === 'active' ? departmentFilter : undefined,
          designation: viewMode === 'active' ? designationFilter : undefined,
          employmentStatus: viewMode === 'active' ? effectiveEmploymentStatus : undefined,
          biometricStatus: viewMode === 'active' ? effectiveBiometricStatus : undefined,
          deletedOnly: viewMode === 'deleted' ? 'true' : undefined,
          search: search.trim(),
          sortBy,
          sortOrder,
          page,
          limit: pageSize,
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
        designations: ovRes.designations || [],
      });
      setEmployees(listRes.employees || []);
      setTotalPages(listRes.totalPages || 1);
      setTotalCount(listRes.total || 0);
    } catch (err) {
      setError(err.message || 'Failed to load employees.');
    } finally {
      setLoading(false);
    }
  }, [
    branchFilter,
    departmentFilter,
    designationFilter,
    effectiveEmploymentStatus,
    effectiveBiometricStatus,
    viewMode,
    search,
    sortBy,
    sortOrder,
    page,
    pageSize,
  ]);

  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 180);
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

  const handleSelectQuickFilter = (key) => {
    setQuickFilterKey(key);
    if (key === 'ALL') {
      setStatusFilter('ALL');
      setBiometricFilter('ALL');
    } else if (key === 'NO_BIOMETRIC') {
      setStatusFilter('ALL');
      setBiometricFilter('NO_BIOMETRIC');
    } else {
      setBiometricFilter('ALL');
      setStatusFilter('ALL');
    }
    setPage(1);
  };

  const handleResetFilters = () => {
    setSearch('');
    setBranchFilter('ALL');
    setDepartmentFilter('ALL');
    setDesignationFilter('ALL');
    setStatusFilter('ALL');
    setBiometricFilter('ALL');
    setQuickFilterKey('ALL');
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    search.trim() ||
      (branchFilter && branchFilter !== 'ALL') ||
      departmentFilter !== 'ALL' ||
      designationFilter !== 'ALL' ||
      statusFilter !== 'ALL' ||
      biometricFilter !== 'ALL' ||
      quickFilterKey !== 'ALL'
  );

  const handleViewEmployee = (emp) => {
    if (onNavigate) onNavigate(`/admin/employees/${emp._id}`);
  };

  const handleSyncBiometric = async (emp) => {
    try {
      await employeeService.startBulkLifecycleJob({
        action: 'SYNC_BIOMETRIC',
        employeeIds: [emp._id],
      });
      setFeedback({ type: 'success', message: `Biometric sync queued for ${emp.fullName}.` });
      loadData();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to sync biometric.' });
    }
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
    <div className="space-y-5 sm:space-y-6 min-w-0">
      <EmployeeDirectoryView
        viewMode={viewMode}
        onSwitchViewMode={switchViewMode}
        overview={overview}
        employees={employees}
        totalCount={totalCount}
        page={page}
        totalPages={totalPages}
        pageSize={pageSize}
        setPage={setPage}
        setPageSize={setPageSize}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={handleSortChange}
        onResetSort={handleResetSort}
        loading={loading}
        error={error}
        onRetry={loadData}
        search={search}
        setSearch={setSearch}
        branchFilter={branchFilter}
        setBranchFilter={setBranchFilter}
        departmentFilter={departmentFilter}
        setDepartmentFilter={(val) => {
          setDepartmentFilter(val);
        }}
        designationFilter={designationFilter}
        setDesignationFilter={setDesignationFilter}
        statusFilter={statusFilter}
        setStatusFilter={(val) => {
          setStatusFilter(val);
          setQuickFilterKey('ALL');
        }}
        biometricFilter={biometricFilter}
        setBiometricFilter={(val) => {
          setBiometricFilter(val);
          setQuickFilterKey('ALL');
        }}
        quickFilterKey={quickFilterKey}
        onSelectQuickFilter={handleSelectQuickFilter}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        branches={branches}
        feedback={feedback}
        setFeedback={setFeedback}
        selectedIds={selectedIds}
        selectAllMatching={selectAllMatching}
        setSelectAllMatching={setSelectAllMatching}
        onToggleRow={toggleRow}
        onToggleSelectAllPage={toggleSelectAllOnPage}
        onClearSelection={clearSelection}
        onOpenAddEmployee={() => setFormModal({ open: true, mode: 'create', employee: null })}
        onViewEmployee={handleViewEmployee}
        onEditEmployee={(emp) => setFormModal({ open: true, mode: 'edit', employee: emp })}
        onOpenStatusModal={(emp, action) => setStatusModal({ open: true, employee: emp, action })}
        onSyncBiometric={handleSyncBiometric}
        onDeleteEmployee={(emp) => setStatusModal({ open: true, employee: emp, action: 'delete' })}
        onRestoreEmployee={(emp) => setStatusModal({ open: true, employee: emp, action: 'restore' })}
        onPermanentDeleteEmployee={(emp) => setStatusModal({ open: true, employee: emp, action: 'permanent_delete' })}
        onOpenBulkModal={(action) => setBulkModal({ open: true, action })}
      />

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
          designation: designationFilter,
          employmentStatus: effectiveEmploymentStatus,
          biometricStatus: effectiveBiometricStatus,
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
