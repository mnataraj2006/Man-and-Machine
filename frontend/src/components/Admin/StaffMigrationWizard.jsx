import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Upload,
  Download,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Building2,
  Fingerprint,
  Wifi,
  WifiOff,
  Clock,
  RefreshCw,
  FileSpreadsheet,
  Play,
  ShieldCheck,
  Search,
} from 'lucide-react';
import { migrationService } from '../../services/migrationService.js';

const STAFF_STEPS = [
  { id: 1, title: '1. Upload File' },
  { id: 2, title: '2. Map Fields' },
  { id: 3, title: '3. Branch & Biometric' },
  { id: 4, title: '4. Preview & Conflicts' },
  { id: 5, title: '5. Import & Sync' },
];

const STAFF_TARGET_FIELDS = [
  { key: '__IGNORE__', label: 'Ignore column', group: 'Other' },
  { key: 'fullName', label: 'Full Name (Required)', group: 'Personal' },
  { key: 'legacyEmployeeId', label: 'Source Employee ID', group: 'Personal' },
  { key: 'phone', label: 'Phone Number (Required)', group: 'Personal' },
  { key: 'email', label: 'Email Address', group: 'Personal' },
  { key: 'gender', label: 'Gender', group: 'Personal' },
  { key: 'dateOfBirth', label: 'Date of Birth', group: 'Personal' },
  { key: 'address', label: 'Residential Address', group: 'Personal' },
  { key: 'branchName', label: 'Branch', group: 'Employment' },
  { key: 'department', label: 'Department (Required)', group: 'Employment' },
  { key: 'designation', label: 'Designation (Required)', group: 'Employment' },
  { key: 'joiningDate', label: 'Joining Date', group: 'Employment' },
  { key: 'employmentType', label: 'Employment Type', group: 'Employment' },
  { key: 'employmentStatus', label: 'Employment Status', group: 'Employment' },
  { key: 'exitDate', label: 'Exit Date', group: 'Employment' },
  { key: 'biometricPin', label: 'Biometric Machine PIN', group: 'Biometric' },
  { key: 'deviceSerial', label: 'Biometric Device Serial', group: 'Biometric' },
  { key: 'deviceName', label: 'Biometric Device Name', group: 'Biometric' },
];

const BIOMETRIC_MODES = [
  {
    value: 'IMPORT_ONLY',
    title: 'Import employees only',
    desc: 'Create employee profiles without configuring biometric device access.',
  },
  {
    value: 'LINK_EXISTING',
    title: 'Link existing biometric users',
    desc: 'Match imported employees to existing machine PINs already on your devices without re-enrolling.',
  },
  {
    value: 'CREATE_NEW',
    title: 'Create new biometric users',
    desc: 'Register employees on selected devices using mapped PINs or auto-allocated PINs.',
  },
];

const TOKEN_KEY = 'mm_auth_token';

