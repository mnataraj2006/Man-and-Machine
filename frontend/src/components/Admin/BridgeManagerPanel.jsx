import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Computer,
  Copy,
  Download,
  Eye,
  KeyRound,
  MoreVertical,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import biometricService from '../../services/biometricService.js';
import ConnectComputerWizard from './ConnectComputerWizard.jsx';
import BridgeDetailsDrawer from './BridgeDetailsDrawer.jsx';
import TroubleshootingDrawer from './TroubleshootingDrawer.jsx';

const formatGymTime = (ts) => {
  if (!ts) return 'Not available';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Not available';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatRelative = (ts, ageSec = null) => {
  if (!ts) return 'Never';
  const diff =
    typeof ageSec === 'number' && Number.isFinite(ageSec)
      ? Math.max(0, Math.floor(ageSec))
      : Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 1000));
  if (diff < 60) return `${diff}s ago`;
  const min = Math.floor(diff / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return formatGymTime(ts);
};

function getStatusDisplay(bridge) {
  const key = bridge?.healthStatus || (bridge?.connected ? 'CONNECTED' : 'CONNECTION_LOST');
  switch (key) {
    case 'CONNECTED':
      return { label: 'Connected', dot: 'bg-emerald-500', cls: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' };
    case 'SYNCHRONIZING':
      return { label: 'Synchronizing', dot: 'bg-amber-400 animate-pulse', cls: 'bg-amber-500/10 text-amber-500 border-amber-500/30' };
    case 'ATTENTION_REQUIRED':
      return { label: 'Attention Required', dot: 'bg-amber-500', cls: 'bg-amber-500/10 text-amber-500 border-amber-500/30' };
    case 'SETUP_REQUIRED':
      return { label: 'Setup Required', dot: 'bg-slate-400', cls: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]' };
    case 'CONNECTION_LOST':
      return { label: 'Connection Lost', dot: 'bg-rose-500', cls: 'bg-rose-500/10 text-rose-500 border-rose-500/30' };
    case 'REVOKED':
      return { label: 'Disconnected', dot: 'bg-rose-500', cls: 'bg-rose-500/10 text-rose-500 border-rose-500/30' };
    default:
      return { label: 'Disconnected', dot: 'bg-rose-500', cls: 'bg-rose-500/10 text-rose-500 border-rose-500/30' };
  }
}

export default function BridgeManagerPanel({
  branches = [],
  selectedBranch = 'ALL',
  bridges = [],
  pairingCodes = [],
  bridgeState = null,
  releaseInfo = null,
  summary = null,
  devices = [],
  failedDeletionsCount = 0,
  loading = false,
  onRefresh,
  onOpenAddDevice,
  onOpenFailedDeletions,
  showToast,
}) {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [detailsBridgeId, setDetailsBridgeId] = useState(null);
  const [troubleshootOpen, setTroubleshootOpen] = useState(false);
  const [troubleshootTarget, setTroubleshootTarget] = useState(null);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  // Security-sensitive modals
  const [confirmAction, setConfirmAction] = useState(null); // { type: 'rotate' | 'revoke' | 'replace', bridge }
  const [oneTimeSecret, setOneTimeSecret] = useState('');
  const [replacementPairing, setReplacementPairing] = useState(null);
  const [bundleModal, setBundleModal] = useState(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    branchId: '',
    bridgeName: '',
    bridgePort: 8081,
    assignedDeviceIds: [],
  });

  useEffect(() => {
    if (!openMenuId) return undefined;
    const onDocClick = () => setOpenMenuId(null);
    const onKey = (e) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (!manualForm.branchId && branches.length > 0) {
      setManualForm((f) => ({
        ...f,
        branchId: selectedBranch && selectedBranch !== 'ALL' ? selectedBranch : branches[0]._id,
      }));
    }
  }, [branches, selectedBranch, manualForm.branchId]);

  const scopedBridges = useMemo(() => {
    if (!selectedBranch || selectedBranch === 'ALL') return bridges;
    return bridges.filter((b) => String(b.branchId?._id || b.branchId) === String(selectedBranch));
  }, [bridges, selectedBranch]);

  const activeBridges = useMemo(
    () => scopedBridges.filter((b) => b.status !== 'REVOKED'),
    [scopedBridges]
  );

  const selectedBridge = useMemo(
    () => scopedBridges.find((b) => String(b._id) === String(detailsBridgeId)) || null,
    [scopedBridges, detailsBridgeId]
  );

  // Authoritative System Health Overview derived from the same shared data
  const overview = useMemo(() => {
    const connectedCount = activeBridges.filter((b) => b.connected).length;
    const totalComputers = activeBridges.length;
    const hasPendingCode = pairingCodes.some(
      (c) => c.status === 'PENDING' && new Date(c.expiresAt).getTime() > Date.now()
    );

    const anyHeartbeatBridge = activeBridges.find((b) => b.lastHeartbeatAt) || null;
    const lastHeartbeatAt = anyHeartbeatBridge?.lastHeartbeatAt || bridgeState?.lastBridgeHeartbeatAt || null;
    const lastSyncAt = activeBridges.find((b) => b.lastSyncAt)?.lastSyncAt || bridgeState?.lastSyncAt || null;

    // Never fabricate 0 when telemetry is unavailable
    const hasOutboxData =
      activeBridges.some((b) => typeof b.queuePending === 'number') ||
      typeof bridgeState?.queuePending === 'number';
    const outboxPending = hasOutboxData
      ? activeBridges.reduce((sum, b) => sum + (typeof b.queuePending === 'number' ? b.queuePending : 0), 0) ||
        (typeof bridgeState?.queuePending === 'number' ? bridgeState.queuePending : 0)
      : null;

    const hasOutboxFailedData =
      activeBridges.some((b) => typeof b.queueFailed === 'number') ||
      typeof bridgeState?.queueFailed === 'number';
    const outboxFailed = hasOutboxFailedData
      ? activeBridges.reduce((sum, b) => sum + (typeof b.queueFailed === 'number' ? b.queueFailed : 0), 0) ||
        (typeof bridgeState?.queueFailed === 'number' ? bridgeState.queueFailed : 0)
      : null;

    const cloudPending =
      typeof bridgeState?.cloudPendingCommands === 'number'
        ? bridgeState.cloudPendingCommands
        : activeBridges.some((b) => typeof b.cloudCommands?.pending === 'number')
          ? activeBridges.reduce((sum, b) => sum + (b.cloudCommands?.pending || 0), 0)
          : null;

    const cloudFailed =
      typeof bridgeState?.cloudFailedCommands === 'number'
        ? bridgeState.cloudFailedCommands
        : activeBridges.some((b) => typeof b.cloudCommands?.failed === 'number')
          ? activeBridges.reduce((sum, b) => sum + (b.cloudCommands?.failed || 0), 0)
          : null;

    const onlineDevices = typeof summary?.online === 'number' ? summary.online : 0;
    const offlineDevices = typeof summary?.offline === 'number' ? summary.offline : 0;

    const totalPending =
      outboxPending === null && cloudPending === null
        ? null
        : (outboxPending || 0) + (cloudPending || 0);
    const totalFailed =
      outboxFailed === null && cloudFailed === null
        ? null
        : (outboxFailed || 0) + (cloudFailed || 0);

    // Separate connectivity health from operational health
    let connectLabel = 'Setup Required';
    let connectTone = 'neutral';
    if (totalComputers === 0) {
      connectLabel = hasPendingCode ? 'Setup Required' : 'Setup Required';
      connectTone = 'neutral';
    } else if (connectedCount === 0) {
      connectLabel = lastHeartbeatAt ? 'Connection Lost' : 'Setup Required';
      connectTone = lastHeartbeatAt ? 'red' : 'amber';
    } else {
      connectLabel = 'Connected';
      connectTone = 'emerald';
    }

    let overallLabel = connectLabel;
    let overallTone = connectTone;
    if (connectedCount > 0) {
      const hasErrors =
        (outboxFailed !== null && outboxFailed > 0) ||
        (cloudFailed !== null && cloudFailed > 0) ||
        activeBridges.some((b) => Boolean(b.lastError)) ||
        offlineDevices > 0 ||
        failedDeletionsCount > 0;
      const isSyncing = (totalPending !== null && totalPending > 0) || (summary?.syncing || 0) > 0;
      if (hasErrors) {
        overallLabel = 'Attention Required';
        overallTone = 'amber';
      } else if (isSyncing) {
        overallLabel = 'Synchronizing';
        overallTone = 'amber';
      } else {
        overallLabel = 'Connected';
        overallTone = 'emerald';
      }
    }

    return {
      totalComputers,
      connectedCount,
      onlineDevices,
      offlineDevices,
      outboxPending,
      outboxFailed,
      cloudPending,
      cloudFailed,
      totalPending,
      totalFailed,
      lastHeartbeatAt,
      lastSyncAt,
      connectLabel,
      connectTone,
      overallLabel,
      overallTone,
    };
  }, [activeBridges, pairingCodes, bridgeState, summary, failedDeletionsCount]);

  const handleDownloadInstaller = async () => {
    try {
      const targetUrl = releaseInfo?.downloadUrl || '/biometric/gymos-connect/download';
      await biometricService.downloadArtifact(
        targetUrl,
        releaseInfo?.installerFileName || 'GymOS-Connect-Setup.exe'
      );
      showToast?.('success', 'GymOS Connect installer download started.');
    } catch (err) {
      showToast?.('error', err?.message || 'Installer download failed.');
    }
  };

  const handleOpenBundle = async (bridge) => {
    try {
      const res = await biometricService.getBridgeInstallerBundle(bridge._id);
      setBundleModal(res);
    } catch (err) {
      showToast?.('error', err?.message || 'Failed to load setup bundle.');
    }
  };

  const handleConfirmSecurityAction = async () => {
    if (!confirmAction?.bridge?._id) return;
    setBusyAction(true);
    try {
      const { type, bridge } = confirmAction;
      if (type === 'rotate') {
        const res = await biometricService.rotateBridgeCredential(bridge._id);
        setOneTimeSecret(res.bridgeCredential || '');
        showToast?.('success', 'Security key rotated. Update GymOS Connect with the new key.');
      } else if (type === 'revoke') {
        await biometricService.revokeBridge(bridge._id);
        if (detailsBridgeId === bridge._id) setDetailsBridgeId(null);
        showToast?.('success', `${bridge.bridgeName} connection revoked.`);
      } else if (type === 'replace') {
        const res = await biometricService.replaceBridge(bridge._id, {
          label: `Replacement for ${bridge.bridgeName || 'Reception PC'}`,
        });
        setReplacementPairing(res);
        showToast?.('success', 'Replacement pairing code generated (expires in 10 minutes).');
      }
      setConfirmAction(null);
      await onRefresh?.();
    } catch (err) {
      showToast?.('error', err?.message || 'Operation failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleManualRegister = async (e) => {
    e.preventDefault();
    setBusyAction(true);
    try {
      const res = await biometricService.registerBridge(manualForm);
      setOneTimeSecret(res.bridgeCredential || '');
      setManualModalOpen(false);
      setManualForm((f) => ({ ...f, bridgeName: '', assignedDeviceIds: [] }));
      showToast?.('success', 'Bridge registered. Copy your one-time security key now.');
      await onRefresh?.();
    } catch (err) {
      showToast?.('error', err?.message || 'Failed to register bridge.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyReport = async () => {
    const safeReport = {
      generatedAt: new Date().toISOString(),
      overallHealth: overview.overallLabel,
      connectStatus: overview.connectLabel,
      connectedComputers: `${overview.connectedCount}/${overview.totalComputers}`,
      devicesOnline: overview.onlineDevices,
      devicesOffline: overview.offlineDevices,
      outboxQueue: { pending: overview.outboxPending, failed: overview.outboxFailed },
      cloudCommands: { pending: overview.cloudPending, failed: overview.cloudFailed },
      lastHeartbeatAt: overview.lastHeartbeatAt,
      lastSyncAt: overview.lastSyncAt,
      computers: scopedBridges.map((b) => ({
        bridgeId: b.bridgeId,
        name: b.bridgeName,
        branch: b.branchId?.name || null,
        status: b.healthLabel,
        version: b.softwareVersion || null,
        lanIp: b.lanIp || null,
        bindAddress: b.bindAddress || null,
        port: b.bridgePort || 8081,
        lastHeartbeatAt: b.lastHeartbeatAt || null,
        queuePending: b.queuePending,
        queueFailed: b.queueFailed,
        cloudCommands: b.cloudCommands,
        lastError: b.lastError || null,
      })),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(safeReport, null, 2));
      showToast?.('success', 'Diagnostic report copied (credentials excluded).');
    } catch {
      showToast?.('error', 'Failed to copy diagnostic report.');
    }
  };

  const overallBadgeCls =
    overview.overallTone === 'emerald'
      ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
      : overview.overallTone === 'amber'
        ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
        : overview.overallTone === 'red'
          ? 'bg-rose-500/10 text-rose-500 border-rose-500/30'
          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]';

  const branchDevicesForManual = devices.filter(
    (d) => String(d.branchId?._id || d.branchId || '') === String(manualForm.branchId || '')
  );

  return (
    <div className="space-y-4">
      {/* A. System Health Overview */}
      <section className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
        <div className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border-secondary)]">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-primary)]/25 flex items-center justify-center shrink-0">
              <Computer className="w-4 h-4 text-[var(--accent-primary)]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  System Health &amp; GymOS Connect
                </h2>
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium border ${overallBadgeCls}`}>
                  {overview.overallTone === 'emerald' ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : overview.overallTone === 'red' ? (
                    <WifiOff className="w-3 h-3" />
                  ) : (
                    <AlertTriangle className="w-3 h-3" />
                  )}
                  {overview.overallLabel}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Connectivity: <strong className="text-[var(--text-secondary)]">{overview.connectLabel}</strong>
                {overview.connectLabel === 'Connected' && overview.overallLabel === 'Attention Required' && (
                  <span> · Active connection, but unresolved failures need review</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setTroubleshootTarget(null);
                setTroubleshootOpen(true);
              }}
              className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" /> Troubleshoot
            </button>
            <button
              type="button"
              onClick={onRefresh}
              className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => setWizardOpen(true)}
              className="h-8 px-3.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Connect Computer
            </button>
          </div>
        </div>

        {/* Compact KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] text-xs">
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">Computers</span>
            <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {overview.connectedCount} / {overview.totalComputers}
            </span>
            <span className="text-[11px] text-[var(--text-muted)] block">connected</span>
          </div>
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">Biometric Devices</span>
            <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              <span className="text-emerald-500">{overview.onlineDevices}</span>
              <span className="text-[var(--text-muted)] font-normal"> / </span>
              <span className={overview.offlineDevices > 0 ? 'text-rose-500' : 'text-[var(--text-primary)]'}>
                {overview.offlineDevices}
              </span>
            </span>
            <span className="text-[11px] text-[var(--text-muted)] block">online / offline</span>
          </div>
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">Pending Queue</span>
            <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {overview.totalPending === null ? '—' : overview.totalPending}
            </span>
            <span className="text-[11px] text-[var(--text-muted)] block">
              {overview.totalPending === null
                ? 'Unavailable'
                : `Outbox ${overview.outboxPending ?? '—'} · Cloud ${overview.cloudPending ?? '—'}`}
            </span>
          </div>
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">Failed Queue</span>
            <span
              className={`text-sm font-semibold tabular-nums ${
                (overview.totalFailed || 0) > 0 ? 'text-amber-500' : 'text-[var(--text-primary)]'
              }`}
            >
              {overview.totalFailed === null ? '—' : overview.totalFailed}
            </span>
            <span className="text-[11px] text-[var(--text-muted)] block">
              {overview.totalFailed === null
                ? 'Unavailable'
                : `Outbox ${overview.outboxFailed ?? '—'} · Cloud ${overview.cloudFailed ?? '—'}`}
            </span>
          </div>
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">Last Successful Sync</span>
            <span className="text-xs font-medium text-[var(--text-primary)] block mt-0.5">
              {formatGymTime(overview.lastSyncAt)}
            </span>
          </div>
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">Last Heartbeat</span>
            <span className="text-xs font-medium text-[var(--text-primary)] block mt-0.5">
              {formatGymTime(overview.lastHeartbeatAt)}
            </span>
          </div>
        </div>
      </section>

      {/* One-time credential banner */}
      {oneTimeSecret && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-emerald-500">
              One-Time Security Key — Copy now (not shown again)
            </span>
            <button
              type="button"
              onClick={() => setOneTimeSecret('')}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] px-3 py-1.5 font-mono text-[var(--text-primary)] break-all">
              {oneTimeSecret}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(oneTimeSecret);
                showToast?.('success', 'Security key copied to clipboard.');
              }}
              className="h-8 px-3 rounded border border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/15 inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Copy
            </button>
          </div>
        </div>
      )}

      {/* Replacement pairing code banner */}
      {replacementPairing && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <span className="font-semibold text-amber-500 block">
              Replacement Pairing Code Ready (expires in 10 minutes)
            </span>
            <span className="text-[var(--text-secondary)]">
              Enter this code in GymOS Connect on the new computer:{' '}
              <code className="font-mono font-bold text-sm text-[var(--text-primary)] ml-1">
                {replacementPairing.pairingCode}
              </code>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(replacementPairing.pairingCode);
                showToast?.('success', 'Pairing code copied.');
              }}
              className="h-8 px-3 rounded border border-amber-500/40 text-amber-500 font-medium cursor-pointer"
            >
              Copy Code
            </button>
            <button
              type="button"
              onClick={() => setReplacementPairing(null)}
              className="h-8 px-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Unregistered device alert */}
      {bridgeState?.lastUnregisteredSerial && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[var(--text-primary)]">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span>
              Unregistered biometric device attempted to connect: <strong>{bridgeState.lastUnregisteredSerial}</strong>
              {bridgeState.lastUnregisteredIp ? ` (${bridgeState.lastUnregisteredIp})` : ''}
            </span>
          </div>
          {onOpenAddDevice && (
            <button
              type="button"
              onClick={onOpenAddDevice}
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              Register device
            </button>
          )}
        </div>
      )}

      {/* B. Connected Computers Table */}
      <section className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Connected Computers ({scopedBridges.length})
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Click any computer to inspect network settings, assigned devices, queues, and recent errors.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Computer</th>
                <th className="py-2.5 px-3 font-medium">Branch</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium">Version</th>
                <th className="py-2.5 px-3 font-medium">Devices</th>
                <th className="py-2.5 px-3 font-medium">Last Seen</th>
                <th className="py-2.5 px-3 font-medium">Queue</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-secondary)]">
              {scopedBridges.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center">
                    <div className="max-w-sm mx-auto space-y-2">
                      <Computer className="w-6 h-6 text-[var(--text-muted)] mx-auto" />
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        No reception computers connected yet
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Connect a Windows reception PC with GymOS Connect to sync attendance from your biometric machines.
                      </p>
                      <button
                        type="button"
                        onClick={() => setWizardOpen(true)}
                        className="mt-1 h-8 px-3.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Connect Computer
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                scopedBridges.map((b) => {
                  const pill = getStatusDisplay(b);
                  const queueText =
                    typeof b.queuePending === 'number' || typeof b.queueFailed === 'number'
                      ? `${b.queuePending ?? '—'} / ${b.queueFailed ?? '—'}`
                      : 'Unavailable';
                  const hasFailed = (b.queueFailed || 0) > 0 || (b.cloudCommands?.failed || 0) > 0;
                  return (
                    <tr
                      key={b._id}
                      onClick={() => setDetailsBridgeId(b._id)}
                      className="hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-[var(--text-primary)]">
                          {b.bridgeName || b.hostName || 'Reception PC'}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {b.lanIp ? `LAN ${b.lanIp}:${b.bridgePort || 8081}` : `Port ${b.bridgePort || 8081} · LAN IP not reported`}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                        {b.branchId?.name || '—'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium border ${pill.cls}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${pill.dot}`} />
                          {pill.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                        {b.softwareVersion ? `v${b.softwareVersion}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-[var(--text-primary)]">
                        {(b.assignedDeviceIds || []).length}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)] whitespace-nowrap" title={formatGymTime(b.lastHeartbeatAt)}>
                        {formatRelative(b.lastHeartbeatAt, b.heartbeatAgeSeconds)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`tabular-nums font-medium ${hasFailed ? 'text-amber-500' : 'text-[var(--text-primary)]'}`}>
                          {queueText}
                        </span>
                        <span className="block text-[10px] text-[var(--text-muted)]">
                          {typeof b.cloudCommands?.failed === 'number' && b.cloudCommands.failed > 0
                            ? `${b.cloudCommands.failed} cloud failed`
                            : 'pending / failed'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailsBridgeId(b._id)}
                            className="h-7 px-2 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" /> Details
                          </button>
                          <div className="relative">
                            <button
                              type="button"
                              aria-label="More actions"
                              onClick={() => setOpenMenuId((curr) => (curr === b._id ? null : b._id))}
                              className="w-7 h-7 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center justify-center cursor-pointer"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>
                            {openMenuId === b._id && (
                              <div
                                role="menu"
                                className="absolute right-0 top-full mt-1 z-30 w-48 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] shadow-lg py-1 text-left"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setTroubleshootTarget(b);
                                    setTroubleshootOpen(true);
                                  }}
                                  className="w-full px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                                >
                                  <Wrench className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Troubleshoot
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    handleOpenBundle(b);
                                  }}
                                  className="w-full px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Download Setup Bundle
                                </button>
                                {b.status !== 'REVOKED' && (
                                  <>
                                    <div className="my-1 border-t border-[var(--border-secondary)]" />
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setConfirmAction({ type: 'replace', bridge: b });
                                      }}
                                      className="w-full px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                                    >
                                      <RefreshCw className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Replace Computer
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setConfirmAction({ type: 'rotate', bridge: b });
                                      }}
                                      className="w-full px-3 py-1.5 text-xs text-amber-500 hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                                    >
                                      <KeyRound className="w-3.5 h-3.5" /> Rotate Security Key
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setConfirmAction({ type: 'revoke', bridge: b });
                                      }}
                                      className="w-full px-3 py-1.5 text-xs text-rose-500 hover:bg-rose-500/10 flex items-center gap-2 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" /> Revoke Connection
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* C. Collapsible Advanced Diagnostics */}
      <section className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
        <button
          type="button"
          onClick={() => setAdvancedOpen((v) => !v)}
          className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <span>Advanced Diagnostics &amp; Installer Details</span>
          {advancedOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {advancedOpen && (
          <div className="px-4 py-3.5 border-t border-[var(--border-secondary)] space-y-3 text-xs bg-[var(--bg-secondary)]">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <span className="text-[11px] text-[var(--text-muted)] block">Backend Endpoint</span>
                <span className="text-[var(--text-primary)] break-all">
                  {bridgeState?.backendUrl || 'Not available'}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[var(--text-muted)] block">Server Bind Address</span>
                <span className="text-[var(--text-primary)]">
                  {bridgeState?.bindAddress || 'Not reported'}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[var(--text-muted)] block">Listening Port</span>
                <span className="text-[var(--text-primary)]">{bridgeState?.bridgePort || 8081}</span>
              </div>
              <div>
                <span className="text-[11px] text-[var(--text-muted)] block">Latest Installer</span>
                <span className="text-[var(--text-primary)]">
                  v{releaseInfo?.version || '2.0.9'} ({releaseInfo?.signed ? 'Signed' : 'Unsigned testing build'})
                </span>
              </div>
            </div>

            {releaseInfo?.sha256 && (
              <div>
                <span className="text-[11px] text-[var(--text-muted)] block">Installer SHA-256 Checksum</span>
                <code className="text-[11px] font-mono text-[var(--text-secondary)] break-all">
                  {releaseInfo.sha256}
                </code>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleDownloadInstaller}
                className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download Installer
              </button>
              <button
                type="button"
                onClick={() => setManualModalOpen(true)}
                className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" /> Manual Token Setup
              </button>
              <button
                type="button"
                onClick={handleCopyReport}
                className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Diagnostic Report
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Guided Wizard */}
      <ConnectComputerWizard
        isOpen={wizardOpen}
        onClose={() => setWizardOpen(false)}
        branches={branches}
        defaultBranchId={selectedBranch}
        releaseInfo={releaseInfo}
        onConnected={onRefresh}
        onAddDevice={onOpenAddDevice}
        onManageComputer={(b) => setDetailsBridgeId(b._id)}
        showToast={showToast}
      />

      {/* Computer Details Drawer */}
      <BridgeDetailsDrawer
        bridge={selectedBridge}
        devices={devices}
        onClose={() => setDetailsBridgeId(null)}
        onTroubleshoot={(b) => {
          setTroubleshootTarget(b);
          setTroubleshootOpen(true);
        }}
        onDownloadBundle={handleOpenBundle}
        onReplace={(b) => setConfirmAction({ type: 'replace', bridge: b })}
        onRotateKey={(b) => setConfirmAction({ type: 'rotate', bridge: b })}
        onRevoke={(b) => setConfirmAction({ type: 'revoke', bridge: b })}
        showToast={showToast}
      />

      {/* Troubleshooting Drawer */}
      <TroubleshootingDrawer
        isOpen={troubleshootOpen}
        onClose={() => setTroubleshootOpen(false)}
        bridges={scopedBridges}
        devices={devices}
        targetBridge={troubleshootTarget}
        releaseInfo={releaseInfo}
        failedDeletionsCount={failedDeletionsCount}
        onRefresh={onRefresh}
        onDownloadInstaller={handleDownloadInstaller}
        onOpenConnectWizard={() => setWizardOpen(true)}
        onOpenFailedDeletions={onOpenFailedDeletions}
        onViewBridge={(b) => setDetailsBridgeId(b._id)}
      />

      {/* Confirmation modal for sensitive actions */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {confirmAction.type === 'revoke'
                ? 'Revoke Computer Connection?'
                : confirmAction.type === 'rotate'
                  ? 'Rotate Security Key?'
                  : 'Replace Computer?'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {confirmAction.type === 'revoke'
                ? `Revoking "${confirmAction.bridge.bridgeName}" immediately disconnects it and invalidates its security key. Attendance history and registered devices are preserved.`
                : confirmAction.type === 'rotate'
                  ? `Rotating the security key for "${confirmAction.bridge.bridgeName}" immediately invalidates the old key. You will need to update GymOS Connect with the new key.`
                  : `This generates a single-use replacement pairing code for "${confirmAction.bridge.bridgeName}". All assigned biometric devices and enrollments will transfer automatically.`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={handleConfirmSecurityAction}
                className={`h-8 px-3.5 rounded-md text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
                  confirmAction.type === 'revoke'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)]'
                }`}
              >
                {busyAction ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Token Registration Modal */}
      {manualModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleManualRegister}
            className="w-full max-w-lg rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Manual Token Setup (Advanced)</h3>
              <button type="button" onClick={() => setManualModalOpen(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              For IT administrators using manual configuration files instead of the guided pairing code flow.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Branch</label>
                <select
                  value={manualForm.branchId}
                  onChange={(e) => setManualForm((f) => ({ ...f, branchId: e.target.value, assignedDeviceIds: [] }))}
                  className="w-full h-9 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-2.5 text-[var(--text-primary)]"
                >
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Computer Name</label>
                <input
                  required
                  value={manualForm.bridgeName}
                  onChange={(e) => setManualForm((f) => ({ ...f, bridgeName: e.target.value }))}
                  placeholder="e.g. Reception PC"
                  className="w-full h-9 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-2.5 text-[var(--text-primary)]"
                />
              </div>
            </div>
            <div className="text-xs">
              <label className="block text-[var(--text-secondary)] mb-1.5">Assign Devices (Optional)</label>
              <div className="flex flex-wrap gap-1.5">
                {branchDevicesForManual.length === 0 ? (
                  <span className="text-[11px] text-[var(--text-muted)]">No devices on this branch.</span>
                ) : (
                  branchDevicesForManual.map((d) => {
                    const checked = manualForm.assignedDeviceIds.includes(d._id);
                    return (
                      <button
                        key={d._id}
                        type="button"
                        onClick={() =>
                          setManualForm((f) => ({
                            ...f,
                            assignedDeviceIds: checked
                              ? f.assignedDeviceIds.filter((id) => id !== d._id)
                              : [...f.assignedDeviceIds, d._id],
                          }))
                        }
                        className={`px-2.5 py-1 rounded border text-[11px] cursor-pointer ${
                          checked
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {d.deviceName}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="h-8 px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyAction ? 'Creating...' : 'Create Token'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Setup Bundle Modal */}
      {bundleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Setup Bundle ({bundleModal.envFilename})
              </h3>
              <button
                type="button"
                onClick={() => setBundleModal(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] p-3.5 text-xs font-mono text-[var(--text-primary)] overflow-x-auto">
              {bundleModal.envContent}
            </pre>
            <ol className="list-decimal pl-5 space-y-1 text-xs text-[var(--text-secondary)]">
              {(bundleModal.installerSteps || []).map((s, idx) => (
                <li key={idx}>{s}</li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
