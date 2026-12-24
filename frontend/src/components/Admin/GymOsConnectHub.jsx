import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Computer,
  Copy,
  Download,
  ExternalLink,
  FileText,
  HardDriveDownload,
  KeyRound,
  MoreVertical,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import biometricService from '../../services/biometricService.js';

function formatBytes(bytes) {
  if (!bytes || !Number.isFinite(bytes)) return 'Not available';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function formatTimestamp(ts) {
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
}

function deriveConnectionState({ scopedBridges, scopedPairingCodes, bridgeState, summary }) {
  const activeBridges = scopedBridges.filter((b) => b.status === 'ACTIVE');
  const revokedBridges = scopedBridges.filter((b) => b.status === 'REVOKED');
  const activePendingCodes = scopedPairingCodes.filter(
    (c) => c.status === 'PENDING' && new Date(c.expiresAt).getTime() > Date.now()
  );

  if (activeBridges.length === 0 && activePendingCodes.length > 0) {
    return {
      key: 'AWAITING_PAIRING',
      label: 'Awaiting pairing',
      tone: 'amber',
      primaryBridge: null,
      activePairingCode: activePendingCodes[0],
    };
  }

  if (activeBridges.length === 0 && revokedBridges.length > 0) {
    return {
      key: 'REVOKED',
      label: 'Unpaired / Revoked',
      tone: 'red',
      primaryBridge: revokedBridges[0],
      activePairingCode: null,
    };
  }

  if (activeBridges.length === 0) {
    return {
      key: 'NOT_CONFIGURED',
      label: 'Not configured',
      tone: 'neutral',
      primaryBridge: null,
      activePairingCode: null,
    };
  }

  const primary = activeBridges.find((b) => b.connected) || activeBridges[0];
  const anyHeartbeat = activeBridges.some((b) => Boolean(b.lastHeartbeatAt)) || Boolean(bridgeState?.lastBridgeHeartbeatAt);
  const anyConnected = activeBridges.some((b) => b.connected) || Boolean(bridgeState?.connected);

  if (!anyHeartbeat) {
    return {
      key: 'CONNECTING',
      label: 'Connecting',
      tone: 'amber',
      primaryBridge: primary,
      activePairingCode: activePendingCodes[0] || null,
    };
  }

  const pendingEvents = typeof bridgeState?.queuePending === 'number' ? bridgeState.queuePending : null;
  const failedEvents = typeof bridgeState?.queueFailed === 'number' ? bridgeState.queueFailed : null;

  if (anyConnected && ((pendingEvents !== null && pendingEvents > 0) || (summary?.syncing || 0) > 0)) {
    return {
      key: 'SYNCHRONIZING',
      label: 'Synchronizing',
      tone: 'amber',
      primaryBridge: primary,
      activePairingCode: null,
    };
  }

  if (anyConnected && failedEvents !== null && failedEvents > 0) {
    return {
      key: 'CONNECTION_UNSTABLE',
      label: 'Connection unstable',
      tone: 'amber',
      primaryBridge: primary,
      activePairingCode: null,
    };
  }

  if (!anyConnected) {
    return {
      key: 'DISCONNECTED',
      label: 'Disconnected',
      tone: 'red',
      primaryBridge: primary,
      activePairingCode: null,
    };
  }

  return {
    key: 'CONNECTED',
    label: 'Connected',
    tone: 'emerald',
    primaryBridge: primary,
    activePairingCode: null,
  };
}

export default function GymOsConnectHub({
  branches = [],
  selectedBranch = 'ALL',
  bridges = [],
  pairingCodes = [],
  bridgeState = null,
  releaseInfo = null,
  summary = null,
  devices = [],
  onOpenSetupWizard,
  onOpenDiagnostics,
  onRefresh,
  showToast,
}) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [releaseModalTab, setReleaseModalTab] = useState(null); // null | 'guide' | 'requirements' | 'notes'
  const [copiedSha, setCopiedSha] = useState(false);
  const [copiedPairingCode, setCopiedPairingCode] = useState(false);
  const [revealedPairingCode, setRevealedPairingCode] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [confirmUnpairBridge, setConfirmUnpairBridge] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const scopedBridges = useMemo(() => {
    if (!selectedBranch || selectedBranch === 'ALL') return bridges;
    return bridges.filter((b) => String(b.branchId?._id || b.branchId) === String(selectedBranch));
  }, [bridges, selectedBranch]);

  const scopedPairingCodes = useMemo(() => {
    if (!selectedBranch || selectedBranch === 'ALL') return pairingCodes;
    return pairingCodes.filter((c) => String(c.branchId?._id || c.branchId) === String(selectedBranch));
  }, [pairingCodes, selectedBranch]);

  const state = useMemo(
    () => deriveConnectionState({ scopedBridges, scopedPairingCodes, bridgeState, summary }),
    [scopedBridges, scopedPairingCodes, bridgeState, summary]
  );

  const activeBridges = useMemo(() => scopedBridges.filter((b) => b.status === 'ACTIVE'), [scopedBridges]);
  const installedVersion =
    state.primaryBridge?.softwareVersion ||
    state.primaryBridge?.installerVersion ||
    state.primaryBridge?.bridgeVersion ||
    state.primaryBridge?.appVersion ||
    null;
  const latestVersion = releaseInfo?.version || null;
  const updateAvailable = Boolean(installedVersion && latestVersion && installedVersion !== latestVersion);

  const multiBranchSummary = useMemo(() => {
    if (selectedBranch !== 'ALL' || branches.length <= 1) return null;
    const activeByBranch = new Map();
    for (const b of bridges.filter((x) => x.status === 'ACTIVE')) {
      const bid = String(b.branchId?._id || b.branchId);
      if (!activeByBranch.has(bid)) activeByBranch.set(bid, []);
      activeByBranch.get(bid).push(b);
    }
    const connectedCount = activeBridges.filter((b) => b.connected).length;
    const disconnectedCount = activeBridges.length - connectedCount;
    const branchesNeedingSetup = branches.filter((br) => !activeByBranch.has(String(br._id)));
    return {
      totalConfigured: activeBridges.length,
      connectedCount,
      disconnectedCount,
      branchesNeedingSetup,
    };
  }, [selectedBranch, branches, bridges, activeBridges]);

  const handleDownloadInstaller = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      const targetUrl = releaseInfo?.downloadUrl || '/biometric/gymos-connect/download';
      await biometricService.downloadArtifact(targetUrl, releaseInfo?.installerFileName || 'GymOS-Connect-Setup.exe');
      showToast?.('success', 'GymOS-Connect-Setup.exe download started.');
    } catch (err) {
      const msg = err?.message || 'Installer download failed. Please check release availability.';
      setDownloadError(msg);
      showToast?.('error', msg);
    } finally {
      setDownloading(false);
    }
  };

  const handleRegeneratePairing = async () => {
    const targetBranchId =
      state.activePairingCode?.branchId?._id ||
      state.activePairingCode?.branchId ||
      (selectedBranch !== 'ALL' ? selectedBranch : branches[0]?._id);
    if (!targetBranchId) return;
    setBusyAction(true);
    try {
      if (state.activePairingCode?._id) {
        await biometricService.cancelPairingCode(state.activePairingCode._id).catch(() => {});
      }
      const res = await biometricService.createPairingCode({ branchId: targetBranchId, label: 'Gym Reception PC' });
      setRevealedPairingCode(res?.pairingCode || '');
      showToast?.('success', res?.pairingCode ? `New pairing code generated: ${res.pairingCode}` : 'New pairing code generated.');
      await onRefresh?.();
    } catch (err) {
      showToast?.('error', err?.message || 'Failed to regenerate pairing code.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancelPairing = async () => {
    if (!state.activePairingCode?._id) return;
    setBusyAction(true);
    try {
      await biometricService.cancelPairingCode(state.activePairingCode._id);
      setRevealedPairingCode('');
      showToast?.('success', 'Pairing session cancelled.');
      await onRefresh?.();
    } catch (err) {
      showToast?.('error', err?.message || 'Failed to cancel pairing.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleReplaceComputer = async () => {
    if (!state.primaryBridge?._id) return;
    setBusyAction(true);
    try {
      const res = await biometricService.replaceBridge(state.primaryBridge._id, {
        label: `Replacement for ${state.primaryBridge.bridgeName || 'Reception PC'}`,
      });
      showToast?.(
        'success',
        `Replacement pairing code generated: ${res?.pairingCode || 'check Setup Wizard'}. Existing devices and enrollments are preserved.`
      );
      await onRefresh?.();
    } catch (err) {
      showToast?.('error', err?.message || 'Failed to initiate computer replacement.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRevokeBridge = async () => {
    if (!confirmUnpairBridge?._id) return;
    setBusyAction(true);
    try {
      await biometricService.revokeBridge(confirmUnpairBridge._id);
      showToast?.('success', `${confirmUnpairBridge.bridgeName || 'Computer'} unpaired and credentials revoked.`);
      setConfirmUnpairBridge(null);
      await onRefresh?.();
    } catch (err) {
      showToast?.('error', err?.message || 'Failed to unpair computer.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyText = async (val) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedSha(true);
      setTimeout(() => setCopiedSha(false), 2000);
    } catch {}
  };

  const statusPillClass =
    state.tone === 'emerald'
      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
      : state.tone === 'amber'
        ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
        : state.tone === 'red'
          ? 'bg-[#F03B2E]/10 text-[#FF6A5E] border-[#F03B2E]/30'
          : 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]';

  const queuePendingDisplay =
    typeof bridgeState?.queuePending === 'number' ? bridgeState.queuePending : 'Not available';
  const queueFailedDisplay =
    typeof bridgeState?.queueFailed === 'number' ? bridgeState.queueFailed : 'Not available';
  const assignedDevicesCount = state.primaryBridge
    ? devices.filter(
        (d) =>
          String(d.branchId?._id || d.branchId) ===
          String(state.primaryBridge.branchId?._id || state.primaryBridge.branchId)
      ).length
    : devices.length;

  return (
    <section
      aria-label="GymOS Connect"
      className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-2.5 space-y-2.5"
    >
      {/* Compact Horizontal Status Bar (collapsed by default) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-primary)]/25 flex items-center justify-center shrink-0">
            <Computer className="w-4 h-4 text-[var(--accent-primary)]" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">GymOS Connect</h2>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${statusPillClass}`}
              >
                {state.tone === 'emerald' ? (
                  <Wifi className="w-3 h-3" />
                ) : state.tone === 'red' ? (
                  <WifiOff className="w-3 h-3" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                {state.label}
              </span>
              {updateAvailable && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  <Sparkles className="w-3 h-3" /> v{latestVersion} available
                </span>
              )}
              {state.key === 'DISCONNECTED' && state.primaryBridge && (
                <span className="text-[11px] text-[#FF6A5E] font-medium">
                  · {state.primaryBridge.bridgeName || state.primaryBridge.computerName || 'Reception PC'} unreachable
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {state.primaryBridge
                ? `${state.primaryBridge.bridgeName || state.primaryBridge.computerName || 'Reception PC'} · ${state.primaryBridge.branchId?.city || state.primaryBridge.branchId?.name || 'All Branches'} · ${installedVersion ? `v${installedVersion}` : 'Version pending'}${state.primaryBridge.lastHeartbeatAt || bridgeState?.lastBridgeHeartbeatAt ? ` · Last connected ${formatTimestamp(state.primaryBridge.lastHeartbeatAt || bridgeState?.lastBridgeHeartbeatAt)}` : ''}`
                : multiBranchSummary
                  ? `${multiBranchSummary.totalConfigured} configured · ${multiBranchSummary.connectedCount} connected${multiBranchSummary.branchesNeedingSetup.length > 0 ? ` · Setup needed: ${multiBranchSummary.branchesNeedingSetup.map((b) => b.city || b.name).join(', ')}` : ''}`
                  : 'Connect your reception PC to enable automated attendance and device sync.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {state.key === 'NOT_CONFIGURED' || state.key === 'REVOKED' ? (
            <>
              <button
                type="button"
                onClick={onOpenSetupWizard}
                className="h-[34px] px-3 rounded-[4px] bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Set Up Connect</span>
              </button>
              <button
                type="button"
                disabled={downloading || releaseInfo?.installerAvailable === false}
                onClick={handleDownloadInstaller}
                className="h-[34px] px-3 rounded-[4px] border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloading ? 'Downloading...' : 'Download'}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={downloading || releaseInfo?.installerAvailable === false}
                onClick={handleDownloadInstaller}
                className="h-[34px] px-3 rounded-[4px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{updateAvailable ? `Update v${latestVersion}` : 'Download'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenDiagnostics}
                className="h-[34px] px-3 rounded-[4px] border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-medium cursor-pointer"
              >
                Troubleshoot
              </button>
            </>
          )}

          <button
            type="button"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((v) => !v)}
            className="h-[34px] px-2.5 rounded-[4px] border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{detailsOpen ? 'Hide Details' : 'View Details'}</span>
            {detailsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <div className="relative">
            <button
              type="button"
              aria-label="GymOS Connect actions"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((v) => !v)}
              className="w-[34px] h-[34px] flex items-center justify-center rounded-[4px] border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 z-30 w-52 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] shadow-lg py-1 overflow-hidden"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setMenuOpen(false); setReleaseModalTab('guide'); }}
                  className="w-full min-h-[34px] px-3 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Installation Guide
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setMenuOpen(false); setReleaseModalTab('requirements'); }}
                  className="w-full min-h-[34px] px-3 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  System Requirements
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setMenuOpen(false); setReleaseModalTab('notes'); }}
                  className="w-full min-h-[34px] px-3 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Release Notes
                </button>
                {state.primaryBridge && state.key !== 'REVOKED' && (
                  <>
                    <div className="my-1 border-t border-[var(--border-secondary)]" />
                    <button
                      type="button"
                      role="menuitem"
                      disabled={busyAction}
                      onClick={() => { setMenuOpen(false); handleReplaceComputer(); }}
                      className="w-full min-h-[34px] px-3 py-1.5 flex items-center gap-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      Replace Computer
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={busyAction}
                      onClick={() => { setMenuOpen(false); setConfirmUnpairBridge(state.primaryBridge); }}
                      className="w-full min-h-[34px] px-3 py-1.5 flex items-center gap-2 text-left text-xs font-semibold text-[#FF493B] hover:bg-[var(--accent-soft)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[#FF493B]" />
                      Unpair Computer
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Download / Release Error Notice */}
      {downloadError && (
        <div className="rounded-lg border border-[#F03B2E]/30 bg-[#F03B2E]/10 px-3.5 py-2.5 text-xs text-[#FF6A5E] flex items-center justify-between gap-2">
          <span>{downloadError}</span>
          <button type="button" onClick={() => setDownloadError('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* State-Specific Details */}
      {state.key === 'AWAITING_PAIRING' && state.activePairingCode && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-amber-300">
              Pairing code active — enter this code in the GymOS Connect desktop app
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {(() => {
                const visibleCode =
                  state.activePairingCode.pairingCode ||
                  revealedPairingCode ||
                  state.activePairingCode.codeHint ||
                  'Active••••••••';
                const canCopy = Boolean(state.activePairingCode.pairingCode || revealedPairingCode);
                return (
                  <>
                    <code className="px-2.5 py-1 rounded bg-[#111114] border border-amber-500/30 text-sm font-mono font-bold tracking-wider text-[#F5F5F7]">
                      {visibleCode}
                    </code>
                    {canCopy && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(visibleCode);
                            setCopiedPairingCode(true);
                            setTimeout(() => setCopiedPairingCode(false), 2000);
                          } catch {}
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs font-medium cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedPairingCode ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                  </>
                );
              })()}
              <span className="text-xs text-[#9CA0A8]">
                Expires: {formatTimestamp(state.activePairingCode.expiresAt)}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={handleRegeneratePairing}
              className="px-3 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs font-medium cursor-pointer"
            >
              Regenerate Code
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleCancelPairing}
              className="px-3 py-1.5 rounded-lg border border-[#2A2A32] bg-[#1E1E24] text-[#9CA0A8] text-xs font-medium cursor-pointer"
            >
              Cancel Pairing
            </button>
          </div>
        </div>
      )}

      {state.key === 'REVOKED' && (
        <div className="rounded-lg border border-[#F03B2E]/30 bg-[#F03B2E]/5 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[#FF6A5E]">
              This computer&apos;s authorization has been revoked
            </p>
            <p className="text-xs text-[#9CA0A8]">
              Revoked credentials cannot communicate with GymOS. Pair a computer via Set Up GymOS Connect to resume automated sync.
            </p>
          </div>
        </div>
      )}

      {/* Expandable Technical Details (collapsed by default) */}
      {detailsOpen && (
        <div className="pt-2.5 border-t border-[var(--border-secondary)] space-y-2.5">
          {state.primaryBridge && (
            <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 text-xs">
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Computer</span>
                <span className="font-medium text-[var(--text-primary)] block">
                  {state.primaryBridge.bridgeName || state.primaryBridge.computerName || 'Reception PC'}
                </span>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Branch</span>
                <span className="font-medium text-[var(--text-primary)] block">
                  {state.primaryBridge.branchId?.city || state.primaryBridge.branchId?.name || 'All Branches'}
                </span>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Installed version</span>
                <span className="font-medium text-[var(--text-primary)] block">
                  {installedVersion ? `v${installedVersion}` : 'Not reported yet'}
                </span>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Last heartbeat</span>
                <span className="font-medium text-[var(--text-primary)] block">
                  {formatTimestamp(state.primaryBridge.lastHeartbeatAt || bridgeState?.lastBridgeHeartbeatAt)}
                </span>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Assigned devices</span>
                <span className="font-medium text-[var(--text-primary)] tabular-nums block">{assignedDevicesCount}</span>
              </div>
              <div className="px-3 py-2">
                <span className="text-[11px] text-[var(--text-muted)] block">Queue (Pending / Failed)</span>
                <span className="font-medium text-[var(--text-primary)] tabular-nums block">
                  {queuePendingDisplay} / {queueFailedDisplay}
                </span>
              </div>
            </div>
          )}

          {multiBranchSummary && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
              <span>
                Configured connections: <strong className="text-[var(--text-primary)]">{multiBranchSummary.totalConfigured}</strong>
              </span>
              <span className="text-emerald-500">
                Connected: <strong>{multiBranchSummary.connectedCount}</strong>
              </span>
              <span>
                Disconnected: <strong className="text-[var(--text-primary)]">{multiBranchSummary.disconnectedCount}</strong>
              </span>
              {multiBranchSummary.branchesNeedingSetup.length > 0 && (
                <span className="text-amber-500">
                  Branches needing setup:{' '}
                  <strong>{multiBranchSummary.branchesNeedingSetup.map((b) => b.city || b.name).join(', ')}</strong>
                </span>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                Latest release: <strong className="text-[var(--text-primary)]">v{releaseInfo?.version || '2.0.0'}</strong>
              </span>
              <span>Size: {formatBytes(releaseInfo?.sizeBytes)}</span>
              <span>Released: {releaseInfo?.releaseDate || 'Not available'}</span>
              <span>OS: {releaseInfo?.supportedOs || 'Windows 10 / 11 (64-bit)'}</span>
              <span>
                Signature:{' '}
                {releaseInfo?.signed ? (
                  <span className="text-emerald-500">Digitally signed</span>
                ) : (
                  <span>Unsigned internal build</span>
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setReleaseModalTab('guide')}
                className="text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] underline cursor-pointer"
              >
                Installation Guide
              </button>
              <button
                type="button"
                onClick={() => setReleaseModalTab('requirements')}
                className="text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] underline cursor-pointer"
              >
                System Requirements
              </button>
              <button
                type="button"
                onClick={() => setReleaseModalTab('notes')}
                className="text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] underline cursor-pointer"
              >
                Release Notes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Release Details / Guide Modal */}
      {releaseModalTab && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-4 text-sm text-[#F5F5F7]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {releaseModalTab === 'guide'
                  ? 'GymOS Connect Installation Guide'
                  : releaseModalTab === 'requirements'
                    ? 'System Requirements'
                    : `GymOS Connect v${releaseInfo?.version || '2.0.1'} Release Notes`}
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setReleaseModalTab(null)}
                className="p-1 rounded hover:bg-[#2A2A32] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {releaseModalTab === 'guide' && (
              <div className="space-y-3 text-xs text-[#9CA0A8]">
                <ol className="list-decimal pl-5 space-y-1.5 text-[#F5F5F7]">
                  <li>Download <code className="font-mono">GymOS-Connect-Setup.exe</code> to your reception Windows PC.</li>
                  <li>Run the installer as Administrator to register the local bridge service and firewall rule.</li>
                  <li>Launch GymOS Connect and enter an 8-character pairing code from the Setup Guide.</li>
                  <li>Verify heartbeat status turns Connected, then register your biometric device(s).</li>
                </ol>
                {releaseInfo?.manualAvailable && (
                  <button
                    type="button"
                    onClick={() =>
                      biometricService.downloadArtifact('/biometric/gymos-connect/manual', 'GymOS-Connect-User-Manual.pdf')
                    }
                    className="px-3 py-1.5 rounded-lg border border-[#2A2A32] bg-[#1E1E24] text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" /> Download Full User Manual (PDF)
                  </button>
                )}
              </div>
            )}

            {releaseModalTab === 'requirements' && (
              <ul className="list-disc pl-5 space-y-1.5 text-xs text-[#F5F5F7]">
                {(releaseInfo?.prerequisites || [
                  'Windows 10 or Windows 11 (64-bit)',
                  'Administrator privileges during installation',
                  'Local LAN connection to biometric terminal(s)',
                  'Active GymOS Biometric Integration subscription',
                ]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            )}

            {releaseModalTab === 'notes' && (
              <div className="space-y-3 text-xs">
                <ul className="list-disc pl-5 space-y-1.5 text-[#F5F5F7]">
                  {(releaseInfo?.releaseNotes || []).map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
                {releaseInfo?.sha256 && (
                  <div className="rounded-lg border border-[#24242C] bg-[#111114] p-2.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-[#9CA0A8]">SHA-256 Checksum</span>
                      <button
                        type="button"
                        onClick={() => handleCopyText(releaseInfo.sha256)}
                        className="text-[11px] text-[#F03B2E] underline cursor-pointer"
                      >
                        {copiedSha ? 'Copied' : 'Copy SHA-256'}
                      </button>
                    </div>
                    <code className="text-[11px] font-mono break-all text-[#F5F5F7] block">{releaseInfo.sha256}</code>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Unpair Confirmation Modal */}
      {confirmUnpairBridge && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-4">
            <h3 className="text-base font-semibold text-[#F5F5F7]">Unpair Computer?</h3>
            <p className="text-xs text-[#9CA0A8]">
              Revoking <strong>{confirmUnpairBridge.bridgeName || 'Reception Computer'}</strong> immediately invalidates its credentials. Attendance history, member mappings, and registered devices remain preserved.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmUnpairBridge(null)}
                className="px-3.5 py-2 rounded-lg border border-[#2A2A32] bg-[#1E1E24] text-xs font-medium text-[#F5F5F7] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={handleRevokeBridge}
                className="px-3.5 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-xs font-medium text-white cursor-pointer"
              >
                {busyAction ? 'Unpairing...' : 'Confirm Unpair'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
