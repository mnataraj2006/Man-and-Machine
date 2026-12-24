import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Computer,
  Copy,
  Download,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  X,
} from 'lucide-react';
import biometricService from '../../services/biometricService.js';

const STEPS = [
  { key: 'info', label: 'Computer Info' },
  { key: 'download', label: 'Download & Install' },
  { key: 'pair', label: 'Secure Pairing' },
  { key: 'verify', label: 'Verify Connection' },
  { key: 'done', label: 'Setup Complete' },
];

function formatBytes(bytes) {
  if (!bytes || !Number.isFinite(bytes)) return 'Not available';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatCountdown(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export default function ConnectComputerWizard({
  isOpen,
  onClose,
  branches = [],
  defaultBranchId = '',
  releaseInfo = null,
  onConnected,
  onAddDevice,
  onManageComputer,
  showToast,
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [branchId, setBranchId] = useState('');
  const [computerName, setComputerName] = useState('');
  const [showAdvancedInstaller, setShowAdvancedInstaller] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [copiedSha, setCopiedSha] = useState(false);

  // Pairing state
  const [generatingCode, setGeneratingCode] = useState(false);
  const [pairingError, setPairingError] = useState('');
  const [pairingResult, setPairingResult] = useState(null);
  const [countdownSec, setCountdownSec] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);

  // Verification state
  const [verifying, setVerifying] = useState(false);
  const [verifiedBridge, setVerifiedBridge] = useState(null);
  const [verifyChecks, setVerifyChecks] = useState({
    registered: 'pending',
    authenticated: 'pending',
    connected: 'pending',
    heartbeat: 'pending',
    backend: 'pending',
    service: 'pending',
  });
  const [verifyError, setVerifyError] = useState('');
  const baselineBridgeIdsRef = useRef(new Set());

  // Initialize when opened
  useEffect(() => {
    if (!isOpen) return;
    setStepIndex(0);
    const initialBranch =
      defaultBranchId && defaultBranchId !== 'ALL'
        ? defaultBranchId
        : branches[0]?._id || '';
    setBranchId(initialBranch);
    setComputerName('');
    setShowAdvancedInstaller(false);
    setDownloadError('');
    setPairingError('');
    setPairingResult(null);
    setCountdownSec(0);
    setVerifiedBridge(null);
    setVerifyError('');
    setVerifyChecks({
      registered: 'pending',
      authenticated: 'pending',
      connected: 'pending',
      heartbeat: 'pending',
      backend: 'pending',
      service: 'pending',
    });
    biometricService
      .listBridges()
      .then((res) => {
        const ids = (res.bridges || []).filter((b) => b.status === 'ACTIVE').map((b) => String(b._id));
        baselineBridgeIdsRef.current = new Set(ids);
      })
      .catch(() => {
        baselineBridgeIdsRef.current = new Set();
      });
  }, [isOpen, defaultBranchId, branches]);

  // Countdown timer for pairing code
  useEffect(() => {
    if (!pairingResult?.pairingRecord?.expiresAt) {
      setCountdownSec(0);
      return undefined;
    }
    const tick = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(pairingResult.pairingRecord.expiresAt).getTime() - Date.now()) / 1000)
      );
      setCountdownSec(diff);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [pairingResult]);

  // Live verification polling on Step 4 (index 3)
  useEffect(() => {
    if (!isOpen || stepIndex !== 3) return undefined;
    let active = true;

    const checkConnection = async () => {
      if (!active) return;
      setVerifying(true);
      setVerifyError('');
      try {
        const res = await biometricService.listBridges({ branchId });
        if (!active) return;
        const bridges = res.bridges || [];
        const matched =
          bridges.find(
            (b) =>
              b.status === 'ACTIVE' &&
              !baselineBridgeIdsRef.current.has(String(b._id))
          ) ||
          (computerName.trim()
            ? bridges.find(
                (b) =>
                  b.status === 'ACTIVE' &&
                  String(b.bridgeName || '').toLowerCase() === computerName.trim().toLowerCase() &&
                  b.connected
              )
            : null);

        if (!matched) {
          setVerifyChecks({
            registered: 'waiting',
            authenticated: 'pending',
            connected: 'pending',
            heartbeat: 'pending',
            backend: 'pending',
            service: 'pending',
          });
          return;
        }

        const hasHeartbeat = Boolean(matched.lastHeartbeatAt);
        const isConnected = Boolean(matched.connected);
        const hasBackend = Boolean(matched.backendUrl);

        setVerifyChecks({
          registered: 'ok',
          authenticated: matched.status === 'ACTIVE' ? 'ok' : 'fail',
          connected: isConnected ? 'ok' : 'waiting',
          heartbeat: hasHeartbeat ? 'ok' : 'waiting',
          backend: hasBackend ? 'ok' : 'waiting',
          service: isConnected && hasHeartbeat ? 'ok' : 'waiting',
        });

        if (isConnected && hasHeartbeat) {
          setVerifiedBridge(matched);
          onConnected?.();
          setStepIndex(4);
        }
      } catch (err) {
        if (!active) return;
        setVerifyError(err?.message || 'Unable to check connection status right now.');
      } finally {
        if (active) setVerifying(false);
      }
    };

    checkConnection();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      checkConnection();
    }, 3000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isOpen, stepIndex, branchId, computerName, onConnected]);

  const selectedBranchObj = useMemo(
    () => branches.find((b) => String(b._id) === String(branchId)) || null,
    [branches, branchId]
  );

  if (!isOpen) return null;

  const handleDownloadInstaller = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      const targetUrl = releaseInfo?.downloadUrl || '/biometric/gymos-connect/download';
      await biometricService.downloadArtifact(
        targetUrl,
        releaseInfo?.installerFileName || 'GymOS-Connect-Setup.exe'
      );
      showToast?.('success', 'GymOS Connect installer download started.');
    } catch (err) {
      const msg = err?.message || 'Installer download failed. Please check release availability.';
      setDownloadError(msg);
      showToast?.('error', msg);
    } finally {
      setDownloading(false);
    }
  };

  const handleGenerateCode = async () => {
    if (!branchId) return;
    setGeneratingCode(true);
    setPairingError('');
    try {
      if (pairingResult?.pairingRecord?._id && countdownSec > 0) {
        await biometricService.cancelPairingCode(pairingResult.pairingRecord._id).catch(() => {});
      }
      const res = await biometricService.createPairingCode({
        branchId,
        label: computerName.trim() || `${selectedBranchObj?.city || selectedBranchObj?.name || 'Gym'} Reception PC`,
      });
      setPairingResult(res);
      showToast?.('success', 'Single-use pairing code generated (expires in 10 minutes).');
    } catch (err) {
      setPairingError(err?.message || 'Failed to generate pairing code.');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleCopy = async (text, setter) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      setTimeout(() => setter(false), 2000);
    } catch {}
  };

  const renderCheckRow = (label, status, hint) => (
    <div className="flex items-center justify-between gap-3 py-2 border-b border-[var(--border-secondary)] last:border-b-0">
      <div className="min-w-0">
        <div className="text-xs font-medium text-[var(--text-primary)]">{label}</div>
        {hint && status !== 'ok' && (
          <div className="text-[11px] text-[var(--text-muted)]">{hint}</div>
        )}
      </div>
      <div className="shrink-0">
        {status === 'ok' && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-500">
            <CheckCircle2 className="w-3.5 h-3.5" /> Verified
          </span>
        )}
        {status === 'waiting' && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-500">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Waiting
          </span>
        )}
        {status === 'fail' && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-500">
            <AlertTriangle className="w-3.5 h-3.5" /> Failed
          </span>
        )}
        {status === 'pending' && (
          <span className="text-xs text-[var(--text-muted)]">Pending</span>
        )}
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-computer-wizard-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-primary)]/25 flex items-center justify-center shrink-0">
              <Computer className="w-4 h-4 text-[var(--accent-primary)]" />
            </div>
            <div className="min-w-0">
              <h2 id="connect-computer-wizard-title" className="text-sm font-semibold text-[var(--text-primary)] truncate">
                Connect Reception Computer
              </h2>
              <p className="text-xs text-[var(--text-muted)] truncate">
                Guided setup for GymOS Connect desktop bridge
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wizard"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step indicator */}
        <div className="px-5 py-2.5 border-b border-[var(--border-secondary)] overflow-x-auto bg-[var(--bg-card)]">
          <ol className="flex items-center gap-2 min-w-max text-xs">
            {STEPS.map((step, idx) => {
              const active = idx === stepIndex;
              const done = idx < stepIndex;
              return (
                <li key={step.key} className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium ${
                      active
                        ? 'bg-[var(--accent-solid)] text-white'
                        : done
                          ? 'bg-emerald-500/10 text-emerald-500'
                          : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <span>{idx + 1}.</span>
                    <span>{step.label}</span>
                  </span>
                  {idx < STEPS.length - 1 && <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
                </li>
              );
            })}
          </ol>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {stepIndex === 0 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                <strong className="text-[var(--text-primary)] block mb-1">What does GymOS Connect do?</strong>
                GymOS Connect runs quietly on your gym&apos;s reception Windows PC. It receives live check-ins from your physical biometric machines over your local network and syncs them securely with GymOS—even if the internet temporarily disconnects.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="wizard-branch" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Branch <span className="text-rose-500">*</span>
                  </label>
                  <select
                    id="wizard-branch"
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full h-9 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  >
                    {branches.map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.name} {b.city ? `(${b.city})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="wizard-computer-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Computer Name <span className="text-[var(--text-muted)] font-normal">(optional)</span>
                  </label>
                  <input
                    id="wizard-computer-name"
                    type="text"
                    value={computerName}
                    onChange={(e) => setComputerName(e.target.value)}
                    placeholder="e.g. Reception Desk PC"
                    className="w-full h-9 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
              </div>
            </div>
          )}

          {stepIndex === 1 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      GymOS Connect Installer
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      Version {releaseInfo?.version || '2.0.9'} · {releaseInfo?.supportedOs || 'Windows 10 / 11 (64-bit)'} · {formatBytes(releaseInfo?.sizeBytes)}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${
                      releaseInfo?.signed
                        ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
                        : 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                    }`}
                  >
                    {releaseInfo?.signed ? (
                      <>
                        <ShieldCheck className="w-3 h-3" /> Digitally Signed
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-3 h-3" /> Unsigned Testing Build
                      </>
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={downloading || releaseInfo?.installerAvailable === false}
                    onClick={handleDownloadInstaller}
                    className="h-9 px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {downloading ? 'Downloading...' : 'Download Installer'}
                  </button>
                  {releaseInfo?.manualAvailable && (
                    <button
                      type="button"
                      onClick={() =>
                        biometricService
                          .downloadArtifact(releaseInfo.manualUrl, 'GymOS-Connect-User-Manual.pdf')
                          .catch((err) => showToast?.('error', err.message))
                      }
                      className="h-9 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" /> User Manual
                    </button>
                  )}
                </div>

                {downloadError && (
                  <p className="text-xs text-rose-500">{downloadError}</p>
                )}

                {releaseInfo && !releaseInfo.signed && (
                  <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs text-[var(--text-secondary)]">
                    <strong className="text-amber-500">Security notice:</strong> This installer is currently an unsigned internal build. Before running it on a reception computer, verify its SHA-256 checksum below against the official release published by your GymOS administrator. Do not run unverified copies from third-party sources.
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold text-[var(--text-primary)]">Installation Steps</h4>
                <ol className="list-decimal pl-5 space-y-1 text-xs text-[var(--text-secondary)]">
                  <li>Run the downloaded installer on your reception Windows computer as Administrator.</li>
                  <li>Allow the installer to register the background service and local network firewall rule.</li>
                  <li>Open <strong>GymOS Connect</strong> from the Start Menu or desktop shortcut when finished.</li>
                </ol>
              </div>

              <div className="border border-[var(--border-secondary)] rounded-md overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvancedInstaller((v) => !v)}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span>Advanced installer details (checksum &amp; metadata)</span>
                  {showAdvancedInstaller ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {showAdvancedInstaller && (
                  <div className="px-3 py-2.5 border-t border-[var(--border-secondary)] bg-[var(--bg-secondary)] space-y-2 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="text-[var(--text-muted)] block text-[11px]">Release Date</span>
                        <span className="text-[var(--text-primary)]">{releaseInfo?.releaseDate || 'Not available'}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block text-[11px]">Release Channel</span>
                        <span className="text-[var(--text-primary)]">
                          {releaseInfo?.signed ? 'Production (Signed)' : 'Internal Testing (Unsigned)'}
                        </span>
                      </div>
                    </div>
                    {releaseInfo?.sha256 && (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[var(--text-muted)] text-[11px]">SHA-256 Checksum</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(releaseInfo.sha256, setCopiedSha)}
                            className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                          >
                            {copiedSha ? 'Copied' : 'Copy checksum'}
                          </button>
                        </div>
                        <code className="block rounded bg-[var(--bg-card)] border border-[var(--border-secondary)] px-2 py-1.5 text-[11px] font-mono text-[var(--text-primary)] break-all">
                          {releaseInfo.sha256}
                        </code>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {stepIndex === 2 && (
            <div className="space-y-4">
              <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Generate a temporary, single-use pairing code for{' '}
                <strong className="text-[var(--text-primary)]">
                  {computerName.trim() || 'your reception computer'}
                </strong>{' '}
                on branch{' '}
                <strong className="text-[var(--text-primary)]">
                  {selectedBranchObj?.name || 'selected branch'}
                </strong>
                . Permanent security keys are never displayed here.
              </div>

              {!pairingResult ? (
                <button
                  type="button"
                  disabled={generatingCode || !branchId}
                  onClick={handleGenerateCode}
                  className="h-9 px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {generatingCode ? 'Generating...' : 'Generate Pairing Code'}
                </button>
              ) : (
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Single-Use Pairing Code
                    </span>
                    <span
                      className={`font-medium tabular-nums ${
                        countdownSec === 0
                          ? 'text-rose-500'
                          : countdownSec < 120
                            ? 'text-amber-500'
                            : 'text-emerald-500'
                      }`}
                    >
                      {countdownSec > 0 ? `Expires in ${formatCountdown(countdownSec)}` : 'Expired'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <code
                      className={`text-2xl font-mono font-bold tracking-widest ${
                        countdownSec === 0 ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {pairingResult.pairingCode}
                    </code>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={countdownSec === 0}
                        onClick={() => handleCopy(pairingResult.pairingCode, setCopiedCode)}
                        className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedCode ? 'Copied' : 'Copy Code'}
                      </button>
                      <button
                        type="button"
                        disabled={generatingCode}
                        onClick={handleGenerateCode}
                        className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${generatingCode ? 'animate-spin' : ''}`} />
                        {countdownSec === 0 ? 'Regenerate Code' : 'New Code'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {pairingError && <p className="text-xs text-rose-500">{pairingError}</p>}

              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3.5 space-y-1.5 text-xs text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)] block">Where to enter this code</strong>
                <ol className="list-decimal pl-5 space-y-1">
                  <li>Open the <strong>GymOS Connect</strong> desktop app on your reception PC.</li>
                  <li>On the <strong>Connect Workspace</strong> screen, paste the 8-character code above.</li>
                  <li>Click <strong>Pair Computer</strong> and wait a few seconds for confirmation, then click <strong>Verify Connection</strong> below.</li>
                </ol>
              </div>
            </div>
          )}

          {stepIndex === 3 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Checking computer connection...
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    We automatically poll GymOS to verify registration, authentication, and live heartbeat.
                  </p>
                </div>
                {verifying && <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)] shrink-0" />}
              </div>

              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-1">
                {renderCheckRow(
                  'Computer registration',
                  verifyChecks.registered,
                  'Enter the pairing code inside GymOS Connect on your PC.'
                )}
                {renderCheckRow(
                  'Successful authentication',
                  verifyChecks.authenticated,
                  'Confirm the pairing code has not expired.'
                )}
                {renderCheckRow(
                  'Bridge connection',
                  verifyChecks.connected,
                  'Ensure GymOS Connect is running and has internet access.'
                )}
                {renderCheckRow(
                  'Live heartbeat received',
                  verifyChecks.heartbeat,
                  'Heartbeats are sent every 60 seconds once paired.'
                )}
                {renderCheckRow(
                  'Backend connectivity',
                  verifyChecks.backend,
                  'Verify your gym network allows outbound HTTPS to GymOS.'
                )}
                {renderCheckRow(
                  'Bridge service availability',
                  verifyChecks.service,
                  'Check that the GymOS Connect Windows service is running.'
                )}
              </div>

              {verifyError && (
                <div className="rounded-md border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-500">
                  {verifyError}
                </div>
              )}

              <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)] block mb-1">Not connecting?</strong>
                <ul className="list-disc pl-4 space-y-1">
                  <li>Confirm you clicked <strong>Pair Computer</strong> inside GymOS Connect.</li>
                  <li>Verify the Windows PC is connected to the internet.</li>
                  <li>If the pairing code expired, go back and generate a fresh code.</li>
                </ul>
              </div>
            </div>
          )}

          {stepIndex === 4 && (
            <div className="space-y-4 py-2">
              <div className="flex flex-col items-center text-center gap-2">
                <div className="w-11 h-11 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                  <Wifi className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Computer Connected Successfully
                </h3>
                <p className="text-xs text-[var(--text-muted)] max-w-md">
                  Your reception PC is paired, authenticated, and actively sending heartbeats to GymOS.
                </p>
              </div>

              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] text-xs">
                <div className="p-3">
                  <span className="text-[11px] text-[var(--text-muted)] block">Computer</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {verifiedBridge?.bridgeName || computerName || 'Reception PC'}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-[11px] text-[var(--text-muted)] block">Branch</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {verifiedBridge?.branchId?.name || selectedBranchObj?.name || '—'}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-[11px] text-[var(--text-muted)] block">Status</span>
                  <span className="font-medium text-emerald-500">Connected</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                {onAddDevice && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onAddDevice();
                    }}
                    className="h-9 px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Biometric Device
                  </button>
                )}
                {verifiedBridge && onManageComputer && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onManageComputer(verifiedBridge);
                    }}
                    className="h-9 px-3.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    Manage Connected Computer
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-3.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                >
                  Finish Setup
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {stepIndex < 4 && (
          <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)]">
            <button
              type="button"
              onClick={() => (stepIndex === 0 ? onClose() : setStepIndex((i) => Math.max(0, i - 1)))}
              className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              {stepIndex === 0 ? 'Cancel' : 'Back'}
            </button>

            <div className="flex items-center gap-2">
              {stepIndex === 0 && (
                <button
                  type="button"
                  disabled={!branchId}
                  onClick={() => setStepIndex(1)}
                  className="h-8 px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  Continue
                </button>
              )}
              {stepIndex === 1 && (
                <button
                  type="button"
                  onClick={() => setStepIndex(2)}
                  className="h-8 px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
                >
                  I&apos;ve Installed It
                </button>
              )}
              {stepIndex === 2 && (
                <button
                  type="button"
                  disabled={!pairingResult || countdownSec === 0}
                  onClick={() => setStepIndex(3)}
                  className="h-8 px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  Verify Connection
                </button>
              )}
              {stepIndex === 3 && (
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                >
                  Continue in Background
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
