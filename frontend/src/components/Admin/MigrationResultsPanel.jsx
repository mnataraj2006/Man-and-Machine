import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Fingerprint,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Users,
} from 'lucide-react';
import { migrationService } from '../../services/migrationService';
import {
  formatBiometricSyncStatus,
  formatMigrationStatus,
  toneClasses,
} from '../../utils/migrationStatus';
import MigrationFailedRecordsModal from './MigrationFailedRecordsModal';

const TOKEN_KEY = 'mm_auth_token';

const RESULT_TABS = [
  { id: 'ALL', label: 'All records' },
  { id: 'PROCESSED', label: 'Successful' },
  { id: 'FAILED', label: 'Failed imports' },
  { id: 'SKIPPED', label: 'Skipped' },
  { id: 'BIOMETRIC', label: 'Biometric synchronization' },
];

export default function MigrationResultsPanel({
  session,
  biometricSyncSummary: externalSyncSummary = null,
  onRefreshSession,
  onPauseSession,
  onCancelSession,
  busy: parentBusy = false,
}) {
  const [syncSummary, setSyncSummary] = useState(
    externalSyncSummary || session?.biometricSyncSummary || {}
  );
  const [activeTab, setActiveTab] = useState('ALL');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [tabRecords, setTabRecords] = useState([]);
  const [tabLoading, setTabLoading] = useState(false);

  const [failedModalOpen, setFailedModalOpen] = useState(false);
  const [retryingImports, setRetryingImports] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState(null); // { tone, message, details }
  const [importFeedback, setImportFeedback] = useState(null);
  const [rollbackPreview, setRollbackPreview] = useState(null);
  const [rollbackBusy, setRollbackBusy] = useState(false);
  const [expandedSyncRowId, setExpandedSyncRowId] = useState(null);

  useEffect(() => {
    setSyncSummary(externalSyncSummary || session?.biometricSyncSummary || {});
  }, [externalSyncSummary, session?.biometricSyncSummary]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setAppliedSearch(search.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadTabRecords = useCallback(async () => {
    if (!session?._id) return;
    setTabLoading(true);
    try {
      if (activeTab === 'BIOMETRIC') {
        const res = await migrationService.listBiometricSyncRecords(session._id, {
          page,
          limit: 20,
          ...(appliedSearch ? { search: appliedSearch } : {}),
        });
        setTabRecords(res.records || []);
        setTotalRecords(res.total || 0);
        setTotalPages(res.totalPages || 1);
      } else {
        const params = {
          page,
          limit: 20,
          ...(appliedSearch ? { search: appliedSearch } : {}),
        };
        if (activeTab !== 'ALL') {
          params.executionStatus = activeTab;
        }
        const res = await migrationService.listStagingRecords(session._id, params);
        setTabRecords(res.records || []);
        setTotalRecords(res.total || 0);
        setTotalPages(res.totalPages || 1);
      }
    } catch {
      setTabRecords([]);
    } finally {
      setTabLoading(false);
    }
  }, [session?._id, activeTab, page, appliedSearch]);

  useEffect(() => {
    loadTabRecords();
  }, [loadTabRecords]);

  // Auto-refresh biometric sync progress while queued or processing > 0
  useEffect(() => {
    if (!session?._id) return;
    const queued = Number(syncSummary?.queued || 0);
    const processing = Number(syncSummary?.processing ?? syncSummary?.synchronizing ?? 0);
    if (queued === 0 && processing === 0) return;

    const timer = setInterval(async () => {
      try {
        const res = await migrationService.getBiometricSyncStatus(session._id);
        if (res?.biometricSyncSummary) {
          const next = res.biometricSyncSummary;
          setSyncSummary(next);
          const nextQ = Number(next.queued || 0);
          const nextP = Number(next.processing ?? next.synchronizing ?? 0);
          if (nextQ === 0 && nextP === 0) {
            setSyncFeedback({
              tone: next.failed > 0 ? 'warning' : 'success',
              message: `Retry completed: ${next.acknowledged || 0} successful, ${next.failed || 0} failed.`,
            });
            loadTabRecords();
          } else {
            const totalActive = (next.acknowledged || 0) + (next.failed || 0) + nextQ + nextP;
            const doneCount = (next.acknowledged || 0) + (next.failed || 0);
            setSyncFeedback({
              tone: 'info',
              message: `Synchronization in progress: ${doneCount} of ${totalActive} processed.`,
            });
          }
        }
      } catch {
        // ignore transient poll errors
      }
    }, 3000);

    return () => clearInterval(timer);
  }, [session?._id, syncSummary?.queued, syncSummary?.processing, syncSummary?.synchronizing, loadTabRecords]);

  if (!session) return null;

  const isStaff = session.migrationType === 'STAFF';
  const prog = session.progress || {};
  const totalCount = Number(prog.total || 0);
  const processedCount = Number(prog.processed || 0);
  const succeededCount = Number(prog.succeeded || 0);
  const skippedCount = Number(prog.skipped || 0);
  const failedCount = Number(prog.failed || 0);
  const pct = totalCount > 0 ? Math.min(100, Math.round((processedCount / totalCount) * 100)) : 0;

  const statusBadge = formatMigrationStatus(session);
  const syncBadge = formatBiometricSyncStatus(syncSummary);

  const canRollback = ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED'].includes(session.status);
  const rollbackDisabledReason =
    session.status === 'ROLLED_BACK'
      ? 'This migration has already been rolled back.'
      : session.status === 'RUNNING'
        ? 'Cannot roll back while migration is running.'
        : !canRollback
          ? 'Rollback is only available after migration execution finishes.'
          : '';

  const handleRetryFailedSync = async () => {
    if (retryingSync) return;
    setRetryingSync(true);
    setSyncFeedback({
      tone: 'info',
      message: 'Submitting synchronization retry…',
    });
    try {
      const res = await migrationService.retryBiometricSync(session._id);
      if (res.biometricSyncSummary) {
        setSyncSummary(res.biometricSyncSummary);
      }
      const next = res.biometricSyncSummary || {};
      const queuedNow = Number(res.queued ?? next.queued ?? 0);
      const procNow = Number(res.processing ?? next.processing ?? 0);
      const ackNow = Number(res.acknowledged ?? next.acknowledged ?? 0);
      const failNow = Number(res.failed ?? next.failed ?? 0);

      let tone = 'success';
      if (res.eligibleCount === 0) tone = 'neutral';
      else if (res.acceptedCount === 0 && res.rejectedCount > 0) tone = 'danger';
      else if (res.rejectedCount > 0 || failNow > 0) tone = 'warning';

      setSyncFeedback({
        tone,
        message:
          res.message ||
          (queuedNow + procNow > 0
            ? `${res.acceptedCount || queuedNow + procNow} synchronization jobs queued successfully.`
            : `Retry completed: ${ackNow} successful, ${failNow} failed.`),
        details: res.failureReasons || [],
      });
      await loadTabRecords();
      if (onRefreshSession) await onRefreshSession(session._id);
    } catch (err) {
      setSyncFeedback({
        tone: 'danger',
        message: `Retry could not be started: ${err.message || 'Unknown error'}`,
      });
    } finally {
      setRetryingSync(false);
    }
  };

  const handleRetryAllFailedImports = async () => {
    if (retryingImports || failedCount === 0) return;
    setRetryingImports(true);
    setImportFeedback({ tone: 'info', message: 'Retrying eligible failed import records…' });
    try {
      const res = await migrationService.retryFailedImports(session._id, {
        retryAllEligible: true,
      });
      const succeeded = Number(res.succeededCount || 0);
      const failed = Number(res.failedCount || 0);
      const tone =
        succeeded > 0 && failed === 0
          ? 'success'
          : succeeded > 0 && failed > 0
            ? 'warning'
            : failed > 0
              ? 'danger'
              : 'warning';
      setImportFeedback({
        tone,
        message: res.message || (succeeded === 0 ? 'No records were recovered.' : 'Recovery completed.'),
        blockedByReason: res.blockedByReason || null,
        quarantineBlockers: Array.isArray(res.quarantineBlockers) ? res.quarantineBlockers : [],
      });
      if (onRefreshSession) await onRefreshSession(session._id);
      await loadTabRecords();
    } catch (err) {
      setImportFeedback({
        tone: 'danger',
        message: `Retry failed: ${err.message}`,
      });
    } finally {
      setRetryingImports(false);
    }
  };

  const handleDownloadFullReport = async () => {
    const token = localStorage.getItem(TOKEN_KEY);
    const res = await fetch(migrationService.downloadFullReportUrl(session._id), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `migration-report-${session._id}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  };

  const syncProcessingCount = Number(syncSummary?.processing ?? syncSummary?.synchronizing ?? 0);

  return (
    <div className="space-y-5">
      {/* Top Status & Running Controls */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{session.name}</h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${toneClasses(
                  statusBadge.tone
                )}`}
              >
                {statusBadge.label}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isStaff ? 'Staff & Employee Migration' : 'Member Migration'} • Created{' '}
              {new Date(session.createdAt).toLocaleString()}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {session.status === 'RUNNING' && onPauseSession && (
              <button
                type="button"
                disabled={parentBusy}
                onClick={onPauseSession}
                className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Pause
              </button>
            )}
            {['RUNNING', 'PAUSED'].includes(session.status) && onCancelSession && (
              <button
                type="button"
                disabled={parentBusy}
                onClick={onCancelSession}
                className="px-3 py-1.5 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-medium text-red-700 cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (onRefreshSession) onRefreshSession(session._id);
                loadTabRecords();
              }}
              className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {session.status === 'RUNNING' && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-[var(--text-secondary)]">
              <span>{prog.stage || 'Processing...'}</span>
              <span className="font-mono">
                {processedCount} / {totalCount} ({pct}%)
              </span>
            </div>
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-[var(--accent-solid)] transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}
      </div>

      {/* Independent Summaries: Database Migration vs Biometric Synchronization */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Database Migration Summary */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {isStaff ? 'Staff Database Migration' : 'Member Database Migration'}
              </h3>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-medium border ${toneClasses(
                  statusBadge.tone
                )}`}
              >
                {statusBadge.label}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                <div className="text-[var(--text-muted)]">Total records</div>
                <div className="text-base font-semibold tabular-nums text-[var(--text-primary)] mt-0.5">
                  {session?.reconciledCounts?.total ?? (totalCount || processedCount)}
                </div>
              </div>
              <div className="p-2.5 rounded-md bg-emerald-500/10 border border-emerald-500/30">
                <div className="text-[var(--success)]">Imported / Reconciled</div>
                <div className="text-base font-semibold tabular-nums text-[var(--success)] mt-0.5">
                  {session?.reconciledCounts?.imported ?? succeededCount}
                </div>
              </div>
              <div className="p-2.5 rounded-md bg-[var(--banner-warning-bg)] border border-[var(--banner-warning-border)]">
                <div className="text-[var(--banner-warning-text)]">Skipped / Excluded</div>
                <div className="text-base font-semibold tabular-nums text-[var(--banner-warning-text)] mt-0.5">
                  {session?.reconciledCounts
                    ? (session.reconciledCounts.skipped || 0) + (session.reconciledCounts.excluded || 0)
                    : skippedCount + Number(session?.previewSummary?.excludedCount || 0)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFailedModalOpen(true)}
                className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                  failedCount > 0
                    ? 'bg-red-500/10 border-red-500/30 hover:bg-red-500/15'
                    : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className={failedCount > 0 ? 'text-[var(--danger)] font-medium underline' : 'text-[var(--text-muted)]'}>
                  Failed records {failedCount > 0 ? '→' : ''}
                </div>
                <div className={`text-base font-semibold tabular-nums mt-0.5 ${failedCount > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'}`}>
                  {session?.reconciledCounts?.failed ?? failedCount}
                </div>
              </button>
              <div className="p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                <div className="text-[var(--text-muted)]">Pending / Unprocessed</div>
                <div className="text-base font-semibold tabular-nums text-[var(--text-primary)] mt-0.5">
                  {session?.reconciledCounts?.pending ??
                    Math.max(
                      0,
                      (totalCount || processedCount) -
                        succeededCount -
                        skippedCount -
                        failedCount -
                        Number(session?.previewSummary?.excludedCount || 0)
                    )}
                </div>
              </div>
              <div className="p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                <div className="text-[var(--text-muted)]">Processing / Success</div>
                <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)] mt-0.5">
                  {session?.reconciledCounts?.processingPct ?? pct}%
                  {session?.reconciledCounts?.importSuccessRate !== undefined && (
                    <span className="text-[11px] font-normal text-[var(--text-muted)] ml-1.5">
                      ({session.reconciledCounts.importSuccessRate}% imported)
                    </span>
                  )}
                </div>
              </div>
            </div>

            {importFeedback && (
              <div className={`px-3 py-2 rounded-md border text-xs space-y-1.5 ${toneClasses(importFeedback.tone)}`}>
                <div>{importFeedback.message}</div>
                {importFeedback.blockedByReason && Object.keys(importFeedback.blockedByReason).length > 0 && (
                  <div className="pt-1 border-t border-current/15 space-y-1 text-[11px]">
                    {Object.entries(importFeedback.blockedByReason).map(([reason, info]) => (
                      <div key={reason}>
                        <strong>{reason.replace(/_/g, ' ')} ({info.count})</strong>
                        {info.memberIds?.length > 0 && (
                          <span className="opacity-85"> — IDs: {info.memberIds.slice(0, 15).join(', ')}{info.memberIds.length > 15 ? '…' : ''}</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border-secondary)]">
            {failedCount > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => setFailedModalOpen(true)}
                  className="px-3 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] cursor-pointer"
                >
                  Resolve Failed Imports ({failedCount})
                </button>
                <button
                  type="button"
                  disabled={retryingImports}
                  onClick={handleRetryAllFailedImports}
                  className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-50 text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCw className={`w-3.5 h-3.5 ${retryingImports ? 'animate-spin' : ''}`} />
                  <span>Recover Failed Migration</span>
                </button>
              </>
            ) : (() => {
              const pendingOrUnprocessed =
                session?.reconciledCounts?.pending ??
                Math.max(
                  0,
                  (totalCount || processedCount) -
                    succeededCount -
                    skippedCount -
                    failedCount -
                    Number(session?.previewSummary?.excludedCount || 0)
                );
              if (pendingOrUnprocessed > 0) {
                return (
                  <span className="text-xs text-[var(--warning)] font-medium">
                    {pendingOrUnprocessed} source record{pendingOrUnprocessed === 1 ? '' : 's'} remain unprocessed or excluded (e.g. in-file duplicates). Review before re-running.
                  </span>
                );
              }
              return (
                <span className="text-xs text-[var(--text-muted)]">
                  All eligible import records processed cleanly.
                </span>
              );
            })()}
          </div>
        </div>

        {/* 2. Biometric Synchronization Summary */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">Stage B &amp; C</div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Biometric Provisioning &amp; Device Sync</h3>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-medium border ${toneClasses(
                  syncBadge.tone
                )}`}
              >
                {syncBadge.label}
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)] leading-snug">
              Database migration completes independently. Command acknowledgment on a terminal does not mean fingerprint or face enrollment is finished.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                <div className="text-[var(--text-muted)]">Associations</div>
                <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
                  {syncSummary.totalAssociations || 0}
                </div>
              </div>
              <div className="p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                <div className="text-[var(--text-muted)]">Existing retained</div>
                <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
                  {syncSummary.existingRetained || 0}
                </div>
              </div>
              <div className="p-2.5 rounded-md bg-emerald-50/60 border border-emerald-200/80">
                <div className="text-emerald-700">Synchronized</div>
                <div className="text-base font-semibold text-emerald-800 mt-0.5">
                  {syncSummary.acknowledged || 0}
                </div>
                {(syncSummary.verified !== undefined || syncSummary.acknowledgedOnly !== undefined) && (
                  <div className="text-[10px] text-emerald-700/80 mt-0.5">
                    Verified: {syncSummary.verified || 0} · Ack only: {syncSummary.acknowledgedOnly || 0}
                  </div>
                )}
              </div>
              <div className="p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                <div className="text-[var(--text-muted)]">Queued / Processing</div>
                <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
                  {(syncSummary.queued || 0) + (syncSummary.retrying || 0) + syncProcessingCount}
                </div>
                {((syncSummary.retrying || 0) > 0 || (syncSummary.blocked || 0) > 0) && (
                  <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                    Retrying: {syncSummary.retrying || 0} · Blocked: {syncSummary.blocked || 0}
                  </div>
                )}
              </div>
              {((syncSummary.outboxPending || 0) > 0 || (syncSummary.outboxProcessing || 0) > 0 || (syncSummary.outboxDeadLetter || 0) > 0) && (
                <div className="p-2.5 rounded-md bg-amber-50 border border-amber-200 col-span-2">
                  <div className="text-amber-800">Background Provisioning Outbox</div>
                  <div className="text-xs font-medium text-amber-900 mt-0.5">
                    Pending: {syncSummary.outboxPending || 0} · Processing: {syncSummary.outboxProcessing || 0} · Dead-letter: {syncSummary.outboxDeadLetter || 0}
                  </div>
                </div>
              )}
              <div
                className={`p-2.5 rounded-md border ${
                  (syncSummary.failed || 0) > 0
                    ? 'bg-red-500/10 border-red-500/30'
                    : 'bg-[var(--bg-elevated)] border-[var(--border-primary)]'
                }`}
              >
                <div className={(syncSummary.failed || 0) > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'}>
                  Failed syncs
                </div>
                <div
                  className={`text-base font-semibold tabular-nums mt-0.5 ${
                    (syncSummary.failed || 0) > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {syncSummary.failed || 0}
                </div>
              </div>
              <div className="p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                <div className="text-[var(--text-muted)]">Physical enroll req.</div>
                <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
                  {syncSummary.physicalEnrollmentRequired || 0}
                </div>
              </div>
              <div className="p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] col-span-2">
                <div className="text-[var(--text-muted)]">Unknown enrollment status</div>
                <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
                  {syncSummary.unknownEnrollmentStatus || 0}
                </div>
              </div>
            </div>

            {syncFeedback && (
              <div className={`px-3 py-2 rounded-md border text-xs space-y-1 ${toneClasses(syncFeedback.tone)}`}>
                <div className="font-medium">{syncFeedback.message}</div>
                {Array.isArray(syncFeedback.details) && syncFeedback.details.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {syncFeedback.details.slice(0, 4).map((d, idx) => (
                      <li key={idx}>
                        {d.reason} ({d.count})
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border-secondary)]">
            {(syncSummary.failed || 0) > 0 ||
            (syncSummary.unprocessed || 0) > 0 ||
            syncSummary.status === 'SYNC_INCOMPLETE' ? (
              <button
                type="button"
                disabled={retryingSync}
                onClick={handleRetryFailedSync}
                className="px-3 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCw className={`w-3.5 h-3.5 ${retryingSync ? 'animate-spin' : ''}`} />
                <span>
                  {retryingSync
                    ? 'Retrying Synchronization…'
                    : (syncSummary.failed || 0) > 0
                      ? 'Retry Failed Synchronization'
                      : 'Resume / Repair Synchronization'}
                </span>
              </button>
            ) : (
              <span className="text-xs text-[var(--text-muted)]">
                No failed biometric synchronization jobs.
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Contextual Actions Bar */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={isStaff ? '/admin/employees' : '/admin/clients'}
            className="px-3 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5"
          >
            <Users className="w-3.5 h-3.5" />
            <span>{isStaff ? 'View Migrated Staff' : 'View Migrated Members'}</span>
          </Link>
          <Link
            to="/admin/biometric"
            className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5"
          >
            <Fingerprint className="w-3.5 h-3.5" />
            <span>View Biometric Devices</span>
          </Link>
          <button
            type="button"
            onClick={handleDownloadFullReport}
            className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Migration Report</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canRollback || rollbackBusy}
            title={rollbackDisabledReason}
            onClick={async () => {
              setRollbackBusy(true);
              try {
                const res = await migrationService.previewRollback(session._id);
                setRollbackPreview(res.preview);
              } catch (err) {
                setSyncFeedback({
                  tone: 'error',
                  message: err?.response?.data?.message || err?.message || 'Failed to load rollback preview.',
                });
              } finally {
                setRollbackBusy(false);
              }
            }}
            className="px-3 py-1.5 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-medium text-red-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Rollback Migration</span>
          </button>
          {rollbackDisabledReason && (
            <span className="text-[11px] text-[var(--text-muted)]">{rollbackDisabledReason}</span>
          )}
        </div>
      </div>

      {rollbackPreview && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 space-y-2.5 text-xs text-red-900">
          <div className="font-semibold">Confirm Migration Rollback</div>
          <p>
            Eligible records to roll back: <strong>{rollbackPreview.eligibleCount || 0}</strong>.
            Records with subsequent attendance or financial activity may be preserved for audit safety.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={rollbackBusy}
              onClick={async () => {
                setRollbackBusy(true);
                try {
                  await migrationService.executeRollback(session._id);
                  setRollbackPreview(null);
                  if (onRefreshSession) await onRefreshSession(session._id);
                  await loadTabRecords();
                } catch (err) {
                  setSyncFeedback({
                    tone: 'error',
                    message: err?.response?.data?.message || err?.message || 'Rollback failed.',
                  });
                } finally {
                  setRollbackBusy(false);
                }
              }}
              className="px-3 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-[var(--accent-foreground)] font-medium cursor-pointer"
            >
              Confirm Rollback
            </button>
            <button
              type="button"
              onClick={() => setRollbackPreview(null)}
              className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-white text-[var(--text-secondary)] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Detailed Result Tabs */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 pt-3 border-b border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1">
            {RESULT_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64 pb-2 sm:pb-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search records..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-elevated)] border border-[var(--border-primary)] rounded-md text-slate-800 focus:outline-none focus:bg-white focus:border-[var(--accent-primary)]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          {activeTab === 'BIOMETRIC' ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Name</th>
                  <th className="py-2.5 px-3 font-medium">Biometric PIN</th>
                  <th className="py-2.5 px-3 font-medium">Target Device</th>
                  <th className="py-2.5 px-3 font-medium">Sync Status</th>
                  <th className="py-2.5 px-3 font-medium">Command Status</th>
                  <th className="py-2.5 px-3 font-medium">Retries</th>
                  <th className="py-2.5 px-3 font-medium">Last Updated</th>
                  <th className="py-2.5 px-3 font-medium">Failure Reason</th>
                  <th className="py-2.5 px-3 font-medium text-right">Diagnostics</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tabLoading ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-[var(--text-muted)]">
                      Loading biometric sync records...
                    </td>
                  </tr>
                ) : tabRecords.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-[var(--text-muted)]">
                      No biometric synchronization records found.
                    </td>
                  </tr>
                ) : (
                  tabRecords.map((r) => {
                    const isExpanded = expandedSyncRowId === r._id;
                    const lastUpdated =
                      r.acknowledgedAt || r.sentAt || r.updatedAt || r.queuedAt || r.createdAt;
                    return (
                      <React.Fragment key={r._id}>
                        <tr className="hover:bg-slate-50">
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-[var(--text-primary)]">{r.name}</div>
                            {r.subjectType && (
                              <div className="text-[10px] text-[var(--text-muted)]">{r.subjectType}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">{r.biometricUserId}</td>
                          <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                            <div>{r.deviceName || '—'}</div>
                            {r.deviceSerial && (
                              <div className="text-[10px] font-mono text-slate-400">{r.deviceSerial}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${
                                ['ACKNOWLEDGED', 'VERIFIED'].includes(r.syncStatus)
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : r.syncStatus === 'FAILED'
                                    ? 'bg-red-50 text-red-700 border-red-200'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                              }`}
                            >
                              {r.syncStatus}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                            {r.commandStatus ? (
                              <span className="font-mono text-[11px]">{r.commandStatus}</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">
                            {Number(r.retryCount || 0)}
                          </td>
                          <td className="py-2.5 px-3 text-[var(--text-muted)] whitespace-nowrap">
                            {lastUpdated
                              ? new Date(lastUpdated).toLocaleString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3 max-w-xs">
                            {r.failureReason ? (
                              <span className="text-red-700">{r.failureReason}</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSyncRowId((prev) => (prev === r._id ? null : r._id))
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-primary)] bg-white text-[11px] font-medium text-[var(--text-secondary)] hover:bg-slate-50 hover:text-[var(--text-primary)]"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                              Details
                            </button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={9} className="px-4 py-3 border-t border-[var(--border-secondary)]">
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
                                <div>
                                  <div className="text-[var(--text-muted)] font-medium">Command ID</div>
                                  <div className="font-mono text-slate-800 mt-0.5 break-all">
                                    {r.commandId || '—'}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[var(--text-muted)] font-medium">Enrollment Status</div>
                                  <div className="text-slate-800 mt-0.5">
                                    {r.enrollmentStatus || '—'}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[var(--text-muted)] font-medium">Command Timestamps</div>
                                  <div className="text-[var(--text-secondary)] mt-0.5 space-y-0.5">
                                    <div>
                                      Queued:{' '}
                                      {r.queuedAt
                                        ? new Date(r.queuedAt).toLocaleString('en-IN')
                                        : '—'}
                                    </div>
                                    <div>
                                      Sent:{' '}
                                      {r.sentAt ? new Date(r.sentAt).toLocaleString('en-IN') : '—'}
                                    </div>
                                    <div>
                                      Ack:{' '}
                                      {r.acknowledgedAt
                                        ? new Date(r.acknowledgedAt).toLocaleString('en-IN')
                                        : '—'}
                                    </div>
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[var(--text-muted)] font-medium">Raw Device Response</div>
                                  <div className="font-mono text-[var(--text-secondary)] mt-0.5 break-all">
                                    {r.deviceResponse || '—'}
                                  </div>
                                </div>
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
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Row</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium">Name</th>
                  <th className="py-2.5 px-3 font-medium">Original ID</th>
                  <th className="py-2.5 px-3 font-medium">Biometric PIN</th>
                  <th className="py-2.5 px-3 font-medium">Phone</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium">Details / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tabLoading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">
                      Loading records...
                    </td>
                  </tr>
                ) : tabRecords.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">
                      No records match this filter.
                    </td>
                  </tr>
                ) : (
                  tabRecords.map((r) => {
                    const d = r.normalizedData || {};
                    return (
                      <tr key={r._id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">#{(r.rowIndex || 0) + 1}</td>
                        <td className="py-2.5 px-3 text-[var(--text-secondary)]">{r.category}</td>
                        <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">{d.fullName || '—'}</td>
                        <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">
                          {d.legacyMemberId || d.legacyEmployeeId || d.memberRef || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">{d.biometricPin || '—'}</td>
                        <td className="py-2.5 px-3 text-[var(--text-secondary)]">{d.phone || '—'}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${
                              r.executionStatus === 'PROCESSED'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : r.executionStatus === 'FAILED'
                                  ? 'bg-red-50 text-red-700 border-red-200'
                                  : 'bg-slate-100 text-[var(--text-secondary)] border-[var(--border-primary)]'
                            }`}
                          >
                            {r.executionStatus === 'PROCESSED'
                              ? 'Imported'
                              : r.executionStatus === 'FAILED'
                                ? 'Failed'
                                : r.executionStatus === 'SKIPPED'
                                  ? 'Skipped'
                                  : 'Pending'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-secondary)] max-w-xs">
                          {r.executionStatus === 'FAILED' ? (
                            <span className="text-red-700">
                              {r.executionError ||
                                (r.validationErrors || []).join('; ') ||
                                'Original failure reason was not recorded.'}
                            </span>
                          ) : (
                            (r.matchEvidence || []).slice(0, 1).join('; ') || '—'
                          )}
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
        <div className="px-4 py-2.5 border-t border-[var(--border-primary)] bg-slate-50/70 flex items-center justify-between text-xs text-[var(--text-secondary)]">
          <div>
            Page {page} of {totalPages} ({totalRecords} records)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-white disabled:opacity-50 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-white disabled:opacity-50 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      <MigrationFailedRecordsModal
        open={failedModalOpen}
        sessionId={session._id}
        migrationType={session.migrationType || 'MEMBERS'}
        onClose={() => setFailedModalOpen(false)}
        onCompleted={async () => {
          if (onRefreshSession) await onRefreshSession(session._id);
          await loadTabRecords();
        }}
      />
    </div>
  );
}
