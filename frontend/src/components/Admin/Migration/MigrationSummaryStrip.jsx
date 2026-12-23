import React, { useRef } from 'react';
import { Download, AlertTriangle } from 'lucide-react';

/**
 * Compact enterprise summary strip for the Member Migration Preview workspace.
 * Uses a single hairline-bordered container with internal dividers (no nested cards),
 * tabular numerals, and clickable filter segments backed by real server counts.
 */
export default function MigrationSummaryStrip({
  counts = {},
  extractedPlansCount = 0,
  classificationFilter = 'ALL',
  onFilterChange,
  onOpenNextConflict,
  selectedCount = 0,
  bulkActionBusy = false,
  onBulkSkipSelected,
  onExportIssuesCsv,
}) {
  const tabRefs = useRef([]);
  const segments = [
    { label: 'Total Records', value: counts.total ?? 0, key: 'ALL', tone: 'text-[var(--text-primary)]' },
    { label: 'Ready to Import', value: counts.readyToImport ?? counts.newMems ?? 0, key: 'READY_TO_IMPORT', tone: 'text-[var(--success)]' },
    {
      label: 'Needs Review',
      value: counts.needsReview ?? 0,
      key: 'NEEDS_REVIEW',
      tone: (counts.needsReview ?? 0) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]',
    },
    { label: 'Resolved', value: counts.resolved ?? 0, key: 'RESOLVED', tone: 'text-[var(--info)]' },
    { label: 'Skipped', value: counts.skipped ?? 0, key: 'SKIPPED', tone: 'text-[var(--text-muted)]' },
  ];

  const handleTabKeyDown = (e, idx) => {
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % segments.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + segments.length) % segments.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = segments.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      tabRefs.current[nextIdx]?.focus();
      onFilterChange?.(segments[nextIdx].key);
    }
  };

  return (
    <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
      {/* Primary clickable KPI segments */}
      <div
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)]"
        role="tablist"
        aria-label="Filter preview records by status"
      >
        {segments.map((stat, idx) => {
          const active = classificationFilter === stat.key;
          return (
            <button
              key={stat.key}
              ref={(el) => { tabRefs.current[idx] = el; }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              onClick={() => onFilterChange?.(stat.key)}
              className={`relative text-left px-4 py-3 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent-primary)] ${
                active ? 'bg-[var(--bg-elevated)]' : 'hover:bg-[var(--bg-hover)]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--accent-solid)]"
                />
              )}
              <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)] block">
                {stat.label}
              </span>
              <span className={`font-mono tabular-nums text-xl font-bold mt-0.5 block leading-tight ${stat.tone}`}>
                {Number(stat.value).toLocaleString()}
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact breakdown + contextual action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 border-t border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-xs text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
          <span>
            <strong className="text-[var(--text-primary)]">{counts.newMems ?? 0}</strong> new
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-[var(--info)]">{counts.existing ?? 0}</strong> existing
          </span>
          {(counts.sharedContact ?? 0) > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-[var(--warning)]">{counts.sharedContact}</strong> shared phone
              </span>
            </>
          )}
          {(counts.archived ?? 0) > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-[var(--warning)]">{counts.archived}</strong> deleted
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-[var(--warning)]">{counts.duplicates ?? 0}</strong> duplicate
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-[var(--danger)]">{counts.invalid ?? 0}</strong> invalid
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-[var(--text-primary)]">{extractedPlansCount}</strong> plan{extractedPlansCount === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(counts.needsReview ?? 0) > 0 && (
            <button
              type="button"
              onClick={onOpenNextConflict}
              className="px-3 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Review Next ({counts.needsReview})</span>
            </button>
          )}
          {selectedCount > 0 && (
            <button
              type="button"
              disabled={bulkActionBusy}
              onClick={onBulkSkipSelected}
              className="px-3 py-1.5 rounded-md border border-[var(--banner-warning-border)] bg-[var(--banner-warning-bg)] text-[var(--banner-warning-text)] text-xs font-medium cursor-pointer disabled:opacity-50 transition-colors"
            >
              Skip Selected ({selectedCount})
            </button>
          )}
          <button
            type="button"
            onClick={onExportIssuesCsv}
            className="px-3 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>Export Issues CSV</span>
          </button>
        </div>
      </div>
    </div>
  );
}
