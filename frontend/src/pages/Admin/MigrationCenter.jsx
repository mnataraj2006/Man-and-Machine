import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileSpreadsheet,
  Fingerprint,
  History,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Users,
  UserCheck,
  X,
} from 'lucide-react';
import { migrationService } from '../../services/migrationService';
import { useAdmin } from '../../components/Admin/AdminLayout';
import StaffMigrationWizard from '../../components/Admin/StaffMigrationWizard.jsx';
import FinanceMigrationWizard from '../../components/Admin/FinanceMigrationWizard.jsx';
import MigrationResultsPanel from '../../components/Admin/MigrationResultsPanel.jsx';
import MigrationStepper from '../../components/Admin/Migration/MigrationStepper.jsx';
import MigrationFileDropzone from '../../components/Admin/Migration/MigrationFileDropzone.jsx';
import UnifiedMigrationHistory, { getReconciledCounts } from '../../components/Admin/Migration/UnifiedMigrationHistory.jsx';
import UnifiedMigrationLanding from '../../components/Admin/Migration/UnifiedMigrationLanding.jsx';
import FileMappingWorkspace from '../../components/Admin/Migration/FileMappingWorkspace.jsx';
import MigrationLandingView from '../../components/Admin/Migration/MigrationLandingView.jsx';
import ConflictResolutionDrawer from '../../components/Admin/Migration/ConflictResolutionDrawer.jsx';
import MigrationSummaryStrip from '../../components/Admin/Migration/MigrationSummaryStrip.jsx';
import DeviceConnectivityBadge, { resolveDeviceConnectivity } from '../../components/Admin/DeviceConnectivityBadge.jsx';
import { formatMigrationStatus, toneClasses } from '../../utils/migrationStatus.js';

const STEPS = [
  { id: 1, label: 'Setup & upload files', title: 'Setup and upload files' },
  { id: 2, label: 'Map & reconcile', title: 'Map and reconcile records' },
  { id: 3, label: 'Branch & devices', title: 'Select branch and devices' },
  { id: 4, label: 'Review & confirm', title: 'Review and confirm' },
  { id: 5, label: 'Progress & results', title: 'Migration progress and results' },
];

const SOURCE_PLATFORMS = [
  { value: 'GENERIC_SPREADSHEET', label: 'Generic Excel / CSV' },
  { value: 'GYM_PRO', label: 'GymPro / Legacy Gym Software' },
  { value: 'ESSL_BIOMETRIC', label: 'eSSL / ZKTeco Export' },
  { value: 'CUSTOM', label: 'Custom / Other Platform' },
];

const MIGRATION_MODES = [
  { value: 'COMPLETE', label: 'Complete Gym Migration', desc: 'Plans, members, memberships & employees together' },
  { value: 'SELECTIVE', label: 'Selective Migration', desc: 'Import only the categories you choose' },
  { value: 'INCREMENTAL', label: 'Incremental Migration', desc: 'Add new files against existing GymOS records' },
];

const CATEGORIES = [
  'AUTO',
  'MEMBERSHIP_PLANS',
  'MEMBERS',
  'ACTIVE_MEMBERS',
  'ALL_MEMBERS',
  'MEMBERSHIPS',
  'EMPLOYEES',
  'TRAINERS',
  'PAYMENTS',
  'ATTENDANCE',
  'BIOMETRIC_MAPPINGS',
];
const formatCategoryLabel = (cat) => (cat === 'AUTO' ? 'Auto Detect' : cat.replace(/_/g, ' '));
const TOKEN_KEY = 'mm_auth_token';
const VALID_TABS = new Set(['overview', 'members', 'employees', 'finance', 'history']);
const DRAFT_STATUSES = new Set([
  'DRAFT',
  'UPLOADING',
  'DISCOVERING',
  'MAPPING',
  'VALIDATING',
  'REVIEW_REQUIRED',
  'READY',
  'APPROVED',
  'PAUSED',
]);

export default function MigrationCenter() {
  const { branches: adminBranches, selectedBranch, user } = useAdmin();
  const [searchParams, setSearchParams] = useSearchParams();
  const [advancedMenuOpen, setAdvancedMenuOpen] = useState(false);
  const [newMigrationMenuOpen, setNewMigrationMenuOpen] = useState(false);
  const newMigMenuRef = useRef(null);
  const advMenuRef = useRef(null);

  const initialTab = VALID_TABS.has(searchParams.get('tab'))
    ? searchParams.get('tab')
    : searchParams.get('sessionId')
      ? 'members'
      : 'overview';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [memberWizardOpen, setMemberWizardOpen] = useState(Boolean(searchParams.get('sessionId')));
  const [staffWizardOpen, setStaffWizardOpen] = useState(false);
  const [financeWizardOpen, setFinanceWizardOpen] = useState(false);
  const [staffSessionId, setStaffSessionId] = useState(null);
  const [financeSessionId, setFinanceSessionId] = useState(null);
  const [step, setStep] = useState(1);
  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [stagingRecords, setStagingRecords] = useState([]);
  const [stagingStats, setStagingStats] = useState(null);

  // Branch & Device Selection
  const [branches, setBranches] = useState([]);
  const [devices, setDevices] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedDeviceIds, setSelectedDeviceIds] = useState([]);
  const [syncBiometrics, setSyncBiometrics] = useState(true);
  const [discoveredUsers, setDiscoveredUsers] = useState([]);

  // Upload & Advanced Options
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadFiles, setUploadFiles] = useState([]);
  const [uploadWarnings, setUploadWarnings] = useState([]);
  const [selectedMappingSourceId, setSelectedMappingSourceId] = useState('');
  const [uploadCategory, setUploadCategory] = useState('AUTO');
  const [sourcePlatform, setSourcePlatform] = useState('GENERIC_SPREADSHEET');
  const [migrationMode, setMigrationMode] = useState('COMPLETE');
  const [uploadSheetName, setUploadSheetName] = useState('');
  const [uploadHeaderRow, setUploadHeaderRow] = useState('');
  const [showAdvancedUpload, setShowAdvancedUpload] = useState(false);
  const [showAdvancedMapping, setShowAdvancedMapping] = useState(false);
  const [lastMappingInfo, setLastMappingInfo] = useState(null);
  const [fieldSearch, setFieldSearch] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [classificationFilter, setClassificationFilter] = useState('ALL');
  const [previewCategoryFilter, setPreviewCategoryFilter] = useState('ALL');
  const [previewSourceFilter, setPreviewSourceFilter] = useState('ALL');
  const [stagingPage, setStagingPage] = useState(1);
  const [stagingPageSize, setStagingPageSize] = useState(25);
  const [stagingSortBy, setStagingSortBy] = useState('rowIndex');
  const [stagingSortOrder, setStagingSortOrder] = useState('asc');
  const [stagingLoading, setStagingLoading] = useState(false);
  const [stagingTotal, setStagingTotal] = useState(0);
  const [stagingTotalPages, setStagingTotalPages] = useState(1);
  const [reconciliationSummary, setReconciliationSummary] = useState(null);
  const [conflictBreakdown, setConflictBreakdown] = useState([]);
  const [conflictReasonFilter, setConflictReasonFilter] = useState('');
  const [conflictDrawerRecordId, setConflictDrawerRecordId] = useState(null);
  const [selectedStagingIds, setSelectedStagingIds] = useState([]);
  const [bulkActionBusy, setBulkActionBusy] = useState(false);

  // Plans & Sync Results
  const [extractedPlans, setExtractedPlans] = useState([]);
  const [existingPlans, setExistingPlans] = useState([]);
  const [planMappings, setPlanMappings] = useState({});
  const [biometricSyncSummary, setBiometricSyncSummary] = useState(null);
  const [executionAvailability, setExecutionAvailability] = useState({ available: true });
  const [rollbackPreview, setRollbackPreview] = useState(null);
  const [legacyRecoveryOpen, setLegacyRecoveryOpen] = useState(false);
  const [legacyRecoveryLoading, setLegacyRecoveryLoading] = useState(false);
  const [legacyRecoveryData, setLegacyRecoveryData] = useState(null);
  const [legacyRecoverySelected, setLegacyRecoverySelected] = useState([]);
  const [legacyRecoveryBusy, setLegacyRecoveryBusy] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadInitialData = useCallback(async () => {
    try {
      const [ov, bd] = await Promise.all([
        migrationService.getOverview(),
        migrationService.getBranchesAndDevices().catch(() => ({ branches: [], devices: [] })),
      ]);
      setSessions(ov.sessions || []);
      if (ov.executionAvailability) setExecutionAvailability(ov.executionAvailability);
      const bList = bd.branches?.length ? bd.branches : (adminBranches || []).map((b) => ({ _id: b._id, name: b.name, city: b.city }));
      setBranches(bList);
      setDevices(bd.devices || []);
      if (!selectedBranchId && bList.length > 0) {
        const preferred = selectedBranch && selectedBranch !== 'ALL' ? selectedBranch : bList[0]._id;
        setSelectedBranchId(preferred);
        const branchDevs = (bd.devices || []).filter((d) => String(d.branchId) === String(preferred));
        setSelectedDeviceIds(branchDevs.map((d) => d._id));
      }
    } catch (err) {
      setError(err.message);
    }
  }, [adminBranches, selectedBranch, selectedBranchId]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    if (step === 3) {
      migrationService.getBranchesAndDevices()
        .then((bd) => {
          if (bd?.devices) setDevices(bd.devices);
        })
        .catch(() => {});
    }
  }, [step]);

  useEffect(() => {
    const onDeviceStatus = (e) => {
      const detail = e?.detail;
      if (!detail?.deviceId) return;
      setDevices((prev) =>
        prev.map((d) =>
          String(d._id) === String(detail.deviceId)
            ? {
                ...d,
                status: detail.effectiveStatus || d.status,
                effectiveStatus: detail.effectiveStatus || d.effectiveStatus,
                connectivityState: detail.connectivityState || d.connectivityState,
                connectionStatus: detail.effectiveStatus || d.connectionStatus,
                lastSeenAt: detail.lastSeenAt || d.lastSeenAt,
                lastHeartbeatAt: detail.lastHeartbeatAt || d.lastHeartbeatAt,
              }
            : d
        )
      );
    };
    window.addEventListener('mm:device-status-updated', onDeviceStatus);
    return () => window.removeEventListener('mm:device-status-updated', onDeviceStatus);
  }, []);

const resolveStepForSession = (sess, viewMode = 'auto') => {
  if (!sess) return 1;
  if (viewMode === 'report') return 5;
  if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK', 'RUNNING'].includes(sess.status)) return 5;
  return Math.min(4, Math.max(2, Number(sess.currentStep || 2)));
};

