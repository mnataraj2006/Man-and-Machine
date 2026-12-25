import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  RotateCw,
  Search,
  ShieldAlert,
  Wrench,
  X,
  Ban,
} from 'lucide-react';
import biometricService from '../../services/biometricService';
import CommandCenterDeviceUsers from './CommandCenterDeviceUsers.jsx';

const STATUS_BADGE = {
  PENDING: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700',
  SENT: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60',
  ACKNOWLEDGED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
  FAILED: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/60',
  EXPIRED: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
  CANCELLED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700',
  SUPERSEDED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700',
};

function fmtTime(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function fmtEta(mins) {
  if (mins === null || mins === undefined) return 'Awaiting throughput';
  if (mins <= 1) return '< 1 min';
  if (mins < 60) return `~${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `~${h}h ${m}m`;
}

export default function BiometricCommandCenter({ branchId = '' }) {
  const [subView, setSubView] = useState('overview'); // 'overview' | 'commands' | 'quarantine'
  const [overview, setOverview] = useState(null);
  const [commandsData, setCommandsData] = useState({ commands: [], total: 0, page: 1, totalPages: 1 });
  const [quarantineData, setQuarantineData] = useState({ items: [], total: 0, obsoleteCount: 0, blockedCount: 0 });

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null); // { tone, text }
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [overviewError, setOverviewError] = useState('');

  // Command Explorer filters
  const [cmdDevice, setCmdDevice] = useState('ALL');
  const [cmdStatus, setCmdStatus] = useState('ALL');
  const [cmdType, setCmdType] = useState('ALL');
  const [cmdSource, setCmdSource] = useState('ALL');
  const [cmdScope, setCmdScope] = useState('ACTIVE'); // 'ACTIVE' | 'HISTORICAL' | 'ALL'
  const [cmdSearch, setCmdSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [cmdPage, setCmdPage] = useState(1);

  // Preview Queue Optimization modal
  const [optPreview, setOptPreview] = useState(null);
  // Inventory-based Quarantine Reconciliation preview modal
  const [invQPreview, setInvQPreview] = useState(null);
  // Post-migration Full Sync preview modal
  const [fullSyncPreview, setFullSyncPreview] = useState(null);
  const [selectedPilotPins, setSelectedPilotPins] = useState([]);
  const [infoQueryCmd, setInfoQueryCmd] = useState(null);

  // Command detail modal
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const res = await biometricService.getCommandCenterOverview(branchId);
      setOverview(res);
      setOverviewError('');
      setLastUpdatedAt(new Date());
    } catch (err) {
      setOverviewError(err.message || 'Failed to load Command Center overview.');
    }
  }, [branchId]);

  const loadCommands = useCallback(async () => {
    try {
      const res = await biometricService.listCommandCenterCommands({
        branchId,
        deviceId: cmdDevice,
        status: cmdStatus,
        commandType: cmdType,
        source: cmdSource,
        queueScope: cmdScope,
        search: appliedSearch,
        page: cmdPage,
        limit: 25,
      });
      setCommandsData({
        commands: res.commands || [],
        total: res.total || 0,
        page: res.page || 1,
        totalPages: res.totalPages || 1,
      });
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Failed to load command explorer.' });
    }
  }, [branchId, cmdDevice, cmdStatus, cmdType, cmdSource, cmdScope, appliedSearch, cmdPage]);

  const loadQuarantine = useCallback(async () => {
    try {
      const res = await biometricService.listCommandCenterQuarantine();
      setQuarantineData({
        items: res.items || [],
        total: res.total || 0,
        obsoleteCount: res.obsoleteCount || 0,
        blockedCount: res.blockedCount || 0,
      });
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Failed to load quarantined biometric IDs.' });
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    await Promise.all([loadOverview(), loadCommands(), loadQuarantine()]);
    setLoading(false);
  }, [loadOverview, loadCommands, loadQuarantine]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setCmdPage(1);
      setAppliedSearch(cmdSearch.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [cmdSearch]);

  useEffect(() => {
    if (subView === 'commands') loadCommands();
  }, [subView, loadCommands]);

  // Live refresh via existing WebSocket event + gentle polling fallback (15s)
  useEffect(() => {
    const onLiveStatus = () => {
      loadOverview();
    };
    window.addEventListener('mm:device-status-updated', onLiveStatus);
    const timer = setInterval(() => {
      loadOverview();
      if (subView === 'commands') loadCommands();
      if (subView === 'quarantine') loadQuarantine();
    }, 15000);
    return () => {
      window.removeEventListener('mm:device-status-updated', onLiveStatus);
      clearInterval(timer);
    };
  }, [subView, loadOverview, loadCommands, loadQuarantine]);

  const handlePreviewOptimization = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await biometricService.previewCommandCenterOptimization(branchId);
      setOptPreview(res);
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Could not preview queue optimization.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewFullSync = async () => {
    const targetDeviceId =
      cmdDevice && cmdDevice !== 'ALL'
        ? cmdDevice
        : overview?.devices?.[0]?._id || overview?.devices?.[0]?.id || '';
    if (!targetDeviceId) {
      setFeedback({ tone: 'warning', text: 'No registered biometric device found to preview full synchronization.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await biometricService.previewCommandCenterFullSync(targetDeviceId);
      setFullSyncPreview(res);
      const defaults = (res.pilotCandidates || [])
        .filter((c) => c.selectedByDefault)
        .map((c) => c.pin);
      setSelectedPilotPins(defaults);
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Could not preview full synchronization.' });
    } finally {
      setBusy(false);
    }
  };

  const togglePilotPin = (pin) => {
    setSelectedPilotPins((prev) =>
      prev.includes(pin) ? prev.filter((p) => p !== pin) : [...prev, pin]
    );
  };

  const handleApplyFullSync = async (mode = 'PILOT') => {
    const targetDeviceId = fullSyncPreview?.device?._id;
    if (!targetDeviceId) return;
    if (mode === 'PILOT' && selectedPilotPins.length === 0) {
      setFeedback({ tone: 'warning', text: 'Select at least 1 pilot user before applying the pilot batch.' });
      return;
    }
    const label = mode === 'PILOT' ? `cleanup + ${selectedPilotPins.length}-user pilot batch` : 'cleanup + ALL necessary commands';
    const confirmed = window.confirm(
      `Apply ${label} for ${fullSyncPreview.device.deviceName}?\n\n` +
        `• Supersedes ${fullSyncPreview.counts.obsoleteDeleteCommands + fullSyncPreview.counts.obsoleteUpdateCommands + fullSyncPreview.counts.duplicateCommands} obsolete/duplicate command(s)\n` +
        `• Preserves ${fullSyncPreview.counts.protectedAdmins} protected admin(s) (incl. PINs 1 & 2) and skips ${fullSyncPreview.counts.identityConflicts} identity conflict(s)\n` +
        `• Keeps all non-pilot pending commands HELD until full sync is approved`
    );
    if (!confirmed) return;

    setBusy(true);
    setFeedback(null);
    try {
      const res = await biometricService.applyCommandCenterFullSync(targetDeviceId, {
        branchId,
        mode,
        pilotLimit: selectedPilotPins.length || 10,
        pilotPins: mode === 'PILOT' ? selectedPilotPins : [],
      });
      setFullSyncPreview(null);
      setFeedback({ tone: 'success', text: res.message || 'Full sync plan applied.' });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Failed to apply full sync plan.' });
    } finally {
      setBusy(false);
    }
  };

  const handleReconcileQueue = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await biometricService.reconcileCommandCenterQueue({ branchId });
      setOptPreview(null);
      setFeedback({
        tone: 'success',
        text: `Queue reconciled: ${res.supersededFailed || 0} superseded failed command(s), ${res.supersededDuplicates || 0} duplicate(s) superseded, ${res.cancelledStaleDeletes || 0} obsolete command(s) cancelled. ${res.sentAwaitingAck || 0} SENT command(s) remain awaiting device acknowledgement.${res.quarantinedIdsInSuperseded?.length > 0 ? ` (${res.quarantinedIdsInSuperseded.length} quarantined ID(s) overlapped superseded commands — run Quarantine Reconcile next.)` : ''}`,
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Queue reconciliation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRetryFailed = async (commandIds = []) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await biometricService.retryCommandCenterCommands({ branchId, commandIds });
      const tone = res.retriedCount > 0 ? 'success' : 'warning';
      setFeedback({
        tone,
        text: `Re-queued ${res.retriedCount || 0} failed command(s)${res.skippedDeletedDevice ? ` (${res.skippedDeletedDevice} skipped — device removed/disabled)` : ''}.`,
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Retry failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelSingle = async (commandId) => {
    if (!window.confirm('Cancel this pending command? Already-dispatched (SENT) commands cannot be recalled silently.')) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await biometricService.cancelCommandCenterCommands({ branchId, commandIds: [commandId] });
      setFeedback({
        tone: res.cancelledCount > 0 ? 'success' : 'warning',
        text: res.cancelledCount > 0
          ? 'Pending command cancelled safely.'
          : 'Command was already dispatched or finalized and was not cancelled.',
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Cancel failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewInventoryQuarantine = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await biometricService.previewInventoryQuarantine();
      setInvQPreview(res);
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Could not preview inventory quarantine reconciliation.' });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyInventoryQuarantine = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await biometricService.applyInventoryQuarantine({});
      setInvQPreview(null);
      setFeedback({
        tone: res.releasedCount > 0 ? 'success' : 'warning',
        text: res.message || 'Inventory-based quarantine reconciliation completed.',
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Could not apply inventory quarantine reconciliation.' });
    } finally {
      setBusy(false);
    }
  };

  const handleReconcileQuarantine = async (numericIds = []) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await biometricService.reconcileCommandCenterQuarantine({ numericIds });
      const tone = res.retiredCount > 0 && res.stillBlockedCount === 0
        ? 'success'
        : res.stillBlockedCount > 0
          ? 'warning'
          : 'info';
      setFeedback({
        tone,
        text: `Quarantine audit checked ${res.inspected || 0} ID(s): ${res.retiredCount || 0} obsolete reservation(s) retired, ${res.stillBlockedCount || 0} still genuinely blocked.`,
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Quarantine reconciliation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleQueuePause = async (deviceId, nextPaused) => {
    setBusy(true);
    setFeedback(null);
    try {
      await biometricService.setCommandCenterQueuePaused(deviceId, nextPaused);
      setFeedback({
        tone: 'success',
        text: nextPaused
          ? 'Device command dispatch paused. Heartbeats, attendance ingestion, and acknowledgements continue unaffected.'
          : 'Device command dispatch resumed.',
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'danger', text: err.message || 'Could not update device queue state.' });
    } finally {
      setBusy(false);
    }
  };

  const openCommandDetail = async (id) => {
    setDetailLoading(true);
    setDetailData({ loading: true });
    try {
      const res = await biometricService.getCommandCenterDetail(id);
      setDetailData(res);
    } catch (err) {
      setDetailData(null);
      setFeedback({ tone: 'danger', text: err.message || 'Could not load command timeline.' });
    } finally {
      setDetailLoading(false);
    }
  };

  const counts = overview?.counts || null;
  const tp = overview?.throughput || null;
  const devices = overview?.devices || [];
  const batches = overview?.batches || [];
  const dispatched = overview?.dispatched || [];
  const fmtMetric = (v) => (counts ? Number(v || 0).toLocaleString() : '—');

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg px-4 py-3">
        <div className="flex items-center gap-1.5">
          {[
            { id: 'overview', label: 'Live Overview' },
            { id: 'commands', label: `Command Explorer${counts ? ` (${counts.total.toLocaleString()})` : ''}` },
            { id: 'device-users', label: 'Device Users' },
            { id: 'quarantine', label: `Quarantine${counts ? ` (${counts.quarantinedIds})` : ''}` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubView(tab.id)}
              className={`px-3 py-1.5 rounded-md text-[12.5px] font-medium cursor-pointer transition-colors ${
                subView === tab.id
                  ? 'bg-[var(--accent-solid)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handlePreviewOptimization}
            className="min-h-[32px] inline-flex items-center gap-1.5 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[12px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
          >
            <Wrench className="w-3.5 h-3.5" />
            Preview Optimization
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handlePreviewFullSync}
            className="min-h-[32px] inline-flex items-center gap-1.5 px-3 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[12px] font-medium text-amber-900 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Preview Full Sync
          </button>
          {counts && counts.failed > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRetryFailed([])}
              className="min-h-[32px] inline-flex items-center gap-1.5 px-3 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-[12px] font-medium text-red-700 cursor-pointer disabled:opacity-50"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Retry Failed ({counts.failed})
            </button>
          )}
          <button
            type="button"
            disabled={busy || loading}
            onClick={refreshAll}
            className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {overviewError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 flex items-start justify-between gap-2 text-[12.5px] text-red-800">
          <span>
            <strong>Unable to refresh Command Center data:</strong> {overviewError}
            {overview ? ' Showing last loaded snapshot.' : ''}
          </span>
          <button type="button" onClick={() => setOverviewError('')} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-md border px-3.5 py-2.5 flex items-start justify-between gap-2 text-[12.5px] ${
            feedback.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : feedback.tone === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* LIVE OVERVIEW */}
      {subView === 'overview' && (
        <div className="space-y-4">
          {/* Compact KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 border border-[var(--border-primary)] rounded-lg bg-[var(--bg-card)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] overflow-hidden">
            {[
              { label: 'Total', val: counts?.total },
              { label: 'Pending', val: counts?.pending },
              { label: 'Sent (Ack Wait)', val: counts?.sent, cls: counts?.sent > 0 ? 'text-blue-600' : '' },
              { label: 'Acknowledged', val: counts ? counts.acknowledged + counts.completed : null, cls: 'text-emerald-600' },
              { label: 'Failed', val: counts?.failed, cls: counts?.failed > 0 ? 'text-red-600' : '' },
              { label: 'Expired', val: counts?.expired, cls: counts?.expired > 0 ? 'text-amber-600' : '' },
              { label: 'Cancelled / Dup', val: counts ? counts.cancelled + counts.superseded : null },
              { label: 'Quarantined IDs', val: counts?.quarantinedIds, cls: counts?.quarantinedIds > 0 ? 'text-amber-600' : '' },
            ].map((item) => (
              <div key={item.label} className="px-3.5 py-3">
                <div className="text-[11px] font-medium text-[var(--text-muted)] truncate">{item.label}</div>
                <div className={`text-[19px] font-semibold tabular-nums leading-tight mt-0.5 text-[var(--text-primary)] ${item.cls || ''}`}>
                  {fmtMetric(item.val)}
                </div>
              </div>
            ))}
          </div>

          {/* Real Queue Progress & Measured Throughput */}
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
              <div className="font-semibold text-[var(--text-primary)]">
                Succeeded: {overview ? `${overview.progressPct}%` : '—'}
                <span className="ml-2 font-normal text-[var(--text-muted)]">
                  ({overview ? `${overview.processedPct ?? overview.progressPct}% processed · ${overview.remaining} remaining` : loading ? 'loading…' : 'unavailable'})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[12px] text-[var(--text-secondary)]">
                <span>Speed: <strong>{tp ? tp.commandsPerMinute : '—'}</strong> cmd/min (15m avg)</span>
                <span>Avg ack: <strong>{tp?.avgAckSeconds != null ? `${tp.avgAckSeconds}s` : '—'}</strong></span>
                <span>Oldest pending: <strong>{tp?.oldestPendingMinutes != null ? `${tp.oldestPendingMinutes}m` : '—'}</strong></span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  ETA: <strong>{tp ? fmtEta(tp.estimatedRemainingMinutes) : '—'}</strong>
                </span>
                {lastUpdatedAt && (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Updated {lastUpdatedAt.toLocaleTimeString('en-IN')}
                  </span>
                )}
              </div>
            </div>
            <div className="w-full h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent-solid)] transition-all"
                style={{ width: `${overview?.progressPct ?? 0}%` }}
              />
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Cloud backend is authoritative. <strong>Sent</strong> means dispatched to GymOS Connect / terminal and awaiting physical acknowledgement.
            </div>
          </div>

          {/* Two-column: Batches & Devices */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[13px] font-semibold text-[var(--text-primary)]">
                Operation Batches
              </div>
              {batches.length === 0 ? (
                <div className="p-6 text-center text-[12.5px] text-[var(--text-muted)]">No command batches recorded yet.</div>
              ) : (
                <div className="divide-y divide-[var(--border-secondary)]">
                  {batches.map((b) => (
                    <div key={b.key} className="px-4 py-3 space-y-1.5 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">{b.label}</span>
                        <span className="tabular-nums text-[var(--text-muted)]">
                          {b.progressPct}% · {b.total} total
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                        <div className="h-full bg-emerald-600" style={{ width: `${b.progressPct}%` }} />
                      </div>
                      <div className="flex flex-wrap gap-x-3 text-[11px] text-[var(--text-muted)] tabular-nums">
                        <span className="text-emerald-700">{b.succeeded} ok</span>
                        <span className={b.failed > 0 ? 'text-red-600 font-medium' : ''}>{b.failed} failed</span>
                        <span>{b.remaining} remaining</span>
                        <span>ETA: {fmtEta(b.estimatedRemainingMinutes)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[13px] font-semibold text-[var(--text-primary)]">
                Device Queue &amp; Heartbeat Status ({devices.length})
              </div>
              {devices.length === 0 ? (
                <div className="p-6 text-center text-[12.5px] text-[var(--text-muted)]">
                  {loading && !overview ? 'Loading registered devices…' : overviewError && !overview ? 'Device status unavailable.' : 'No biometric devices registered.'}
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-secondary)]">
                  {devices.map((d) => (
                    <div key={d._id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-[12px]">
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text-primary)] truncate">{d.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          <span className="font-mono">{d.serialNumber || '—'}</span> · Heartbeat {fmtTime(d.lastHeartbeatAt)}
                          {' · '}Mode: <strong className="text-[var(--text-secondary)]">{d.dispatchMode || 'SEQUENTIAL'}</strong>
                          {d.firmwareVersion ? ` · FW ${d.firmwareVersion}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right tabular-nums text-[11px]">
                          <div className={`font-semibold ${d.commandQueuePaused ? 'text-amber-600' : d.status === 'ONLINE' ? 'text-emerald-600' : 'text-amber-600'}`}>
                            {d.commandQueuePaused ? 'PAUSED' : d.status}
                          </div>
                          <div className="text-[var(--text-muted)]">
                            {d.pending}q · {d.sent}s · <span className={d.failed > 0 ? 'text-red-600 font-medium' : ''}>{d.failed}f</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleQueuePause(d._id, !d.commandQueuePaused)}
                          className="min-h-[28px] px-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                        >
                          {d.commandQueuePaused ? 'Resume' : 'Pause'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Currently Dispatched */}
          {dispatched.length > 0 && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[13px] font-semibold text-[var(--text-primary)]">
                Currently Dispatched — Awaiting Device Acknowledgement ({dispatched.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead className="border-b border-[var(--border-secondary)] text-[10.5px] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="py-2 px-3">Command</th>
                      <th className="py-2 px-3">PIN</th>
                      <th className="py-2 px-3">Device</th>
                      <th className="py-2 px-3">Sent At</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-secondary)]">
                    {dispatched.map((c) => (
                      <tr key={c._id} className="hover:bg-[var(--bg-hover)]/50">
                        <td className="py-2 px-3 font-mono">{c.commandId}</td>
                        <td className="py-2 px-3 font-mono">{c.targetPin || '—'}</td>
                        <td className="py-2 px-3">{c.deviceName}</td>
                        <td className="py-2 px-3 text-[var(--text-muted)]">{fmtTime(c.sentAt)}</td>
                        <td className="py-2 px-3">
                          <span className="px-2 py-0.5 rounded border text-[10.5px] font-medium bg-blue-50 text-blue-700 border-blue-200">
                            Awaiting device ack
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* COMMAND EXPLORER */}
      {subView === 'commands' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
            <select
              aria-label="Command type"
              value={cmdType}
              onChange={(e) => { setCmdPage(1); setCmdType(e.target.value); }}
              className="min-h-[34px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12px] font-medium"
            >
              <option value="ALL">All types</option>
              <option value="INFO">INFO</option>
              <option value="CHECK">CHECK</option>
              <option value="DATA_QUERY_USERINFO">DATA_QUERY_USERINFO</option>
              <option value="DATA_UPDATE_USERINFO">DATA_UPDATE_USERINFO</option>
              <option value="DATA_DELETE_USERINFO">DELETE_USER</option>
            </select>
            <select
              aria-label="Queue scope"
              value={cmdScope}
              onChange={(e) => { setCmdPage(1); setCmdScope(e.target.value); }}
              className="min-h-[34px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12px] font-medium"
            >
              <option value="ACTIVE">Active Queue (Pending / Sent / Failed)</option>
              <option value="HISTORICAL">Historical Commands</option>
              <option value="ALL">All Commands</option>
            </select>
            <select
              value={cmdDevice}
              onChange={(e) => { setCmdPage(1); setCmdDevice(e.target.value); }}
              className="min-h-[34px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12px]"
            >
              <option value="ALL">All devices</option>
              {devices.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
            <select
              value={cmdStatus}
              onChange={(e) => { setCmdPage(1); setCmdStatus(e.target.value); }}
              className="min-h-[34px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12px]"
            >
              <option value="ALL">All statuses</option>
              {['PENDING', 'SENT', 'ACKNOWLEDGED', 'COMPLETED', 'FAILED', 'CANCELLED', 'SUPERSEDED', 'EXPIRED'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              value={cmdSource}
              onChange={(e) => { setCmdPage(1); setCmdSource(e.target.value); }}
              className="min-h-[34px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12px]"
            >
              <option value="ALL">All sources</option>
              <option value="MEMBER_MIGRATION">Member migration</option>
              <option value="EMPLOYEE_MIGRATION">Employee migration</option>
              <option value="DELETION">Deletion</option>
              <option value="ACCESS_SYNC">Access sync</option>
              <option value="RENEWAL">Renewal</option>
              <option value="REGISTRATION">Registration</option>
              <option value="MANUAL">Manual</option>
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={cmdSearch}
                onChange={(e) => setCmdSearch(e.target.value)}
                placeholder="Search command ID, PIN, error..."
                className="w-full min-h-[34px] pl-8 pr-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12px]"
              />
            </div>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[10.5px] font-semibold uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2.5 px-3">Command</th>
                    <th className="py-2.5 px-3">Person / PIN</th>
                    <th className="py-2.5 px-3">Device</th>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 px-3">Retries</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {commandsData.commands.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">
                        No biometric commands match these filters.
                      </td>
                    </tr>
                  ) : (
                    commandsData.commands.map((c) => (
                      <tr key={c._id} className="hover:bg-[var(--bg-hover)]/50 align-top">
                        <td className="py-2 px-3">
                          <button
                            type="button"
                            onClick={() => openCommandDetail(c._id)}
                            className="font-mono text-[11.5px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                          >
                            {c.commandId}
                          </button>
                          <div className="text-[10.5px] text-[var(--text-muted)]">{c.accessControlAction || c.commandType}</div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-[var(--text-primary)]">{c.personName || '—'}</div>
                          <div className="font-mono text-[11px] text-[var(--text-muted)]">PIN: {c.targetPin || '—'}</div>
                        </td>
                        <td className="py-2 px-3">{c.deviceName}</td>
                        <td className="py-2 px-3 text-[11px] text-[var(--text-secondary)]">{c.source.replace(/_/g, ' ')}</td>
                        <td className="py-2 px-3">
                          <span className={`inline-flex px-2 py-0.5 rounded border text-[10.5px] font-medium ${STATUS_BADGE[c.status] || STATUS_BADGE.PENDING}`}>
                            {c.status}
                          </span>
                          {c.error && (
                            <div className="text-[10.5px] text-red-600 mt-0.5 max-w-[220px] truncate" title={c.error}>
                              {c.error}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-[11px] text-[var(--text-muted)] whitespace-nowrap">{fmtTime(c.createdAt)}</td>
                        <td className="py-2 px-3 tabular-nums text-[var(--text-secondary)]">{c.retryCount}</td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {c.status === 'FAILED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRetryFailed([c._id])}
                              className="px-2 py-1 rounded border border-[var(--border-primary)] text-[11px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer mr-1"
                            >
                              Retry
                            </button>
                          )}
                          {c.status === 'PENDING' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleCancelSingle(c._id)}
                              className="p-1 rounded border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                              title="Cancel pending command"
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 border-t border-[var(--border-secondary)] flex items-center justify-between text-[12px] text-[var(--text-muted)]">
              <span>Page {commandsData.page} of {commandsData.totalPages} ({commandsData.total.toLocaleString()} total)</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={commandsData.page <= 1}
                  onClick={() => setCmdPage((p) => Math.max(1, p - 1))}
                  className="p-1 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={commandsData.page >= commandsData.totalPages}
                  onClick={() => setCmdPage((p) => Math.min(commandsData.totalPages, p + 1))}
                  className="p-1 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DEVICE USERS */}
      {subView === 'device-users' && (
        <CommandCenterDeviceUsers
          devices={devices}
          quarantinedItems={quarantineData.items}
          onRefreshParent={refreshAll}
        />
      )}

      {/* QUARANTINE MANAGEMENT */}
      {subView === 'quarantine' && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                Quarantined Biometric IDs ({quarantineData.total})
              </div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                {quarantineData.obsoleteCount} obsolete (safe to retire) · {quarantineData.blockedCount} genuinely blocked
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {quarantineData.total > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePreviewInventoryQuarantine}
                  className="min-h-[32px] px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[12px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                >
                  Preview Inventory Reconciliation
                </button>
              )}
              {quarantineData.obsoleteCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleReconcileQuarantine([])}
                  className="min-h-[32px] px-3 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Reconcile Obsolete Quarantines
                </button>
              )}
            </div>
          </div>

          {quarantineData.items.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">No quarantined biometric IDs</div>
              <div className="text-[12px] text-[var(--text-muted)]">All numeric IDs and biometric PINs are clean.</div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-[var(--border-secondary)] text-[10.5px] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2.5 px-3">PIN / ID</th>
                    <th className="py-2.5 px-3">Live Owner</th>
                    <th className="py-2.5 px-3">Blocking Device Commands</th>
                    <th className="py-2.5 px-3">Reason</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {quarantineData.items.map((item) => (
                    <tr key={item._id} className="hover:bg-[var(--bg-hover)]/50 align-top">
                      <td className="py-2.5 px-3 font-mono font-semibold text-[var(--text-primary)]">
                        {item.numericId}
                      </td>
                      <td className="py-2.5 px-3">
                        {item.liveOwner ? (
                          <span className="text-red-600 font-medium">{item.liveOwner.name} ({item.liveOwner.type})</span>
                        ) : (
                          <span className="text-[var(--text-muted)]">None</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {item.blockingCommands.length === 0 ? (
                          <span className="text-emerald-700 font-medium">No active blockers</span>
                        ) : (
                          <div className="space-y-0.5 text-[11px]">
                            {item.blockingCommands.map((bc) => (
                              <div key={bc._id}>
                                <strong>{bc.deviceName}</strong>: {bc.status} {bc.error ? `(${bc.error})` : ''}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[11.5px] text-[var(--text-muted)] max-w-[260px]">
                        {item.quarantineReason || 'Biometric cleanup incomplete'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {item.isObsolete ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleReconcileQuarantine([item.numericId])}
                            className="px-2.5 py-1 rounded border border-emerald-300 bg-emerald-50 text-emerald-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Retire Obsolete
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-medium">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Blocked
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Inventory-Based Quarantine Reconciliation Preview Modal */}
      {invQPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-primary)] flex items-center justify-between bg-[var(--bg-secondary)]">
              <div className="font-semibold text-[13.5px] text-[var(--text-primary)]">
                Inventory-Based Quarantine Reconciliation (Dry Run)
              </div>
              <button type="button" onClick={() => setInvQPreview(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 max-h-[70vh] overflow-y-auto text-[12px]">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded border border-emerald-200 bg-emerald-50/70">
                  <div className="text-[11px] text-emerald-700">Safe to Release</div>
                  <div className="text-[18px] font-semibold tabular-nums text-emerald-800">{invQPreview.safeToReleaseCount}</div>
                </div>
                <div className="p-2.5 rounded border border-amber-200 bg-amber-50/70">
                  <div className="text-[11px] text-amber-700">Retained</div>
                  <div className="text-[18px] font-semibold tabular-nums text-amber-800">{invQPreview.retainedCount}</div>
                </div>
                <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-600">Inventory Verified</div>
                  <div className="text-[13px] font-semibold mt-1 text-slate-800">
                    {invQPreview.allInventoriesComplete ? 'Complete' : invQPreview.allInventoriesFresh ? 'Partial' : 'Stale'}
                  </div>
                </div>
              </div>
              {Array.isArray(invQPreview.devices) && invQPreview.devices.length > 0 && (
                <div className="space-y-1 text-[11px] border-t border-[var(--border-secondary)] pt-2">
                  {invQPreview.devices.map((d) => (
                    <div key={d.deviceId} className="flex items-center justify-between gap-2">
                      <span><strong>{d.deviceName}</strong></span>
                      <span className="font-mono text-[var(--text-secondary)]">
                        {d.receivedUserCount ?? d.userCount} received / {d.reportedUserCount || '?'} reported · {d.verificationStatus || (d.isFresh ? 'FRESH' : 'STALE')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {invQPreview.safeToRelease?.length > 0 && (
                <div>
                  <div className="font-semibold mb-1">Will Release (Absent from all verified devices, no live owner):</div>
                  <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {invQPreview.safeToRelease.map((r) => r.numericId).join(', ')}
                  </div>
                </div>
              )}
              {invQPreview.retained?.length > 0 && (
                <div>
                  <div className="font-semibold mb-1">Retained ({invQPreview.retained.length}):</div>
                  <div className="space-y-0.5 text-[11px] text-[var(--text-muted)]">
                    {invQPreview.retained.slice(0, 12).map((r) => (
                      <div key={r.numericId}><strong className="font-mono">{r.numericId}</strong>: {r.reason}</div>
                    ))}
                    {invQPreview.retained.length > 12 && <div>…and {invQPreview.retained.length - 12} more</div>}
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-secondary)]">
                <button type="button" onClick={() => setInvQPreview(null)} className="px-3 py-1.5 rounded border border-[var(--border-primary)] text-[12px] cursor-pointer">Close</button>
                <button
                  type="button"
                  disabled={busy || !invQPreview.safeToReleaseCount}
                  onClick={handleApplyInventoryQuarantine}
                  className="px-3.5 py-1.5 rounded bg-[var(--accent-solid)] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Apply Safe Release ({invQPreview.safeToReleaseCount})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Queue Optimization Preview Modal */}
      {optPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-primary)] flex items-center justify-between bg-[var(--bg-secondary)]">
              <div className="font-semibold text-[13.5px] text-[var(--text-primary)]">
                Queue Optimization Preview (Dry Run)
              </div>
              <button type="button" onClick={() => setOptPreview(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-[12.5px]">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded border border-emerald-200 bg-emerald-50/70">
                  <div className="text-[11px] text-emerald-700">Will Retain</div>
                  <div className="text-[18px] font-semibold tabular-nums text-emerald-800">{optPreview.willRetain}</div>
                </div>
                <div className="p-2.5 rounded border border-amber-200 bg-amber-50/70">
                  <div className="text-[11px] text-amber-700">Cancel / Supersede</div>
                  <div className="text-[18px] font-semibold tabular-nums text-amber-800">{optPreview.willCancelOrSupersede}</div>
                </div>
                <div className="p-2.5 rounded border border-red-200 bg-red-50/70">
                  <div className="text-[11px] text-red-700">Needs Review</div>
                  <div className="text-[18px] font-semibold tabular-nums text-red-800">{optPreview.requiresInvestigation}</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] border-t border-[var(--border-secondary)] pt-2.5">
                <div>Necessary (Pending): <strong>{optPreview.classification?.necessary || 0}</strong></div>
                <div>Safe to retry (Failed): <strong>{optPreview.classification?.safeToRetry || 0}</strong></div>
                <div>Obsolete: <strong>{optPreview.classification?.obsolete || 0}</strong></div>
                <div>Duplicate: <strong>{optPreview.classification?.duplicate || 0}</strong></div>
                <div>Superseded: <strong>{optPreview.classification?.superseded || 0}</strong></div>
                <div>Awaiting Device Ack: <strong>{optPreview.classification?.awaitingDeviceVerification || 0}</strong></div>
              </div>
              {optPreview.quarantinedIdsInSuperseded?.length > 0 && (
                <div className="p-2 rounded border border-amber-200 bg-amber-50/70 text-[11.5px] text-amber-900">
                  <strong>{optPreview.quarantinedIdsInSuperseded.length} quarantined ID(s)</strong> overlap superseded commands:{' '}
                  <span className="font-mono">{optPreview.quarantinedIdsInSuperseded.slice(0, 15).join(', ')}{optPreview.quarantinedIdsInSuperseded.length > 15 ? '…' : ''}</span>
                </div>
              )}
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Historical acknowledged/completed commands and already-dispatched (SENT) commands are never modified.
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-secondary)]">
                <button
                  type="button"
                  onClick={() => setOptPreview(null)}
                  className="min-h-[32px] px-3 rounded border border-[var(--border-primary)] text-[12px] font-medium cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleReconcileQueue}
                  className="min-h-[32px] px-3.5 rounded bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Apply Safe Optimization
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Post-Migration Full Sync Preview Modal */}
      {fullSyncPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-4 py-3 border-b border-[var(--border-primary)] flex items-center justify-between bg-[var(--bg-secondary)]">
              <div className="font-semibold text-[13.5px] text-[var(--text-primary)]">
                Post-Migration Full Sync Preview — {fullSyncPreview.device?.deviceName}
              </div>
              <button type="button" onClick={() => setFullSyncPreview(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto text-[12px]">
              <div className="p-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  Inventory: <strong>{fullSyncPreview.device?.receivedUserCount}</strong> / {fullSyncPreview.device?.reportedUserCount > 0 ? fullSyncPreview.device.reportedUserCount : 'unknown'} users
                  {' • '}Last verified: <strong>{fmtTime(fullSyncPreview.device?.lastInventoryFetchedAt)}</strong>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${Boolean(fullSyncPreview.device?.commandQueuePaused ?? fullSyncPreview.device?.queuePaused) ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
                  Queue: {Boolean(fullSyncPreview.device?.commandQueuePaused ?? fullSyncPreview.device?.queuePaused) ? 'PAUSED' : 'ACTIVE'}
                </span>
              </div>

              {fullSyncPreview.device?.capacityReport && (
                <div className="p-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] space-y-1 text-[11.5px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Device Capacity — {fullSyncPreview.device.capacityReport.manufacturer || ''} {fullSyncPreview.device.capacityReport.model || 'Unknown model'}
                      {fullSyncPreview.device.capacityReport.firmwareVersion ? ` (FW ${fullSyncPreview.device.capacityReport.firmwareVersion})` : ''}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        try {
                          setBusy(true);
                          const res = await biometricService.queueDeviceCommand(fullSyncPreview.device._id, { commandType: 'INFO' });
                          if (res?.command) setInfoQueryCmd(res.command);
                          setFeedback({
                            tone: 'success',
                            text: `Queued read-only INFO command ${res?.command?.commandId || ''} (mutation queue remains paused).`,
                          });
                        } catch (err) {
                          setFeedback({ tone: 'danger', text: err.message || 'Could not queue INFO query.' });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="px-2 py-0.5 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[10.5px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      Query Capacity (INFO)
                    </button>
                  </div>
                  {infoQueryCmd && (
                    <div className="p-1.5 rounded border border-blue-200 bg-blue-50 text-[10.5px] text-blue-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        INFO CMD <strong className="font-mono">{infoQueryCmd.commandId}</strong>: <strong>{infoQueryCmd.status}</strong>
                        {infoQueryCmd.response ? ` — ${infoQueryCmd.response}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const detail = await biometricService.getCommandCenterDetail(infoQueryCmd._id || infoQueryCmd.commandId);
                            if (detail?.command) setInfoQueryCmd(detail.command);
                            const fresh = await biometricService.previewCommandCenterFullSync(fullSyncPreview.device._id);
                            setFullSyncPreview(fresh);
                          } catch {
                            // non-fatal
                          }
                        }}
                        className="underline font-medium cursor-pointer"
                      >
                        Refresh status
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3 text-[11px] text-[var(--text-secondary)]">
                    <span>
                      Users: <strong>{fullSyncPreview.device.capacityReport.userCount ?? 'Unknown'}</strong> /{' '}
                      <strong>
                        {fullSyncPreview.device.capacityReport.capacitySource === 'DEFAULT_CONFIGURED'
                          ? `${fullSyncPreview.device.capacityReport.userCapacity} (unverified default)`
                          : (fullSyncPreview.device.capacityReport.userCapacity ?? 'Unknown')}
                      </strong>
                      {fullSyncPreview.device.capacityReport.capacitySource !== 'DEFAULT_CONFIGURED' &&
                      fullSyncPreview.device.capacityReport.availableUserSlots !== null
                        ? ` (${fullSyncPreview.device.capacityReport.availableUserSlots} free)`
                        : ''}
                    </span>
                    <span>
                      Faces: <strong>{fullSyncPreview.device.capacityReport.faceCount ?? 'Unknown'}</strong> / <strong>{fullSyncPreview.device.capacityReport.faceCapacity ?? 'Unknown'}</strong>
                    </span>
                    <span>
                      Fingerprints: <strong>{fullSyncPreview.device.capacityReport.fingerprintCount ?? 'Unknown'}</strong> / <strong>{fullSyncPreview.device.capacityReport.fingerprintCapacity ?? 'Unknown'}</strong>
                    </span>
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">
                    Required identities: <strong>{fullSyncPreview.device.capacityReport.requiredIdentities}</strong>
                    {' • '}Capacity source: <strong>{fullSyncPreview.device.capacityReport.capacitySource}</strong>
                    {fullSyncPreview.device.exceedsCapacity && (
                      <span className="ml-2 text-red-700 font-semibold">Exceeds device-reported capacity — bulk sync blocked.</span>
                    )}
                  </div>
                </div>
              )}

              {fullSyncPreview.lifecycleSummary && (
                <div className="p-2.5 rounded border border-emerald-200 bg-emerald-50/60 space-y-1 text-[11.5px] text-emerald-950">
                  <div className="font-semibold">
                    Priority Lifecycle Plan ({fullSyncPreview.lifecycleSummary.retentionDays}-day retention policy)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-0.5 text-[11px]">
                    <div>P1 Active Members: <strong>{fullSyncPreview.lifecycleSummary.p1ActiveMembers}</strong></div>
                    <div>P1 Eligible Staff: <strong>{fullSyncPreview.lifecycleSummary.p1EligibleEmployees}</strong></div>
                    <div>P2 Retain (INVALID): <strong>{fullSyncPreview.lifecycleSummary.p2RecentlyExpiredRetain}</strong></div>
                    <div>P3 Removable (&gt;{fullSyncPreview.lifecycleSummary.retentionDays}d): <strong>{fullSyncPreview.lifecycleSummary.p3LongExpiredRemovable}</strong></div>
                    <div>Skipped (absent inactive): <strong>{fullSyncPreview.lifecycleSummary.skippedAbsentInactive}</strong></div>
                    <div>Unnecessary pending: <strong>{fullSyncPreview.lifecycleSummary.unnecessaryPendingCreates}</strong></div>
                  </div>
                  <div className="text-[10.5px] text-emerald-800">
                    Estimated device slots saved: <strong>{fullSyncPreview.lifecycleSummary.estimatedSlotsSaved}</strong>.
                    Expired or no-membership users absent from the terminal are not created. Physical deletion may require re-enrollment after renewal and never deletes GymOS records.
                  </div>
                </div>
              )}

              {!fullSyncPreview.device?.isInventoryComplete && (
                <div className="p-2.5 rounded border border-amber-300 bg-amber-50 text-[11.5px] text-amber-900">
                  <strong>Incomplete inventory ({fullSyncPreview.device?.inventoryStatus}):</strong> The physical device has not confirmed its total user count yet, so users labeled &ldquo;Not in cached inventory&rdquo; are not guaranteed physically absent. Existing credentials are always preserved (<code>preserveCredentials=true</code>).
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div className="p-2.5 rounded border border-emerald-200 bg-emerald-50">
                  <div className="text-[11px] text-emerald-700">Preserve Verified</div>
                  <div className="text-[16px] font-semibold tabular-nums text-emerald-900">{fullSyncPreview.counts?.preserveUsers || 0}</div>
                </div>
                <div className="p-2.5 rounded border border-blue-200 bg-blue-50">
                  <div className="text-[11px] text-blue-700">
                    {fullSyncPreview.device?.isInventoryComplete ? 'Create Missing' : 'Not in Cached Inventory'}
                  </div>
                  <div className="text-[16px] font-semibold tabular-nums text-blue-900">{fullSyncPreview.counts?.createUsers || 0}</div>
                </div>
                <div className="p-2.5 rounded border border-amber-200 bg-amber-50">
                  <div className="text-[11px] text-amber-700">Access Corrections</div>
                  <div className="text-[16px] font-semibold tabular-nums text-amber-900">{fullSyncPreview.counts?.accessCorrectionUsers || 0}</div>
                </div>
                <div className="p-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Name Updates</div>
                  <div className="text-[16px] font-semibold tabular-nums">{fullSyncPreview.counts?.nameUpdateUsers || 0}</div>
                </div>
                <div className="p-2.5 rounded border border-purple-200 bg-purple-50">
                  <div className="text-[11px] text-purple-700">Protected Admins</div>
                  <div className="text-[16px] font-semibold tabular-nums text-purple-900">{fullSyncPreview.counts?.protectedAdmins || 0}</div>
                </div>
                <div className="p-2.5 rounded border border-red-200 bg-red-50">
                  <div className="text-[11px] text-red-700">Identity Conflicts</div>
                  <div className="text-[16px] font-semibold tabular-nums text-red-900">{fullSyncPreview.counts?.identityConflicts || 0}</div>
                </div>
              </div>

              <div className="p-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] grid grid-cols-2 gap-1.5 text-[11.5px]">
                <div>
                  Obsolete DELETE_USER: <strong>{fullSyncPreview.counts?.obsoleteDeleteCommands || 0}</strong>
                  {fullSyncPreview.cleanupBreakdown?.obsoleteDelete && (
                    <span className="text-[10.5px] text-[var(--text-muted)] ml-1">
                      (P:{fullSyncPreview.cleanupBreakdown.obsoleteDelete.PENDING} F:{fullSyncPreview.cleanupBreakdown.obsoleteDelete.FAILED} E:{fullSyncPreview.cleanupBreakdown.obsoleteDelete.EXPIRED})
                    </span>
                  )}
                </div>
                <div>
                  Obsolete/Failed UPDATE: <strong>{fullSyncPreview.counts?.obsoleteUpdateCommands || 0}</strong>
                  {fullSyncPreview.cleanupBreakdown?.obsoleteUpdate && (
                    <span className="text-[10.5px] text-[var(--text-muted)] ml-1">
                      (P:{fullSyncPreview.cleanupBreakdown.obsoleteUpdate.PENDING} F:{fullSyncPreview.cleanupBreakdown.obsoleteUpdate.FAILED} E:{fullSyncPreview.cleanupBreakdown.obsoleteUpdate.EXPIRED})
                    </span>
                  )}
                </div>
                <div>Duplicate Pending: <strong>{fullSyncPreview.counts?.duplicateCommands || 0}</strong></div>
                <div>Necessary Existing: <strong>{fullSyncPreview.counts?.necessaryExistingCommands || 0}</strong></div>
                <div>Conflict-Blocked Pending: <strong>{fullSyncPreview.counts?.conflictBlockedCommands || 0}</strong></div>
                <div>Held Pending (Sync Hold): <strong>{fullSyncPreview.counts?.heldPendingCount || 0}</strong></div>
                <div className="col-span-2 pt-1 border-t border-[var(--border-secondary)] space-y-0.5">
                  <div>
                    Additional commands required: <strong>{fullSyncPreview.counts?.additionalCommandsRequired || 0}</strong>
                    {' • '}Total GymOS users with PIN: <strong>{fullSyncPreview.counts?.totalGymUsersWithPin || 0}</strong>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Members: <strong>{fullSyncPreview.counts?.memberCountWithPin ?? 0}</strong>
                    {' • '}Employees: <strong>{fullSyncPreview.counts?.employeeCountWithPin ?? 0}</strong>
                    {' '}(DB total: {fullSyncPreview.counts?.totalEmployeesInDb ?? '?'})
                    {' • '}Trainers: <strong>{fullSyncPreview.counts?.trainerCountWithPin ?? 0}</strong>
                    {' '}(DB total: {fullSyncPreview.counts?.totalTrainersInDb ?? '?'})
                  </div>
                </div>
              </div>

              {fullSyncPreview.excludedEmployees?.length > 0 && (
                <div className="p-2.5 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-900 space-y-1">
                  <div className="font-semibold">
                    Excluded employees ({fullSyncPreview.counts?.excludedEmployeesCount ?? fullSyncPreview.excludedEmployees.length}):
                  </div>
                  {fullSyncPreview.excludedEmployees.slice(0, 8).map((e) => (
                    <div key={e.employeeId}>
                      • <strong>{e.name || 'Unnamed'}</strong> (PIN: <span className="font-mono">{e.rawPin || '—'}</span>) — {e.reason}
                    </div>
                  ))}
                  {fullSyncPreview.excludedEmployees.length > 8 && (
                    <div>…and {fullSyncPreview.excludedEmployees.length - 8} more</div>
                  )}
                </div>
              )}

              {fullSyncPreview.identityConflicts?.length > 0 && (
                <div className="p-2.5 rounded border border-red-200 bg-red-50 text-[11.5px] text-red-800 space-y-1">
                  <div className="font-semibold">Identity conflicts skipped from auto-sync ({fullSyncPreview.counts.identityConflicts}):</div>
                  {fullSyncPreview.identityConflicts.slice(0, 6).map((c, idx) => (
                    <div key={`${c.pin}-${idx}`} className="flex flex-wrap items-center justify-between gap-2">
                      <span>• PIN {c.pin}: {c.reason}</span>
                      {c.type === 'DEVICE_NAME_MISMATCH' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            const ok = window.confirm(
                              `Resolve identity conflict on PIN ${c.pin}?\n\n` +
                                `• Replaces obsolete device name "${c.deviceName}" with "${c.gymNames?.[0]}"\n` +
                                '• Applies current membership access eligibility (VALID/INVALID)\n' +
                                '• Does not modify unrelated users or GymOS history'
                            );
                            if (!ok) return;
                            try {
                              setBusy(true);
                              const res = await biometricService.resolveCommandCenterIdentityConflict(
                                fullSyncPreview.device._id,
                                { pin: c.pin, confirmClearCredentials: false }
                              );
                              setFeedback({ tone: 'success', text: res.message || `Queued conflict resolution for PIN ${c.pin}.` });
                              await refreshAll();
                            } catch (err) {
                              if (err?.code === 'EXISTING_CREDENTIALS_REQUIRE_CONFIRMATION') {
                                const force = window.confirm(
                                  `${err.message}\n\nProceed and replace old credentials on PIN ${c.pin}?`
                                );
                                if (force) {
                                  const res = await biometricService.resolveCommandCenterIdentityConflict(
                                    fullSyncPreview.device._id,
                                    { pin: c.pin, confirmClearCredentials: true }
                                  );
                                  setFeedback({ tone: 'success', text: res.message });
                                  await refreshAll();
                                }
                              } else {
                                setFeedback({ tone: 'danger', text: err.message || 'Could not resolve conflict.' });
                              }
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="px-2 py-0.5 rounded bg-red-700 hover:bg-red-800 text-white text-[10.5px] font-medium cursor-pointer disabled:opacity-50"
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  ))}
                  {fullSyncPreview.identityConflicts.length > 6 && (
                    <div>…and {fullSyncPreview.identityConflicts.length - 6} more</div>
                  )}
                </div>
              )}

              {fullSyncPreview.pilotProgress?.total > 0 && (
                <div className="p-2.5 rounded border border-blue-200 bg-blue-50 text-[11.5px] text-blue-900 space-y-1">
                  <div className="font-semibold">
                    Pilot Batch Progress {fullSyncPreview.pilotProgress.latestBatchId ? `(${fullSyncPreview.pilotProgress.latestBatchId})` : ''}
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <span>Total: <strong>{fullSyncPreview.pilotProgress.total}</strong></span>
                    <span>Pending: <strong>{fullSyncPreview.pilotProgress.pending}</strong></span>
                    <span>Sent: <strong>{fullSyncPreview.pilotProgress.sent}</strong></span>
                    <span>Ack: <strong>{fullSyncPreview.pilotProgress.acknowledged}</strong></span>
                    <span>Completed: <strong>{fullSyncPreview.pilotProgress.completed}</strong></span>
                    <span className={fullSyncPreview.pilotProgress.failed > 0 ? 'text-red-700 font-semibold' : ''}>
                      Failed: <strong>{fullSyncPreview.pilotProgress.failed}</strong>
                    </span>
                  </div>
                </div>
              )}

              {fullSyncPreview.pilotCandidates?.length > 0 && (
                <div className="border border-[var(--border-primary)] rounded overflow-hidden">
                  <div className="px-3 py-2 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] flex items-center justify-between text-[11.5px]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Proposed Pilot Users — Select verified users ({selectedPilotPins.length} selected; balanced VALID &amp; INVALID defaults)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedPilotPins(
                          (fullSyncPreview.pilotCandidates || [])
                            .filter((c) => c.selectedByDefault)
                            .map((c) => c.pin)
                        )
                      }
                      className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      Reset default 10
                    </button>
                  </div>
                  <div className="max-h-56 overflow-auto">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] sticky top-0 text-[var(--text-secondary)]">
                        <tr>
                          <th className="py-1.5 px-2 w-7" />
                          <th className="py-1.5 px-2">PIN</th>
                          <th className="py-1.5 px-2">Name</th>
                          <th className="py-1.5 px-2">Type</th>
                          <th className="py-1.5 px-2">Command</th>
                          <th className="py-1.5 px-2">Current Device State</th>
                          <th className="py-1.5 px-2">Expected Group</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-secondary)]">
                        {fullSyncPreview.pilotCandidates.map((c) => {
                          const checked = selectedPilotPins.includes(c.pin);
                          return (
                            <tr key={c.pin} className={checked ? 'bg-amber-50/50' : 'hover:bg-[var(--bg-elevated)]'}>
                              <td className="py-1.5 px-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePilotPin(c.pin)}
                                />
                              </td>
                              <td className="py-1.5 px-2 font-mono font-medium">{c.pin}</td>
                              <td className="py-1.5 px-2 font-medium">{c.name || '—'}</td>
                              <td className="py-1.5 px-2">{c.subjectType}</td>
                              <td className="py-1.5 px-2">
                                {c.commandType}
                                <span className="ml-1 text-[10px] text-[var(--text-muted)]">
                                  ({c.action === 'REUSE_EXISTING' ? `reuse ${c.existingCommandId}` : 'new'})
                                </span>
                              </td>
                              <td className="py-1.5 px-2 text-[var(--text-secondary)]">{c.currentDeviceState}</td>
                              <td className={`py-1.5 px-2 font-semibold ${c.expectedLabel === 'VALID' ? 'text-emerald-700' : 'text-red-700'}`}>
                                {c.expectedAccessGroup}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="text-[11px] text-[var(--text-muted)]">
                <strong>Safety guarantees:</strong> All elevated-privilege administrators (<code>Pri &gt; 0</code>) and unresolved identity conflicts are blocked from auto-sync. Clicking <em>Apply Cleanup + Pilot</em> holds all other pending commands (<code>syncHold=true</code>), approves only the selected verified pilot users (<code>pilotApproved=true</code>), keeps the queue <strong>PAUSED</strong>, and stops dispatching automatically once complete.
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-secondary)]">
                <button
                  type="button"
                  onClick={() => setFullSyncPreview(null)}
                  className="min-h-[32px] px-3 rounded border border-[var(--border-primary)] text-[12px] font-medium cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={busy || selectedPilotPins.length === 0}
                  onClick={() => handleApplyFullSync('PILOT')}
                  className="min-h-[32px] px-3 rounded bg-amber-600 hover:bg-amber-700 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Apply Cleanup + Pilot ({selectedPilotPins.length})
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleApplyFullSync('FULL')}
                  className="min-h-[32px] px-3.5 rounded bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Apply Priority Sync ({fullSyncPreview.counts?.additionalCommandsRequired || 0})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Command Lifecycle Detail Modal */}
      {detailData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-primary)] flex items-center justify-between bg-[var(--bg-secondary)]">
              <div className="font-semibold text-[13.5px] text-[var(--text-primary)]">
                Command Lifecycle {detailData.command ? `— ${detailData.command.commandId}` : ''}
              </div>
              <button type="button" onClick={() => setDetailData(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto text-[12.5px]">
              {detailLoading ? (
                <div className="py-8 text-center text-[var(--text-muted)]">Loading lifecycle timeline…</div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div><span className="text-[var(--text-muted)]">Device:</span> <strong>{detailData.command?.deviceName}</strong></div>
                    <div><span className="text-[var(--text-muted)]">PIN:</span> <strong className="font-mono">{detailData.command?.targetPin || '—'}</strong></div>
                    <div><span className="text-[var(--text-muted)]">Source:</span> <strong>{detailData.command?.source}</strong></div>
                    <div><span className="text-[var(--text-muted)]">Status:</span> <strong>{detailData.command?.status}</strong></div>
                    <div><span className="text-[var(--text-muted)]">Failure stage:</span> <strong>{detailData.command?.failureStage || '—'}</strong></div>
                    <div><span className="text-[var(--text-muted)]">Return code:</span> <strong className="font-mono">{detailData.command?.returnCode ?? '—'}</strong></div>
                    <div><span className="text-[var(--text-muted)]">Retries:</span> <strong>{detailData.command?.retryCount ?? 0} / {detailData.command?.maxRetries ?? 3}</strong></div>
                    <div><span className="text-[var(--text-muted)]">Ack timeout:</span> <strong>{detailData.command?.acknowledgementTimeoutSeconds || 120}s</strong></div>
                    <div className="col-span-2"><span className="text-[var(--text-muted)]">Route:</span> <span className="text-[11.5px]">{detailData.command?.communicationRoute || 'ADMS'}</span></div>
                  </div>
                  {detailData.command?.redactedPayload && (
                    <div className="p-2.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] space-y-1">
                      <div className="text-[11px] font-semibold text-[var(--text-secondary)]">Payload (credentials redacted)</div>
                      <pre className="text-[11px] font-mono whitespace-pre-wrap break-all text-[var(--text-primary)]">{detailData.command.redactedPayload}</pre>
                    </div>
                  )}
                  {detailData.command?.error && (
                    <div className="p-2 rounded border border-amber-200 bg-amber-50 text-[11.5px] text-amber-900">
                      <strong>Last error / retry reason:</strong> {detailData.command.error}
                    </div>
                  )}
                  {detailData.command?.response && (
                    <div className="p-2 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[11.5px]">
                      <strong>Device response:</strong> <span className="font-mono">{detailData.command.response}</span>
                    </div>
                  )}
                  {Array.isArray(detailData.command?.dispatchAttempts) && detailData.command.dispatchAttempts.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[12px] font-semibold text-[var(--text-primary)]">Timed-out Dispatch Attempts</div>
                      <div className="space-y-1 text-[11px]">
                        {detailData.command.dispatchAttempts.map((a, idx) => (
                          <div key={idx} className="p-1.5 rounded border border-[var(--border-secondary)] bg-[var(--bg-elevated)] flex flex-wrap justify-between gap-2">
                            <span>Attempt #{a.attempt} — {a.reason}</span>
                            <span className="text-[var(--text-muted)]">Sent {fmtTime(a.sentAt)} → Timed out {fmtTime(a.timedOutAt)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="space-y-2">
                    <div className="text-[12px] font-semibold text-[var(--text-primary)]">Timeline</div>
                    <div className="border-l-2 border-[var(--border-primary)] pl-3 space-y-2.5">
                      {(detailData.timeline || []).map((ev, i) => (
                        <div key={i}>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[11.5px]">{ev.event}</span>
                            <span className="text-[11px] text-[var(--text-muted)]">{fmtTime(ev.at)}</span>
                          </div>
                          <div className="text-[11.5px] text-[var(--text-secondary)]">{ev.detail}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
