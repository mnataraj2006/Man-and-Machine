import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import biometricService from '../../services/biometricService.js';

const PAGE_SIZE = 15;

const formatGymDateTime = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function FailedDeletionsPanel({
  items = [],
  loading = false,
  error = '',
  devices = [],
  onRefresh,
  showToast,
}) {
  const [search, setSearch] = useState('');
  const [deviceFilter, setDeviceFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);
  const [retrying, setRetrying] = useState(false);
  const [detailItem, setDetailItem] = useState(null);

  const uniqueStatuses = useMemo(
    () => Array.from(new Set(items.map((i) => i.status).filter(Boolean))).sort(),
    [items]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (deviceFilter !== 'ALL' && item.deviceName !== deviceFilter && String(item.deviceId || '') !== deviceFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (dateFrom && item.deletionDate && new Date(item.deletionDate) < new Date(dateFrom)) return false;
      if (dateTo && item.deletionDate && new Date(item.deletionDate) > new Date(`${dateTo}T23:59:59`)) return false;
      if (q) {
        const hay = `${item.employeeName || ''} ${item.actualPin || ''} ${item.deviceName || ''} ${item.failureReason || ''} ${item.safetyReason || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, search, deviceFilter, statusFilter, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const eligibleFiltered = filtered.filter((i) => i.eligibleForRetry);
  const eligiblePageIds = pageItems.filter((i) => i.eligibleForRetry).map((i) => i.id);

  const handleRetry = async (payload) => {
    setRetrying(true);
    try {
      const res = await biometricService.retryFailedEmployeeDeletions(payload);
      showToast?.('success', `Queued ${res.queued || 0} deletion command(s), skipped ${res.skipped || 0}.`);
      setSelectedIds([]);
      await onRefresh?.();
    } catch (err) {
      showToast?.('error', err?.message || 'Failed to retry deletions.');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Failed &amp; Incomplete Biometric Deletions
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Safely review and retry failed or expired deletions. Active members and employees are always protected.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            disabled={retrying || selectedIds.length === 0}
            onClick={() => handleRetry({ commandIds: selectedIds })}
            className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
          >
            Retry Selected ({selectedIds.length})
          </button>
          <button
            type="button"
            disabled={retrying || eligibleFiltered.length === 0}
            onClick={() => handleRetry({ retryAllEligible: true })}
            className="h-8 px-3.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            Retry All Eligible ({eligibleFiltered.length})
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-2.5 flex flex-wrap items-center gap-2.5 text-xs">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search employee, PIN, device, or reason..."
            className="w-full h-8 pl-8 pr-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
        </div>
        <select
          value={deviceFilter}
          onChange={(e) => {
            setDeviceFilter(e.target.value);
            setPage(1);
          }}
          className="h-8 px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
        >
          <option value="ALL">All Devices</option>
          {devices.map((d) => (
            <option key={d._id} value={d.deviceName}>{d.deviceName}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="h-8 px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
        >
          <option value="ALL">All Statuses</option>
          {uniqueStatuses.map((st) => (
            <option key={st} value={st}>{st}</option>
          ))}
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          aria-label="From date"
          className="h-8 px-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setPage(1);
          }}
          aria-label="To date"
          className="h-8 px-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-500 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-3 w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all eligible on page"
                    checked={eligiblePageIds.length > 0 && eligiblePageIds.every((id) => selectedIds.includes(id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds((prev) => Array.from(new Set([...prev, ...eligiblePageIds])));
                      } else {
                        setSelectedIds((prev) => prev.filter((id) => !eligiblePageIds.includes(id)));
                      }
                    }}
                  />
                </th>
                <th className="py-2.5 px-3 font-medium">Employee</th>
                <th className="py-2.5 px-3 font-medium">PIN</th>
                <th className="py-2.5 px-3 font-medium">Device</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium">Last Attempted</th>
                <th className="py-2.5 px-3 font-medium">Retries</th>
                <th className="py-2.5 px-3 font-medium">Failure / Safety Reason</th>
                <th className="py-2.5 px-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-secondary)]">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-[var(--text-muted)]">
                    Loading failed deletions...
                  </td>
                </tr>
              ) : pageItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 px-4 text-center">
                    <div className="space-y-1.5">
                      <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto" />
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        {items.length === 0
                          ? 'No failed or incomplete biometric deletions'
                          : 'No records match your current filters'}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {items.length === 0
                          ? 'All queued deletions have completed or are not awaiting recovery.'
                          : 'Try adjusting your search or filter selections.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                pageItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-hover)] transition-colors">
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        disabled={!item.eligibleForRetry}
                        checked={selectedIds.includes(item.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, item.id] : prev.filter((x) => x !== item.id)
                          )
                        }
                      />
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-primary)]">
                      <div className="font-medium">{item.employeeName}</div>
                      {item.employeeDeletedPermanently && (
                        <div className="text-[10px] text-[var(--text-muted)]">Permanently deleted</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[var(--text-primary)]">{item.actualPin}</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                      <div>{item.deviceName}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">{item.deviceStatus}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[11px] font-medium text-[var(--text-primary)]">
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-muted)] whitespace-nowrap">
                      {formatGymDateTime(item.lastAttemptAt || item.updatedAt || item.deletionDate)}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[var(--text-secondary)]">
                      {item.retryCount ?? 0}
                    </td>
                    <td className="py-2.5 px-3 max-w-xs truncate">
                      {!item.isSafeToDelete ? (
                        <span className="text-amber-500">{item.safetyReason}</span>
                      ) : (
                        <span className="text-[var(--text-secondary)]">{item.failureReason || '—'}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailItem(item)}
                          className="h-7 px-2 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" /> Details
                        </button>
                        <button
                          type="button"
                          disabled={retrying || !item.eligibleForRetry}
                          onClick={() => handleRetry({ commandIds: [item.id] })}
                          className="h-7 px-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
                        >
                          Safe Retry
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {filtered.length > PAGE_SIZE && (
          <div className="px-4 py-2.5 border-t border-[var(--border-secondary)] flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-7 w-7 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 tabular-nums text-[var(--text-primary)]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-7 w-7 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Details modal */}
      {detailItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Deletion Record Details</h3>
              <button type="button" onClick={() => setDetailItem(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] divide-y divide-[var(--border-secondary)]">
              {[
                ['Employee', detailItem.employeeName],
                ['Biometric PIN', detailItem.actualPin],
                ['Device', `${detailItem.deviceName} (${detailItem.deviceStatus})`],
                ['Status', detailItem.status],
                ['Retry Count', String(detailItem.retryCount ?? 0)],
                ['Safe to Delete', detailItem.isSafeToDelete ? 'Yes' : 'No (Blocked by safety check)'],
                ['Last Attempted', formatGymDateTime(detailItem.lastAttemptAt || detailItem.updatedAt || detailItem.deletionDate)],
              ].map(([k, v]) => (
                <div key={k} className="px-3 py-2 flex items-center justify-between gap-3">
                  <span className="text-[var(--text-muted)]">{k}</span>
                  <span className="text-[var(--text-primary)] font-medium text-right">{v}</span>
                </div>
              ))}
            </div>
            {(detailItem.safetyReason || detailItem.failureReason) && (
              <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2.5 text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)] block mb-0.5">Reason</strong>
                {!detailItem.isSafeToDelete ? detailItem.safetyReason : detailItem.failureReason}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Close
              </button>
              {detailItem.eligibleForRetry && (
                <button
                  type="button"
                  disabled={retrying}
                  onClick={async () => {
                    await handleRetry({ commandIds: [detailItem.id] });
                    setDetailItem(null);
                  }}
                  className="h-8 px-3.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Safe Retry
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
