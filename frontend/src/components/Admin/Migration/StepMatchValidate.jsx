import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Search,
  Users,
  Table2,
  AlertTriangle,
} from 'lucide-react';
import { migrationService } from '../../../services/migrationService';
import {
  DECISIONS,
  DECISION_ORDER,
  classifyRecordDecision,
  decisionToBackendClassification,
  formatCategoryLabel,
  formatCurrency,
  formatShortDate,
  getDecisionMeta,
  getRecordDecisionReason,
} from '../../../utils/migrationDecisions.js';

function DecisionBadge({ decisionKey }) {
  const meta = getDecisionMeta(decisionKey);
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap ${meta.badgeClass}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
      {meta.shortLabel}
    </span>
  );
}

export default function StepMatchValidate({
  session,
  reconciliationSummary,
  onOpenConflict,
  onContinueToIssues,
  onBack,
  busy = false,
}) {
  const sources = session?.sources || [];
  const availableCategories = Object.keys(reconciliationSummary?.byCategory || {});
  const hasMembers = availableCategories.some((c) => ['MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS'].includes(c));

  const [viewMode, setViewMode] = useState(hasMembers ? 'MEMBER_CENTRIC' : 'CATEGORY');
  const [categoryFilter, setCategoryFilter] = useState(availableCategories[0] || 'ALL');
  const [decisionFilter, setDecisionFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [memberRows, setMemberRows] = useState([]);
  const [stagingRows, setStagingRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [expandedMemberId, setExpandedMemberId] = useState(null);

  // Sync default view when summary loads
  useEffect(() => {
    if (viewMode === 'CATEGORY' && categoryFilter === 'ALL' && availableCategories.length > 0) {
      setCategoryFilter(availableCategories[0]);
    }
  }, [availableCategories, categoryFilter, viewMode]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setAppliedSearch(search.trim());
    }, 280);
    return () => clearTimeout(t);
  }, [search]);

  const loadData = useCallback(async () => {
    if (!session?._id) return;
    setLoading(true);
    try {
      if (viewMode === 'MEMBER_CENTRIC') {
        const res = await migrationService.getMemberPreview(session._id, {
          page,
          limit: 25,
          ...(decisionFilter !== 'ALL' ? { decision: decisionFilter } : {}),
          ...(sourceFilter !== 'ALL' ? { sourceId: sourceFilter } : {}),
          ...(appliedSearch ? { search: appliedSearch } : {}),
        });
        setMemberRows(res.members || []);
        setTotal(res.total || 0);
        setTotalPages(res.totalPages || 1);
      } else {
        const backendClass = decisionFilter !== 'ALL' ? decisionToBackendClassification(decisionFilter) : '';
        const res = await migrationService.listStagingRecords(session._id, {
          page,
          limit: 25,
          ...(categoryFilter !== 'ALL' ? { category: categoryFilter } : {}),
          ...(backendClass ? { classification: backendClass } : {}),
          ...(sourceFilter !== 'ALL' ? { sourceId: sourceFilter } : {}),
          ...(appliedSearch ? { search: appliedSearch } : {}),
        });
        setStagingRows(res.records || []);
        setTotal(res.total || 0);
        setTotalPages(res.totalPages || 1);
      }
    } catch {
      setMemberRows([]);
      setStagingRows([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [session?._id, viewMode, page, categoryFilter, decisionFilter, sourceFilter, appliedSearch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const dc = reconciliationSummary?.decisionCounts || {
    createNew: reconciliationSummary?.newMembers ?? 0,
    updateExisting: reconciliationSummary?.existingMembers ?? 0,
    keepExisting: reconciliationSummary?.recordsToSkip ?? 0,
    skipDuplicate: reconciliationSummary?.duplicateRows ?? 0,
    requiresReview: reconciliationSummary?.needsReview ?? 0,
    invalidBlocked: reconciliationSummary?.invalidRecords ?? 0,
  };

  const countByDecision = {
    CREATE_NEW: dc.createNew || 0,
    UPDATE_EXISTING: dc.updateExisting || 0,
    KEEP_EXISTING: dc.keepExisting || 0,
    SKIP_DUPLICATE: dc.skipDuplicate || 0,
    REQUIRES_REVIEW: dc.requiresReview || 0,
    INVALID_BLOCKED: dc.invalidBlocked || 0,
  };

  const pendingIssuesCount = countByDecision.REQUIRES_REVIEW + countByDecision.INVALID_BLOCKED;

  return (
    <div className="space-y-4">
      {/* Explicit 6-decision summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-[var(--border-primary)] rounded-lg bg-[var(--bg-card)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] overflow-hidden">
        {DECISION_ORDER.map((key) => {
          const meta = DECISIONS[key];
          const count = countByDecision[key];
          const active = decisionFilter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setPage(1);
                setDecisionFilter(active ? 'ALL' : key);
              }}
              className={`px-3.5 py-3 text-left transition-colors cursor-pointer ${
                active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-hover)]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                <span className="truncate">{meta.shortLabel}</span>
              </div>
              <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
                {count.toLocaleString()}
              </div>
            </button>
          );
        })}
      </div>

      {/* Simple 4-control filter bar + view switch */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode('MEMBER_CENTRIC');
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-[12px] font-medium cursor-pointer ${
                viewMode === 'MEMBER_CENTRIC'
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Member-centric preview
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('CATEGORY');
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-[12px] font-medium cursor-pointer ${
                viewMode === 'CATEGORY'
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              Category tables
            </button>
          </div>

          <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
            Showing {total.toLocaleString()} {viewMode === 'MEMBER_CENTRIC' ? 'member(s)' : 'record(s)'}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            disabled={viewMode === 'MEMBER_CENTRIC'}
            onChange={(e) => {
              setPage(1);
              setCategoryFilter(e.target.value);
            }}
            className="min-h-[36px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12.5px] text-[var(--text-primary)] disabled:opacity-50"
          >
            <option value="ALL">All categories</option>
            {availableCategories.map((c) => (
              <option key={c} value={c}>
                {formatCategoryLabel(c)} ({reconciliationSummary?.byCategory?.[c] || 0})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by decision status"
            value={decisionFilter}
            onChange={(e) => {
              setPage(1);
              setDecisionFilter(e.target.value);
            }}
            className="min-h-[36px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12.5px] text-[var(--text-primary)]"
          >
            <option value="ALL">All decisions</option>
            {DECISION_ORDER.map((k) => (
              <option key={k} value={k}>
                {DECISIONS[k].label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by source file"
            value={sourceFilter}
            onChange={(e) => {
              setPage(1);
              setSourceFilter(e.target.value);
            }}
            className="min-h-[36px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12.5px] text-[var(--text-primary)]"
          >
            <option value="ALL">All source files</option>
            {sources.map((s) => (
              <option key={s.sourceId} value={s.sourceId}>
                {s.fileName || s.sourceId}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, Member ID, phone..."
              className="w-full min-h-[36px] pl-8 pr-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12.5px] text-[var(--text-primary)]"
            />
          </div>
        </div>
      </div>

      {/* Main Data Table (no nested vertical scroll container) */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          {viewMode === 'MEMBER_CENTRIC' ? (
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <tr>
                  <th className="py-2.5 pl-4 pr-2 w-8" />
                  <th className="py-2.5 px-3">Member ID</th>
                  <th className="py-2.5 px-3">Member</th>
                  <th className="py-2.5 px-3">Biometric PIN</th>
                  <th className="py-2.5 px-3">Memberships</th>
                  <th className="py-2.5 px-3 text-right">Payments</th>
                  <th className="py-2.5 px-3">Access</th>
                  <th className="py-2.5 px-3">Decision &amp; Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[var(--text-muted)]">
                      Loading member-centric preview…
                    </td>
                  </tr>
                ) : memberRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[var(--text-muted)]">
                      No matching members found for the selected filters.
                    </td>
                  </tr>
                ) : (
                  memberRows.map((m) => {
                    const isOpen = expandedMemberId === m._id;
                    return (
                      <React.Fragment key={m._id}>
                        <tr className="hover:bg-[var(--bg-hover)]/60 align-top">
                          <td className="py-2.5 pl-4 pr-2">
                            <button
                              type="button"
                              onClick={() => setExpandedMemberId(isOpen ? null : m._id)}
                              aria-label="Toggle member details"
                              className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[12px] text-[var(--text-primary)] whitespace-nowrap">
                            <div>{m.memberId}</div>
                            {m.gymosId && m.gymosId !== m.memberId && (
                              <div className="text-[10.5px] text-[var(--text-muted)]">GymOS: {m.gymosId}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[var(--text-primary)]">{m.fullName}</div>
                            <div className="text-[11.5px] text-[var(--text-muted)]">{m.phone || m.email || '—'}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[12px] text-[var(--text-secondary)]">
                            {m.biometricPin || '—'}
                          </td>
                          <td className="py-2.5 px-3">
                            {m.memberships.length > 0 ? (
                              <div>
                                <div className="font-medium text-[var(--text-primary)]">
                                  {m.memberships.length} plan{m.memberships.length === 1 ? '' : 's'}
                                </div>
                                <div className="text-[11px] text-[var(--text-muted)] truncate max-w-[180px]">
                                  {m.memberships[0].planName || 'Unnamed plan'}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {m.paymentSummary.count > 0 ? (
                              <div>
                                <div className="font-medium text-[var(--text-primary)]">
                                  {formatCurrency(m.paymentSummary.totalPaid)}
                                </div>
                                <div className="text-[11px] text-[var(--text-muted)]">
                                  {m.paymentSummary.count} txn{m.paymentSummary.count === 1 ? '' : 's'}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                m.expectedAccess === 'VALID'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                                  : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {m.expectedAccess}
                            </span>
                            <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">{m.accessReason}</div>
                          </td>
                          <td className="py-2.5 px-3 min-w-[230px]">
                            <div className="flex items-center justify-between gap-2">
                              <DecisionBadge decisionKey={m.decision} />
                              {m.recordId && (m.decision === 'REQUIRES_REVIEW' || m.decision === 'INVALID_BLOCKED') && (
                                <button
                                  type="button"
                                  onClick={() => onOpenConflict(m.recordId)}
                                  className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                                >
                                  Review
                                </button>
                              )}
                            </div>
                            <div className="text-[11.5px] text-[var(--text-muted)] mt-1 leading-snug">
                              {m.decisionReason}
                            </div>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-[var(--bg-secondary)]/70">
                            <td colSpan={8} className="px-6 py-3.5 space-y-3 text-[12px]">
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                <div>
                                  <div className="font-semibold text-[var(--text-primary)] mb-1.5">
                                    Linked Memberships ({m.memberships.length})
                                  </div>
                                  {m.memberships.length === 0 ? (
                                    <div className="text-[var(--text-muted)]">No separate membership rows linked to Member ID {m.memberId}.</div>
                                  ) : (
                                    <div className="space-y-1.5">
                                      {m.memberships.map((ms) => (
                                        <div key={ms._id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[var(--border-secondary)] bg-[var(--bg-card)]">
                                          <div className="min-w-0">
                                            <span className="font-medium text-[var(--text-primary)]">{ms.planName || 'Plan'}</span>
                                            <span className="text-[var(--text-muted)] ml-2">
                                              {formatShortDate(ms.startDate)} → {formatShortDate(ms.expiryDate)}
                                            </span>
                                          </div>
                                          <span className="text-[11px] font-mono text-[var(--text-secondary)] shrink-0">
                                            {ms.eligibilityStatus || ms.status || '—'}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div>
                                  <div className="font-semibold text-[var(--text-primary)] mb-1.5">
                                    Linked Payments ({m.payments.length})
                                  </div>
                                  {m.payments.length === 0 ? (
                                    <div className="text-[var(--text-muted)]">No payment rows linked to Member ID {m.memberId}.</div>
                                  ) : (
                                    <div className="space-y-1.5">
                                      {m.payments.slice(0, 5).map((p) => (
                                        <div key={p._id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[var(--border-secondary)] bg-[var(--bg-card)]">
                                          <div className="min-w-0">
                                            <span className="font-mono text-[11px] text-[var(--text-muted)]">{p.paymentId || 'TXN'}</span>
                                            <span className="text-[var(--text-secondary)] ml-2">{formatShortDate(p.paymentDate)}</span>
                                            {p.method && <span className="text-[var(--text-muted)] ml-2">{p.method}</span>}
                                          </div>
                                          <span className="font-semibold tabular-nums text-[var(--text-primary)] shrink-0">
                                            {formatCurrency(p.amount)}
                                          </span>
                                        </div>
                                      ))}
                                      {m.payments.length > 5 && (
                                        <div className="text-[11px] text-[var(--text-muted)]">
                                          +{m.payments.length - 5} more payment record(s)
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap gap-x-4 gap-y-1">
                                <span>Attendance logs: <strong>{m.attendanceCount}</strong></span>
                                <span>Source files: <strong>{m.sourceFiles.join(', ') || '—'}</strong></span>
                                {m.paymentSummary.totalOutstanding > 0 && (
                                  <span>Outstanding: <strong>{formatCurrency(m.paymentSummary.totalOutstanding)}</strong></span>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <tr>
                  <th className="py-2.5 pl-4 pr-3">Row</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Original ID</th>
                  <th className="py-2.5 px-3">Name / Reference</th>
                  <th className="py-2.5 px-3">Details</th>
                  <th className="py-2.5 px-3">Decision &amp; Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[var(--text-muted)]">
                      Loading category records…
                    </td>
                  </tr>
                ) : stagingRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[var(--text-muted)]">
                      No matching records found for the selected filters.
                    </td>
                  </tr>
                ) : (
                  stagingRows.map((r) => {
                    const d = r.normalizedData || {};
                    const decision = classifyRecordDecision(r);
                    const reason = getRecordDecisionReason(r);
                    const origId = d.legacyMemberId || d.legacyEmployeeId || d.sourcePaymentId || d.memberRef || '—';
                    const name = d.fullName || d.planName || d.receiptNumber || '—';
                    let details = '';
                    if (r.category === 'PAYMENTS') {
                      details = `${formatCurrency(d.amount)}${d.paymentDate ? ` · ${formatShortDate(d.paymentDate)}` : ''}${d.paymentMethod ? ` · ${d.paymentMethod}` : ''}`;
                    } else if (r.category === 'MEMBERSHIPS') {
                      details = `${d.planName || 'Plan'} · ${formatShortDate(d.startDate)} → ${formatShortDate(d.expiryDate)} (${d.eligibilityStatus || d.membershipStatus || '—'})`;
                    } else if (r.category === 'ATTENDANCE') {
                      details = `${formatShortDate(d.checkInAt || d.date || d.timestamp)}${d.biometricPin ? ` · PIN ${d.biometricPin}` : ''}`;
                    } else if (r.category === 'EMPLOYEES' || r.category === 'TRAINERS') {
                      details = `${d.phone || d.email || '—'}${d.biometricPin ? ` · PIN ${d.biometricPin}` : ''}`;
                    } else {
                      details = `${d.phone || '—'}${d.biometricPin ? ` · PIN ${d.biometricPin}` : ''}`;
                    }
                    return (
                      <tr key={r._id} className="hover:bg-[var(--bg-hover)]/60 align-top">
                        <td className="py-2.5 pl-4 pr-3 font-mono text-[11.5px] text-[var(--text-muted)]">
                          #{r.sourceRowNumber || r.rowIndex + 1}
                        </td>
                        <td className="py-2.5 px-3 text-[11.5px] text-[var(--text-secondary)] whitespace-nowrap">
                          {formatCategoryLabel(r.category)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[12px] text-[var(--text-primary)] whitespace-nowrap">
                          {origId}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">
                          {name}
                        </td>
                        <td className="py-2.5 px-3 text-[12px] text-[var(--text-secondary)]">
                          {details}
                        </td>
                        <td className="py-2.5 px-3 min-w-[230px]">
                          <div className="flex items-center justify-between gap-2">
                            <DecisionBadge decisionKey={decision} />
                            {(decision === 'REQUIRES_REVIEW' || decision === 'INVALID_BLOCKED') && (
                              <button
                                type="button"
                                onClick={() => onOpenConflict(r._id)}
                                className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                              >
                                Review
                              </button>
                            )}
                          </div>
                          <div className="text-[11.5px] text-[var(--text-muted)] mt-1 leading-snug">{reason}</div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        <div className="px-4 py-2.5 border-t border-[var(--border-secondary)] flex items-center justify-between text-[12px] text-[var(--text-muted)]">
          <span>Page {page} of {totalPages}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Footer Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          className="min-h-[38px] px-4 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
        >
          ← Back to Upload
        </button>
        <div className="flex items-center gap-3">
          {pendingIssuesCount > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-amber-700 dark:text-amber-400 font-medium">
              <AlertTriangle className="w-3.5 h-3.5" />
              {pendingIssuesCount.toLocaleString()} item{pendingIssuesCount === 1 ? '' : 's'} need review
            </span>
          )}
          <button
            type="button"
            onClick={onContinueToIssues}
            disabled={busy}
            className="min-h-[38px] px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
          >
            Continue to Review Issues →
          </button>
        </div>
      </div>
    </div>
  );
}
