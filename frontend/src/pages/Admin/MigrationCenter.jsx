import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { migrationService } from '../../services/migrationService';
import { useAdmin } from '../../components/Admin/AdminLayout';
import MigrationStepper from '../../components/Admin/Migration/MigrationStepper.jsx';
import UnifiedMigrationLanding from '../../components/Admin/Migration/UnifiedMigrationLanding.jsx';
import UnifiedMigrationHistory, { getReconciledCounts } from '../../components/Admin/Migration/UnifiedMigrationHistory.jsx';
import ConflictResolutionDrawer from '../../components/Admin/Migration/ConflictResolutionDrawer.jsx';
import StaffMigrationWizard from '../../components/Admin/StaffMigrationWizard.jsx';
import FinanceMigrationWizard from '../../components/Admin/FinanceMigrationWizard.jsx';
import StepUpload from '../../components/Admin/Migration/StepUpload.jsx';
import StepMatchValidate from '../../components/Admin/Migration/StepMatchValidate.jsx';
import StepReviewIssues from '../../components/Admin/Migration/StepReviewIssues.jsx';
import StepConfirmImport from '../../components/Admin/Migration/StepConfirmImport.jsx';
import StepResults from '../../components/Admin/Migration/StepResults.jsx';

const WORKFLOW_STEPS = [
  { id: 1, label: 'Upload', title: 'Upload migration files' },
  { id: 2, label: 'Match & Validate', title: 'Match and validate records' },
  { id: 3, label: 'Review Issues', title: 'Review and resolve issues' },
  { id: 4, label: 'Confirm & Import', title: 'Confirm counts and import' },
  { id: 5, label: 'Results', title: 'Database and biometric results' },
];

const TOKEN_KEY = 'mm_auth_token';
const VALID_TABS = new Set(['overview', 'history']);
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

function resolveStepForSession(sess, viewMode = 'auto') {
  if (!sess) return 1;
  if (viewMode === 'report') return 5;
  const st = String(sess.status || '').toUpperCase();
  if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK', 'RUNNING', 'PAUSED'].includes(st)) return 5;
  if ((sess.sources || []).length === 0) return 1;
  if (st === 'READY' || st === 'APPROVED') return 4;
  if (st === 'REVIEW_REQUIRED') return 3;
  return 2;
}

function resolveMaxCompletedStep(sess) {
  if (!sess) return 0;
  const st = String(sess.status || '').toUpperCase();
  if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK', 'RUNNING', 'PAUSED'].includes(st)) return 5;
  if ((sess.sources || []).length === 0) return 0;
  if (st === 'READY' || st === 'APPROVED') return 3;
  if (st === 'REVIEW_REQUIRED') return 2;
  // MAPPING / VALIDATING / DRAFT with uploaded files
  return 1;
}

