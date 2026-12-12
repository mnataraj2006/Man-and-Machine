import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Fingerprint,
  History,
  Play,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
  Users,
  UserCheck,
} from 'lucide-react';
import { migrationService } from '../../services/migrationService';
import { useAdmin } from '../../components/Admin/AdminLayout';
import StaffMigrationWizard from '../../components/Admin/StaffMigrationWizard.jsx';
import FinanceMigrationWizard from '../../components/Admin/FinanceMigrationWizard.jsx';
import MigrationResultsPanel from '../../components/Admin/MigrationResultsPanel.jsx';
import MigrationHistoryTable from '../../components/Admin/MigrationHistoryTable.jsx';
import DeviceConnectivityBadge, { resolveDeviceConnectivity } from '../../components/Admin/DeviceConnectivityBadge.jsx';
import { formatMigrationStatus, toneClasses } from '../../utils/migrationStatus.js';

const STEPS = [
  { id: 1, title: 'Upload file' },
  { id: 2, title: 'Map and review records' },
  { id: 3, title: 'Select branch and devices' },
  { id: 4, title: 'Review and confirm' },
  { id: 5, title: 'Migration results' },
];

const CATEGORIES = ['MEMBERS', 'MEMBERSHIPS', 'PAYMENTS', 'ATTENDANCE', 'TRAINERS', 'EMPLOYEES'];
const TOKEN_KEY = 'mm_auth_token';

