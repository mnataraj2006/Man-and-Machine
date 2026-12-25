import React from 'react';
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
        <SourceReconciliationPanel
          sessionId={session._id}
          onRecovered={onRefreshSession}
        />
      )}
    </div>
  );
}
