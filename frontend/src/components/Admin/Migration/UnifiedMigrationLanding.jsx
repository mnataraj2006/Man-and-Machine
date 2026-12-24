import React from 'react';
import {
  ArrowRight,
  Clock,
  Fingerprint,
  Layers,
  ListChecks,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import UnifiedMigrationHistory, { getReconciledCounts } from './UnifiedMigrationHistory.jsx';
import { formatMigrationStatus, toneClasses } from '../../../utils/migrationStatus.js';

const MODE_OPTIONS = [
  {
    id: 'COMPLETE',
    title: 'Complete Gym Migration',
    badge: 'Recommended',
    description:
      'Bring plans, members, memberships, employees, attendance, payments, and biometric mappings in a single guided session.',
    cta: 'Start Complete Migration',
    primary: true,
    icon: Layers,
    highlights: 'Multi-file per category · Dependency ordered · Auto deduplication',
  },
  {
    id: 'SELECTIVE',
    title: 'Selective Migration',
    badge: 'Targeted',
    description:
      'Pick only the specific data categories you need right now — such as only Membership Plans, Memberships, or Employees.',
    cta: 'Choose Categories',
    primary: false,
    icon: ListChecks,
    highlights: 'Pick exact categories · Independent column mapping',
  },
  {
    id: 'INCREMENTAL',
    title: 'Incremental Migration',
    badge: 'Ongoing',
    description:
      'Upload additional or historical exports against existing GymOS records without duplicating members, PINs, or transactions.',
    cta: 'Start Incremental',
    primary: false,
    icon: RefreshCw,
    highlights: 'Reconciles with live data · Preserves IDs & templates',
  },
];

export default function UnifiedMigrationLanding({
  sessions = [],
  branches = [],
  overviewStats = {},
  unfinishedSessions = [],
  onStartMode,
  onOpenFinancialWizard,
  onViewAllHistory,
  onViewReport,
  onResumeSession,
  onDownloadErrors,
  onRetryFailed,
  onCancelSession,
  onDeleteDraft,
}) {
  const bioIssues = overviewStats.bioIssues || [];

  return (
    <div className="space-y-5">
      {/* Compact 4-metric KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[var(--border-primary)] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-secondary)] bg-[var(--bg-card)] overflow-hidden">
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Records Imported
          </div>
          <div className="text-[22px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
            {Number(overviewStats.totalImported || 0).toLocaleString()}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Active &amp; Drafts
          </div>
          <div className={`text-[22px] font-semibold tabular-nums leading-tight mt-0.5 ${overviewStats.active > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text-primary)]'}`}>
            {overviewStats.active || 0}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Completed
          </div>
          <div className="text-[22px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 leading-tight mt-0.5">
            {overviewStats.completed || 0}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Biometric Attention
          </div>
          <div className={`text-[22px] font-semibold tabular-nums leading-tight mt-0.5 ${bioIssues.length > 0 ? 'text-red-600 dark:text-red-400' : 'text-[var(--text-primary)]'}`}>
            {bioIssues.length}
          </div>
        </div>
      </div>

      {/* Three Unified Migration Modes */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Choose a Migration Mode
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              All three modes run on the same unified engine — supporting multiple .xlsx or .csv exports per category with original ID and biometric PIN preservation.
            </p>
          </div>
          {onOpenFinancialWizard && (
            <button
              type="button"
              onClick={onOpenFinancialWizard}
              className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              Open dedicated Invoices &amp; Refunds wizard →
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
          {MODE_OPTIONS.map((mode) => {
            const Icon = mode.icon;
            return (
              <div
                key={mode.id}
                className={`rounded-lg border p-4 flex flex-col justify-between gap-3.5 bg-[var(--bg-card)] transition-colors ${
                  mode.primary
                    ? 'border-[var(--accent-solid)]/60 ring-1 ring-[var(--accent-solid)]/15'
                    : 'border-[var(--border-primary)] hover:border-[var(--text-muted)]/40'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-md inline-flex items-center justify-center shrink-0 ${
                          mode.primary
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <h3 className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                        {mode.title}
                      </h3>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 border ${
                        mode.primary
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] border-[var(--accent-solid)]/30'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]'
                      }`}
                    >
                      {mode.badge}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                    {mode.description}
                  </p>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {mode.highlights}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[var(--border-secondary)] flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => onStartMode(mode.id)}
                    className={`min-h-[34px] px-3.5 py-1.5 rounded-md text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      mode.primary
                        ? 'bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white'
                        : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{mode.cta}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Attention Band: Active / Interrupted & Biometric Sync Issues */}
      {(unfinishedSessions.length > 0 || bioIssues.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {unfinishedSessions.length > 0 && (
            <div className="rounded-lg border border-amber-300/70 dark:border-amber-500/30 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>Resume Unfinished ({unfinishedSessions.length})</span>
              </div>
              <div className="space-y-2">
                {unfinishedSessions.slice(0, 3).map((s) => {
                  const st = formatMigrationStatus(s);
                  return (
                    <div
                      key={s._id}
                      className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 flex items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate">
                          {s.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${toneClasses(st.tone)}`}>
                            {st.label}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {(s.sources || []).length} file(s) · Step {s.currentStep || 1}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onResumeSession(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          Resume
                        </button>
                        {getReconciledCounts(s).imported === 0 && onDeleteDraft && (
                          <button
                            type="button"
                            onClick={() => onDeleteDraft(s)}
                            aria-label={`Remove draft ${s.name}`}
                            className="p-1 rounded border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {bioIssues.length > 0 && (
            <div className="rounded-lg border border-red-300/70 dark:border-red-500/30 bg-red-50/40 dark:bg-red-950/20 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                <Fingerprint className="w-4 h-4 text-red-600 dark:text-red-400" />
                <span>Biometric Sync Attention ({bioIssues.length})</span>
              </div>
              <div className="space-y-2">
                {bioIssues.slice(0, 3).map((s) => {
                  const bs = s.biometricSyncSummary || {};
                  return (
                    <div
                      key={s._id}
                      className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 flex items-center justify-between gap-2.5 text-[12px]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text-primary)] truncate">{s.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {Number(bs.failed || 0)} failed · {Number(bs.queued || 0) + Number(bs.processing || 0)} pending
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onViewReport(s)}
                        className="px-2.5 py-1 rounded border border-red-300/70 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-[11px] font-semibold hover:bg-red-100 cursor-pointer shrink-0"
                      >
                        Inspect Sync
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Recent Migrations */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">Recent Migrations</h3>
          {sessions.length > 0 && onViewAllHistory && (
            <button
              type="button"
              onClick={onViewAllHistory}
              className="text-[12.5px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              View all history ({sessions.length})
            </button>
          )}
        </div>
        <UnifiedMigrationHistory
          sessions={sessions}
          branches={branches}
          title=""
          compact
          maxRows={8}
          onViewReport={onViewReport}
          onResumeSession={onResumeSession}
          onDownloadErrors={onDownloadErrors}
          onRetryFailed={onRetryFailed}
          onCancelSession={onCancelSession}
          onDeleteDraft={onDeleteDraft}
        />
      </div>
    </div>
  );
}
