import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  Fingerprint,
  History,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import { migrationService } from '../../services/migrationService';
import { useAdmin } from '../../components/Admin/AdminLayout';

const SCENARIOS = [
  { id: 'SOFTWARE_AND_DEVICE', label: 'Existing Software + Biometric Devices', desc: 'Import Excel/CSV exports and preserve existing biometric PINs and physical enrollments.' },
  { id: 'DEVICE_ONLY', label: 'Only Existing Biometric Devices', desc: 'Discover existing users on connected ADMS devices and create reviewable member profiles.' },
  { id: 'SOFTWARE_ONLY', label: 'Only Existing Software Data (Excel / CSV)', desc: 'Import members, memberships, payments, attendance, and staff from spreadsheets.' },
  { id: 'SOFTWARE_AND_NEW_DEVICE', label: 'Software Data + Replacement Devices', desc: 'Import member identities and schedule physical re-enrollment on new hardware.' },
  { id: 'ADDITIONAL_MEMBERS', label: 'Import Additional Members to Active Gym', desc: 'Safely append new members without overwriting existing records.' },
];

const CATEGORIES = ['MEMBERS', 'MEMBERSHIPS', 'PAYMENTS', 'ATTENDANCE', 'TRAINERS', 'EMPLOYEES', 'BIOMETRIC_MAPPINGS'];

const CUTOVER_ITEMS = [
  { key: 'dataExported', label: 'Previous software data exported and verified' },
  { key: 'deviceConfigRecorded', label: 'Existing biometric device server configuration recorded' },
  { key: 'usersRetrieved', label: 'Existing device user records retrieved (read-only)' },
  { key: 'identitiesReconciled', label: 'Member & biometric identities reconciled' },
  { key: 'pinsPreserved', label: 'Existing biometric PINs preserved' },
  { key: 'membershipsVerified', label: 'Membership statuses & expiry dates verified' },
  { key: 'connectConfigured', label: 'GymOS Connect configured on branch PC' },
  { key: 'checkinTested', label: 'Check-in & check-out attendance ingestion tested' },
  { key: 'rollbackReady', label: 'Rollback instructions reviewed' },
];

const TOKEN_KEY = 'mm_auth_token';

