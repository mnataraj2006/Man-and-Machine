import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Upload,
  Download,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Building2,
  Fingerprint,
  FileSpreadsheet,
  Play,
  ShieldCheck,
  Search,
  Check,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  Users,
  X,
  Info,
  CheckSquare,
  Square,
} from 'lucide-react';
import { migrationService } from '../../services/migrationService.js';
import ConflictResolutionDrawer from './Migration/ConflictResolutionDrawer.jsx';
import MigrationResultsPanel from './MigrationResultsPanel.jsx';
import MigrationHistoryTable from './MigrationHistoryTable.jsx';
import DeviceConnectivityBadge, { resolveDeviceConnectivity } from './DeviceConnectivityBadge.jsx';

const STAFF_STEPS = [
  { id: 1, title: 'Upload File', shortTitle: 'Upload' },
  { id: 2, title: 'Map Fields', shortTitle: 'Map' },
  { id: 3, title: 'Select Devices', shortTitle: 'Devices' },
  { id: 4, title: 'Review Employees', shortTitle: 'Review' },
  { id: 5, title: 'Confirm & Import', shortTitle: 'Confirm' },
  { id: 6, title: 'Migration Results', shortTitle: 'Results' },
];

const STAFF_TARGET_FIELDS = [
  { key: '__IGNORE__', label: 'Ignore column', group: 'Other', required: false },
  { key: 'fullName', label: 'Full Name', group: 'Personal', required: true },
  { key: 'legacyEmployeeId', label: 'Source Employee ID', group: 'Personal', required: false },
  { key: 'phone', label: 'Phone Number', group: 'Personal', required: false },
  { key: 'email', label: 'Email Address', group: 'Personal', required: false },
  { key: 'gender', label: 'Gender', group: 'Personal', required: false },
  { key: 'dateOfBirth', label: 'Date of Birth', group: 'Personal', required: false },
  { key: 'address', label: 'Residential Address', group: 'Personal', required: false },
  { key: 'branchName', label: 'Branch', group: 'Employment', required: false },
  { key: 'department', label: 'Department', group: 'Employment', required: false },
  { key: 'designation', label: 'Designation / Title', group: 'Employment', required: false },
  { key: 'employeeRole', label: 'Employee Role', group: 'Employment', required: false },
  { key: 'joiningDate', label: 'Joining Date', group: 'Employment', required: false },
  { key: 'employmentType', label: 'Employment Type', group: 'Employment', required: false },
  { key: 'employmentStatus', label: 'Employment Status', group: 'Employment', required: false },
  { key: 'exitDate', label: 'Exit Date', group: 'Employment', required: false },
  { key: 'salary', label: 'Salary', group: 'Employment', required: false },
  { key: 'biometricPin', label: 'Biometric Machine PIN', group: 'Biometric', required: false },
  { key: 'deviceSerial', label: 'Biometric Device Serial', group: 'Biometric', required: false },
  { key: 'deviceName', label: 'Biometric Device Name', group: 'Biometric', required: false },
];

const REQUIRED_FIELD_KEYS = ['fullName'];

const BIOMETRIC_MODES = [
  {
    value: 'IMPORT_ONLY',
    title: 'Import employees only',
    desc: 'Create employee records in GymOS without configuring biometric device access right now.',
  },
  {
    value: 'LINK_EXISTING',
    title: 'Link existing biometric users',
    desc: 'Match imported employees to existing machine PINs already enrolled on your devices.',
  },
  {
    value: 'CREATE_NEW',
    title: 'Create new biometric users',
    desc: 'Queue registration commands on selected devices using original PINs (or auto-allocated PINs if blank).',
  },
];

const RESOLUTION_LABELS = {
  CREATE_NEW: 'Create new employee',
  LINK_EXISTING: 'Link existing employee',
  UPDATE_EXISTING: 'Update existing employee',
  SKIP: 'Skip record',
  PENDING: 'Needs review',
};

const MATCH_STATUS_LABELS = {
  NEW_MEMBER: 'New employee',
  VERIFIED_MATCH: 'Existing employee match',
  SUGGESTED_MATCH: 'Possible existing match',
  PIN_CONFLICT: 'Biometric PIN conflict',
  DEVICE_CONFLICT: 'Device PIN conflict',
  DEVICE_PIN_INCOMPATIBLE: 'Device PIN incompatible',
  DEVICE_PIN_ALREADY_EXISTS: 'PIN already exists on device',
  PIN_ASSIGNED_TO_ACTIVE_MEMBER: 'PIN assigned to active member',
  PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE: 'PIN assigned to active employee',
  EXISTING_DEVICE_USER_MATCH: 'Matches existing device user',
  STALE_DEVICE_ASSOCIATION: 'Pending device deletion',
  DUPLICATE_SOURCE_PIN: 'Duplicate PIN in file',
  EXISTING_CONFLICT: 'ID / contact conflict',
  ARCHIVED_MATCH: 'Previously deleted employee',
  MANUAL_REVIEW: 'Needs attention',
};

