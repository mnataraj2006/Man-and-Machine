import React, { useState, useEffect, useCallback } from 'react';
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
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import useMediaQuery from '../../hooks/useMediaQuery.js';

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
        label: 'Removed from Device',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'PENDING':
      return {
        label: 'Removal Pending',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'PARTIAL':
      return {
        label: 'Partial Removal',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'FAILED':
      return {
        label: 'Removal Failed',
        cls: 'bg-red-50 text-red-700 border-red-200',
      };
    case 'UNSUPPORTED_HARDWARE':
      return {
        label: 'Manual Removal Required',
        cls: 'bg-orange-50 text-orange-800 border-orange-200',
      };
    case 'NONE':
    default:
      return {
        label: 'No Device Enrollment',
        cls: 'bg-slate-100 text-slate-600 border-slate-200',
      };
  }
}

export default function DeletedMembersPanel({
  branches = [],
  onMemberRestored,
  onFeedback,
  userRole = 'ADMIN',
}) {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [members, setMembers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('ALL');
  const [deletedFrom, setDeletedFrom] = useState('');
  const [deletedTo, setDeletedTo] = useState('');

  const [restoreTarget, setRestoreTarget] = useState(null);
  const [restoreReason, setRestoreReason] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);

  const [permTarget, setPermTarget] = useState(null);
  const [permConfirmText, setPermConfirmText] = useState('');
  const [permReason, setPermReason] = useState('');
  const [permBusy, setPermBusy] = useState(false);
  const [permError, setPermError] = useState('');

  const [retryingId, setRetryingId] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchDeleted = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminService.getDeletedMembers({
        page,
        limit: 25,
        search: search || undefined,
        branchId: branchId !== 'ALL' ? branchId : undefined,
        deletedFrom: deletedFrom || undefined,
        deletedTo: deletedTo || undefined,
      });
      setMembers(res.members || []);
      setTotal(res.total || 0);
      setTotalPages(res.totalPages || 1);
    } catch (err) {
      setError(err.message || 'Failed to load deleted members.');
    } finally {
      setLoading(false);
    }
  }, [page, search, branchId, deletedFrom, deletedTo]);

  useEffect(() => {
    fetchDeleted();
  }, [fetchDeleted]);

  const handleRestoreSubmit = async (e) => {
    e.preventDefault();
    if (!restoreTarget || restoreBusy) return;
    setRestoreBusy(true);
    try {
      const res = await adminService.restoreMember(restoreTarget.id, { reason: restoreReason.trim() });
      setRestoreTarget(null);
      setRestoreReason('');
      onFeedback?.('success', res.message || 'Member restored.');
      await fetchDeleted();
      onMemberRestored?.();
    } catch (err) {
      onFeedback?.('error', err.message || 'Failed to restore member.');
    } finally {
      setRestoreBusy(false);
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
        confirmationText: permConfirmText,
        reason: permReason.trim(),
      });
      setPermTarget(null);
      setPermConfirmText('');
      setPermReason('');
      onFeedback?.('success', res.message || 'Member permanently deleted.');
      await fetchDeleted();
    } catch (err) {
      setPermError(err.message || 'Permanent deletion failed.');
    } finally {
      setPermBusy(false);
    }
  };

  const canPermanentDelete = ['SUPER_ADMIN', 'ADMIN'].includes(String(userRole || '').toUpperCase());

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search deleted member, ID, phone..."
              aria-label="Search deleted members"
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-[14px] text-slate-900"
            />
          </div>

          <select
            aria-label="Filter deleted members by branch"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setPage(1);
            }}
            className="min-h-[38px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-[14px] text-slate-700 cursor-pointer"
          >
            <option value="ALL">All Branches</option>
            {branches.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name || b.city}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Deleted from date"
              value={deletedFrom}
              onChange={(e) => {
                setDeletedFrom(e.target.value);
                setPage(1);
              }}
              className="min-h-[38px] px-2.5 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-700"
            />
            <span className="text-slate-400 text-xs">to</span>
            <input
              type="date"
              aria-label="Deleted to date"
              value={deletedTo}
              onChange={(e) => {
                setDeletedTo(e.target.value);
                setPage(1);
              }}
              className="min-h-[38px] px-2.5 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-700"
            />
          </div>
        </div>

        <span className="text-[13px] font-medium text-slate-600">
          {total} deleted member{total === 1 ? '' : 's'}
        </span>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-[13px] text-red-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={fetchDeleted} className="underline font-medium cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-[14px] text-slate-500">Loading deleted members...</div>
      ) : members.length === 0 ? (
        <div className="py-12 text-center border border-slate-200 rounded-lg bg-slate-50/50 space-y-1">
          <p className="text-[15px] font-semibold text-slate-900">No deleted members found</p>
          <p className="text-[13px] text-slate-500">
            Soft-deleted members appear here with their biometric cleanup status and restoration controls.
          </p>
        </div>
      ) : isDesktop ? (
        <div className="border border-slate-200 rounded-lg overflow-x-auto bg-white">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-[13px] font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Branch</th>
                <th className="py-3 px-4">Deleted By & Date</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4">Biometric Cleanup</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-[13px]">
              {members.map((m) => {
                const bioBadge = getBiometricRemovalBadge(m.biometricRemovalStatus);
                return (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 text-[14px]">{m.name}</div>
                      <div className="text-[12px] text-slate-500">
                        ID: {m.clientId || '—'} {m.phone ? `· ${m.phone}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{m.branch?.name || m.branch?.city || '—'}</td>
                    <td className="py-3 px-4">
                      <div className="text-slate-800 font-medium">{m.deletedBy?.name || 'Admin'}</div>
                      <div className="text-[12px] text-slate-500">{formatDateTime(m.deletedAt)}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-[220px] truncate" title={m.deletionReason}>
                      {m.deletionReason || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[12px] font-medium border ${bioBadge.cls}`}>
                        <Fingerprint className="w-3.5 h-3.5" />
                        {bioBadge.label}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {m.canRetryBiometricRemoval && (
                          <button
                            type="button"
                            disabled={retryingId === m.id}
                            onClick={() => handleRetryBiometric(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[12px] font-medium cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Retry Sync
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRestoreReason('');
                            setRestoreTarget(m);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-medium cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                        {canPermanentDelete && (
                          <button
                            type="button"
                            onClick={() => {
                              setPermConfirmText('');
                              setPermReason('');
                              setPermError('');
                              setPermTarget(m);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[12px] font-medium cursor-pointer"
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
          {members.map((m) => {
            const bioBadge = getBiometricRemovalBadge(m.biometricRemovalStatus);
            return (
              <div key={m.id} className="border border-slate-200 rounded-lg p-4 bg-white space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900 text-[15px]">{m.name}</div>
                    <div className="text-[12px] text-slate-500">ID: {m.clientId || '—'} · {m.branch?.name || 'Branch'}</div>
                  </div>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${bioBadge.cls}`}>
                    {bioBadge.label}
                  </span>
                </div>
                <div className="text-[12px] text-slate-600">
                  Deleted by {m.deletedBy?.name || 'Admin'} on {formatDateTime(m.deletedAt)}
                  {m.deletionReason ? ` · "${m.deletionReason}"` : ''}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setRestoreReason('');
                      setRestoreTarget(m);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-[12px] font-medium text-slate-700 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore
                  </button>
                  {canPermanentDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        setPermConfirmText('');
                        setPermReason('');
                        setPermError('');
                        setPermTarget(m);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-red-200 bg-red-50 text-[12px] font-medium text-red-700 cursor-pointer"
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

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-[13px]">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" /> Prev
          </button>
          <span>Page {page} of {totalPages}</span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
          >
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Restore Member Modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-[17px] font-semibold text-slate-900">Restore Member</h3>
              <button type="button" onClick={() => setRestoreTarget(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRestoreSubmit} className="p-5 space-y-4">
              <div className="text-[13px] text-slate-700 space-y-2">
                <p>
                  Restore <strong>{restoreTarget.name}</strong> (Member ID: <strong>{restoreTarget.clientId || '—'}</strong>)?
                </p>
                <ul className="list-disc pl-5 text-slate-600 space-y-1 text-[12px]">
                  <li>Original Member ID (<strong>{restoreTarget.clientId || '—'}</strong>) is preserved.</li>
                  <li>Expired or cancelled memberships are not automatically reactivated.</li>
                  {['PENDING', 'PARTIAL', 'ACKNOWLEDGED', 'VERIFIED', 'FAILED'].includes(restoreTarget.biometricRemovalStatus) && (
                    <li className="text-amber-700 font-medium">
                      Biometric templates may have been removed from devices; face or fingerprint re-enrollment may be required.
                    </li>
                  )}
                </ul>
              </div>
              <div>
                <label className="block text-[13px] font-medium text-slate-700 mb-1">Restoration Note (Optional)</label>
                <input
                  type="text"
                  value={restoreReason}
                  onChange={(e) => setRestoreReason(e.target.value)}
                  placeholder="e.g., Member rejoined"
                  className="w-full min-h-[38px] px-3 border border-slate-300 rounded-lg text-[14px]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRestoreTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={restoreBusy}
                  className="px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {restoreBusy ? 'Restoring...' : 'Confirm Restore'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Permanent Delete Modal */}
      {permTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-[17px] font-semibold text-red-700">Permanent Deletion</h3>
              <button type="button" onClick={() => setPermTarget(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePermanentDeleteSubmit} className="p-5 space-y-4">
              {permError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[12px] text-red-700">{permError}</div>
              )}
              <p className="text-[13px] text-slate-700">
                Permanently remove <strong>{permTarget.name}</strong> (ID: <strong>{permTarget.clientId}</strong>)? This action is blocked automatically if financial or attendance records exist.
              </p>
              <div>
                <label className="block text-[12px] font-medium text-slate-700 mb-1">
                  Type <strong>PERMANENTLY DELETE</strong> to confirm
                </label>
                <input
                  type="text"
                  value={permConfirmText}
                  onChange={(e) => setPermConfirmText(e.target.value)}
                  placeholder="PERMANENTLY DELETE"
                  className="w-full min-h-[38px] px-3 border border-slate-300 rounded-lg text-[14px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-slate-700 mb-1">Reason (Optional)</label>
                <input
                  type="text"
                  value={permReason}
                  onChange={(e) => setPermReason(e.target.value)}
                  className="w-full min-h-[38px] px-3 border border-slate-300 rounded-lg text-[14px]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPermTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={permBusy || permConfirmText.trim() !== 'PERMANENTLY DELETE'}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {permBusy ? 'Deleting...' : 'Permanently Delete'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
