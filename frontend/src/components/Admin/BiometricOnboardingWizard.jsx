import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Wifi,
  X,
} from 'lucide-react';
import biometricService from '../../services/biometricService';

const WIZARD_STEPS = [
  'Branch',
  'Device Details',
  'Communication',
  'Setup Guide',
  'Verify Comm',
  'Sync Users',
  'Test Device',
  'Activate',
];

export default function BiometricOnboardingWizard({
  isOpen,
  onClose,
  branches = [],
  initialDevice = null,
  onCompleted,
  showToast,
}) {
  const [step, setStep] = useState(1);
  const [supportedModels, setSupportedModels] = useState([]);
  const [guide, setGuide] = useState(null);
  const [loadingGuide, setLoadingGuide] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [health, setHealth] = useState(null);
  const [createdDevice, setCreatedDevice] = useState(null);

  const [form, setForm] = useState({
    branchId: '',
    deviceName: '',
    manufacturer: 'eSSL',
    model: 'X2008',
    serialNumber: '',
    devicePurpose: 'CHECK_IN',
    connectionType: 'BRIDGE_ADMS',
    admsServerAddress: '',
    admsServerPort: 8081,
    localIp: '',
    deviceTimezone: 'Asia/Kolkata',
  });

  useEffect(() => {
    if (!isOpen) return;
    biometricService
      .getSupportedModels()
      .then((res) => setSupportedModels(res.models || []))
      .catch(() => {});

    if (initialDevice) {
      setCreatedDevice(initialDevice);
      setStep(initialDevice.onboarding?.currentStep || 4);
      setForm({
        branchId: initialDevice.branchId?._id || initialDevice.branchId || branches[0]?._id || '',
        deviceName: initialDevice.deviceName || '',
        manufacturer: initialDevice.manufacturer || 'eSSL',
        model: initialDevice.model || 'X2008',
        serialNumber: initialDevice.serialNumber || '',
        devicePurpose: initialDevice.devicePurpose || 'CHECK_IN',
        connectionType: initialDevice.connectionType || 'BRIDGE_ADMS',
        admsServerAddress: initialDevice.admsServerAddress || '',
        admsServerPort: initialDevice.admsServerPort || 8081,
        localIp: initialDevice.localIp || '',
        deviceTimezone: initialDevice.deviceTimezone || 'Asia/Kolkata',
      });
    } else {
      setCreatedDevice(null);
      setStep(1);
      setHealth(null);
      setForm({
        branchId: branches[0]?._id || '',
        deviceName: '',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: '',
        devicePurpose: 'CHECK_IN',
        connectionType: 'BRIDGE_ADMS',
        admsServerAddress: '',
        admsServerPort: 8081,
        localIp: '',
        deviceTimezone: 'Asia/Kolkata',
      });
    }
  }, [isOpen, initialDevice, branches]);

  useEffect(() => {
    if (!isOpen || step !== 4) return;
    setLoadingGuide(true);
    biometricService
      .getSetupGuide({
        manufacturer: form.manufacturer,
        model: form.model,
        communicationMethod: form.connectionType,
        bridgeHost: form.admsServerAddress || '<BRIDGE_LAN_IP>',
        bridgePort: form.admsServerPort || 8081,
        serialNumber: form.serialNumber || '<DEVICE_SERIAL>',
      })
      .then((res) => setGuide(res.guide || null))
      .catch(() => setGuide(null))
      .finally(() => setLoadingGuide(false));
  }, [isOpen, step, form.manufacturer, form.model, form.connectionType, form.admsServerAddress, form.admsServerPort, form.serialNumber]);

  if (!isOpen) return null;

  const ensureDraftSaved = async (targetStep) => {
    if (!form.branchId || !form.deviceName.trim() || !form.serialNumber.trim()) {
      showToast?.('error', 'Branch, device name, and serial number are required.');
      return null;
    }
    setSaving(true);
    try {
      if (!createdDevice) {
        const res = await biometricService.registerDevice({
          ...form,
          communicationProtocol: form.connectionType === 'TCP_LOCAL' ? 'TCP' : 'ADMS',
          isDraft: true,
          onboardingStep: targetStep,
        });
        setCreatedDevice(res.device);
        return res.device;
      } else {
        const res = await biometricService.saveOnboardingStep(createdDevice._id, {
          ...form,
          onboardingStep: targetStep,
          isDraft: true,
        });
        setCreatedDevice(res.device);
        return res.device;
      }
    } catch (err) {
      showToast?.('error', err.message || 'Failed to save device configuration');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraftAndClose = async () => {
    const saved = await ensureDraftSaved(step);
    if (saved) {
      showToast?.('success', 'Device configuration saved as draft. You can resume anytime.');
      onCompleted?.();
      onClose();
    }
  };

  const handleNext = async () => {
    if (step === 1 && !form.branchId) {
      showToast?.('error', 'Please select a branch.');
      return;
    }
    if (step === 2 && (!form.deviceName.trim() || !form.serialNumber.trim())) {
      showToast?.('error', 'Device name and serial number are required.');
      return;
    }
    if (step >= 3 && !createdDevice) {
      const saved = await ensureDraftSaved(step + 1);
      if (!saved) return;
    } else if (createdDevice && step >= 3) {
      await ensureDraftSaved(step + 1);
    }
    setStep((s) => Math.min(8, s + 1));
  };

  const handleVerifyCommunication = async () => {
    const dev = createdDevice || (await ensureDraftSaved(5));
    if (!dev) return;
    setTesting(true);
    try {
      const res = await biometricService.testConnection(dev._id);
      if (res.connected) {
        await biometricService.saveOnboardingStep(dev._id, {
          onboardingStep: 5,
          communicationVerified: true,
        });
        showToast?.('success', 'Device communication verified!');
      } else {
        showToast?.('error', res.message || 'Device has not sent an ADMS heartbeat yet.');
      }
    } catch (err) {
      showToast?.('error', err.message || 'Communication check failed');
    } finally {
      setTesting(false);
    }
  };

  const handleSyncUsers = async () => {
    if (!createdDevice) return;
    setSyncing(true);
    try {
      const res = await biometricService.syncDevice(createdDevice._id);
      await biometricService.saveOnboardingStep(createdDevice._id, {
        onboardingStep: 6,
        usersSynced: true,
      });
      showToast?.('success', res.message || 'Device synchronization triggered.');
    } catch (err) {
      showToast?.('error', err.message || 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleCheckHealth = async () => {
    if (!createdDevice) return;
    setTesting(true);
    try {
      const res = await biometricService.getDeviceHealth(createdDevice._id);
      setHealth(res.health || null);
      await biometricService.saveOnboardingStep(createdDevice._id, {
        onboardingStep: 7,
        functionalityTested: true,
      });
    } catch (err) {
      showToast?.('error', err.message || 'Failed to fetch device diagnostics');
    } finally {
      setTesting(false);
    }
  };

  const handleActivate = async () => {
    const dev = createdDevice || (await ensureDraftSaved(8));
    if (!dev) return;
    setSaving(true);
    try {
      await biometricService.activateDevice(dev._id);
      showToast?.('success', 'Biometric device activated and ready!');
      onCompleted?.();
      onClose();
    } catch (err) {
      showToast?.('error', err.message || 'Failed to activate device');
    } finally {
      setSaving(false);
    }
  };

  const manufacturers = [...new Set(supportedModels.map((m) => m.manufacturer))];
  const modelsForManufacturer = supportedModels.filter((m) => m.manufacturer === form.manufacturer);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-[#2B2B2B] bg-[#141414] text-[#F5F5F5] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#262626] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-[#EB3E2E]/15 p-2 text-[#EB3E2E]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold uppercase tracking-wider">
                {initialDevice ? 'Resume Device Onboarding' : 'Add Biometric Device Wizard'}
              </h3>
              <p className="text-xs text-[#9A9A9A]">
                Step {step} of 8 — {WIZARD_STEPS[step - 1]}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#9A9A9A] hover:bg-[#222] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="grid grid-cols-8 gap-1 bg-[#0F0F0F] px-6 py-2.5 border-b border-[#262626]">
          {WIZARD_STEPS.map((label, idx) => {
            const num = idx + 1;
            const active = num === step;
            const done = num < step;
            return (
              <div key={label} className="flex flex-col items-center gap-1">
                <div
                  className={`h-1.5 w-full rounded-full ${
                    done ? 'bg-emerald-500' : active ? 'bg-[#EB3E2E]' : 'bg-[#2B2B2B]'
                  }`}
                />
                <span className={`text-[10px] truncate max-w-full ${active ? 'text-white font-semibold' : 'text-[#777]'}`}>
                  {label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 max-h-[60vh] overflow-y-auto space-y-4">
          {step === 1 && (
            <div className="space-y-3">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#B8B8B8]">
                Select Gym Branch
              </label>
              <select
                value={form.branchId}
                onChange={(e) => setForm((f) => ({ ...f, branchId: e.target.value }))}
                className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-4 py-2.5 text-sm text-white"
              >
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.name} ({b.city || b.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Device Name *</label>
                <input
                  value={form.deviceName}
                  onChange={(e) => setForm((f) => ({ ...f, deviceName: e.target.value }))}
                  placeholder="e.g. Main Reception Face Terminal"
                  className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Serial Number *</label>
                <input
                  value={form.serialNumber}
                  onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value.toUpperCase() }))}
                  placeholder="e.g. TDDB250600919"
                  className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2 text-sm font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Manufacturer</label>
                <select
                  value={form.manufacturer}
                  onChange={(e) => {
                    const mfg = e.target.value;
                    const firstModel = supportedModels.find((m) => m.manufacturer === mfg)?.model || '';
                    setForm((f) => ({ ...f, manufacturer: mfg, model: firstModel }));
                  }}
                  className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2 text-sm text-white"
                >
                  {(manufacturers.length ? manufacturers : ['eSSL', 'ZKTeco']).map((mfg) => (
                    <option key={mfg} value={mfg}>
                      {mfg}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Model</label>
                <select
                  value={form.model}
                  onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
                  className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2 text-sm text-white"
                >
                  {(modelsForManufacturer.length ? modelsForManufacturer : [{ model: form.model, displayName: form.model }]).map((m) => (
                    <option key={m.model} value={m.model}>
                      {m.displayName || m.model}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Device Purpose</label>
                <select
                  value={form.devicePurpose}
                  onChange={(e) => setForm((f) => ({ ...f, devicePurpose: e.target.value }))}
                  className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2 text-sm text-white"
                >
                  <option value="CHECK_IN">Check-In</option>
                  <option value="CHECK_OUT">Check-Out</option>
                </select>
              </div>
              <div>
                <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Device Timezone</label>
                <input
                  value={form.deviceTimezone}
                  onChange={(e) => setForm((f) => ({ ...f, deviceTimezone: e.target.value }))}
                  className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2 text-sm text-white"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#B8B8B8]">
                Select Communication Method
              </label>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[
                  {
                    id: 'BRIDGE_ADMS',
                    title: 'ADMS via Local Bridge',
                    desc: 'Recommended for gym LANs without static public IP.',
                  },
                  {
                    id: 'DIRECT_ADMS',
                    title: 'Direct Cloud ADMS',
                    desc: 'Device pushes directly to cloud HTTPS endpoint.',
                  },
                  {
                    id: 'TCP_LOCAL',
                    title: 'Local TCP/IP',
                    desc: 'LAN-only communication (requires bridge relay).',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, connectionType: opt.id }))}
                    className={`rounded-xl border p-4 text-left transition ${
                      form.connectionType === opt.id
                        ? 'border-[#EB3E2E] bg-[#EB3E2E]/10'
                        : 'border-[#2D2D2D] bg-[#1A1A1A] hover:border-[#444]'
                    }`}
                  >
                    <div className="text-sm font-bold text-white">{opt.title}</div>
                    <div className="mt-1 text-xs text-[#9A9A9A]">{opt.desc}</div>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-xs uppercase text-[#9A9A9A] mb-1">ADMS / Bridge Host IP</label>
                  <input
                    value={form.admsServerAddress}
                    onChange={(e) => setForm((f) => ({ ...f, admsServerAddress: e.target.value }))}
                    placeholder="e.g. 192.168.1.50"
                    className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2 text-sm font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase text-[#9A9A9A] mb-1">ADMS Port</label>
                  <input
                    type="number"
                    value={form.admsServerPort}
                    onChange={(e) => setForm((f) => ({ ...f, admsServerPort: Number(e.target.value) || 8081 }))}
                    className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2 text-sm font-mono text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              {loadingGuide ? (
                <div className="flex items-center gap-2 text-sm text-[#9A9A9A]">
                  <Loader2 className="h-4 w-4 animate-spin" /> Generating model-specific setup instructions...
                </div>
              ) : guide?.supported ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-[#2C2C2C] bg-[#1A1A1A] p-3 text-xs text-[#D0D0D0]">
                    <span className="font-bold text-white">{guide.displayName}</span> — Method:{' '}
                    <span className="font-mono text-[#EB3E2E]">{guide.communicationMethod}</span>
                  </div>
                  {guide.steps.map((s) => (
                    <div key={s.step} className="rounded-xl border border-[#262626] bg-[#181818] p-3.5">
                      <div className="text-xs font-bold uppercase text-[#EB3E2E]">
                        Step {s.step}: {s.title}
                      </div>
                      <p className="mt-1 text-xs text-[#CFCFCF] leading-relaxed">{s.instruction}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-300">
                  {guide?.compatibilityMessage || 'Unsupported device model.'}
                </div>
              )}
            </div>
          )}

          {step === 5 && (
            <div className="rounded-xl border border-[#2A2A2A] bg-[#181818] p-5 space-y-4">
              <div className="flex items-center gap-3">
                <Wifi className="h-5 w-5 text-[#EB3E2E]" />
                <div>
                  <h4 className="text-sm font-bold">Verify ADMS Communication</h4>
                  <p className="text-xs text-[#9A9A9A]">
                    Confirm the terminal ({form.serialNumber}) has sent a live heartbeat to the server.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={testing}
                onClick={handleVerifyCommunication}
                className="inline-flex items-center gap-2 rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#d63425] disabled:opacity-50"
              >
                {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Verify Communication
              </button>
            </div>
          )}

          {step === 6 && (
            <div className="rounded-xl border border-[#2A2A2A] bg-[#181818] p-5 space-y-4">
              <h4 className="text-sm font-bold">Synchronize Users &amp; Mappings</h4>
              <p className="text-xs text-[#9A9A9A]">
                Run initial device user sync to reconcile active mappings and prepare member PINs.
              </p>
              <button
                type="button"
                disabled={syncing || !createdDevice}
                onClick={handleSyncUsers}
                className="inline-flex items-center gap-2 rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#d63425] disabled:opacity-50"
              >
                {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Synchronize Users Now
              </button>
            </div>
          )}

          {step === 7 && (
            <div className="rounded-xl border border-[#2A2A2A] bg-[#181818] p-5 space-y-4">
              <h4 className="text-sm font-bold">Test Device Functionality &amp; Diagnostics</h4>
              <button
                type="button"
                disabled={testing || !createdDevice}
                onClick={handleCheckHealth}
                className="inline-flex items-center gap-2 rounded-xl border border-[#3A3A3A] bg-[#222] px-4 py-2 text-xs font-bold uppercase text-white hover:border-[#EB3E2E]"
              >
                {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                Run Diagnostics Check
              </button>
              {health && (
                <div className="rounded-lg border border-[#2E2E2E] bg-[#121212] p-3 text-xs space-y-1.5">
                  <div>
                    Operational Status: <span className="font-mono font-bold text-[#EB3E2E]">{health.operationalStatus}</span>
                  </div>
                  <div>Device Available: {health.deviceAvailable ? 'YES' : 'NO'}</div>
                  <div>Bridge Available: {health.bridgeAvailable ? 'YES' : 'NO'}</div>
                  {health.troubleshooting?.map((t) => (
                    <div key={t.code} className="text-amber-300">
                      • [{t.code}] {t.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {step === 8 && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 space-y-3">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                <CheckCircle2 className="h-5 w-5" /> Ready to Activate Device
              </div>
              <p className="text-xs text-[#CFCFCF]">
                Activating <strong>{form.deviceName}</strong> ({form.manufacturer} {form.model}, SN:{' '}
                <span className="font-mono">{form.serialNumber}</span>) enables attendance processing and command dispatch.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#262626] bg-[#101010] px-6 py-4">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveDraftAndClose}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#343434] bg-[#1C1C1C] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#EB3E2E]"
          >
            <Save className="h-3.5 w-3.5" /> Save Draft &amp; Resume Later
          </button>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-[#343434] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#222]"
              >
                <ChevronLeft className="h-4 w-4" /> Back
              </button>
            )}
            {step < 8 ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleNext}
                className="inline-flex items-center gap-1 rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#d63425] disabled:opacity-50"
              >
                Next <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={handleActivate}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold uppercase text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Activate Device
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
