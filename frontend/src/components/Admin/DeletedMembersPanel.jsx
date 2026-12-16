import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Search,
  RotateCcw,
  Trash2,
  RefreshCw,
  AlertTriangle,
  Fingerprint,
  X,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Check,
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import useMediaQuery from '../../hooks/useMediaQuery.js';
import BulkDeletionProgressModal, { ACTIVE_BULK_DELETE_STORAGE_KEY } from './BulkDeletionProgressModal.jsx';

const DELETED_SORT_OPTIONS = [
  { id: 'deletedAt_desc', label: 'Recently deleted', sortBy: 'deletedAt', sortOrder: 'desc' },
  { id: 'deletedAt_asc', label: 'Oldest deleted', sortBy: 'deletedAt', sortOrder: 'asc' },
  { id: 'name_asc', label: 'Member name (A–Z)', sortBy: 'name', sortOrder: 'asc' },
  { id: 'name_desc', label: 'Member name (Z–A)', sortBy: 'name', sortOrder: 'desc' },
  { id: 'clientId_asc', label: 'Member ID (ascending)', sortBy: 'clientId', sortOrder: 'asc' },
  { id: 'clientId_desc', label: 'Member ID (descending)', sortBy: 'clientId', sortOrder: 'desc' },
  { id: 'createdAt_desc', label: 'Registration date (newest first)', sortBy: 'createdAt', sortOrder: 'desc' },
  { id: 'createdAt_asc', label: 'Registration date (oldest first)', sortBy: 'createdAt', sortOrder: 'asc' },
];

