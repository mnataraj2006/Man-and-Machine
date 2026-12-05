import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  Copy,
  RefreshCw,
  Download,
  KeyRound,
  LogIn,
  LogOut,
  ChevronDown,
  ChevronUp,
  Wifi,
  WifiOff,
  ShieldCheck,
} from 'lucide-react';
import biometricService from '../../services/biometricService.js';

function formatTimeAgo(dateInput) {
  if (!dateInput) return 'Never';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return 'Never';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function getCheckBadge(status) {
  switch (status) {
    case 'PASSED':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'WARNING':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'FAILED':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'PENDING':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    default:
      return 'bg-gray-100 text-gray-700 border-gray-200';
  }
}

export default function BiometricDeviceSetupWizard({
  isOpen,
  onClose,
  onSuccess = null,
  onOpenDoorAccess = null,
  onNavigate = null,
  onNavigateTab = null,
  initialBranchId = '',
}) {
  const WIZARD_DRAFT_KEY = 'gymos_biometric_wizard_draft';
  const loadSavedWizardDraft = () => {
    try {
      const raw = window.sessionStorage.getItem(WIZARD_DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const modalRef = useRef(null);
  const [step, setStep] = useState(() => loadSavedWizardDraft()?.step || 1); // 1 | 2 | 3
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [setupContext, setSetupContext] = useState(null);
  const [branchId, setBranchId] = useState(initialBranchId || '');
  const [selectedBridgeId, setSelectedBridgeId] = useState('');

  // Pairing helper state when no bridge exists
  const [pairingCodeInfo, setPairingCodeInfo] = useState(null);
  const [generatingCode, setGeneratingCode] = useState(false);

  // Step 2 state
  const [deviceName, setDeviceName] = useState('');
  const [devicePurpose, setDevicePurpose] = useState('CHECK_IN');
  const [connectionMode, setConnectionMode] = useState('ASSISTED'); // 'ASSISTED' | 'MANUAL'
  const [pendingDevices, setPendingDevices] = useState([]);
  const [selectedPendingId, setSelectedPendingId] = useState('');
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null);
  const [refreshingDetection, setRefreshingDetection] = useState(false);
  const [copiedField, setCopiedField] = useState('');

  // Manual & Advanced fields
  const [manualSerial, setManualSerial] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [firmwareVersion, setFirmwareVersion] = useState('');
  const [hardwareDeviceId, setHardwareDeviceId] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [localIp, setLocalIp] = useState('');
  const [communicationProtocol, setCommunicationProtocol] = useState('ADMS');

  // Step 3 state
  const [submitting, setSubmitting] = useState(false);
  const [registeredDevice, setRegisteredDevice] = useState(null);
  const [verification, setVerification] = useState(null);
  const [verifying, setVerifying] = useState(false);

  const loadContext = async (targetBranch = branchId) => {
    setLoading(true);
    setError('');
    try {
      const res = await biometricService.getSetupContext(targetBranch || '');
      setSetupContext(res);
      const resolvedBranch = res.selectedBranchId || '';
      setBranchId(resolvedBranch);
      setPendingDevices(res.pendingDevices || []);
      setLastRefreshedAt(new Date());
      if (res.bridges?.length === 1) {
        setSelectedBridgeId(String(res.bridges[0]._id));
      } else if (res.bridges?.length > 1) {
        const stillExists = res.bridges.some((b) => String(b._id) === String(selectedBridgeId));
        if (!stillExists) setSelectedBridgeId(String(res.bridges[0]._id));
      } else {
        setSelectedBridgeId('');
      }
    } catch (err) {
      setError(err.message || 'Failed to load biometric setup context.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    try {
      window.sessionStorage.setItem(
        WIZARD_DRAFT_KEY,
        JSON.stringify({ step, branchId, deviceName, devicePurpose, manualSerial })
      );
    } catch {}
  }, [isOpen, step, branchId, deviceName, devicePurpose, manualSerial]);

  useEffect(() => {
    if (!isOpen) return;
    const saved = loadSavedWizardDraft();
    setStep(saved?.step && saved.step <= 2 ? saved.step : 1);
    setError('');
    setPairingCodeInfo(null);
    setDeviceName(saved?.deviceName || '');
    setDevicePurpose(saved?.devicePurpose || 'CHECK_IN');
    setConnectionMode('ASSISTED');
    setSelectedPendingId('');
    setManualSerial(saved?.manualSerial || '');
    setShowAdvanced(false);
    setManufacturer('');
    setModel('');
    setFirmwareVersion('');
    setHardwareDeviceId('');
    setMacAddress('');
    setLocalIp('');
    setRegisteredDevice(null);
    setVerification(null);
    loadContext(initialBranchId || '');
  }, [isOpen, initialBranchId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  const refreshDetection = async () => {
    if (!branchId) return;
    setRefreshingDetection(true);
    try {
      const res = await biometricService.getPendingDevices({
        branchId,
        ...(selectedBridgeId ? { bridgeId: selectedBridgeId } : {}),
      });
      const list = res.pendingDevices || [];
      setPendingDevices(list);
      setLastRefreshedAt(new Date());
      if (list.length === 1 && !selectedPendingId) {
        setSelectedPendingId(String(list[0]._id));
      }
    } catch {
      // Non-fatal refresh error
    } finally {
      setRefreshingDetection(false);
    }
  };

  // Auto-poll pending devices while waiting in Step 2 assisted mode
  useEffect(() => {
    if (!isOpen || step !== 2 || connectionMode !== 'ASSISTED') return;
    const interval = setInterval(refreshDetection, 5000);
    return () => clearInterval(interval);
  }, [isOpen, step, connectionMode, branchId, selectedBridgeId]);

  if (!isOpen) return null;

  const selectedBranchObj = setupContext?.branches?.find((b) => String(b._id) === String(branchId)) || null;
  const selectedBridgeObj = setupContext?.bridges?.find((b) => String(b._id) === String(selectedBridgeId)) || null;
  const capacity = setupContext?.capacity;

  const handleCopy = (label, value) => {
    if (!value) return;
    navigator.clipboard?.writeText(String(value));
    setCopiedField(label);
    setTimeout(() => setCopiedField(''), 2000);
  };

  const handleGeneratePairingCode = async () => {
    if (!branchId) return;
    setGeneratingCode(true);
    setError('');
    try {
      const res = await biometricService.createPairingCode({
        branchId,
        bridgeName: `${selectedBranchObj?.city || selectedBranchObj?.name || 'Gym'} PC`,
      });
      setPairingCodeInfo(res.pairingCode || res);
    } catch (err) {
      setError(err.message || 'Failed to generate pairing code.');
    } finally {
      setGeneratingCode(false);
    }
  };

  const runVerification = async (deviceId) => {
    setVerifying(true);
    try {
      const res = await biometricService.verifyDeviceSetup(deviceId);
      setVerification(res);
    } catch (err) {
      setError(err.message || 'Verification check failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

    if (!deviceName.trim()) {
      setError('Please enter a device name (for example, Main entrance).');
      return;
    }

    if (connectionMode === 'ASSISTED' && !selectedPendingId) {
      setError('Waiting for a compatible device to be detected, or switch to manual registration.');
      return;
    }

    if (connectionMode === 'MANUAL' && !manualSerial.trim()) {
      setError('Please enter the device serial number.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        branchId,
        bridgeId: selectedBridgeId || null,
        pendingDeviceId: connectionMode === 'ASSISTED' ? selectedPendingId : null,
        deviceName: deviceName.trim(),
        devicePurpose,
        serialNumber: connectionMode === 'MANUAL' ? manualSerial.trim().toUpperCase() : undefined,
        manufacturer: manufacturer.trim(),
        model: model.trim(),
        firmwareVersion: firmwareVersion.trim(),
        deviceId: hardwareDeviceId ? Number(hardwareDeviceId) : undefined,
        macAddress: macAddress.trim(),
        localIp: localIp.trim(),
        communicationProtocol,
        registrationSource: connectionMode === 'ASSISTED' ? 'ASSISTED_WIZARD' : 'MANUAL_FALLBACK',
      };

      const res = await biometricService.registerDeviceAssisted(payload);
      setRegisteredDevice(res.device);
      setStep(3);
      if (typeof onSuccess === 'function') onSuccess(res.device);
      if (res.device?._id) {
        await runVerification(res.device._id);
      }
    } catch (err) {
      setError(err.message || 'Failed to register biometric device.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="biometric-wizard-title"
    >
      <div
        ref={modalRef}
        className="bg-white text-[#141418] border border-[#E2E4E9] rounded-lg shadow-xl w-full max-w-3xl max-h-[94vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-[#E2E4E9] bg-[#FAFAFB] shrink-0">
          <div>
            <h2 id="biometric-wizard-title" className="text-base sm:text-lg font-semibold text-[#141418]">
              Connect a biometric device
            </h2>
            <p className="text-xs text-[#52525E] mt-0.5">
              Connect your gym&apos;s attendance or access-control machine using GymOS Connect.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close setup wizard"
            className="p-1.5 rounded-md text-[#52525E] hover:text-[#141418] hover:bg-[#EAECEF] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-[#E2E4E9] bg-white grid grid-cols-3 gap-2 text-xs shrink-0">
          {[
            { num: 1, label: 'Select branch & bridge' },
            { num: 2, label: 'Connect & identify' },
            { num: 3, label: 'Verify & finish' },
          ].map((s) => (
            <div
              key={s.num}
              className={`flex items-center gap-2 py-1 px-2 rounded-md ${
                step === s.num
                  ? 'bg-[#D62E1F]/5 text-[#D62E1F] font-semibold'
                  : step > s.num
                  ? 'text-emerald-700 font-medium'
                  : 'text-[#52525E]'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] border shrink-0 ${
                  step === s.num
                    ? 'border-[#D62E1F] bg-[#D62E1F] text-white'
                    : step > s.num
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-[#D1D5DB] text-[#52525E]'
                }`}
              >
                {s.num}
              </span>
              <span className="truncate">{s.label}</span>
            </div>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#F8F9FA] space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-sm text-[#52525E]">Loading branches and GymOS Connect status...</div>
          ) : step === 1 ? (
            /* STEP 1 */
            <div className="space-y-4">
              {capacity && (
                <div className="bg-white border border-[#E2E4E9] rounded-md p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-medium text-[#141418]">Subscription device capacity: </span>
                    <span className="text-[#52525E]">
                      {capacity.used} registered
                      {capacity.unlimited ? ' (Unlimited plan)' : ` of ${capacity.limit} allowed (${capacity.remaining} remaining)`}
                    </span>
                  </div>
                  {capacity.limitReached && onNavigate && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate('/admin/subscription-billing');
                      }}
                      className="text-xs font-semibold text-[#D62E1F] hover:underline cursor-pointer"
                    >
                      Upgrade subscription plan
                    </button>
                  )}
                </div>
              )}

              {capacity?.limitReached ? (
                <div className="p-4 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 space-y-2">
                  <p className="font-semibold">Biometric device limit reached</p>
                  <p>
                    Your current subscription allows {capacity.limit} active biometric device(s). Upgrade your plan or
                    deactivate an unused device before registering another machine.
                  </p>
                </div>
              ) : (
                <>
                  {/* Branch Selection */}
                  <div className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-2">
                    <label htmlFor="wizard-branch-select" className="block text-xs font-semibold text-[#141418]">
                      Branch
                    </label>
                    {setupContext?.branches?.length === 0 ? (
                      <p className="text-xs text-red-700">No active branches found. Create a gym branch first.</p>
                    ) : (
                      <select
                        id="wizard-branch-select"
                        value={branchId}
                        onChange={(e) => {
                          setBranchId(e.target.value);
                          loadContext(e.target.value);
                        }}
                        className="w-full h-10 px-3 rounded-md border border-[#D1D5DB] bg-white text-sm text-[#141418]"
                      >
                        {setupContext?.branches?.map((b) => (
                          <option key={b._id} value={b._id}>
                            {b.name} ({b.city})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* GymOS Connect Installations */}
                  <div className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#141418]">GymOS Connect installation</h3>
                      <button
                        type="button"
                        onClick={() => loadContext(branchId)}
                        className="text-xs font-medium text-[#52525E] hover:text-[#141418] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Refresh status
                      </button>
                    </div>

                    {!setupContext?.bridges?.length ? (
                      <div className="p-4 rounded-md bg-[#FAFAFB] border border-[#E2E4E9] space-y-3">
                        <div>
                          <h4 className="text-sm font-semibold text-[#141418]">Set up GymOS Connect first</h4>
                          <p className="text-xs text-[#52525E] mt-1">
                            Install and pair GymOS Connect on your reception Windows computer on the same local network as your biometric machine.
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              biometricService.downloadArtifact('/biometric/gymos-connect/download', 'GymOS-Connect-Setup.exe')
                            }
                            className="h-9 px-3 rounded-md bg-[#D62E1F] hover:bg-[#B82518] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download GymOS Connect
                          </button>
                          <button
                            type="button"
                            onClick={handleGeneratePairingCode}
                            disabled={generatingCode}
                            className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            {generatingCode ? 'Generating...' : 'Generate pairing code'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              biometricService.downloadArtifact('/biometric/gymos-connect/manual', 'GymOS-Connect-User-Manual.pdf')
                            }
                            className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] cursor-pointer"
                          >
                            View user manual
                          </button>
                        </div>

                        {pairingCodeInfo && (
                          <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs space-y-1">
                            <span className="font-semibold text-emerald-800 block">Pairing code generated:</span>
                            <div className="flex items-center gap-2">
                              <code className="text-sm font-mono font-bold text-[#141418] bg-white px-2 py-1 rounded border border-emerald-200">
                                {pairingCodeInfo.code || pairingCodeInfo.pairingCode}
                              </code>
                              <button
                                type="button"
                                onClick={() => handleCopy('pairing', pairingCodeInfo.code || pairingCodeInfo.pairingCode)}
                                className="text-xs font-medium text-emerald-800 underline cursor-pointer"
                              >
                                {copiedField === 'pairing' ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {(setupContext?.bridges || []).map((b) => (
                          <label
                            key={b._id}
                            className={`flex items-start justify-between gap-3 p-3 rounded-md border cursor-pointer ${
                              String(selectedBridgeId) === String(b._id)
                                ? 'border-[#D62E1F] bg-[#D62E1F]/5'
                                : 'border-[#E2E4E9] bg-white hover:bg-[#FAFAFB]'
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <input
                                type="radio"
                                name="bridgeSelect"
                                checked={String(selectedBridgeId) === String(b._id)}
                                onChange={() => setSelectedBridgeId(String(b._id))}
                                className="mt-1 accent-[#D62E1F]"
                              />
                              <div className="text-xs space-y-0.5">
                                <div className="font-semibold text-[#141418]">{b.hostName || b.bridgeName}</div>
                                <div className="text-[#52525E]">
                                  LAN IP: {b.localIp || 'Not reported'} · Port: {b.bridgePort || 8081} · Version: {b.softwareVersion || '—'}
                                </div>
                                <div className="text-[#52525E]">
                                  Last heartbeat: {formatTimeAgo(b.lastHeartbeatAt)} · Registered devices: {b.assignedDeviceCount}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded border inline-flex items-center gap-1 shrink-0 ${
                                b.isOnline
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {b.isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                              {b.isOnline ? 'Online' : 'Offline'}
                            </span>
                          </label>
                        ))}

                        {selectedBridgeObj && !selectedBridgeObj.isOnline && (
                          <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                            <p className="font-semibold">GymOS Connect is currently offline.</p>
                            <p>
                              Last connection: {formatTimeAgo(selectedBridgeObj.lastHeartbeatAt)}. Ensure the Windows computer is powered on and GymOS Connect is running. You can still continue with manual device registration, though connectivity verification will remain pending.
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="h-9 px-4 rounded-md border border-[#D1D5DB] bg-white text-xs font-medium text-[#141418] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!branchId}
                      onClick={() => {
                        if (!selectedBridgeObj || !selectedBridgeObj.isOnline) {
                          setConnectionMode('MANUAL');
                        }
                        setStep(2);
                      }}
                      className="h-9 px-4 rounded-md bg-[#D62E1F] hover:bg-[#B82518] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                    >
                      Continue to device setup
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : step === 2 ? (
            /* STEP 2 */
            <form id="device-wizard-step2-form" onSubmit={handleRegister} className="space-y-4">
              {/* Primary Device Info */}
              <div className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                <h3 className="text-sm font-semibold text-[#141418]">Device information</h3>

                <div>
                  <label htmlFor="wizard-device-name" className="block text-xs font-medium text-[#141418] mb-1">
                    Device name *
                  </label>
                  <input
                    id="wizard-device-name"
                    type="text"
                    required
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="e.g. Main entrance, Main exit, Reception terminal"
                    className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-sm text-[#141418]"
                  />
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#141418] mb-1.5">Device purpose *</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      {
                        value: 'CHECK_IN',
                        title: 'Check-in',
                        desc: 'Records members entering the gym.',
                        icon: LogIn,
                      },
                      {
                        value: 'CHECK_OUT',
                        title: 'Check-out',
                        desc: 'Records members leaving the gym.',
                        icon: LogOut,
                      },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setDevicePurpose(opt.value)}
                          className={`p-3 rounded-md border text-left flex items-start gap-2.5 cursor-pointer ${
                            devicePurpose === opt.value
                              ? 'border-[#D62E1F] bg-[#D62E1F]/5'
                              : 'border-[#E2E4E9] bg-white hover:bg-[#FAFAFB]'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              devicePurpose === opt.value ? 'text-[#D62E1F]' : 'text-[#52525E]'
                            }`}
                          />
                          <div>
                            <div className="text-xs font-semibold text-[#141418]">{opt.title}</div>
                            <div className="text-[11px] text-[#52525E]">{opt.desc}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#141418] mb-1.5">Connection method</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!selectedBridgeObj}
                      onClick={() => setConnectionMode('ASSISTED')}
                      className={`h-9 px-3 rounded-md border text-xs font-medium cursor-pointer disabled:opacity-50 ${
                        connectionMode === 'ASSISTED'
                          ? 'border-[#D62E1F] bg-[#D62E1F]/5 text-[#D62E1F]'
                          : 'border-[#D1D5DB] bg-white text-[#52525E]'
                      }`}
                    >
                      Connect using GymOS Connect (recommended)
                    </button>
                    <button
                      type="button"
                      onClick={() => setConnectionMode('MANUAL')}
                      className={`h-9 px-3 rounded-md border text-xs font-medium cursor-pointer ${
                        connectionMode === 'MANUAL'
                          ? 'border-[#D62E1F] bg-[#D62E1F]/5 text-[#D62E1F]'
                          : 'border-[#D1D5DB] bg-white text-[#52525E]'
                      }`}
                    >
                      Register manually (fallback)
                    </button>
                  </div>
                </div>
              </div>

              {connectionMode === 'ASSISTED' && selectedBridgeObj ? (
                <>
                  {/* ADMS Configuration Instructions */}
                  <div className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#141418]">Configure your biometric machine</h3>
                      <p className="text-xs text-[#52525E] mt-0.5">
                        Enter the following server details in your biometric machine&apos;s ADMS or cloud server settings.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-2.5 rounded-md bg-[#FAFAFB] border border-[#E2E4E9] flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[#52525E] block">ADMS server IP (GymOS Connect computer)</span>
                          <span className="font-mono font-semibold text-[#141418]">
                            {selectedBridgeObj.localIp || 'Check GymOS Connect app'}
                          </span>
                        </div>
                        {selectedBridgeObj.localIp && (
                          <button
                            type="button"
                            onClick={() => handleCopy('ip', selectedBridgeObj.localIp)}
                            className="p-1.5 rounded hover:bg-[#EAECEF] text-[#52525E] cursor-pointer"
                            title="Copy server IP"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="p-2.5 rounded-md bg-[#FAFAFB] border border-[#E2E4E9] flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[#52525E] block">ADMS server port</span>
                          <span className="font-mono font-semibold text-[#141418]">{selectedBridgeObj.bridgePort || 8081}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy('port', selectedBridgeObj.bridgePort || 8081)}
                          className="p-1.5 rounded hover:bg-[#EAECEF] text-[#52525E] cursor-pointer"
                          title="Copy server port"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <ol className="list-decimal list-inside text-xs text-[#52525E] space-y-1">
                      <li>Connect the biometric machine and GymOS Connect computer ({selectedBridgeObj.hostName || selectedBridgeObj.bridgeName}) to the same local network.</li>
                      <li>Open the biometric machine&apos;s communication or ADMS / cloud server settings.</li>
                      <li>Enter the server IP and port shown above (do not enter the biometric machine&apos;s own IP).</li>
                      <li>Save the configuration and wait for the machine to appear below.</li>
                    </ol>
                  </div>

                  {/* Waiting / Detected Devices */}
                  <div className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#141418]">
                          {pendingDevices.length > 0 ? 'Biometric device detected' : 'Waiting for biometric device'}
                        </h3>
                        <p className="text-xs text-[#52525E]">
                          {pendingDevices.length > 0
                            ? 'Select the detected machine below and confirm registration.'
                            : 'Configure the ADMS server settings on your machine. GymOS Connect will identify compatible devices when they communicate.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={refreshDetection}
                        disabled={refreshingDetection}
                        className="h-8 px-2.5 rounded-md border border-[#D1D5DB] bg-white text-xs font-medium text-[#141418] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshingDetection ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                    </div>

                    {pendingDevices.length === 0 ? (
                      <div className="p-3 rounded-md bg-[#FAFAFB] border border-dashed border-[#D1D5DB] text-xs text-[#52525E] flex flex-wrap items-center justify-between gap-2">
                        <span>Last checked: {formatTimeAgo(lastRefreshedAt)}</span>
                        <button
                          type="button"
                          onClick={() => setConnectionMode('MANUAL')}
                          className="text-xs font-semibold text-[#D62E1F] hover:underline cursor-pointer"
                        >
                          Use manual registration instead
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {pendingDevices.map((pd) => (
                          <label
                            key={pd._id}
                            className={`flex items-start gap-2.5 p-3 rounded-md border cursor-pointer ${
                              String(selectedPendingId) === String(pd._id)
                                ? 'border-[#D62E1F] bg-[#D62E1F]/5'
                                : 'border-[#E2E4E9] bg-white'
                            }`}
                          >
                            <input
                              type="radio"
                              name="pendingDevice"
                              checked={String(selectedPendingId) === String(pd._id)}
                              onChange={() => setSelectedPendingId(String(pd._id))}
                              className="mt-1 accent-[#D62E1F]"
                            />
                            <div className="text-xs grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
                              <div>
                                <span className="text-[#52525E] block">Serial number</span>
                                <span className="font-mono font-semibold text-[#141418]">{pd.serialNumber}</span>
                              </div>
                              <div>
                                <span className="text-[#52525E] block">Manufacturer / Model</span>
                                <span className="font-medium text-[#141418]">
                                  {[pd.manufacturer, pd.model].filter(Boolean).join(' ') || 'Not available'}
                                </span>
                              </div>
                              <div>
                                <span className="text-[#52525E] block">Device IP</span>
                                <span className="font-mono text-[#141418]">{pd.localIp || 'Not available'}</span>
                              </div>
                              <div>
                                <span className="text-[#52525E] block">Last communication</span>
                                <span className="text-[#141418]">{formatTimeAgo(pd.lastSeenAt)}</span>
                              </div>
                            </div>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* Manual Fallback */
                <div className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#141418]">Manual device registration</h3>
                  <p className="text-xs text-[#52525E]">
                    Enter the serial number printed on your machine or in its System Info menu. Connectivity will remain unverified until the device communicates.
                  </p>
                  <div>
                    <label htmlFor="wizard-manual-serial" className="block text-xs font-medium text-[#141418] mb-1">
                      Device serial number *
                    </label>
                    <input
                      id="wizard-manual-serial"
                      type="text"
                      required
                      value={manualSerial}
                      onChange={(e) => setManualSerial(e.target.value)}
                      placeholder="Enter hardware serial number"
                      className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-sm font-mono text-[#141418]"
                    />
                  </div>
                </div>
              )}

              {/* Collapsed Advanced Device Configuration */}
              <div className="bg-white border border-[#E2E4E9] rounded-md overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[#52525E] hover:text-[#141418] bg-[#FAFAFB] cursor-pointer"
                >
                  <span>Advanced device configuration (optional)</span>
                  {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showAdvanced && (
                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-[#E2E4E9]">
                    <div>
                      <label className="block text-[#52525E] mb-1">Manufacturer</label>
                      <input type="text" value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} placeholder="Auto-detected if supported" className="w-full h-9 px-3 rounded-md border border-[#D1D5DB]" />
                    </div>
                    <div>
                      <label className="block text-[#52525E] mb-1">Model</label>
                      <input type="text" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Auto-detected if supported" className="w-full h-9 px-3 rounded-md border border-[#D1D5DB]" />
                    </div>
                    <div>
                      <label className="block text-[#52525E] mb-1">Firmware version</label>
                      <input type="text" value={firmwareVersion} onChange={(e) => setFirmwareVersion(e.target.value)} placeholder="Auto-detected if supported" className="w-full h-9 px-3 rounded-md border border-[#D1D5DB]" />
                    </div>
                    <div>
                      <label className="block text-[#52525E] mb-1">Hardware device ID (auto-assigned if blank)</label>
                      <input type="number" min="1" value={hardwareDeviceId} onChange={(e) => setHardwareDeviceId(e.target.value)} placeholder="Auto" className="w-full h-9 px-3 rounded-md border border-[#D1D5DB]" />
                    </div>
                    <div>
                      <label className="block text-[#52525E] mb-1">MAC address</label>
                      <input type="text" value={macAddress} onChange={(e) => setMacAddress(e.target.value)} placeholder="Optional" className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] font-mono" />
                    </div>
                    <div>
                      <label className="block text-[#52525E] mb-1">Device local IP</label>
                      <input type="text" value={localIp} onChange={(e) => setLocalIp(e.target.value)} placeholder="Optional" className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] font-mono" />
                    </div>
                    <div>
                      <label className="block text-[#52525E] mb-1">Communication protocol</label>
                      <select value={communicationProtocol} onChange={(e) => setCommunicationProtocol(e.target.value)} className="w-full h-9 px-3 rounded-md border border-[#D1D5DB]">
                        <option value="ADMS">ADMS</option>
                        <option value="TCP">TCP</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[#52525E] mb-1">Bridge listening port (read-only)</label>
                      <input type="text" readOnly value={selectedBridgeObj?.bridgePort || 8081} className="w-full h-9 px-3 rounded-md border border-[#E2E4E9] bg-[#F3F4F6] font-mono" />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  disabled={submitting}
                  className="h-9 px-4 rounded-md border border-[#D1D5DB] bg-white text-xs font-medium text-[#141418] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting || (connectionMode === 'ASSISTED' && !selectedPendingId)}
                  className="h-9 px-5 rounded-md bg-[#D62E1F] hover:bg-[#B82518] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Registering...' : 'Register device'}
                </button>
              </div>
            </form>
          ) : (
            /* STEP 3 — VERIFY & FINISH */
            <div className="space-y-4">
              <div className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#141418]">
                      {verification?.isFullyVerified ? 'Device connected' : 'Device registered — waiting for connection'}
                    </h3>
                    <p className="text-xs text-[#52525E]">
                      {registeredDevice?.deviceName} ({registeredDevice?.serialNumber}) ·{' '}
                      {registeredDevice?.devicePurpose === 'CHECK_OUT' ? 'Check-out' : 'Check-in'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => registeredDevice?._id && runVerification(registeredDevice._id)}
                    disabled={verifying}
                    className="h-8 px-3 rounded-md border border-[#D1D5DB] bg-white text-xs font-medium text-[#141418] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                    Re-run checks
                  </button>
                </div>
              </div>

              <div className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-2.5">
                <h4 className="text-xs font-semibold text-[#141418]">Verify your biometric device</h4>
                {(verification?.checks || []).map((chk) => (
                  <div key={chk.key} className="flex items-start justify-between gap-3 py-1.5 border-b border-[#E2E4E9] last:border-b-0 text-xs">
                    <div>
                      <div className="font-medium text-[#141418]">{chk.label}</div>
                      <div className="text-[#52525E]">{chk.detail}</div>
                    </div>
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded border shrink-0 ${getCheckBadge(chk.status)}`}>
                      {chk.status}
                    </span>
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-md bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  Membership-based door access is disabled by default for safety. You can configure and physically verify door access rules separately once the device is online.
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {onNavigateTab && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateTab('enrollments', 'requests');
                      }}
                      className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] cursor-pointer"
                    >
                      Enroll Members
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateTab('enrollments', 'migration');
                      }}
                      className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] cursor-pointer"
                    >
                      Migrate Existing Biometric Users
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateTab('attendance');
                      }}
                      className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] cursor-pointer"
                    >
                      View Attendance
                    </button>
                  </>
                )}
                {onOpenDoorAccess && registeredDevice && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDoorAccess(registeredDevice);
                    }}
                    className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] cursor-pointer"
                  >
                    Configure Access Control
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    try { window.sessionStorage.removeItem(WIZARD_DRAFT_KEY); } catch {}
                    setStep(1);
                    setRegisteredDevice(null);
                    setVerification(null);
                    loadContext(branchId);
                  }}
                  className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] cursor-pointer"
                >
                  Register another device
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try { window.sessionStorage.removeItem(WIZARD_DRAFT_KEY); } catch {}
                    onClose();
                  }}
                  className="h-9 px-4 rounded-md bg-[#D62E1F] hover:bg-[#B82518] text-white text-xs font-medium cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
