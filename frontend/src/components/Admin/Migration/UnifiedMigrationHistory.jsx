import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Search,
  Columns3,
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  Eye,
  Play,
  Download,
  RefreshCw,
  XCircle,
  Trash2,
  RotateCcw,
  FileSpreadsheet,
} from 'lucide-react';
import SortDropdown, { SortColumnHeader } from '../../Common/SortDropdown.jsx';
import PortalActionMenu from '../../Common/PortalActionMenu.jsx';
import {
  formatMigrationStatus,
  formatBiometricSyncStatus,
  toneClasses,
} from '../../../utils/migrationStatus.js';
import useMediaQuery from '../../../hooks/useMediaQuery.js';

const HISTORY_SORT_OPTIONS = [
  { id: 'createdAt_desc', label: 'Newest first', sortBy: 'createdAt', sortOrder: 'desc' },
  { id: 'createdAt_asc', label: 'Oldest first', sortBy: 'createdAt', sortOrder: 'asc' },
  { id: 'name_asc', label: 'Migration name (A–Z)', sortBy: 'name', sortOrder: 'asc' },
  { id: 'name_desc', label: 'Migration name (Z–A)', sortBy: 'name', sortOrder: 'desc' },
  { id: 'total_desc', label: 'Total records (high–low)', sortBy: 'total', sortOrder: 'desc' },
  { id: 'succeeded_desc', label: 'Imported records (high–low)', sortBy: 'succeeded', sortOrder: 'desc' },
  { id: 'failed_desc', label: 'Failed records (high–low)', sortBy: 'failed', sortOrder: 'desc' },
];

const DEFAULT_HISTORY_COLUMNS = [
  { key: 'name', label: 'Migration & Ref', visible: true, locked: true },
  { key: 'type', label: 'Type', visible: true },
  { key: 'createdAt', label: 'Date & Time', visible: true },
  { key: 'branch', label: 'Branch', visible: true },
  { key: 'total', label: 'Total', visible: true },
  { key: 'succeeded', label: 'Imported', visible: true },
  { key: 'skipped', label: 'Skipped / Excl.', visible: true },
  { key: 'failed', label: 'Failed', visible: true },
  { key: 'importStatus', label: 'Import Status', visible: true },
  { key: 'biometricSync', label: 'Biometric Sync', visible: true },
];