export default function MigrationCenter() {
  const { branches: adminBranches, selectedBranch } = useAdmin();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = VALID_TABS.has(searchParams.get('tab')) ? searchParams.get('tab') : 'overview';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [wizardOpen, setWizardOpen] = useState(Boolean(searchParams.get('sessionId')));
  const [staffWizardOpen, setStaffWizardOpen] = useState(false);
  const [financeWizardOpen, setFinanceWizardOpen] = useState(false);
  const [staffSessionId, setStaffSessionId] = useState(null);
  const [financeSessionId, setFinanceSessionId] = useState(null);

  const [step, setStep] = useState(1);
  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [reconciliationSummary, setReconciliationSummary] = useState(null);
  const [biometricSyncSummary, setBiometricSyncSummary] = useState(null);

  // Branch & Device Selection
  const [branches, setBranches] = useState([]);
  const [devices, setDevices] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedDeviceIds, setSelectedDeviceIds] = useState([]);
  const [syncBiometrics, setSyncBiometrics] = useState(true);

  // Upload state
  const [uploadFiles, setUploadFiles] = useState([]);
  const [uploadCategory, setUploadCategory] = useState('AUTO');
  const [sourcePlatform, setSourcePlatform] = useState('GENERIC_SPREADSHEET');
  const [uploadSheetName, setUploadSheetName] = useState('');
  const [uploadHeaderRow, setUploadHeaderRow] = useState('');
  const [uploadWarnings, setUploadWarnings] = useState([]);

  // Conflict Drawer & Issue refresh
  const [conflictDrawerRecordId, setConflictDrawerRecordId] = useState(null);
  const [issuesRefreshToken, setIssuesRefreshToken] = useState(0);

  // Feedback
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const sessionReqSeqRef = useRef(0);

  const loadInitialData = useCallback(async () => {
    try {
      const [ov, bd] = await Promise.all([
        migrationService.getOverview(),
        migrationService.getBranchesAndDevices().catch(() => ({ branches: [], devices: [] })),
      ]);
      setSessions(ov.sessions || []);
      const bList = bd.branches?.length
        ? bd.branches
        : (adminBranches || []).map((b) => ({ _id: b._id, name: b.name, city: b.city }));
      setBranches(bList);
      setDevices(bd.devices || []);
      if (!selectedBranchId && bList.length > 0) {
        const preferred = selectedBranch && selectedBranch !== 'ALL' ? selectedBranch : bList[0]._id;
        setSelectedBranchId(preferred);
        const branchDevs = (bd.devices || []).filter((d) => String(d.branchId) === String(preferred));
        setSelectedDeviceIds(branchDevs.map((d) => String(d._id)));
      }
    } catch (err) {
      setError(err.message || 'Failed to load migration overview.');
    }
  }, [adminBranches, selectedBranch, selectedBranchId]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Listen to live biometric device status events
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

  const refreshActiveSession = useCallback(
    async (id) => {
      const sid = id || activeSession?._id || searchParams.get('sessionId');
      if (!sid) return null;
      const reqSeq = ++sessionReqSeqRef.current;
      try {
        const [sessRes, stgRes, syncRes] = await Promise.all([
          migrationService.getSession(sid),
          migrationService.listStagingRecords(sid, { page: 1, limit: 1 }),
          migrationService.getBiometricSyncStatus(sid).catch(() => ({ biometricSyncSummary: null })),
        ]);
        if (reqSeq !== sessionReqSeqRef.current) return null;
        const sess = sessRes.session;
        setActiveSession(sess);
        setReconciliationSummary(stgRes.reconciliationSummary || null);
        setBiometricSyncSummary(syncRes.biometricSyncSummary || null);
        if (sess?.config?.destinationBranchId) {
          setSelectedBranchId(String(sess.config.destinationBranchId));
        }
        if (Array.isArray(sess?.config?.selectedDeviceIds)) {
          setSelectedDeviceIds(sess.config.selectedDeviceIds.map((d) => String(d)));
        }
        if (typeof sess?.config?.syncBiometricsAfterMigration === 'boolean') {
          setSyncBiometrics(sess.config.syncBiometricsAfterMigration);
        }
        if (searchParams.get('sessionId') !== String(sid)) {
          const next = new URLSearchParams(searchParams);
          next.set('sessionId', String(sid));
          setSearchParams(next, { replace: true });
        }
        return sess;
      } catch (err) {
        setError(err.message || 'Could not load session details.');
        return null;
      }
    },
    [activeSession?._id, searchParams, setSearchParams]
  );

  // Restore session from URL query param on load
  useEffect(() => {
    const initialSid = searchParams.get('sessionId');
    const viewMode = searchParams.get('view') || 'auto';
    if (initialSid && String(activeSession?._id || '') !== String(initialSid)) {
      refreshActiveSession(initialSid).then((sess) => {
        if (!sess) return;
        const mType = String(sess.migrationType || 'MEMBERS').toUpperCase();
        if (mType === 'FINANCE') {
          setFinanceSessionId(sess._id);
          setFinanceWizardOpen(true);
        } else if (mType === 'STAFF') {
          setStaffSessionId(sess._id);
          setStaffWizardOpen(true);
        } else {
          setWizardOpen(true);
          setStep(resolveStepForSession(sess, viewMode));
        }
      });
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

  // Keep landing KPIs in sync with real persisted session counters
  const overviewStats = useMemo(() => {
    let totalImported = 0;
    let active = 0;
    let completed = 0;
    const bioIssues = [];
    for (const s of sessions) {
      totalImported += getReconciledCounts(s).imported;
      if (DRAFT_STATUSES.has(s.status) || s.status === 'RUNNING') active += 1;
      if (s.status === 'COMPLETED' || s.status === 'PARTIALLY_COMPLETED') completed += 1;
      const bs = s.biometricSyncSummary || {};
      if (Number(bs.failed || 0) > 0 || Number(bs.queued || 0) > 0 || Number(bs.processing || 0) > 0) {
        bioIssues.push(s);
      }
    }
    return { totalImported, active, completed, bioIssues };
  }, [sessions]);

  const unfinishedSessions = useMemo(
    () => sessions.filter((s) => DRAFT_STATUSES.has(s.status) || s.status === 'RUNNING'),
    [sessions]
  );

  const startNewSession = () => {
    setActiveSession(null);
    setReconciliationSummary(null);
    setBiometricSyncSummary(null);
    setUploadFiles([]);
    setUploadWarnings([]);
    setError('');
    setNotice('');
    setStep(1);
    setWizardOpen(true);
    setStaffWizardOpen(false);
    setFinanceWizardOpen(false);
    const next = new URLSearchParams(searchParams);
    next.delete('sessionId');
    next.delete('view');
    setSearchParams(next, { replace: true });
  };

  const exitToOverview = () => {
    setWizardOpen(false);
    setStaffWizardOpen(false);
    setFinanceWizardOpen(false);
    setActiveTab('overview');
    setError('');
    setNotice('');
    const next = new URLSearchParams(searchParams);
    next.delete('sessionId');
    next.delete('view');
    next.set('tab', 'overview');
    setSearchParams(next, { replace: true });
    loadInitialData();
  };

  const handleResumeSession = (sess) => {
    if (!sess?._id) return;
    const mType = String(sess.migrationType || 'MEMBERS').toUpperCase();
    if (mType === 'FINANCE') {
      setFinanceSessionId(sess._id);
      setFinanceWizardOpen(true);
      setWizardOpen(false);
      return;
    }
    if (mType === 'STAFF') {
      setStaffSessionId(sess._id);
      setStaffWizardOpen(true);
      setWizardOpen(false);
      return;
    }
    setWizardOpen(true);
    setStep(resolveStepForSession(sess, 'auto'));
    refreshActiveSession(sess._id);
  };

  const handleViewReport = (sess) => {
    if (!sess?._id) return;
    const mType = String(sess.migrationType || 'MEMBERS').toUpperCase();
    if (mType === 'FINANCE') {
      setFinanceSessionId(sess._id);
      setFinanceWizardOpen(true);
      return;
    }
    if (mType === 'STAFF') {
      setStaffSessionId(sess._id);
      setStaffWizardOpen(true);
      return;
    }
    setWizardOpen(true);
    setStep(5);
    refreshActiveSession(sess._id);
  };

  const handleUploadAndAnalyze = async () => {
    if (uploadFiles.length === 0 || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    setUploadWarnings([]);
    try {
      let sess = activeSession;
      if (!sess || ['COMPLETED', 'ROLLED_BACK', 'CANCELLED'].includes(sess.status)) {
        const branchId = selectedBranchId || branches?.[0]?._id || null;
        const firstLabel = uploadFiles[0].name.replace(/\.[^.]+$/, '');
        const sessionName =
          uploadFiles.length > 1
            ? `${firstLabel} (+${uploadFiles.length - 1} more)`
            : firstLabel;
        const created = await migrationService.createSession({
          name: sessionName,
          scenario: 'SOFTWARE_AND_DEVICE',
          sourcePlatform,
          branchId,
        });
        sess = created.session;
        setActiveSession(sess);
      }

      const categoryToSend = uploadCategory === 'AUTO' ? 'AUTO' : uploadCategory;
      if (uploadFiles.length === 1) {
        const res = await migrationService.uploadSourceFile(sess._id, {
          file: uploadFiles[0],
          category: categoryToSend,
          autoDetectCategory: categoryToSend === 'AUTO',
          sheetName: uploadSheetName,
          headerRow: uploadHeaderRow ? Number(uploadHeaderRow) : null,
        });
        setActiveSession(res.session);
        setUploadFiles([]);
        if (res.duplicateFile && res.duplicateWarning) {
          setUploadWarnings([res.duplicateWarning]);
        }
        setNotice(`Uploaded "${uploadFiles[0].name}" — ${res.rowCount || 0} row(s) detected and staged.`);
        await refreshActiveSession(sess._id);
      } else {
        const res = await migrationService.uploadSourceFiles(sess._id, {
          files: uploadFiles,
          category: categoryToSend,
          autoDetectCategory: categoryToSend === 'AUTO',
          sheetName: uploadSheetName,
          headerRow: uploadHeaderRow ? Number(uploadHeaderRow) : null,
        });
        const uploaded = res.uploadedFiles || [];
        const failed = res.failedFiles || [];
        setUploadWarnings([
          ...failed.map((f) => `${f.fileName}: ${f.message}`),
          ...uploaded.filter((f) => f.duplicateFile && f.duplicateWarning).map((f) => `${f.fileName}: ${f.duplicateWarning}`),
        ]);
        setActiveSession(res.session);
        setUploadFiles([]);
        const totalRows = res.totalUploadedRows ?? uploaded.reduce((a, f) => a + (f.rowCount || 0), 0);
        setNotice(`Uploaded ${uploaded.length} file(s) with ${totalRows.toLocaleString()} row(s) staged.`);
        await refreshActiveSession(sess._id);
      }
      setStep(2);
    } catch (err) {
      setError(err.message || 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveSource = async (sourceId, fileName) => {
    if (!activeSession?._id || !sourceId || busy) return;
    if (!window.confirm(`Remove "${fileName || 'this file'}" and its staged rows?`)) return;
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.removeSourceFile(activeSession._id, sourceId);
      setActiveSession(res.session);
      setNotice(`Removed "${fileName || sourceId}".`);
      if ((res.session?.sources || []).length === 0) {
        setStep(1);
        setReconciliationSummary(null);
      } else {
        await refreshActiveSession(activeSession._id);
      }
    } catch (err) {
      setError(err.message || 'Failed to remove file.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeSourceCategory = async (sourceId, nextCategory, fileName) => {
    if (!activeSession?._id || !sourceId || busy) return;
    setBusy(true);
    setError('');
    try {
      await migrationService.updateSourceCategory(activeSession._id, sourceId, nextCategory);
      await refreshActiveSession(activeSession._id);
      setNotice(`Updated category for "${fileName || sourceId}" and re-validated records.`);
    } catch (err) {
      setError(err.message || 'Failed to update file category.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMappingAndRestage = async ({ nextMappings }) => {
    if (!activeSession?._id) return;
    setBusy(true);
    setError('');
    try {
      await migrationService.updateConfig(activeSession._id, {
        columnMappings: nextMappings,
      });
      await migrationService.restageSession(activeSession._id);
      await refreshActiveSession(activeSession._id);
      setNotice('Column mapping saved and records re-validated.');
    } catch (err) {
      setError(err.message || 'Failed to update column mapping.');
    } finally {
      setBusy(false);
    }
  };

  const handleContinueFromMatchValidate = async () => {
    if (!activeSession?._id) return;
    setBusy(true);
    setError('');
    try {
      const prevRes = await migrationService.generatePreview(activeSession._id);
      const updated = prevRes.session;
      setActiveSession(updated);
      await refreshActiveSession(activeSession._id);
      if (updated?.status === 'READY' || updated?.status === 'APPROVED') {
        setNotice('Validation complete — no blocking conflicts remain.');
      } else if (updated?.status === 'REVIEW_REQUIRED') {
        setNotice(
          `${Number(prevRes.previewSummary?.recordsRequiringReview || 0)} record(s) require review before importing.`
        );
      }
      setStep(3);
    } catch (err) {
      setError(err.message || 'Could not validate records.');
    } finally {
      setBusy(false);
    }
  };

  const handleProceedToConfirm = async () => {
    if (!activeSession?._id) return;
    setBusy(true);
    setError('');
    try {
      if (selectedBranchId) {
        await migrationService.updateConfig(activeSession._id, {
          currentStep: 4,
          config: {
            destinationBranchId: selectedBranchId,
            selectedDeviceIds: syncBiometrics ? selectedDeviceIds : [],
            syncBiometricsAfterMigration: syncBiometrics,
            biometricMode: 'MEMBER_ONLY',
          },
        });
      }
      const prevRes = await migrationService.generatePreview(activeSession._id);
      const updated = prevRes.session;
      setActiveSession(updated);
      await refreshActiveSession(activeSession._id);
      if (updated?.status === 'REVIEW_REQUIRED') {
        const pendingCount = Number(prevRes.previewSummary?.recordsRequiringReview || 0);
        setError(
          `Cannot advance to Confirm & Import yet: ${pendingCount} record(s) still require review or resolution.`
        );
        setStep(3);
        return;
      }
      if (updated?.status !== 'READY' && updated?.status !== 'APPROVED') {
        setError(`Migration session is in ${updated?.status || 'UNKNOWN'} state and is not ready for import.`);
        return;
      }
      setStep(4);
    } catch (err) {
      setError(err.message || 'Could not generate pre-import summary.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAndImport = async () => {
    if (!activeSession?._id || !selectedBranchId) return;
    setBusy(true);
    setError('');
    try {
      // 1. Persist branch & biometric device configuration first.
      // Note: updateConfig intentionally resets READY/APPROVED -> MAPPING so approval always matches saved config.
      const cfgRes = await migrationService.updateConfig(activeSession._id, {
        currentStep: 4,
        config: {
          destinationBranchId: selectedBranchId,
          selectedDeviceIds: syncBiometrics ? selectedDeviceIds : [],
          syncBiometricsAfterMigration: syncBiometrics,
          biometricMode: 'MEMBER_ONLY',
        },
      });
      let currentSession = cfgRes.session || activeSession;

      // 2. Always transition through preview validation (MAPPING/VALIDATING/REVIEW_REQUIRED -> READY | REVIEW_REQUIRED)
      //    so we never attempt MAPPING -> APPROVED.
      if (currentSession.status !== 'READY' && currentSession.status !== 'APPROVED') {
        const prevRes = await migrationService.generatePreview(activeSession._id);
        currentSession = prevRes.session;
        setActiveSession(currentSession);
        if (currentSession?.status === 'REVIEW_REQUIRED') {
          const pendingCount = Number(prevRes.previewSummary?.recordsRequiringReview || 0);
          setError(
            `Cannot approve migration: ${pendingCount} record(s) still require review. Please resolve them first.`
          );
          setStep(3);
          await refreshActiveSession(activeSession._id);
          return;
        }
      }

      // 3. Approve only when session is genuinely READY
      if (currentSession.status === 'READY') {
        const approveRes = await migrationService.approveSession(
          activeSession._id,
          'Confirmed via Migration Center'
        );
        currentSession = approveRes.session || currentSession;
        setActiveSession(currentSession);
      } else if (currentSession.status !== 'APPROVED') {
        throw new Error(
          `Cannot approve migration from ${currentSession.status} state. Complete validation first.`
        );
      }

      // 4. Execute approved session
      await migrationService.executeSession(activeSession._id);
      setStep(5);
      setNotice('Migration started. Database import and biometric synchronization run separately.');
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message || 'Failed to start migration execution.');
      await refreshActiveSession(activeSession._id).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const handlePauseSession = async () => {
    if (!activeSession?._id) return;
    setBusy(true);
    try {
      await migrationService.pauseSession(activeSession._id);
      await refreshActiveSession(activeSession._id);
    } catch (err) {
      setError(err.message || 'Could not pause session.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelSession = async (targetSession = null) => {
    const sid = targetSession?._id || activeSession?._id;
    if (!sid) return;
    if (!window.confirm('Cancel this migration session?')) return;
    setBusy(true);
    try {
      await migrationService.cancelSession(sid);
      if (String(sid) === String(activeSession?._id)) {
        await refreshActiveSession(sid);
      }
      await loadInitialData();
    } catch (err) {
      setError(err.message || 'Could not cancel session.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDraft = async (sess) => {
    if (!sess?._id) return;
    if (!window.confirm(`Delete draft migration "${sess.name}"?`)) return;
    try {
      await migrationService.deleteDraftSession(sess._id);
      await loadInitialData();
    } catch (err) {
      setError(err.message || 'Could not delete draft.');
    }
  };

  const handleDownloadErrors = async (sess) => {
    const sid = sess?._id || activeSession?._id;
    if (!sid) return;
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(migrationService.downloadErrorReportUrl(sid), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Report download failed.');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `migration-report-${sid}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      setError(err.message || 'Failed to download report.');
    }
  };

  const handleDownloadTemplate = async (category, format = 'xlsx') => {
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(migrationService.downloadTemplateUrl(category, format), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Template download failed.');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `gymos-template-${String(category).toLowerCase()}.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      setError(err.message || 'Template download failed.');
    }
  };

  const toggleDevice = (deviceId) => {
    setSelectedDeviceIds((prev) =>
      prev.includes(deviceId) ? prev.filter((id) => id !== deviceId) : [...prev, deviceId]
    );
  };

  const maxCompletedStep = resolveMaxCompletedStep(activeSession);

  // Dedicated secondary wizards (preserved so existing routes/links continue to work)
  if (staffWizardOpen) {
    return (
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
        <button
          type="button"
          onClick={exitToOverview}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Migration Center
        </button>
        <StaffMigrationWizard initialSessionId={staffSessionId} onComplete={exitToOverview} />
      </div>
    );
  }

  if (financeWizardOpen) {
    return (
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
        <button
          type="button"
          onClick={exitToOverview}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Migration Center
        </button>
        <FinanceMigrationWizard initialSessionId={financeSessionId} onComplete={exitToOverview} />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-5">
      {/* Clean Enterprise Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-primary)] pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            {wizardOpen && (
              <button
                type="button"
                onClick={exitToOverview}
                className="p-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Back to Migration Center overview"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
              Migration Center
            </h1>
          </div>
          <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
            {wizardOpen
              ? activeSession?.name || 'New migration session — Upload, match, review issues, confirm, and track results.'
              : 'Import members, memberships, payments, employees, and attendance with full reconciliation and biometric safety.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!wizardOpen ? (
            <>
              <button
                type="button"
                onClick={loadInitialData}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--text-primary)] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
              <button
                type="button"
                onClick={startNewSession}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New Migration
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={exitToOverview}
              className="min-h-[34px] px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Exit to Overview
            </button>
          )}
        </div>
      </div>

      {/* Inline Feedback Banners */}
      {error && (
        <div className="rounded-md border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 flex items-start justify-between gap-2 text-[12.5px] text-red-700 dark:text-red-300">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-md border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 flex items-start justify-between gap-2 text-[12.5px] text-emerald-800 dark:text-emerald-300">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice('')} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active 5-Step Guided Workflow */}
      {wizardOpen ? (
        <div className="space-y-5">
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg px-4 py-3">
            <MigrationStepper
              steps={WORKFLOW_STEPS}
              currentStep={step}
              maxCompletedStep={maxCompletedStep}
              onStepSelect={(nextStep) => {
                if (nextStep === 4 && activeSession?._id) {
                  handleProceedToConfirm();
                } else if (nextStep === 3 && activeSession?._id && ['DRAFT', 'MAPPING', 'VALIDATING'].includes(activeSession.status)) {
                  handleContinueFromMatchValidate();
                } else {
                  setStep(nextStep);
                }
              }}
            />
          </div>

          {step === 1 && (
            <StepUpload
              session={activeSession}
              branches={branches}
              selectedBranchId={selectedBranchId}
              onBranchChange={setSelectedBranchId}
              sourcePlatform={sourcePlatform}
              onSourcePlatformChange={setSourcePlatform}
              uploadFiles={uploadFiles}
              onFilesChange={setUploadFiles}
              uploadCategory={uploadCategory}
              onCategoryChange={setUploadCategory}
              uploadSheetName={uploadSheetName}
              onSheetNameChange={setUploadSheetName}
              uploadHeaderRow={uploadHeaderRow}
              onHeaderRowChange={setUploadHeaderRow}
              uploadWarnings={uploadWarnings}
              onUploadAndAnalyze={handleUploadAndAnalyze}
              onRemoveSource={handleRemoveSource}
              onChangeSourceCategory={handleChangeSourceCategory}
              onSaveMappingAndRestage={handleSaveMappingAndRestage}
              onDownloadTemplate={handleDownloadTemplate}
              onContinue={() => setStep(2)}
              busy={busy}
            />
          )}

          {step === 2 && (
            <StepMatchValidate
              session={activeSession}
              reconciliationSummary={reconciliationSummary}
              onOpenConflict={(id) => setConflictDrawerRecordId(id)}
              onBack={() => setStep(1)}
              onContinueToIssues={handleContinueFromMatchValidate}
              busy={busy}
            />
          )}

          {step === 3 && (
            <StepReviewIssues
              session={activeSession}
              refreshToken={issuesRefreshToken}
              onOpenConflict={(id) => setConflictDrawerRecordId(id)}
              onIssuesChanged={() => {
                refreshActiveSession(activeSession?._id);
                setIssuesRefreshToken((n) => n + 1);
              }}
              onBack={() => setStep(2)}
              onContinueToConfirm={handleProceedToConfirm}
              busy={busy}
            />
          )}

          {step === 4 && (
            <StepConfirmImport
              session={activeSession}
              reconciliationSummary={reconciliationSummary}
              branches={branches}
              devices={devices}
              selectedBranchId={selectedBranchId}
              onBranchChange={setSelectedBranchId}
              selectedDeviceIds={selectedDeviceIds}
              onToggleDevice={toggleDevice}
              syncBiometrics={syncBiometrics}
              onSyncBiometricsChange={setSyncBiometrics}
              onBack={() => setStep(3)}
              onConfirmAndImport={handleConfirmAndImport}
              busy={busy}
            />
          )}

          {step === 5 && (
            <StepResults
              session={activeSession}
              biometricSyncSummary={biometricSyncSummary}
              onRefreshSession={refreshActiveSession}
              onPauseSession={handlePauseSession}
              onCancelSession={() => handleCancelSession(activeSession)}
              busy={busy}
            />
          )}
        </div>
      ) : (
        /* Overview & History Landing */
        <div className="space-y-4">
          <div className="flex items-center gap-1 border-b border-[var(--border-secondary)]">
            {[
              { id: 'overview', label: 'Overview' },
              { id: 'history', label: `History (${sessions.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  const next = new URLSearchParams(searchParams);
                  next.set('tab', tab.id);
                  setSearchParams(next, { replace: true });
                }}
                className={`px-4 py-2.5 text-[13px] font-medium border-b-2 transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-[var(--accent-solid)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'overview' ? (
            <UnifiedMigrationLanding
              sessions={sessions}
              branches={branches}
              overviewStats={overviewStats}
              unfinishedSessions={unfinishedSessions}
              onStartMode={() => startNewSession()}
              onOpenFinancialWizard={() => {
                setFinanceSessionId(null);
                setFinanceWizardOpen(true);
              }}
              onViewAllHistory={() => setActiveTab('history')}
              onViewReport={handleViewReport}
              onResumeSession={handleResumeSession}
              onDownloadErrors={handleDownloadErrors}
              onRetryFailed={handleViewReport}
              onCancelSession={handleCancelSession}
              onDeleteDraft={handleDeleteDraft}
            />
          ) : (
            <UnifiedMigrationHistory
              sessions={sessions}
              branches={branches}
              title="All Migration Sessions"
              onViewReport={handleViewReport}
              onResumeSession={handleResumeSession}
              onDownloadErrors={handleDownloadErrors}
              onRetryFailed={handleViewReport}
              onCancelSession={handleCancelSession}
              onDeleteDraft={handleDeleteDraft}
            />
          )}
        </div>
      )}

      {/* Side-by-Side Conflict Resolution Drawer */}
      <ConflictResolutionDrawer
        open={Boolean(conflictDrawerRecordId)}
        sessionId={activeSession?._id}
        recordId={conflictDrawerRecordId}
        onClose={() => setConflictDrawerRecordId(null)}
        onNavigate={(nextId) => setConflictDrawerRecordId(nextId)}
        onResolved={async () => {
          await refreshActiveSession(activeSession?._id);
          setIssuesRefreshToken((n) => n + 1);
        }}
      />
    </div>
  );
}