function formatDateTime(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

function getBiometricRemovalBadge(status) {
  switch (String(status || '').toUpperCase()) {
    case 'ACKNOWLEDGED':
    case 'VERIFIED':
      return {
        label: 'Removed from device',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'REMOVING':
      return {
        label: 'Removing from device',
        cls: 'bg-sky-50 text-sky-700 border-sky-200',
      };
    case 'PENDING':
    case 'PARTIAL':
      return {
        label: 'Cleanup pending',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'FAILED':
      return {
        label: 'Cleanup failed',
        cls: 'bg-red-50 text-red-700 border-red-200',
      };
    case 'UNSUPPORTED_HARDWARE':
      return {
        label: 'Verification unavailable',
        cls: 'bg-orange-50 text-orange-800 border-orange-200',
      };
    case 'NONE':
    default:
      return {
        label: 'Not linked',
        cls: 'bg-slate-100 text-slate-600 border-slate-200',
      };
  }
}

export default function DeletedMembersPanel({
  branches = [],
  onMemberRestored,
  onDeletedCountChange,
  onFeedback,
  userRole = 'ADMIN',
}) {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [members, setMembers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [totalPages, setTotalPages] = useState(1);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('ALL');
  const [deletedFrom, setDeletedFrom] = useState('');
  const [deletedTo, setDeletedTo] = useState('');
  const [sortBy, setSortBy] = useState('deletedAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const sortMenuRef = useRef(null);

  // Selection state (supports cross-page selection)
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [selectAllMatching, setSelectAllMatching] = useState(false);
  const selectAllCheckboxRef = useRef(null);
  const [activePermDeleteJob, setActivePermDeleteJob] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = sessionStorage.getItem(ACTIVE_BULK_DELETE_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed?.jobId && parsed?.operation === 'PERMANENT_DELETE') {
            const res = await adminService.getBulkDeletionJobStatus(parsed.jobId);
            if (!cancelled && res?.job && ['QUEUED', 'RUNNING'].includes(res.job.status)) {
              setActivePermDeleteJob(res.job);
              return;
            }
          }
        }
        const activeRes = await adminService.getActiveBulkDeletionJob('PERMANENT_DELETE');
        if (!cancelled && activeRes?.job) {
          setActivePermDeleteJob(activeRes.job);
        }
      } catch {
        // ignore reconnect errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Single restore
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [restoreReason, setRestoreReason] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);

  // Single permanent delete
  const [permTarget, setPermTarget] = useState(null);
  const [permConfirmText, setPermConfirmText] = useState('');
  const [permReason, setPermReason] = useState('');
  const [permBusy, setPermBusy] = useState(false);
  const [permError, setPermError] = useState('');

  // Bulk restore & bulk permanent delete
  const [bulkRestoreBusy, setBulkRestoreBusy] = useState(false);
  const [bulkPermOpen, setBulkPermOpen] = useState(false);
  const [bulkPermApprovedCount, setBulkPermApprovedCount] = useState(0);
  const [bulkPermConfirmText, setBulkPermConfirmText] = useState('');
  const [bulkPermReason, setBulkPermReason] = useState('');
  const [bulkPermBusy, setBulkPermBusy] = useState(false);
  const [bulkPermError, setBulkPermError] = useState('');

  const [retryingId, setRetryingId] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Clear cross-page selection when filters change
  useEffect(() => {
    setSelectedIds(new Set());
    setSelectAllMatching(false);
  }, [search, branchId, deletedFrom, deletedTo]);

  const fetchDeleted = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminService.getDeletedMembers({
        page,
        limit,
        sortBy,
        sortOrder,
        search: search || undefined,
        branchId: branchId !== 'ALL' ? branchId : undefined,
        deletedFrom: deletedFrom || undefined,
        deletedTo: deletedTo || undefined,
      });
      const nextTotal = res.total || 0;
      const nextTotalPages = res.totalPages || 1;
      if (page > nextTotalPages && nextTotalPages >= 1) {
        setPage(nextTotalPages);
        return;
      }
      setMembers(res.members || []);
      setTotal(nextTotal);
      setTotalPages(nextTotalPages);
      onDeletedCountChange?.(nextTotal);
    } catch (err) {
      setError(err.message || 'Failed to load deleted members.');
    } finally {
      setLoading(false);
    }
  }, [page, limit, sortBy, sortOrder, search, branchId, deletedFrom, deletedTo, onDeletedCountChange]);

  useEffect(() => {
    const close = () => setShowSortMenu(false);
    const onKey = (e) => {
      if (e.key === 'Escape') setShowSortMenu(false);
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const handleDeletedSortChange = (field, explicitOrder = null) => {
    if (explicitOrder === 'asc' || explicitOrder === 'desc') {
      if (sortBy === field && sortOrder === explicitOrder) return;
      setSortBy(field);
      setSortOrder(explicitOrder);
      setPage(1);
      return;
    }
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder(field === 'deletedAt' || field === 'createdAt' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  useEffect(() => {
    fetchDeleted();
  }, [fetchDeleted]);

  const pageIds = members.map((m) => m.id);
  const allPageSelected =
    members.length > 0 && (selectAllMatching || pageIds.every((id) => selectedIds.has(id)));
  const somePageSelected =
    members.length > 0 && !allPageSelected && pageIds.some((id) => selectedIds.has(id));
  const selectedCount = selectAllMatching ? total : selectedIds.size;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const toggleSelectAllOnPage = () => {
    if (allPageSelected) {
      setSelectAllMatching(false);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of pageIds) next.delete(id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of pageIds) next.add(id);
        return next;
      });
    }
  };

  const toggleRow = (id) => {
    if (selectAllMatching) {
      // Switching out of selectAllMatching into explicit page selection minus this row
      setSelectAllMatching(false);
      setSelectedIds(new Set(pageIds.filter((pid) => pid !== id)));
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setSelectAllMatching(false);
  };

  const currentFiltersPayload = {
    search: search || undefined,
    branchId: branchId !== 'ALL' ? branchId : undefined,
    deletedFrom: deletedFrom || undefined,
    deletedTo: deletedTo || undefined,
  };

  const handleRestoreSubmit = async (e) => {
    e.preventDefault();
    if (!restoreTarget || restoreBusy) return;
    setRestoreBusy(true);
    try {
      const res = await adminService.restoreMember(restoreTarget.id, { reason: restoreReason.trim() });
      setRestoreTarget(null);
      setRestoreReason('');
      onFeedback?.('success', res.message || 'Member restored.');
      clearSelection();
      await fetchDeleted();
      onMemberRestored?.();
    } catch (err) {
      onFeedback?.('error', err.message || 'Failed to restore member.');
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleBulkRestore = async () => {
    if (selectedCount === 0 || bulkRestoreBusy) return;
    setBulkRestoreBusy(true);
    try {
      const res = await adminService.bulkRestoreDeletedMembers({
        memberIds: selectAllMatching ? [] : Array.from(selectedIds),
        selectAllMatching,
        filters: currentFiltersPayload,
        reason: 'Bulk restore from Deleted Members',
      });
      onFeedback?.('success', res.message || `${res.restoredCount || 0} member(s) restored.`);
      clearSelection();
      await fetchDeleted();
      onMemberRestored?.();
    } catch (err) {
      onFeedback?.('error', err.message || 'Bulk restoration failed.');
    } finally {
      setBulkRestoreBusy(false);
    }
  };

  const handleRetryBiometric = async (m) => {
    if (retryingId === m.id) return;
    setRetryingId(m.id);
    try {
      const res = await adminService.retryMemberBiometricDeletion(m.id);
      onFeedback?.('success', res.message || 'Biometric cleanup re-queued.');
      await fetchDeleted();
    } catch (err) {
      onFeedback?.('error', err.message || 'Failed to retry biometric cleanup.');
    } finally {
      setRetryingId(null);
    }
  };

  const handlePermanentDeleteSubmit = async (e) => {
    e.preventDefault();
    if (!permTarget || permBusy) return;
    setPermBusy(true);
    setPermError('');
    try {
      const res = await adminService.permanentDeleteMember(permTarget.id, {
        confirmationText: permConfirmText.trim(),
        reason: permReason.trim(),
      });
      setPermTarget(null);
      setPermConfirmText('');
      setPermReason('');
      onFeedback?.('success', res.message || 'Member permanently deleted.');
      clearSelection();
      await fetchDeleted();
      onMemberRestored?.();
    } catch (err) {
      setPermError(err.message || 'Permanent deletion failed.');
    } finally {
      setPermBusy(false);
    }
  };

  const openBulkPermModal = () => {
    if (selectedCount === 0) return;
    setBulkPermApprovedCount(selectedCount);
    setBulkPermConfirmText('');
    setBulkPermReason('');
    setBulkPermError('');
    setBulkPermOpen(true);
  };

  const handleBulkPermDeleteSubmit = async (e) => {
    e.preventDefault();
    if (bulkPermBusy || bulkPermApprovedCount <= 0) return;
    const expectedPhrase = `DELETE ${bulkPermApprovedCount} MEMBERS`;
    if (bulkPermConfirmText.trim() !== expectedPhrase) {
      setBulkPermError(`Type "${expectedPhrase}" to confirm.`);
      return;
    }

    setBulkPermBusy(true);
    setBulkPermError('');
    try {
      const res = await adminService.bulkPermanentDeleteMembers({
        memberIds: selectAllMatching ? [] : Array.from(selectedIds),
        selectAllMatching,
        filters: currentFiltersPayload,
        confirmationText: bulkPermConfirmText.trim(),
        expectedCount: bulkPermApprovedCount,
        reason: bulkPermReason.trim() || 'Bulk permanent deletion by administrator',
      });
      setBulkPermOpen(false);
      setBulkPermConfirmText('');
      setBulkPermReason('');
      if (res?.async && res?.job) {
        setActivePermDeleteJob(res.job);
        onFeedback?.('success', res.message || 'Permanent deletion started.');
      } else {
        clearSelection();
        onFeedback?.(
          res.pendingBiometricCount > 0 || res.failedCount > 0 ? 'error' : 'success',
          res.message || `${res.deletedCount || 0} member(s) permanently deleted.`
        );
        await fetchDeleted();
        onMemberRestored?.();
      }
    } catch (err) {
      setBulkPermError(err.message || 'Bulk permanent deletion failed.');
    } finally {
      setBulkPermBusy(false);
    }
  };

  const canPermanentDelete = ['SUPER_ADMIN', 'ADMIN', 'GYM_OWNER', 'GYM_ADMIN'].includes(
    String(userRole || '').toUpperCase()
  );

  const pageNumbers = (() => {
    const pages = [];
    const maxButtons = 5;
    let start = Math.max(1, page - Math.floor(maxButtons / 2));
    let end = Math.min(totalPages, start + maxButtons - 1);
    if (end - start + 1 < maxButtons) {
      start = Math.max(1, end - maxButtons + 1);
    }
    for (let i = start; i <= end; i += 1) pages.push(i);
    return pages;
  })();

  const requiredBulkPhrase = `DELETE ${bulkPermApprovedCount} MEMBERS`;

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search deleted member, ID, phone..."
              aria-label="Search deleted members"
              className="w-full h-9 pl-9 pr-3 rounded-[6px] border border-slate-200 bg-white text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#D62E1F]"
            />
          </div>

          <select
            aria-label="Filter deleted members by branch"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 rounded-[6px] border border-slate-200 bg-white text-[13px] text-slate-700"
          >
            <option value="ALL">All Branches</option>
            {branches.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name || b.city}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 text-[12px] text-slate-500">
            <span>Deleted:</span>
            <input
              type="date"
              aria-label="Deleted from date"
              value={deletedFrom}
              onChange={(e) => {
                setDeletedFrom(e.target.value);
                setPage(1);
              }}
              className="h-9 px-2.5 rounded-[6px] border border-slate-200 bg-white text-[12px] text-slate-700"
            />
            <span>–</span>
            <input
              type="date"
              aria-label="Deleted to date"
              value={deletedTo}
              onChange={(e) => {
                setDeletedTo(e.target.value);
                setPage(1);
              }}
              className="h-9 px-2.5 rounded-[6px] border border-slate-200 bg-white text-[12px] text-slate-700"
            />
          </div>

          <div className="relative" ref={sortMenuRef} onClick={(e) => e.stopPropagation()}>
            {(() => {
              const activeOpt = DELETED_SORT_OPTIONS.find(
                (o) => o.sortBy === sortBy && o.sortOrder === sortOrder
              );
              const isCustom = sortBy !== 'deletedAt' || sortOrder !== 'desc';
              return (
                <>
                  <button
                    type="button"
                    onClick={() => setShowSortMenu((p) => !p)}
                    aria-haspopup="listbox"
                    aria-expanded={showSortMenu}
                    aria-label={activeOpt ? `Sort deleted members by: ${activeOpt.label}` : 'Sort deleted members'}
                    className={`h-9 inline-flex items-center gap-1.5 px-3 rounded-[6px] border text-[13px] font-medium cursor-pointer ${
                      showSortMenu || isCustom
                        ? 'bg-red-50/60 border-[#D62E1F]/40 text-[#D62E1F]'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                    <span>Sort by</span>
                    {isCustom && activeOpt && (
                      <span className="hidden md:inline text-[12px] font-normal text-slate-600 max-w-[130px] truncate">
                        · {activeOpt.label}
                      </span>
                    )}
                  </button>
                  {showSortMenu && (
                    <div
                      role="listbox"
                      aria-label="Sort deleted members"
                      className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-30 w-72 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-lg shadow-lg p-2 space-y-1"
                    >
                      <div className="flex items-center justify-between px-2 py-1.5 border-b border-slate-100">
                        <span className="text-[13px] font-semibold text-slate-900">Sort Deleted Members</span>
                        <button
                          type="button"
                          onClick={() => {
                            handleDeletedSortChange('deletedAt', 'desc');
                            setShowSortMenu(false);
                          }}
                          disabled={!isCustom}
                          className="inline-flex items-center gap-1 text-[12px] font-medium text-[#D62E1F] hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-default"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset to Default
                        </button>
                      </div>
                      <div className="max-h-64 overflow-y-auto py-0.5 space-y-0.5">
                        {DELETED_SORT_OPTIONS.map((opt) => {
                          const selected = opt.sortBy === sortBy && opt.sortOrder === sortOrder;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onClick={() => {
                                handleDeletedSortChange(opt.sortBy, opt.sortOrder);
                                setShowSortMenu(false);
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left text-[13px] transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-red-50 text-[#D62E1F] font-semibold'
                                  : 'text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <span className="truncate">{opt.label}</span>
                              {selected && <Check className="w-3.5 h-3.5 shrink-0 text-[#D62E1F]" />}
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
        </div>

        <div className="flex items-center gap-3 text-[13px] text-slate-500">
          <div className="flex items-center gap-1.5">
            <span>Rows:</span>
            <select
              aria-label="Rows per page"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 px-2 rounded-[6px] border border-slate-200 bg-white text-[12px] text-slate-700"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
          <span>
            <span className="font-semibold text-slate-700">{total}</span> deleted member{total === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* Contextual Bulk Action Toolbar */}
      {selectedCount > 0 && (
        <div className="rounded-[6px] border border-slate-300 bg-slate-900 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-[13px]">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              {selectedCount} member{selectedCount === 1 ? '' : 's'} selected
            </span>
            <button
              type="button"
              onClick={clearSelection}
              className="text-[12px] text-slate-300 hover:text-white underline cursor-pointer"
            >
              Clear selection
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkRestoreBusy || bulkPermBusy}
              onClick={handleBulkRestore}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-[12px] font-semibold bg-white text-slate-900 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {bulkRestoreBusy ? 'Restoring...' : 'Restore Selected'}
            </button>

            {canPermanentDelete && (
              <button
                type="button"
                disabled={bulkRestoreBusy || bulkPermBusy}
                onClick={openBulkPermModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-[12px] font-semibold bg-[#D62E1F] text-white hover:bg-[#B82518] disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Forever
              </button>
            )}
          </div>
        </div>
      )}

      {/* Cross-Page Select All Banner */}
      {allPageSelected && total > members.length && (
        <div className="rounded-[6px] border border-slate-200 bg-slate-50 px-4 py-2 text-[13px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
          {selectAllMatching ? (
            <>
              <span>
                All <strong>{total}</strong> deleted members matching current filters are selected.
              </span>
              <button
                type="button"
                onClick={clearSelection}
                className="text-[#D62E1F] font-semibold hover:underline cursor-pointer"
              >
                Clear selection
              </button>
            </>
          ) : (
            <>
              <span>
                <strong>{members.length}</strong> member{members.length === 1 ? '' : 's'} on this page selected.{' '}
                <button
                  type="button"
                  onClick={() => setSelectAllMatching(true)}
                  className="text-[#D62E1F] font-semibold hover:underline cursor-pointer"
                >
                  Select all {total} deleted members
                </button>
              </span>
            </>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-[6px] bg-red-50 border border-red-200 p-4 text-[13px] text-red-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={fetchDeleted} className="underline font-semibold cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* Table / Empty / Loading */}
      {loading ? (
        <div className="py-12 text-center text-[14px] text-slate-500">Loading deleted members...</div>
      ) : members.length === 0 ? (
        <div className="rounded-[8px] border border-slate-200 bg-white py-14 px-6 text-center">
          <Trash2 className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
          <p className="text-[15px] font-semibold text-slate-900">No deleted members</p>
          <p className="text-[13px] text-slate-500 mt-1">
            Deleted members will appear here until they are restored or permanently removed.
          </p>
        </div>
      ) : isDesktop ? (
        <div className="rounded-[8px] border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 pl-4 pr-2 w-10">
                  <input
                    ref={selectAllCheckboxRef}
                    type="checkbox"
                    aria-label="Select all deleted members on this page"
                    checked={allPageSelected}
                    onChange={toggleSelectAllOnPage}
                    className="h-4 w-4 rounded border-slate-300 text-[#D62E1F] focus:ring-[#D62E1F] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => handleDeletedSortChange('name')}
                    className={`inline-flex items-center gap-1 uppercase tracking-wider hover:text-slate-800 cursor-pointer ${
                      sortBy === 'name' ? 'text-[#D62E1F]' : ''
                    }`}
                  >
                    <span>Member</span>
                    {sortBy === 'name' ? (
                      sortOrder === 'asc' ? (
                        <ArrowUp className="w-3.5 h-3.5 text-[#D62E1F]" />
                      ) : (
                        <ArrowDown className="w-3.5 h-3.5 text-[#D62E1F]" />
                      )
                    ) : (
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-4">Branch</th>
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => handleDeletedSortChange('deletedAt')}
                    className={`inline-flex items-center gap-1 uppercase tracking-wider hover:text-slate-800 cursor-pointer ${
                      sortBy === 'deletedAt' ? 'text-[#D62E1F]' : ''
                    }`}
                  >
                    <span>Deleted By &amp; Date</span>
                    {sortBy === 'deletedAt' ? (
                      sortOrder === 'asc' ? (
                        <ArrowUp className="w-3.5 h-3.5 text-[#D62E1F]" />
                      ) : (
                        <ArrowDown className="w-3.5 h-3.5 text-[#D62E1F]" />
                      )
                    ) : (
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-4">Biometric Cleanup</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {members.map((m) => {
                const bio = getBiometricRemovalBadge(m.biometricRemovalStatus);
                const checked = selectAllMatching || selectedIds.has(m.id);
                return (
                  <tr
                    key={m.id}
                    className={`transition-colors ${checked ? 'bg-red-50/40' : 'hover:bg-slate-50/70'}`}
                  >
                    <td className="py-3.5 pl-4 pr-2 align-top">
                      <input
                        type="checkbox"
                        aria-label={`Select ${m.name}`}
                        checked={checked}
                        onChange={() => toggleRow(m.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#D62E1F] focus:ring-[#D62E1F] cursor-pointer"
                      />
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{m.name}</div>
                      <div className="text-[12px] text-slate-500">
                        <span className="font-mono">#{m.clientId || '—'}</span> • {m.phone || '—'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      {m.branch?.name || m.branch?.city || '—'}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-slate-800 font-medium">{m.deletedBy?.name || 'Admin'}</div>
                      <div className="text-[12px] text-slate-500">{formatDateTime(m.deletedAt)}</div>
                      {m.deletionReason && (
                        <div className="text-[11px] text-slate-400 truncate max-w-[220px]" title={m.deletionReason}>
                          {m.deletionReason}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${bio.cls}`}>
                          <Fingerprint className="w-3 h-3" />
                          {bio.label}
                        </span>
                        {m.canRetryBiometricRemoval && (
                          <button
                            type="button"
                            disabled={retryingId === m.id}
                            onClick={() => handleRetryBiometric(m)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D62E1F] hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            <RefreshCw className={`w-3 h-3 ${retryingId === m.id ? 'animate-spin' : ''}`} />
                            Retry
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRestoreTarget(m);
                            setRestoreReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] text-[12px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                        {canPermanentDelete && (
                          <button
                            type="button"
                            onClick={() => {
                              setPermTarget(m);
                              setPermConfirmText('');
                              setPermReason('');
                              setPermError('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] text-[12px] font-semibold bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete Forever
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
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <label className="inline-flex items-center gap-2 text-[13px] font-medium text-slate-700">
              <input
                type="checkbox"
                checked={allPageSelected}
                onChange={toggleSelectAllOnPage}
                className="h-4 w-4 rounded border-slate-300 text-[#D62E1F]"
              />
              Select all on page
            </label>
          </div>
          {members.map((m) => {
            const bio = getBiometricRemovalBadge(m.biometricRemovalStatus);
            const checked = selectAllMatching || selectedIds.has(m.id);
            return (
              <div
                key={m.id}
                className={`rounded-[8px] border bg-white p-4 space-y-2.5 ${
                  checked ? 'border-[#D62E1F] bg-red-50/30' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      aria-label={`Select ${m.name}`}
                      checked={checked}
                      onChange={() => toggleRow(m.id)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-[#D62E1F]"
                    />
                    <div>
                      <div className="font-semibold text-slate-900">{m.name}</div>
                      <div className="text-[12px] text-slate-500 font-mono">
                        #{m.clientId || '—'} • {m.phone || '—'}
                      </div>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-medium border ${bio.cls}`}>{bio.label}</span>
                </div>
                <div className="text-[12px] text-slate-500">
                  Deleted {formatDateTime(m.deletedAt)} by {m.deletedBy?.name || 'Admin'}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRestoreTarget(m)}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-[6px] text-[12px] font-semibold bg-white border border-slate-200 text-slate-700"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore
                  </button>
                  {canPermanentDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        setPermTarget(m);
                        setPermConfirmText('');
                        setPermReason('');
                        setPermError('');
                      }}
                      className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-[6px] text-[12px] font-semibold bg-red-50 border border-red-200 text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Forever
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Server-side Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-[13px] text-slate-600">
          <span>
            Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({total} total)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="px-2.5 py-1.5 rounded-[6px] border border-slate-200 bg-white disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Previous</span>
            </button>

            {pageNumbers.map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setPage(num)}
                className={`min-w-[32px] h-8 px-2 rounded-[6px] border text-[12px] font-semibold cursor-pointer ${
                  num === page
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {num}
              </button>
            ))}

            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="px-2.5 py-1.5 rounded-[6px] border border-slate-200 bg-white disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Single Restore Modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleRestoreSubmit}
            className="w-full max-w-md rounded-[8px] bg-white border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[16px] font-semibold text-slate-900">Restore {restoreTarget.name}?</h3>
              <button type="button" onClick={() => setRestoreTarget(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[13px] text-slate-600">
              Member ID <span className="font-mono font-semibold">#{restoreTarget.clientId}</span> and historical records will be restored. Expired memberships remain inactive until renewed, and biometric re-enrollment may be required if device data was removed.
            </p>
            <div>
              <label className="block text-[12px] font-medium text-slate-700 mb-1">Reason (optional)</label>
              <input
                type="text"
                value={restoreReason}
                onChange={(e) => setRestoreReason(e.target.value)}
                placeholder="e.g. Member returning"
                className="w-full h-9 px-3 rounded-[6px] border border-slate-300 bg-white text-slate-900 text-[13px]"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={restoreBusy}
                onClick={() => setRestoreTarget(null)}
                className="px-4 py-2 rounded-[6px] text-[13px] font-semibold border border-slate-200 text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={restoreBusy}
                className="px-4 py-2 rounded-[6px] text-[13px] font-semibold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {restoreBusy ? 'Restoring...' : 'Restore Member'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Single Permanent Delete Modal */}
      {permTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handlePermanentDeleteSubmit}
            className="w-full max-w-md rounded-[8px] bg-white border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="text-[16px] font-semibold">Permanently Delete {permTarget.name}?</h3>
              </div>
              <button type="button" onClick={() => setPermTarget(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[13px] text-slate-600">
              This removes the member profile permanently and cannot be undone. Historical financial, attendance, and audit records required for compliance are preserved.
            </p>
            <div>
              <label className="block text-[12px] font-medium text-slate-700 mb-1">
                Type <span className="font-mono font-bold text-red-700">PERMANENTLY DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={permConfirmText}
                onChange={(e) => setPermConfirmText(e.target.value)}
                placeholder="PERMANENTLY DELETE"
                className="w-full h-9 px-3 rounded-[6px] border border-slate-300 bg-white text-slate-900 text-[13px] font-mono"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-700 mb-1">Reason (optional)</label>
              <input
                type="text"
                value={permReason}
                onChange={(e) => setPermReason(e.target.value)}
                placeholder="e.g. Duplicate test profile"
                className="w-full h-9 px-3 rounded-[6px] border border-slate-300 bg-white text-slate-900 text-[13px]"
              />
            </div>
            {permError && (
              <div className="rounded-[6px] bg-red-50 border border-red-200 p-3 text-[12px] text-red-700">
                {permError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={permBusy}
                onClick={() => setPermTarget(null)}
                className="px-4 py-2 rounded-[6px] text-[13px] font-semibold border border-slate-200 text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={permBusy || permConfirmText.trim() !== 'PERMANENTLY DELETE'}
                className="px-4 py-2 rounded-[6px] text-[13px] font-semibold bg-[#D62E1F] text-white hover:bg-[#B82518] disabled:opacity-50"
              >
                {permBusy ? 'Deleting...' : 'Delete Forever'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Permanent Delete Confirmation Modal */}
      {bulkPermOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleBulkPermDeleteSubmit}
            className="w-full max-w-md rounded-[8px] bg-white border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-[16px] font-semibold">
                  Permanently delete {bulkPermApprovedCount} member{bulkPermApprovedCount === 1 ? '' : 's'}?
                </h3>
              </div>
              <button
                type="button"
                disabled={bulkPermBusy}
                onClick={() => setBulkPermOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-[13px] text-slate-600">
              <p>
                You are about to permanently delete <strong>{bulkPermApprovedCount}</strong> selected member profile{bulkPermApprovedCount === 1 ? '' : 's'}. This action cannot be undone.
              </p>
              <p className="text-[12px] text-slate-500">
                Any historical records that must be retained for financial, legal, or audit purposes will be preserved according to the platform&apos;s retention rules. Members with pending biometric device cleanup will be skipped safely until cleanup completes.
              </p>
            </div>

            <div>
              <label htmlFor="bulk-perm-confirm" className="block text-[12px] font-medium text-slate-700 mb-1">
                Type <span className="font-mono font-bold text-red-700">{requiredBulkPhrase}</span> to confirm
              </label>
              <input
                id="bulk-perm-confirm"
                type="text"
                autoComplete="off"
                disabled={bulkPermBusy}
                value={bulkPermConfirmText}
                onChange={(e) => setBulkPermConfirmText(e.target.value)}
                placeholder={requiredBulkPhrase}
                className="w-full h-9 px-3 rounded-[6px] border border-slate-300 bg-white text-slate-900 text-[13px] font-mono"
              />
            </div>

            <div>
              <label htmlFor="bulk-perm-reason" className="block text-[12px] font-medium text-slate-700 mb-1">
                Reason (optional)
              </label>
              <input
                id="bulk-perm-reason"
                type="text"
                disabled={bulkPermBusy}
                value={bulkPermReason}
                onChange={(e) => setBulkPermReason(e.target.value)}
                placeholder="e.g. Archive cleanup"
                className="w-full h-9 px-3 rounded-[6px] border border-slate-300 bg-white text-slate-900 text-[13px]"
              />
            </div>

            {bulkPermError && (
              <div className="rounded-[6px] bg-red-50 border border-red-200 p-3 text-[12px] text-red-700">
                {bulkPermError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={bulkPermBusy}
                onClick={() => setBulkPermOpen(false)}
                className="px-4 py-2 rounded-[6px] text-[13px] font-semibold border border-slate-200 text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={bulkPermBusy || bulkPermConfirmText.trim() !== requiredBulkPhrase}
                className="px-4 py-2 rounded-[6px] text-[13px] font-semibold bg-[#D62E1F] text-white hover:bg-[#B82518] disabled:opacity-50 cursor-pointer"
              >
                {bulkPermBusy ? 'Deleting...' : `Delete ${bulkPermApprovedCount} Forever`}
              </button>
            </div>
          </form>
        </div>
      )}
      <BulkDeletionProgressModal
        job={activePermDeleteJob}
        onClose={() => setActivePermDeleteJob(null)}
        onComplete={async (completedJob) => {
          clearSelection();
          adminService.invalidateMemberCaches();
          await fetchDeleted();
          onMemberRestored?.();
          if (completedJob.status === 'COMPLETED' && completedJob.failed === 0) {
            onFeedback?.(
              'success',
              `All ${completedJob.succeeded} member(s) permanently deleted.`
            );
          } else {
            onFeedback?.(
              'error',
              `${completedJob.succeeded} deleted, ${completedJob.failed} failed${
                completedJob.pendingBiometricCount
                  ? `, ${completedJob.pendingBiometricCount} pending biometric cleanup`
                  : ''
              }.`
            );
          }
        }}
      />
    </div>
  );
}