const TYPE_LABELS = {
  MEMBERS: { label: 'Members', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  STAFF: { label: 'Employees', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  FINANCE: { label: 'Payments & Invoices', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
};

const DRAFT_STATUSES = new Set([
  'DRAFT',
  'UPLOADING',
  'DISCOVERING',
  'MAPPING',
  'VALIDATING',
  'REVIEW_REQUIRED',
  'READY',
  'APPROVED',
  'PAUSED',
]);

const DELETABLE_STATUSES = new Set([
  'DRAFT',
  'UPLOADING',
  'DISCOVERING',
  'MAPPING',
  'VALIDATING',
  'REVIEW_REQUIRED',
  'READY',
  'CANCELLED',
]);

export function getReconciledCounts(session) {
  if (session?.reconciledCounts) return session.reconciledCounts;
  const prog = session?.progress || {};
  const sourceTotal = Array.isArray(session?.sources)
    ? session.sources.reduce((sum, src) => sum + Number(src.rowCount || 0), 0)
    : 0;
  const total = Math.max(0, Number(prog.total || sourceTotal || 0));
  const imported = Math.max(0, Number(prog.succeeded || 0));
  const failed = Math.max(0, Number(prog.failed || 0));
  const skipped = Math.max(0, Number(prog.skipped || 0));
  const excluded = Math.max(0, Number(session?.previewSummary?.excludedCount || 0));
  const pending = Math.max(0, total - imported - failed - skipped - excluded);
  return { total, imported, failed, skipped, excluded, pending };
}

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

export default function UnifiedMigrationHistory({
  sessions = [],
  branches = [],
  lockedType = null, // null | 'MEMBERS' | 'STAFF' | 'FINANCE'
  title = 'Migration History',
  emptyTitle = 'No migration sessions found',
  emptyDescription = 'Start a new migration or adjust your search and filter criteria.',
  maxRows = null,
  compact = false,
  onViewReport,
  onResumeSession,
  onDownloadErrors,
  onRetryFailed,
  onCancelSession,
  onDeleteDraft,
  storageKey = 'gymos_migration_hist_cols_v1',
}) {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState(lockedType || 'ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [showColumns, setShowColumns] = useState(false);
  const colMenuRef = useRef(null);

  const [columns, setColumns] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        const valid = parsed
          .filter((c) => DEFAULT_HISTORY_COLUMNS.some((d) => d.key === c.key))
          .map((c) => ({ ...DEFAULT_HISTORY_COLUMNS.find((d) => d.key === c.key), visible: Boolean(c.visible) }));
        for (const d of DEFAULT_HISTORY_COLUMNS) {
          if (!valid.some((v) => v.key === d.key)) valid.push(d);
        }
        if (valid.length > 0) return valid;
      }
    } catch {}
    return DEFAULT_HISTORY_COLUMNS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(columns));
    } catch {}
  }, [columns, storageKey]);

  useEffect(() => {
    const close = () => {
      setOpenMenuId(null);
      setShowColumns(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const branchNameById = useMemo(() => {
    const map = new Map();
    for (const b of branches) {
      map.set(String(b._id), b.city || b.name || 'Branch');
    }
    return map;
  }, [branches]);

  const resolveBranchName = (s) => {
    if (s.branchId && typeof s.branchId === 'object') {
      return s.branchId.city || s.branchId.name || 'All Branches';
    }
    if (s.branchId) return branchNameById.get(String(s.branchId)) || 'Branch';
    if (s.config?.destinationBranchId) {
      return branchNameById.get(String(s.config.destinationBranchId)) || 'Branch';
    }
    return 'All Branches';
  };

  const filteredAndSorted = useMemo(() => {
    const now = Date.now();
    const effectiveType = lockedType || typeFilter;
    const q = search.trim().toLowerCase();

    const list = sessions.filter((s) => {
      const mType = String(s.migrationType || 'MEMBERS').toUpperCase();
      if (effectiveType !== 'ALL' && mType !== effectiveType) return false;

      if (branchFilter !== 'ALL') {
        const sBranch =
          typeof s.branchId === 'object'
            ? s.branchId?._id
            : s.branchId || s.config?.destinationBranchId;
        if (String(sBranch || '') !== String(branchFilter)) return false;
      }

      if (statusFilter !== 'ALL') {
        if (statusFilter === 'IN_PROGRESS') {
          if (!DRAFT_STATUSES.has(s.status) && s.status !== 'RUNNING') return false;
        } else if (s.status !== statusFilter) {
          return false;
        }
      }

      if (dateFilter !== 'ALL' && s.createdAt) {
        const ageMs = now - new Date(s.createdAt).getTime();
        if (dateFilter === 'TODAY' && ageMs > 86400000) return false;
        if (dateFilter === '7D' && ageMs > 7 * 86400000) return false;
        if (dateFilter === '30D' && ageMs > 30 * 86400000) return false;
        if (dateFilter === '90D' && ageMs > 90 * 86400000) return false;
      }

      if (q) {
        const ref = String(s._id || '').slice(-6).toLowerCase();
        const bName = resolveBranchName(s).toLowerCase();
        const hay = `${s.name || ''} ${ref} ${bName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const dir = sortOrder === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const ca = getReconciledCounts(a);
      const cb = getReconciledCounts(b);
      if (sortBy === 'name') {
        return String(a.name || '').localeCompare(String(b.name || ''), 'en', { sensitivity: 'base' }) * dir;
      }
      if (sortBy === 'total') return (ca.total - cb.total) * dir;
      if (sortBy === 'succeeded') return (ca.imported - cb.imported) * dir;
      if (sortBy === 'failed') return (ca.failed - cb.failed) * dir;
      if (sortBy === 'status') return String(a.status || '').localeCompare(String(b.status || '')) * dir;
      return (new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()) * dir;
    });

    return list;
  }, [sessions, lockedType, typeFilter, branchFilter, statusFilter, dateFilter, search, sortBy, sortOrder, branchNameById]);

  const totalCount = filteredAndSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = maxRows
    ? filteredAndSorted.slice(0, maxRows)
    : filteredAndSorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  const visibleColumns = columns.filter((c) => {
    if (lockedType && c.key === 'type') return false;
    return c.visible || c.locked;
  });

  const handleSort = (field, explicitOrder = null) => {
    if (explicitOrder === 'asc' || explicitOrder === 'desc') {
      setSortBy(field);
      setSortOrder(explicitOrder);
      setPage(1);
      return;
    }
    if (sortBy === field) {
      setSortOrder((p) => (p === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder(field === 'name' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const hasFilters = Boolean(
    search.trim() ||
      (!lockedType && typeFilter !== 'ALL') ||
      branchFilter !== 'ALL' ||
      dateFilter !== 'ALL' ||
      statusFilter !== 'ALL'
  );

  const resetFilters = () => {
    setSearch('');
    if (!lockedType) setTypeFilter('ALL');
    setBranchFilter('ALL');
    setDateFilter('ALL');
    setStatusFilter('ALL');
    setPage(1);
  };

  const renderActionsMenu = (s) => {
    const isMenuOpen = openMenuId === s._id;
    const isDraft = DRAFT_STATUSES.has(s.status);
    const canDeleteDraft = DELETABLE_STATUSES.has(s.status) && getReconciledCounts(s).imported === 0;
    const canRetryFailed =
      getReconciledCounts(s).failed > 0 && ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED'].includes(s.status);
    const canCancel = isDraft || s.status === 'RUNNING';

    return (
      <PortalActionMenu
        open={isMenuOpen}
        onClose={() => setOpenMenuId(null)}
        trigger={
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(isMenuOpen ? null : s._id);
            }}
            aria-label={`Actions for ${s.name}`}
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        }
      >
        {onViewReport && (
          <button
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(null);
              onViewReport(s);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer text-left"
          >
            <Eye className="w-4 h-4 text-slate-400" />
            View Report
          </button>
        )}
        {isDraft && onResumeSession && (
          <button
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(null);
              onResumeSession(s);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2 text-[13px] font-medium text-[var(--accent-primary)] hover:bg-red-50 cursor-pointer text-left"
          >
            <Play className="w-4 h-4" />
            Resume Session
          </button>
        )}
        {onDownloadErrors && (
          <button
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(null);
              onDownloadErrors(s);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer text-left"
          >
            <Download className="w-4 h-4 text-slate-400" />
            Download Error Report
          </button>
        )}
        {canRetryFailed && onRetryFailed && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenMenuId(null);
              onRetryFailed(s);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2 text-[13px] font-medium text-amber-700 hover:bg-amber-50 cursor-pointer text-left"
          >
            <RefreshCw className="w-4 h-4" />
            Retry Failed Records
          </button>
        )}
        {canCancel && onCancelSession && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenMenuId(null);
              onCancelSession(s);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer text-left"
          >
            <XCircle className="w-4 h-4 text-slate-400" />
            Cancel Session
          </button>
        )}
        {canDeleteDraft && onDeleteDraft && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenMenuId(null);
              onDeleteDraft(s);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2 text-[13px] font-medium text-red-600 hover:bg-red-50 cursor-pointer text-left"
          >
            <Trash2 className="w-4 h-4 text-red-500" />
            Remove Draft
          </button>
        )}
      </PortalActionMenu>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">{title}</h2>
        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer self-start sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Filters
          </button>
        )}
      </div>

      {/* Filter & Sort Toolbar */}
      {!compact && (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search migration name, reference, or branch..."
                aria-label="Search migration history"
                className="w-full min-h-[38px] pl-9 pr-3 py-1.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)] placeholder-slate-400 focus:outline-none focus:border-[#D62E1F]"
              />
            </div>

            {!lockedType && (
              <select
                aria-label="Filter by migration type"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(1);
                }}
                className="min-h-[38px] px-3 py-1.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-secondary)] cursor-pointer"
              >
                <option value="ALL">All Types</option>
                <option value="MEMBERS">Members</option>
                <option value="STAFF">Employees</option>
                <option value="FINANCE">Payments &amp; Invoices</option>
              </select>
            )}

            <select
              aria-label="Filter by date range"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[38px] px-3 py-1.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-secondary)] cursor-pointer"
            >
              <option value="ALL">All Dates</option>
              <option value="TODAY">Last 24 hours</option>
              <option value="7D">Last 7 days</option>
              <option value="30D">Last 30 days</option>
              <option value="90D">Last 90 days</option>
            </select>

            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => {
                setBranchFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[38px] px-3 py-1.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-secondary)] cursor-pointer"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.city || b.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[38px] px-3 py-1.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-secondary)] cursor-pointer"
            >
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="PARTIALLY_COMPLETED">Partially Completed</option>
              <option value="IN_PROGRESS">Draft / In Progress</option>
              <option value="FAILED">Failed</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="ROLLED_BACK">Rolled Back</option>
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SortDropdown
              title="Sort Migrations"
              options={HISTORY_SORT_OPTIONS}
              sortBy={sortBy}
              sortOrder={sortOrder}
              defaultSortBy="createdAt"
              defaultSortOrder="desc"
              onChange={handleSort}
              onReset={() => {
                setSortBy('createdAt');
                setSortOrder('desc');
                setPage(1);
              }}
            />

            <div className="relative" ref={colMenuRef} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setShowColumns((p) => !p)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Columns3 className="w-3.5 h-3.5" />
                Columns
              </button>
              {showColumns && (
                <div className="absolute right-0 top-full mt-1.5 z-50 w-64 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between pb-1.5 border-b border-[var(--border-secondary)]">
                    <span className="text-[13px] font-semibold text-[var(--text-primary)]">Columns</span>
                    <button
                      type="button"
                      onClick={() => setColumns(DEFAULT_HISTORY_COLUMNS)}
                      className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                  {columns
                    .filter((c) => !(lockedType && c.key === 'type'))
                    .map((col) => (
                      <label
                        key={col.key}
                        className="flex items-center gap-2 py-1 text-[13px] text-[var(--text-secondary)] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={col.visible || col.locked}
                          disabled={col.locked}
                          onChange={() =>
                            setColumns((prev) =>
                              prev.map((c) =>
                                c.key === col.key && !c.locked ? { ...c, visible: !c.visible } : c
                              )
                            )
                          }
                          className="w-4 h-4 accent-[#D62E1F] rounded"
                        />
                        <span>{col.label}</span>
                      </label>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Table / Cards / Empty */}
      {pageItems.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--border-primary)] bg-[var(--bg-elevated)]/50 py-10 px-6 text-center">
          <FileSpreadsheet className="w-7 h-7 text-slate-400 mx-auto mb-2" />
          <div className="text-[14px] font-semibold text-[var(--text-primary)]">{emptyTitle}</div>
          <p className="text-[13px] text-[var(--text-muted)] mt-1">{emptyDescription}</p>
        </div>
      ) : !isDesktop ? (
        <div className="space-y-2.5">
          {pageItems.map((s) => {
            const counts = getReconciledCounts(s);
            const imp = formatMigrationStatus(s);
            const isFinance = String(s.migrationType || '').toUpperCase() === 'FINANCE';
            const bio = isFinance ? null : formatBiometricSyncStatus(s.biometricSyncSummary);
            const tInfo = TYPE_LABELS[String(s.migrationType || 'MEMBERS').toUpperCase()] || TYPE_LABELS.MEMBERS;
            return (
              <div key={s._id} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => (DRAFT_STATUSES.has(s.status) ? onResumeSession?.(s) : onViewReport?.(s))}
                      className="text-[14px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] truncate block text-left cursor-pointer"
                    >
                      {s.name}
                    </button>
                    <div className="text-[12px] text-[var(--text-muted)] mt-0.5">
                      #{String(s._id).slice(-6).toUpperCase()} · {formatDateTime(s.createdAt)} · {resolveBranchName(s)}
                    </div>
                  </div>
                  {renderActionsMenu(s)}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${tInfo.cls}`}>
                    {tInfo.label}
                  </span>
                  <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${toneClasses(imp.tone)}`}>
                    {imp.label}
                  </span>
                  {bio ? (
                    <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${toneClasses(bio.tone)}`}>
                      Sync: {bio.label}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium border bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]">
                      Sync: N/A
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-2 pt-2 border-t border-[var(--border-secondary)] text-[12px]">
                  <div>
                    <div className="text-[var(--text-muted)]">Total</div>
                    <div className="font-semibold text-[var(--text-primary)]">{counts.total}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">Imported</div>
                    <div className="font-semibold text-emerald-700">{counts.imported}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">Skipped</div>
                    <div className="font-semibold text-amber-700">{counts.skipped + counts.excluded}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">Failed</div>
                    <div className="font-semibold text-red-700">{counts.failed}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="border border-[var(--border-primary)] rounded-lg overflow-x-auto bg-[var(--bg-card)]">
          <table className="w-full text-left border-collapse">
            <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)]">
              <tr className="text-[13px] font-semibold text-[var(--text-secondary)]">
                {visibleColumns.map((col) => {
                  const sortableMap = {
                    name: 'name',
                    createdAt: 'createdAt',
                    total: 'total',
                    succeeded: 'succeeded',
                    failed: 'failed',
                    importStatus: 'status',
                  };
                  const sortField = sortableMap[col.key] || null;
                  return (
                    <th key={col.key} className="py-3 px-3 whitespace-nowrap">
                      {sortField ? (
                        <SortColumnHeader
                          label={col.label}
                          field={sortField}
                          sortBy={sortBy}
                          sortOrder={sortOrder}
                          onSort={handleSort}
                        />
                      ) : (
                        col.label
                      )}
                    </th>
                  );
                })}
                <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {pageItems.map((s) => {
                const counts = getReconciledCounts(s);
                const imp = formatMigrationStatus(s);
                const isFinance = String(s.migrationType || '').toUpperCase() === 'FINANCE';
                const bio = isFinance ? null : formatBiometricSyncStatus(s.biometricSyncSummary);
                const tInfo = TYPE_LABELS[String(s.migrationType || 'MEMBERS').toUpperCase()] || TYPE_LABELS.MEMBERS;
                const skippedOrExcl = counts.skipped + counts.excluded;

                return (
                  <tr
                    key={s._id}
                    onClick={() => (DRAFT_STATUSES.has(s.status) ? onResumeSession?.(s) : onViewReport?.(s))}
                    className="hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    {visibleColumns.map((col) => {
                      switch (col.key) {
                        case 'name':
                          return (
                            <td key={col.key} className="py-3 px-3">
                              <div className="font-semibold text-[var(--text-primary)]">{s.name}</div>
                              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                                #{String(s._id).slice(-6).toUpperCase()}
                              </div>
                            </td>
                          );
                        case 'type':
                          return (
                            <td key={col.key} className="py-3 px-3 whitespace-nowrap">
                              <span className={`inline-flex px-2 py-0.5 rounded-md text-[12px] font-medium border ${tInfo.cls}`}>
                                {tInfo.label}
                              </span>
                            </td>
                          );
                        case 'createdAt':
                          return (
                            <td key={col.key} className="py-3 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                              {formatDateTime(s.createdAt)}
                            </td>
                          );
                        case 'branch':
                          return (
                            <td key={col.key} className="py-3 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                              {resolveBranchName(s)}
                            </td>
                          );
                        case 'total':
                          return (
                            <td key={col.key} className="py-3 px-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                              {counts.total}
                              {counts.pending > 0 && (
                                <span className="ml-1 text-[11px] text-[var(--text-muted)]">
                                  ({counts.pending} pend.)
                                </span>
                              )}
                            </td>
                          );
                        case 'succeeded':
                          return (
                            <td key={col.key} className="py-3 px-3 font-semibold text-emerald-700 whitespace-nowrap">
                              {counts.imported}
                            </td>
                          );
                        case 'skipped':
                          return (
                            <td key={col.key} className="py-3 px-3 font-medium text-amber-700 whitespace-nowrap">
                              {skippedOrExcl}
                            </td>
                          );
                        case 'failed':
                          return (
                            <td key={col.key} className="py-3 px-3 font-semibold text-red-700 whitespace-nowrap">
                              {counts.failed}
                            </td>
                          );
                        case 'importStatus':
                          return (
                            <td key={col.key} className="py-3 px-3 whitespace-nowrap">
                              <span className={`inline-flex px-2 py-0.5 rounded-md text-[12px] font-medium border ${toneClasses(imp.tone)}`}>
                                {imp.label}
                              </span>
                            </td>
                          );
                        case 'biometricSync':
                          return (
                            <td key={col.key} className="py-3 px-3 whitespace-nowrap">
                              {bio ? (
                                <span className={`inline-flex px-2 py-0.5 rounded-md text-[12px] font-medium border ${toneClasses(bio.tone)}`}>
                                  {bio.label}
                                </span>
                              ) : (
                                <span className="text-[12px] text-[var(--text-muted)]">Not Applicable</span>
                              )}
                            </td>
                          );
                        default:
                          return <td key={col.key} className="py-3 px-3">—</td>;
                      }
                    })}
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      {renderActionsMenu(s)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {!maxRows && totalCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[var(--border-primary)] text-[13px] text-[var(--text-secondary)]">
          <div className="flex items-center gap-3">
            <span>
              Showing <strong className="text-[var(--text-primary)]">{(safePage - 1) * pageSize + 1}</strong>–
              <strong className="text-[var(--text-primary)]">{Math.min(totalCount, safePage * pageSize)}</strong> of{' '}
              <strong className="text-[var(--text-primary)]">{totalCount}</strong>
            </span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[13px] text-[var(--text-secondary)] cursor-pointer"
            >
              <option value={10}>10 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer disabled:cursor-default"
            >
              <ChevronLeft className="w-4 h-4" />
              Prev
            </button>
            <span className="px-2.5 text-[13px] font-medium text-[var(--text-secondary)]">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer disabled:cursor-default"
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
