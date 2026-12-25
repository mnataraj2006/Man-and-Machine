import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, RotateCw, ShieldAlert } from 'lucide-react';
import { migrationService } from '../../../services/migrationService';

export default function SourceReconciliationPanel({ sessionId, onRecovered }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null); // { tone, text }
  const [showAudit, setShowAudit] = useState(false);

  if (!sessionId) return null;

  const runReconcile = async () => {
    setLoading(true);
    setError('');
    setNotice(null);
    try {
      const res = await migrationService.reconcileSourceToDatabase(sessionId);
      setReport(res);
    } catch (err) {
      setError(err.message || 'Failed to reconcile source data against database.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecoverMissing = async (recordIds = []) => {
    const count = recordIds.length > 0 ? recordIds.length : report?.members?.recoverableMissingCount || 0;
    if (count === 0) return;
    const confirmed = window.confirm(
      `Recover ${count} missing member record(s) from staged source data?\n\n` +
        '• Preserves exact original Member IDs, phone numbers, and biometric PINs\n' +
        '• Does not create duplicates or require re-uploading files\n' +
        '• Evaluates members without active memberships as INVALID access\n' +
        '• Keeps the biometric mutation queue paused'
    );
    if (!confirmed) return;

    setRecovering(true);
    setError('');
    setNotice(null);
    try {
      const res = await migrationService.recoverMissingMembers(sessionId, recordIds);
      if (res.reconciliation) setReport(res.reconciliation);
      const recovered = Number(res.recoveredCount || 0);
      setNotice({
        tone: recovered > 0 ? 'success' : 'warning',
        text: res.message || `Recovered ${recovered} member(s).`,
      });
      if (onRecovered) await onRecovered(sessionId);
    } catch (err) {
      setError(err.message || 'Failed to recover missing members.');
    } finally {
      setRecovering(false);
    }
  };

  const m = report?.members;
  const mem = report?.memberships;
  const pay = report?.payments;

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Source-to-Database Reconciliation
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Compare all staged Member IDs, Memberships, and Payments directly against live GymOS records to detect silently skipped members (even with no dependent failures).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading || recovering}
            onClick={runReconcile}
            className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-50 text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{report ? 'Re-run Reconciliation' : 'Reconcile Source vs DB'}</span>
          </button>
          {m && m.recoverableMissingCount > 0 && (
            <button
              type="button"
              disabled={recovering || loading}
              onClick={() => handleRecoverMissing([])}
              className="px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCw className={`w-3.5 h-3.5 ${recovering ? 'animate-spin' : ''}`} />
              <span>Recover Missing Members ({m.recoverableMissingCount})</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="px-3 py-2 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          className={`px-3 py-2 rounded-md border text-xs flex items-center gap-2 ${
            notice.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          {notice.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {report && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">Members</div>
              <div>Unique staged IDs: <strong>{m.uniqueSourceMemberIds}</strong> (dup rows: {m.duplicateStagedRows})</div>
              <div>Live DB profiles: <strong>{m.liveDbCount}</strong> (matched: {m.matchedCount})</div>
              <div className={m.missingCount > 0 ? 'text-amber-700 font-medium' : 'text-emerald-700 font-medium'}>
                Missing from DB: {m.missingCount} {m.extraLiveProfiles > 0 ? `• Extra in DB: ${m.extraLiveProfiles}` : ''}
              </div>
            </div>
            <div className="p-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">Memberships</div>
              <div>Staged: <strong>{mem.totalStaged}</strong> • Processed: <strong>{mem.processed}</strong></div>
              <div>Skipped: {mem.skipped} (duplicates: {mem.skippedDuplicate}) • Failed: {mem.failed}</div>
              <div>Live DB memberships: <strong>{mem.liveDbCount}</strong></div>
            </div>
            <div className="p-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">Payments</div>
              <div>Staged: <strong>{pay.totalStaged}</strong> • Processed: <strong>{pay.processed}</strong></div>
              <div>Skipped: {pay.skipped} (duplicates: {pay.skippedDuplicate}) • Failed: {pay.failed}</div>
              <div>Live DB payments: <strong>{pay.liveDbCount}</strong></div>
            </div>
          </div>

          {m.missingMembers.length > 0 && (
            <div className="border border-amber-200 rounded-md overflow-hidden">
              <div className="px-3 py-2 bg-amber-50 text-xs font-semibold text-amber-900 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Missing Source Member IDs ({m.missingMembers.length})</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="py-2 px-3">Member ID</th>
                      <th className="py-2 px-3">Name</th>
                      <th className="py-2 px-3">Phone</th>
                      <th className="py-2 px-3">PIN</th>
                      <th className="py-2 px-3">Source File / Row</th>
                      <th className="py-2 px-3">Decision / Status</th>
                      <th className="py-2 px-3">Shared Phone With</th>
                      <th className="py-2 px-3">Deps (M/P)</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-secondary)]">
                    {m.missingMembers.map((row) => (
                      <tr key={row.stagingRecordId} className="hover:bg-[var(--bg-elevated)]">
                        <td className="py-2 px-3 font-mono font-medium">{row.originalMemberId}</td>
                        <td className="py-2 px-3 font-medium">{row.fullName || '—'}</td>
                        <td className="py-2 px-3 font-mono">{row.phone || '—'}</td>
                        <td className="py-2 px-3 font-mono">{row.biometricPin || '—'}</td>
                        <td className="py-2 px-3 text-[var(--text-secondary)]">
                          {row.sourceFileName || '—'} {row.rowNumber ? `#${row.rowNumber}` : ''}
                        </td>
                        <td className="py-2 px-3">
                          <div>{row.matchStatus} / {row.resolutionAction}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {row.validationStatus} • {row.executionStatus}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-[11px] text-[var(--text-secondary)]">
                          {row.sharedPhoneWith?.length > 0
                            ? row.sharedPhoneWith.map((p) => `${p.clientId} (${p.name})`).join(', ')
                            : 'None'}
                        </td>
                        <td className="py-2 px-3 font-mono">
                          {row.dependentMembershipCount}/{row.dependentPaymentCount}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            disabled={!row.recoverable || recovering}
                            onClick={() => handleRecoverMissing([row.stagingRecordId])}
                            className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-[11px] font-medium text-white cursor-pointer"
                          >
                            Recover
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {m.skippedOrDeferredAudit?.length > 0 && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowAudit((v) => !v)}
                className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                {showAudit ? 'Hide' : 'Show'} skipped / shared-phone audit ({m.skippedOrDeferredAudit.length})
              </button>
              {showAudit && (
                <div className="border border-[var(--border-primary)] rounded-md overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                      <tr>
                        <th className="py-2 px-3">Member ID</th>
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Phone</th>
                        <th className="py-2 px-3">Match / Action</th>
                        <th className="py-2 px-3">Exec Status</th>
                        <th className="py-2 px-3">In Live DB?</th>
                        <th className="py-2 px-3">Deps (M/P)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-secondary)]">
                      {m.skippedOrDeferredAudit.map((row) => (
                        <tr key={row.stagingRecordId}>
                          <td className="py-2 px-3 font-mono">{row.originalMemberId}</td>
                          <td className="py-2 px-3">{row.fullName || '—'}</td>
                          <td className="py-2 px-3 font-mono">{row.phone || '—'}</td>
                          <td className="py-2 px-3">{row.matchStatus} / {row.resolutionAction}</td>
                          <td className="py-2 px-3">{row.executionStatus}</td>
                          <td className={`py-2 px-3 font-medium ${row.existsInDb ? 'text-emerald-700' : 'text-red-700'}`}>
                            {row.existsInDb ? 'Yes' : 'NO'}
                          </td>
                          <td className="py-2 px-3 font-mono">
                            {row.dependentMembershipCount}/{row.dependentPaymentCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
