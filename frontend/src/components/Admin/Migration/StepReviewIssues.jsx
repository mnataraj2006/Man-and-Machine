import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  SkipForward,
  Wrench,
} from 'lucide-react';
import { migrationService } from '../../../services/migrationService';
import {
  ISSUE_GROUP_META,
  formatCategoryLabel,
  getRecordDecisionReason,
  groupKeyForIssue,
} from '../../../utils/migrationDecisions.js';

export default function StepReviewIssues({
  session,
  onOpenConflict,
  onIssuesChanged,
  onBack,
  onContinueToConfirm,
  busy = false,
  refreshToken = 0,
}) {
  const [loading, setLoading] = useState(false);
  const [issues, setIssues] = useState([]);
  const [activeGroupKey, setActiveGroupKey] = useState('');
  const [cursorIndex, setCursorIndex] = useState(0);
  const [actionBusy, setActionBusy] = useState(false);
  const [localError, setLocalError] = useState('');

  const loadIssues = useCallback(async () => {
    if (!session?._id) return;
    setLoading(true);
    setLocalError('');
    try {
      const res = await migrationService.listStagingRecords(session._id, {
        exportType: 'issues',
      });
      // Filter to unresolved issues or invalid/duplicate rows needing confirmation
      const pending = (res.records || []).filter((r) => {
        if (r.resolutionAction === 'SKIP' || r.resolutionAction === 'DEFER') return false;
        if (r.resolvedAt && r.resolutionAction && r.resolutionAction !== 'PENDING') return false;
        return true;
      });
      setIssues(pending);
    } catch (err) {
      setLocalError(err.message || 'Failed to load migration issues.');
      setIssues([]);
    } finally {
      setLoading(false);
    }
  }, [session?._id]);

  useEffect(() => {
    loadIssues();
  }, [loadIssues, refreshToken]);

  const grouped = useMemo(() => {
    const map = new Map();
    for (const r of issues) {
      const k = groupKeyForIssue(r);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(r);
    }
    return [...map.entries()].map(([key, items]) => ({
      key,
      meta: ISSUE_GROUP_META[key] || ISSUE_GROUP_META.OTHER,
      items,
    }));
  }, [issues]);

  useEffect(() => {
    if (grouped.length === 0) {
      setActiveGroupKey('');
      setCursorIndex(0);
      return;
    }
    if (!grouped.some((g) => g.key === activeGroupKey)) {
      setActiveGroupKey(grouped[0].key);
      setCursorIndex(0);
    }
  }, [grouped, activeGroupKey]);

  const activeGroup = useMemo(
    () => grouped.find((g) => g.key === activeGroupKey) || grouped[0] || null,
    [grouped, activeGroupKey]
  );

  const safeIndex = activeGroup ? Math.min(cursorIndex, Math.max(0, activeGroup.items.length - 1)) : 0;
  const activeRecord = activeGroup ? activeGroup.items[safeIndex] : null;

  const handleQuickSkip = async (recordId) => {
    if (!session?._id || !recordId || actionBusy) return;
    setActionBusy(true);
    setLocalError('');
    try {
      await migrationService.resolveConflict(session._id, recordId, {
        action: 'SKIP',
        resolutionNote: 'Skipped from Review Issues step.',
      });
      await loadIssues();
      await onIssuesChanged?.();
    } catch (err) {
      setLocalError(err.message || 'Could not skip record.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleBulkSkipGroup = async (group) => {
    if (!session?._id || !group || group.items.length === 0 || actionBusy) return;
    const ids = group.items.map((r) => r._id);
    if (!window.confirm(`Skip all ${ids.length} record(s) in "${group.meta.title}"?`)) return;
    setActionBusy(true);
    setLocalError('');
    try {
      await migrationService.bulkResolveConflicts(session._id, {
        recordIds: ids,
        action: 'SKIP',
        resolutionNote: `Bulk skipped: ${group.meta.title}.`,
      });
      await loadIssues();
      await onIssuesChanged?.();
    } catch (err) {
      setLocalError(err.message || 'Bulk skip failed.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {localError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] text-red-700">
          {localError}
        </div>
      )}

      {loading ? (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-10 text-center text-[13px] text-[var(--text-muted)]">
          Loading issues grouped by reason…
        </div>
      ) : grouped.length === 0 ? (
        <div className="bg-[var(--bg-card)] border border-emerald-200 dark:border-emerald-800/50 rounded-lg p-8 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
            No unresolved issues
          </h2>
          <p className="text-[13px] text-[var(--text-muted)] max-w-md mx-auto">
            All conflicts and invalid records have been resolved or skipped. Proceed to Confirm &amp; Import to review final counts and financial totals.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Issue Groups by Reason */}
          <div className="lg:col-span-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]">
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                Issues by reason ({issues.length})
              </div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Select a group to inspect and resolve records.
              </div>
            </div>
            <div className="divide-y divide-[var(--border-secondary)]">
              {grouped.map((group) => {
                const isActive = activeGroup?.key === group.key;
                return (
                  <button
                    key={group.key}
                    type="button"
                    onClick={() => {
                      setActiveGroupKey(group.key);
                      setCursorIndex(0);
                    }}
                    className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                      isActive ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                        {group.meta.title}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60 text-[11px] font-semibold tabular-nums">
                        {group.items.length}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-1 leading-snug">
                      {group.meta.recommendation}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Active Issue Inspector with Previous / Next Navigation */}
          <div className="lg:col-span-8 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
            {activeGroup && activeRecord && (
              <>
                <div className="px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {activeGroup.meta.title}
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Record {safeIndex + 1} of {activeGroup.items.length} in this group
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeIndex <= 0}
                      onClick={() => setCursorIndex((i) => Math.max(0, i - 1))}
                      className="min-h-[32px] inline-flex items-center gap-1 px-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[12px] font-medium text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safeIndex >= activeGroup.items.length - 1}
                      onClick={() => setCursorIndex((i) => Math.min(activeGroup.items.length - 1, i + 1))}
                      className="min-h-[32px] inline-flex items-center gap-1 px-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[12px] font-medium text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-4 space-y-4">
                  {/* Complete Explanation */}
                  <div className="rounded-md border border-amber-200 bg-amber-50/70 dark:bg-amber-950/20 dark:border-amber-800/50 p-3.5 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-[12.5px] space-y-1">
                      <div className="font-semibold text-[var(--text-primary)]">
                        Why this record was flagged
                      </div>
                      <div className="text-[var(--text-secondary)] leading-relaxed">
                        {getRecordDecisionReason(activeRecord)}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)] pt-1">
                        <strong>Recommended resolution:</strong> {activeGroup.meta.recommendation}
                      </div>
                    </div>
                  </div>

                  {/* Record Summary Grid */}
                  {(() => {
                    const d = activeRecord.normalizedData || {};
                    const fields = [
                      ['Category', formatCategoryLabel(activeRecord.category)],
                      ['Source file', `${activeRecord.sourceFileName || '—'} (row #${activeRecord.sourceRowNumber || activeRecord.rowIndex + 1})`],
                      ['Original ID', d.legacyMemberId || d.legacyEmployeeId || d.sourcePaymentId || d.memberRef || '—'],
                      ['Name', d.fullName || d.planName || '—'],
                      ['Phone', d.phone || '—'],
                      ['Email', d.email || '—'],
                      ['Biometric PIN', d.biometricPin || '—'],
                      ['Validation status', activeRecord.validationStatus || '—'],
                    ];
                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
                        {fields.map(([label, val]) => (
                          <div key={label} className="px-3 py-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)]/50">
                            <div className="text-[11px] text-[var(--text-muted)]">{label}</div>
                            <div className="font-medium text-[var(--text-primary)] mt-0.5 break-all">{val}</div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  {/* Actions */}
                  <div className="pt-3 border-t border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleBulkSkipGroup(activeGroup)}
                      className="min-h-[34px] px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer disabled:opacity-50"
                    >
                      Skip all {activeGroup.items.length} in group
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleQuickSkip(activeRecord._id)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[12px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                        Skip this record
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => onOpenConflict(activeRecord._id)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        Resolve / Compare Side-by-Side
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Footer Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          className="min-h-[38px] px-4 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
        >
          ← Back to Match &amp; Validate
        </button>
        <button
          type="button"
          onClick={onContinueToConfirm}
          disabled={busy}
          className="min-h-[38px] px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
        >
          Continue to Confirm &amp; Import →
        </button>
      </div>
    </div>
  );
}