const sessionReqSeqRef = useRef(0);

  const refreshActiveSession = useCallback(async (id, overrides = {}) => {
    const sid = id || activeSession?._id || searchParams.get('sessionId');
    if (!sid) return null;
    const isSwitchingSession = String(sid) !== String(activeSession?._id || '');
    if (isSwitchingSession) {
      setReconciliationSummary(null);
      setConflictBreakdown([]);
      setConflictReasonFilter('');
      setBiometricSyncSummary(null);
      setStagingRecords([]);
      setStagingTotal(0);
      setStagingTotalPages(1);
      setSelectedStagingIds([]);
      setExtractedPlans([]);
      setPlanMappings({});
    }
    const reqSeq = ++sessionReqSeqRef.current;
    const reqPage = overrides.page ?? (isSwitchingSession ? 1 : stagingPage);
    const reqPageSize = overrides.limit ?? stagingPageSize;
    const reqClass = overrides.classification ?? (isSwitchingSession ? 'ALL' : classificationFilter);
    const reqCat = overrides.category ?? (isSwitchingSession ? 'ALL' : previewCategoryFilter);
    const reqSrc = overrides.sourceId ?? (isSwitchingSession ? 'ALL' : previewSourceFilter);
    const reqReason = overrides.conflictReason !== undefined ? overrides.conflictReason : (isSwitchingSession ? '' : conflictReasonFilter);
    const reqSearch = overrides.search ?? (isSwitchingSession ? '' : appliedSearch);
    const reqSortBy = overrides.sortBy ?? stagingSortBy;
    const reqSortOrder = overrides.sortOrder ?? stagingSortOrder;
    setStagingLoading(true);
    try {
      const [sessRes, stgRes, planRes, syncRes] = await Promise.all([
        migrationService.getSession(sid),
        migrationService.listStagingRecords(sid, {
          page: reqPage,
          limit: reqPageSize,
          sortBy: reqSortBy,
          sortOrder: reqSortOrder,
          ...(reqClass && reqClass !== 'ALL' ? { classification: reqClass } : {}),
          ...(reqCat && reqCat !== 'ALL' ? { category: reqCat } : {}),
          ...(reqSrc && reqSrc !== 'ALL' ? { sourceId: reqSrc } : {}),
          ...(reqReason ? { conflictReason: reqReason } : {}),
          ...(reqSearch ? { search: reqSearch } : {}),
        }),
        migrationService.getSessionPlans(sid).catch(() => ({ extractedPlans: [], existingPlans: [], planMappings: {} })),
        migrationService.getBiometricSyncStatus(sid).catch(() => ({ biometricSyncSummary: null })),
      ]);
      // Drop stale response if user switched to another session while this request was in flight
      if (reqSeq !== sessionReqSeqRef.current) return null;
      const sess = sessRes.session;
      setActiveSession(sess);
      setStagingRecords(stgRes.records || []);
      setStagingTotal(stgRes.total ?? (stgRes.records || []).length);
      setStagingTotalPages(stgRes.totalPages || 1);
      setReconciliationSummary(stgRes.reconciliationSummary || null);
      setConflictBreakdown(stgRes.conflictBreakdown || []);
      setExtractedPlans(planRes.extractedPlans || []);
      setExistingPlans(planRes.existingPlans || []);
      setPlanMappings(planRes.planMappings || sess?.config?.planMappings || {});
      setBiometricSyncSummary(syncRes.biometricSyncSummary || null);
      if (sess?.config?.destinationBranchId) setSelectedBranchId(String(sess.config.destinationBranchId));
      if (Array.isArray(sess?.config?.selectedDeviceIds)) {
        setSelectedDeviceIds(sess.config.selectedDeviceIds.map((d) => String(d)));
      }
      if (typeof sess?.config?.syncBiometricsAfterMigration === 'boolean') {
        setSyncBiometrics(sess.config.syncBiometricsAfterMigration);
      }
      if (searchParams.get('sessionId') !== String(sid)) {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set('sessionId', String(sid));
        setSearchParams(nextParams, { replace: true });
      }
      return sess;
    } finally {
      if (reqSeq === sessionReqSeqRef.current) {
        setStagingLoading(false);
      }
    }
  }, [activeSession?._id, searchParams, setSearchParams, stagingPage, stagingPageSize, classificationFilter, previewCategoryFilter, previewSourceFilter, appliedSearch, stagingSortBy, stagingSortOrder]);

  useEffect(() => {
    const t = setTimeout(() => {
      setStagingPage(1);
      setAppliedSearch(memberSearch.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [memberSearch]);

  useEffect(() => {
    if (!activeSession?._id || step !== 2) return;
    refreshActiveSession(activeSession._id).catch(() => {});
  }, [activeSession?._id, step, stagingPage, stagingPageSize, classificationFilter, previewCategoryFilter, previewSourceFilter, appliedSearch, stagingSortBy, stagingSortOrder, refreshActiveSession]);

  const handleExportIssuesCsv = async () => {
    if (!activeSession?._id) return;
    try {
      const res = await migrationService.listStagingRecords(activeSession._id, { exportType: 'issues' });
      const rows = res.records || [];
      if (rows.length === 0) {
        setNotice('No skipped, invalid, duplicate, or conflicting records to export.');
        return;
      }
      const headers = ['Row #', 'Original ID', 'Name', 'Phone', 'Validation', 'Match Status', 'Action', 'Reason'];
      const lines = [headers.join(',')];
      for (const r of rows) {
        const d = r.normalizedData || {};
        const reason = [...(r.validationErrors || []), ...(r.matchEvidence || []), r.executionError || '']
          .filter(Boolean)
          .join('; ');
        lines.push(
          [
            r.rowIndex + 1,
            `"${String(d.legacyMemberId || '').replace(/"/g, '""')}"`,
            `"${String(d.fullName || '').replace(/"/g, '""')}"`,
            `"${String(d.phone || '').replace(/"/g, '""')}"`,
            `"${r.validationStatus || ''}"`,
            `"${r.matchStatus || ''}"`,
            `"${r.resolutionAction || ''}"`,
            `"${reason.replace(/"/g, '""')}"`,
          ].join(',')
        );
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `migration-reconciliation-issues-${activeSession._id}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Failed to export issues CSV.');
    }
  };

  useEffect(() => {
    const initialSid = searchParams.get('sessionId');
    const viewMode = searchParams.get('view') || 'auto';
    if (initialSid && String(activeSession?._id || '') !== String(initialSid)) {
      refreshActiveSession(initialSid)
        .then((sess) => {
          if (!sess) return;
          const mType = String(sess.migrationType || 'MEMBERS').toUpperCase();
          if (mType === 'FINANCE') {
            setFinanceSessionId(sess._id);
            setActiveTab('finance');
            setFinanceWizardOpen(true);
          } else if (mType === 'STAFF') {
            setStaffSessionId(sess._id);
            setActiveTab('employees');
            setStaffWizardOpen(true);
          } else {
            setActiveTab('members');
            setMemberWizardOpen(true);
            setStep(resolveStepForSession(sess, viewMode));
          }
        })
        .catch(() => {});
    }
  }, [searchParams, activeSession?._id, refreshActiveSession]);

  // Poll while RUNNING
  useEffect(() => {
    if (activeSession?.status !== 'RUNNING') return undefined;
    const timer = setInterval(() => {
      refreshActiveSession(activeSession._id).catch(() => {});
    }, 2500);
    return () => clearInterval(timer);
  }, [activeSession?.status, activeSession?._id, refreshActiveSession]);

  const handleUploadAndAnalyze = async () => {
    const filesToUpload = uploadFiles.length > 0 ? uploadFiles : (uploadFile ? [uploadFile] : []);
    if (filesToUpload.length === 0 || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    setUploadWarnings([]);
    try {
      let sess = activeSession;
      if (!sess || ['COMPLETED', 'ROLLED_BACK', 'CANCELLED'].includes(sess.status)) {
        const branchId = selectedBranchId || branches?.[0]?._id || null;
        const firstLabel = filesToUpload[0].name.replace(/\.[^.]+$/, '');
        const sessionName = filesToUpload.length > 1
          ? `${firstLabel} (+${filesToUpload.length - 1} more) Migration`
          : `${firstLabel} Migration`;
        const created = await migrationService.createSession({
          name: sessionName,
          scenario: 'SOFTWARE_AND_DEVICE',
          sourcePlatform,
          branchId,
        });
        sess = created.session;
        setActiveSession(sess);
      }

      if (filesToUpload.length === 1) {
        const res = await migrationService.uploadSourceFile(sess._id, {
          file: filesToUpload[0],
          category: uploadCategory,
          autoDetectCategory: uploadCategory === 'AUTO',
          sheetName: uploadSheetName,
          headerRow: uploadHeaderRow ? Number(uploadHeaderRow) : null,
        });
        setLastMappingInfo(res.mappingSuggestion);
        setSelectedMappingSourceId(res.sourceId || '');
        setStagingStats(res.staged);
        setExtractedPlans(res.extractedPlans || []);
        setExistingPlans(res.existingPlans || []);
        setActiveSession(res.session);
        setUploadFile(null);
        setUploadFiles([]);
        if (res.duplicateFile && res.duplicateWarning) {
          setUploadWarnings([res.duplicateWarning]);
        }
        setStep(2);
        setNotice(
          `Detected ${res.rowCount} record(s) from "${res.selectedSheet}" (header row #${res.detectedHeaderRow}).`
        );
        await refreshActiveSession(sess._id);
      } else {
        const res = await migrationService.uploadSourceFiles(sess._id, {
          files: filesToUpload,
          category: uploadCategory,
          autoDetectCategory: uploadCategory === 'AUTO',
          sheetName: uploadSheetName,
          headerRow: uploadHeaderRow ? Number(uploadHeaderRow) : null,
        });
        const uploaded = res.uploadedFiles || [];
        const failed = res.failedFiles || [];
        const warnings = [
          ...failed.map((f) => `${f.fileName}: ${f.message}`),
          ...uploaded.filter((f) => f.duplicateFile && f.duplicateWarning).map((f) => `${f.fileName}: ${f.duplicateWarning}`),
        ];
        setUploadWarnings(warnings);
        if (res.mappingSuggestion) setLastMappingInfo(res.mappingSuggestion);
        if (uploaded.length > 0) {
          setSelectedMappingSourceId(uploaded[uploaded.length - 1].sourceId || '');
        }
        setExtractedPlans(res.extractedPlans || []);
        setExistingPlans(res.existingPlans || []);
        setActiveSession(res.session);
        setUploadFile(null);
        setUploadFiles([]);
        setStep(2);
        const totalRows = res.totalUploadedRows ?? uploaded.reduce((a, f) => a + (f.rowCount || 0), 0);
        setNotice(
          `Uploaded ${uploaded.length} file(s) with ${totalRows} combined record(s)${failed.length > 0 ? ` (${failed.length} skipped/failed)` : ''}.`
        );
        await refreshActiveSession(sess._id);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveUploadedSource = async (sourceId, fileName) => {
    if (!activeSession?._id || !sourceId || busy) return;
    if (!window.confirm(`Remove "${fileName || 'this file'}" and its staged records from this session?`)) return;
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.removeSourceFile(activeSession._id, sourceId);
      setActiveSession(res.session);
      setExtractedPlans(res.extractedPlans || []);
      setExistingPlans(res.existingPlans || []);
      if (selectedMappingSourceId === sourceId) {
        const remaining = res.session?.sources || [];
        setSelectedMappingSourceId(remaining.length > 0 ? remaining[remaining.length - 1].sourceId : '');
      }
      setNotice(`Removed "${fileName || sourceId}" from migration session.`);
      if ((res.session?.sources || []).length === 0) {
        setStep(1);
      } else {
        await refreshActiveSession(activeSession._id);
      }
    } catch (err) {
      setError(err.message || 'Failed to remove file.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMappingOverride = async (nextMappings, nextDateFormat) => {
    if (!activeSession) return;
    setBusy(true);
    setError('');
    try {
      await migrationService.updateConfig(activeSession._id, {
        ...(nextMappings ? { columnMappings: nextMappings } : {}),
        ...(nextDateFormat ? { config: { dateFormat: nextDateFormat } } : {}),
      });
      await migrationService.restageSession(activeSession._id);
      await refreshActiveSession(activeSession._id);
      setNotice('Column mapping updated and records re-validated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleProceedToBranchDevices = async () => {
    if (!activeSession) return;
    setBusy(true);
    setError('');
    try {
      await migrationService.updateConfig(activeSession._id, {
        config: { planMappings },
      });
      setStep(3);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleProceedToReview = async () => {
    if (!activeSession) return;
    if (!selectedBranchId) {
      setError('Please select a destination branch.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await migrationService.updateConfig(activeSession._id, {
        config: {
          destinationBranchId: selectedBranchId,
          selectedDeviceIds: syncBiometrics ? selectedDeviceIds : [],
          syncBiometricsAfterMigration: syncBiometrics,
          biometricMode: 'MEMBER_ONLY',
        },
      });
      const prevRes = await migrationService.generatePreview(activeSession._id);
      setActiveSession(prevRes.session);
      setStep(4);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAndMigrate = async () => {
    if (!activeSession) return;
    setBusy(true);
    setError('');
    try {
      if (activeSession.status !== 'APPROVED') {
        await migrationService.approveSession(activeSession._id, 'Confirmed via Migration Center');
      }
      await migrationService.executeSession(activeSession._id);
      setStep(5);
      setNotice('Migration started! Database records and device sync commands are being processed.');
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDiscoverDevice = async (deviceId) => {
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.requestDeviceDiscovery(deviceId);
      setNotice(res.queued ? `Read-only discovery queued (Command ${res.commandId}).` : res.message);
      const fetched = await migrationService.getDiscoveredUsers(deviceId);
      setDiscoveredUsers(fetched.users || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleBulkSkipSelected = async () => {
    if (!activeSession?._id || selectedStagingIds.length === 0) return;
    if (!window.confirm(`Skip ${selectedStagingIds.length} selected record(s)? They will be excluded from this migration and listed in the report.`)) return;
    setBulkActionBusy(true);
    try {
      await migrationService.bulkResolveConflicts(activeSession._id, {
        recordIds: selectedStagingIds,
        action: 'SKIP',
        resolutionNote: 'Bulk skipped by administrator from preview table.',
      });
      setSelectedStagingIds([]);
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message || 'Bulk skip failed.');
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleOpenNextConflict = async () => {
    if (!activeSession?._id) return;
    try {
      const res = await migrationService.listStagingRecords(activeSession._id, {
        classification: 'NEEDS_REVIEW',
        ...(conflictReasonFilter ? { conflictReason: conflictReasonFilter } : {}),
        page: 1,
        limit: 1,
      });
      const first = (res.records || [])[0];
      if (first?._id) {
        setConflictDrawerRecordId(first._id);
      } else {
        setNotice('All conflicts have been resolved!');
      }
    } catch (err) {
      setError(err.message || 'Could not load next conflict.');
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

  const handleDownloadErrorsCsv = async () => {
    if (!activeSession) return;
    try {
      const url = migrationService.downloadErrorReportUrl(activeSession._id);
      const token = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error('Report download failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `migration-report-${activeSession._id}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      setError(err.message);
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

  const branchDevices = useMemo(
    () => devices.filter((d) => !selectedBranchId || String(d.branchId) === String(selectedBranchId)),
    [devices, selectedBranchId]
  );

  const filteredRecords = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return stagingRecords;
    return stagingRecords.filter((r) => {
      const d = r.normalizedData || {};
      return (
        String(d.fullName || '').toLowerCase().includes(q) ||
        String(d.legacyMemberId || '').toLowerCase().includes(q) ||
        String(d.phone || '').toLowerCase().includes(q) ||
        String(d.planName || '').toLowerCase().includes(q)
      );
    });
  }, [stagingRecords, memberSearch]);

  const counts = useMemo(() => {
    if (reconciliationSummary) {
      return {
        total: reconciliationSummary.totalUploaded ?? 0,
        valid: reconciliationSummary.validRecords ?? 0,
        newMems: reconciliationSummary.newMembers ?? 0,
        existing: reconciliationSummary.existingMembers ?? 0,
        archived: reconciliationSummary.archivedMatches ?? 0,
        duplicates: reconciliationSummary.duplicateRows ?? 0,
        invalid: reconciliationSummary.invalidRecords ?? 0,
        resolved: reconciliationSummary.resolvedConflicts ?? 0,
        readyToImport: reconciliationSummary.readyToImport ?? reconciliationSummary.recordsToMigrate ?? 0,
        skipped: reconciliationSummary.recordsToSkip ?? 0,
        blocked: reconciliationSummary.blockedRecords ?? 0,
        sharedContact: reconciliationSummary.sharedContactMatches ?? 0,
        attention: reconciliationSummary.needsReview ?? 0,
        needsReview: reconciliationSummary.needsReview ?? 0,
      };
    }
    const valid = stagingRecords.filter((r) => r.validationStatus === 'VALID').length;
    const newMems = stagingRecords.filter((r) => r.validationStatus === 'VALID' && r.matchStatus === 'NEW_MEMBER').length;
    const existing = stagingRecords.filter((r) => ['VERIFIED_MATCH', 'SUGGESTED_MATCH'].includes(r.matchStatus)).length;
    const archived = stagingRecords.filter((r) => r.matchStatus === 'ARCHIVED_MATCH').length;
    const duplicates = stagingRecords.filter((r) => r.validationStatus === 'DUPLICATE').length;
    const invalid = stagingRecords.filter((r) => r.validationStatus === 'INVALID').length;
    const biometricConflicts = stagingRecords.filter((r) =>
      ['PIN_CONFLICT', 'DEVICE_CONFLICT'].includes(r.matchStatus)
    ).length;
    const existingDeviceUsers = stagingRecords.filter((r) => r.matchStatus === 'UNMATCHED_BIOMETRIC').length;
    const needsReview = stagingRecords.filter(
      (r) =>
        ['EXISTING_CONFLICT', 'PIN_CONFLICT', 'DEVICE_CONFLICT', 'MANUAL_REVIEW', 'UNMATCHED_BIOMETRIC'].includes(r.matchStatus) &&
        r.resolutionAction === 'PENDING'
    ).length;
    return {
      total: stagingTotal || stagingRecords.length,
      valid,
      newMems,
      existing,
      archived,
      duplicates,
      invalid,
      biometricConflicts,
      existingDeviceUsers,
      needsReview,
      resolved: stagingRecords.filter((r) => r.resolvedAt && r.resolutionAction !== 'PENDING').length,
      readyToImport: stagingRecords.filter((r) => r.validationStatus === 'VALID' && r.resolutionAction !== 'SKIP' && r.resolutionAction !== 'PENDING').length,
      skipped: stagingRecords.filter((r) => r.resolutionAction === 'SKIP' || r.resolutionAction === 'DEFER').length,
      blocked: needsReview + invalid,
      sharedContact: stagingRecords.filter((r) => r.matchStatus === 'SHARED_CONTACT_MATCH').length,
      attention: needsReview + archived + invalid,
    };
  }, [reconciliationSummary, stagingRecords, stagingTotal]);

  const preview = activeSession?.previewSummary;
  const prog = activeSession?.progress || {};
  const pct = prog.total > 0 ? Math.min(100, Math.round((prog.processed / prog.total) * 100)) : 0;
  const syncStats = biometricSyncSummary || activeSession?.biometricSyncSummary || {};

  const canRepairIds = ['GYM_OWNER', 'GYM_ADMIN', 'ADMIN'].includes(user?.role || 'ADMIN');

  // Keep tab synced with browser back/forward navigation
  useEffect(() => {
    const urlTab = searchParams.get('tab');
    if (urlTab && VALID_TABS.has(urlTab) && urlTab !== activeTab) {
      setActiveTab(urlTab);
    }
  }, [searchParams]);

  // Close header menus on outside click / Escape
  useEffect(() => {
    const close = () => {
      setAdvancedMenuOpen(false);
      setNewMigrationMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const hasUnsavedWizardProgress =
    (memberWizardOpen && activeSession && DRAFT_STATUSES.has(activeSession.status)) ||
    (staffWizardOpen && staffSessionId) ||
    (financeWizardOpen && financeSessionId);

  const navigateTab = (nextTab) => {
    if (nextTab === activeTab) return;
    if (hasUnsavedWizardProgress) {
      const ok = window.confirm(
        'You have an unfinished migration wizard open. Your draft progress is saved and can be resumed later. Leave this wizard?'
      );
      if (!ok) return;
    }
    setActiveTab(nextTab);
    setMemberWizardOpen(false);
    setStaffWizardOpen(false);
    setFinanceWizardOpen(false);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', nextTab);
    nextParams.delete('sessionId');
    setSearchParams(nextParams);
  };

  const startMigrationForType = (type) => {
    setNewMigrationMenuOpen(false);
    const nextParams = new URLSearchParams(searchParams);
    if (type === 'MEMBERS') {
      setActiveSession(null);
      setUploadFile(null);
      setStep(1);
      setActiveTab('members');
      setMemberWizardOpen(true);
      nextParams.set('tab', 'members');
    } else if (type === 'STAFF') {
      setStaffSessionId(null);
      setActiveTab('employees');
      setStaffWizardOpen(true);
      nextParams.set('tab', 'employees');
    } else if (type === 'FINANCE') {
      setFinanceSessionId(null);
      setActiveTab('finance');
      setFinanceWizardOpen(true);
      nextParams.set('tab', 'finance');
    }
    nextParams.delete('sessionId');
    setSearchParams(nextParams);
  };

  const startUnifiedMode = (modeId) => {
    setMigrationMode(modeId);
    setUploadCategory(modeId === 'COMPLETE' ? 'AUTO' : 'MEMBERS');
    setActiveSession(null);
    setUploadFile(null);
    setUploadFiles([]);
    setUploadWarnings([]);
    setStep(1);
    setActiveTab('members');
    setMemberWizardOpen(true);
    setStaffWizardOpen(false);
    setFinanceWizardOpen(false);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', 'members');
    nextParams.set('mode', modeId.toLowerCase());
    nextParams.delete('sessionId');
    setSearchParams(nextParams);
  };

  const handleOpenMigrationSession = (s, viewMode = 'auto') => {
    const mType = String(s?.migrationType || 'MEMBERS').toUpperCase();
    const isFinished = ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK', 'RUNNING'].includes(s.status);
    const effectiveView = viewMode === 'auto' ? (isFinished ? 'report' : 'resume') : viewMode;
    if (mType === 'FINANCE') {
      setFinanceSessionId(s._id);
      setActiveTab('finance');
      setFinanceWizardOpen(true);
      setSearchParams({ tab: 'finance', sessionId: String(s._id), view: effectiveView });
    } else if (mType === 'STAFF') {
      setStaffSessionId(s._id);
      setActiveTab('employees');
      setStaffWizardOpen(true);
      setSearchParams({ tab: 'employees', sessionId: String(s._id), view: effectiveView });
    } else {
      setActiveTab('members');
      setMemberWizardOpen(true);
      setStagingPage(1);
      setClassificationFilter('ALL');
      setMemberSearch('');
      setAppliedSearch('');
      setSelectedStagingIds([]);
      setSearchParams({ tab: 'members', sessionId: String(s._id), view: effectiveView });
      refreshActiveSession(s._id, { page: 1, classification: 'ALL', search: '' }).then((sess) => {
        if (sess) setStep(resolveStepForSession(sess, effectiveView));
      });
    }
  };

  const handleViewReport = (s) => handleOpenMigrationSession(s, 'report');
  const handleResumeSession = (s) => handleOpenMigrationSession(s, 'resume');

  const handleDownloadSessionErrors = async (s) => {
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(migrationService.downloadErrorReportUrl(s._id), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Unable to download report.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `migration-report-${s._id}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Failed to download migration report.');
    }
  };

  const handleRetrySessionFailed = async (s) => {
    try {
      const res = await migrationService.retryFailedImports(s._id, { retryAllEligible: true });
      setNotice(res.message || 'Retried failed records.');
      await loadInitialData();
    } catch (err) {
      setError(err.message || 'Failed to retry failed records.');
    }
  };

  const handleCancelMigrationSession = async (s) => {
    if (!window.confirm(`Cancel migration "${s.name}"? Uncommitted records will not be imported.`)) return;
    try {
      await migrationService.cancelSession(s._id);
      setNotice(`Migration "${s.name}" cancelled.`);
      await loadInitialData();
    } catch (err) {
      setError(err.message || 'Failed to cancel migration.');
    }
  };

  const handleDeleteMigrationDraft = async (s) => {
    if (!window.confirm(`Remove unfinished draft "${s.name}"? Completed migrations and business records are never affected.`)) {
      return;
    }
    try {
      await migrationService.deleteDraftSession(s._id);
      setNotice(`Draft "${s.name}" removed.`);
      if (activeSession?._id === s._id) {
        setActiveSession(null);
        setMemberWizardOpen(false);
      }
      await loadInitialData();
    } catch (err) {
      setError(err.message || 'Failed to remove draft.');
    }
  };

  const overviewStats = useMemo(() => {
    const totalMigrations = sessions.length;
    const completed = sessions.filter((s) => s.status === 'COMPLETED').length;
    const active = sessions.filter((s) => DRAFT_STATUSES.has(s.status) || s.status === 'RUNNING').length;
    const totalImported = sessions
      .filter((s) => s.status !== 'ROLLED_BACK')
      .reduce((acc, s) => acc + getReconciledCounts(s).imported, 0);
    const bioIssues = sessions.filter((s) => {
      if (String(s.migrationType || '').toUpperCase() === 'FINANCE') return false;
      const bs = s.biometricSyncSummary || {};
      return Number(bs.failed || 0) > 0 || Number(bs.queued || 0) > 0 || Number(bs.processing || 0) > 0;
    });
    return { totalMigrations, completed, active, totalImported, bioIssues };
  }, [sessions]);

  const unfinishedSessions = useMemo(
    () => sessions.filter((s) => DRAFT_STATUSES.has(s.status) || s.status === 'RUNNING'),
    [sessions]
  );

  const memberStats = useMemo(() => {
    const ms = sessions.filter((s) => String(s.migrationType || 'MEMBERS').toUpperCase() === 'MEMBERS');
    return [
      { label: 'Member Migrations', value: ms.length },
      { label: 'Records Imported', value: ms.filter((s) => s.status !== 'ROLLED_BACK').reduce((a, s) => a + getReconciledCounts(s).imported, 0), accent: 'text-emerald-700', sub: 'Cumulative (excl. rolled back)' },
      { label: 'Completed', value: ms.filter((s) => s.status === 'COMPLETED').length, accent: 'text-emerald-700' },
      { label: 'Unfinished Drafts', value: ms.filter((s) => DRAFT_STATUSES.has(s.status)).length, accent: 'text-amber-700' },
      { label: 'Failed Syncs', value: ms.filter((s) => Number(s.biometricSyncSummary?.failed || 0) > 0).length, accent: 'text-red-700' },
    ];
  }, [sessions]);

  const employeeStats = useMemo(() => {
    const ss = sessions.filter((s) => String(s.migrationType || '').toUpperCase() === 'STAFF');
    return [
      { label: 'Employee Migrations', value: ss.length },
      { label: 'Employees Imported', value: ss.filter((s) => s.status !== 'ROLLED_BACK').reduce((a, s) => a + getReconciledCounts(s).imported, 0), accent: 'text-emerald-700', sub: 'Cumulative (excl. rolled back)' },
      { label: 'Completed', value: ss.filter((s) => s.status === 'COMPLETED').length, accent: 'text-emerald-700' },
      { label: 'Unfinished Drafts', value: ss.filter((s) => DRAFT_STATUSES.has(s.status)).length, accent: 'text-amber-700' },
      { label: 'Failed Syncs', value: ss.filter((s) => Number(s.biometricSyncSummary?.failed || 0) > 0).length, accent: 'text-red-700' },
    ];
  }, [sessions]);

  const financeStats = useMemo(() => {
    const fs = sessions.filter((s) => String(s.migrationType || '').toUpperCase() === 'FINANCE');
    return [
      { label: 'Financial Migrations', value: fs.length },
      { label: 'Records Imported', value: fs.filter((s) => s.status !== 'ROLLED_BACK').reduce((a, s) => a + getReconciledCounts(s).imported, 0), accent: 'text-emerald-700', sub: 'Historical only (no charges)' },
      { label: 'Completed', value: fs.filter((s) => s.status === 'COMPLETED').length, accent: 'text-emerald-700' },
      { label: 'Unfinished Drafts', value: fs.filter((s) => DRAFT_STATUSES.has(s.status)).length, accent: 'text-amber-700' },
    ];
  }, [sessions]);

  return (
    <div
      className="bg-[var(--bg-card)] text-[var(--text-primary)] rounded-xl border border-[var(--border-primary)] p-4 sm:p-6 space-y-5 min-w-0"
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      {/* Compact Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-[26px] sm:text-[28px] font-bold text-[var(--text-primary)] tracking-tight leading-tight">
              Migration Center
            </h1>
            <span className="text-[13px] font-medium text-[var(--text-muted)] bg-[var(--bg-elevated)] px-2.5 py-0.5 rounded-md">
              {sessions.length} session{sessions.length === 1 ? '' : 's'}
            </span>
          </div>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            Import members, employees, and historical financial records while preserving original IDs and biometric PINs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Context-Aware Primary Action */}
          {(activeTab === 'overview' || activeTab === 'history') && (
            <div className="relative" ref={newMigMenuRef} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => {
                  setNewMigrationMenuOpen((o) => !o);
                  setAdvancedMenuOpen(false);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>New Migration</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {newMigrationMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-64 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-lg z-50 py-1">
                  <button
                    type="button"
                    onClick={() => startMigrationForType('MEMBERS')}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-2.5 text-[13px] text-[var(--text-primary)] cursor-pointer"
                  >
                    <Users className="w-4 h-4 text-[var(--accent-primary)]" />
                    <div>
                      <div className="font-semibold">Member Migration</div>
                      <div className="text-[11px] text-[var(--text-muted)]">Profiles, plans &amp; biometric PINs</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => startMigrationForType('STAFF')}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-2.5 text-[13px] text-[var(--text-primary)] cursor-pointer border-t border-slate-100"
                  >
                    <UserCheck className="w-4 h-4 text-[var(--accent-primary)]" />
                    <div>
                      <div className="font-semibold">Employee Migration</div>
                      <div className="text-[11px] text-[var(--text-muted)]">Staff roster, roles &amp; device sync</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => startMigrationForType('FINANCE')}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-2.5 text-[13px] text-[var(--text-primary)] cursor-pointer border-t border-slate-100"
                  >
                    <Receipt className="w-4 h-4 text-[var(--accent-primary)]" />
                    <div>
                      <div className="font-semibold">Payments &amp; Invoices</div>
                      <div className="text-[11px] text-[var(--text-muted)]">Historical ledger &amp; balances</div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'members' && !memberWizardOpen && (
            <button
              type="button"
              onClick={() => startMigrationForType('MEMBERS')}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Import Members</span>
            </button>
          )}

          {activeTab === 'employees' && !staffWizardOpen && (
            <button
              type="button"
              onClick={() => startMigrationForType('STAFF')}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Import Employees</span>
            </button>
          )}

          {activeTab === 'finance' && !financeWizardOpen && (
            <button
              type="button"
              onClick={() => startMigrationForType('FINANCE')}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Import Financial Records</span>
            </button>
          )}

          {activeTab === 'history' && (
            <button
              type="button"
              onClick={loadInitialData}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          )}

          {canRepairIds && activeTab === 'overview' && (
            <div className="relative" ref={advMenuRef} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => {
                  setAdvancedMenuOpen((o) => !o);
                  setNewMigrationMenuOpen(false);
                }}
                className="min-h-[38px] px-3 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Advanced Actions</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {advancedMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-60 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-lg z-50 py-1">
                  <button
                    type="button"
                    onClick={async () => {
                      setAdvancedMenuOpen(false);
                      if (!window.confirm('Run dry-run scan to repair previously migrated Member IDs and biometric PINs?')) {
                        return;
                      }
                      setLegacyRecoveryOpen(true);
                      setLegacyRecoveryLoading(true);
                      try {
                        const res = await migrationService.previewLegacyIdRecovery(selectedBranchId);
                        setLegacyRecoveryData(res);
                        setLegacyRecoverySelected((res.items || []).filter((i) => i.conflictStatus === 'READY').map((i) => i.profileId));
                      } catch (err) {
                        setError(err.message || 'Failed to load legacy ID recovery preview.');
                      } finally {
                        setLegacyRecoveryLoading(false);
                      }
                    }}
                    className="w-full text-left px-3.5 py-2 text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    Repair Migrated Member IDs
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setAdvancedMenuOpen(false);
                      try {
                        const preview = await migrationService.previewEmployeePinRecovery(selectedBranchId);
                        if (!preview.totalCandidates) {
                          setNotice('All migrated employee biometric PINs already match their original imported PINs.');
                          return;
                        }
                        const readyIds = (preview.items || []).filter((i) => i.conflictStatus === 'READY').map((i) => i.employeeDbId);
                        if (readyIds.length === 0) {
                          setError(`Found ${preview.totalCandidates} employee PIN mismatch(es), but ${preview.conflictCount} have conflicts requiring manual review.`);
                          return;
                        }
                        if (!window.confirm(`Found ${preview.totalCandidates} employee(s) with mismatched PINs (${readyIds.length} ready to restore, e.g. ${preview.items[0].currentPin} → ${preview.items[0].recoveredOriginalPin}). Restore original PINs now?`)) {
                          return;
                        }
                        const res = await migrationService.applyEmployeePinRecovery(readyIds);
                        setNotice(`Restored original biometric PINs for ${res.updatedCount} employee(s).`);
                      } catch (err) {
                        setError(err.message || 'Failed to run employee PIN recovery.');
                      }
                    }}
                    className="w-full text-left px-3.5 py-2 text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer border-t border-slate-100"
                  >
                    Repair Employee Biometric PINs
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Unified Navigation Tabs (legacy ?tab=employees|finance deep links still supported) */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-primary)] pb-3">
        {[
          { id: 'overview', label: 'Overview' },
          { id: 'members', label: memberWizardOpen ? 'Active Migration' : 'New Migration' },
          { id: 'history', label: 'History', count: sessions.length },
        ].map((tab) => {
          const isActive =
            activeTab === tab.id ||
            (tab.id === 'members' && (activeTab === 'employees' || activeTab === 'finance') && (staffWizardOpen || financeWizardOpen));
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.id === 'members' && !memberWizardOpen) {
                  startUnifiedMode('COMPLETE');
                } else {
                  navigateTab(tab.id);
                }
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-[13px] font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[var(--text-primary)] text-[var(--bg-card)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
                    isActive ? 'bg-[var(--bg-card)]/20 text-[var(--bg-card)]' : 'bg-[var(--bg-card)] text-[var(--text-muted)]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="px-4 py-3 rounded-md bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-center gap-2.5" role="alert">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {activeTab === 'overview' && (
        <UnifiedMigrationLanding
          sessions={sessions}
          branches={branches}
          overviewStats={overviewStats}
          unfinishedSessions={unfinishedSessions}
          onStartMode={startUnifiedMode}
          onOpenFinancialWizard={() => startMigrationForType('FINANCE')}
          onViewAllHistory={() => navigateTab('history')}
          onViewReport={handleViewReport}
          onResumeSession={handleResumeSession}
          onDownloadErrors={handleDownloadSessionErrors}
          onRetryFailed={handleRetrySessionFailed}
          onCancelSession={handleCancelMigrationSession}
          onDeleteDraft={handleDeleteMigrationDraft}
        />
      )}

      {activeTab === 'employees' && !staffWizardOpen && (
        <MigrationLandingView
          title="Employee Migration"
          description="Import staff and trainer rosters from spreadsheets, preserve original biometric PINs, and synchronize access across selected devices."
          migrationType="STAFF"
          startLabel="Import Employees"
          onDownloadTemplate={() => handleDownloadTemplate('EMPLOYEES', 'xlsx')}
          onStartMigration={() => startMigrationForType('STAFF')}
          stats={employeeStats}
          sessions={sessions}
          branches={branches}
          onViewReport={handleViewReport}
          onResumeSession={handleResumeSession}
          onDownloadErrors={handleDownloadSessionErrors}
          onRetryFailed={handleRetrySessionFailed}
          onCancelSession={handleCancelMigrationSession}
          onDeleteDraft={handleDeleteMigrationDraft}
        />
      )}

      {activeTab === 'employees' && staffWizardOpen && (
        <StaffMigrationWizard
          initialSessionId={staffSessionId}
          initialWizardOpen={true}
          branches={branches}
          devices={devices}
          sessions={sessions}
          defaultBranchId={selectedBranchId}
          onOpenStaffSession={(sid) => setStaffSessionId(sid)}
          onBackToEntry={() => {
            loadInitialData();
            setStaffWizardOpen(false);
          }}
          onDownloadTemplate={handleDownloadTemplate}
        />
      )}

      {activeTab === 'finance' && !financeWizardOpen && (
        <MigrationLandingView
          title="Payments & Invoices Migration"
          description="Import historical payments, invoices, discounts, outstanding balances, and refunds without initiating live charges."
          migrationType="FINANCE"
          startLabel="Import Financial Records"
          onDownloadTemplate={() => handleDownloadTemplate('FINANCIAL_COMBINED', 'xlsx')}
          onStartMigration={() => startMigrationForType('FINANCE')}
          stats={financeStats}
          sessions={sessions}
          branches={branches}
          onViewReport={handleViewReport}
          onResumeSession={handleResumeSession}
          onDownloadErrors={handleDownloadSessionErrors}
          onRetryFailed={handleRetrySessionFailed}
          onCancelSession={handleCancelMigrationSession}
          onDeleteDraft={handleDeleteMigrationDraft}
        />
      )}

      {activeTab === 'finance' && financeWizardOpen && (
        <FinanceMigrationWizard
          sessionId={financeSessionId}
          initialWizardOpen={true}
          branches={branches}
          sessions={sessions}
          onSessionChange={(sid) => setFinanceSessionId(sid)}
          onOpenFinanceSession={(sid) => setFinanceSessionId(sid)}
          onDownloadTemplate={handleDownloadTemplate}
          onExitWizard={() => {
            loadInitialData();
            setFinanceWizardOpen(false);
          }}
        />
      )}

      {activeTab === 'members' && !memberWizardOpen && (
        <MigrationLandingView
          title="Member Migration"
          description="Import member profiles, active plans, historical attendance, and biometric PIN mappings while preserving original member IDs."
          migrationType="MEMBERS"
          startLabel="Import Members"
          onDownloadTemplate={() => handleDownloadTemplate('MEMBERS', 'xlsx')}
          onStartMigration={() => startMigrationForType('MEMBERS')}
          stats={memberStats}
          sessions={sessions}
          branches={branches}
          onViewReport={handleViewReport}
          onResumeSession={handleResumeSession}
          onDownloadErrors={handleDownloadSessionErrors}
          onRetryFailed={handleRetrySessionFailed}
          onCancelSession={handleCancelMigrationSession}
          onDeleteDraft={handleDeleteMigrationDraft}
        />
      )}

      {activeTab === 'members' && memberWizardOpen && (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
              <button
              type="button"
              onClick={() => {
                loadInitialData();
                setMemberWizardOpen(false);
                setActiveTab('overview');
                setSearchParams({ tab: 'overview' });
              }}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Migration Center
            </button>
            {activeSession && (
              <span className="text-[12px] font-mono text-[var(--text-muted)]">
                Session: {activeSession.name}
              </span>
            )}
          </div>

          {!(step === 5 && ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK'].includes(activeSession?.status)) && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
              <MigrationStepper
                steps={STEPS}
                currentStep={step}
                maxCompletedStep={activeSession ? Math.max(step - 1, 1) : 0}
                onStepSelect={(nextStep) => {
                  if (nextStep === 1 || activeSession) setStep(nextStep);
                }}
              />
            </div>
          )}

          {/* STEP 1: SETUP & MULTI-FILE UPLOAD */}
          {step === 1 && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-5 sm:p-6 space-y-5">
              <div className="space-y-4 pb-4 border-b border-[var(--border-secondary)]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Migration Mode</label>
                    <select
                      value={migrationMode}
                      onChange={(e) => setMigrationMode(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-[13px] text-[var(--text-primary)]"
                    >
                      {MIGRATION_MODES.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </select>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                      {MIGRATION_MODES.find((m) => m.value === migrationMode)?.desc}
                    </p>
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Source Platform</label>
                    <select
                      value={sourcePlatform}
                      onChange={(e) => setSourcePlatform(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-[13px] text-[var(--text-primary)]"
                    >
                      {SOURCE_PLATFORMS.map((p) => (
                        <option key={p.value} value={p.value}>{p.label}</option>
                      ))}
                    </select>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                      Scopes source IDs so records from different platforms never collide.
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                      Select Data Category to Upload (multiple files allowed per category)
                    </label>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Legacy .xls files are unsupported — save as .xlsx or .csv first
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CATEGORIES.map((c) => {
                      const active = uploadCategory === c;
                      const catFileCount = (activeSession?.sources || []).filter((s) => s.category === c).length;
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setUploadCategory(c)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[12px] font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--accent-solid)] border-[var(--accent-solid)] text-white'
                              : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span>{formatCategoryLabel(c)}</span>
                          {c !== 'AUTO' && catFileCount > 0 && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                                active ? 'bg-white/20 text-white' : 'bg-[var(--bg-card)] text-[var(--text-primary)]'
                              }`}
                            >
                              {catFileCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <MigrationFileDropzone
                multiple={true}
                files={uploadFiles}
                onFilesSelect={(incoming) => setUploadFiles((prev) => [...prev, ...incoming])}
                onRemoveFileAt={(idx) => setUploadFiles((prev) => prev.filter((_, i) => i !== idx))}
                onDownloadTemplate={() => handleDownloadTemplate('MEMBERS', 'xlsx')}
                templateLabel="Download Member Template"
                uploading={busy}
                uploadProgress={busy ? 70 : 0}
                title="Upload Member Spreadsheet(s)"
                description="Export your members list from your previous software as Excel (.xlsx) or CSV (.csv). Upload one file or multiple split files (e.g., 1,000 rows per file) — GymOS consolidates them automatically."
                advancedOptions={
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Report Type</label>
                      <select
                        value={uploadCategory}
                        onChange={(e) => setUploadCategory(e.target.value)}
                        className="w-full min-h-[36px] px-2.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-[13px] text-[var(--text-primary)]"
                      >
                        {CATEGORIES.map((c) => <option key={c} value={c}>{formatCategoryLabel(c)}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Worksheet Name (Optional)</label>
                      <input
                        type="text"
                        placeholder="Auto-detect"
                        value={uploadSheetName}
                        onChange={(e) => setUploadSheetName(e.target.value)}
                        className="w-full min-h-[36px] px-2.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-[13px] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Header Row # (Optional)</label>
                      <input
                        type="number"
                        min="1"
                        placeholder="Auto-detect"
                        value={uploadHeaderRow}
                        onChange={(e) => setUploadHeaderRow(e.target.value)}
                        className="w-full min-h-[36px] px-2.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-[13px] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                }
              />

              {activeSession?.sources?.length > 0 && (
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                      Uploaded Files in Session ({activeSession.sources.length})
                    </span>
                    <span className="text-[12px] text-[var(--text-secondary)]">
                      Combined:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {activeSession.totals?.totalRecords ?? activeSession.sources.reduce((a, s) => a + Number(s.rowCount || 0), 0)}
                      </strong>{' '}
                      record(s)
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {activeSession.sources.map((src) => (
                      <div key={src.sourceId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[12px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileSpreadsheet className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                          <span className="font-medium text-[var(--text-primary)] truncate">{src.fileName || src.sourceId}</span>
                          <span className="text-[11px] text-[var(--text-muted)]">{src.rowCount || 0} row(s)</span>
                          {src.validationStatus === 'DUPLICATE' && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 text-[10px] font-semibold">
                              Duplicate File
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRemoveUploadedSource(src.sourceId, src.fileName)}
                          className="text-[11px] font-medium text-red-600 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                {activeSession?.sources?.length > 0 && uploadFiles.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="min-h-[40px] px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[13px] font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    Continue to Review ({activeSession.sources.length} file{activeSession.sources.length === 1 ? '' : 's'})
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy || uploadFiles.length === 0}
                  onClick={handleUploadAndAnalyze}
                  className="min-h-[40px] px-5 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {busy
                      ? 'Analyzing Files...'
                      : uploadFiles.length > 1
                        ? `Upload & Analyze ${uploadFiles.length} Files`
                        : 'Upload & Analyze Report'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: REVIEW MEMBERS */}
          {step === 2 && activeSession && (
            <div className="space-y-5">
              {/* Summary Metrics */}
              <div className="px-3.5 py-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />
                <span>
                  <strong className="text-[var(--text-primary)]">Original member IDs and biometric PINs are preserved during migration.</strong>{' '}
                  New members registered in GymOS afterward continue sequentially above the highest imported ID.
                </span>
              </div>

              {uploadWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Upload notices ({uploadWarnings.length})</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {uploadWarnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
              )}

              {activeSession.sources?.length > 0 && (
                <FileMappingWorkspace
                  session={activeSession}
                  busy={busy}
                  onAddMoreFiles={() => setStep(1)}
                  onRemoveSource={handleRemoveUploadedSource}
                  onChangeSourceCategory={async (sourceId, nextCategory, fileName) => {
                    if (!activeSession?._id || !sourceId || !nextCategory) return;
                    setBusy(true);
                    setError('');
                    try {
                      const res = await migrationService.updateSourceCategory(activeSession._id, sourceId, nextCategory);
                      if (res.session) setActiveSession(res.session);
                      await refreshActiveSession(activeSession._id);
                      setNotice(
                        `Category for "${fileName || sourceId}" updated to ${nextCategory.replace(/_/g, ' ')}, mappings regenerated, and records revalidated.`
                      );
                    } catch (err) {
                      setError(err.message || 'Failed to update file category.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onSaveMappingAndRestage={async ({ nextMappings, sourceIds }) => {
                    if (!activeSession?._id) return;
                    setBusy(true);
                    setError('');
                    try {
                      await migrationService.updateConfig(activeSession._id, {
                        columnMappings: nextMappings,
                      });
                      for (const sid of sourceIds) {
                        await migrationService.restageSession(activeSession._id, { sourceId: sid });
                      }
                      await refreshActiveSession(activeSession._id);
                      setNotice(
                        `Column mapping saved and ${sourceIds.length} file${sourceIds.length === 1 ? '' : 's'} revalidated without creating duplicates.`
                      );
                    } catch (err) {
                      setError(err.message || 'Failed to save mapping and revalidate.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              )}

              <MigrationSummaryStrip
                counts={counts}
                extractedPlansCount={extractedPlans.length}
                classificationFilter={classificationFilter}
                onFilterChange={(key) => {
                  setClassificationFilter(key);
                  setConflictReasonFilter('');
                  setStagingPage(1);
                  if (key === 'NEEDS_REVIEW') {
                    setPreviewCategoryFilter('ALL');
                    setPreviewSourceFilter('ALL');
                    refreshActiveSession(activeSession._id, {
                      classification: key,
                      category: 'ALL',
                      sourceId: 'ALL',
                      conflictReason: '',
                      page: 1,
                    });
                  } else {
                    refreshActiveSession(activeSession._id, {
                      classification: key,
                      conflictReason: '',
                      page: 1,
                    });
                  }
                }}
                onOpenNextConflict={handleOpenNextConflict}
                selectedCount={selectedStagingIds.length}
                bulkActionBusy={bulkActionBusy}
                onBulkSkipSelected={handleBulkSkipSelected}
                onExportIssuesCsv={handleExportIssuesCsv}
              />

              {classificationFilter === 'NEEDS_REVIEW' && conflictBreakdown.length > 0 && (
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Unresolved Issues Grouped by Reason ({conflictBreakdown.reduce((a, g) => a + g.count, 0).toLocaleString()} total across all categories &amp; files)
                    </span>
                    {conflictReasonFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          setConflictReasonFilter('');
                          setStagingPage(1);
                          refreshActiveSession(activeSession._id, { conflictReason: '', page: 1 });
                        }}
                        className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        Show all reasons
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[var(--border-secondary)] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-card)]">
                    {conflictBreakdown.map((grp, idx) => {
                      const active = conflictReasonFilter === grp.reason;
                      const isDateStatus = grp.category === 'MEMBERSHIPS' && grp.matchStatus === 'MANUAL_REVIEW';
                      return (
                        <div
                          key={`${grp.category}-${grp.matchStatus}-${idx}`}
                          className={`px-3 py-2 flex flex-wrap items-start justify-between gap-2 text-xs ${active ? 'bg-[var(--accent-soft)]/50' : ''}`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setConflictReasonFilter(active ? '' : grp.reason);
                              setPreviewCategoryFilter(grp.category);
                              setStagingPage(1);
                              refreshActiveSession(activeSession._id, {
                                classification: 'NEEDS_REVIEW',
                                category: active ? 'ALL' : grp.category,
                                conflictReason: active ? '' : grp.reason,
                                page: 1,
                              });
                            }}
                            className="flex-1 min-w-0 text-left cursor-pointer space-y-0.5"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[10px] font-semibold text-[var(--text-secondary)]">
                                {grp.category}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-[var(--warning)] text-[10px] font-semibold">
                                {isDateStatus
                                  ? 'Date / Status Conflict'
                                  : grp.matchStatus === 'EXISTING_CONFLICT'
                                    ? 'Member ID Conflict'
                                    : grp.validationStatus === 'DUPLICATE'
                                      ? 'Duplicate'
                                      : grp.matchStatus.replace(/_/g, ' ')}
                              </span>
                              <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                                {grp.count.toLocaleString()} record{grp.count === 1 ? '' : 's'}
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] break-words whitespace-normal leading-relaxed">
                              {grp.reason}
                            </div>
                          </button>
                          {grp.safeForBulkSkip && (
                            <button
                              type="button"
                              disabled={bulkActionBusy}
                              onClick={async () => {
                                if (!window.confirm(`Skip all ${grp.count} unambiguous ${grp.validationStatus.toLowerCase()} record(s) with this exact reason?`)) return;
                                setBulkActionBusy(true);
                                try {
                                  const matchRes = await migrationService.listStagingRecords(activeSession._id, {
                                    classification: 'NEEDS_REVIEW',
                                    category: grp.category,
                                    conflictReason: grp.reason,
                                    page: 1,
                                    limit: 500,
                                  });
                                  const ids = (matchRes.records || []).map((r) => r._id).filter(Boolean);
                                  if (ids.length > 0) {
                                    await migrationService.bulkResolveConflicts(activeSession._id, {
                                      recordIds: ids,
                                      action: 'SKIP',
                                      resolutionNote: `Bulk skipped identical ${grp.validationStatus} issue: ${grp.reason}`,
                                    });
                                    setConflictReasonFilter('');
                                    await refreshActiveSession(activeSession._id, { classification: 'NEEDS_REVIEW', category: 'ALL', conflictReason: '', page: 1 });
                                    setNotice(`Skipped ${ids.length} unambiguous record(s).`);
                                  }
                                } catch (err) {
                                  setError(err.message || 'Bulk skip failed.');
                                } finally {
                                  setBulkActionBusy(false);
                                }
                              }}
                              className="shrink-0 px-2.5 py-1 rounded border border-[var(--banner-warning-border)] bg-[var(--banner-warning-bg)] text-[var(--banner-warning-text)] text-[11px] font-medium cursor-pointer disabled:opacity-50"
                            >
                              Skip All ({grp.count})
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {reconciliationSummary?.byCategory &&
                (reconciliationSummary.byCategory.MEMBERSHIPS > 0 ||
                  reconciliationSummary.byCategory.EMPLOYEES > 0) && (
                  <div className="px-3.5 py-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">Category Breakdown:</span>
                    {Object.entries(reconciliationSummary.byCategory).map(([cat, cnt]) => (
                      <span key={cat} className="text-[var(--text-secondary)]">
                        <strong className="text-[var(--text-primary)]">{cnt}</strong> {cat.toLowerCase()}
                      </span>
                    ))}
                    {reconciliationSummary.byCategory.MEMBERSHIPS > 0 && reconciliationSummary.membershipEligibility && (
                      <>
                        <span className="text-[var(--text-muted)]">|</span>
                        <span className="text-emerald-700 font-medium">
                          Active: {reconciliationSummary.membershipEligibility.active}
                        </span>
                        <span className="text-slate-600 font-medium">
                          Expired: {reconciliationSummary.membershipEligibility.expired}
                        </span>
                        {reconciliationSummary.membershipEligibility.future > 0 && (
                          <span className="text-sky-700 font-medium">
                            Future: {reconciliationSummary.membershipEligibility.future}
                          </span>
                        )}
                        {(reconciliationSummary.membershipEligibility.frozen + reconciliationSummary.membershipEligibility.suspended) > 0 && (
                          <span className="text-amber-700 font-medium">
                            Frozen/Suspended: {reconciliationSummary.membershipEligibility.frozen + reconciliationSummary.membershipEligibility.suspended}
                          </span>
                        )}
                        {reconciliationSummary.membershipEligibility.unmatchedMembers > 0 && (
                          <span className="text-rose-700 font-medium">
                            Unmatched Members: {reconciliationSummary.membershipEligibility.unmatchedMembers}
                          </span>
                        )}
                        {reconciliationSummary.membershipEligibility.dateConflicts > 0 && (
                          <span className="text-amber-700 font-medium">
                            Date/Status Conflicts: {reconciliationSummary.membershipEligibility.dateConflicts}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                )}

              {/* Membership Plan Reconciliation (Inline) */}
              {extractedPlans.length > 0 && (
                <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold uppercase text-[var(--text-primary)]">Membership Plans Detected ({extractedPlans.length})</h3>
                      <p className="text-[11px] text-[var(--text-muted)]">Original start & expiry dates are preserved. Missing plans will be created automatically unless mapped.</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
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
                        <div key={p.importedKey} className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-semibold text-[var(--text-primary)]">{p.planName}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">{p.recordCount} member(s) • ~{p.inferredDurationDays || 30} days</div>
                          </div>
                          <select
                            value={cfg.action === 'MAP_EXISTING' && cfg.targetPlanId ? `MAP:${cfg.targetPlanId}` : cfg.action}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val.startsWith('MAP:')) {
                                updatePlan({ action: 'MAP_EXISTING', targetPlanId: val.slice(4) });
                              } else {
                                updatePlan({ action: val, targetPlanId: '' });
                              }
                            }}
                            className="min-h-[34px] px-2.5 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
                          >
                            <option value="CREATE_NEW">Create New Plan "{p.planName}"</option>
                            {existingPlans.map((ep) => (
                              <option key={ep._id} value={`MAP:${ep._id}`}>Map to: {ep.name}</option>
                            ))}
                            <option value="SKIP">Skip Membership Creation</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Searchable Member Preview */}
              <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[var(--accent-primary)]" />
                    <h3 className="font-display text-sm font-bold uppercase text-[var(--text-primary)]">
                      {previewCategoryFilter === 'ALL'
                        ? 'Unified Record Preview'
                        : `${previewCategoryFilter.replace(/_/g, ' ')} Preview`}{' '}
                      (Showing {stagingRecords.length} of {stagingTotal} · {counts.total} total)
                    </h3>
                    {counts.attention > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-[var(--warning)] text-[11px] font-bold">
                        {counts.attention} need review
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(activeSession.sources || []).length > 0 && (
                      <select
                        aria-label="Filter by category"
                        value={previewCategoryFilter}
                        onChange={(e) => {
                          setPreviewCategoryFilter(e.target.value);
                          setStagingPage(1);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] cursor-pointer"
                      >
                        <option value="ALL">All Categories</option>
                        {Array.from(new Set((activeSession.sources || []).map((s) => s.category).filter(Boolean))).map((cat) => (
                          <option key={cat} value={cat}>
                            {String(cat).replace(/_/g, ' ')}
                          </option>
                        ))}
                      </select>
                    )}
                    {(activeSession.sources || []).length > 1 && (
                      <select
                        aria-label="Filter by source file"
                        value={previewSourceFilter}
                        onChange={(e) => {
                          setPreviewSourceFilter(e.target.value);
                          setStagingPage(1);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] cursor-pointer max-w-[200px]"
                      >
                        <option value="ALL">All Files ({activeSession.sources.length})</option>
                        {activeSession.sources.map((src) => (
                          <option key={src.sourceId} value={src.sourceId}>
                            {src.fileName || src.sourceId}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2.5" />
                      <input
                        type="text"
                        placeholder="Search name, ID, PIN, phone, plan..."
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        className="min-h-[34px] pl-8 pr-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
                      />
                    </div>
                    <select
                      aria-label="Sort records"
                      value={`${stagingSortBy}:${stagingSortOrder}`}
                      onChange={(e) => {
                        const [sb, so] = e.target.value.split(':');
                        setStagingSortBy(sb);
                        setStagingSortOrder(so);
                        setStagingPage(1);
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] cursor-pointer"
                    >
                      <option value="rowIndex:asc">Row Order (Asc)</option>
                      <option value="memberId:asc">Member ID (Asc)</option>
                      <option value="memberId:desc">Member ID (Desc)</option>
                      <option value="name:asc">Member Name (A–Z)</option>
                      <option value="name:desc">Member Name (Z–A)</option>
                      <option value="startDate:desc">Start Date (Newest)</option>
                      <option value="expiryDate:asc">Expiry Date (Earliest)</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowAdvancedMapping((v) => !v)}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] cursor-pointer"
                    >
                      {showAdvancedMapping ? 'Hide Column Mapping' : 'Advanced Column Mapping'}
                    </button>
                  </div>
                </div>

                {/* Optional Advanced Column Mapping Drawer */}
                {showAdvancedMapping && lastMappingInfo && (() => {
                  const allSources = activeSession.sources || [];
                  const activeSrc =
                    allSources.find((s) => s.sourceId === selectedMappingSourceId) ||
                    allSources.slice(-1)[0];
                  const srcId = activeSrc?.sourceId;
                  const curMap = (srcId && activeSession.columnMappings?.[srcId]) || lastMappingInfo.mappings || {};
                  const mappedTargets = new Set(Object.values(curMap).filter((v) => v && v !== '__IGNORE__' && v !== '__STAGED_METADATA__'));
                  const searchLower = fieldSearch.trim().toLowerCase();
                  const groupedFields = {};
                  for (const f of (lastMappingInfo.availableFields || [])) {
                    if (searchLower && !f.label.toLowerCase().includes(searchLower)) continue;
                    const g = f.group || 'Other';
                    if (!groupedFields[g]) groupedFields[g] = [];
                    groupedFields[g].push(f);
                  }
                  const activeHeaders = activeSrc?.headers?.length
                    ? activeSrc.headers.map((h) => ({
                        sourceColumn: h,
                        samples: (activeSrc.sampleRows || []).slice(0, 2).map((r) => r?.[h]).filter(Boolean),
                        suggestedField: curMap[h] || '__IGNORE__',
                      }))
                    : (lastMappingInfo.details || []);
                  return (
                    <div className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-[var(--text-primary)]">Column Mapping Overrides</span>
                          {allSources.length > 1 && (
                            <select
                              aria-label="Select file to map"
                              value={srcId || ''}
                              onChange={(e) => setSelectedMappingSourceId(e.target.value)}
                              className="min-h-[30px] px-2 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
                            >
                              {allSources.map((s) => (
                                <option key={s.sourceId} value={s.sourceId}>
                                  {s.fileName || s.sourceId} ({s.rowCount || 0} rows)
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        <input
                          type="text"
                          placeholder="Filter destination fields..."
                          value={fieldSearch}
                          onChange={(e) => setFieldSearch(e.target.value)}
                          className="min-h-[32px] px-2.5 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
                        />
                      </div>
                      <div className="overflow-x-auto max-h-72">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-[var(--border-primary)] text-[var(--text-muted)] font-mono uppercase text-[10px]">
                            <tr>
                              <th className="py-1.5 pr-3">Source Column</th>
                              <th className="py-1.5 pr-3">Samples</th>
                              <th className="py-1.5">Destination Field</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#2A2A32]">
                            {activeHeaders.map((d) => {
                              const currentVal = curMap[d.sourceColumn] || d.suggestedField || '__IGNORE__';
                              return (
                                <tr key={d.sourceColumn}>
                                  <td className="py-1.5 pr-3 font-mono text-[var(--text-primary)]">{d.sourceColumn}</td>
                                  <td className="py-1.5 pr-3 text-[var(--text-muted)]">{(d.samples || []).slice(0, 2).join(', ') || '—'}</td>
                                  <td className="py-1.5">
                                    <select
                                      value={currentVal}
                                      onChange={(e) => {
                                        if (!srcId) return;
                                        const nextMap = {
                                          ...(activeSession.columnMappings || {}),
                                          [srcId]: { ...curMap, [d.sourceColumn]: e.target.value },
                                        };
                                        handleSaveMappingOverride(nextMap, null);
                                      }}
                                      className="min-h-[30px] px-2 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
                                    >
                                      <option value="__IGNORE__">-- Ignore --</option>
                                      <option value="__STAGED_METADATA__">Preserve as Staged Metadata</option>
                                      {Object.entries(groupedFields).map(([gName, fields]) => (
                                        <optgroup key={gName} label={gName}>
                                          {fields.map((f) => (
                                            <option key={f.key} value={f.key} disabled={mappedTargets.has(f.key) && currentVal !== f.key}>
                                              {f.label}{f.required ? ' *' : ''}
                                            </option>
                                          ))}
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
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { key: 'ALL', label: 'All Records' },
                    { key: 'NEEDS_REVIEW', label: 'Needs Review' },
                    { key: 'READY_TO_IMPORT', label: 'Ready to Import' },
                    { key: 'RESOLVED', label: 'Resolved' },
                    { key: 'SKIPPED', label: 'Skipped' },
                    { key: 'SHARED_CONTACT', label: 'Shared Phone' },
                    { key: 'NEW_MEMBER', label: 'New Members' },
                    { key: 'EXISTING_MATCH', label: 'Existing Matches' },
                    { key: 'ARCHIVED_MATCH', label: 'Deleted Members' },
                    { key: 'DUPLICATE', label: 'Duplicates' },
                    { key: 'ID_CONFLICT', label: 'ID Conflicts' },
                    { key: 'BIOMETRIC_CONFLICT', label: 'Biometric Conflicts' },
                    { key: 'EXISTING_DEVICE_USER', label: 'Existing Device Users' },
                    { key: 'INVALID', label: 'Invalid Records' },
                    { key: 'BLOCKED', label: 'Blocked' },
                  ].map((pill) => (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => {
                        setClassificationFilter(pill.key);
                        setStagingPage(1);
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium border cursor-pointer ${
                        classificationFilter === pill.key
                          ? 'bg-[#F03B2E] border-[var(--accent-primary)] text-white'
                          : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>

                <div className="overflow-auto max-h-[520px] border border-[var(--border-primary)] rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-[var(--bg-card)] border-b border-[var(--border-primary)] text-[var(--text-muted)] font-mono uppercase text-[10px]">
                      <tr>
                        <th className="py-2.5 px-2 w-8">
                          <input
                            type="checkbox"
                            aria-label="Select visible rows"
                            checked={stagingRecords.length > 0 && stagingRecords.every((r) => selectedStagingIds.includes(r._id))}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedStagingIds(Array.from(new Set([...selectedStagingIds, ...stagingRecords.map((r) => r._id)])));
                              } else {
                                const vis = new Set(stagingRecords.map((r) => r._id));
                                setSelectedStagingIds(selectedStagingIds.filter((id) => !vis.has(id)));
                              }
                            }}
                          />
                        </th>
                        <th className="py-2.5 px-2.5">Row #</th>
                        <th className="py-2.5 px-2.5">Original ID</th>
                        <th className="py-2.5 px-2.5">GymOS ID</th>
                        <th className="py-2.5 px-2.5">Biometric PIN</th>
                        <th className="py-2.5 px-2.5">Member Name</th>
                        <th className="py-2.5 px-2.5">Phone</th>
                        <th className="py-2.5 px-2.5">Plan / Dates</th>
                        <th className="py-2.5 px-2.5">Classification</th>
                        <th className="py-2.5 px-2.5">Status</th>
                        <th className="py-2.5 px-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2A2A32]">
                      {stagingLoading ? (
                        <tr>
                          <td colSpan={11} className="py-8 text-center text-[var(--text-muted)]">Loading records...</td>
                        </tr>
                      ) : stagingRecords.length === 0 ? (
                        <tr>
                          <td colSpan={11} className="py-8 text-center text-[var(--text-muted)]">
                            No records match your search or filter criteria.
                          </td>
                        </tr>
                      ) : stagingRecords.map((r) => {
                        const d = r.normalizedData || {};
                        const sDt = d.startDate ? new Date(d.startDate).toLocaleDateString() : '—';
                        const eDt = d.expiryDate ? new Date(d.expiryDate).toLocaleDateString() : '—';
                        const reasonText = [...(r.validationErrors || []), ...(r.matchEvidence || [])].filter(Boolean)[0] || '';
                        const isLinkedSamePerson =
                          Boolean(r.matchedClientProfileId?.clientId) &&
                          (
                            ['LINK_EXISTING', 'CONFIRM_MATCH', 'UPDATE_EXISTING', 'MERGE_EXISTING', 'RESTORE_ARCHIVED'].includes(r.resolutionAction) ||
                            r.matchStatus === 'VERIFIED_MATCH'
                          );
                        const gymosIdDisplay =
                          isLinkedSamePerson
                            ? r.matchedClientProfileId.clientId
                            : (r.resolvedIdentifiers?.gymosMemberId ||
                              d.proposedGymosId ||
                              (d.legacyMemberId && /^[1-9]\d{0,8}$/.test(String(d.legacyMemberId).trim())
                                ? String(d.legacyMemberId).trim()
                                : 'Auto-Seq'));
                        const bioPinDisplay =
                          r.resolvedIdentifiers?.biometricPin ||
                          d.biometricPin ||
                          d.proposedBiometricPin ||
                          (gymosIdDisplay !== 'Auto-Seq' ? gymosIdDisplay : 'Auto-Seq');
                        const rowCat = String(r.category || 'MEMBERS').toUpperCase();
                        const newRecordLabel =
                          rowCat === 'MEMBERSHIPS'
                            ? 'Membership Record'
                            : rowCat === 'PAYMENTS'
                              ? 'Payment Record'
                              : rowCat === 'INVOICES'
                                ? 'Invoice Record'
                                : rowCat === 'REFUNDS'
                                  ? 'Refund Record'
                                  : rowCat === 'MEMBERSHIP_PLANS'
                                    ? 'Membership Plan'
                                    : rowCat === 'EMPLOYEES'
                                      ? 'New Employee'
                                      : rowCat === 'TRAINERS'
                                        ? 'Trainer Record'
                                        : rowCat === 'ATTENDANCE'
                                          ? 'Attendance Log'
                                          : rowCat === 'BIOMETRIC_MAPPINGS'
                                            ? 'Biometric Mapping'
                                            : 'New Member';
                        const badge =
                          r.validationStatus === 'INVALID'
                            ? { label: 'Invalid Record', cls: 'bg-rose-500/20 text-[var(--danger)]' }
                            : r.validationStatus === 'DUPLICATE'
                              ? { label: 'Duplicate Record', cls: 'bg-amber-500/20 text-[var(--warning)]' }
                              : r.matchStatus === 'ARCHIVED_MATCH'
                                ? { label: 'Deleted Member', cls: 'bg-orange-500/20 text-orange-300' }
                                : ['UNMATCHED_BIOMETRIC', 'DEVICE_PIN_ALREADY_EXISTS', 'EXISTING_DEVICE_USER_MATCH'].includes(r.matchStatus)
                                  ? { label: 'Existing Device User', cls: 'bg-cyan-500/20 text-cyan-300' }
                                  : ['PIN_CONFLICT', 'DEVICE_CONFLICT', 'DEVICE_PIN_INCOMPATIBLE', 'PIN_ASSIGNED_TO_ACTIVE_MEMBER', 'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE', 'STALE_DEVICE_ASSOCIATION'].includes(r.matchStatus)
                                    ? { label: 'Biometric Conflict', cls: 'bg-rose-500/20 text-[var(--danger)]' }
                                    : r.matchStatus === 'SHARED_CONTACT_MATCH'
                                      ? { label: 'Shared Phone Match', cls: 'bg-amber-500/20 text-[var(--warning)]' }
                                      : r.matchStatus === 'MANUAL_REVIEW'
                                        ? { label: rowCat === 'MEMBERSHIPS' ? 'Date / Status Conflict' : 'Needs Review', cls: 'bg-amber-500/20 text-[var(--warning)]' }
                                        : r.matchStatus === 'EXISTING_CONFLICT'
                                          ? { label: 'Member ID Conflict', cls: 'bg-rose-500/20 text-[var(--danger)]' }
                                          : r.matchStatus === 'PLAN_CONFLICT'
                                            ? { label: 'Plan Conflict', cls: 'bg-violet-500/20 text-violet-300' }
                                            : r.matchStatus === 'UNMATCHED_MEMBER'
                                              ? { label: 'Unmatched Member Ref', cls: 'bg-amber-500/20 text-[var(--warning)]' }
                                              : ['VERIFIED_MATCH', 'SUGGESTED_MATCH'].includes(r.matchStatus) || r.matchedClientProfileId
                                                ? { label: rowCat === 'MEMBERS' || rowCat === 'ACTIVE_MEMBERS' || rowCat === 'ALL_MEMBERS' ? 'Existing Member Match' : 'Matched Member', cls: 'bg-sky-500/20 text-sky-300' }
                                                : { label: newRecordLabel, cls: 'bg-emerald-500/20 text-[var(--success)]' };

                        const isNeedsReview =
                          r.resolutionAction === 'PENDING' &&
                          (
                            r.validationStatus === 'INVALID' ||
                            r.validationStatus === 'DUPLICATE' ||
                            [
                              'EXISTING_CONFLICT',
                              'PIN_CONFLICT',
                              'DEVICE_CONFLICT',
                              'DEVICE_PIN_INCOMPATIBLE',
                              'DEVICE_PIN_ALREADY_EXISTS',
                              'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
                              'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
                              'STALE_DEVICE_ASSOCIATION',
                              'SHARED_CONTACT_MATCH',
                              'PLAN_CONFLICT',
                              'MANUAL_REVIEW',
                              'UNMATCHED_BIOMETRIC',
                              'ARCHIVED_MATCH',
                              'SUGGESTED_MATCH',
                            ].includes(r.matchStatus)
                          );

                        const statusBadge =
                          r.resolutionAction === 'SKIP' || r.resolutionAction === 'DEFER'
                            ? { label: 'Skipped', cls: 'bg-[#2A2A32] text-[var(--text-muted)]' }
                            : r.validationStatus === 'INVALID' && r.resolutionAction === 'PENDING'
                              ? { label: 'Blocked', cls: 'bg-rose-500/20 text-[var(--danger)]' }
                              : isNeedsReview
                                ? { label: 'Needs Review', cls: 'bg-amber-500/20 text-[var(--warning)]' }
                                : r.resolvedAt && r.resolutionAction !== 'PENDING'
                                  ? { label: 'Resolved', cls: 'bg-sky-500/20 text-sky-300' }
                                  : { label: 'Ready to Import', cls: 'bg-emerald-500/20 text-[var(--success)]' };

                        const actionLabel =
                          r.validationStatus === 'INVALID' && r.resolutionAction === 'PENDING'
                            ? 'Fix Record'
                            : r.matchStatus === 'ARCHIVED_MATCH' && r.resolutionAction === 'PENDING'
                              ? 'Restore Member'
                              : ['UNMATCHED_BIOMETRIC', 'DEVICE_PIN_ALREADY_EXISTS'].includes(r.matchStatus) && r.resolutionAction === 'PENDING'
                                ? 'Review Device User'
                                : r.matchStatus === 'SUGGESTED_MATCH' && r.resolutionAction === 'PENDING'
                                  ? 'Review Match'
                                  : isNeedsReview
                                    ? 'Resolve Conflict'
                                    : 'View Details';

                        return (
                          <tr key={r._id} className="hover:bg-[var(--bg-elevated)]/40">
                            <td className="py-2 px-2">
                              <input
                                type="checkbox"
                                aria-label={`Select row ${Number(r.rowIndex || 0) + 1}`}
                                checked={selectedStagingIds.includes(r._id)}
                                onChange={(e) => {
                                  if (e.target.checked) setSelectedStagingIds((p) => [...p, r._id]);
                                  else setSelectedStagingIds((p) => p.filter((id) => id !== r._id));
                                }}
                              />
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[var(--text-muted)]">
                              <div>#{r.sourceRowNumber || Number(r.rowIndex || 0) + 1}</div>
                              {r.sourceFileName && (
                                <div className="text-[10px] font-sans text-[var(--text-muted)] truncate max-w-[120px]" title={r.sourceFileName}>
                                  {r.sourceFileName}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[var(--text-muted)]">{d.legacyMemberId || '—'}</td>
                            <td className="py-2 px-2.5 font-mono font-bold text-emerald-400">{gymosIdDisplay}</td>
                            <td className="py-2 px-2.5 font-mono text-[var(--text-primary)]">{bioPinDisplay}</td>
                            <td className="py-2 px-2.5 font-semibold text-[var(--text-primary)]">{d.fullName || '—'}</td>
                            <td className="py-2 px-2.5 font-mono">{d.phone || '—'}</td>
                            <td className="py-2 px-2.5">
                              <div className="truncate max-w-[160px]">{d.planName || '—'}</div>
                              <div className="font-mono text-[10px] text-[var(--text-muted)]">{sDt} → {eDt}</div>
                            </td>
                            <td className="py-2 px-2.5">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${badge.cls}`}>
                                {badge.label}
                              </span>
                              {r.matchedClientProfileId && (
                                <div className="text-[10px] text-sky-300 mt-0.5">
                                  Matched: {r.matchedClientProfileId.name} ({r.matchedClientProfileId.clientId})
                                </div>
                              )}
                              {reasonText && (
                                <div className="text-[10px] text-[var(--text-muted)] mt-0.5 max-w-[210px] truncate" title={reasonText}>
                                  {reasonText}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2.5">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${statusBadge.cls}`}>
                                {statusBadge.label}
                              </span>
                              {r.resolutionAction && r.resolutionAction !== 'PENDING' && r.resolvedAt && (
                                <div className="text-[10px] text-[var(--text-muted)] mt-0.5 font-mono">
                                  {r.resolutionAction.replace(/_/g, ' ')}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setConflictDrawerRecordId(r._id)}
                                  className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer border ${
                                    isNeedsReview
                                      ? 'bg-[#F03B2E] border-[var(--accent-primary)] text-white hover:bg-[#D93226]'
                                      : 'bg-[var(--bg-card)] border-[var(--border-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-primary)]'
                                  }`}
                                >
                                  {actionLabel}
                                </button>
                                {isNeedsReview && (
                                  <button
                                    type="button"
                                    onClick={() => handleResolveConflict(r._id, 'SKIP')}
                                    className="px-2 py-1 rounded text-[11px] bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                  >
                                    Skip
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {stagingTotal > 0 && (() => {
                  const startRow = (stagingPage - 1) * stagingPageSize + 1;
                  const endRow = Math.min(stagingPage * stagingPageSize, stagingTotal);
                  const maxButtons = 5;
                  let startP = Math.max(1, stagingPage - Math.floor(maxButtons / 2));
                  const endP = Math.min(stagingTotalPages, startP + maxButtons - 1);
                  startP = Math.max(1, endP - maxButtons + 1);
                  const pageNums = [];
                  for (let p = startP; p <= endP; p += 1) pageNums.push(p);
                  return (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 text-xs text-[var(--text-muted)]">
                      <div className="flex flex-wrap items-center gap-3">
                        <span>
                          Showing <strong className="text-[var(--text-primary)]">{startRow}–{endRow}</strong> of{' '}
                          <strong className="text-[var(--text-primary)]">{stagingTotal}</strong> records
                        </span>
                        <select
                          aria-label="Rows per page"
                          value={stagingPageSize}
                          onChange={(e) => {
                            setStagingPageSize(Number(e.target.value));
                            setStagingPage(1);
                          }}
                          className="px-2 py-1 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
                        >
                          <option value={25}>25 / page</option>
                          <option value={50}>50 / page</option>
                          <option value={100}>100 / page</option>
                          <option value={200}>200 / page</option>
                        </select>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={stagingPage <= 1}
                          onClick={() => setStagingPage(1)}
                          aria-label="First page"
                          className="px-2.5 py-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                        >
                          First
                        </button>
                        <button
                          type="button"
                          disabled={stagingPage <= 1}
                          onClick={() => setStagingPage((p) => Math.max(1, p - 1))}
                          className="px-2.5 py-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                        >
                          Prev
                        </button>
                        {pageNums.map((pNum) => (
                          <button
                            key={pNum}
                            type="button"
                            onClick={() => setStagingPage(pNum)}
                            className={`px-2.5 py-1.5 rounded border cursor-pointer ${
                              stagingPage === pNum
                                ? 'bg-[#F03B2E] border-[var(--accent-primary)] text-white font-bold'
                                : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                            }`}
                          >
                            {pNum}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={stagingPage >= stagingTotalPages}
                          onClick={() => setStagingPage((p) => Math.min(stagingTotalPages, p + 1))}
                          className="px-2.5 py-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                        >
                          Next
                        </button>
                        <button
                          type="button"
                          disabled={stagingPage >= stagingTotalPages}
                          onClick={() => setStagingPage(stagingTotalPages)}
                          aria-label="Last page"
                          className="px-2.5 py-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                        >
                          Last
                        </button>
                        <span className="ml-1 text-[var(--text-muted)]">
                          Page {stagingPage} of {stagingTotalPages}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                <div className="flex justify-between pt-2">
                  <button type="button" onClick={() => setStep(1)} className="min-h-[40px] px-4 rounded-lg bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] cursor-pointer">
                    ← Back
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleProceedToBranchDevices}
                    className="min-h-[40px] px-5 rounded-lg bg-[#F03B2E] text-white text-xs font-bold uppercase inline-flex items-center gap-2 cursor-pointer"
                  >
                    <span>Select Branch & Devices</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: SELECT BRANCH & DEVICES */}
          {step === 3 && activeSession && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-6 space-y-5">
              <div className="flex items-center gap-2.5">
                <Building2 className="w-5 h-5 text-[var(--accent-primary)]" />
                <div>
                  <h2 className="font-display text-base font-bold uppercase text-[var(--text-primary)]">Select Destination Branch & Biometric Devices</h2>
                  <p className="text-xs text-[var(--text-muted)]">Selected devices will receive migrated members automatically via GymOS Connect. If a device is offline, sync resumes automatically when it reconnects.</p>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Destination Branch</label>
                <select
                  value={selectedBranchId}
                  onChange={(e) => {
                    const nextB = e.target.value;
                    setSelectedBranchId(nextB);
                    const bDevs = devices.filter((d) => String(d.branchId) === String(nextB));
                    setSelectedDeviceIds(bDevs.map((d) => d._id));
                  }}
                  className="w-full max-w-md min-h-[42px] px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
                >
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.name}{b.city ? ` (${b.city})` : ''} — {b.gymosConnectOnline ? 'GymOS Connect Online' : 'GymOS Connect Offline'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase text-[var(--text-primary)]">
                    Branch Biometric Devices ({branchDevices.length})
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSyncBiometrics(true);
                        setSelectedDeviceIds(branchDevices.map((d) => d._id));
                      }}
                      className="px-3 py-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] cursor-pointer"
                    >
                      Select All Devices
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSyncBiometrics(false);
                        setSelectedDeviceIds([]);
                      }}
                      className={`px-3 py-1.5 rounded border text-xs cursor-pointer ${
                        !syncBiometrics
                          ? 'bg-[#F03B2E]/20 border-[var(--accent-primary)] text-white'
                          : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-muted)]'
                      }`}
                    >
                      Migrate Without Biometric Synchronization
                    </button>
                  </div>
                </div>

                {branchDevices.length === 0 ? (
                  <div className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-muted)]">
                    No biometric devices registered for this branch yet. You can still import all members and link devices later.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {branchDevices.map((d) => {
                      const checked = syncBiometrics && selectedDeviceIds.includes(d._id);
                      return (
                        <div
                          key={d._id}
                          onClick={() => {
                            setSyncBiometrics(true);
                            setSelectedDeviceIds((prev) =>
                              prev.includes(d._id) ? prev.filter((id) => id !== d._id) : [...prev, d._id]
                            );
                          }}
                          className={`p-4 rounded-xl border cursor-pointer space-y-2 ${
                            checked ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)]' : 'bg-[var(--bg-secondary)] border-[var(--border-primary)]'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <input type="checkbox" checked={checked} readOnly />
                              <span className="font-semibold text-xs text-[var(--text-primary)]">{d.deviceName}</span>
                            </div>
                            <DeviceConnectivityBadge device={d} />
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] font-mono">
                            SN: {d.serialNumber} • {d.devicePurpose} • {d.model}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                            <span>Last communication: {d.lastHeartbeatAt || d.lastSeenAt ? new Date(d.lastHeartbeatAt || d.lastSeenAt).toLocaleString() : 'Never'}</span>
                            {d.capability?.supportsUserEnumeration && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDiscoverDevice(d._id);
                                }}
                                className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer"
                              >
                                Discover Existing Users
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {discoveredUsers.length > 0 && (
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-[var(--success)]">
                    Retrieved {discoveredUsers.length} existing device user record(s) (read-only). Existing enrollments will be preserved automatically.
                  </div>
                )}
              </div>

              <div className="flex justify-between pt-2">
                <button type="button" onClick={() => setStep(2)} className="min-h-[40px] px-4 rounded-lg bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] cursor-pointer">
                  ← Back
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleProceedToReview}
                  className="min-h-[40px] px-5 rounded-lg bg-[#F03B2E] text-white text-xs font-bold uppercase inline-flex items-center gap-2 cursor-pointer"
                >
                  <span>Review & Confirm</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: REVIEW & CONFIRM */}
          {step === 4 && activeSession && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Review and confirm migration</h2>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Verify record counts, branch assignment, and biometric device synchronization actions before starting.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="p-3 rounded-md bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                  <span className="text-[var(--text-muted)] block">Total detected</span>
                  <strong className="text-lg text-[var(--text-primary)]">{preview?.totalRecords ?? counts.total}</strong>
                </div>
                <div className="p-3 rounded-md bg-emerald-50/70 border border-emerald-200">
                  <span className="text-emerald-700 block">Valid records</span>
                  <strong className="text-lg text-emerald-800">{preview?.validRecords ?? counts.newMems + counts.existing}</strong>
                </div>
                <div className="p-3 rounded-md bg-red-50/70 border border-red-200">
                  <span className="text-red-700 block">Invalid records</span>
                  <strong className="text-lg text-red-800">{preview?.invalidRecords ?? counts.invalid}</strong>
                </div>
                <div className="p-3 rounded-md bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                  <span className="text-[var(--text-muted)] block">Existing records</span>
                  <strong className="text-lg text-[var(--text-primary)]">{preview?.existingMembers ?? counts.existing}</strong>
                </div>
                <div className="p-3 rounded-md bg-amber-50/70 border border-amber-200">
                  <span className="text-amber-800 block">Duplicate records</span>
                  <strong className="text-lg text-amber-900">{preview?.duplicateRecords ?? 0}</strong>
                </div>
              </div>

              <div className="p-4 rounded-md bg-[var(--bg-secondary)] border border-[var(--border-primary)] space-y-2 text-xs text-[var(--text-secondary)]">
                <div>
                  <strong>Source platform:</strong>{' '}
                  {preview?.sourcePlatform || activeSession.sourcePlatform || 'GENERIC_SPREADSHEET'}
                  {' · '}
                  <strong>Files:</strong> {preview?.fileCount ?? (activeSession.sources || []).length}
                </div>
                {preview?.byCategory && Object.keys(preview.byCategory).length > 0 && (
                  <div>
                    <strong>Category breakdown:</strong>{' '}
                    {Object.entries(preview.byCategory)
                      .map(([cat, cnt]) => `${cat.replace(/_/g, ' ')}: ${cnt}`)
                      .join(' · ')}
                  </div>
                )}
                <div>
                  <strong>Selected branch:</strong>{' '}
                  {branches.find((b) => b._id === selectedBranchId)?.name || 'Selected Branch'}
                </div>
                <div>
                  <strong>Selected biometric devices:</strong>{' '}
                  {!syncBiometrics || selectedDeviceIds.length === 0
                    ? 'None (database-only import; devices can be synced later)'
                    : `${selectedDeviceIds.length} device(s) — ${branchDevices
                        .filter((d) => selectedDeviceIds.includes(d._id))
                        .map((d) => `${d.deviceName} (${resolveDeviceConnectivity(d).label})`)
                        .join(', ')}`}
                </div>
                <div>
                  <strong>Expected import actions:</strong>{' '}
                  Create {preview?.newMembers ?? counts.newMems} new member(s), reconcile {preview?.existingMembers ?? counts.existing} existing member(s), import {preview?.membershipsToImport ?? 0} membership(s) and {preview?.paymentsToImport ?? 0} payment(s), preserving original Member IDs and biometric PINs.
                </div>
                <div>
                  <strong>Safety guarantees:</strong>{' '}
                  Historical imports never initiate payment collection, actual refunds, or WhatsApp/SMS messages. Database migration status and physical biometric synchronization status are tracked separately.
                </div>
              </div>

              {(preview?.recordsRequiringReview ?? 0) > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
                  <span>
                    <strong>{preview.recordsRequiringReview} record(s) still require manual review.</strong>{' '}
                    Return to Step 2 (Map &amp; reconcile) to resolve or skip them before starting execution.
                  </span>
                </div>
              )}

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="px-4 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                >
                  ← Back
                </button>
                <button
                  type="button"
                  disabled={busy || executionAvailability?.available === false || (preview?.recordsRequiringReview ?? 0) > 0}
                  onClick={handleConfirmAndMigrate}
                  title={
                    (preview?.recordsRequiringReview ?? 0) > 0
                      ? 'Resolve pending conflicts in Step 2 before starting'
                      : executionAvailability?.available === false
                        ? (executionAvailability?.userMessage || 'Migration service temporarily unavailable')
                        : ''
                  }
                  className="px-5 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-[var(--accent-foreground)] text-xs font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{busy ? 'Starting Migration...' : 'Confirm & Start Migration'}</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: RESULTS */}
          {step === 5 && activeSession && (
            <MigrationResultsPanel
              session={activeSession}
              biometricSyncSummary={syncStats}
              onRefreshSession={refreshActiveSession}
              onPauseSession={async () => {
                await migrationService.pauseSession(activeSession._id);
                await refreshActiveSession(activeSession._id);
              }}
              onCancelSession={async () => {
                await migrationService.cancelSession(activeSession._id);
                await refreshActiveSession(activeSession._id);
              }}
              busy={busy}
            />
          )}
        </div>
      )}

      {/* HISTORY */}
      {activeTab === 'history' && (
        <UnifiedMigrationHistory
          sessions={sessions}
          branches={branches}
          title="Migration History"
          onViewReport={handleViewReport}
          onResumeSession={handleResumeSession}
          onDownloadErrors={handleDownloadSessionErrors}
          onRetryFailed={handleRetrySessionFailed}
          onCancelSession={handleCancelMigrationSession}
          onDeleteDraft={handleDeleteMigrationDraft}
        />
      )}

      {/* Repair Previously Migrated IDs Modal */}
      {legacyRecoveryOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Repair Previously Migrated Member IDs"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => !legacyRecoveryBusy && setLegacyRecoveryOpen(false)}
        >
          <div
            className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden text-[var(--text-primary)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--border-primary)] flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold uppercase">
                  Repair Previously Migrated Member IDs
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Dry-run reconciliation to restore original external Member IDs & biometric PINs for members previously assigned sequential IDs.
                </p>
              </div>
              <button
                type="button"
                disabled={legacyRecoveryBusy}
                onClick={() => setLegacyRecoveryOpen(false)}
                className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] text-xs cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
              {legacyRecoveryLoading ? (
                <div className="py-8 text-center text-[var(--text-muted)]">Scanning migrated members & biometric device users...</div>
              ) : !legacyRecoveryData || legacyRecoveryData.totalCandidates === 0 ? (
                <div className="py-8 text-center text-[var(--text-muted)]">
                  All migrated members already match their original external Member IDs.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>
                      Found <strong className="text-white">{legacyRecoveryData.totalCandidates}</strong> candidate(s) ·{' '}
                      <strong className="text-emerald-400">{legacyRecoveryData.readyCount}</strong> ready ·{' '}
                      <strong className="text-[var(--warning)]">{legacyRecoveryData.conflictCount}</strong> conflict(s)
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border-primary)] text-[var(--text-muted)] font-mono uppercase text-[10px]">
                        <tr>
                          <th className="py-2 pr-2">Select</th>
                          <th className="py-2 pr-3">Member</th>
                          <th className="py-2 pr-3">Current ID</th>
                          <th className="py-2 pr-3">Original ID</th>
                          <th className="py-2 pr-3">Device User</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2A2A32]">
                        {legacyRecoveryData.items.map((item) => {
                          const isReady = item.conflictStatus === 'READY';
                          const checked = legacyRecoverySelected.includes(item.profileId);
                          return (
                            <tr key={item.profileId}>
                              <td className="py-2 pr-2">
                                <input
                                  type="checkbox"
                                  disabled={!isReady}
                                  checked={checked}
                                  onChange={() =>
                                    setLegacyRecoverySelected((prev) =>
                                      prev.includes(item.profileId)
                                        ? prev.filter((x) => x !== item.profileId)
                                        : [...prev, item.profileId]
                                    )
                                  }
                                />
                              </td>
                              <td className="py-2 pr-3 font-semibold">{item.name}</td>
                              <td className="py-2 pr-3 font-mono text-[var(--text-muted)]">{item.currentClientId}</td>
                              <td className="py-2 pr-3 font-mono font-bold text-emerald-400">{item.originalExternalId}</td>
                              <td className="py-2 pr-3 text-[var(--text-muted)]">
                                {item.physicalDeviceUsers.length > 0
                                  ? `Found (${item.physicalDeviceUsers.map((u) => u.deviceName).join(', ')})`
                                  : 'Not discovered'}
                              </td>
                              <td className="py-2">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    isReady ? 'bg-emerald-500/20 text-[var(--success)]' : 'bg-amber-500/20 text-[var(--warning)]'
                                  }`}
                                >
                                  {item.conflictStatus}
                                </span>
                                {item.conflictReason && (
                                  <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{item.conflictReason}</div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {legacyRecoveryData?.readyCount > 0 && (
              <div className="px-5 py-3.5 border-t border-[var(--border-primary)] flex justify-end gap-2">
                <button
                  type="button"
                  disabled={legacyRecoveryBusy}
                  onClick={() => setLegacyRecoveryOpen(false)}
                  className="px-4 py-2 rounded-lg bg-[var(--bg-elevated)] text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={legacyRecoveryBusy || legacyRecoverySelected.length === 0}
                  onClick={async () => {
                    setLegacyRecoveryBusy(true);
                    try {
                      const res = await migrationService.applyLegacyIdRecovery(legacyRecoverySelected);
                      setNotice(`Restored original IDs for ${res.updatedCount} member(s).`);
                      setLegacyRecoveryOpen(false);
                    } catch (err) {
                      setError(err.message || 'Failed to apply legacy ID recovery.');
                    } finally {
                      setLegacyRecoveryBusy(false);
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-[#F03B2E] text-white text-xs font-bold uppercase disabled:opacity-50 cursor-pointer"
                >
                  {legacyRecoveryBusy ? 'Applying...' : `Restore ${legacyRecoverySelected.length} Original ID(s)`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      <ConflictResolutionDrawer
        open={Boolean(conflictDrawerRecordId && activeSession?._id)}
        sessionId={activeSession?._id}
        recordId={conflictDrawerRecordId}
        onClose={() => setConflictDrawerRecordId(null)}
        onNavigate={(nextId) => setConflictDrawerRecordId(nextId)}
        onResolved={async () => {
          if (activeSession?._id) {
            await refreshActiveSession(activeSession._id);
          }
        }}
      />
    </div>
  );
}
