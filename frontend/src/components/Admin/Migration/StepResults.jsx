import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Fingerprint } from 'lucide-react';
import MigrationResultsPanel from '../MigrationResultsPanel.jsx';
import SourceReconciliationPanel from './SourceReconciliationPanel.jsx';

/**
 * Step 5: Results — clearly separates Database Migration Progress from
 * Biometric Synchronization Progress, powered entirely by persisted backend counters.
 */
export default function StepResults({
  session,
  biometricSyncSummary,
  onRefreshSession,
  onPauseSession,
  onCancelSession,
  busy = false,
}) {
  return (
    <div className="space-y-4">
      <MigrationResultsPanel
        session={session}
        biometricSyncSummary={biometricSyncSummary}
        onRefreshSession={onRefreshSession}
        onPauseSession={onPauseSession}
        onCancelSession={onCancelSession}
        busy={busy}
      />

      {session?.migrationType !== 'STAFF' && session?._id && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-primary)] inline-flex items-center justify-center shrink-0">
              <Fingerprint className="w-4.5 h-4.5" />
            </span>
            <div className="space-y-0.5">
              <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                Next step: Sync users to biometric device
              </h3>
              <p className="text-[12px] text-[var(--text-muted)]">
                After verifying your database reconciliation below, open the Biometric Command Center to check device capacity (<strong className="text-[var(--text-secondary)]">Query INFO</strong>), preview the <strong className="text-[var(--text-secondary)]">90-day retention Full Sync</strong>, run a pilot batch, and sync sequentially.
              </p>
            </div>
          </div>
          <Link
            to="/admin/biometric-devices"
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold shrink-0 whitespace-nowrap"
          >
            Open Biometric Command Center
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {session?.migrationType !== 'STAFF' && session?._id && (
        <SourceReconciliationPanel
          sessionId={session._id}
          onRecovered={onRefreshSession}
        />
      )}
    </div>
  );
}