export default function StaffMigrationWizard({
  initialSessionId = null,
  branches = [],
  devices = [],
  defaultBranchId = '',
  onBackToEntry,
  onDownloadTemplate,
}) {
  const [step, setStep] = useState(1);
  const [session, setSession] = useState(null);
  const [file, setFile] = useState(null);
  const [sessionName, setSessionName] = useState(() => `Staff Migration ${new Date().toLocaleDateString('en-IN')}`);

  // Mapping & Config State
  const [columnMapping, setColumnMapping] = useState({});
  const [destinationBranchId, setDestinationBranchId] = useState(defaultBranchId || branches[0]?._id || '');
  const [staffBiometricMode, setStaffBiometricMode] = useState('IMPORT_ONLY');
  const [selectedDeviceIds, setSelectedDeviceIds] = useState([]);
  const [consentConfirmed, setConsentConfirmed] = useState(false);

  // Staff Dept / Designation / Branch mappings
  const [staffOptions, setStaffOptions] = useState({
    extractedDepartments: [],
    extractedDesignations: [],
    extractedBranches: [],
    existingDepartments: [],
    existingDesignations: [],
  });
  const [departmentMappings, setDepartmentMappings] = useState({});
  const [designationMappings, setDesignationMappings] = useState({});
  const [branchMappings, setBranchMappings] = useState({});

  // Device discovery
  const [discoveredUsers, setDiscoveredUsers] = useState([]);
  const [discoverBusy, setDiscoverBusy] = useState(false);

  // Staging & Preview
  const [stagingRecords, setStagingRecords] = useState([]);
  const [stagingStats, setStagingStats] = useState(null);
  const [stagingFilter, setStagingFilter] = useState('ALL');
  const [stagingSearch, setStagingSearch] = useState('');
  const [stagingPage, setStagingPage] = useState(1);
  const [stagingTotalPages, setStagingTotalPages] = useState(1);
  const [biometricSyncSummary, setBiometricSyncSummary] = useState(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadSessionState = useCallback(async (sid, pageOverride = null) => {
    if (!sid) return;
    try {
      const [sessRes, optRes, stgRes, syncRes] = await Promise.all([
        migrationService.getSession(sid),
        migrationService.getSessionStaffOptions(sid).catch(() => null),
        migrationService.listStagingRecords(sid, {
          category: 'EMPLOYEES',
          page: pageOverride ?? stagingPage,
          limit: 20,
          ...(stagingFilter !== 'ALL' ? { classification: stagingFilter } : {}),
          ...(stagingSearch.trim() ? { search: stagingSearch.trim() } : {}),
        }),
        migrationService.getBiometricSyncStatus(sid).catch(() => ({ biometricSyncSummary: null })),
      ]);

      const s = sessRes.session;
      setSession(s);
      const empSource = (s.sources || []).find((src) => src.category === 'EMPLOYEES');
      if (empSource && s.columnMappings?.[empSource.sourceId]) {
        setColumnMapping(s.columnMappings[empSource.sourceId]);
      }
      if (s.config?.destinationBranchId) setDestinationBranchId(String(s.config.destinationBranchId));
      if (s.config?.staffBiometricMode) setStaffBiometricMode(s.config.staffBiometricMode);
      if (Array.isArray(s.config?.selectedDeviceIds)) {
        setSelectedDeviceIds(s.config.selectedDeviceIds.map(String));
      }
      setConsentConfirmed(Boolean(s.config?.staffBiometricConsentConfirmed));
      if (s.config?.departmentMappings) setDepartmentMappings(s.config.departmentMappings);
      if (s.config?.designationMappings) setDesignationMappings(s.config.designationMappings);
      if (s.config?.branchMappings) setBranchMappings(s.config.branchMappings);

      if (optRes) {
        setStaffOptions(optRes);
      }
      setStagingRecords(stgRes.records || []);
      setStagingStats(stgRes.stats || null);
      setStagingTotalPages(stgRes.totalPages || 1);
      setBiometricSyncSummary(syncRes?.biometricSyncSummary || s.biometricSyncSummary || null);
    } catch (err) {
      setError(err.message || 'Failed to load staff migration session.');
    }
  }, [stagingPage, stagingFilter, stagingSearch]);

  useEffect(() => {
    if (initialSessionId) {
      loadSessionState(initialSessionId).then(() => {
        setStep(2);
      });
    }
  }, [initialSessionId, loadSessionState]);

  // Poll while RUNNING
  useEffect(() => {
    if (!session || session.status !== 'RUNNING') return undefined;
    const timer = setInterval(() => {
      loadSessionState(session._id);
    }, 2500);
    return () => clearInterval(timer);
  }, [session, loadSessionState]);

  const empSource = useMemo(
    () => (session?.sources || []).find((s) => s.category === 'EMPLOYEES') || null,
    [session]
  );

  const branchDevices = useMemo(
    () =>
      devices.filter(
        (d) =>
          d.isActive !== false &&
          d.status !== 'DISABLED' &&
          (!destinationBranchId || String(d.branchId?._id || d.branchId) === String(destinationBranchId))
      ),
    [devices, destinationBranchId]
  );

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file || busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      let sid = session?._id;
      if (!sid) {
        const created = await migrationService.createSession({
          name: sessionName.trim() || 'Staff & Employee Migration',
          migrationType: 'STAFF',
          scenario: 'SOFTWARE_ONLY',
          branchId: destinationBranchId || null,
        });
        sid = created.session._id;
      }

      const upRes = await migrationService.uploadSourceFile(sid, {
        file,
        category: 'EMPLOYEES',
      });

      const autoMap =
        upRes.mappingResult?.mappings ||
        upRes.session?.columnMappings?.[upRes.sourceId] ||
        upRes.suggestedMapping ||
        {};
      setColumnMapping(autoMap);
      await loadSessionState(sid, 1);
      setNotice(`Uploaded ${file.name} (${upRes.rowCount || 0} rows detected).`);
      setStep(2);
    } catch (err) {
      setError(err.message || 'Failed to upload staff file.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMappingAndNext = async () => {
    if (!session || !empSource || busy) return;
    setError('');
    setBusy(true);
    try {
      await migrationService.updateConfig(session._id, {
        columnMappings: { [empSource.sourceId]: columnMapping },
        currentStep: 3,
      });
      await migrationService.restageSession(session._id, { sourceId: empSource.sourceId });
      await loadSessionState(session._id, 1);
      setStep(3);
    } catch (err) {
      setError(err.message || 'Failed to save column mappings.');
    } finally {
      setBusy(false);
    }
  };

  const handleDiscoverDeviceUsers = async (deviceId) => {
    if (!deviceId || discoverBusy) return;
    setDiscoverBusy(true);
    try {
      await migrationService.requestDeviceDiscovery(deviceId);
      const res = await migrationService.getDeviceDiscoveredUsers(deviceId);
      setDiscoveredUsers(res.users || []);
      setNotice(`Retrieved ${res.users?.length || 0} existing device user(s).`);
    } catch (err) {
      setError(err.message || 'Device user discovery failed.');
    } finally {
      setDiscoverBusy(false);
    }
  };

  const handleSaveConfigAndPreview = async () => {
    if (!session || busy) return;
    if (staffBiometricMode !== 'IMPORT_ONLY') {
      if (selectedDeviceIds.length === 0) {
        setError('Select at least one compatible biometric device or choose "Import employees only".');
        return;
      }
      if (!consentConfirmed) {
        setError('Confirm biometric authorization and consent before enabling device access.');
        return;
      }
    }
    setError('');
    setBusy(true);
    try {
      await migrationService.updateConfig(session._id, {
        config: {
          destinationBranchId: destinationBranchId || null,
          staffBiometricMode,
          selectedDeviceIds,
          syncBiometricsAfterMigration: staffBiometricMode === 'CREATE_NEW',
          staffBiometricConsentConfirmed: consentConfirmed,
          departmentMappings,
          designationMappings,
          branchMappings,
        },
        currentStep: 4,
      });
      if (empSource) {
        await migrationService.restageSession(session._id, { sourceId: empSource.sourceId });
      }
      await migrationService.generatePreview(session._id);
      await loadSessionState(session._id, 1);
      setStep(4);
    } catch (err) {
      setError(err.message || 'Failed to generate staff migration preview.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveRecord = async (recordId, resolutionAction) => {
    if (!session) return;
    try {
      await migrationService.resolveConflict(session._id, recordId, { action: resolutionAction });
      await loadSessionState(session._id);
    } catch (err) {
      setError(err.message || 'Failed to resolve conflict.');
    }
  };

  const handleExecuteImport = async () => {
    if (!session || busy) return;
    setError('');
    setBusy(true);
    try {
      await migrationService.generatePreview(session._id);
      await migrationService.approveSession(session._id, 'Approved by administrator for Staff Migration');
      await migrationService.executeSession(session._id);
      await loadSessionState(session._id);
      setStep(5);
      setNotice('Staff migration started.');
    } catch (err) {
      setError(err.message || 'Failed to execute staff migration.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadErrors = async () => {
    if (!session) return;
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(migrationService.downloadErrorReportUrl(session._id), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Failed to download error report.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `staff-migration-errors-${session._id}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Could not download error report.');
    }
  };

  const preview = session?.previewSummary || {};
  const progress = session?.progress || {};
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;

  return (
    <div className="space-y-5">
      {/* Top Bar + Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToEntry}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C2C5CC] hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Migration Options
        </button>
        <span className="text-xs font-mono text-[#9CA0A8]">
          {session ? `Session: ${session.name} (${session.status})` : 'New Staff & Employee Migration'}
        </span>
      </div>

      <div className="bg-[#16161A] border border-[#2A2A32] rounded-[8px] p-2.5">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {STAFF_STEPS.map((st) => (
            <button
              key={st.id}
              type="button"
              disabled={!session && st.id > 1}
              onClick={() => session && setStep(st.id)}
              className={`px-3 py-2 rounded-[6px] text-xs font-semibold text-left transition-colors ${
                step === st.id
                  ? 'bg-[#D62E1F] text-white'
                  : step > st.id
                    ? 'bg-[#1E1E24] text-emerald-400 border border-emerald-500/30 cursor-pointer'
                    : 'bg-[#111114] text-[#9CA0A8] disabled:opacity-40'
              }`}
            >
              {st.title}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-[6px] bg-red-500/10 border border-red-500/35 text-xs text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-[6px] bg-emerald-500/10 border border-emerald-500/35 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* STEP 1: UPLOAD */}
      {step === 1 && (
        <form onSubmit={handleUpload} className="bg-[#16161A] border border-[#2A2A32] rounded-[8px] p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#26262E]">
            <div>
              <h2 className="text-base font-semibold text-[#F5F5F7]">Upload staff &amp; employee export</h2>
              <p className="text-xs text-[#9CA0A8] mt-0.5">
                Supports CSV, XLSX, and XLS files. Machine PINs are stored as text so leading zeros (e.g. 00101) are preserved.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDownloadTemplate?.('EMPLOYEES', 'xlsx')}
                className="px-3 py-1.5 rounded-[6px] bg-[#1E1E24] hover:bg-[#26262E] border border-[#2A2A32] text-xs font-medium text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#F24B3D]" />
                Template (XLSX)
              </button>
              <button
                type="button"
                onClick={() => onDownloadTemplate?.('EMPLOYEES', 'csv')}
                className="px-3 py-1.5 rounded-[6px] bg-[#1E1E24] hover:bg-[#26262E] border border-[#2A2A32] text-xs font-medium text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#F24B3D]" />
                Template (CSV)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#C2C5CC] mb-1.5">Migration name</label>
              <input
                type="text"
                value={sessionName}
                onChange={(e) => setSessionName(e.target.value)}
                className="w-full h-10 px-3 rounded-[6px] bg-[#111114] border border-[#2A2A32] text-sm text-[#F5F5F7]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#C2C5CC] mb-1.5">Default branch</label>
              <select
                value={destinationBranchId}
                onChange={(e) => setDestinationBranchId(e.target.value)}
                className="w-full h-10 px-3 rounded-[6px] bg-[#111114] border border-[#2A2A32] text-sm text-[#F5F5F7]"
              >
                <option value="">Select branch</option>
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.city || b.name} {b.code ? `(${b.code})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#C2C5CC] mb-1.5">Source file (CSV, XLSX, XLS)</label>
            <label className="flex flex-col items-center justify-center p-6 rounded-[8px] border border-dashed border-[#3A3A46] bg-[#111114] hover:border-[#F24B3D] cursor-pointer transition-colors">
              <FileSpreadsheet className="w-7 h-7 text-[#F24B3D] mb-2" />
              <span className="text-sm font-medium text-[#F5F5F7]">
                {file ? file.name : 'Choose employee export file'}
              </span>
              <span className="text-xs text-[#9CA0A8] mt-1">
                {file ? `${Math.max(1, Math.round(file.size / 1024))} KB` : 'Click to browse CSV, XLSX, or XLS'}
              </span>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!file || busy}
              className="h-10 px-5 rounded-[6px] bg-[#D62E1F] hover:bg-[#BD2417] text-sm font-medium text-white inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {busy ? 'Parsing file...' : 'Upload & Detect Columns'}
            </button>
          </div>
        </form>
      )}

      {/* STEP 2: MAP EMPLOYEE FIELDS */}
      {step === 2 && empSource && (
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-[8px] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#26262E]">
            <div>
              <h2 className="text-base font-semibold text-[#F5F5F7]">Map employee columns</h2>
              <p className="text-xs text-[#9CA0A8] mt-0.5">
                {empSource.headers?.length || 0} columns detected • {empSource.rowCount || 0} rows in {empSource.fileName}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#26262E] rounded-[6px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#111114] border-b border-[#26262E] text-[#9CA0A8]">
                  <th className="py-2.5 px-3 font-medium">Source Column</th>
                  <th className="py-2.5 px-3 font-medium">Sample Value</th>
                  <th className="py-2.5 px-3 font-medium">Map To GymOS Field</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#202027]">
                {(empSource.headers || []).map((header) => {
                  const sampleVal = empSource.sampleRows?.[0]?.[header] ?? '';
                  return (
                    <tr key={header} className="hover:bg-[#1E1E24]/50">
                      <td className="py-2.5 px-3 font-mono text-[#F5F5F7]">{header}</td>
                      <td className="py-2.5 px-3 text-[#9CA0A8] truncate max-w-[220px]">{String(sampleVal || '—')}</td>
                      <td className="py-2.5 px-3">
                        <select
                          value={columnMapping[header] || '__IGNORE__'}
                          onChange={(e) => setColumnMapping((prev) => ({ ...prev, [header]: e.target.value }))}
                          className="w-full max-w-xs h-9 px-2.5 rounded-[6px] bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                        >
                          {STAFF_TARGET_FIELDS.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-9 px-4 rounded-[6px] bg-[#1E1E24] border border-[#2A2A32] text-xs font-medium text-[#C2C5CC] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveMappingAndNext}
              className="h-9 px-5 rounded-[6px] bg-[#D62E1F] hover:bg-[#BD2417] text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Staging...' : 'Continue to Branch & Biometric Setup'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: BRANCH, DEPT, DESIGNATION & BIOMETRIC SETUP */}
      {step === 3 && (
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-[8px] p-5 space-y-6">
          {/* Branch & Department/Designation Mapping */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#F24B3D]" />
              <h2 className="text-base font-semibold text-[#F5F5F7]">Branch, department &amp; designation mapping</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#C2C5CC] mb-1.5">Default branch</label>
                <select
                  value={destinationBranchId}
                  onChange={(e) => setDestinationBranchId(e.target.value)}
                  className="w-full h-10 px-3 rounded-[6px] bg-[#111114] border border-[#2A2A32] text-sm text-[#F5F5F7]"
                >
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.city || b.name} {b.code ? `(${b.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {staffOptions.extractedDepartments.length > 0 && (
              <div className="space-y-2">
                <span className="text-xs font-medium text-[#C2C5CC] block">
                  Map detected departments ({staffOptions.extractedDepartments.length})
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {staffOptions.extractedDepartments.map((srcDept) => (
                    <div key={srcDept} className="flex items-center gap-2 p-2.5 rounded-[6px] bg-[#111114] border border-[#2A2A32] text-xs">
                      <span className="font-medium text-[#F5F5F7] truncate flex-1">{srcDept}</span>
                      <span className="text-[#9CA0A8]">→</span>
                      <input
                        type="text"
                        list="gymos-existing-depts"
                        value={departmentMappings[srcDept] ?? srcDept}
                        onChange={(e) => setDepartmentMappings((prev) => ({ ...prev, [srcDept]: e.target.value }))}
                        className="w-40 h-8 px-2 rounded bg-[#16161A] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      />
                    </div>
                  ))}
                </div>
                <datalist id="gymos-existing-depts">
                  {staffOptions.existingDepartments.map((d) => <option key={d} value={d} />)}
                </datalist>
              </div>
            )}

            {staffOptions.extractedDesignations.length > 0 && (
              <div className="space-y-2">
                <span className="text-xs font-medium text-[#C2C5CC] block">
                  Map detected designations ({staffOptions.extractedDesignations.length})
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {staffOptions.extractedDesignations.map((srcDesig) => (
                    <div key={srcDesig} className="flex items-center gap-2 p-2.5 rounded-[6px] bg-[#111114] border border-[#2A2A32] text-xs">
                      <span className="font-medium text-[#F5F5F7] truncate flex-1">{srcDesig}</span>
                      <span className="text-[#9CA0A8]">→</span>
                      <input
                        type="text"
                        list="gymos-existing-desigs"
                        value={designationMappings[srcDesig] ?? srcDesig}
                        onChange={(e) => setDesignationMappings((prev) => ({ ...prev, [srcDesig]: e.target.value }))}
                        className="w-40 h-8 px-2 rounded bg-[#16161A] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      />
                    </div>
                  ))}
                </div>
                <datalist id="gymos-existing-desigs">
                  {staffOptions.existingDesignations.map((d) => <option key={d} value={d} />)}
                </datalist>
              </div>
            )}
          </div>

          {/* Biometric Migration Mode */}
          <div className="pt-5 border-t border-[#26262E] space-y-4">
            <div className="flex items-center gap-2">
              <Fingerprint className="w-4 h-4 text-[#F24B3D]" />
              <h2 className="text-base font-semibold text-[#F5F5F7]">Biometric migration configuration</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {BIOMETRIC_MODES.map((m) => {
                const active = staffBiometricMode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setStaffBiometricMode(m.value)}
                    className={`p-3.5 rounded-[6px] border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#D62E1F]/10 border-[#F24B3D] text-[#F5F5F7]'
                        : 'bg-[#111114] border-[#2A2A32] text-[#C2C5CC] hover:border-[#3A3A46]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#F5F5F7]">{m.title}</div>
                    <p className="text-[11px] text-[#9CA0A8] mt-1">{m.desc}</p>
                  </button>
                );
              })}
            </div>

            {staffBiometricMode !== 'IMPORT_ONLY' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {branchDevices.map((d) => {
                    const idStr = String(d._id);
                    const checked = selectedDeviceIds.includes(idStr);
                    const isOnline = (d.effectiveStatus || d.status) === 'ONLINE';
                    return (
                      <div
                        key={idStr}
                        onClick={() =>
                          setSelectedDeviceIds((prev) =>
                            prev.includes(idStr) ? prev.filter((x) => x !== idStr) : [...prev, idStr]
                          )
                        }
                        className={`p-3 rounded-[6px] border cursor-pointer ${
                          checked ? 'bg-[#1E1E24] border-[#F24B3D]' : 'bg-[#111114] border-[#2A2A32]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-[#F5F5F7]">{d.deviceName}</div>
                            <div className="text-[11px] text-[#9CA0A8]">{d.model || 'Biometric Terminal'}</div>
                          </div>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium ${isOnline ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'}`}>
                            {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                            {isOnline ? 'Online' : 'Offline'}
                          </span>
                        </div>
                        {staffBiometricMode === 'LINK_EXISTING' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDiscoverDeviceUsers(idStr);
                            }}
                            className="mt-2 text-[11px] text-[#F24B3D] hover:underline cursor-pointer"
                          >
                            {discoverBusy ? 'Fetching device users...' : 'Discover existing device users'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {discoveredUsers.length > 0 && (
                  <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32] text-xs space-y-1.5">
                    <span className="font-medium text-[#F5F5F7] block">
                      Discovered {discoveredUsers.length} existing user(s) on device
                    </span>
                    <div className="max-h-28 overflow-y-auto text-[11px] text-[#9CA0A8] space-y-1">
                      {discoveredUsers.slice(0, 15).map((u, idx) => (
                        <div key={idx} className="flex items-center justify-between">
                          <span className="font-mono text-[#F5F5F7]">PIN {u.biometricUserId}</span>
                          <span>{u.name || 'Unnamed'}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <label className="flex items-start gap-2.5 p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentConfirmed}
                    onChange={(e) => setConsentConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#3A3A46] text-[#D62E1F]"
                  />
                  <div className="text-xs">
                    <span className="font-medium text-[#F5F5F7] flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#F24B3D]" />
                      Confirm employee biometric authorization &amp; consent
                    </span>
                    <span className="text-[11px] text-[#9CA0A8] block mt-0.5">
                      Required before enabling biometric device access for migrated active employees. Inactive/resigned employees will not receive biometric access.
                    </span>
                  </div>
                </label>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="h-9 px-4 rounded-[6px] bg-[#1E1E24] border border-[#2A2A32] text-xs font-medium text-[#C2C5CC] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveConfigAndPreview}
              className="h-9 px-5 rounded-[6px] bg-[#D62E1F] hover:bg-[#BD2417] text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Validating...' : 'Validate & Preview'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: VALIDATION, CONFLICTS & PREVIEW */}
      {step === 4 && (
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-[8px] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#F5F5F7]">Validation &amp; migration preview</h2>
              <p className="text-xs text-[#9CA0A8]">Review conflicts and validation errors before importing.</p>
            </div>
            <button
              type="button"
              onClick={handleDownloadErrors}
              className="h-9 px-3 rounded-[6px] bg-[#1E1E24] border border-[#2A2A32] text-xs font-medium text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Error Report (CSV)
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Total Rows</span>
              <span className="text-lg font-bold text-[#F5F5F7]">{preview.totalRecords ?? stagingStats?.total ?? 0}</span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Valid</span>
              <span className="text-lg font-bold text-emerald-400">{preview.validRecords ?? 0}</span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Invalid</span>
              <span className="text-lg font-bold text-red-400">{preview.invalidRecords ?? 0}</span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Duplicates</span>
              <span className="text-lg font-bold text-amber-400">{preview.duplicateRecords ?? 0}</span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Existing Matches</span>
              <span className="text-lg font-bold text-sky-400">{preview.existingMembers ?? 0}</span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">PIN Conflicts</span>
              <span className="text-lg font-bold text-amber-400">{preview.idConflicts ?? 0}</span>
            </div>
          </div>

          {/* Filter + Table */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#9CA0A8] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={stagingSearch}
                onChange={(e) => {
                  setStagingSearch(e.target.value);
                  setStagingPage(1);
                }}
                placeholder="Search staged staff..."
                className="w-full h-8 pl-8 pr-2.5 rounded-[6px] bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
              />
            </div>
            {['ALL', 'NEW_MEMBER', 'EXISTING_MATCH', 'ID_CONFLICT', 'DUPLICATE', 'INVALID'].map((flt) => (
              <button
                key={flt}
                type="button"
                onClick={() => {
                  setStagingFilter(flt);
                  setStagingPage(1);
                }}
                className={`px-2.5 py-1 rounded-[6px] text-[11px] font-medium cursor-pointer ${
                  stagingFilter === flt ? 'bg-[#D62E1F] text-white' : 'bg-[#111114] text-[#C2C5CC] border border-[#2A2A32]'
                }`}
              >
                {flt.replace(/_/g, ' ')}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto border border-[#26262E] rounded-[6px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#111114] border-b border-[#26262E] text-[#9CA0A8]">
                  <th className="py-2.5 px-3">Row</th>
                  <th className="py-2.5 px-3">Employee</th>
                  <th className="py-2.5 px-3">Dept / Designation</th>
                  <th className="py-2.5 px-3">Machine PIN</th>
                  <th className="py-2.5 px-3">Status &amp; Evidence</th>
                  <th className="py-2.5 px-3 text-right">Resolution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#202027]">
                {stagingRecords.map((r) => {
                  const d = r.normalizedData || {};
                  return (
                    <tr key={r._id} className="hover:bg-[#1E1E24]/50">
                      <td className="py-2.5 px-3 font-mono text-[#9CA0A8]">#{r.rowIndex + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#F5F5F7]">{d.fullName || '—'}</div>
                        <div className="text-[11px] text-[#9CA0A8]">{d.phone || '—'}</div>
                      </td>
                      <td className="py-2.5 px-3 text-[#C2C5CC]">
                        {d.department || '—'} • {d.designation || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#F5F5F7]">{d.biometricPin || '—'}</td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${r.validationStatus === 'VALID' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
                          {r.validationStatus}
                        </span>
                        {r.validationErrors?.length > 0 && (
                          <div className="text-[11px] text-red-400 mt-0.5">{r.validationErrors.join(' ')}</div>
                        )}
                        {r.matchEvidence?.length > 0 && (
                          <div className="text-[11px] text-amber-300 mt-0.5">{r.matchEvidence.join(' ')}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <select
                          value={r.resolutionAction || 'PENDING'}
                          onChange={(e) => handleResolveRecord(r._id, e.target.value)}
                          className="h-8 px-2 rounded bg-[#111114] border border-[#2A2A32] text-[11px] text-[#F5F5F7]"
                        >
                          <option value="CREATE_NEW">Create New</option>
                          <option value="LINK_EXISTING">Link Existing</option>
                          <option value="UPDATE_EXISTING">Update Existing</option>
                          <option value="SKIP">Skip</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="h-9 px-4 rounded-[6px] bg-[#1E1E24] border border-[#2A2A32] text-xs font-medium text-[#C2C5CC] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy || (preview.recordsRequiringReview || 0) > 0}
              onClick={handleExecuteImport}
              className="h-9 px-5 rounded-[6px] bg-[#D62E1F] hover:bg-[#BD2417] text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {busy ? 'Starting Import...' : 'Confirm & Import Staff'}
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: PROGRESS & FINAL REPORT */}
      {step === 5 && (
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-[8px] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#F5F5F7]">Staff migration progress &amp; report</h2>
              <p className="text-xs text-[#9CA0A8]">
                Status: <span className="font-mono text-[#F5F5F7]">{session?.status}</span> • Stage:{' '}
                <span className="font-mono">{progress.stage || 'COMPLETE'}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => session && loadSessionState(session._id)}
              className="h-8 px-3 rounded-[6px] bg-[#1E1E24] border border-[#2A2A32] text-xs text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>

          <div className="w-full h-2.5 rounded-full bg-[#111114] overflow-hidden">
            <div className="h-full bg-[#D62E1F] transition-all" style={{ width: `${pct}%` }} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Imported / Updated</span>
              <span className="text-lg font-bold text-emerald-400">{progress.succeeded || 0}</span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Skipped</span>
              <span className="text-lg font-bold text-amber-400">{progress.skipped || 0}</span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Failed</span>
              <span className="text-lg font-bold text-red-400">{progress.failed || 0}</span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Biometric Linked</span>
              <span className="text-lg font-bold text-cyan-400">{biometricSyncSummary?.totalAssociations || 0}</span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Sync Pending</span>
              <span className="text-lg font-bold text-sky-400">
                {(biometricSyncSummary?.queued || 0) + (biometricSyncSummary?.synchronizing || 0)}
              </span>
            </div>
            <div className="p-3 rounded-[6px] bg-[#111114] border border-[#2A2A32]">
              <span className="text-[#9CA0A8] block">Sync Confirmed / Failed</span>
              <span className="text-lg font-bold text-[#F5F5F7]">
                {biometricSyncSummary?.acknowledged || 0} /{' '}
                <span className="text-red-400">{biometricSyncSummary?.failed || 0}</span>
              </span>
            </div>
          </div>

          {(biometricSyncSummary?.failed || 0) > 0 && session && (
            <div className="flex items-center justify-between p-3 rounded-[6px] bg-red-500/10 border border-red-500/30 text-xs text-red-200">
              <span>{biometricSyncSummary.failed} biometric device synchronization job(s) failed.</span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await migrationService.retryBiometricSync(session._id);
                    await loadSessionState(session._id);
                    setNotice('Retried failed biometric synchronization jobs.');
                  } catch (err) {
                    setError(err.message || 'Retry failed.');
                  }
                }}
                className="h-8 px-3 rounded-[6px] bg-red-600 hover:bg-red-500 text-white font-medium cursor-pointer"
              >
                Retry Failed Sync
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={handleDownloadErrors}
              className="h-9 px-3.5 rounded-[6px] bg-[#1E1E24] border border-[#2A2A32] text-xs font-medium text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Report (CSV)
            </button>
            <button
              type="button"
              onClick={onBackToEntry}
              className="h-9 px-4 rounded-[6px] bg-[#D62E1F] text-xs font-medium text-white cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