export default function MigrationCenter() {
  const { branches: adminBranches, selectedBranch, user } = useAdmin();
  const [searchParams, setSearchParams] = useSearchParams();
  const [advancedMenuOpen, setAdvancedMenuOpen] = useState(false);

  const [view, setView] = useState(searchParams.get('sessionId') ? 'wizard' : 'entry'); // entry | wizard | staff_wizard | finance_wizard | history | templates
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
  const [uploadCategory, setUploadCategory] = useState('MEMBERS');
  const [uploadSheetName, setUploadSheetName] = useState('');
  const [uploadHeaderRow, setUploadHeaderRow] = useState('');
  const [showAdvancedUpload, setShowAdvancedUpload] = useState(false);
  const [showAdvancedMapping, setShowAdvancedMapping] = useState(false);
  const [lastMappingInfo, setLastMappingInfo] = useState(null);
  const [fieldSearch, setFieldSearch] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [classificationFilter, setClassificationFilter] = useState('ALL');
  const [stagingPage, setStagingPage] = useState(1);
  const [stagingPageSize, setStagingPageSize] = useState(25);
  const [stagingSortBy, setStagingSortBy] = useState('rowIndex');
  const [stagingSortOrder, setStagingSortOrder] = useState('asc');
  const [stagingLoading, setStagingLoading] = useState(false);
  const [stagingTotal, setStagingTotal] = useState(0);
  const [stagingTotalPages, setStagingTotalPages] = useState(1);
  const [reconciliationSummary, setReconciliationSummary] = useState(null);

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

  const refreshActiveSession = useCallback(async (id, overrides = {}) => {
    const sid = id || activeSession?._id || searchParams.get('sessionId');
    if (!sid) return;
    const reqPage = overrides.page ?? stagingPage;
    const reqPageSize = overrides.limit ?? stagingPageSize;
    const reqClass = overrides.classification ?? classificationFilter;
    const reqSearch = overrides.search ?? appliedSearch;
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
          ...(reqSearch ? { search: reqSearch } : {}),
        }),
        migrationService.getSessionPlans(sid).catch(() => ({ extractedPlans: [], existingPlans: [], planMappings: {} })),
        migrationService.getBiometricSyncStatus(sid).catch(() => ({ biometricSyncSummary: null })),
      ]);
      const sess = sessRes.session;
      setActiveSession(sess);
      setStagingRecords(stgRes.records || []);
      setStagingTotal(stgRes.total ?? (stgRes.records || []).length);
      setStagingTotalPages(stgRes.totalPages || 1);
      if (stgRes.reconciliationSummary) setReconciliationSummary(stgRes.reconciliationSummary);
      setExtractedPlans(planRes.extractedPlans || []);
      setExistingPlans(planRes.existingPlans || []);
      setPlanMappings(planRes.planMappings || sess?.config?.planMappings || {});
      if (syncRes.biometricSyncSummary) setBiometricSyncSummary(syncRes.biometricSyncSummary);
      if (sess?.config?.destinationBranchId) setSelectedBranchId(String(sess.config.destinationBranchId));
      if (Array.isArray(sess?.config?.selectedDeviceIds)) {
        setSelectedDeviceIds(sess.config.selectedDeviceIds.map((d) => String(d)));
      }
      if (typeof sess?.config?.syncBiometricsAfterMigration === 'boolean') {
        setSyncBiometrics(sess.config.syncBiometricsAfterMigration);
      }
      if (searchParams.get('sessionId') !== String(sid)) {
        setSearchParams({ sessionId: String(sid) }, { replace: true });
      }
    } finally {
      setStagingLoading(false);
    }
  }, [activeSession?._id, searchParams, setSearchParams, stagingPage, stagingPageSize, classificationFilter, appliedSearch, stagingSortBy, stagingSortOrder]);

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
  }, [activeSession?._id, step, stagingPage, stagingPageSize, classificationFilter, appliedSearch, stagingSortBy, stagingSortOrder, refreshActiveSession]);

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
    if (initialSid && !activeSession) {
      refreshActiveSession(initialSid).then(() => setStep(2)).catch(() => {});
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

  const handleUploadAndAnalyze = async () => {
    if (!uploadFile || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let sess = activeSession;
      if (!sess || ['COMPLETED', 'ROLLED_BACK', 'CANCELLED'].includes(sess.status)) {
        const branchId = selectedBranchId || branches?.[0]?._id || null;
        const created = await migrationService.createSession({
          name: `${uploadFile.name.replace(/\.[^.]+$/, '')} Migration`,
          scenario: 'SOFTWARE_AND_DEVICE',
          branchId,
        });
        sess = created.session;
        setActiveSession(sess);
      }

      const res = await migrationService.uploadSourceFile(sess._id, {
        file: uploadFile,
        category: uploadCategory,
        sheetName: uploadSheetName,
        headerRow: uploadHeaderRow ? Number(uploadHeaderRow) : null,
      });
      setLastMappingInfo(res.mappingSuggestion);
      setStagingStats(res.staged);
      setExtractedPlans(res.extractedPlans || []);
      setExistingPlans(res.existingPlans || []);
      setActiveSession(res.session);
      setUploadFile(null);
      setStep(2);
      setNotice(
        `Detected ${res.rowCount} member record(s) from "${res.selectedSheet}" (header row #${res.detectedHeaderRow}).`
      );
      await refreshActiveSession(sess._id);
    } catch (err) {
      setError(err.message);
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
        attention: (reconciliationSummary.needsReview ?? 0) + (reconciliationSummary.archivedMatches ?? 0),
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
      attention: needsReview + archived + invalid,
    };
  }, [reconciliationSummary, stagingRecords, stagingTotal]);

  const preview = activeSession?.previewSummary;
  const prog = activeSession?.progress || {};
  const pct = prog.total > 0 ? Math.min(100, Math.round((prog.processed / prog.total) * 100)) : 0;
  const syncStats = biometricSyncSummary || activeSession?.biometricSyncSummary || {};

  const canRepairIds = ['GYM_OWNER', 'GYM_ADMIN', 'ADMIN'].includes(user?.role || 'ADMIN');

  return (
    <div className="bg-slate-50 text-slate-900 rounded-lg border border-slate-200 p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
            Migration Center
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Import member and staff records, reconcile biometric PINs, and manage device synchronization.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setView('wizard');
            }}
            className="px-3.5 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Start Member Migration</span>
          </button>

          {canRepairIds && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setAdvancedMenuOpen((o) => !o)}
                className="px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Advanced Actions</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {advancedMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-md shadow-lg z-30 py-1">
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
                    className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Repair Migrated IDs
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
                    className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer border-t border-slate-100"
                  >
                    Repair Employee PINs
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Navigation */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200">
        {[
          { id: 'entry', label: 'Overview' },
          { id: 'wizard', label: 'Migrate Members' },
          { id: 'staff_wizard', label: 'Migrate Staff' },
          { id: 'finance_wizard', label: 'Payments & Invoices' },
          { id: 'history', label: 'Migration History' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setView(tab.id)}
            className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              view === tab.id
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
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

      {view === 'entry' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[var(--accent-primary)]" />
                  <h2 className="text-sm font-semibold text-slate-900">Member Migration</h2>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Import member profiles, membership details, payment records and existing biometric PIN mappings.
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('MEMBERS', 'xlsx')}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => setView('wizard')}
                  className="px-3.5 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Start Migration</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[var(--accent-primary)]" />
                  <h2 className="text-sm font-semibold text-slate-900">Staff Migration</h2>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Import employee and trainer information, department, designation, branch assignments and biometric PIN mappings.
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('EMPLOYEES', 'xlsx')}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStaffSessionId(null);
                    setView('staff_wizard');
                  }}
                  className="px-3.5 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Start Migration</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[var(--accent-primary)]" />
                  <h2 className="text-sm font-semibold text-slate-900">Payments &amp; Invoices</h2>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Import historical payments, invoices, discounts, outstanding balances, refunds, and transaction records from your previous gym management platform.
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('FINANCIAL_COMBINED', 'xlsx')}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFinanceSessionId(null);
                    setView('finance_wizard');
                  }}
                  className="px-3.5 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Start Migration</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Recent Migrations</h3>
              {sessions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setView('history')}
                  className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  View all history
                </button>
              )}
            </div>
            <MigrationHistoryTable
              sessions={sessions.slice(0, 5)}
              branches={branches}
              onOpenSession={(s, isStaff) => {
                if (s.migrationType === 'FINANCE') {
                  setFinanceSessionId(s._id);
                  setView('finance_wizard');
                } else if (isStaff) {
                  setStaffSessionId(s._id);
                  setView('staff_wizard');
                } else {
                  setView('wizard');
                  refreshActiveSession(s._id).then(() => {
                    setStep(['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK'].includes(s.status) ? 5 : 2);
                  });
                }
              }}
            />
          </div>
        </div>
      )}

      {view === 'staff_wizard' && (
        <StaffMigrationWizard
          initialSessionId={staffSessionId}
          branches={branches}
          devices={devices}
          sessions={sessions}
          defaultBranchId={selectedBranchId}
          onOpenStaffSession={(sid) => setStaffSessionId(sid)}
          onBackToEntry={() => {
            loadInitialData();
            setView('entry');
          }}
          onDownloadTemplate={handleDownloadTemplate}
        />
      )}

      {view === 'finance_wizard' && (
        <FinanceMigrationWizard
          sessionId={financeSessionId}
          branches={branches}
          sessions={sessions}
          onSessionChange={(sid) => setFinanceSessionId(sid)}
          onOpenFinanceSession={(sid) => setFinanceSessionId(sid)}
          onDownloadTemplate={handleDownloadTemplate}
          onExitWizard={() => {
            loadInitialData();
            setView('entry');
          }}
        />
      )}

      {view === 'wizard' && (
        <div className="space-y-5">
          {/* 5-Step Compact Progress Stepper */}
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {STEPS.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  disabled={st.id > 1 && !activeSession}
                  onClick={() => setStep(st.id)}
                  className={`px-3 py-2 rounded-md text-xs font-medium text-left flex items-center gap-2 cursor-pointer border disabled:opacity-40 ${
                    step === st.id
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                      : st.id < step
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] font-semibold inline-flex items-center justify-center shrink-0 ${
                      step === st.id
                        ? 'bg-[var(--accent-solid)] text-[var(--accent-foreground)]'
                        : st.id < step
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {st.id < step ? '✓' : st.id}
                  </span>
                  <span className="truncate">{st.title}</span>
                </button>
              ))}
            </div>
          </div>

          {/* STEP 1: UPLOAD REPORT */}
          {step === 1 && (
            <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-6 space-y-5">
              <div>
                <h2 className="font-display text-lg font-bold uppercase text-[#F5F5F7]">
                  Upload Your Existing Member Report
                </h2>
                <p className="text-xs text-[#9CA0A8] mt-1">
                  Export your members list from your previous gym software as an Excel (.xlsx) or CSV file and upload it below. GymOS automatically detects headers, member details, plans, and dates.
                </p>
              </div>

              <div className="p-6 rounded-xl bg-[#111114] border border-dashed border-[#2A2A32] space-y-4">
                <div className="flex items-center gap-3">
                  <FileSpreadsheet className="w-8 h-8 text-[#F03B2E]" />
                  <div>
                    <div className="text-sm font-semibold text-[#F5F5F7]">Select Excel (.xlsx) or CSV file</div>
                    <div className="text-xs text-[#9CA0A8]">Supports report titles, merged cells, multiple worksheets, and any date format.</div>
                  </div>
                </div>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-[#9CA0A8] file:mr-3 file:py-2.5 file:px-4 file:rounded-lg file:border-0 file:bg-[#1E1E24] file:text-[#F5F5F7] file:font-semibold cursor-pointer"
                />
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedUpload((v) => !v)}
                  className="text-xs text-[#9CA0A8] hover:text-[#F5F5F7] inline-flex items-center gap-1 cursor-pointer"
                >
                  {showAdvancedUpload ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  <span>Advanced Options (Worksheet, Header Row, Category)</span>
                </button>
                {showAdvancedUpload && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 p-4 rounded-lg bg-[#111114] border border-[#2A2A32]">
                    <div>
                      <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Report Type</label>
                      <select
                        value={uploadCategory}
                        onChange={(e) => setUploadCategory(e.target.value)}
                        className="w-full min-h-[38px] px-3 rounded bg-[#16161A] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      >
                        {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Worksheet Name (Optional)</label>
                      <input
                        type="text"
                        placeholder="Auto-detect"
                        value={uploadSheetName}
                        onChange={(e) => setUploadSheetName(e.target.value)}
                        className="w-full min-h-[38px] px-3 rounded bg-[#16161A] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Header Row # (Optional)</label>
                      <input
                        type="number"
                        min="1"
                        placeholder="Auto-detect"
                        value={uploadHeaderRow}
                        onChange={(e) => setUploadHeaderRow(e.target.value)}
                        className="w-full min-h-[38px] px-3 rounded bg-[#16161A] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                      />
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busy || !uploadFile}
                onClick={handleUploadAndAnalyze}
                className="min-h-[44px] px-6 py-2.5 rounded-lg bg-[#F03B2E] hover:bg-[#FF493B] text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                <span>{busy ? 'Analyzing Report...' : 'Upload & Analyze Report'}</span>
              </button>
            </div>
          )}

          {/* STEP 2: REVIEW MEMBERS */}
          {step === 2 && activeSession && (
            <div className="space-y-5">
              {/* Summary Metrics */}
              <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  <strong>Original member IDs and biometric PINs will be preserved during migration.</strong>{' '}
                  New members registered directly in GymOS after migration will continue sequentially above the highest imported ID.
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Total Uploaded', value: counts.total, key: 'ALL' },
                  { label: 'New Members', value: counts.newMems, key: 'NEW_MEMBER' },
                  { label: 'Existing Members', value: counts.existing, key: 'EXISTING_MATCH' },
                  { label: 'Duplicate Rows', value: counts.duplicates, key: 'DUPLICATE' },
                  { label: 'Invalid Records', value: counts.invalid, key: 'INVALID' },
                  { label: 'Needs Review', value: counts.needsReview + counts.archived, key: 'NEEDS_REVIEW' },
                ].map((stat) => (
                  <button
                    key={stat.label}
                    type="button"
                    onClick={() => {
                      setClassificationFilter(stat.key);
                      setStagingPage(1);
                    }}
                    className={`text-left bg-[#16161A] border rounded-xl p-3.5 cursor-pointer transition-colors ${
                      classificationFilter === stat.key ? 'border-[#F03B2E]' : 'border-[#2A2A32] hover:border-[#3A3A44]'
                    }`}
                  >
                    <span className="text-[10px] font-mono uppercase text-[#9CA0A8] block">{stat.label}</span>
                    <span className="font-mono text-xl font-bold text-[#F5F5F7] mt-1 block">{stat.value}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#9CA0A8]">
                <span>
                  Reconciled <strong className="text-[#F5F5F7]">{counts.total}</strong> uploaded:{' '}
                  <strong className="text-emerald-400">{counts.newMems}</strong> new +{' '}
                  <strong className="text-sky-400">{counts.existing}</strong> existing +{' '}
                  {counts.archived > 0 && <><strong className="text-amber-300">{counts.archived}</strong> archived + </>}
                  <strong className="text-amber-400">{counts.duplicates}</strong> duplicate +{' '}
                  <strong className="text-rose-400">{counts.invalid}</strong> invalid +{' '}
                  <strong className="text-orange-300">{counts.needsReview}</strong> review ·{' '}
                  <strong className="text-[#F5F5F7]">{extractedPlans.length}</strong> plan(s)
                </span>
                <button
                  type="button"
                  onClick={handleExportIssuesCsv}
                  className="px-2.5 py-1 rounded bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[11px] font-medium text-[#F5F5F7] cursor-pointer"
                >
                  Export Issues CSV
                </button>
              </div>

              {/* Membership Plan Reconciliation (Inline) */}
              {extractedPlans.length > 0 && (
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold uppercase text-[#F5F5F7]">Membership Plans Detected ({extractedPlans.length})</h3>
                      <p className="text-[11px] text-[#9CA0A8]">Original start & expiry dates are preserved. Missing plans will be created automatically unless mapped.</p>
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
                        <div key={p.importedKey} className="p-3 rounded-lg bg-[#111114] border border-[#2A2A32] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-semibold text-[#F5F5F7]">{p.planName}</div>
                            <div className="text-[11px] text-[#9CA0A8]">{p.recordCount} member(s) • ~{p.inferredDurationDays || 30} days</div>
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
                            className="min-h-[34px] px-2.5 rounded bg-[#16161A] border border-[#2A2A32] text-xs text-[#F5F5F7]"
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
              <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#F03B2E]" />
                    <h3 className="font-display text-sm font-bold uppercase text-[#F5F5F7]">
                      Member Preview (Showing {stagingRecords.length} of {stagingTotal} · {counts.total} total)
                    </h3>
                    {counts.attention > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[11px] font-bold">
                        {counts.attention} need review
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#9CA0A8] absolute left-2.5 top-2.5" />
                      <input
                        type="text"
                        placeholder="Search name, ID, PIN, phone, plan..."
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        className="min-h-[34px] pl-8 pr-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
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
                      className="min-h-[34px] px-2.5 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7] cursor-pointer"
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
                      className="min-h-[34px] px-3 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-xs text-[#F5F5F7] cursor-pointer"
                    >
                      {showAdvancedMapping ? 'Hide Column Mapping' : 'Advanced Column Mapping'}
                    </button>
                  </div>
                </div>

                {/* Optional Advanced Column Mapping Drawer */}
                {showAdvancedMapping && lastMappingInfo && (() => {
                  const latestSrc = (activeSession.sources || []).slice(-1)[0];
                  const srcId = latestSrc?.sourceId;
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
                  return (
                    <div className="p-4 rounded-lg bg-[#111114] border border-[#2A2A32] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#F5F5F7]">Column Mapping Overrides</span>
                        <input
                          type="text"
                          placeholder="Filter destination fields..."
                          value={fieldSearch}
                          onChange={(e) => setFieldSearch(e.target.value)}
                          className="min-h-[32px] px-2.5 rounded bg-[#16161A] border border-[#2A2A32] text-xs text-[#F5F5F7]"
                        />
                      </div>
                      <div className="overflow-x-auto max-h-72">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-[#2A2A32] text-[#9CA0A8] font-mono uppercase text-[10px]">
                            <tr>
                              <th className="py-1.5 pr-3">Source Column</th>
                              <th className="py-1.5 pr-3">Samples</th>
                              <th className="py-1.5">Destination Field</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#2A2A32]">
                            {(lastMappingInfo.details || []).map((d) => {
                              const currentVal = curMap[d.sourceColumn] || d.suggestedField || '__IGNORE__';
                              return (
                                <tr key={d.sourceColumn}>
                                  <td className="py-1.5 pr-3 font-mono text-[#F5F5F7]">{d.sourceColumn}</td>
                                  <td className="py-1.5 pr-3 text-[#9CA0A8]">{(d.samples || []).slice(0, 2).join(', ') || '—'}</td>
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
                                      className="min-h-[30px] px-2 rounded bg-[#16161A] border border-[#2A2A32] text-xs text-[#F5F5F7]"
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
                    { key: 'NEW_MEMBER', label: 'New Members' },
                    { key: 'EXISTING_MATCH', label: 'Existing Matches' },
                    { key: 'ARCHIVED_MATCH', label: 'Deleted Members' },
                    { key: 'DUPLICATE', label: 'Duplicates' },
                    { key: 'ID_CONFLICT', label: 'ID Conflicts' },
                    { key: 'BIOMETRIC_CONFLICT', label: 'Biometric Conflicts' },
                    { key: 'EXISTING_DEVICE_USER', label: 'Existing Device Users' },
                    { key: 'INVALID', label: 'Invalid Records' },
                    { key: 'NEEDS_REVIEW', label: 'Needs Review' },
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
                          ? 'bg-[#F03B2E] border-[#F03B2E] text-white'
                          : 'bg-[#111114] border-[#2A2A32] text-[#9CA0A8] hover:text-white'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>

                <div className="overflow-auto max-h-[520px] border border-[#2A2A32] rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-[#16161A] border-b border-[#2A2A32] text-[#9CA0A8] font-mono uppercase text-[11px]">
                      <tr>
                        <th className="py-2.5 px-3">Row #</th>
                        <th className="py-2.5 px-3">Original Member ID</th>
                        <th className="py-2.5 px-3">GymOS Member ID</th>
                        <th className="py-2.5 px-3">Biometric PIN</th>
                        <th className="py-2.5 px-3">Member Name</th>
                        <th className="py-2.5 px-3">Phone</th>
                        <th className="py-2.5 px-3">Membership Plan</th>
                        <th className="py-2.5 px-3">Start → Expiry</th>
                        <th className="py-2.5 px-3">Classification</th>
                        <th className="py-2.5 px-3">Biometric / Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2A2A32]">
                      {stagingLoading ? (
                        <tr>
                          <td colSpan={10} className="py-8 text-center text-[#9CA0A8]">Loading records...</td>
                        </tr>
                      ) : stagingRecords.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-8 text-center text-[#9CA0A8]">
                            No records match your search or filter criteria.
                          </td>
                        </tr>
                      ) : stagingRecords.map((r) => {
                        const d = r.normalizedData || {};
                        const sDt = d.startDate ? new Date(d.startDate).toLocaleDateString() : '—';
                        const eDt = d.expiryDate ? new Date(d.expiryDate).toLocaleDateString() : '—';
                        const reasonText = [...(r.validationErrors || []), ...(r.matchEvidence || [])].filter(Boolean)[0] || '';
                        const gymosIdDisplay =
                          r.matchedClientProfileId?.clientId ||
                          d.proposedGymosId ||
                          (d.legacyMemberId && /^[1-9]\d{0,8}$/.test(String(d.legacyMemberId).trim())
                            ? String(d.legacyMemberId).trim()
                            : 'Auto-Seq');
                        const bioPinDisplay =
                          d.proposedBiometricPin ||
                          d.biometricPin ||
                          (gymosIdDisplay !== 'Auto-Seq' ? gymosIdDisplay : 'Auto-Seq');
                        const badge =
                          r.validationStatus === 'INVALID'
                            ? { label: 'Invalid Record', cls: 'bg-rose-500/20 text-rose-300' }
                            : r.validationStatus === 'DUPLICATE'
                              ? { label: 'Duplicate', cls: 'bg-amber-500/20 text-amber-300' }
                              : r.matchStatus === 'ARCHIVED_MATCH'
                                ? { label: 'Deleted Member — Restore or Resolve', cls: 'bg-orange-500/20 text-orange-300' }
                                : r.matchStatus === 'UNMATCHED_BIOMETRIC'
                                  ? { label: 'New Member — Existing Device User', cls: 'bg-cyan-500/20 text-cyan-300' }
                                  : ['PIN_CONFLICT', 'DEVICE_CONFLICT'].includes(r.matchStatus)
                                    ? { label: 'Biometric Conflict', cls: 'bg-rose-500/20 text-rose-300' }
                                    : ['EXISTING_CONFLICT', 'MANUAL_REVIEW'].includes(r.matchStatus)
                                      ? { label: 'ID Conflict', cls: 'bg-amber-500/20 text-amber-300' }
                                      : ['VERIFIED_MATCH', 'SUGGESTED_MATCH'].includes(r.matchStatus) || r.matchedClientProfileId
                                        ? { label: 'Existing Match', cls: 'bg-sky-500/20 text-sky-300' }
                                        : { label: 'New Member', cls: 'bg-emerald-500/20 text-emerald-300' };
                        return (
                          <tr key={r._id} className="hover:bg-[#1E1E24]/40">
                            <td className="py-2 px-3 font-mono text-[#9CA0A8]">{Number(r.rowIndex || 0) + 1}</td>
                            <td className="py-2 px-3 font-mono text-[#9CA0A8]">{d.legacyMemberId || '—'}</td>
                            <td className="py-2 px-3 font-mono font-bold text-emerald-400">{gymosIdDisplay}</td>
                            <td className="py-2 px-3 font-mono text-[#F5F5F7]">{bioPinDisplay}</td>
                            <td className="py-2 px-3 font-semibold text-[#F5F5F7]">{d.fullName || '—'}</td>
                            <td className="py-2 px-3 font-mono">{d.phone || '—'}</td>
                            <td className="py-2 px-3">{d.planName || '—'}</td>
                            <td className="py-2 px-3 font-mono text-[11px]">{sDt} → {eDt}</td>
                            <td className="py-2 px-3">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${badge.cls}`}>
                                {badge.label}
                              </span>
                              {r.matchedClientProfileId && (
                                <div className="text-[10px] text-sky-300 mt-0.5">
                                  Matched: {r.matchedClientProfileId.name} ({r.matchedClientProfileId.clientId})
                                </div>
                              )}
                              {reasonText && (
                                <div className="text-[10px] text-[#9CA0A8] mt-0.5 max-w-[200px] truncate" title={reasonText}>
                                  {reasonText}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-[11px] text-[#9CA0A8]">
                              {bioPinDisplay !== 'Auto-Seq' ? `PIN ${bioPinDisplay}` : 'Auto-assigned on import'}
                              {r.resolutionAction === 'PENDING' && r.matchStatus === 'ARCHIVED_MATCH' && (
                                <div className="flex gap-1 mt-1">
                                  <button type="button" onClick={() => handleResolveConflict(r._id, 'RESTORE_ARCHIVED')} className="px-1.5 py-0.5 rounded bg-emerald-600/30 text-emerald-300 text-[10px] cursor-pointer">Restore</button>
                                  <button type="button" onClick={() => handleResolveConflict(r._id, 'SKIP')} className="px-1.5 py-0.5 rounded bg-[#1E1E24] text-[10px] cursor-pointer">Skip</button>
                                </div>
                              )}
                              {r.resolutionAction === 'PENDING' && ['EXISTING_CONFLICT', 'SUGGESTED_MATCH'].includes(r.matchStatus) && (
                                <div className="flex gap-1 mt-1">
                                  <button type="button" onClick={() => handleResolveConflict(r._id, 'LINK_EXISTING')} className="px-1.5 py-0.5 rounded bg-[#1E1E24] text-[10px] cursor-pointer">Link</button>
                                  <button type="button" onClick={() => handleResolveConflict(r._id, 'SKIP')} className="px-1.5 py-0.5 rounded bg-[#1E1E24] text-[10px] cursor-pointer">Skip</button>
                                </div>
                              )}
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
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 text-xs text-[#9CA0A8]">
                      <div className="flex flex-wrap items-center gap-3">
                        <span>
                          Showing <strong className="text-[#F5F5F7]">{startRow}–{endRow}</strong> of{' '}
                          <strong className="text-[#F5F5F7]">{stagingTotal}</strong> records
                        </span>
                        <select
                          aria-label="Rows per page"
                          value={stagingPageSize}
                          onChange={(e) => {
                            setStagingPageSize(Number(e.target.value));
                            setStagingPage(1);
                          }}
                          className="px-2 py-1 rounded bg-[#111114] border border-[#2A2A32] text-[#F5F5F7] cursor-pointer"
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
                          className="px-2.5 py-1.5 rounded bg-[#1E1E24] border border-[#2A2A32] text-[#F5F5F7] disabled:opacity-40 cursor-pointer"
                        >
                          First
                        </button>
                        <button
                          type="button"
                          disabled={stagingPage <= 1}
                          onClick={() => setStagingPage((p) => Math.max(1, p - 1))}
                          className="px-2.5 py-1.5 rounded bg-[#1E1E24] border border-[#2A2A32] text-[#F5F5F7] disabled:opacity-40 cursor-pointer"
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
                                ? 'bg-[#F03B2E] border-[#F03B2E] text-white font-bold'
                                : 'bg-[#111114] border-[#2A2A32] text-[#F5F5F7] hover:bg-[#1E1E24]'
                            }`}
                          >
                            {pNum}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={stagingPage >= stagingTotalPages}
                          onClick={() => setStagingPage((p) => Math.min(stagingTotalPages, p + 1))}
                          className="px-2.5 py-1.5 rounded bg-[#1E1E24] border border-[#2A2A32] text-[#F5F5F7] disabled:opacity-40 cursor-pointer"
                        >
                          Next
                        </button>
                        <button
                          type="button"
                          disabled={stagingPage >= stagingTotalPages}
                          onClick={() => setStagingPage(stagingTotalPages)}
                          aria-label="Last page"
                          className="px-2.5 py-1.5 rounded bg-[#1E1E24] border border-[#2A2A32] text-[#F5F5F7] disabled:opacity-40 cursor-pointer"
                        >
                          Last
                        </button>
                        <span className="ml-1 text-[#9CA0A8]">
                          Page {stagingPage} of {stagingTotalPages}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                <div className="flex justify-between pt-2">
                  <button type="button" onClick={() => setStep(1)} className="min-h-[40px] px-4 rounded-lg bg-[#1E1E24] text-xs text-[#F5F5F7] cursor-pointer">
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
            <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-6 space-y-5">
              <div className="flex items-center gap-2.5">
                <Building2 className="w-5 h-5 text-[#F03B2E]" />
                <div>
                  <h2 className="font-display text-base font-bold uppercase text-[#F5F5F7]">Select Destination Branch & Biometric Devices</h2>
                  <p className="text-xs text-[#9CA0A8]">Selected devices will receive migrated members automatically via GymOS Connect. If a device is offline, sync resumes automatically when it reconnects.</p>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Destination Branch</label>
                <select
                  value={selectedBranchId}
                  onChange={(e) => {
                    const nextB = e.target.value;
                    setSelectedBranchId(nextB);
                    const bDevs = devices.filter((d) => String(d.branchId) === String(nextB));
                    setSelectedDeviceIds(bDevs.map((d) => d._id));
                  }}
                  className="w-full max-w-md min-h-[42px] px-3 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#F5F5F7]"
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
                  <span className="text-xs font-bold uppercase text-[#F5F5F7]">
                    Branch Biometric Devices ({branchDevices.length})
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSyncBiometrics(true);
                        setSelectedDeviceIds(branchDevices.map((d) => d._id));
                      }}
                      className="px-3 py-1.5 rounded bg-[#1E1E24] border border-[#2A2A32] text-xs text-[#F5F5F7] cursor-pointer"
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
                          ? 'bg-[#F03B2E]/20 border-[#F03B2E] text-white'
                          : 'bg-[#1E1E24] border-[#2A2A32] text-[#9CA0A8]'
                      }`}
                    >
                      Migrate Without Biometric Synchronization
                    </button>
                  </div>
                </div>

                {branchDevices.length === 0 ? (
                  <div className="p-4 rounded-lg bg-[#111114] border border-[#2A2A32] text-xs text-[#9CA0A8]">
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
                            checked ? 'bg-[#F03B2E]/10 border-[#F03B2E]' : 'bg-[#111114] border-[#2A2A32]'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <input type="checkbox" checked={checked} readOnly />
                              <span className="font-semibold text-xs text-[#F5F5F7]">{d.deviceName}</span>
                            </div>
                            <DeviceConnectivityBadge device={d} />
                          </div>
                          <div className="text-[11px] text-[#9CA0A8] font-mono">
                            SN: {d.serialNumber} • {d.devicePurpose} • {d.model}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-[#9CA0A8]">
                            <span>Last communication: {d.lastHeartbeatAt || d.lastSeenAt ? new Date(d.lastHeartbeatAt || d.lastSeenAt).toLocaleString() : 'Never'}</span>
                            {d.capability?.supportsUserEnumeration && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDiscoverDevice(d._id);
                                }}
                                className="px-2 py-0.5 rounded bg-[#1E1E24] text-[#F5F5F7] cursor-pointer"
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
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                    Retrieved {discoveredUsers.length} existing device user record(s) (read-only). Existing enrollments will be preserved automatically.
                  </div>
                )}
              </div>

              <div className="flex justify-between pt-2">
                <button type="button" onClick={() => setStep(2)} className="min-h-[40px] px-4 rounded-lg bg-[#1E1E24] text-xs text-[#F5F5F7] cursor-pointer">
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
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Review and confirm migration</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Verify record counts, branch assignment, and biometric device synchronization actions before starting.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 block">Total detected</span>
                  <strong className="text-lg text-slate-900">{preview?.totalRecords ?? counts.total}</strong>
                </div>
                <div className="p-3 rounded-md bg-emerald-50/70 border border-emerald-200">
                  <span className="text-emerald-700 block">Valid records</span>
                  <strong className="text-lg text-emerald-800">{preview?.validRecords ?? counts.newMems + counts.existing}</strong>
                </div>
                <div className="p-3 rounded-md bg-red-50/70 border border-red-200">
                  <span className="text-red-700 block">Invalid records</span>
                  <strong className="text-lg text-red-800">{preview?.invalidRecords ?? counts.invalid}</strong>
                </div>
                <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 block">Existing records</span>
                  <strong className="text-lg text-slate-900">{preview?.existingMembers ?? counts.existing}</strong>
                </div>
                <div className="p-3 rounded-md bg-amber-50/70 border border-amber-200">
                  <span className="text-amber-800 block">Duplicate records</span>
                  <strong className="text-lg text-amber-900">{preview?.duplicateRecords ?? 0}</strong>
                </div>
              </div>

              <div className="p-4 rounded-md bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-700">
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
                  <strong>Expected biometric synchronization actions:</strong>{' '}
                  {!syncBiometrics || selectedDeviceIds.length === 0
                    ? 'No device commands will be queued.'
                    : 'Reconcile existing device users without overwriting fingerprints/face templates, and queue missing device users for synchronization.'}
                </div>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="px-4 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  ← Back
                </button>
                <button
                  type="button"
                  disabled={busy || executionAvailability?.available === false}
                  onClick={handleConfirmAndMigrate}
                  title={executionAvailability?.available === false ? (executionAvailability?.userMessage || 'Migration service temporarily unavailable') : ''}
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
      {view === 'history' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Migration History</h2>
          </div>
          <MigrationHistoryTable
            sessions={sessions}
            branches={branches}
            onOpenSession={(s, isStaff) => {
              if (isStaff) {
                setStaffSessionId(s._id);
                setView('staff_wizard');
              } else {
                setView('wizard');
                refreshActiveSession(s._id).then(() => {
                  setStep(['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK'].includes(s.status) ? 5 : 2);
                });
              }
            }}
          />
        </div>
      )}

      {/* SAMPLE TEMPLATES */}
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
            className="bg-[#16161A] border border-[#2A2A32] rounded-xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden text-[#F5F5F7]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#2A2A32] flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold uppercase">
                  Repair Previously Migrated Member IDs
                </h3>
                <p className="text-xs text-[#9CA0A8]">
                  Dry-run reconciliation to restore original external Member IDs & biometric PINs for members previously assigned sequential IDs.
                </p>
              </div>
              <button
                type="button"
                disabled={legacyRecoveryBusy}
                onClick={() => setLegacyRecoveryOpen(false)}
                className="px-2.5 py-1 rounded bg-[#1E1E24] text-xs cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
              {legacyRecoveryLoading ? (
                <div className="py-8 text-center text-[#9CA0A8]">Scanning migrated members & biometric device users...</div>
              ) : !legacyRecoveryData || legacyRecoveryData.totalCandidates === 0 ? (
                <div className="py-8 text-center text-[#9CA0A8]">
                  All migrated members already match their original external Member IDs.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs text-[#9CA0A8]">
                    <span>
                      Found <strong className="text-white">{legacyRecoveryData.totalCandidates}</strong> candidate(s) ·{' '}
                      <strong className="text-emerald-400">{legacyRecoveryData.readyCount}</strong> ready ·{' '}
                      <strong className="text-amber-300">{legacyRecoveryData.conflictCount}</strong> conflict(s)
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#2A2A32] text-[#9CA0A8] font-mono uppercase text-[10px]">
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
                              <td className="py-2 pr-3 font-mono text-[#9CA0A8]">{item.currentClientId}</td>
                              <td className="py-2 pr-3 font-mono font-bold text-emerald-400">{item.originalExternalId}</td>
                              <td className="py-2 pr-3 text-[#9CA0A8]">
                                {item.physicalDeviceUsers.length > 0
                                  ? `Found (${item.physicalDeviceUsers.map((u) => u.deviceName).join(', ')})`
                                  : 'Not discovered'}
                              </td>
                              <td className="py-2">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    isReady ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                                  }`}
                                >
                                  {item.conflictStatus}
                                </span>
                                {item.conflictReason && (
                                  <div className="text-[10px] text-[#9CA0A8] mt-0.5">{item.conflictReason}</div>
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
              <div className="px-5 py-3.5 border-t border-[#2A2A32] flex justify-end gap-2">
                <button
                  type="button"
                  disabled={legacyRecoveryBusy}
                  onClick={() => setLegacyRecoveryOpen(false)}
                  className="px-4 py-2 rounded-lg bg-[#1E1E24] text-xs cursor-pointer"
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
    </div>
  );
}
