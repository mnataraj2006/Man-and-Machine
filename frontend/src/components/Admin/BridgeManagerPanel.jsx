import React, { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  Download,
  KeyRound,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import biometricService from '../../services/biometricService';

export default function BridgeManagerPanel({ branches = [], devices = [], showToast }) {
  const [bridges, setBridges] = useState([]);
  const [pairingCodes, setPairingCodes] = useState([]);
  const [releaseInfo, setReleaseInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const [oneTimeSecret, setOneTimeSecret] = useState('');
  const [generatedPairing, setGeneratedPairing] = useState(null);
  const [countdownSec, setCountdownSec] = useState(0);
  const [pairingBranchId, setPairingBranchId] = useState(branches[0]?._id || '');
  const [pairingLabel, setPairingLabel] = useState('');
  const [bundleModal, setBundleModal] = useState(null);

  const [form, setForm] = useState({
    branchId: branches[0]?._id || '',
    bridgeName: '',
    bridgePort: 8081,
    assignedDeviceIds: [],
  });

  const loadBridges = useCallback(async () => {
    setLoading(true);
    try {
      const [bridgesRes, codesRes, relRes] = await Promise.all([
        biometricService.listBridges(),
        biometricService.listPairingCodes().catch(() => ({ pairingCodes: [] })),
        biometricService.getGymOsConnectRelease().catch(() => ({ release: null })),
      ]);
      setBridges(bridgesRes.bridges || []);
      setPairingCodes(codesRes.pairingCodes || []);
      setReleaseInfo(relRes.release || null);
    } catch (err) {
      showToast?.('error', err.message || 'Failed to load ADMS bridges');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadBridges();
  }, [loadBridges]);

  useEffect(() => {
    if (!form.branchId && branches.length > 0) {
      setForm((f) => ({ ...f, branchId: branches[0]._id }));
    }
    if (!pairingBranchId && branches.length > 0) {
      setPairingBranchId(branches[0]._id);
    }
  }, [branches, form.branchId, pairingBranchId]);

  useEffect(() => {
    if (!generatedPairing?.pairingRecord?.expiresAt) {
      setCountdownSec(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(generatedPairing.pairingRecord.expiresAt).getTime() - Date.now()) / 1000));
      setCountdownSec(diff);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [generatedPairing]);

  const handleGeneratePairingCode = async (replaceBridgeId = null) => {
    try {
      const res = replaceBridgeId
        ? await biometricService.replaceBridge(replaceBridgeId, { label: pairingLabel || 'Replacement PC' })
        : await biometricService.createPairingCode({ branchId: pairingBranchId, label: pairingLabel });
      setGeneratedPairing(res);
      setPairingLabel('');
      showToast?.('success', 'Pairing code generated (expires in 10 minutes).');
      loadBridges();
    } catch (err) {
      showToast?.('error', err.message || 'Failed to generate pairing code');
    }
  };

  const handleCancelPairingCode = async (id) => {
    try {
      await biometricService.cancelPairingCode(id);
      if (generatedPairing?.pairingRecord?._id === id) setGeneratedPairing(null);
      showToast?.('success', 'Pairing code cancelled.');
      loadBridges();
    } catch (err) {
      showToast?.('error', err.message || 'Failed to cancel pairing code');
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    try {
      const res = await biometricService.registerBridge(form);
      setOneTimeSecret(res.bridgeCredential || '');
      setShowRegister(false);
      setForm({
        branchId: branches[0]?._id || '',
        bridgeName: '',
        bridgePort: 8081,
        assignedDeviceIds: [],
      });
      showToast?.('success', 'ADMS Bridge registered! Copy your one-time credential.');
      loadBridges();
    } catch (err) {
      showToast?.('error', err.message || 'Failed to register bridge');
    }
  };

  const handleRotate = async (id) => {
    try {
      const res = await biometricService.rotateBridgeCredential(id);
      setOneTimeSecret(res.bridgeCredential || '');
      showToast?.('success', 'Bridge credential rotated.');
      loadBridges();
    } catch (err) {
      showToast?.('error', err.message || 'Failed to rotate credential');
    }
  };

  const handleRevoke = async (id) => {
    try {
      await biometricService.revokeBridge(id);
      showToast?.('success', 'Bridge revoked.');
      loadBridges();
    } catch (err) {
      showToast?.('error', err.message || 'Failed to revoke bridge');
    }
  };

  const handleOpenBundle = async (id) => {
    try {
      const res = await biometricService.getBridgeInstallerBundle(id);
      setBundleModal(res);
    } catch (err) {
      showToast?.('error', err.message || 'Failed to generate installer bundle');
    }
  };

  const branchDevices = devices.filter(
    (d) => String(d.branchId?._id || d.branchId || '') === String(form.branchId || '')
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#F5F5F7]">GymOS Connect & Biometric Bridges</h2>
          <p className="text-xs text-[#9A9A9A]">
            Download GymOS Connect on your gym reception Windows PC and pair it securely using a 10-minute pairing code.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadBridges}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowRegister((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D]"
          >
            <Plus className="h-3.5 w-3.5" /> Manual Token
          </button>
        </div>
      </div>

      {/* GymOS Connect Installer & Pairing Workflow */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#2B2B2B] bg-[#141414] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">1. Download GymOS Connect</h3>
            {releaseInfo && (
              <span className="rounded-full border border-[#2A2A32] px-2.5 py-0.5 text-[11px] font-mono text-[#9A9A9A]">
                v{releaseInfo.version} • {releaseInfo.supportedOs}
              </span>
            )}
          </div>
          <p className="text-xs text-[#9A9A9A]">
            No Node.js, Command Prompt, or .env editing required. Install on your reception Windows 10/11 (64-bit) PC.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {releaseInfo?.installerAvailable ? (
              <button
                type="button"
                onClick={() =>
                  biometricService
                    .downloadArtifact(releaseInfo.downloadUrl, releaseInfo.installerFileName || 'GymOS-Connect-Setup.exe')
                    .catch((err) => showToast?.('error', err.message))
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#d63425]"
              >
                <Download className="h-4 w-4" /> Download GymOS-Connect-Setup.exe
              </button>
            ) : (
              <span className="text-xs text-amber-400">
                Installer package is not hosted on this server yet.
              </span>
            )}
            {releaseInfo?.manualAvailable && (
              <button
                type="button"
                onClick={() =>
                  biometricService
                    .downloadArtifact(releaseInfo.manualUrl, 'GymOS-Connect-User-Manual.pdf')
                    .catch((err) => showToast?.('error', err.message))
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D]"
              >
                User Manual (PDF)
              </button>
            )}
            {releaseInfo?.quickStartAvailable && (
              <button
                type="button"
                onClick={() =>
                  biometricService
                    .downloadArtifact(releaseInfo.quickStartUrl, 'GymOS-Connect-Quick-Start.pdf')
                    .catch((err) => showToast?.('error', err.message))
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D]"
              >
                Quick Start (PDF)
              </button>
            )}
            {releaseInfo?.sizeBytes > 0 && (
              <span className="text-[11px] text-[#9A9A9A]">
                {(releaseInfo.sizeBytes / (1024 * 1024)).toFixed(1)} MB
              </span>
            )}
          </div>
          {releaseInfo && !releaseInfo.signed && (
            <div className="text-[11px] text-amber-400">
              Internal Testing Release (Unsigned): Windows SmartScreen may show &quot;More info → Run anyway&quot;.
            </div>
          )}
          {releaseInfo?.sha256 && (
            <div className="text-[11px] font-mono text-[#777] break-all">
              SHA-256: {releaseInfo.sha256}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#2B2B2B] bg-[#141414] p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">2. Connect New Computer (Pairing Code)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] uppercase text-[#9A9A9A] mb-1">Branch</label>
              <select
                value={pairingBranchId}
                onChange={(e) => setPairingBranchId(e.target.value)}
                className="w-full rounded-xl border border-[#2A2A32] bg-[#0D0D0D] px-3 py-2 text-xs text-white"
              >
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] uppercase text-[#9A9A9A] mb-1">Computer Label (Optional)</label>
              <input
                type="text"
                value={pairingLabel}
                onChange={(e) => setPairingLabel(e.target.value)}
                placeholder="e.g. Reception PC"
                className="w-full rounded-xl border border-[#2A2A32] bg-[#0D0D0D] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleGeneratePairingCode(null)}
            disabled={!pairingBranchId}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#d63425] disabled:opacity-50"
          >
            <KeyRound className="h-3.5 w-3.5" /> Generate Pairing Code
          </button>

          {generatedPairing && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-emerald-400 font-bold uppercase">
                <span>Single-Use Pairing Code</span>
                <span>
                  {countdownSec > 0
                    ? `Expires in ${Math.floor(countdownSec / 60)}:${String(countdownSec % 60).padStart(2, '0')}`
                    : 'Expired'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <code className="text-lg font-mono font-bold tracking-widest text-white">
                  {generatedPairing.pairingCode}
                </code>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(generatedPairing.pairingCode);
                      showToast?.('success', 'Pairing code copied');
                    }}
                    className="rounded-lg border border-emerald-500/40 px-2.5 py-1 text-xs text-emerald-300"
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelPairingCode(generatedPairing.pairingRecord._id)}
                    className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-xs text-rose-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {oneTimeSecret && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-emerald-400">
              One-Time Bridge Credential (Copy Now — Never Shown Again)
            </span>
            <button
              type="button"
              onClick={() => setOneTimeSecret('')}
              className="text-xs text-[#9A9A9A] hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded-lg bg-[#0D0D0D] px-3 py-2 text-xs font-mono text-emerald-300 break-all">
              {oneTimeSecret}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(oneTimeSecret);
                showToast?.('success', 'Credential copied to clipboard');
              }}
              className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs text-emerald-300 hover:bg-emerald-500/20"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {showRegister && (
        <form
          onSubmit={handleRegister}
          className="rounded-2xl border border-[#2B2B2B] bg-[#141414] p-5 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Branch *</label>
              <select
                value={form.branchId}
                onChange={(e) => setForm((f) => ({ ...f, branchId: e.target.value, assignedDeviceIds: [] }))}
                className="w-full rounded-xl border border-[#2A2A32] bg-[#1C1C1C] px-3 py-2 text-sm text-white"
              >
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.name} ({b.city || b.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Bridge Name *</label>
              <input
                required
                value={form.bridgeName}
                onChange={(e) => setForm((f) => ({ ...f, bridgeName: e.target.value }))}
                placeholder="e.g. Reception PC Bridge"
                className="w-full rounded-xl border border-[#2A2A32] bg-[#1C1C1C] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Bridge Port</label>
              <input
                type="number"
                value={form.bridgePort}
                onChange={(e) => setForm((f) => ({ ...f, bridgePort: Number(e.target.value) || 8081 }))}
                className="w-full rounded-xl border border-[#2A2A32] bg-[#1C1C1C] px-3 py-2 text-sm font-mono text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs uppercase text-[#9A9A9A] mb-2">Assign Devices (Optional)</label>
            <div className="flex flex-wrap gap-2">
              {branchDevices.map((d) => {
                const checked = form.assignedDeviceIds.includes(d._id);
                return (
                  <button
                    key={d._id}
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        assignedDeviceIds: checked
                          ? f.assignedDeviceIds.filter((id) => id !== d._id)
                          : [...f.assignedDeviceIds, d._id],
                      }))
                    }
                    className={`rounded-lg border px-3 py-1.5 text-xs ${
                      checked
                        ? 'border-[#F24B3D] bg-[#D62E1F]/15 text-white'
                        : 'border-[#2A2A32] bg-[#1B1B1B] text-[#9A9A9A]'
                    }`}
                  >
                    {d.deviceName} ({d.serialNumber})
                  </button>
                );
              })}
              {branchDevices.length === 0 && (
                <span className="text-xs text-[#777]">No devices registered on this branch yet.</span>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRegister(false)}
              className="rounded-xl border border-[#2A2A32] px-4 py-2 text-xs text-[#9CA0A8]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white"
            >
              Create Bridge Credential
            </button>
          </div>
        </form>
      )}

      {/* Bridge List */}
      <div className="grid grid-cols-1 gap-4">
        {bridges.map((b) => (
          <div
            key={b._id}
            className="rounded-2xl border border-[#282828] bg-[#141414] p-5 flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-[#1E1E24] p-2.5 text-[#F24B3D]">
                  <Server className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">{b.bridgeName}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                        b.connectionStatus === 'BRIDGE_CONNECTED'
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : b.connectionStatus === 'REVOKED'
                            ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                            : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                      }`}
                    >
                      {b.connectionStatus}
                    </span>
                  </div>
                  <div className="text-xs text-[#8C8C8C] font-mono">
                    ID: {b.bridgeId} • Branch: {b.branchId?.name || '—'} • Key: {b.credentialPrefix}... • v{b.softwareVersion || '2.0.0'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenBundle(b._id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#343434] bg-[#1E1E1E] px-3 py-1.5 text-xs text-[#D0D0D0] hover:border-[#F24B3D]"
                >
                  <Download className="h-3.5 w-3.5" /> Setup Bundle
                </button>
                {b.status !== 'REVOKED' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleGeneratePairingCode(b._id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-300 hover:bg-sky-500/20"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Replace Computer
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotate(b._id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#343434] bg-[#1E1E1E] px-3 py-1.5 text-xs text-amber-300 hover:border-amber-400"
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Rotate Key
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRevoke(b._id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-400 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Revoke
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-[#1A1A1A] p-3">
                <span className="text-[#888] block uppercase text-[11px]">Last Heartbeat</span>
                <span className="font-mono text-[#E5E5E5]">
                  {b.lastHeartbeatAt ? new Date(b.lastHeartbeatAt).toLocaleString() : 'Never'}
                </span>
              </div>
              <div className="rounded-xl bg-[#1A1A1A] p-3">
                <span className="text-[#888] block uppercase text-[11px]">Assigned Devices</span>
                <span className="font-mono text-[#E5E5E5]">{(b.assignedDeviceIds || []).length}</span>
              </div>
              <div className="rounded-xl bg-[#1A1A1A] p-3">
                <span className="text-[#888] block uppercase text-[11px]">Pending / Failed Queue</span>
                <span className="font-mono text-[#E5E5E5]">
                  {b.queuePending || 0} / {b.queueFailed || 0}
                </span>
              </div>
              <div className="rounded-xl bg-[#1A1A1A] p-3">
                <span className="text-[#888] block uppercase text-[11px]">Port / Local IP</span>
                <span className="font-mono text-[#E5E5E5]">
                  {b.localIp || '0.0.0.0'}:{b.bridgePort || 8081}
                </span>
              </div>
            </div>

            {b.lastError && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                <ShieldAlert className="h-4 w-4 shrink-0" /> {b.lastError}
              </div>
            )}
          </div>
        ))}

        {bridges.length === 0 && !loading && (
          <div className="rounded-2xl border border-dashed border-[#2E2E2E] p-8 text-center text-xs text-[#888]">
            No ADMS bridges registered for this gym yet. Click &quot;Register Bridge&quot; to generate a secure installation credential.
          </div>
        )}
      </div>

      {bundleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#2B2B2B] bg-[#141414] p-6 space-y-4 text-white">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase">Bridge Windows Installer Bundle ({bundleModal.envFilename})</h3>
              <button
                type="button"
                onClick={() => setBundleModal(null)}
                className="text-xs text-[#9A9A9A] hover:text-white"
              >
                Close
              </button>
            </div>
            <pre className="rounded-xl bg-[#0B0B0B] p-4 text-xs font-mono text-emerald-300 overflow-x-auto">
              {bundleModal.envContent}
            </pre>
            <div className="space-y-1.5 text-xs text-[#CFCFCF]">
              {(bundleModal.installerSteps || []).map((s, idx) => (
                <div key={idx}>
                  {idx + 1}. {s}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