export default function MigrationCenter() {
  const { branches, selectedBranch } = useAdmin();
  const [searchParams, setSearchParams] = useSearchParams();

  const [view, setView] = useState(searchParams.get('sessionId') ? 'wizard' : 'overview'); // overview | wizard | templates | history
  const [overview, setOverview] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [stagingRecords, setStagingRecords] = useState([]);
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [discoveredUsers, setDiscoveredUsers] = useState([]);
  const [newName, setNewName] = useState('Gym Migration');
  const [newScenario, setNewScenario] = useState(searchParams.get('scenario') || 'SOFTWARE_AND_DEVICE');
  const [uploadCategory, setUploadCategory] = useState(searchParams.get('category') || 'MEMBERS');
  const [uploadFile, setUploadFile] = useState(null);
  const [lastMappingInfo, setLastMappingInfo] = useState(null);
  const [uploadHeaderRow, setUploadHeaderRow] = useState('');
  const [uploadSheetName, setUploadSheetName] = useState('');
  const [extractedPlans, setExtractedPlans] = useState([]);
  const [existingPlans, setExistingPlans] = useState([]);
  const [planMappings, setPlanMappings] = useState({});
  const [orgEntities, setOrgEntities] = useState({ trainers: [], groups: [], branches: [], existingTrainers: [], existingBranches: [] });
  const [trainerMappings, setTrainerMappings] = useState({});
  const [branchMappings, setBranchMappings] = useState({});
  const [fieldSearch, setFieldSearch] = useState('');
  const [manualMappedCols, setManualMappedCols] = useState({});
  const [presetName, setPresetName] = useState('');
  const [wizardStep, setWizardStep] = useState(1);
  const [rollbackPreview, setRollbackPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const [ov, devRes] = await Promise.all([
        migrationService.getOverview(),
        migrationService.listDeviceCapabilities().catch(() => ({ devices: [] })),
      ]);
      setOverview(ov.overview);
      setSessions(ov.sessions || []);
      setDevices(devRes.devices || []);
      if (devRes.devices?.[0]?.deviceId && !selectedDeviceId) {
        setSelectedDeviceId(devRes.devices[0].deviceId);
      }
    } catch (err) {
      setError(err.message);
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const refreshActiveSession = useCallback(async (id) => {
    const sid = id || activeSession?._id || searchParams.get('sessionId');
    if (!sid) return;
    const [sessRes, stgRes, planRes] = await Promise.all([
      migrationService.getSession(sid),
      migrationService.listStagingRecords(sid, { limit: 100 }),
      migrationService.getSessionPlans(sid).catch(() => ({ extractedPlans: [], existingPlans: [], planMappings: {} })),
    ]);
    setActiveSession(sessRes.session);
    setStagingRecords(stgRes.records || []);
    setExtractedPlans(planRes.extractedPlans || []);
    setExistingPlans(planRes.existingPlans || []);
    setPlanMappings(planRes.planMappings || sessRes.session?.config?.planMappings || {});
    if (planRes.organizationEntities) setOrgEntities(planRes.organizationEntities);
    setTrainerMappings(planRes.trainerMappings || sessRes.session?.config?.trainerMappings || {});
    setBranchMappings(planRes.branchMappings || sessRes.session?.config?.branchMappings || {});
    if (searchParams.get('sessionId') !== String(sid)) {
      setSearchParams({ sessionId: String(sid) }, { replace: true });
    }
  }, [activeSession?._id, searchParams, setSearchParams]);

  useEffect(() => {
    const initialSid = searchParams.get('sessionId');
    if (initialSid && !activeSession) {
      refreshActiveSession(initialSid).catch(() => {});
    }
  }, [searchParams, activeSession, refreshActiveSession]);

  // Poll while RUNNING
  useEffect(() => {
    if (activeSession?.status !== 'RUNNING') return undefined;
    const timer = setInterval(() => {
      refreshActiveSession(activeSession._id).catch(() => {});
    }, 2500);
    return () => clearInterval(timer);
  }, [activeSession?.status, activeSession?._id, refreshActiveSession]);

  const handleCreateSession = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const branchId = selectedBranch && selectedBranch !== 'ALL' ? selectedBranch : branches?.[0]?._id || null;
      const res = await migrationService.createSession({ name: newName, scenario: newScenario, branchId });
      setActiveSession(res.session);
      setStagingRecords([]);
      setView('wizard');
      await loadOverview();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUploadFile = async () => {
    if (!activeSession || !uploadFile) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await migrationService.uploadSourceFile(activeSession._id, {
        file: uploadFile,
        category: uploadCategory,
        sheetName: uploadSheetName,
        headerRow: uploadHeaderRow ? Number(uploadHeaderRow) : null,
      });
      setLastMappingInfo(res.mappingSuggestion);
      setExtractedPlans(res.extractedPlans || []);
      setExistingPlans(res.existingPlans || []);
      if (res.organizationEntities) setOrgEntities(res.organizationEntities);
      setManualMappedCols({});
      setActiveSession(res.session);
      setWizardStep(2);
      setNotice(
        `Detected header row ${res.detectedHeaderRow} (${res.headerConfidence} confidence) in "${res.selectedSheet}" — ${res.rowCount} member record(s) staged.`
      );
      setUploadFile(null);
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndRestageMappings = async (nextMappings, nextDateFormat) => {
    if (!activeSession) return;
    setBusy(true);
    setError('');
    try {
      await migrationService.updateConfig(activeSession._id, {
        ...(nextMappings ? { columnMappings: nextMappings } : {}),
        ...(nextDateFormat ? { config: { dateFormat: nextDateFormat } } : {}),
        ...(presetName.trim() && nextMappings ? { savePresetName: presetName.trim(), presetCategory: uploadCategory } : {}),
      });
      await migrationService.restageSession(activeSession._id);
      setNotice('Column mappings and normalization rules applied.');
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSavePlanMappings = async () => {
    if (!activeSession) return;
    setBusy(true);
    setError('');
    try {
      await migrationService.updateConfig(activeSession._id, {
        config: { planMappings, trainerMappings, branchMappings },
      });
      setNotice('Membership plan & organization reconciliation saved.');
      setWizardStep(5);
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadErrorsCsv = async () => {
    if (!activeSession) return;
    try {
      const url = migrationService.downloadErrorReportUrl(activeSession._id);
      const token = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error('Error report download failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `migration-errors-${activeSession._id}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDiscoverDevice = async () => {
    if (!selectedDeviceId) return;
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.requestDeviceDiscovery(selectedDeviceId);
      setNotice(res.queued ? `Read-only discovery queued (Command ${res.commandId}). Refresh retrieved users shortly.` : res.message);
      const fetched = await migrationService.getDiscoveredUsers(selectedDeviceId);
      setDiscoveredUsers(fetched.users || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleImportDeviceUsers = async () => {
    if (!activeSession || !selectedDeviceId) return;
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.importDeviceUsersToSession(activeSession._id, {
        deviceId: selectedDeviceId,
        users: discoveredUsers,
      });
      setNotice(`Imported ${res.importedCount} device user(s) into staging.`);
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflict = async (recordId, action) => {
    if (!activeSession) return;
    setBusy(true);
    setError('');
    try {
      await migrationService.resolveConflict(activeSession._id, recordId, { action });
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!activeSession) return;
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.generatePreview(activeSession._id);
      setActiveSession(res.session);
      setNotice('Dry-run preview generated. No live records were modified.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAndExecute = async () => {
    if (!activeSession) return;
    setBusy(true);
    setError('');
    try {
      if (activeSession.status !== 'APPROVED') {
        await migrationService.approveSession(activeSession._id, 'Approved via Migration Center');
      }
      await migrationService.executeSession(activeSession._id);
      setNotice('Migration execution started in background.');
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTemplate = async (category, format) => {
    try {
      const url = migrationService.downloadTemplateUrl(category, format);
      const token = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error('Template download failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `gymos-template-${category.toLowerCase()}.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      setError(err.message);
    }
  };

  const handlePreviewRollback = async (sessionId) => {
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.previewRollback(sessionId);
      setRollbackPreview(res.preview);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteRollback = async (sessionId) => {
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.executeRollback(sessionId);
      setRollbackPreview(null);
      setNotice(`Rollback complete: ${res.rolledBackCount} migration-created record(s) removed.`);
      await loadOverview();
      if (activeSession?._id === sessionId) await refreshActiveSession(sessionId);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const stepIndex = activeSession?.currentStep || 1;
  const preview = activeSession?.previewSummary;
  const prog = activeSession?.progress || {};
  const pct = prog.total > 0 ? Math.min(100, Math.round((prog.processed / prog.total) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#9CA0A8] block">
            Data & Biometric Identity Preservation
          </span>
          <h1 className="font-display text-2xl font-bold uppercase text-[#F5F5F7]">
            Migration Center
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {['overview', 'wizard', 'templates', 'history'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setView(tab)}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer border ${
                view === tab
                  ? 'bg-[#F03B2E] border-[#F03B2E] text-white'
                  : 'bg-[#16161A] border-[#2A2A32] text-[#F5F5F7] hover:bg-[#1E1E24]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* OVERVIEW */}
      {view === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: 'Active Migrations', value: overview?.activeMigrations ?? 0 },
              { label: 'Completed', value: overview?.completedMigrations ?? 0 },
              { label: 'Records Imported', value: overview?.totalRecordsImported ?? 0 },
              { label: 'Pending Conflicts', value: overview?.pendingConflicts ?? 0 },
              { label: 'Failed', value: overview?.failedMigrations ?? 0 },
            ].map((stat) => (
              <div key={stat.label} className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4">
                <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">{stat.label}</span>
                <span className="font-mono text-2xl font-bold text-[#F5F5F7] mt-1 block">{stat.value}</span>
              </div>
            ))}
          </div>

          {/* Start New Migration */}
          <form onSubmit={handleCreateSession} className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-bold uppercase text-[#F5F5F7]">Start New Migration</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Migration Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Migration Scenario</label>
                <select
                  value={newScenario}
                  onChange={(e) => setNewScenario(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                >
                  {SCENARIOS.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-xs text-[#9CA0A8]">
              {SCENARIOS.find((s) => s.id === newScenario)?.desc}
            </p>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] px-5 py-2 rounded-lg bg-[#F03B2E] hover:bg-[#FF493B] text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>Create Migration Session</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* WIZARD */}
      {view === 'wizard' && (
        <div className="space-y-5">
          {!activeSession ? (
            <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-6 text-xs text-[#9CA0A8]">
              Select an existing session from History or create a new migration session in Overview.
            </div>
          ) : (
            <>
              <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-mono uppercase text-[#9CA0A8]">Session: {activeSession.name}</span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="font-mono text-xs font-bold text-[#F03B2E]">{activeSession.status}</span>
                    <span className="text-xs text-[#9CA0A8]">• Scenario: {activeSession.scenario}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => refreshActiveSession(activeSession._id)}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
              </div>

              {/* 8-Step Guided Migration Stepper */}
              <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                  {[
                    { id: 1, label: '1. Upload' },
                    { id: 2, label: '2. Headers' },
                    { id: 3, label: '3. Map Columns' },
                    { id: 4, label: '4. Plans' },
                    { id: 5, label: '5. Biometrics' },
                    { id: 6, label: '6. Validate' },
                    { id: 7, label: '7. Confirm' },
                    { id: 8, label: '8. Results' },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setWizardStep(st.id)}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider text-center cursor-pointer border ${
                        wizardStep === st.id
                          ? 'bg-[#F03B2E] border-[#F03B2E] text-white'
                          : 'bg-[#111114] border-[#2A2A32] text-[#9CA0A8] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Step 1 & 2: Upload & Header/Worksheet Detection */}
              {(wizardStep === 1 || wizardStep === 2) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase text-[#F5F5F7]">
                      <FileSpreadsheet className="w-4 h-4 text-[#F03B2E]" />
                      <span>Step 1: Upload Excel (.xlsx) or CSV Report</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <select
                        value={uploadCategory}
                        onChange={(e) => setUploadCategory(e.target.value)}
                        className="min-h-[40px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      >
                        {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <input
                        type="file"
                        accept=".csv,.xlsx"
                        onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                        className="text-xs text-[#9CA0A8] file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#1E1E24] file:text-[#F5F5F7]"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        placeholder="Worksheet name (auto if blank)"
                        value={uploadSheetName}
                        onChange={(e) => setUploadSheetName(e.target.value)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      />
                      <input
                        type="number"
                        min="1"
                        placeholder="Header row # (auto-detect)"
                        value={uploadHeaderRow}
                        onChange={(e) => setUploadHeaderRow(e.target.value)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy || !uploadFile}
                      onClick={handleUploadFile}
                      className="min-h-[40px] px-4 py-2 rounded-lg bg-[#F03B2E] text-white text-xs font-bold uppercase inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Upload & Auto-Detect Headers</span>
                    </button>
                  </div>

                  {/* Step 2: Detected Worksheet, Headers & Summary */}
                  <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase text-[#F5F5F7]">Step 2: Worksheet & Header Detection</span>
                      {activeSession.sources?.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setWizardStep(3)}
                          className="px-3 py-1.5 rounded-lg bg-[#F03B2E] text-white text-[11px] font-bold uppercase cursor-pointer"
                        >
                          Continue to Column Mapping →
                        </button>
                      )}
                    </div>
                    {(activeSession.sources || []).length === 0 ? (
                      <p className="text-xs text-[#9CA0A8]">Upload an Excel or CSV report to detect worksheets, header rows, and member records.</p>
                    ) : (
                      (activeSession.sources || []).slice(-1).map((src) => (
                        <div key={src.sourceId} className="space-y-2 text-xs">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div className="p-2.5 rounded-lg bg-[#111114] border border-[#2A2A32]">Sheet: <strong>{src.sheetName || 'CSV'}</strong></div>
                            <div className="p-2.5 rounded-lg bg-[#111114] border border-[#2A2A32]">Header Row: <strong>#{src.detectedHeaderRow || 1}</strong> ({src.headerConfidence || 'HIGH'})</div>
                            <div className="p-2.5 rounded-lg bg-[#111114] border border-[#2A2A32]">Columns: <strong>{src.headers?.length || 0}</strong></div>
                            <div className="p-2.5 rounded-lg bg-[#111114] border border-[#2A2A32]">Member Records: <strong>{src.rowCount}</strong></div>
                          </div>
                          {src.skippedSummaryRows?.length > 0 && (
                            <div className="text-[11px] text-emerald-300">
                              Skipped summary/footer row(s): {src.skippedSummaryRows.map((s) => `Row ${s.rowNumber} ("${s.text}")`).join(', ')}
                            </div>
                          )}
                          <div className="text-[11px] text-[#9CA0A8] font-mono">
                            Detected Headers: {(src.headers || []).join(' | ')}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Step 3: Universal Column Mapping */}
              {wizardStep === 3 && (
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-bold uppercase text-[#F5F5F7]">Step 3: Column Mapping & Date Format</h3>
                      <p className="text-[11px] text-[#9CA0A8]">Verify auto-mapped fields, filter categorized GymOS destinations, or save a reusable mapping preset.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="Filter destination fields..."
                        value={fieldSearch}
                        onChange={(e) => setFieldSearch(e.target.value)}
                        className="min-h-[36px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      />
                      <select
                        value={activeSession.config?.dateFormat || 'AUTO'}
                        onChange={(e) => handleSaveAndRestageMappings(null, e.target.value)}
                        className="min-h-[36px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      >
                        <option value="AUTO">Date Format: Auto (DD-MMM-YYYY / ISO / DD-MM-YYYY)</option>
                        <option value="DD/MM/YYYY">DD/MM/YYYY (Day First)</option>
                        <option value="MM/DD/YYYY">MM/DD/YYYY (Month First)</option>
                        <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const latestSrc = (activeSession.sources || []).slice(-1)[0];
                          const srcId = latestSrc?.sourceId;
                          const curMap = (srcId && activeSession.columnMappings?.[srcId]) || lastMappingInfo?.mappings || {};
                          const mappedTargets = new Set(Object.values(curMap).filter((v) => v && v !== '__IGNORE__' && v !== '__STAGED_METADATA__'));
                          const missingReq = (lastMappingInfo?.availableFields || []).filter((f) => {
                            if (f.key === 'fullName') return !(mappedTargets.has('fullName') || mappedTargets.has('firstName'));
                            return f.required && !mappedTargets.has(f.key);
                          });
                          if (missingReq.length > 0) {
                            setError(`Map required field(s) before proceeding: ${missingReq.map((m) => m.label).join(', ')}`);
                            return;
                          }
                          setError('');
                          setWizardStep(4);
                        }}
                        className="min-h-[36px] px-3.5 rounded-lg bg-[#F03B2E] text-white text-xs font-bold uppercase cursor-pointer"
                      >
                        Continue to Plans →
                      </button>
                    </div>
                  </div>
                  {lastMappingInfo && (() => {
                    const latestSrc = (activeSession.sources || []).slice(-1)[0];
                    const srcId = latestSrc?.sourceId;
                    const curMap = (srcId && activeSession.columnMappings?.[srcId]) || lastMappingInfo.mappings || {};
                    const allEntries = Object.entries(curMap);
                    const manualCount = Object.keys(manualMappedCols).filter((c) => curMap[c] && curMap[c] !== '__IGNORE__').length;
                    const totalMapped = allEntries.filter(([, v]) => v && v !== '__IGNORE__').length;
                    const autoCount = Math.max(0, totalMapped - manualCount);
                    const ignoredCount = allEntries.filter(([, v]) => v === '__IGNORE__').length;
                    const mappedTargets = new Set(allEntries.map(([, v]) => v).filter((v) => v && v !== '__IGNORE__' && v !== '__STAGED_METADATA__'));
                    const unresolvedRequired = (lastMappingInfo.availableFields || []).filter((f) => {
                      if (f.key === 'fullName') return !(mappedTargets.has('fullName') || mappedTargets.has('firstName'));
                      return f.required && !mappedTargets.has(f.key);
                    });

                    const searchLower = fieldSearch.trim().toLowerCase();
                    const groupedFields = {};
                    for (const f of (lastMappingInfo.availableFields || [])) {
                      if (searchLower && !f.label.toLowerCase().includes(searchLower) && !String(f.group || '').toLowerCase().includes(searchLower)) {
                        continue;
                      }
                      const g = f.group || 'Other';
                      if (!groupedFields[g]) groupedFields[g] = [];
                      groupedFields[g].push(f);
                    }

                    return (
                      <div className="space-y-3">
                        <div className="flex flex-wrap gap-2 text-xs">
                          <span className="px-2.5 py-1 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                            Auto-mapped: {autoCount}
                          </span>
                          <span className="px-2.5 py-1 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/30">
                            Manually mapped: {manualCount}
                          </span>
                          <span className="px-2.5 py-1 rounded bg-[#1E1E24] text-[#9CA0A8] border border-[#2A2A32]">
                            Ignored: {ignoredCount}
                          </span>
                          <span className={`px-2.5 py-1 rounded border ${
                            unresolvedRequired.length > 0
                              ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          }`}>
                            Unresolved Required: {unresolvedRequired.length}
                          </span>
                          {!mappedTargets.has('biometricPin') && (
                            <span className="px-2.5 py-1 rounded bg-sky-500/10 text-sky-300 border border-sky-500/30">
                              No dedicated Biometric PIN column (optional for software-only migration)
                            </span>
                          )}
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-[#2A2A32] text-[#9CA0A8] font-mono uppercase text-[11px]">
                              <tr>
                                <th className="py-2 pr-3">Source Column</th>
                                <th className="py-2 pr-3">Confidence</th>
                                <th className="py-2 pr-3">Sample Values</th>
                                <th className="py-2">Mapped GymOS Field</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#2A2A32]">
                              {(lastMappingInfo.details || []).map((d) => {
                                const currentVal = curMap[d.sourceColumn] || d.suggestedField || '__IGNORE__';
                                return (
                                  <tr key={d.sourceColumn}>
                                    <td className="py-2 pr-3 font-mono font-semibold text-[#F5F5F7]">{d.sourceColumn}</td>
                                    <td className="py-2 pr-3">
                                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        manualMappedCols[d.sourceColumn] ? 'bg-indigo-500/20 text-indigo-300' :
                                        d.confidence === 'HIGH' ? 'bg-emerald-500/20 text-emerald-300' :
                                        d.confidence === 'MEDIUM' ? 'bg-amber-500/20 text-amber-300' :
                                        'bg-[#1E1E24] text-[#9CA0A8]'
                                      }`}>{manualMappedCols[d.sourceColumn] ? 'MANUAL' : d.confidence}</span>
                                    </td>
                                    <td className="py-2 pr-3 text-[#9CA0A8] font-mono text-[11px]">{(d.samples || []).join(', ') || '—'}</td>
                                    <td className="py-2">
                                      <select
                                        value={currentVal}
                                        onChange={(e) => {
                                          if (!srcId) return;
                                          const newTarget = e.target.value;
                                          setManualMappedCols((prev) => ({ ...prev, [d.sourceColumn]: true }));
                                          const nextMap = {
                                            ...(activeSession.columnMappings || {}),
                                            [srcId]: {
                                              ...curMap,
                                              [d.sourceColumn]: newTarget,
                                            },
                                          };
                                          handleSaveAndRestageMappings(nextMap, null);
                                        }}
                                        className="min-h-[34px] px-2.5 rounded bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                                      >
                                        <option value="__IGNORE__">-- Ignore Column --</option>
                                        <option value="__STAGED_METADATA__">Preserve as Staged Metadata</option>
                                        {Object.entries(groupedFields).map(([groupName, fields]) => (
                                          <optgroup key={groupName} label={groupName}>
                                            {fields.map((f) => {
                                              const alreadyUsedElsewhere =
                                                mappedTargets.has(f.key) && currentVal !== f.key;
                                              return (
                                                <option key={f.key} value={f.key} disabled={alreadyUsedElsewhere}>
                                                  {f.label}{f.required ? ' *' : ''}{alreadyUsedElsewhere ? ' (already mapped)' : ''}
                                                </option>
                                              );
                                            })}
                                          </optgroup>
                                        ))}
                                      </select>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          <input
                            type="text"
                            placeholder="Save mapping template name (optional)"
                            value={presetName}
                            onChange={(e) => setPresetName(e.target.value)}
                            className="min-h-[36px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                          />
                          <button
                            type="button"
                            disabled={busy || !presetName.trim()}
                            onClick={() => handleSaveAndRestageMappings(activeSession.columnMappings, null)}
                            className="min-h-[36px] px-3.5 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-xs text-[#F5F5F7] cursor-pointer disabled:opacity-50"
                          >
                            Save Mapping Template
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Step 4: Membership Plan Reconciliation */}
              {wizardStep === 4 && (
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-bold uppercase text-[#F5F5F7]">Step 4: Membership Plan Reconciliation</h3>
                      <p className="text-[11px] text-[#9CA0A8]">Map imported plans to existing GymOS plans or create missing plans. Original start & expiry dates are always preserved; prices are never fabricated.</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSavePlanMappings}
                      className="min-h-[36px] px-4 rounded-lg bg-[#F03B2E] text-white text-xs font-bold uppercase cursor-pointer"
                    >
                      Save Plans & Continue →
                    </button>
                  </div>
                  {extractedPlans.length === 0 ? (
                    <p className="text-xs text-[#9CA0A8]">No membership plan names detected in staged records. You can proceed directly to Biometrics.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#2A2A32] text-[#9CA0A8] font-mono uppercase text-[11px]">
                          <tr>
                            <th className="py-2 pr-3">Imported Plan</th>
                            <th className="py-2 pr-3">Records</th>
                            <th className="py-2 pr-3">Action</th>
                            <th className="py-2 pr-3">Target GymOS Plan / Name</th>
                            <th className="py-2">Duration (Days)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2A2A32]">
                          {extractedPlans.map((p) => {
                            const cfg = planMappings[p.importedKey] || {
                              action: p.suggestedAction,
                              targetPlanId: p.matchedPlanId || '',
                              targetPlanName: p.planName,
                              durationDays: p.inferredDurationDays || 30,
                              price: 0,
                            };
                            const updatePlan = (patch) =>
                              setPlanMappings((prev) => ({ ...prev, [p.importedKey]: { ...cfg, ...patch } }));
                            return (
                              <tr key={p.importedKey}>
                                <td className="py-2 pr-3 font-semibold text-[#F5F5F7]">{p.planName}</td>
                                <td className="py-2 pr-3 font-mono">{p.recordCount}</td>
                                <td className="py-2 pr-3">
                                  <select
                                    value={cfg.action}
                                    onChange={(e) => updatePlan({ action: e.target.value })}
                                    className="min-h-[34px] px-2 rounded bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                                  >
                                    <option value="MAP_EXISTING">Map to Existing Plan</option>
                                    <option value="CREATE_NEW">Create New Plan</option>
                                    <option value="RENAME">Rename & Create</option>
                                    <option value="SKIP">Skip Membership Import</option>
                                  </select>
                                </td>
                                <td className="py-2 pr-3">
                                  {cfg.action === 'MAP_EXISTING' ? (
                                    <select
                                      value={cfg.targetPlanId || ''}
                                      onChange={(e) => updatePlan({ targetPlanId: e.target.value })}
                                      className="min-h-[34px] px-2 rounded bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                                    >
                                      <option value="">-- Select GymOS Plan --</option>
                                      {existingPlans.map((ep) => (
                                        <option key={ep._id} value={ep._id}>{ep.name} ({ep.durationDays}d)</option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type="text"
                                      value={cfg.targetPlanName ?? p.planName}
                                      onChange={(e) => updatePlan({ targetPlanName: e.target.value })}
                                      className="min-h-[34px] px-2 rounded bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                                    />
                                  )}
                                </td>
                                <td className="py-2">
                                  <input
                                    type="number"
                                    min="1"
                                    value={cfg.durationDays ?? p.inferredDurationDays ?? 30}
                                    onChange={(e) => updatePlan({ durationDays: Number(e.target.value) })}
                                    className="w-20 min-h-[34px] px-2 rounded bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Trainer, Group & Branch Reconciliation */}
                  {(orgEntities.trainers?.length > 0 || orgEntities.groups?.length > 0 || orgEntities.branches?.length > 0) && (
                    <div className="pt-4 border-t border-[#2A2A32] space-y-3">
                      <h4 className="text-xs font-bold uppercase text-[#F5F5F7]">Trainer, Group & Branch Reconciliation</h4>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                        {orgEntities.trainers?.length > 0 && (
                          <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32] space-y-2">
                            <div className="font-semibold text-[#F5F5F7]">Trainers ({orgEntities.trainers.length})</div>
                            {orgEntities.trainers.map((t) => (
                              <div key={t.importedKey} className="space-y-1">
                                <div className="flex justify-between text-[11px]">
                                  <span>{t.trainerName} ({t.recordCount})</span>
                                  <span className={t.status === 'MATCHED' ? 'text-emerald-300' : 'text-amber-300'}>{t.status}</span>
                                </div>
                                <select
                                  value={trainerMappings[t.importedKey] ?? t.matchedTrainerUserId ?? ''}
                                  onChange={(e) => setTrainerMappings((prev) => ({ ...prev, [t.importedKey]: e.target.value }))}
                                  className="w-full min-h-[30px] px-2 rounded bg-[#16161A] border border-[#2A2A32] text-[11px] text-[#F5F5F7]"
                                >
                                  <option value="">Preserve name in notes (unresolved)</option>
                                  {(orgEntities.existingTrainers || []).map((et) => (
                                    <option key={et.userId} value={et.userId}>{et.name}</option>
                                  ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        )}
                        {orgEntities.groups?.length > 0 && (
                          <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32] space-y-1.5">
                            <div className="font-semibold text-[#F5F5F7]">Member Groups ({orgEntities.groups.length})</div>
                            {orgEntities.groups.map((g) => (
                              <div key={g.importedKey} className="flex justify-between text-[11px] text-[#9CA0A8]">
                                <span>{g.groupName}</span>
                                <span className="font-mono">{g.recordCount}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        {orgEntities.branches?.length > 0 && (
                          <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32] space-y-2">
                            <div className="font-semibold text-[#F5F5F7]">Branches ({orgEntities.branches.length})</div>
                            {orgEntities.branches.map((b) => (
                              <div key={b.importedKey} className="space-y-1">
                                <div className="flex justify-between text-[11px]">
                                  <span>{b.branchRef} ({b.recordCount})</span>
                                  <span className={b.status === 'MATCHED' ? 'text-emerald-300' : 'text-amber-300'}>{b.status}</span>
                                </div>
                                <select
                                  value={branchMappings[b.importedKey] ?? b.matchedBranchId ?? ''}
                                  onChange={(e) => setBranchMappings((prev) => ({ ...prev, [b.importedKey]: e.target.value }))}
                                  className="w-full min-h-[30px] px-2 rounded bg-[#16161A] border border-[#2A2A32] text-[11px] text-[#F5F5F7]"
                                >
                                  <option value="">Use Session Destination Branch</option>
                                  {(orgEntities.existingBranches || []).map((eb) => (
                                    <option key={eb._id} value={eb._id}>{eb.name}</option>
                                  ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Step 5: Biometric Identity Reconciliation */}
              {wizardStep === 5 && (
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-bold uppercase text-[#F5F5F7]">Step 5: Biometric Identity Migration Mode</h3>
                      <p className="text-[11px] text-[#9CA0A8]">Existing device templates & enrollments are never overwritten or deleted.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWizardStep(6)}
                      className="min-h-[36px] px-4 rounded-lg bg-[#F03B2E] text-white text-xs font-bold uppercase cursor-pointer"
                    >
                      Continue to Validation →
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    {[
                      {
                        id: 'MEMBER_ONLY',
                        title: 'C. Member-Only Migration (Recommended when PIN missing)',
                        desc: 'Import members & memberships immediately and mark unmatched members as pending biometric mapping.',
                      },
                      {
                        id: 'SAME_AS_MEMBER_ID',
                        title: 'A. Member ID = Biometric PIN',
                        desc: 'Confirm that source MEMBER ID is identical to the biometric device PIN and verify against device records.',
                      },
                      {
                        id: 'SEPARATE_EXPORT',
                        title: 'B. Member ID ≠ Biometric PIN',
                        desc: 'Retrieve existing device users via GymOS Connect (read-only) or upload a separate biometric user export.',
                      },
                    ].map((mode) => {
                      const active = (activeSession.config?.biometricMode || 'MEMBER_ONLY') === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={async () => {
                            const res = await migrationService.updateConfig(activeSession._id, {
                              config: { biometricMode: mode.id },
                            });
                            setActiveSession(res.session);
                          }}
                          className={`p-4 rounded-xl border text-left cursor-pointer space-y-1.5 ${
                            active ? 'bg-[#F03B2E]/10 border-[#F03B2E] text-[#F5F5F7]' : 'bg-[#111114] border-[#2A2A32] text-[#9CA0A8]'
                          }`}
                        >
                          <div className="font-bold text-[#F5F5F7]">{mode.title}</div>
                          <div className="text-[11px]">{mode.desc}</div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Read-Only Biometric Device Discovery */}
                  <div className="pt-3 border-t border-[#2A2A32] space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase text-[#F5F5F7]">
                      <Fingerprint className="w-4 h-4 text-[#F03B2E]" />
                      <span>Read-Only Biometric Device Discovery (GymOS Connect)</span>
                    </div>
                    <select
                      value={selectedDeviceId}
                      onChange={(e) => setSelectedDeviceId(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                    >
                      {devices.length === 0 && <option value="">No active biometric devices</option>}
                      {devices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.deviceName} ({d.serialNumber}) — {d.supportsUserEnumeration ? 'ADMS Query Supported' : 'Manual/USB Fallback'}
                        </option>
                      ))}
                    </select>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy || !selectedDeviceId}
                        onClick={handleDiscoverDevice}
                        className="min-h-[40px] px-4 py-2 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-[#F5F5F7] text-xs font-bold uppercase cursor-pointer disabled:opacity-50"
                      >
                        Discover Users (Read-Only)
                      </button>
                      {discoveredUsers.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleImportDeviceUsers}
                          className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold uppercase cursor-pointer"
                        >
                          Import {discoveredUsers.length} Discovered User(s)
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Step 6, 7 & 8: Staging, Validation Preview, Confirm & Results */}
              {wizardStep >= 6 && (
                <>
                  <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold uppercase text-[#F5F5F7]">
                        Step 6: Validation & Conflict Reconciliation ({stagingRecords.length} shown)
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleDownloadErrorsCsv}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-xs text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Error Report CSV</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await handlePreview();
                            setWizardStep(7);
                          }}
                          className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#F03B2E] text-white text-xs font-bold uppercase cursor-pointer disabled:opacity-50"
                        >
                          Generate Dry-Run Preview
                        </button>
                      </div>
                    </div>
                    {stagingRecords.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-[#2A2A32] text-[#9CA0A8] font-mono uppercase text-[11px]">
                            <tr>
                              <th className="py-2 pr-3">Member</th>
                              <th className="py-2 pr-3">ID / Phone</th>
                              <th className="py-2 pr-3">Gender / Group</th>
                              <th className="py-2 pr-3">Plan & Dates</th>
                              <th className="py-2 pr-3">Validation</th>
                              <th className="py-2 pr-3">Match Status</th>
                              <th className="py-2">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#2A2A32]">
                            {stagingRecords.slice(0, 25).map((r) => {
                              const d = r.normalizedData || {};
                              const sDt = d.startDate ? new Date(d.startDate).toLocaleDateString() : '';
                              const eDt = d.expiryDate ? new Date(d.expiryDate).toLocaleDateString() : '';
                              return (
                                <tr key={r._id}>
                                  <td className="py-2 pr-3">
                                    <div className="font-semibold text-[#F5F5F7]">{d.fullName || d.memberRef || '—'}</div>
                                    {d.trainerName && <div className="text-[10px] text-[#9CA0A8]">Trainer: {d.trainerName}</div>}
                                  </td>
                                  <td className="py-2 pr-3 font-mono text-[11px]">
                                    <div>{d.legacyMemberId || d.biometricPin || '—'}</div>
                                    <div className="text-[#9CA0A8]">{d.phone || '—'}</div>
                                  </td>
                                  <td className="py-2 pr-3 text-[11px]">
                                    <div>{d.gender || '—'}</div>
                                    <div className="text-[#9CA0A8]">{d.group || ''}</div>
                                  </td>
                                  <td className="py-2 pr-3 text-[11px]">
                                    <div>{d.planName || '—'}</div>
                                    {(sDt || eDt) && <div className="text-[#9CA0A8] font-mono">{sDt} → {eDt}</div>}
                                  </td>
                                  <td className="py-2 pr-3">{r.validationStatus}</td>
                                  <td className="py-2 pr-3">{r.matchStatus}</td>
                                  <td className="py-2 flex gap-1.5">
                                    {r.resolutionAction === 'PENDING' && (
                                      <>
                                        <button type="button" onClick={() => handleResolveConflict(r._id, 'CREATE_NEW')} className="px-2 py-1 rounded bg-[#1E1E24] text-[11px] cursor-pointer">New</button>
                                        <button type="button" onClick={() => handleResolveConflict(r._id, 'SKIP')} className="px-2 py-1 rounded bg-[#1E1E24] text-[11px] cursor-pointer">Skip</button>
                                      </>
                                    )}
                                    {r.resolutionAction !== 'PENDING' && <span className="font-mono text-[11px] text-[#9CA0A8]">{r.resolutionAction}</span>}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Step 7 & 8: Dry-Run Preview, Confirm & Results */}
                  {preview && (
                    <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-display text-sm font-bold uppercase text-[#F5F5F7]">
                          {['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK'].includes(activeSession.status)
                            ? 'Step 8: Migration Results'
                            : 'Step 7: Confirm & Execute Migration'}
                        </h3>
                        <div className="flex gap-2">
                          {['READY', 'APPROVED', 'PAUSED', 'PARTIALLY_COMPLETED'].includes(activeSession.status) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                await handleApproveAndExecute();
                                setWizardStep(8);
                              }}
                              className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold uppercase inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Play className="w-4 h-4" />
                              <span>Approve & Execute Migration</span>
                            </button>
                          )}
                          {activeSession.status === 'RUNNING' && (
                            <button
                              type="button"
                              onClick={() => migrationService.pauseSession(activeSession._id).then(() => refreshActiveSession())}
                              className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-bold uppercase inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Pause className="w-4 h-4" />
                              <span>Pause</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32]">Total Records: <strong>{preview.totalRecords}</strong></div>
                        <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32]">Valid / Invalid: <strong>{preview.validRecords} / {preview.invalidRecords}</strong></div>
                        <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32]">Ready Members: <strong>{(preview.newMembers || 0) + (preview.existingMembers || 0)}</strong></div>
                        <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32]">Memberships: <strong>{preview.membershipsToImport}</strong></div>
                        <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32]">Duplicates: <strong>{preview.duplicateRecords}</strong></div>
                        <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32]">Conflicts Review: <strong>{preview.recordsRequiringReview}</strong></div>
                        <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32]">Unmatched Biometric: <strong>{preview.unmatchedBiometric}</strong></div>
                        <div className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32]">Payment Total: <strong>₹{preview.financialTotals?.sourcePaymentTotal ?? 0}</strong></div>
                      </div>
                      {(activeSession.status === 'RUNNING' || prog.processed > 0) && (
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-xs font-mono">
                            <span>Stage: {prog.stage} | Succeeded: {prog.succeeded || 0} | Failed: {prog.failed || 0} | Skipped: {prog.skipped || 0}</span>
                            <span>{prog.processed || 0} / {prog.total || 0} ({pct}%)</span>
                          </div>
                          <div className="w-full h-2.5 bg-[#111114] rounded-full overflow-hidden">
                            <div className="h-full bg-[#F03B2E]" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Controlled Cutover Checklist */}
              <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase text-[#F5F5F7]">
                  <ShieldCheck className="w-4 h-4 text-[#F03B2E]" />
                  <span>Controlled Biometric Cutover Checklist</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {CUTOVER_ITEMS.map((item) => {
                    const checked = Boolean(activeSession.cutoverChecklist?.[item.key]);
                    return (
                      <label key={item.key} className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#111114] border border-[#2A2A32] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = { ...(activeSession.cutoverChecklist || {}), [item.key]: e.target.checked };
                            migrationService.updateCutoverChecklist(activeSession._id, next).then((r) => setActiveSession(r.session));
                          }}
                        />
                        <span className="text-[#F5F5F7]">{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TEMPLATES */}
      {view === 'templates' && (
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-bold uppercase text-[#F5F5F7]">Downloadable Import Templates</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {CATEGORIES.map((cat) => (
              <div key={cat} className="p-4 rounded-xl bg-[#111114] border border-[#2A2A32] flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-[#F5F5F7]">{cat}</span>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => handleDownloadTemplate(cat, 'xlsx')} className="px-2.5 py-1.5 rounded bg-[#1E1E24] text-[11px] font-bold text-[#F5F5F7] inline-flex items-center gap-1 cursor-pointer">
                    <Download className="w-3 h-3" /> XLSX
                  </button>
                  <button type="button" onClick={() => handleDownloadTemplate(cat, 'csv')} className="px-2.5 py-1.5 rounded bg-[#1E1E24] text-[11px] font-bold text-[#F5F5F7] inline-flex items-center gap-1 cursor-pointer">
                    <Download className="w-3 h-3" /> CSV
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* HISTORY & ROLLBACK */}
      {view === 'history' && (
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-[#F5F5F7]">
            <History className="w-4 h-4 text-[#F03B2E]" />
            <span>Migration History</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#2A2A32] text-[#9CA0A8] font-mono uppercase text-[11px]">
                <tr>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Scenario</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Imported</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2A2A32]">
                {sessions.map((s) => (
                  <tr key={s._id}>
                    <td className="py-2.5 pr-3 font-semibold text-[#F5F5F7]">{s.name}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">{s.scenario}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">{s.status}</td>
                    <td className="py-2.5 pr-3 font-mono">{s.progress?.succeeded ?? 0}</td>
                    <td className="py-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => { refreshActiveSession(s._id); setView('wizard'); }}
                        className="px-2.5 py-1 rounded bg-[#1E1E24] text-[11px] cursor-pointer"
                      >
                        Open
                      </button>
                      {['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED'].includes(s.status) && (
                        <button
                          type="button"
                          onClick={() => handlePreviewRollback(s._id)}
                          className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-300 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Rollback
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rollbackPreview && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2 text-xs">
              <p className="font-bold text-rose-300">Rollback Preview</p>
              <p>Eligible records to remove: {rollbackPreview.eligibleForRollback} • Blocked (post-migration activity): {rollbackPreview.blockedClientsWithPostMigrationActivity}</p>
              <p className="text-[#9CA0A8]">{rollbackPreview.note}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy || rollbackPreview.blockedClientsWithPostMigrationActivity > 0}
                  onClick={() => handleExecuteRollback(rollbackPreview.sessionId)}
                  className="px-3 py-1.5 rounded bg-rose-600 text-white font-bold uppercase text-[11px] cursor-pointer disabled:opacity-50"
                >
                  Confirm Rollback
                </button>
                <button type="button" onClick={() => setRollbackPreview(null)} className="px-3 py-1.5 rounded bg-[#1E1E24] text-[11px] cursor-pointer">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