const TOKEN_KEY = 'mm_auth_token';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function formatFileSize(bytes) {
  if (!bytes || !Number.isFinite(bytes)) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function StaffMigrationWizard({
  initialSessionId = null,
  initialWizardOpen = false,
  branches = [],
  devices = [],
  sessions = [],
  defaultBranchId = '',
  onOpenStaffSession,
  onBackToEntry,
  onDownloadTemplate,
}) {
  const [mode, setMode] = useState(initialSessionId || initialWizardOpen ? 'wizard' : 'landing');
  const [step, setStep] = useState(1);
  const [session, setSession] = useState(null);
  const [file, setFile] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [sessionName, setSessionName] = useState(() => `Employee Migration ${new Date().toLocaleDateString('en-IN')}`);
  const fileInputRef = useRef(null);

  // Mapping state
  const [columnMapping, setColumnMapping] = useState({});
  const [autoDetectedMapping, setAutoDetectedMapping] = useState({});
  const [mappingSearch, setMappingSearch] = useState('');

  // Branch & Org mapping state
  const [destinationBranchId, setDestinationBranchId] = useState(defaultBranchId || branches[0]?._id || '');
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
  const [showOrgMappings, setShowOrgMappings] = useState(false);

  // Biometric device selection state
  const [staffBiometricMode, setStaffBiometricMode] = useState('IMPORT_ONLY');
  const [selectedDeviceIds, setSelectedDeviceIds] = useState([]);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [discoveredUsers, setDiscoveredUsers] = useState([]);
  const [discoverBusy, setDiscoverBusy] = useState(false);

  // Review Employees (Staging) state
  const [stagingRecords, setStagingRecords] = useState([]);
  const [conflictDrawerRecordId, setConflictDrawerRecordId] = useState(null);
  const [stagingStats, setStagingStats] = useState(null);
  const [stagingFilter, setStagingFilter] = useState('ALL');
  const [stagingSearch, setStagingSearch] = useState('');
  const [stagingPage, setStagingPage] = useState(1);
  const [stagingTotalPages, setStagingTotalPages] = useState(1);
  const [expandedRowId, setExpandedRowId] = useState(null);
  const [previewData, setPreviewData] = useState(null);

  // Results state
  const [biometricSyncSummary, setBiometricSyncSummary] = useState(null);

  const [busy, setBusy] = useState(false);
  const [initialLoading, setInitialLoading] = useState(Boolean(initialSessionId));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const staffSessions = useMemo(
    () =>
      (sessions || []).filter(
        (s) =>
          s.migrationType === 'STAFF' ||
          (s.sources || []).some((src) => src.category === 'EMPLOYEES')
      ),
    [sessions]
  );

  const landingStats = useMemo(() => {
    let totalImported = 0;
    let completed = 0;
    let pending = 0;
    let pendingSync = 0;
    let failedSync = 0;
    for (const s of staffSessions) {
      if (s.status !== 'ROLLED_BACK') {
        totalImported += Number(s.progress?.succeeded || 0);
      }
      if (s.status === 'COMPLETED') completed += 1;
      else if (!['FAILED', 'CANCELLED', 'ROLLED_BACK'].includes(s.status)) pending += 1;
      pendingSync += Number(s.biometricSyncSummary?.queued || 0) + Number(s.biometricSyncSummary?.processing ?? s.biometricSyncSummary?.synchronizing ?? 0);
      failedSync += Number(s.biometricSyncSummary?.failed || 0);
    }
    return { totalImported, completed, pending, pendingSync, failedSync };
  }, [staffSessions]);

  const loadSessionState = useCallback(
    async (sid, pageOverride = null) => {
      if (!sid) return null;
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
          setAutoDetectedMapping((prev) => (Object.keys(prev).length ? prev : s.columnMappings[empSource.sourceId]));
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

        if (optRes) setStaffOptions(optRes);
        setStagingRecords(stgRes.records || []);
        setStagingStats(stgRes.stats || null);
        setStagingTotalPages(stgRes.totalPages || 1);
        setPreviewData(s.previewSummary || null);
        setBiometricSyncSummary(syncRes?.biometricSyncSummary || s.biometricSyncSummary || null);
        return s;
      } catch (err) {
        setError(err.message || 'Unable to load employee migration session.');
        return null;
      }
    },
    [stagingPage, stagingFilter, stagingSearch]
  );

  useEffect(() => {
    if (initialSessionId) {
      setMode('wizard');
      setInitialLoading(true);
      loadSessionState(initialSessionId)
        .then(async (s) => {
          if (!s) return;
          if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK', 'RUNNING'].includes(s.status)) {
            setStep(6);
          } else if (s.status === 'READY' || s.status === 'APPROVED') {
            setStep(5);
          } else if (s.status === 'REVIEW_REQUIRED') {
            const empSrc = (s.sources || []).find((src) => src.category === 'EMPLOYEES');
            if (empSrc) {
              await migrationService.restageSession(s._id, { sourceId: empSrc.sourceId }).catch(() => {});
              const prevRes = await migrationService.generatePreview(s._id).catch(() => null);
              if (prevRes?.previewSummary) setPreviewData(prevRes.previewSummary);
              await loadSessionState(s._id, 1);
            }
            setStep(4);
          } else if ((s.sources || []).some((src) => src.category === 'EMPLOYEES')) {
            setStep(2);
          } else {
            setStep(1);
          }
        })
        .finally(() => setInitialLoading(false));
    } else {
      setInitialLoading(false);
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

  const activeDevices = useMemo(
    () => devices.filter((d) => d.isActive !== false && d.status !== 'DISABLED'),
    [devices]
  );

  const devicesByBranch = useMemo(() => {
    const branchMap = new Map(branches.map((b) => [String(b._id), b]));
    const groups = new Map();
    for (const d of activeDevices) {
      const bId = String(d.branchId?._id || d.branchId || 'unassigned');
      if (destinationBranchId && bId !== String(destinationBranchId)) continue;
      if (!groups.has(bId)) {
        const br = branchMap.get(bId);
        groups.set(bId, {
          branchId: bId,
          branchName: br ? `${br.city || br.name}${br.code ? ` (${br.code})` : ''}` : 'Selected Branch',
          items: [],
        });
      }
      groups.get(bId).items.push(d);
    }
    return Array.from(groups.values());
  }, [activeDevices, branches, destinationBranchId]);

  const mappingStats = useMemo(() => {
    const headers = empSource?.headers || [];
    const mappedValues = Object.values(columnMapping).filter((v) => v && v !== '__IGNORE__');
    const mappedSet = new Set(mappedValues);
    const missingRequired = REQUIRED_FIELD_KEYS.filter((k) => !mappedSet.has(k));
    const mappedCount = headers.filter((h) => columnMapping[h] && columnMapping[h] !== '__IGNORE__').length;
    const unmappedCount = Math.max(0, headers.length - mappedCount);
    return {
      total: headers.length,
      mappedCount,
      unmappedCount,
      missingRequired,
      mappedSet,
    };
  }, [empSource, columnMapping]);

  const startFreshWizard = () => {
    setSession(null);
    setFile(null);
    setUploadProgress(0);
    setColumnMapping({});
    setAutoDetectedMapping({});
    setStagingRecords([]);
    setStagingStats(null);
    setPreviewData(null);
    setBiometricSyncSummary(null);
    setSelectedDeviceIds([]);
    setConsentConfirmed(false);
    setStaffBiometricMode('IMPORT_ONLY');
    setError('');
    setNotice('');
    setSessionName(`Employee Migration ${new Date().toLocaleDateString('en-IN')}`);
    setStep(1);
    setMode('wizard');
  };

  const handleFileSelection = (selected) => {
    setError('');
    setNotice('');
    if (!selected) {
      setFile(null);
      return;
    }
    const ext = String(selected.name || '').split('.').pop().toLowerCase();
    if (!['csv', 'xlsx', 'xls'].includes(ext)) {
      setError('Unsupported file format. Please upload a CSV, XLSX, or XLS file.');
      return;
    }
    if (selected.size > MAX_UPLOAD_BYTES) {
      setError(`File exceeds the ${formatFileSize(MAX_UPLOAD_BYTES)} limit. Split the file and try again.`);
      return;
    }
    setFile(selected);
  };

  // Step 1 -> Step 2
  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file || busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    setUploadProgress(25);
    try {
      let sid = session?._id;
      if (!sid) {
        const created = await migrationService.createSession({
          name: sessionName.trim() || 'Employee Migration',
          migrationType: 'STAFF',
          scenario: 'SOFTWARE_ONLY',
          branchId: destinationBranchId || null,
        });
        sid = created.session._id;
      }

      setUploadProgress(65);
      const upRes = await migrationService.uploadSourceFile(sid, {
        file,
        category: 'EMPLOYEES',
      });
      setUploadProgress(100);

      const autoMap =
        upRes.mappingResult?.mappings ||
        upRes.session?.columnMappings?.[upRes.sourceId] ||
        upRes.suggestedMapping ||
        {};
      setColumnMapping(autoMap);
      setAutoDetectedMapping(autoMap);
      await loadSessionState(sid, 1);
      const mappedTargets = Object.values(autoMap || {});
      if ((mappedTargets.includes('biometricPin') || mappedTargets.includes('legacyEmployeeId')) && devices.length > 0) {
        setStaffBiometricMode((prev) => (prev === 'IMPORT_ONLY' ? 'CREATE_NEW' : prev));
      }
      setNotice(`Detected ${upRes.rowCount || 0} employee record(s) from ${file.name}.`);
      setStep(2);
    } catch (err) {
      setUploadProgress(0);
      setError(err.message || 'Could not process the uploaded employee file.');
    } finally {
      setBusy(false);
    }
  };

  // Step 2 -> Step 3 (Select Biometric Devices)
  const handleSaveMappingAndReview = async () => {
    if (!session || !empSource || busy) return;
    if (mappingStats.missingRequired.length > 0) {
      setError('Please map the Full Name column before continuing.');
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await migrationService.updateConfig(session._id, {
        columnMappings: { [empSource.sourceId]: columnMapping },
        config: {
          destinationBranchId: destinationBranchId || null,
          staffBiometricMode,
          useEmployeeIdAsBiometricPin: true,
          departmentMappings,
          designationMappings,
          branchMappings,
        },
        currentStep: 3,
      });
      await loadSessionState(session._id, 1);
      setStep(3);
    } catch (err) {
      setError(err.message || 'Failed to save field mappings.');
    } finally {
      setBusy(false);
    }
  };

  // Step 4 -> Step 5 (save branch/org mappings & refresh preview)
  const handleContinueToDevices = async () => {
    if (!session || busy) return;
    setError('');
    setBusy(true);
    try {
      await migrationService.updateConfig(session._id, {
        config: {
          destinationBranchId: destinationBranchId || null,
          departmentMappings,
          designationMappings,
          branchMappings,
        },
        currentStep: 5,
      });
      if (empSource && showOrgMappings) {
        await migrationService.restageSession(session._id, { sourceId: empSource.sourceId });
      }
      const prevRes = await migrationService.generatePreview(session._id);
      setPreviewData(prevRes.previewSummary || null);
      await loadSessionState(session._id);
      setStep(5);
    } catch (err) {
      setError(err.message || 'Failed to save employee review configuration.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevalidateEmployees = async () => {
    if (!session || !empSource || busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await migrationService.restageSession(session._id, { sourceId: empSource.sourceId });
      const prevRes = await migrationService.generatePreview(session._id);
      setPreviewData(prevRes.previewSummary || null);
      await loadSessionState(session._id, 1);
      setNotice('Employee validation refreshed against selected biometric devices.');
    } catch (err) {
      setError(err.message || 'Failed to revalidate employees.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveRecord = async (recordId, resolutionAction) => {
    if (!session) return;
    setError('');
    try {
      await migrationService.resolveConflict(session._id, recordId, { action: resolutionAction });
      const prevRes = await migrationService.generatePreview(session._id);
      setPreviewData(prevRes.previewSummary || null);
      await loadSessionState(session._id);
    } catch (err) {
      setError(err.message || 'Could not update record resolution.');
    }
  };

  const handleToggleSelectAllEligible = async (selectAll) => {
    if (!session || busy) return;
    const eligibleOnPage = stagingRecords.filter(
      (r) => r.validationStatus === 'VALID' && r.resolutionAction !== 'PENDING'
    );
    if (eligibleOnPage.length === 0) return;
    setBusy(true);
    setError('');
    try {
      for (const r of eligibleOnPage) {
        const targetAction = selectAll
          ? (r.matchedEmployeeId ? 'LINK_EXISTING' : 'CREATE_NEW')
          : 'SKIP';
        if (r.resolutionAction !== targetAction) {
          await migrationService.resolveConflict(session._id, r._id, { action: targetAction });
        }
      }
      const prevRes = await migrationService.generatePreview(session._id);
      setPreviewData(prevRes.previewSummary || null);
      await loadSessionState(session._id);
    } catch (err) {
      setError(err.message || 'Failed to update employee selection.');
    } finally {
      setBusy(false);
    }
  };

  const handleDiscoverDeviceUsers = async (deviceId) => {
    if (!deviceId || discoverBusy) return;
    setDiscoverBusy(true);
    setError('');
    try {
      await migrationService.requestDeviceDiscovery(deviceId);
      const res = await migrationService.getDeviceDiscoveredUsers(deviceId);
      setDiscoveredUsers(res.users || []);
      setNotice(`Retrieved ${res.users?.length || 0} existing user(s) from the device.`);
    } catch (err) {
      setError(err.message || 'Device user discovery failed.');
    } finally {
      setDiscoverBusy(false);
    }
  };

  // Step 3 -> Step 4 (Validate against selected devices and review employees)
  const handleSaveDevicesAndConfirm = async () => {
    if (!session || busy) return;
    if (staffBiometricMode !== 'IMPORT_ONLY') {
      if (selectedDeviceIds.length === 0) {
        setError('Select at least one biometric device or choose "Import employees only".');
        return;
      }
      if (!consentConfirmed) {
        setError('Please confirm employee biometric authorization and consent before continuing.');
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
          selectedDeviceIds: staffBiometricMode === 'IMPORT_ONLY' ? [] : selectedDeviceIds,
          syncBiometricsAfterMigration: staffBiometricMode !== 'IMPORT_ONLY',
          staffBiometricConsentConfirmed: consentConfirmed,
          useEmployeeIdAsBiometricPin: true,
          departmentMappings,
          designationMappings,
          branchMappings,
        },
        currentStep: 4,
      });
      if (empSource) {
        await migrationService.restageSession(session._id, { sourceId: empSource.sourceId });
      }
      const prevRes = await migrationService.generatePreview(session._id);
      setPreviewData(prevRes.previewSummary || null);
      await loadSessionState(session._id, 1);
      setStep(4);
    } catch (err) {
      setError(err.message || 'Failed to validate employees against selected devices.');
    } finally {
      setBusy(false);
    }
  };

  // Step 5 -> Step 6 (Execute)
  const handleExecuteImport = async () => {
    if (!session || busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await migrationService.generatePreview(session._id);
      await migrationService.approveSession(session._id, 'Approved by administrator for Employee Migration');
      await migrationService.executeSession(session._id);
      await loadSessionState(session._id);
      setStep(6);
      setNotice('Employee migration started.');
    } catch (err) {
      setError(err.message || 'Failed to start employee migration.');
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
      a.download = `employee-migration-errors-${session._id}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Could not download error report.');
    }
  };

  const preview = previewData || session?.previewSummary || {};
  const progress = session?.progress || {};
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;

  const branchDevicesFlat = useMemo(
    () => devicesByBranch.flatMap((g) => g.items),
    [devicesByBranch]
  );

  const selectedDevicesInfo = useMemo(
    () => activeDevices.filter((d) => selectedDeviceIds.includes(String(d._id))),
    [activeDevices, selectedDeviceIds]
  );

  const hasOfflineSelectedDevice = useMemo(
    () => selectedDevicesInfo.some((d) => resolveDeviceConnectivity(d).state !== 'ONLINE'),
    [selectedDevicesInfo]
  );

  const filteredHeaders = useMemo(() => {
    const headers = empSource?.headers || [];
    if (!mappingSearch.trim()) return headers;
    const q = mappingSearch.trim().toLowerCase();
    return headers.filter((h) => h.toLowerCase().includes(q));
  }, [empSource, mappingSearch]);

  if (initialLoading) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-6 space-y-4 animate-pulse">
        <div className="h-5 w-48 bg-slate-200 rounded" />
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-9 bg-[var(--bg-muted)] rounded-md" />
          ))}
        </div>
        <div className="h-44 bg-[var(--bg-muted)] rounded-lg" />
      </div>
    );
  }

  // LANDING PAGE
  if (mode === 'landing') {
    return (
      <div className="space-y-5">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">Employee Migration</h2>
            <p className="text-xs text-[var(--text-secondary)] max-w-2xl">
              Import your gym staff from spreadsheets, preserve their original biometric machine PINs, and synchronize access across selected biometric devices.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onDownloadTemplate && (
              <button
                type="button"
                onClick={() => onDownloadTemplate('EMPLOYEES', 'xlsx')}
                className="px-3.5 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Template</span>
              </button>
            )}
            <button
              type="button"
              onClick={startFreshWizard}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Employees</span>
            </button>
          </div>
        </div>

        {/* Compact Summary Metrics from existing API data */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Historical Imports</div>
            <div className="text-xl font-semibold text-[var(--text-primary)] mt-1">{landingStats.totalImported}</div>
            <div className="text-[10px] text-slate-400 mt-0.5">Cumulative (excl. rolled back)</div>
          </div>
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Completed Migrations</div>
            <div className="text-xl font-semibold text-emerald-700 mt-1">{landingStats.completed}</div>
          </div>
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Pending Migrations</div>
            <div className="text-xl font-semibold text-[var(--text-primary)] mt-1">{landingStats.pending}</div>
          </div>
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Pending Biometric Sync</div>
            <div className="text-xl font-semibold text-blue-700 mt-1">{landingStats.pendingSync}</div>
          </div>
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 col-span-2 sm:col-span-1">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Failed Synchronization</div>
            <div className={`text-xl font-semibold mt-1 ${landingStats.failedSync > 0 ? 'text-red-700' : 'text-[var(--text-primary)]'}`}>
              {landingStats.failedSync}
            </div>
          </div>
        </div>

        {/* Employee Migration History */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Employee Migration History</h3>
            {onBackToEntry && (
              <button
                type="button"
                onClick={onBackToEntry}
                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All Migration Options</span>
              </button>
            )}
          </div>
          {staffSessions.length === 0 ? (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-8 text-center space-y-2">
              <Users className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-sm font-medium text-[var(--text-primary)]">No employee migrations yet</div>
              <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                Click &ldquo;Import Employees&rdquo; above to upload a CSV or Excel roster and map your employee records.
              </p>
            </div>
          ) : (
            <MigrationHistoryTable
              sessions={staffSessions}
              branches={branches}
              onOpenSession={(s) => {
                if (onOpenStaffSession) onOpenStaffSession(s._id);
                setMode('wizard');
                loadSessionState(s._id).then((loaded) => {
                  if (!loaded) return;
                  if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK', 'RUNNING'].includes(loaded.status)) {
                    setStep(6);
                  } else if (loaded.status === 'READY' || loaded.status === 'APPROVED') {
                    setStep(5);
                  } else if (loaded.status === 'REVIEW_REQUIRED') {
                    setStep(3);
                  } else if ((loaded.sources || []).some((src) => src.category === 'EMPLOYEES')) {
                    setStep(2);
                  } else {
                    setStep(1);
                  }
                });
              }}
            />
          )}
        </div>
      </div>
    );
  }

  // 6-STEP WIZARD
  const canNavigateToStep = (targetStepId) => {
    if (!session) return targetStepId === 1;
    if (session.status === 'RUNNING') return targetStepId === 6;
    if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK'].includes(session.status)) {
      return targetStepId === 6;
    }
    if (targetStepId <= step) return true;
    return false;
  };

  return (
    <div className="space-y-4">
      {/* Compact Wizard Header */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (staffSessions.length > 0 || !onBackToEntry) {
                setMode('landing');
              } else {
                onBackToEntry();
              }
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <span className="text-slate-300">|</span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {session ? session.name : 'New Employee Migration'}
            </h2>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <span className="font-medium text-[var(--text-secondary)]">
            Step {step} of {STAFF_STEPS.length}:
          </span>
          <span>{STAFF_STEPS[step - 1]?.title}</span>
        </div>
      </div>

      {/* Horizontal Stepper (Desktop) & Compact Indicator (Mobile) */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
        <div className="hidden md:grid grid-cols-6 gap-2">
          {STAFF_STEPS.map((st) => {
            const isCurrent = step === st.id;
            const isCompleted = step > st.id || (st.id === 6 && session?.status === 'COMPLETED');
            const clickable = canNavigateToStep(st.id);
            return (
              <button
                key={st.id}
                type="button"
                disabled={!clickable}
                onClick={() => clickable && setStep(st.id)}
                className={`px-3 py-2 rounded-md border text-left transition-colors flex items-center gap-2 ${
                  isCurrent
                    ? 'border-[var(--accent-solid)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : isCompleted
                      ? 'border-emerald-200 bg-emerald-50/50 text-emerald-800 cursor-pointer hover:bg-emerald-50'
                      : 'border-[var(--border-primary)] bg-[var(--bg-card)] text-slate-400 disabled:cursor-not-allowed'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0 ${
                    isCurrent
                      ? 'bg-[var(--accent-solid)] text-[var(--accent-foreground)]'
                      : isCompleted
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[var(--bg-muted)] text-[var(--text-muted)]'
                  }`}
                >
                  {isCompleted && !isCurrent ? <Check className="w-3 h-3" /> : st.id}
                </span>
                <span className="text-xs font-medium truncate">{st.title}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile Compact Stepper */}
        <div className="md:hidden space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--text-primary)]">
              {step}. {STAFF_STEPS[step - 1]?.title}
            </span>
            <span className="text-[var(--text-muted)]">
              {step} / {STAFF_STEPS.length}
            </span>
          </div>
          <div className="grid grid-cols-6 gap-1">
            {STAFF_STEPS.map((st) => (
              <div
                key={st.id}
                className={`h-1.5 rounded-full ${
                  step > st.id
                    ? 'bg-emerald-500'
                    : step === st.id
                      ? 'bg-[var(--accent-solid)]'
                      : 'bg-slate-200'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Inline Feedback Banners */}
      {error && (
        <div className="px-4 py-3 rounded-md bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-center justify-between gap-2" role="alert">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="text-red-500 hover:text-red-700 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice('')} className="text-emerald-600 hover:text-emerald-800 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* STEP 1: UPLOAD FILE */}
      {step === 1 && (
        <form onSubmit={handleUpload} className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-secondary)]">
            <div>
              <h3 className="text-base font-semibold text-[var(--text-primary)]">Upload employee roster</h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Upload a CSV or Excel export from your previous system. Original biometric PINs (including leading zeros like 00101) are preserved.
              </p>
            </div>
            {onDownloadTemplate && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onDownloadTemplate('EMPLOYEES', 'xlsx')}
                  className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>XLSX Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadTemplate('EMPLOYEES', 'csv')}
                  className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV Template</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Migration name</label>
              <input
                type="text"
                value={sessionName}
                onChange={(e) => setSessionName(e.target.value)}
                placeholder="e.g. Main Branch Staff Import"
                className="w-full h-9 px-3 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Default branch</label>
              <select
                value={destinationBranchId}
                onChange={(e) => setDestinationBranchId(e.target.value)}
                className="w-full h-9 px-3 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              >
                <option value="">Select default branch</option>
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.city || b.name} {b.code ? `(${b.code})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Drag & Drop Area */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const dropped = e.dataTransfer?.files?.[0];
              if (dropped) handleFileSelection(dropped);
            }}
            className={`rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
              dragActive
                ? 'border-[var(--accent-solid)] bg-[var(--bg-elevated)]'
                : 'border-[var(--border-primary)] bg-[var(--bg-elevated)]/50 hover:border-slate-400'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(e) => handleFileSelection(e.target.files?.[0] || null)}
              className="hidden"
            />
            <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />

            {file ? (
              <div className="space-y-2">
                <div className="text-sm font-medium text-[var(--text-primary)]">{file.name}</div>
                <div className="text-xs text-[var(--text-muted)]">{formatFileSize(file.size)}</div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                  >
                    Replace File
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null);
                      setUploadProgress(0);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-red-50 text-xs font-medium text-red-600 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  Drag and drop your employee file here
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Supports CSV, XLSX, and XLS files up to 10 MB.
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                  >
                    Browse Files
                  </button>
                </div>
              </div>
            )}
          </div>

          {busy && uploadProgress > 0 && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                <span>Uploading and detecting employee columns...</span>
                <span className="font-mono">{uploadProgress}%</span>
              </div>
              <div className="w-full h-1.5 bg-[var(--bg-muted)] rounded-full overflow-hidden">
                <div className="h-full bg-[var(--accent-solid)] transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
              </div>
            </div>
          )}

          {empSource && !file && (
            <div className="px-3.5 py-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">
                Currently loaded: <strong className="text-[var(--text-primary)]">{empSource.fileName}</strong> ({empSource.rowCount || 0} employee records)
              </span>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="text-[var(--accent-primary)] font-medium hover:underline cursor-pointer"
              >
                Continue with current file →
              </button>
            </div>
          )}

          <div className="px-3.5 py-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] flex items-start gap-2">
            <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Include at least an employee name column. Including biometric machine PINs, phone numbers, and department/role columns helps GymOS detect duplicates and preserve device identities.
            </span>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[var(--border-secondary)]">
            <button
              type="button"
              onClick={() => setMode('landing')}
              className="px-4 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={!file || busy}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{busy ? 'Processing File...' : 'Upload & Continue'}</span>
            </button>
          </div>
        </form>
      )}

      {/* STEP 2: MAP FIELDS */}
      {step === 2 && empSource && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-secondary)]">
            <div>
              <h3 className="text-base font-semibold text-[var(--text-primary)]">Map employee fields</h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {empSource.fileName} • {empSource.rowCount || 0} rows • {empSource.headers?.length || 0} columns detected
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setColumnMapping(autoDetectedMapping)}
                className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Auto-map</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const cleared = {};
                  for (const h of empSource.headers || []) cleared[h] = '__IGNORE__';
                  setColumnMapping(cleared);
                }}
                className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {/* Mapping Summary Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
              <span className="text-[var(--text-muted)] block">Required Remaining</span>
              <span className={`text-base font-semibold mt-0.5 block ${mappingStats.missingRequired.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {mappingStats.missingRequired.length === 0 ? '0 (Ready)' : `${mappingStats.missingRequired.length} (Full Name)`}
              </span>
            </div>
            <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
              <span className="text-[var(--text-muted)] block">Mapped Fields</span>
              <span className="text-base font-semibold text-[var(--text-primary)] mt-0.5 block">{mappingStats.mappedCount}</span>
            </div>
            <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
              <span className="text-[var(--text-muted)] block">Ignored / Unmapped</span>
              <span className="text-base font-semibold text-[var(--text-primary)] mt-0.5 block">{mappingStats.unmappedCount}</span>
            </div>
            <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
              <span className="text-[var(--text-muted)] block">Biometric PIN Mapped</span>
              <span className="text-base font-semibold text-[var(--text-primary)] mt-0.5 block">
                {mappingStats.mappedSet.has('biometricPin') ? 'Yes' : 'No'}
              </span>
            </div>
          </div>

          {mappingStats.missingRequired.length > 0 && (
            <div className="px-3.5 py-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Map at least one column to <strong>Full Name</strong> to continue.</span>
            </div>
          )}

          <div className="relative max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={mappingSearch}
              onChange={(e) => setMappingSearch(e.target.value)}
              placeholder="Filter source columns..."
              className="w-full h-8 pl-8 pr-3 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
          </div>

          <div className="overflow-x-auto border border-[var(--border-primary)] rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                  <th className="py-2.5 px-3 font-medium">Source Column</th>
                  <th className="py-2.5 px-3 font-medium">Sample Source Value</th>
                  <th className="py-2.5 px-3 font-medium">GymOS Destination Field</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredHeaders.map((header) => {
                  const sampleVal = empSource.sampleRows?.[0]?.[header] ?? '';
                  const mappedKey = columnMapping[header] || '__IGNORE__';
                  const targetMeta = STAFF_TARGET_FIELDS.find((f) => f.key === mappedKey);
                  const isMapped = mappedKey !== '__IGNORE__';
                  const isReq = Boolean(targetMeta?.required);
                  return (
                    <tr key={header} className="hover:bg-[var(--bg-elevated)]">
                      <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">{header}</td>
                      <td className="py-2.5 px-3 text-[var(--text-muted)] truncate max-w-[220px] font-mono">
                        {String(sampleVal || '—')}
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={mappedKey}
                          onChange={(e) => setColumnMapping((prev) => ({ ...prev, [header]: e.target.value }))}
                          className="w-full max-w-xs h-8 px-2.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                        >
                          {STAFF_TARGET_FIELDS.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label}{f.required ? ' (Required)' : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${
                            isReq
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : isMapped
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border-[var(--border-primary)]'
                          }`}
                        >
                          {isReq ? 'Required mapped' : isMapped ? 'Mapped' : 'Ignored'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[var(--border-secondary)]">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-4 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy || mappingStats.missingRequired.length > 0}
              onClick={handleSaveMappingAndReview}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>{busy ? 'Saving...' : 'Continue to Select Devices'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: REVIEW EMPLOYEES */}
      {step === 4 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-secondary)]">
            <div>
              <h3 className="text-base font-semibold text-[var(--text-primary)]">Review employees</h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Verify employee details, resolve conflicts, and choose which records to import.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleRevalidateEmployees}
                className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-50 text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                <span>Revalidate</span>
              </button>
              <button
                type="button"
                onClick={() => setShowOrgMappings((v) => !v)}
                className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Branch &amp; Department Mapping</span>
                {showOrgMappings ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleDownloadErrors}
                className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Error Report</span>
              </button>
            </div>
          </div>

          {/* Optional Branch/Department/Designation Mapping Drawer */}
          {showOrgMappings && (
            <div className="p-4 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Default Branch</label>
                  <select
                    value={destinationBranchId}
                    onChange={(e) => setDestinationBranchId(e.target.value)}
                    className="w-full h-9 px-3 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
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
                  <span className="text-xs font-medium text-[var(--text-secondary)] block">
                    Departments ({staffOptions.extractedDepartments.length})
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {staffOptions.extractedDepartments.map((srcDept) => (
                      <div key={srcDept} className="flex items-center gap-2 p-2 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs">
                        <span className="font-medium text-[var(--text-secondary)] truncate flex-1">{srcDept}</span>
                        <span className="text-slate-400">→</span>
                        <input
                          type="text"
                          list="gymos-existing-depts"
                          value={departmentMappings[srcDept] ?? srcDept}
                          onChange={(e) => setDepartmentMappings((prev) => ({ ...prev, [srcDept]: e.target.value }))}
                          className="w-40 h-7 px-2 rounded border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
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
                  <span className="text-xs font-medium text-[var(--text-secondary)] block">
                    Designations ({staffOptions.extractedDesignations.length})
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {staffOptions.extractedDesignations.map((srcDesig) => (
                      <div key={srcDesig} className="flex items-center gap-2 p-2 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs">
                        <span className="font-medium text-[var(--text-secondary)] truncate flex-1">{srcDesig}</span>
                        <span className="text-slate-400">→</span>
                        <input
                          type="text"
                          list="gymos-existing-desigs"
                          value={designationMappings[srcDesig] ?? srcDesig}
                          onChange={(e) => setDesignationMappings((prev) => ({ ...prev, [srcDesig]: e.target.value }))}
                          className="w-40 h-7 px-2 rounded border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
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
          )}

          {/* Compact Summary Counts */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
              <span className="text-[var(--text-muted)] block">Total Employees</span>
              <span className="text-lg font-semibold text-[var(--text-primary)]">{preview.totalRecords ?? stagingStats?.total ?? 0}</span>
            </div>
            <div className="p-3 rounded-md bg-emerald-50/60 border border-emerald-200">
              <span className="text-emerald-700 block">Ready to Import</span>
              <span className="text-lg font-semibold text-emerald-800">
                {Math.max(0, (preview.validRecords ?? 0) - (preview.recordsToSkip ?? 0) - (preview.recordsRequiringReview ?? 0))}
              </span>
            </div>
            <div className="p-3 rounded-md bg-blue-50/60 border border-blue-200">
              <span className="text-blue-700 block">Existing Employees</span>
              <span className="text-lg font-semibold text-blue-800">{preview.existingMembers ?? 0}</span>
            </div>
            <div className="p-3 rounded-md bg-amber-50/60 border border-amber-200">
              <span className="text-amber-700 block">Requiring Attention</span>
              <span className="text-lg font-semibold text-amber-800">{preview.recordsRequiringReview ?? 0}</span>
            </div>
            <div className="p-3 rounded-md bg-red-50/60 border border-red-200 col-span-2 sm:col-span-1">
              <span className="text-red-700 block">Invalid / Duplicates</span>
              <span className="text-lg font-semibold text-red-800">
                {(preview.invalidRecords ?? 0) + (preview.duplicateRecords ?? 0)}
              </span>
            </div>
          </div>

          {/* Search, Filters & Bulk Selection */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] max-w-xs flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={stagingSearch}
                  onChange={(e) => {
                    setStagingSearch(e.target.value);
                    setStagingPage(1);
                  }}
                  placeholder="Search name, phone, email, or PIN..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
              {[
                { key: 'ALL', label: 'All' },
                { key: 'NEW_MEMBER', label: 'New' },
                { key: 'EXISTING_MATCH', label: 'Existing' },
                { key: 'ID_CONFLICT', label: 'PIN Conflicts' },
                { key: 'DUPLICATE', label: 'Duplicates' },
                { key: 'INVALID', label: 'Invalid' },
              ].map((flt) => (
                <button
                  key={flt.key}
                  type="button"
                  onClick={() => {
                    setStagingFilter(flt.key);
                    setStagingPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer border ${
                    stagingFilter === flt.key
                      ? 'bg-[var(--accent-solid)] text-[var(--accent-foreground)] border-[var(--accent-solid)]'
                      : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {flt.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleToggleSelectAllEligible(true)}
                className="px-2.5 py-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] font-medium cursor-pointer disabled:opacity-50"
              >
                Select All Eligible
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleToggleSelectAllEligible(false)}
                className="px-2.5 py-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer disabled:opacity-50"
              >
                Skip Page
              </button>
            </div>
          </div>

          {/* Employee Review Table */}
          <div className="overflow-x-auto border border-[var(--border-primary)] rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                  <th className="py-2.5 px-3 w-8">Include</th>
                  <th className="py-2.5 px-3 font-medium">Employee</th>
                  <th className="py-2.5 px-3 font-medium">Original PIN</th>
                  <th className="py-2.5 px-3 font-medium">Role / Dept</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium">Conflict / Validation</th>
                  <th className="py-2.5 px-3 font-medium text-right">Resolution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stagingRecords.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[var(--text-muted)]">
                      No employee records match this filter.
                    </td>
                  </tr>
                ) : (
                  stagingRecords.map((r) => {
                    const d = r.normalizedData || {};
                    const isIncluded = r.validationStatus === 'VALID' && r.resolutionAction !== 'SKIP';
                    const hasDetails = (r.validationErrors?.length || 0) > 0 || (r.matchEvidence?.length || 0) > 0;
                    const isExpanded = expandedRowId === r._id;
                    return (
                      <React.Fragment key={r._id}>
                        <tr className="hover:bg-[var(--bg-elevated)]">
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              disabled={r.validationStatus !== 'VALID'}
                              onClick={() =>
                                handleResolveRecord(
                                  r._id,
                                  isIncluded ? 'SKIP' : (r.matchedEmployeeId ? 'LINK_EXISTING' : 'CREATE_NEW')
                                )
                              }
                              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                              title={isIncluded ? 'Included in import' : 'Skipped'}
                            >
                              {isIncluded ? (
                                <CheckSquare className="w-4 h-4 text-[var(--accent-primary)]" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400" />
                              )}
                            </button>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-[var(--text-primary)]">{d.fullName || '—'}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {d.phone || d.email || 'No contact info'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[var(--text-primary)]">{d.biometricPin || '—'}</td>
                          <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                            <div>{d.designation || d.employeeRole || 'Staff'}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {d.department || 'General'} {d.branchName ? `• ${d.branchName}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${
                                r.validationStatus === 'VALID'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              {d.employmentStatus || 'ACTIVE'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-[11px] font-medium ${
                                  r.validationStatus !== 'VALID'
                                    ? 'text-red-700'
                                    : [
                                          'PIN_CONFLICT',
                                          'DEVICE_CONFLICT',
                                          'DEVICE_PIN_INCOMPATIBLE',
                                          'DEVICE_PIN_ALREADY_EXISTS',
                                          'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
                                          'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
                                          'STALE_DEVICE_ASSOCIATION',
                                          'EXISTING_CONFLICT',
                                          'ARCHIVED_MATCH',
                                        ].includes(r.matchStatus)
                                      ? 'text-amber-700'
                                      : 'text-[var(--text-secondary)]'
                                }`}
                              >
                                {r.validationStatus === 'INVALID'
                                  ? 'Invalid record'
                                  : r.validationStatus === 'DUPLICATE'
                                    ? 'Duplicate in file'
                                    : MATCH_STATUS_LABELS[r.matchStatus] || 'Ready'}
                              </span>
                              {hasDetails && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedRowId(isExpanded ? null : r._id)}
                                  className="text-[11px] text-[var(--accent-primary)] hover:underline cursor-pointer"
                                >
                                  {isExpanded ? 'Hide' : 'Details'}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConflictDrawerRecordId(r._id)}
                                className="h-8 px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                              >
                                {r.resolutionAction === 'PENDING' ? 'Resolve' : 'Details'}
                              </button>
                              <select
                                value={r.resolutionAction || 'PENDING'}
                                onChange={(e) => handleResolveRecord(r._id, e.target.value)}
                                className="h-8 px-2 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
                              >
                                <option value="CREATE_NEW">{RESOLUTION_LABELS.CREATE_NEW}</option>
                                <option value="LINK_EXISTING">{RESOLUTION_LABELS.LINK_EXISTING}</option>
                                <option value="UPDATE_EXISTING">{RESOLUTION_LABELS.UPDATE_EXISTING}</option>
                                <option value="SKIP">{RESOLUTION_LABELS.SKIP}</option>
                              </select>
                            </div>
                          </td>
                        </tr>
                        {isExpanded && hasDetails && (
                          <tr className="bg-[var(--bg-elevated)]/90">
                            <td colSpan={7} className="px-4 py-2.5 text-xs space-y-1">
                              {r.validationErrors?.length > 0 && (
                                <div className="text-red-700">
                                  <strong>Validation:</strong> {r.validationErrors.join(' ')}
                                </div>
                              )}
                              {r.matchEvidence?.length > 0 && (
                                <div className="text-amber-800">
                                  <strong>Details:</strong> {r.matchEvidence.join(' ')}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {stagingTotalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Page {stagingPage} of {stagingTotalPages}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={stagingPage <= 1}
                  onClick={() => setStagingPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={stagingPage >= stagingTotalPages}
                  onClick={() => setStagingPage((p) => Math.min(stagingTotalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-[var(--border-secondary)]">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="px-4 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleContinueToDevices}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>{busy ? 'Saving...' : 'Continue to Confirm'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: SELECT BIOMETRIC DEVICES */}
      {step === 3 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 sm:p-6 space-y-5">
          <div className="pb-4 border-b border-[var(--border-secondary)]">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Select biometric devices</h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Choose how migrated employees should be synchronized with your biometric machines. Original biometric PINs are preserved.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {BIOMETRIC_MODES.map((m) => {
              const active = staffBiometricMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setStaffBiometricMode(m.value)}
                  className={`p-4 rounded-md border text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent-solid)] bg-[var(--bg-elevated)] ring-1 ring-[var(--accent-solid)]'
                      : 'border-[var(--border-primary)] bg-[var(--bg-card)] hover:border-[var(--border-primary)]'
                  }`}
                >
                  <div className="text-xs font-semibold text-[var(--text-primary)]">{m.title}</div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">{m.desc}</p>
                </button>
              );
            })}
          </div>

          {staffBiometricMode !== 'IMPORT_ONLY' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-medium text-[var(--text-secondary)]">
                  {selectedDeviceIds.length} device{selectedDeviceIds.length === 1 ? '' : 's'} selected
                </div>
                {branchDevicesFlat.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedDeviceIds(branchDevicesFlat.map((d) => String(d._id)))}
                      className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDeviceIds([])}
                      className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                    >
                      Clear Selection
                    </button>
                  </div>
                )}
              </div>

              {devicesByBranch.length === 0 ? (
                <div className="p-6 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-center text-xs text-[var(--text-muted)]">
                  No active biometric devices found for the selected branch. You can still choose &ldquo;Import employees only&rdquo; and configure devices later.
                </div>
              ) : (
                <div className="space-y-4">
                  {devicesByBranch.map((grp) => (
                    <div key={grp.branchId} className="space-y-2">
                      <div className="text-xs font-semibold text-[var(--text-secondary)]">{grp.branchName}</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {grp.items.map((d) => {
                          const idStr = String(d._id);
                          const checked = selectedDeviceIds.includes(idStr);
                          const bridgeOnline = Boolean(d.bridgeStatus?.available || d.bridgeOnline);
                          return (
                            <div
                              key={idStr}
                              onClick={() =>
                                setSelectedDeviceIds((prev) =>
                                  prev.includes(idStr) ? prev.filter((x) => x !== idStr) : [...prev, idStr]
                                )
                              }
                              className={`p-3.5 rounded-md border cursor-pointer transition-colors ${
                                checked
                                  ? 'border-[var(--accent-solid)] bg-[var(--bg-elevated)]'
                                  : 'border-[var(--border-primary)] bg-[var(--bg-card)] hover:border-[var(--border-primary)]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {}}
                                    className="mt-0.5 h-4 w-4 rounded border-[var(--border-primary)]"
                                  />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{d.deviceName}</div>
                                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                      {d.manufacturer ? `${d.manufacturer} ` : ''}{d.model || 'Biometric Terminal'} • SN: <span className="font-mono">{d.serialNumber || '—'}</span>
                                    </div>
                                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                      GymOS Connect: {bridgeOnline ? 'Connected' : 'Not detected'}
                                    </div>
                                  </div>
                                </div>
                                <DeviceConnectivityBadge device={d} />
                              </div>
                              {staffBiometricMode === 'LINK_EXISTING' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDiscoverDeviceUsers(idStr);
                                  }}
                                  className="mt-2 ml-6 text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                                >
                                  {discoverBusy ? 'Checking device users...' : 'Discover existing device users'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {hasOfflineSelectedDevice && (
                <div className="px-3.5 py-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                  <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    One or more selected devices are currently offline. Commands will remain safely queued and will be delivered when the device reconnects through GymOS Connect.
                  </span>
                </div>
              )}

              {discoveredUsers.length > 0 && (
                <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs space-y-1.5">
                  <span className="font-medium text-[var(--text-primary)] block">
                    Discovered {discoveredUsers.length} existing user(s) on device
                  </span>
                  <div className="max-h-28 overflow-y-auto text-[11px] text-[var(--text-secondary)] space-y-1">
                    {discoveredUsers.slice(0, 15).map((u, idx) => (
                      <div key={idx} className="flex items-center justify-between">
                        <span className="font-mono text-[var(--text-primary)]">PIN {u.biometricUserId}</span>
                        <span>{u.name || 'Unnamed'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex items-start gap-2.5 p-3.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentConfirmed}
                  onChange={(e) => setConsentConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[var(--border-primary)]"
                />
                <div className="text-xs">
                  <span className="font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    Confirm employee biometric authorization &amp; consent
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] block mt-0.5">
                    Required before enabling biometric access for active migrated employees. Resigned or inactive employees will not receive device access.
                  </span>
                </div>
              </label>
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-[var(--border-secondary)]">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="px-4 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveDevicesAndConfirm}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>{busy ? 'Validating...' : 'Continue to Review Employees'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: CONFIRM & IMPORT */}
      {step === 5 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 sm:p-6 space-y-5">
          <div className="pb-4 border-b border-[var(--border-secondary)]">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Confirm &amp; import employees</h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Review the final summary below before starting the migration.
            </p>
          </div>

          {(preview.recordsRequiringReview || 0) > 0 && (
            <div className="px-4 py-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {preview.recordsRequiringReview} record(s) still require conflict resolution in Step 4 before importing.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setStep(4)}
                className="px-2.5 py-1 rounded bg-[var(--bg-card)] border border-amber-300 text-amber-900 font-medium cursor-pointer shrink-0"
              >
                Resolve in Step 4
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">Employee Records Summary</span>
                <button type="button" onClick={() => setStep(4)} className="text-[var(--accent-primary)] hover:underline cursor-pointer">
                  Edit
                </button>
              </div>
              <div className="space-y-1.5 text-[var(--text-secondary)]">
                <div className="flex justify-between"><span>Source file</span><span className="font-medium text-[var(--text-primary)]">{empSource?.fileName || '—'}</span></div>
                <div className="flex justify-between"><span>Total records</span><span className="font-medium text-[var(--text-primary)]">{preview.totalRecords ?? 0}</span></div>
                <div className="flex justify-between"><span>Selected for import</span><span className="font-medium text-emerald-700">{Math.max(0, (preview.validRecords ?? 0) - (preview.recordsToSkip ?? 0))}</span></div>
                <div className="flex justify-between"><span>New employees created</span><span className="font-medium text-[var(--text-primary)]">{preview.newMembers ?? 0}</span></div>
                <div className="flex justify-between"><span>Existing employees linked/updated</span><span className="font-medium text-[var(--text-primary)]">{preview.existingMembers ?? 0}</span></div>
                <div className="flex justify-between"><span>Skipped records</span><span className="font-medium text-[var(--text-primary)]">{preview.recordsToSkip ?? 0}</span></div>
                <div className="flex justify-between"><span>Unresolved conflicts</span><span className={`font-medium ${(preview.recordsRequiringReview || 0) > 0 ? 'text-amber-700' : 'text-[var(--text-primary)]'}`}>{preview.recordsRequiringReview ?? 0}</span></div>
              </div>
            </div>

            <div className="p-4 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">Biometric Synchronization</span>
                <button type="button" onClick={() => setStep(3)} className="text-[var(--accent-primary)] hover:underline cursor-pointer">
                  Edit
                </button>
              </div>
              <div className="space-y-1.5 text-[var(--text-secondary)]">
                <div className="flex justify-between">
                  <span>Sync mode</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {BIOMETRIC_MODES.find((m) => m.value === staffBiometricMode)?.title}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Original PIN preservation</span>
                  <span className="font-medium text-emerald-700">Enabled</span>
                </div>
                <div>
                  <span className="block mb-1">Selected devices ({selectedDevicesInfo.length})</span>
                  {selectedDevicesInfo.length === 0 ? (
                    <span className="text-[var(--text-muted)]">None (database import only)</span>
                  ) : (
                    <ul className="space-y-1">
                      {selectedDevicesInfo.map((d) => (
                        <li key={d._id} className="flex items-center justify-between bg-[var(--bg-card)] px-2.5 py-1.5 rounded border border-[var(--border-primary)]">
                          <span className="font-medium text-[var(--text-primary)]">{d.deviceName}</span>
                          <DeviceConnectivityBadge device={d} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[var(--border-secondary)]">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="px-4 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy || (preview.recordsRequiringReview || 0) > 0}
              onClick={handleExecuteImport}
              className="px-5 py-2.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-xs font-semibold text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{busy ? 'Importing Employees...' : 'Import Employees'}</span>
            </button>
          </div>
        </div>
      )}

      {/* STEP 6: EXECUTION PROGRESS & MIGRATION RESULTS */}
      {step === 6 && session && (
        <div className="space-y-4">
          {session.status === 'RUNNING' && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Importing employees</h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {progress.stage || 'Saving employee records and queuing biometric commands...'}
                  </p>
                </div>
                <span className="text-xs font-mono text-[var(--text-secondary)]">
                  {progress.total > 0 ? `${progress.processed || 0} / ${progress.total} (${pct}%)` : 'Processing...'}
                </span>
              </div>
              <div className="w-full h-2 bg-[var(--bg-muted)] rounded-full overflow-hidden">
                <div
                  className={`h-full bg-[var(--accent-solid)] transition-all ${progress.total > 0 ? '' : 'animate-pulse w-2/3'}`}
                  style={progress.total > 0 ? { width: `${pct}%` } : undefined}
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                  <span className="text-[var(--text-muted)] block">Processed</span>
                  <span className="font-semibold text-[var(--text-primary)]">{progress.processed || 0}</span>
                </div>
                <div className="p-2.5 rounded bg-emerald-50/60 border border-emerald-200">
                  <span className="text-emerald-700 block">Imported</span>
                  <span className="font-semibold text-emerald-800">{progress.succeeded || 0}</span>
                </div>
                <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                  <span className="text-[var(--text-muted)] block">Skipped</span>
                  <span className="font-semibold text-[var(--text-primary)]">{progress.skipped || 0}</span>
                </div>
                <div className="p-2.5 rounded bg-red-50/60 border border-red-200">
                  <span className="text-red-700 block">Failed</span>
                  <span className="font-semibold text-red-800">{progress.failed || 0}</span>
                </div>
                <div className="p-2.5 rounded bg-blue-50/60 border border-blue-200">
                  <span className="text-blue-700 block">Sync Jobs Queued</span>
                  <span className="font-semibold text-blue-800">{biometricSyncSummary?.queued || 0}</span>
                </div>
              </div>
            </div>
          )}

          <MigrationResultsPanel
            session={session}
            biometricSyncSummary={biometricSyncSummary}
            onRefreshSession={loadSessionState}
          />

          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  const res = await migrationService.recoverStaffSession(session._id);
                  setNotice(res.message || 'Staff migration recovery completed.');
                  await loadSessionState(session._id);
                } catch (err) {
                  setError(err.message || 'Recovery failed.');
                } finally {
                  setBusy(false);
                }
              }}
              className="px-3.5 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer disabled:opacity-50"
            >
              Recover Unprocessed / Sync Jobs
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/admin/employees"
                className="px-3.5 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)]"
              >
                View Employees
              </Link>
              <button
                type="button"
                onClick={startFreshWizard}
                className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] cursor-pointer"
              >
                Start New Migration
              </button>
            </div>
          </div>
        </div>
      )}
      <ConflictResolutionDrawer
        open={Boolean(conflictDrawerRecordId && session?._id)}
        sessionId={session?._id}
        recordId={conflictDrawerRecordId}
        onClose={() => setConflictDrawerRecordId(null)}
        onNavigate={(nextId) => setConflictDrawerRecordId(nextId)}
        onResolved={async () => {
          if (session?._id) {
            await loadSessionState(session._id, stagingPage);
          }
        }}
      />
    </div>
  );
}
