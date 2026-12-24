import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Fingerprint,
  Plus,
  RefreshCw,
  Wifi,
  WifiOff,
  AlertTriangle,
  CheckCircle2,
  Power,
  Edit,
  X,
  Users,
  Activity,
  Link2,
  Trash2,
  Search,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  BookOpen,
  MoreVertical,
  Eye,
  ChevronDown,
  ChevronUp,
  ArrowRightLeft,
  ShieldAlert,
  Server,
} from 'lucide-react';
import biometricService from '../../services/biometricService.js';
import adminService from '../../services/adminService.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import { SkeletonCard } from '../../components/UI/LoadingSystem.jsx';
import AccessControllersPanel from '../../components/Admin/AccessControllersPanel.jsx';
import BiometricOnboardingWizard from '../../components/Admin/BiometricOnboardingWizard.jsx';
import BiometricDeviceSetupWizard from '../../components/Admin/BiometricDeviceSetupWizard.jsx';
import BridgeManagerPanel from '../../components/Admin/BridgeManagerPanel.jsx';
import GymOsConnectHub from '../../components/Admin/GymOsConnectHub.jsx';

const formatLastSeen = (lastSeenAt, lastSeenSecondsAgo = null) => {
  if (!lastSeenAt) return 'Not Connected (Never seen)';
  const diffSec =
    typeof lastSeenSecondsAgo === 'number' && Number.isFinite(lastSeenSecondsAgo)
      ? Math.max(0, Math.floor(lastSeenSecondsAgo))
      : Math.max(0, Math.floor((Date.now() - new Date(lastSeenAt).getTime()) / 1000));
  if (diffSec < 60) return `Last seen ${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Last seen ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Last seen ${diffHr}h ${diffMin % 60}m ago`;
  return new Date(lastSeenAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
};

const getStatusPill = (effectiveStatus, diagnosticState = null) => {
  const key = diagnosticState || effectiveStatus;
  switch (key) {
    case 'ONLINE':
    case 'CONNECTED':
      return {
        dot: 'bg-emerald-500',
        cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
        label: 'Online',
      };
    case 'SYNCING':
    case 'SYNC_PENDING':
      return {
        dot: 'bg-amber-400 animate-pulse',
        cls: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
        label: key === 'SYNC_PENDING' ? 'Online · Sync pending' : 'Sync in progress',
      };
    case 'CONNECTING':
      return {
        dot: 'bg-sky-400 animate-pulse',
        cls: 'bg-sky-500/10 text-sky-400 border-sky-500/30',
        label: 'Connecting',
      };
    case 'ACCESS_CONTROL_NOT_VERIFIED':
    case 'ENROLLMENT_REQUIRED':
      return {
        dot: 'bg-emerald-500',
        cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
        label: 'Online',
      };
    case 'SYNC_FAILED':
      return effectiveStatus === 'ONLINE'
        ? {
            dot: 'bg-emerald-500',
            cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
            label: 'Online · Sync attention',
          }
        : {
            dot: 'bg-[var(--accent-solid)]',
            cls: 'bg-[var(--accent-solid)]/15 text-[#FF493B] border-[var(--accent-primary)]/35',
            label: 'Offline',
          };
    case 'DISCONNECTED':
    case 'OFFLINE':
      return {
        dot: 'bg-[var(--accent-solid)]',
        cls: 'bg-[var(--accent-solid)]/15 text-[#FF493B] border-[var(--accent-primary)]/35',
        label: 'Offline',
      };
    case 'CONFIGURATION_REQUIRED':
      return {
        dot: 'bg-amber-400',
        cls: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
        label: 'Configuration required',
      };
    case 'NEVER_CONNECTED':
      return {
        dot: 'bg-[#9CA0A8]',
        cls: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]',
        label: 'Never connected',
      };
    case 'DISCONNECTED_BY_ADMIN':
    case 'DISABLED':
      return {
        dot: 'bg-[#9CA0A8]',
        cls: 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]',
        label: 'Disconnected by admin',
      };
    case 'CONNECTION_ERROR':
    case 'ERROR':
      return {
        dot: 'bg-[var(--accent-solid)]',
        cls: 'bg-[var(--accent-solid)]/15 text-[#FF493B] border-[var(--accent-primary)]/35',
        label: 'Connection error',
      };
    default:
      return {
        dot: 'bg-[var(--accent-solid)]',
        cls: 'bg-[var(--accent-solid)]/15 text-[#FF493B] border-[var(--accent-primary)]/35',
        label: 'Offline',
      };
  }
};

const PRIMARY_TABS = new Set(['devices', 'users-enrollment', 'diagnostics']);
const VALID_USERS_SUBS = new Set(['enrollments', 'device-users', 'requests', 'manual', 'migration']);
const VALID_DIAG_SUBS = new Set(['health', 'failed-deletions', 'access-control']);
const VALID_ENROLLMENT_SUBS = new Set(['requests', 'manual', 'migration']);

export default function BiometricDevices({ onNavigate = null }) {
  const { branches, selectedBranch } = useAdmin();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'devices';
  const rawSub = searchParams.get('sub') || '';

  // Map all legacy 7-tab URLs cleanly onto the 3 simplified primary tabs
  const primaryTab =
    rawTab === 'devices'
      ? 'devices'
      : rawTab === 'users-enrollment' ||
          rawTab === 'device-users' ||
          rawTab === 'enrollments' ||
          rawTab === 'manual' ||
          rawTab === 'migration'
        ? 'users-enrollment'
        : rawTab === 'diagnostics' ||
            rawTab === 'failed-deletions' ||
            rawTab === 'bridge' ||
            rawTab === 'bridges' ||
            rawTab === 'sync' ||
            rawTab === 'access-control' ||
            rawTab === 'controllers'
          ? 'diagnostics'
          : 'devices';

  // Resolve internal sub-view inside the 3 primary tabs
  const usersSection =
    rawTab === 'device-users' || rawSub === 'device-users'
      ? 'device-users'
      : 'enrollments';
  const diagSection =
    rawTab === 'failed-deletions' || rawSub === 'failed-deletions'
      ? 'failed-deletions'
      : rawTab === 'access-control' || rawTab === 'controllers' || rawSub === 'access-control'
        ? 'access-control'
        : 'health';

  // Keep effectiveTab compatible with existing data-loading hooks & render blocks
  const activeTab =
    primaryTab === 'users-enrollment'
      ? usersSection
      : primaryTab === 'diagnostics'
        ? diagSection === 'health'
          ? 'diagnostics'
          : diagSection
        : rawTab === 'attendance'
          ? 'attendance'
          : 'devices';

  const resolvedEnrollmentSub =
    rawTab === 'manual'
      ? 'manual'
      : rawTab === 'migration'
        ? 'migration'
        : VALID_ENROLLMENT_SUBS.has(rawSub)
          ? rawSub
          : 'requests';
  const enrollmentSubTab = resolvedEnrollmentSub;
  const rawDeviceStatus = String(searchParams.get('status') || 'ALL').toUpperCase();
  const deviceStatusFilter = ['ONLINE', 'OFFLINE', 'SYNCING', 'ERROR'].includes(rawDeviceStatus) ? rawDeviceStatus : 'ALL';

  const clearDeviceStatusFilter = useCallback(() => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('status');
    setSearchParams(nextParams);
  }, [searchParams, setSearchParams]);

  const setActiveTab = useCallback(
    (nextTab, nextSub = null) => {
      const nextParams = new URLSearchParams(searchParams);
      if (PRIMARY_TABS.has(nextTab)) {
        nextParams.set('tab', nextTab);
        if (nextTab === 'users-enrollment') {
          nextParams.set('sub', nextSub && VALID_USERS_SUBS.has(nextSub) ? nextSub : 'requests');
        } else if (nextTab === 'diagnostics') {
          nextParams.set('sub', nextSub && VALID_DIAG_SUBS.has(nextSub) ? nextSub : 'health');
        } else {
          nextParams.delete('sub');
        }
      } else if (nextTab === 'device-users') {
        nextParams.set('tab', 'users-enrollment');
        nextParams.set('sub', 'device-users');
      } else if (nextTab === 'enrollments') {
        nextParams.set('tab', 'users-enrollment');
        nextParams.set('sub', VALID_ENROLLMENT_SUBS.has(nextSub) ? nextSub : enrollmentSubTab);
      } else if (nextTab === 'failed-deletions' || nextTab === 'access-control') {
        nextParams.set('tab', 'diagnostics');
        nextParams.set('sub', nextTab);
      } else {
        nextParams.set('tab', 'devices');
        nextParams.delete('sub');
      }
      setSearchParams(nextParams);
    },
    [searchParams, setSearchParams, enrollmentSubTab]
  );

  const setEnrollmentSubTab = useCallback(
    (sub) => {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('tab', 'users-enrollment');
      nextParams.set('sub', VALID_ENROLLMENT_SUBS.has(sub) ? sub : 'requests');
      setSearchParams(nextParams);
    },
    [searchParams, setSearchParams]
  );

  const [isSetupWizardOpen, setIsSetupWizardOpen] = useState(false);
  const [branchFilter, setBranchFilter] = useState(selectedBranch || 'ALL');
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [summary, setSummary] = useState({ totalDevices: 0, online: 0, offline: 0, syncing: 0, attendanceToday: 0 });
  const [bridgeState, setBridgeState] = useState(null);
  const [bridges, setBridges] = useState([]);
  const [pairingCodes, setPairingCodes] = useState([]);
  const [releaseInfo, setReleaseInfo] = useState(null);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);
  const fetchSeqRef = useRef(0);
  const devUsersSeqRef = useRef(0);
  const failedDelSeqRef = useRef(0);
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  const [deleteModalDevice, setDeleteModalDevice] = useState(null);
  const [deletePreview, setDeletePreview] = useState(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deletingDevice, setDeletingDevice] = useState(false);

  // Failed Employee Deletions recovery state
  const [failedDeletions, setFailedDeletions] = useState([]);
  const [failedDelLoading, setFailedDelLoading] = useState(false);
  const [selectedFailedDelIds, setSelectedFailedDelIds] = useState([]);
  const [retryingFailedDel, setRetryingFailedDel] = useState(false);

  // Direct Device Users Inventory & Reconciliation state
  const [devUsersDeviceId, setDevUsersDeviceId] = useState('');
  const [devUsersData, setDevUsersData] = useState(null);
  const [devUsersLoading, setDevUsersLoading] = useState(false);
  const [devUsersFetching, setDevUsersFetching] = useState(false);
  const [devUsersSearch, setDevUsersSearch] = useState('');
  const [devUsersAppliedSearch, setDevUsersAppliedSearch] = useState('');
  const [devUsersStatus, setDevUsersStatus] = useState('ALL');
  const [devUsersPage, setDevUsersPage] = useState(1);
  const [selectedDevicePins, setSelectedDevicePins] = useState([]);
  const [allowUnlinkedDelete, setAllowUnlinkedDelete] = useState(false);
  const [deletingDevicePins, setDeletingDevicePins] = useState(false);

  useEffect(() => {
    if (!openActionMenuId) return undefined;
    const handleDocClick = () => setOpenActionMenuId(null);
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpenActionMenuId(null);
    };
    document.addEventListener('click', handleDocClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('click', handleDocClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openActionMenuId]);

  // Device Detail Drawer
  const [selectedDeviceId, setSelectedDeviceId] = useState(null);
  const [deviceDetail, setDeviceDetail] = useState(null);
  const [deviceHealth, setDeviceHealth] = useState(null);
  const [accessSyncStatus, setAccessSyncStatus] = useState(null);
  const [reconcilingAccess, setReconcilingAccess] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState('overview'); // 'overview' | 'mappings' | 'commands' | 'logs'
  const [showDoorAccessAdvanced, setShowDoorAccessAdvanced] = useState(false);

  // User Mappings Tab (Paginated + Search + Filters)
  const [mappingsData, setMappingsData] = useState({ items: [], pagination: { page: 1, limit: 15, total: 0, totalPages: 1 } });
  const [mappingsLoading, setMappingsLoading] = useState(false);
  const [mapSearch, setMapSearch] = useState('');
  const [mapStatusFilter, setMapStatusFilter] = useState('ALL');
  const [mapSyncFilter, setMapSyncFilter] = useState('ALL');
  const [mapPage, setMapPage] = useState(1);
  const [reconcilingMappings, setReconcilingMappings] = useState(false);

  // Connection Logs Tab (Paginated + Category Filter)
  const [logsData, setLogsData] = useState({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } });
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsCategory, setLogsCategory] = useState('ALL');
  const [logsPage, setLogsPage] = useState(1);

  // Add/Edit Device Modal & Replace Device Workflow
  const [showAdvancedForm, setShowAdvancedForm] = useState(false);
  const [replaceModalDevice, setReplaceModalDevice] = useState(null);
  const [replacePreview, setReplacePreview] = useState(null);
  const [replacePreviewLoading, setReplacePreviewLoading] = useState(false);
  const [replaceForm, setReplaceForm] = useState({
    newSerialNumber: '',
    localIp: '',
    deviceName: '',
    manufacturer: '',
    model: '',
    replacementReason: '',
  });
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [replacingDevice, setReplacingDevice] = useState(false);
  const [replaceError, setReplaceError] = useState(null);

  // Add/Edit Device Modal & Guided Onboarding Wizard
  const [isDeviceModalOpen, setIsDeviceModalOpen] = useState(false);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardDraftDevice, setWizardDraftDevice] = useState(null);
  const [editingDevice, setEditingDevice] = useState(null);
  const [deviceForm, setDeviceForm] = useState({
    branchId: '',
    deviceName: '',
    devicePurpose: 'CHECK_IN',
    manufacturer: 'eSSL',
    model: 'X2008',
    serialNumber: '',
    deviceId: 1,
    macAddress: '',
    localIp: '',
    tcpPort: 4370,
    communicationProtocol: 'ADMS',
    admsServerAddress: '',
    admsServerPort: 8081,
    firmwareVersion: '',
    userCapacity: 1000,
    fingerprintCapacity: 5000,
    faceCapacity: 1500,
    accessControlSyncEnabled: false,
  });
  const [savingDevice, setSavingDevice] = useState(false);
  const [deviceModalError, setDeviceModalError] = useState(null);

  // Map User state
  const [clientsList, setClientsList] = useState([]);
  const [clientSearch, setClientSearch] = useState('');
  const [mapBioId, setMapBioId] = useState('');
  const [mapClientProfileId, setMapClientProfileId] = useState('');
  const [mappingBusy, setMappingBusy] = useState(false);

  // Confirm Dialog
  const [confirmDialog, setConfirmDialog] = useState(null);

  // Biometric Attendance state
  const [attRecords, setAttRecords] = useState([]);
  const [attLoading, setAttLoading] = useState(false);
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attDeviceId, setAttDeviceId] = useState('ALL');
  const [attVerification, setAttVerification] = useState('ALL');
  const [attMembershipStatus, setAttMembershipStatus] = useState('ALL');
  const [attStatus, setAttStatus] = useState('ALL');
  const [attSearch, setAttSearch] = useState('');
  const [attPage, setAttPage] = useState(1);
  const [attTotalPages, setAttTotalPages] = useState(1);
  const [attTotal, setAttTotal] = useState(0);

  // Enrollment Management & Migration state
  const [enrOverview, setEnrOverview] = useState(null);
  const [enrollments, setEnrollments] = useState([]);
  const [enrLoading, setEnrLoading] = useState(false);
  const [enrStatusFilter, setEnrStatusFilter] = useState('ALL');
  const [enrSearch, setEnrSearch] = useState('');
  const [enrPage, setEnrPage] = useState(1);
  const [enrTotalPages, setEnrTotalPages] = useState(1);
  const [enrTotal, setEnrTotal] = useState(0);
  const [selectedEnrollmentDetail, setSelectedEnrollmentDetail] = useState(null);
  const [enrDetailLoading, setEnrDetailLoading] = useState(false);

  // Manual & Remote Enrollment Form
  const [manualForm, setManualForm] = useState({
    clientProfileId: '',
    deviceId: '',
    biometricUserId: '',
    captureType: 'FACE',
    verifiedByDevice: false,
  });
  const [manualBusy, setManualBusy] = useState(false);

  // Migration state (auto-loads discoveredUsers + bulk mapping + dry-run)
  const [migDeviceId, setMigDeviceId] = useState('');
  const [migFilter, setMigFilter] = useState('ALL');
  const [migSearch, setMigSearch] = useState('');
  const [migPreview, setMigPreview] = useState(null);
  const [migBusy, setMigBusy] = useState(false);
  const [migAssignMap, setMigAssignMap] = useState({});
  const [migSelectedPins, setMigSelectedPins] = useState({});
  const [migBulkReport, setMigBulkReport] = useState(null);

  // Device Commands state
  const [deviceCommandsData, setDeviceCommandsData] = useState({ counts: { pending: 0, sent: 0, completed: 0, failed: 0 }, commands: [] });
  const [commandsLoading, setCommandsLoading] = useState(false);
  const [queueCmdBusy, setQueueCmdBusy] = useState(false);

  const showToast = (type, message) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback((curr) => (curr?.message === message ? null : curr)), 4500);
  };

  const loadFailedDeletions = useCallback(async () => {
    const seq = ++failedDelSeqRef.current;
    setFailedDelLoading(true);
    try {
      const res = await biometricService.getFailedEmployeeDeletions(selectedBranch || '');
      if (seq !== failedDelSeqRef.current) return;
      setFailedDeletions(res.items || []);
    } catch (err) {
      if (seq !== failedDelSeqRef.current) return;
      showToast('error', err.message || 'Failed to load failed employee deletions.');
    } finally {
      if (seq === failedDelSeqRef.current) setFailedDelLoading(false);
    }
  }, [selectedBranch]);

  useEffect(() => {
    if (activeTab === 'failed-deletions') {
      loadFailedDeletions();
    }
  }, [activeTab, loadFailedDeletions]);

  // Debounce Device Users search input so typing does not trigger rapid overlapping fetches
  useEffect(() => {
    const t = setTimeout(() => {
      setDevUsersAppliedSearch(devUsersSearch.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [devUsersSearch]);

  // Initialize default device once without creating a devices-array dependency loop
  useEffect(() => {
    if (!devUsersDeviceId && devices.length > 0) {
      setDevUsersDeviceId(devices[0]._id);
    }
  }, [devUsersDeviceId, devices]);

  const loadDeviceUsers = useCallback(async (overrideDevId = null, { silent = false } = {}) => {
    const targetId = overrideDevId || devUsersDeviceId;
    if (!targetId) return;
    const seq = ++devUsersSeqRef.current;
    if (!silent) setDevUsersLoading(true);
    try {
      const res = await biometricService.getDeviceUsers(targetId, {
        search: devUsersAppliedSearch,
        status: devUsersStatus,
        page: devUsersPage,
        limit: 25,
      });
      if (seq !== devUsersSeqRef.current) return;
      setDevUsersData(res);
      // Safely prune any selected PINs that are no longer eligible after background updates
      setSelectedDevicePins((prev) => {
        if (prev.length === 0) return prev;
        const eligibleSet = new Set(
          (res.users || []).filter((u) => u.canSelectForDeletion).map((u) => u.pin)
        );
        const next = prev.filter((p) => eligibleSet.has(p));
        if (next.length < prev.length) {
          showToast('info', 'Selection updated: one or more selected users are no longer eligible.');
        }
        return next;
      });
    } catch (err) {
      if (seq !== devUsersSeqRef.current) return;
      if (!silent) showToast('error', err.message || 'Failed to load device users.');
    } finally {
      if (!silent && seq === devUsersSeqRef.current) setDevUsersLoading(false);
    }
  }, [devUsersDeviceId, devUsersAppliedSearch, devUsersStatus, devUsersPage]);

  useEffect(() => {
    if (activeTab === 'device-users' && devUsersDeviceId) {
      loadDeviceUsers();
    }
  }, [activeTab, devUsersDeviceId, loadDeviceUsers]);

  // Operation-specific lightweight polling ONLY while device is online AND a fetch query or deletion is pending
  const hasPendingDeviceUserOp = Boolean(
    activeTab === 'device-users' &&
      devUsersData?.device?.connectivity?.isOnline &&
      (devUsersData?.device?.pendingQuery ||
        (devUsersData?.users || []).some((u) => ['PENDING', 'SENT'].includes(u.deletionCommand?.status)))
  );

  useEffect(() => {
    if (!hasPendingDeviceUserOp || !devUsersDeviceId) return undefined;
    let ticks = 0;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      ticks += 1;
      if (ticks > 15) {
        clearInterval(timer);
        return;
      }
      loadDeviceUsers(devUsersDeviceId, { silent: true });
    }, 6000);
    return () => clearInterval(timer);
  }, [hasPendingDeviceUserOp, devUsersDeviceId, loadDeviceUsers]);

  useEffect(() => {
    setBranchFilter(selectedBranch || 'ALL');
  }, [selectedBranch]);

  const fetchDevices = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    try {
      const [res, bridgesRes, codesRes, relRes] = await Promise.all([
        biometricService.getDevices({ branchId: branchFilter }),
        biometricService.listBridges().catch(() => ({ bridges: [] })),
        biometricService.listPairingCodes().catch(() => ({ pairingCodes: [] })),
        biometricService.getGymOsConnectRelease().catch(() => ({ release: null })),
      ]);
      if (seq !== fetchSeqRef.current) return;
      setSummary(res.summary || { totalDevices: 0, online: 0, offline: 0, syncing: 0, attendanceToday: 0 });
      setBridgeState(res.bridge || null);
      setDevices(res.devices || []);
      setBridges(bridgesRes.bridges || []);
      setPairingCodes(codesRes.pairingCodes || []);
      setReleaseInfo(relRes.release || null);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      showToast('error', err.message || 'Failed to load biometric devices');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [branchFilter]);

  const fetchAttendance = useCallback(async () => {
    setAttLoading(true);
    try {
      const res = await biometricService.getAttendance({
        branchId: branchFilter,
        date: attDate,
        deviceId: attDeviceId,
        verificationMethod: attVerification,
        membershipStatus: attMembershipStatus,
        attendanceStatus: attStatus,
        search: attSearch,
        page: attPage,
        limit: 20,
      });
      setAttRecords(res.records || []);
      setAttTotalPages(res.totalPages || 1);
      setAttTotal(res.total || 0);
    } catch (err) {
      showToast('error', err.message || 'Failed to load biometric attendance');
    } finally {
      setAttLoading(false);
    }
  }, [branchFilter, attDate, attDeviceId, attVerification, attMembershipStatus, attStatus, attSearch, attPage]);

  useEffect(() => {
    fetchDevices();
  }, [fetchDevices]);

  useEffect(() => {
    if (activeTab === 'attendance') {
      fetchAttendance();
    }
  }, [activeTab, fetchAttendance]);

  const fetchClientsForSelector = useCallback(async (searchTerm = clientSearch) => {
    try {
      const res = await adminService.getClients({
        search: searchTerm,
        branchId: branchFilter,
        limit: 100,
      });
      setClientsList(res.clients || []);
    } catch (err) {
      showToast('error', err.message || 'Failed to load members');
    }
  }, [branchFilter, clientSearch]);

  const fetchEnrollmentsData = useCallback(async () => {
    setEnrLoading(true);
    try {
      const [ovRes, listRes] = await Promise.all([
        biometricService.getEnrollmentOverview({ branchId: branchFilter }),
        biometricService.listEnrollments({
          branchId: branchFilter,
          status: enrStatusFilter,
          search: enrSearch,
          page: enrPage,
          limit: 20,
        }),
      ]);
      setEnrOverview(ovRes.overview || null);
      setEnrollments(listRes.enrollments || []);
      setEnrTotalPages(listRes.totalPages || 1);
      setEnrTotal(listRes.total || 0);
    } catch (err) {
      showToast('error', err.message || 'Failed to load enrollment data');
    } finally {
      setEnrLoading(false);
    }
  }, [branchFilter, enrStatusFilter, enrSearch, enrPage]);

  const handleOpenEnrollmentDetail = async (id) => {
    setEnrDetailLoading(true);
    try {
      const res = await biometricService.getEnrollmentDetails(id);
      setSelectedEnrollmentDetail(res);
    } catch (err) {
      showToast('error', err.message || 'Failed to load enrollment details');
    } finally {
      setEnrDetailLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'enrollments') {
      fetchEnrollmentsData();
    }
  }, [activeTab, fetchEnrollmentsData]);

  useEffect(() => {
    if (activeTab === 'enrollments') {
      fetchClientsForSelector(clientSearch);
    }
  }, [activeTab, fetchClientsForSelector, clientSearch]);

  // Visibility-aware polling (every 10 seconds when tab is visible, paused on interactive management tabs)
  useEffect(() => {
    if (!autoRefresh) return undefined;
    if (activeTab === 'device-users' || activeTab === 'failed-deletions') return undefined;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchDevices();
      if (activeTab === 'attendance') fetchAttendance();
    }, 10000);
    return () => clearInterval(timer);
  }, [autoRefresh, activeTab, fetchDevices, fetchAttendance]);

  const fetchDeviceMappings = useCallback(async (id, opts = {}) => {
    if (!id) return;
    setMappingsLoading(true);
    try {
      const res = await biometricService.getDeviceMappings(id, {
        search: opts.search !== undefined ? opts.search : mapSearch,
        mappingStatus: opts.mappingStatus !== undefined ? opts.mappingStatus : mapStatusFilter,
        syncStatus: opts.syncStatus !== undefined ? opts.syncStatus : mapSyncFilter,
        page: opts.page !== undefined ? opts.page : mapPage,
        limit: 15,
      });
      setMappingsData({
        items: res.items || [],
        pagination: res.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 },
      });
    } catch (err) {
      showToast('error', err.message || 'Failed to load user mappings');
    } finally {
      setMappingsLoading(false);
    }
  }, [mapSearch, mapStatusFilter, mapSyncFilter, mapPage]);

  const fetchDeviceLogs = useCallback(async (id, opts = {}) => {
    if (!id) return;
    setLogsLoading(true);
    try {
      const res = await biometricService.getDeviceLogs(id, {
        category: opts.category !== undefined ? opts.category : logsCategory,
        page: opts.page !== undefined ? opts.page : logsPage,
        limit: 20,
      });
      setLogsData({
        items: res.items || [],
        pagination: res.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 },
      });
    } catch (err) {
      showToast('error', err.message || 'Failed to load connection logs');
    } finally {
      setLogsLoading(false);
    }
  }, [logsCategory, logsPage]);

  const openDeviceDetail = async (id) => {
    setSelectedDeviceId(id);
    setDetailLoading(true);
    setDetailTab('overview');
    setShowDoorAccessAdvanced(false);
    setMapSearch('');
    setMapStatusFilter('ALL');
    setMapSyncFilter('ALL');
    setMapPage(1);
    setLogsCategory('ALL');
    setLogsPage(1);
    try {
      const [detailRes, clientsRes, syncRes, healthRes] = await Promise.all([
        biometricService.getDeviceDetails(id),
        adminService.getClients({ limit: 100 }).catch(() => ({ clients: [] })),
        biometricService.getDeviceAccessSyncStatus(id).catch(() => null),
        biometricService.getDeviceHealth(id).catch(() => null),
      ]);
      setDeviceDetail(detailRes);
      setClientsList(clientsRes.clients || []);
      setAccessSyncStatus(syncRes);
      setDeviceHealth(healthRes);
    } catch (err) {
      setSelectedDeviceId(null);
      showToast('error', err.message || 'Failed to load device details');
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (selectedDeviceId && detailTab === 'mappings') {
      fetchDeviceMappings(selectedDeviceId);
    }
  }, [selectedDeviceId, detailTab, mapSearch, mapStatusFilter, mapSyncFilter, mapPage, fetchDeviceMappings]);

  useEffect(() => {
    if (selectedDeviceId && detailTab === 'logs') {
      fetchDeviceLogs(selectedDeviceId);
    }
  }, [selectedDeviceId, detailTab, logsCategory, logsPage, fetchDeviceLogs]);

  const handleReconcileMappings = async () => {
    if (!selectedDeviceId || reconcilingMappings) return;
    setReconcilingMappings(true);
    try {
      const res = await biometricService.reconcileDeviceMappings(selectedDeviceId);
      showToast('success', res.message || 'Mappings reconciled.');
      await fetchDeviceMappings(selectedDeviceId, { page: 1 });
      openDeviceDetail(selectedDeviceId);
    } catch (err) {
      showToast('error', err.message || 'Failed to reconcile mappings.');
    } finally {
      setReconcilingMappings(false);
    }
  };

  const handleRetryMappingSync = async (enrollmentId) => {
    if (!enrollmentId) return;
    try {
      await biometricService.retryEnrollmentSync(enrollmentId);
      showToast('success', 'Synchronization retry queued.');
      if (selectedDeviceId) fetchDeviceMappings(selectedDeviceId);
    } catch (err) {
      showToast('error', err.message || 'Failed to retry synchronization.');
    }
  };

  const openAddModal = () => {
    setIsSetupWizardOpen(true);
  };

  const openEditModal = (d) => {
    setEditingDevice(d);
    setDeviceModalError(null);
    setShowAdvancedForm(false);
    setDeviceForm({
      branchId: d.branchId?._id || d.branchId || '',
      deviceName: d.deviceName || '',
      devicePurpose: d.devicePurpose || 'CHECK_IN',
      manufacturer: d.manufacturer || '',
      model: d.model || '',
      serialNumber: d.serialNumber || '',
      deviceId: d.deviceId || '',
      macAddress: d.macAddress || '',
      localIp: d.configuredIp !== undefined ? d.configuredIp : (d.localIp || ''),
      tcpPort: d.tcpPort || 4370,
      communicationProtocol: d.communicationProtocol || 'ADMS',
      admsServerAddress: d.admsServerAddress || '',
      admsServerPort: d.admsServerPort || 8081,
      firmwareVersion: d.firmwareVersion || '',
      userCapacity: d.userCapacity || 1000,
      fingerprintCapacity: d.fingerprintCapacity || 5000,
      faceCapacity: d.faceCapacity || 1500,
    });
    setIsDeviceModalOpen(true);
  };

  const openReplaceDialog = async (d) => {
    if (!d?._id || replacingDevice) return;
    setOpenActionMenuId(null);
    setReplaceModalDevice(d);
    setReplaceConfirmed(false);
    setReplaceError(null);
    setReplaceForm({
      newSerialNumber: '',
      localIp: d.configuredIp || d.localIp || '',
      deviceName: d.deviceName || '',
      manufacturer: d.manufacturer || 'eSSL',
      model: d.model || 'X2008',
      replacementReason: '',
    });
    setReplacePreview({
      deviceId: d._id,
      deviceName: d.deviceName,
      serialNumber: d.serialNumber,
      manufacturer: d.manufacturer,
      model: d.model,
      branchName: d.branchId?.name || d.branchId?.city || 'Branch',
      configuredIp: d.configuredIp || d.localIp || '',
      detectedIp: d.detectedIp || d.lastKnownNetworkAddress || '',
      associatedMembersCount: d.mappedMembersCount || d.userCount || 0,
      pendingSyncCount: (d.pendingCommandCount || 0) + (d.pendingSyncJobsCount || 0),
    });
    setReplacePreviewLoading(true);
    try {
      const res = await biometricService.getDeviceReplacePreview(d._id);
      if (res?.preview) setReplacePreview(res.preview);
    } catch {
      // Fallback to card snapshot
    } finally {
      setReplacePreviewLoading(false);
    }
  };

  const handleConfirmReplaceDevice = async (e) => {
    e.preventDefault();
    if (!replaceModalDevice?._id || !replaceConfirmed || replacingDevice) return;
    setReplaceError(null);
    const cleanSn = String(replaceForm.newSerialNumber || '').trim().toUpperCase();
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(cleanSn)) {
      setReplaceError('Enter a valid replacement serial number (3–40 alphanumeric, dash, or underscore characters).');
      return;
    }
    setReplacingDevice(true);
    try {
      const res = await biometricService.replaceDevice(replaceModalDevice._id, {
        newSerialNumber: cleanSn,
        localIp: replaceForm.localIp.trim(),
        deviceName: replaceForm.deviceName.trim(),
        manufacturer: replaceForm.manufacturer.trim(),
        model: replaceForm.model.trim(),
        replacementReason: replaceForm.replacementReason.trim(),
      });
      setReplaceModalDevice(null);
      setReplacePreview(null);
      setReplaceConfirmed(false);
      showToast(
        'success',
        res?.message || `Device replaced with ${cleanSn}. Physical biometric enrollment on the new unit may be required.`
      );
      await fetchDevices();
      if (selectedDeviceId === replaceModalDevice._id && res?.device?._id) {
        openDeviceDetail(res.device._id);
      }
    } catch (err) {
      setReplaceError(err.message || 'Failed to replace biometric device.');
    } finally {
      setReplacingDevice(false);
    }
  };

  const validateDeviceFormInputs = () => {
    const ip = String(deviceForm.localIp || '').trim();
    if (ip && !/^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && !ip.includes(':')) {
      return 'Please enter a valid IPv4 or IPv6 local device IP address.';
    }
    const tcp = Number(deviceForm.tcpPort);
    if (!Number.isInteger(tcp) || tcp < 1 || tcp > 65535) {
      return 'TCP communication port must be between 1 and 65535.';
    }
    const adms = Number(deviceForm.admsServerPort);
    if (!Number.isInteger(adms) || adms < 1 || adms > 65535) {
      return 'ADMS port must be between 1 and 65535.';
    }
    const mac = String(deviceForm.macAddress || '').trim();
    if (mac && !/^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/.test(mac)) {
      return 'MAC address must follow XX:XX:XX:XX:XX:XX format.';
    }
    return null;
  };

  const executeSaveDevice = async () => {
    setDeviceModalError(null);
    const validationErr = validateDeviceFormInputs();
    if (validationErr) {
      setDeviceModalError(validationErr);
      return;
    }
    setSavingDevice(true);
    try {
      if (editingDevice) {
        const { serialNumber: _ignoreSn, ...updatePayload } = deviceForm;
        await biometricService.updateDevice(editingDevice._id, updatePayload);
        showToast('success', 'Device configuration updated.');
      } else {
        await biometricService.registerDevice(deviceForm);
        showToast('success', 'Biometric device registered.');
      }
      setIsDeviceModalOpen(false);
      await fetchDevices();
      if (selectedDeviceId && editingDevice?._id === selectedDeviceId) {
        openDeviceDetail(selectedDeviceId);
      }
    } catch (err) {
      setDeviceModalError(err.message || 'Failed to save device');
    } finally {
      setSavingDevice(false);
    }
  };

  const handleSaveDevice = async (e) => {
    e.preventDefault();
    if (editingDevice) {
      const oldPurpose = editingDevice.devicePurpose || 'CHECK_IN';
      const newPurpose = deviceForm.devicePurpose || 'CHECK_IN';
      if (oldPurpose !== newPurpose) {
        setConfirmDialog({
          title: 'Confirm Device Purpose Change',
          description: `Change ${editingDevice.deviceName} purpose from ${oldPurpose === 'CHECK_OUT' ? 'Check-out' : 'Check-in'} to ${newPurpose === 'CHECK_OUT' ? 'Check-out' : 'Check-in'}? Existing historical attendance records will remain unchanged, and all future scans from this device will be recorded as ${newPurpose}.`,
          confirmLabel: 'Change Purpose',
          onConfirm: () => {
            setConfirmDialog(null);
            executeSaveDevice();
          },
        });
        return;
      }
    }
    await executeSaveDevice();
  };

  const handleTestConnection = async (id) => {
    try {
      const res = await biometricService.testConnection(id);
      showToast(res.reachable ? 'success' : 'error', res.message);
      await fetchDevices();
      if (selectedDeviceId === id) openDeviceDetail(id);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleSyncDevice = async (id) => {
    try {
      const res = await biometricService.syncDevice(id);
      showToast(res.synced ? 'success' : 'error', res.message);
      await fetchDevices();
      if (selectedDeviceId === id) openDeviceDetail(id);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleReconcileAccessSync = async (id) => {
    setReconcilingAccess(true);
    try {
      const res = await biometricService.reconcileDeviceAccess(id);
      showToast('success', res.message || 'Access reconciliation completed.');
      if (selectedDeviceId === id) {
        const syncRes = await biometricService.getDeviceAccessSyncStatus(id).catch(() => null);
        setAccessSyncStatus(syncRes);
      }
    } catch (err) {
      showToast('error', err.message || 'Failed to reconcile access permissions.');
    } finally {
      setReconcilingAccess(false);
    }
  };

  const handleToggleAccessControlSync = async (device) => {
    try {
      const next = !Boolean(device.accessControlSyncEnabled);
      await biometricService.updateDevice(device._id, { accessControlSyncEnabled: next });
      showToast(
        'success',
        next ? 'Automatic ADMS access sync enabled for this device.' : 'Automatic ADMS access sync disabled.'
      );
      await fetchDevices();
      if (selectedDeviceId === device._id) openDeviceDetail(device._id);
    } catch (err) {
      showToast('error', err.message || 'Failed to update access sync setting.');
    }
  };

  const requestToggleDevice = (d) => {
    const nextActive = !d.isActive;
    setConfirmDialog({
      title: nextActive ? 'Reconnect Biometric Device' : 'Disconnect Biometric Device',
      description: nextActive
        ? `Reconnect ${d.deviceName} (${d.serialNumber}) to accept ADMS attendance pushes?`
        : `Disconnect ${d.deviceName} (${d.serialNumber}) temporarily? Its registration and configuration will remain intact, and incoming attendance events will be paused until reconnected.`,
      confirmLabel: nextActive ? 'Reconnect Device' : 'Disconnect Device',
      onConfirm: async () => {
        try {
          await biometricService.toggleDevice(d._id, nextActive);
          setConfirmDialog(null);
          showToast('success', `Device ${nextActive ? 'reconnected' : 'disconnected'}.`);
          await fetchDevices();
          if (selectedDeviceId === d._id) openDeviceDetail(d._id);
        } catch (err) {
          setConfirmDialog(null);
          showToast('error', err.message);
        }
      },
    });
  };

  const openDeleteDialog = async (d) => {
    if (!d?._id || deletingDevice) return;
    setOpenActionMenuId(null);
    setDeleteModalDevice(d);
    setDeleteConfirmed(false);
    setDeletePreview({
      deviceId: d._id,
      deviceName: d.deviceName,
      serialNumber: d.serialNumber,
      branchName: d.branchId?.name || 'Branch',
      ipAddress: d.localIp || d.lastKnownNetworkAddress || '',
      connectionStatus: d.effectiveStatus || d.status || 'OFFLINE',
      associatedMembersCount: d.mappedUsersCount || d.userCount || 0,
      pendingSyncCount: (d.pendingCommandsCount || 0) + (d.pendingSyncJobsCount || 0),
    });
    setDeletePreviewLoading(true);
    try {
      const res = await biometricService.getDeviceDeletePreview(d._id);
      if (res?.preview) {
        setDeletePreview(res.preview);
      }
    } catch {
      // Fall back to card snapshot if preview request fails
    } finally {
      setDeletePreviewLoading(false);
    }
  };

  const handleConfirmDeleteDevice = async () => {
    if (!deleteModalDevice?._id || !deleteConfirmed || deletingDevice) return;
    setDeletingDevice(true);
    const targetId = deleteModalDevice._id;
    const targetName = deleteModalDevice.deviceName;
    try {
      const res = await biometricService.deleteDevice(targetId);
      setDeleteModalDevice(null);
      setDeletePreview(null);
      setDeleteConfirmed(false);
      if (selectedDeviceId === targetId) {
        setSelectedDeviceId(null);
        setDeviceDetail(null);
      }
      showToast('success', res?.message || `${targetName} deleted from GymOS.`);
      await fetchDevices();
    } catch (err) {
      showToast('error', err.message || 'Failed to delete biometric device.');
      if (/not found|already deleted/i.test(err.message || '')) {
        setDeleteModalDevice(null);
        setDeletePreview(null);
        await fetchDevices();
      }
    } finally {
      setDeletingDevice(false);
    }
  };

  const handleMapUser = async (e) => {
    e.preventDefault();
    if (!selectedDeviceId || !mapBioId || !mapClientProfileId) return;
    setMappingBusy(true);
    try {
      await biometricService.mapUser({
        deviceId: selectedDeviceId,
        biometricUserId: mapBioId,
        clientProfileId: mapClientProfileId,
      });
      setMapBioId('');
      setMapClientProfileId('');
      showToast('success', 'Biometric user mapped to member.');
      openDeviceDetail(selectedDeviceId);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setMappingBusy(false);
    }
  };

  const requestUnmapUser = (mapping) => {
    setConfirmDialog({
      title: 'Unmap Biometric User',
      description: `Remove mapping for Biometric ID ${mapping.biometricUserId}? Future punches for this ID will appear as UNMAPPED until re-mapped.`,
      confirmLabel: 'Unmap User',
      onConfirm: async () => {
        try {
          await biometricService.unmapUser(mapping._id);
          setConfirmDialog(null);
          showToast('success', 'Mapping removed.');
          if (selectedDeviceId) openDeviceDetail(selectedDeviceId);
        } catch (err) {
          setConfirmDialog(null);
          showToast('error', err.message);
        }
      },
    });
  };

  const handleManualEnroll = async (e) => {
    e.preventDefault();
    if (!manualForm.clientProfileId || !manualForm.deviceId) {
      showToast('error', 'Please select both a member and a biometric device.');
      return;
    }
    setManualBusy(true);
    try {
      await biometricService.completeManualEnrollment(manualForm);
      showToast('success', 'Manual physical enrollment confirmed and mapped.');
      setManualForm({ clientProfileId: '', deviceId: manualForm.deviceId, biometricUserId: '', captureType: 'FACE', verifiedByDevice: false });
      fetchEnrollmentsData();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setManualBusy(false);
    }
  };

  const handleRemoteEnroll = async () => {
    if (!manualForm.clientProfileId || !manualForm.deviceId) {
      showToast('error', 'Please select both a member and a biometric device.');
      return;
    }
    setManualBusy(true);
    try {
      await biometricService.initiateRemoteEnrollment(manualForm);
      showToast('success', 'Remote enrollment initiated. Waiting for physical device capture.');
      fetchEnrollmentsData();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setManualBusy(false);
    }
  };

  const handleApproveEnrollment = async (enr) => {
    try {
      await biometricService.approveEnrollment(enr._id, {});
      showToast('success', 'Enrollment approved and queued for physical X2008 capture.');
      fetchEnrollmentsData();
      if (selectedEnrollmentDetail?._id === enr._id) setSelectedEnrollmentDetail(null);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleRejectEnrollment = async (enr) => {
    const reason = window.prompt('Enter rejection reason (member will be notified to retake):', 'Lighting or face alignment unclear');
    if (!reason) return;
    try {
      await biometricService.rejectEnrollment(enr._id, reason);
      showToast('success', 'Enrollment request rejected.');
      fetchEnrollmentsData();
      if (selectedEnrollmentDetail?._id === enr._id) setSelectedEnrollmentDetail(null);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleRetryEnrollmentSync = async (enr) => {
    try {
      const res = await biometricService.retryEnrollmentSync(enr._id);
      const jobStatus = res.job?.status;
      if (jobStatus === 'VERIFIED' || jobStatus === 'ACKNOWLEDGED') {
        showToast('success', 'Device user verified and ready for physical face capture.');
      } else {
        showToast('error', res.job?.failureReason || 'Device user sync failed.');
      }
      fetchEnrollmentsData();
      if (selectedEnrollmentDetail?.enrollment?._id === enr._id) {
        handleOpenEnrollmentDetail(enr._id);
      }
    } catch (err) {
      showToast('error', err.message || 'Retry sync failed');
    }
  };

  const fetchDeviceCommands = useCallback(async (id) => {
    if (!id) return;
    setCommandsLoading(true);
    try {
      const res = await biometricService.getDeviceCommands(id);
      setDeviceCommandsData({ counts: res.counts || { pending: 0, sent: 0, completed: 0, failed: 0 }, commands: res.commands || [] });
    } catch (err) {
      showToast('error', err.message || 'Failed to load device commands');
    } finally {
      setCommandsLoading(false);
    }
  }, []);

  const handleQueueCommand = async (commandType) => {
    if (!selectedDeviceId) return;
    setQueueCmdBusy(true);
    try {
      await biometricService.queueDeviceCommand(selectedDeviceId, { commandType });
      showToast('success', `Queued read-only command ${commandType}.`);
      fetchDeviceCommands(selectedDeviceId);
    } catch (err) {
      showToast('error', err.message || 'Failed to queue command');
    } finally {
      setQueueCmdBusy(false);
    }
  };

  const handleReconcileQueue = async () => {
    if (!selectedDeviceId) return;
    setQueueCmdBusy(true);
    try {
      const res = await biometricService.reconcileDeviceQueue(selectedDeviceId);
      showToast('success', res.message || 'Command queue reconciled.');
      fetchDeviceCommands(selectedDeviceId);
      fetchDeviceDetail(selectedDeviceId);
      fetchDevices();
    } catch (err) {
      showToast('error', err.message || 'Failed to reconcile command queue');
    } finally {
      setQueueCmdBusy(false);
    }
  };

  const handleCancelCommand = async (cmdId) => {
    try {
      await biometricService.cancelDeviceCommand(cmdId);
      showToast('success', 'Command cancelled.');
      if (selectedDeviceId) fetchDeviceCommands(selectedDeviceId);
    } catch (err) {
      showToast('error', err.message || 'Failed to cancel command');
    }
  };

  const loadMigrationPreview = useCallback(async (targetDeviceId = migDeviceId, filterVal = migFilter, searchVal = migSearch) => {
    if (!targetDeviceId) {
      setMigPreview(null);
      return;
    }
    setMigBusy(true);
    try {
      const res = await biometricService.getMigrationPreview({
        deviceId: targetDeviceId,
        filter: filterVal,
        search: searchVal,
      });
      setMigPreview(res);
      setMigAssignMap((prev) => {
        const next = { ...prev };
        for (const u of res.users || []) {
          if (u.mappingStatus === 'UNMAPPED' && !next[u.biometricUserId] && u.suggestedClient?.clientProfileId) {
            next[u.biometricUserId] = u.suggestedClient.clientProfileId;
          }
        }
        return next;
      });
    } catch (err) {
      showToast('error', err.message || 'Failed to load discovered device users');
    } finally {
      setMigBusy(false);
    }
  }, [migDeviceId, migFilter, migSearch]);

  const defaultMigDeviceId = devices[0]?._id || '';
  useEffect(() => {
    if (activeTab === 'enrollments' && enrollmentSubTab === 'migration') {
      const targetId = migDeviceId || defaultMigDeviceId;
      if (!migDeviceId && targetId) setMigDeviceId(targetId);
      if (targetId) loadMigrationPreview(targetId, migFilter, migSearch);
    }
  }, [activeTab, enrollmentSubTab, migDeviceId, migFilter, migSearch, defaultMigDeviceId, loadMigrationPreview]);

  const handleMapMigrationRow = async (bioId) => {
    const clientProfileId = migAssignMap[bioId];
    if (!clientProfileId || !migDeviceId) {
      showToast('error', 'Select a matching member before mapping.');
      return;
    }
    try {
      await biometricService.mapUser({ deviceId: migDeviceId, biometricUserId: bioId, clientProfileId });
      showToast('success', `Mapped Biometric ID ${bioId}.`);
      await loadMigrationPreview(migDeviceId, migFilter, migSearch);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleBulkMapMigration = async (dryRun = false) => {
    if (!migDeviceId) return;
    const selectedMappings = Object.entries(migSelectedPins)
      .filter(([, checked]) => checked)
      .map(([bioId]) => ({
        biometricUserId: bioId,
        clientProfileId: migAssignMap[bioId] || '',
      }))
      .filter((m) => m.clientProfileId);

    if (selectedMappings.length === 0) {
      showToast('error', 'Select at least one unmapped user with a chosen member.');
      return;
    }

    setMigBusy(true);
    try {
      const res = await biometricService.bulkMapMigration({
        deviceId: migDeviceId,
        mappings: selectedMappings,
        dryRun,
      });
      setMigBulkReport(res);
      showToast(
        res.failedCount === 0 ? 'success' : 'error',
        dryRun
          ? `Dry run complete: ${res.succeededCount} valid, ${res.failedCount} conflict(s).`
          : `Bulk mapping complete: ${res.succeededCount} mapped, ${res.failedCount} failed.`
      );
      if (!dryRun) {
        setMigSelectedPins({});
        await loadMigrationPreview(migDeviceId, migFilter, migSearch);
      }
    } catch (err) {
      showToast('error', err.message || 'Bulk mapping failed');
    } finally {
      setMigBusy(false);
    }
  };

  const hasActiveConnect = bridges.some((b) => b.status === 'ACTIVE');

  return (
    <div className="space-y-5 min-w-0">
      {/* 1. Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">Biometric Devices</h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">
            Manage biometric devices, member enrollment, attendance and physical access control across your gym branches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            title={autoRefresh ? 'Pause automatic refresh' : 'Resume automatic refresh'}
            className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
          >
            <span
              className={`w-2 h-2 rounded-full ${autoRefresh ? 'bg-emerald-400' : 'bg-[#6B7280]'}`}
              aria-hidden="true"
            />
            <span>{autoRefresh ? 'Auto-refresh · 10s' : 'Refresh paused'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setWizardDraftDevice(null);
              setIsSetupWizardOpen(true);
            }}
            className="min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[var(--accent-primary)]" />
            <span>Setup Guide</span>
          </button>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate(`/admin/attendance${branchFilter && branchFilter !== 'ALL' ? `?branchId=${encodeURIComponent(branchFilter)}` : ''}`)}
              className="min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
            >
              <span>View Attendance</span>
            </button>
          )}

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/admin/migration?scenario=DEVICE_ONLY')}
              className="min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Import existing biometric users</span>
            </button>
          )}

          <button
            type="button"
            onClick={openAddModal}
            className="min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Device</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-lg p-3.5 flex items-center justify-between gap-3 text-xs border ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
              : 'bg-[var(--accent-soft)] border-[var(--accent-primary)]/40 text-[#FF6A5E]'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. Dedicated GymOS Connect Hub */}
      <GymOsConnectHub
        branches={branches}
        selectedBranch={branchFilter}
        bridges={bridges}
        pairingCodes={pairingCodes}
        bridgeState={bridgeState}
        releaseInfo={releaseInfo}
        summary={summary}
        devices={devices}
        onOpenSetupWizard={() => setIsSetupWizardOpen(true)}
        onOpenDiagnostics={() => setActiveTab('diagnostics')}
        onRefresh={fetchDevices}
        showToast={showToast}
      />

      {/* 3. Compact Device & Attendance Statistics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total Devices', value: summary.totalDevices ?? 0, tone: 'text-[var(--text-primary)]' },
          { label: 'Online Devices', value: summary.online ?? 0, tone: 'text-emerald-400' },
          { label: 'Offline Devices', value: summary.offline ?? 0, tone: 'text-[#FF6A5E]' },
          { label: "Today's Biometric Scans", value: summary.attendanceToday ?? 0, tone: 'text-[var(--text-primary)]' },
        ].map((k, idx) => (
          <div key={idx} className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-3.5">
            <span className="text-xs text-[var(--text-muted)] block">{k.label}</span>
            <span className={`text-xl font-semibold tabular-nums mt-1 block ${k.tone}`}>{k.value}</span>
          </div>
        ))}
      </div>

      {/* 4. Simplified 3-Tab Navigation */}
      <div className="border-b border-[var(--border-primary)] overflow-x-auto">
        <nav aria-label="Biometric sections" className="flex items-center gap-1 min-w-max">
          {[
            { key: 'devices', label: `Devices (${devices.length})` },
            { key: 'users-enrollment', label: 'Users & Enrollment' },
            { key: 'diagnostics', label: failedDeletions?.length > 0 ? `Diagnostics (${failedDeletions.length})` : 'Diagnostics' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              aria-current={primaryTab === t.key ? 'page' : undefined}
              className={`min-h-[42px] px-4 py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                primaryTab === t.key
                  ? 'border-[#D62E1F] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Sub-navigation inside Users & Enrollment */}
      {primaryTab === 'users-enrollment' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-1 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('users-enrollment', 'requests')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                usersSection === 'enrollments'
                  ? 'bg-[var(--accent-solid)] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Enrollments &amp; Mappings
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('users-enrollment', 'device-users')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                usersSection === 'device-users'
                  ? 'bg-[var(--accent-solid)] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Physical Device Users
            </button>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Access groups &amp; time zones sync automatically in the background based on membership status.
          </p>
        </div>
      )}

      {/* Sub-navigation inside Diagnostics */}
      {primaryTab === 'diagnostics' && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-1 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('diagnostics', 'health')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                diagSection === 'health'
                  ? 'bg-[var(--accent-solid)] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Health &amp; Bridge
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('diagnostics', 'failed-deletions')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                diagSection === 'failed-deletions'
                  ? 'bg-[var(--accent-solid)] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Failed Deletions{failedDeletions?.length > 0 ? ` (${failedDeletions.length})` : ''}
            </button>
          </div>
        </div>
      )}

      {/* ── DEVICE USERS TAB (Live Inventory, Reconciliation & Direct Deletion) ── */}
      {activeTab === 'device-users' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Physical Device User Inventory &amp; Orphaned User Recovery</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Retrieve registered users directly from a biometric machine, reconcile against GymOS records, and safely delete orphaned users without requiring an existing employee record.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={devUsersDeviceId || devices[0]?._id || ''}
                  onChange={(e) => {
                    setDevUsersDeviceId(e.target.value);
                    setDevUsersPage(1);
                    setSelectedDevicePins([]);
                  }}
                  className="bg-[var(--bg-elevated)] border border-[var(--border-primary)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {devices.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.deviceName} ({d.serialNumber || d.model})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={devUsersFetching || !(devUsersDeviceId || devices[0]?._id)}
                  onClick={async () => {
                    const targetId = devUsersDeviceId || devices[0]?._id;
                    if (!targetId) return;
                    setDevUsersFetching(true);
                    try {
                      const res = await biometricService.fetchDeviceUsersFromDevice(targetId);
                      showToast('success', res.message || (res.queued ? 'Queued fresh user inventory fetch from device.' : 'Device does not support remote user enumeration.'));
                      await loadDeviceUsers(targetId);
                    } catch (err) {
                      showToast('error', err.message || 'Failed to request device user inventory.');
                    } finally {
                      setDevUsersFetching(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent-solid)] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {devUsersFetching ? 'Requesting...' : 'Fetch Users From Device'}
                </button>
                <button
                  type="button"
                  disabled={devUsersLoading}
                  onClick={() => loadDeviceUsers()}
                  className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                >
                  {devUsersLoading ? 'Refreshing...' : 'Refresh Inventory'}
                </button>
              </div>
            </div>

            {devUsersData?.device && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#24242C] text-[11px] text-[var(--text-muted)]">
                <div className="flex flex-wrap items-center gap-3">
                  <span>SN: <strong className="text-[var(--text-primary)]">{devUsersData.device.serialNumber || '—'}</strong></span>
                  <span>Status: <strong className="text-[var(--text-primary)]">{devUsersData.device.connectivity?.connectivityState || 'UNKNOWN'}</strong></span>
                  <span>
                    Last Inventory Retrieval:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {devUsersData.device.lastInventoryFetchedAt
                        ? new Date(devUsersData.device.lastInventoryFetchedAt).toLocaleString('en-IN')
                        : 'Not yet retrieved from terminal'}
                    </strong>
                  </span>
                  {devUsersData.device.pendingQuery && (
                    <span className="text-amber-400">Query queued (CMD {devUsersData.device.pendingQueryCommandId}) — awaiting device response</span>
                  )}
                </div>
                {!devUsersData.device.supportsUserEnumeration && (
                  <span className="text-amber-400">Remote user enumeration unsupported on this model — delete manually on terminal.</span>
                )}
              </div>
            )}
          </div>

          {devUsersData?.counts && (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
              {[
                { key: 'ALL', label: 'Total on Device', val: devUsersData.counts.TOTAL || 0 },
                { key: 'DELETED_ACCOUNT', label: 'Deleted Account (Orphaned)', val: devUsersData.counts.DELETED_ACCOUNT || 0 },
                { key: 'UNLINKED_DEVICE_USER', label: 'Unlinked User', val: devUsersData.counts.UNLINKED_DEVICE_USER || 0 },
                { key: 'LINKED_MEMBER', label: 'Linked Member', val: devUsersData.counts.LINKED_MEMBER || 0 },
                { key: 'LINKED_EMPLOYEE', label: 'Linked Employee', val: devUsersData.counts.LINKED_EMPLOYEE || 0 },
                { key: 'PROTECTED_ADMIN', label: 'Protected Admin', val: devUsersData.counts.PROTECTED_ADMIN || 0 },
              ].map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => { setDevUsersStatus(c.key); setDevUsersPage(1); }}
                  className={`text-left p-3 rounded-xl border cursor-pointer ${
                    devUsersStatus === c.key
                      ? 'bg-[var(--bg-elevated)] border-[#D62E1F]'
                      : 'bg-[var(--bg-card)] border-[var(--border-primary)]'
                  }`}
                >
                  <span className="text-[11px] text-[var(--text-muted)] block">{c.label}</span>
                  <span className="text-base font-semibold text-[var(--text-primary)] mt-0.5 block">{c.val}</span>
                </button>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={devUsersSearch}
                onChange={(e) => { setDevUsersSearch(e.target.value); setDevUsersPage(1); }}
                placeholder="Search by name or PIN..."
                className="bg-[var(--bg-elevated)] border border-[var(--border-primary)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)] min-w-[200px]"
              />
              <select
                value={devUsersStatus}
                onChange={(e) => { setDevUsersStatus(e.target.value); setDevUsersPage(1); }}
                className="bg-[var(--bg-elevated)] border border-[var(--border-primary)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="ALL">All Classifications</option>
                <option value="DELETED_ACCOUNT">Deleted Account (Orphaned)</option>
                <option value="UNLINKED_DEVICE_USER">Unlinked Device User</option>
                <option value="LINKED_MEMBER">Linked Member</option>
                <option value="LINKED_EMPLOYEE">Linked Employee</option>
                <option value="PIN_CONFLICT">PIN Conflict</option>
                <option value="PROTECTED_ADMIN">Protected Device Admin</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowUnlinkedDelete}
                  onChange={(e) => setAllowUnlinkedDelete(e.target.checked)}
                />
                <span>Allow deleting Unlinked Device Users</span>
              </label>
              <button
                type="button"
                disabled={deletingDevicePins || selectedDevicePins.length === 0}
                onClick={async () => {
                  const targetId = devUsersDeviceId || devices[0]?._id;
                  if (!targetId || selectedDevicePins.length === 0) return;
                  const selectedDetails = (devUsersData?.users || [])
                    .filter((u) => selectedDevicePins.includes(u.pin))
                    .map((u) => `${u.name} (PIN ${u.pin})`)
                    .join(', ');
                  if (!window.confirm(`Permanently queue physical deletion from device for: ${selectedDetails}?`)) {
                    return;
                  }
                  setDeletingDevicePins(true);
                  try {
                    const res = await biometricService.deletePhysicalDeviceUsers(targetId, {
                      pins: selectedDevicePins,
                      allowUnlinked: allowUnlinkedDelete,
                      confirmed: true,
                    });
                    showToast('success', res.message || `Queued deletion for ${res.queued || 0} user(s).`);
                    setSelectedDevicePins([]);
                    await loadDeviceUsers(targetId);
                  } catch (err) {
                    showToast('error', err.message || 'Failed to delete selected device users.');
                  } finally {
                    setDeletingDevicePins(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-solid)] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {deletingDevicePins ? 'Queuing Deletion...' : `Delete Selected (${selectedDevicePins.length})`}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="border-b border-[var(--border-primary)] text-[var(--text-muted)]">
                <tr>
                  <th className="py-2.5 px-3 w-8">
                    <input
                      type="checkbox"
                      checked={
                        (devUsersData?.users || []).some((u) => u.canSelectForDeletion) &&
                        selectedDevicePins.length === (devUsersData?.users || []).filter((u) => u.canSelectForDeletion).length
                      }
                      onChange={(e) => {
                        const eligible = (devUsersData?.users || []).filter((u) => u.canSelectForDeletion).map((u) => u.pin);
                        setSelectedDevicePins(e.target.checked ? eligible : []);
                      }}
                    />
                  </th>
                  <th className="py-2.5 px-3 font-medium">Device PIN</th>
                  <th className="py-2.5 px-3 font-medium">Registered Name</th>
                  <th className="py-2.5 px-3 font-medium">Privilege</th>
                  <th className="py-2.5 px-3 font-medium">Templates</th>
                  <th className="py-2.5 px-3 font-medium">Reconciliation Status</th>
                  <th className="py-2.5 px-3 font-medium">Evidence / Safety</th>
                  <th className="py-2.5 px-3 font-medium">Deletion Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#24242C]">
                {devUsersLoading && !devUsersData ? (
                  <tr><td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">Loading physical device users...</td></tr>
                ) : !(devUsersData?.users?.length) ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">
                      No device users found in inventory. Click &ldquo;Fetch Users From Device&rdquo; to retrieve the live user list from the machine.
                    </td>
                  </tr>
                ) : (
                  devUsersData.users.map((u) => (
                    <tr key={u.pin} className="hover:bg-[#1C1C22]">
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          disabled={!u.canSelectForDeletion || (u.requiresExplicitOverride && !allowUnlinkedDelete)}
                          checked={selectedDevicePins.includes(u.pin)}
                          onChange={(e) =>
                            setSelectedDevicePins((prev) =>
                              e.target.checked ? [...prev, u.pin] : prev.filter((p) => p !== u.pin)
                            )
                          }
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[var(--text-primary)] font-medium">{u.pin}</td>
                      <td className="py-2.5 px-3 text-[var(--text-primary)]">{u.name}</td>
                      <td className="py-2.5 px-3 text-[var(--text-muted)]">{Number(u.privilege) > 0 ? `Admin (${u.privilege})` : 'User (0)'}</td>
                      <td className="py-2.5 px-3 text-[var(--text-muted)]">
                        FP: {u.fingerprintStatus} · Face: {u.faceStatus}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[11px] font-medium text-[var(--text-primary)]">
                          {u.classification}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 max-w-xs text-[11px]">
                        {u.historicalEvidence ? (
                          <span className="text-amber-300">{u.historicalEvidence}</span>
                        ) : u.safetyWarning ? (
                          <span className="text-[var(--text-muted)]">{u.safetyWarning}</span>
                        ) : u.linkedEntity ? (
                          <span className="text-emerald-400">{u.linkedEntity.name}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-[var(--text-muted)]">
                        {u.deletionCommand ? `${u.deletionCommand.status}${u.deletionCommand.error ? ` (${u.deletionCommand.error})` : ''}` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {devUsersData?.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Page {devUsersData.page} of {devUsersData.totalPages} ({devUsersData.total} users)</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={devUsersPage <= 1}
                  onClick={() => setDevUsersPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={devUsersPage >= devUsersData.totalPages}
                  onClick={() => setDevUsersPage((p) => p + 1)}
                  className="px-3 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}

          {devUsersData?.historicalOrphanCandidates?.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2 text-xs">
              <div className="font-semibold text-amber-300">
                Historical Provisioned PINs Without Active Account ({devUsersData.historicalOrphanCandidates.length})
              </div>
              <p className="text-[#D0D3DC]">
                These PINs were provisioned to this device before deletion metadata tracking was added and have no active member/employee record. Click &ldquo;Fetch Users From Device&rdquo; to confirm physical presence or queue direct removal.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {devUsersData.historicalOrphanCandidates.slice(0, 20).map((c) => (
                  <button
                    key={c.pin}
                    type="button"
                    onClick={async () => {
                      const targetId = devUsersDeviceId || devices[0]?._id;
                      if (!window.confirm(`Queue standalone physical deletion for historical PIN ${c.pin} (${c.name})?`)) return;
                      try {
                        const res = await biometricService.deletePhysicalDeviceUsers(targetId, { pins: [c.pin], confirmed: true });
                        showToast('success', res.message || `Queued deletion for PIN ${c.pin}.`);
                        await loadDeviceUsers(targetId);
                      } catch (err) {
                        showToast('error', err.message || 'Failed to delete PIN.');
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] hover:border-[#D62E1F] cursor-pointer"
                  >
                    Delete PIN {c.pin} ({c.name})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── FAILED DELETIONS TAB ── */}
      {activeTab === 'failed-deletions' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Failed &amp; Incomplete Employee Biometric Deletions</h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Recover failed, expired, offline-queued, or orphaned employee biometric user deletions safely without affecting active members or employees.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={loadFailedDeletions}
                disabled={failedDelLoading}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              >
                {failedDelLoading ? 'Refreshing...' : 'Refresh'}
              </button>
              <button
                type="button"
                disabled={retryingFailedDel || selectedFailedDelIds.length === 0}
                onClick={async () => {
                  setRetryingFailedDel(true);
                  try {
                    const res = await biometricService.retryFailedEmployeeDeletions({ commandIds: selectedFailedDelIds });
                    showToast('success', `Queued ${res.queued || 0} deletion command(s), skipped ${res.skipped || 0}.`);
                    setSelectedFailedDelIds([]);
                    await loadFailedDeletions();
                  } catch (err) {
                    showToast('error', err.message || 'Failed to retry selected deletions.');
                  } finally {
                    setRetryingFailedDel(false);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              >
                Retry Selected ({selectedFailedDelIds.length})
              </button>
              <button
                type="button"
                disabled={retryingFailedDel || !failedDeletions.some((i) => i.eligibleForRetry)}
                onClick={async () => {
                  setRetryingFailedDel(true);
                  try {
                    const res = await biometricService.retryFailedEmployeeDeletions({ retryAllEligible: true });
                    showToast('success', `Queued ${res.queued || 0} eligible deletion command(s).`);
                    setSelectedFailedDelIds([]);
                    await loadFailedDeletions();
                  } catch (err) {
                    showToast('error', err.message || 'Failed to retry eligible deletions.');
                  } finally {
                    setRetryingFailedDel(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-solid)] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                Retry All Eligible Failed Deletions
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="border-b border-[var(--border-primary)] text-[var(--text-muted)]">
                <tr>
                  <th className="py-2.5 px-3 w-8">
                    <input
                      type="checkbox"
                      checked={failedDeletions.length > 0 && selectedFailedDelIds.length === failedDeletions.filter((i) => i.eligibleForRetry).length}
                      onChange={(e) =>
                        setSelectedFailedDelIds(
                          e.target.checked ? failedDeletions.filter((i) => i.eligibleForRetry).map((i) => i.id) : []
                        )
                      }
                    />
                  </th>
                  <th className="py-2.5 px-3 font-medium">Employee</th>
                  <th className="py-2.5 px-3 font-medium">Actual PIN</th>
                  <th className="py-2.5 px-3 font-medium">Device</th>
                  <th className="py-2.5 px-3 font-medium">Deletion Date</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium">Retries</th>
                  <th className="py-2.5 px-3 font-medium">Failure / Safety Reason</th>
                  <th className="py-2.5 px-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#24242C]">
                {failedDelLoading && failedDeletions.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-[var(--text-muted)]">Loading failed deletions...</td>
                  </tr>
                ) : failedDeletions.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-[var(--text-muted)]">No failed, incomplete, or orphaned employee biometric deletions found.</td>
                  </tr>
                ) : (
                  failedDeletions.map((item) => (
                    <tr key={item.id} className="hover:bg-[#1C1C22]">
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          disabled={!item.eligibleForRetry}
                          checked={selectedFailedDelIds.includes(item.id)}
                          onChange={(e) =>
                            setSelectedFailedDelIds((prev) =>
                              e.target.checked ? [...prev, item.id] : prev.filter((x) => x !== item.id)
                            )
                          }
                        />
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-primary)]">
                        <div className="font-medium">{item.employeeName}</div>
                        {item.employeeDeletedPermanently && (
                          <div className="text-[10px] text-[var(--text-muted)]">Permanently deleted profile</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[var(--text-primary)]">{item.actualPin}</td>
                      <td className="py-2.5 px-3 text-[#D0D3DC]">
                        <div>{item.deviceName}</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{item.deviceStatus}</div>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-muted)] whitespace-nowrap">
                        {item.deletionDate ? new Date(item.deletionDate).toLocaleDateString('en-IN') : '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[11px] font-medium text-[var(--text-primary)]">
                          {item.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#D0D3DC]">{item.retryCount}</td>
                      <td className="py-2.5 px-3 max-w-xs">
                        {!item.isSafeToDelete ? (
                          <span className="text-amber-400">{item.safetyReason}</span>
                        ) : (
                          <span className="text-[var(--text-muted)]">{item.failureReason || '—'}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          disabled={retryingFailedDel || !item.eligibleForRetry}
                          onClick={async () => {
                            setRetryingFailedDel(true);
                            try {
                              const res = await biometricService.retryFailedEmployeeDeletions({ commandIds: [item.id] });
                              showToast('success', `Queued ${res.queued || 0} deletion command.`);
                              await loadFailedDeletions();
                            } catch (err) {
                              showToast('error', err.message || 'Retry failed.');
                            } finally {
                              setRetryingFailedDel(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
                        >
                          Retry Deletion
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── DIAGNOSTICS TAB (ADMS Bridge & Technical Controls) ── */}
      {activeTab === 'diagnostics' && (
        <div className="space-y-4">
          {bridgeState && (
            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      bridgeState.connected ? 'bg-emerald-400' : 'bg-[var(--accent-solid)]'
                    }`}
                  />
                  <span className="text-xs font-mono font-semibold text-[var(--text-primary)]">
                    ADMS Bridge Status:{' '}
                    <span className={bridgeState.connected ? 'text-emerald-400' : 'text-[#FF6A5E]'}>
                      {bridgeState.status}
                    </span>
                  </span>
                </div>
                <span className="text-xs font-mono text-[var(--text-muted)]">
                  {bridgeState.lastBridgeHeartbeatAt
                    ? `Last heartbeat: ${new Date(bridgeState.lastBridgeHeartbeatAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`
                    : 'No heartbeat received yet'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="bg-[var(--bg-secondary)] rounded-lg border border-[#24242C] p-2.5">
                  <span className="text-[var(--text-muted)] text-[11px] block">Backend URL</span>
                  <span className="text-[var(--text-primary)] font-mono break-all">{bridgeState.backendUrl || 'Not available'}</span>
                </div>
                <div className="bg-[var(--bg-secondary)] rounded-lg border border-[#24242C] p-2.5">
                  <span className="text-[var(--text-muted)] text-[11px] block">Queue Pending</span>
                  <span className="text-[var(--text-primary)] font-mono font-semibold">
                    {typeof bridgeState.queuePending === 'number' ? bridgeState.queuePending : 'Not available'}
                  </span>
                </div>
                <div className="bg-[var(--bg-secondary)] rounded-lg border border-[#24242C] p-2.5">
                  <span className="text-[var(--text-muted)] text-[11px] block">Queue Failed</span>
                  <span className="text-[var(--text-primary)] font-mono font-semibold">
                    {typeof bridgeState.queueFailed === 'number' ? bridgeState.queueFailed : 'Not available'}
                  </span>
                </div>
                <div className="bg-[var(--bg-secondary)] rounded-lg border border-[#24242C] p-2.5">
                  <span className="text-[var(--text-muted)] text-[11px] block">Bridge Port</span>
                  <span className="text-[var(--text-primary)] font-mono">{bridgeState.bridgePort || 8081}</span>
                </div>
              </div>

              {bridgeState.lastUnregisteredSerial && (
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 space-y-0.5">
                  <span className="font-semibold block">Unregistered device attempted ADMS communication</span>
                  <span className="font-mono">
                    SN: <strong>{bridgeState.lastUnregisteredSerial}</strong>
                    {bridgeState.lastUnregisteredIp ? ` · IP: ${bridgeState.lastUnregisteredIp}` : ''}
                  </span>
                </div>
              )}
            </div>
          )}

          <BridgeManagerPanel branches={branches} devices={devices} showToast={showToast} />
        </div>
      )}

      {activeTab === 'access-control' && (
        <AccessControllersPanel branches={branches} branchFilter={branchFilter} />
      )}

      {activeTab === 'devices' && (
        loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" role="status" aria-busy="true" aria-label="Loading biometric devices">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : devices.length === 0 ? (
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl py-12 px-4 text-center space-y-3">
            <Fingerprint className="w-8 h-8 text-[var(--accent-primary)] mx-auto" />
            {!hasActiveConnect ? (
              <>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Connect your gym&apos;s biometric devices
                </h3>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-md mx-auto">
                  Install GymOS Connect on your gym&apos;s computer to enable automated attendance and biometric device management.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsSetupWizardOpen(true)}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs sm:text-sm font-medium cursor-pointer"
                  >
                    Set Up GymOS Connect
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      biometricService.downloadArtifact(
                        releaseInfo?.downloadUrl || '/biometric/gymos-connect/download',
                        releaseInfo?.installerFileName || 'GymOS-Connect-Setup.exe'
                      )
                    }
                    className="min-h-[40px] px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs sm:text-sm font-medium cursor-pointer"
                  >
                    Download GymOS Connect
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">Add your first biometric device</h3>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-md mx-auto">
                  Your gym computer is connected. Register a biometric device to start managing attendance and access.
                </p>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs sm:text-sm font-medium cursor-pointer"
                >
                  Add Device
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {deviceStatusFilter !== 'ALL' && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3.5 py-2 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Showing devices with status: <strong className="text-white">{deviceStatusFilter}</strong>
                </span>
                <button
                  type="button"
                  onClick={clearDeviceStatusFilter}
                  className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  Show all devices
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {devices
                .filter((d) => deviceStatusFilter === 'ALL' || d.effectiveStatus === deviceStatusFilter)
                .map((d) => {
              const pill = getStatusPill(d.effectiveStatus);
              return (
                <div
                  key={d._id}
                  onClick={() => openDeviceDetail(d._id)}
                  className="bg-[var(--bg-card)] hover:bg-[var(--bg-elevated)] border border-[var(--border-primary)] hover:border-[var(--accent-primary)] rounded-xl p-5 space-y-4 transition-all cursor-pointer flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                          <span className="text-[11px] font-medium text-[var(--accent-primary)]">
                            {d.branchId?.city || d.branchId?.name || 'Branch'} · ID #{d.deviceId}
                          </span>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                              d.devicePurpose === 'CHECK_OUT'
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                            }`}
                          >
                            {d.devicePurpose === 'CHECK_OUT' ? 'Check-out' : 'Check-in'}
                          </span>
                        </div>
                        <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                          {d.deviceName}
                        </h3>
                        <p className="text-xs text-[var(--text-muted)]">
                          {d.manufacturer} {d.model} · SN: <span className="font-mono">{d.serialNumber}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border whitespace-nowrap ${pill.cls}`}>
                          <span className={`w-2 h-2 rounded-full ${pill.dot}`} />
                          {pill.label}
                        </span>
                        <div className="relative">
                          <button
                            type="button"
                            aria-label={`Actions for ${d.deviceName}`}
                            aria-expanded={openActionMenuId === d._id}
                            aria-haspopup="menu"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenActionMenuId((prev) => (prev === d._id ? null : d._id));
                            }}
                            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                          {openActionMenuId === d._id && (
                            <div
                              role="menu"
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-full mt-1.5 z-30 w-52 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl shadow-lg py-1.5 overflow-hidden"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  openDeviceDetail(d._id);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                View Device Details
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  openEditModal(d);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                              >
                                <Edit className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                Edit Device
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  handleTestConnection(d._id);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                              >
                                <Wifi className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                Test Connection
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  handleSyncDevice(d._id);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                Sync Device
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => openReplaceDialog(d)}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                Replace Device
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  requestToggleDevice(d);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                              >
                                <Power className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                {d.isActive ? 'Disconnect Device' : 'Reconnect Device'}
                              </button>
                              <div className="my-1 border-t border-[var(--border-primary)]" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => openDeleteDialog(d)}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-semibold text-[#FF493B] hover:bg-[var(--accent-solid)]/15 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-[#FF493B]" />
                                Delete Device
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)] text-xs space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Last Seen</span>
                        <span className="font-mono text-[var(--text-primary)]">{formatLastSeen(d.lastSeenAt, d.lastSeenSecondsAgo)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Configured IP</span>
                        <span className="font-mono text-[var(--text-primary)]">{d.configuredIp || d.localIp || 'Not set'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Detected IP</span>
                        <span className="font-mono text-[var(--text-muted)]">{d.detectedIp || d.lastKnownNetworkAddress || 'Not detected'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Today Check-ins</span>
                        <span className="font-mono font-bold text-[var(--accent-primary)]">{d.todayAttendanceCount || 0}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Protocol / Port</span>
                        <span className="font-mono text-[var(--text-muted)]">
                          {d.communicationProtocol} : {d.admsServerPort}
                        </span>
                      </div>
                    </div>

                    {d.ipMismatch && (
                      <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300">
                        <strong>IP Mismatch:</strong> {d.ipMismatchWarning}
                      </div>
                    )}

                    {(d.effectiveStatus === 'OFFLINE' || d.effectiveStatus === 'ERROR') && (
                      <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-primary)]/30 text-[11px] text-[#FF6A5E] space-y-1">
                        <div>
                          <strong>Device offline:</strong>{' '}
                          {d.lastAdmsError || d.errorMessage || 'Check device network / ADMS configuration.'}
                        </div>
                        {!d.lastSeenAt && (
                          <div className="text-amber-400">
                            No ADMS heartbeat received. Verify the device SN{' '}
                            <span className="font-mono font-bold">{d.serialNumber}</span> matches the physical device
                            and the ADMS Bridge is running.
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-secondary)]" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => handleTestConnection(d._id)}
                      className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[11px] font-bold uppercase text-[var(--text-primary)] cursor-pointer"
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSyncDevice(d._id)}
                      className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[11px] font-bold uppercase text-[var(--text-primary)] cursor-pointer"
                    >
                      Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => openDeviceDetail(d._id)}
                      className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[var(--accent-solid)]/15 hover:bg-[var(--accent-solid)]/25 border border-[var(--accent-primary)]/35 text-[11px] font-bold uppercase text-[var(--text-primary)] cursor-pointer"
                    >
                      Manage
                    </button>
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        )
      )}

      {/* ── BIOMETRIC ATTENDANCE TAB ── */}
      {activeTab === 'attendance' && (
        <div className="space-y-4">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={attSearch}
                onChange={(e) => {
                  setAttSearch(e.target.value);
                  setAttPage(1);
                }}
                placeholder="Search name, MM ID, Bio ID..."
                className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl text-xs text-[var(--text-primary)]"
              />
            </div>

            <input
              type="date"
              value={attDate}
              onChange={(e) => {
                setAttDate(e.target.value);
                setAttPage(1);
              }}
              className="w-full min-h-[44px] px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl text-xs text-[var(--text-primary)] font-mono"
            />

            <select
              value={attDeviceId}
              onChange={(e) => {
                setAttDeviceId(e.target.value);
                setAttPage(1);
              }}
              className="w-full min-h-[44px] px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All Devices</option>
              {devices.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.deviceName} ({d.branchId?.city})
                </option>
              ))}
            </select>

            <select
              value={attVerification}
              onChange={(e) => {
                setAttVerification(e.target.value);
                setAttPage(1);
              }}
              className="w-full min-h-[44px] px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All Methods</option>
              <option value="FACE">FACE</option>
              <option value="FINGERPRINT">FINGERPRINT</option>
              <option value="CARD">CARD</option>
              <option value="PASSWORD">PASSWORD</option>
            </select>

            <select
              value={attStatus}
              onChange={(e) => {
                setAttStatus(e.target.value);
                setAttPage(1);
              }}
              className="w-full min-h-[44px] px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All Attendance Status</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="FLAGGED_EXPIRED">FLAGGED_EXPIRED</option>
              <option value="FLAGGED_SUSPENDED">FLAGGED_SUSPENDED</option>
              <option value="FLAGGED_NO_MEMBERSHIP">FLAGGED_NO_MEMBERSHIP</option>
              <option value="UNMAPPED_USER">UNMAPPED_USER</option>
            </select>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
            {attLoading ? (
              <div className="py-12 text-center text-xs text-[var(--text-muted)]">Loading biometric attendance...</div>
            ) : attRecords.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--text-muted)] italic">
                No biometric attendance events recorded for this date and filter selection.
              </div>
            ) : (
              <>
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[11px] font-medium text-[var(--text-muted)]">
                        <th className="py-3 px-4">Member</th>
                        <th className="py-3 px-4">Member ID</th>
                        <th className="py-3 px-4">Branch</th>
                        <th className="py-3 px-4">Device</th>
                        <th className="py-3 px-4">Verification</th>
                        <th className="py-3 px-4">Check-in time</th>
                        <th className="py-3 px-4">Membership</th>
                        <th className="py-3 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-secondary)]">
                      {attRecords.map((r) => (
                        <tr key={r.id} className="hover:bg-[var(--bg-elevated)]">
                          <td className="py-3 px-4 font-bold text-[var(--text-primary)]">{r.memberName}</td>
                          <td className="py-3 px-4 font-mono text-[var(--accent-primary)] font-bold">{r.memberId}</td>
                          <td className="py-3 px-4">{r.branch}</td>
                          <td className="py-3 px-4 text-[var(--text-muted)]">{r.device}</td>
                          <td className="py-3 px-4 font-mono">{r.verificationMethod}</td>
                          <td className="py-3 px-4 font-mono">
                            {new Date(r.checkInTime).toLocaleTimeString('en-IN', {
                              timeZone: 'Asia/Kolkata',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="py-3 px-4 font-mono">{r.membershipStatus}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${
                                r.attendanceStatus === 'SUCCESS'
                                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                  : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                              }`}
                            >
                              {r.attendanceStatus}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="lg:hidden divide-y divide-[var(--border-secondary)]">
                  {attRecords.map((r) => (
                    <div key={r.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[var(--text-primary)]">{r.memberName}</span>
                        <span className="font-mono font-bold text-[var(--accent-primary)]">{r.memberId}</span>
                      </div>
                      <div className="flex items-center justify-between text-[var(--text-muted)] font-mono text-[11px]">
                        <span>{r.branch} • {r.verificationMethod}</span>
                        <span>
                          {new Date(r.checkInTime).toLocaleTimeString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">Membership: {r.membershipStatus}</span>
                        <span className="text-[11px] font-mono font-bold text-amber-400">{r.attendanceStatus}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {attTotalPages > 1 && (
              <div className="px-4 py-3 border-t border-[var(--border-primary)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Total: {attTotal} • Page {attPage} of {attTotalPages}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={attPage <= 1}
                    onClick={() => setAttPage((p) => p - 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={attPage >= attTotalPages}
                    onClick={() => setAttPage((p) => p + 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── CONSOLIDATED ENROLLMENTS TAB (Requests / Member Enrollment / Existing Users Migration) ── */}
      {activeTab === 'enrollments' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { key: 'requests', label: 'Enrollment Requests' },
              { key: 'manual', label: 'Member Enrollment' },
              { key: 'migration', label: 'Existing Users Migration' },
            ].map((sub) => (
              <button
                key={sub.key}
                type="button"
                onClick={() => setEnrollmentSubTab(sub.key)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                  enrollmentSubTab === sub.key
                    ? 'bg-[var(--accent-solid)] text-white border-[#D62E1F]'
                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-primary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>

          {enrollmentSubTab === 'requests' && (
            <div className="space-y-4">
              {enrOverview && (
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              {[
                { label: 'Total Members', value: enrOverview.totalMembers },
                { label: 'Enrolled', value: enrOverview.enrolledCount },
                { label: 'Pending', value: enrOverview.pendingCount },
                { label: 'Review Requests', value: enrOverview.requestsCount },
                { label: 'Failed / Rejected', value: enrOverview.failedCount },
                { label: 'Completion %', value: `${enrOverview.completionPercentage}%` },
              ].map((k, idx) => (
                <div key={idx} className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[var(--text-muted)] block">{k.label}</span>
                  <span className="text-xl font-bold font-mono text-[var(--text-primary)] mt-1 block">{k.value}</span>
                </div>
              ))}
            </div>
          )}

          <div className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={enrSearch}
              onChange={(e) => setEnrSearch(e.target.value)}
              placeholder="Search member name, Client ID (MM...), phone, Bio ID..."
              className="min-h-[44px] px-3.5 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl text-xs text-[var(--text-primary)]"
            />
            <select
              value={enrStatusFilter}
              onChange={(e) => setEnrStatusFilter(e.target.value)}
              className="min-h-[44px] px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All Statuses</option>
              <option value="CAPTURE_SUBMITTED">Capture Submitted (Needs Review)</option>
              <option value="DEVICE_USER_SYNCING">Device User Syncing</option>
              <option value="DEVICE_USER_READY">Device User Ready</option>
              <option value="AWAITING_PHYSICAL_ENROLLMENT">Awaiting Physical Enrollment</option>
              <option value="ENROLLED">Enrolled</option>
              <option value="REJECTED">Rejected</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
            {enrLoading ? (
              <div className="py-12 text-center text-xs text-[var(--text-muted)]">Loading enrollment requests...</div>
            ) : enrollments.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--text-muted)] italic">
                No biometric enrollment requests match the selected filters.
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[11px] font-medium text-[var(--text-muted)]">
                        <th className="py-3 px-4">Member</th>
                        <th className="py-3 px-4">Client ID</th>
                        <th className="py-3 px-4">Branch</th>
                        <th className="py-3 px-4">Method</th>
                        <th className="py-3 px-4">Capture</th>
                        <th className="py-3 px-4">Device status</th>
                        <th className="py-3 px-4">Overall</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-secondary)]">
                      {enrollments.map((enr) => (
                        <tr key={enr._id} className="hover:bg-[var(--bg-elevated)]">
                          <td className="py-3 px-4 font-bold text-[var(--text-primary)]">{enr.clientProfileId?.name || '—'}</td>
                          <td className="py-3 px-4 font-mono text-[var(--accent-primary)] font-bold">{enr.clientProfileId?.clientId || '—'}</td>
                          <td className="py-3 px-4">{enr.branchId?.city || '—'}</td>
                          <td className="py-3 px-4 font-mono">{enr.enrollmentMethod}</td>
                          <td className="py-3 px-4 font-mono">{enr.mobileCaptureStatus}</td>
                          <td className="py-3 px-4 font-mono">{enr.deviceEnrollmentStatus}</td>
                          <td className="py-3 px-4 font-mono font-bold text-amber-400">{enr.status}</td>
                          <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleOpenEnrollmentDetail(enr._id)}
                              className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] text-[11px] font-bold uppercase cursor-pointer"
                            >
                              Details
                            </button>
                            {['CAPTURE_SUBMITTED', 'PENDING_REVIEW'].includes(enr.status) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleApproveEnrollment(enr)}
                                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold uppercase cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRejectEnrollment(enr)}
                                  className="px-2.5 py-1 rounded bg-[var(--accent-solid)]/20 text-[#FF493B] border border-[var(--accent-primary)]/40 text-[11px] font-bold uppercase cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {enr.status !== 'ENROLLED' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setManualForm({
                                    enrollmentId: enr._id,
                                    clientProfileId: enr.clientProfileId?._id || '',
                                    deviceId: enr.assignedDeviceId?._id || devices[0]?._id || '',
                                    biometricUserId: enr.biometricUserId || '',
                                    captureType: 'FACE',
                                    verifiedByDevice: false,
                                  });
                                  setEnrollmentSubTab('manual');
                                }}
                                className="px-2.5 py-1 rounded bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-bold uppercase cursor-pointer"
                              >
                                Complete on Device
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="lg:hidden divide-y divide-[var(--border-secondary)]">
                  {enrollments.map((enr) => (
                    <div key={enr._id} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[var(--text-primary)]">{enr.clientProfileId?.name || '—'}</span>
                        <span className="font-mono font-bold text-[var(--accent-primary)]">{enr.clientProfileId?.clientId || '—'}</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
                        <span>{enr.branchId?.city || '—'} • {enr.enrollmentMethod}</span>
                        <span className="text-amber-400 font-bold">{enr.status}</span>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEnrollmentDetail(enr._id)}
                          className="min-h-[38px] px-3 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] text-[11px] font-bold uppercase cursor-pointer"
                        >
                          View Details
                        </button>
                        {['CAPTURE_SUBMITTED', 'PENDING_REVIEW'].includes(enr.status) && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApproveEnrollment(enr)}
                              className="min-h-[38px] px-3 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold uppercase cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectEnrollment(enr)}
                              className="min-h-[38px] px-3 py-1 rounded-lg bg-[var(--accent-solid)]/20 text-[#FF493B] border border-[var(--accent-primary)]/40 text-[11px] font-bold uppercase cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {enrTotalPages > 1 && (
              <div className="px-4 py-3 border-t border-[var(--border-primary)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Total: {enrTotal} • Page {enrPage} of {enrTotalPages}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={enrPage <= 1}
                    onClick={() => setEnrPage((p) => p - 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={enrPage >= enrTotalPages}
                    onClick={() => setEnrPage((p) => p + 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
            </div>
          )}

          {/* ── MANUAL & REMOTE ENROLLMENT SUB-TAB (METHODS A & B) ── */}
          {enrollmentSubTab === 'manual' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={handleManualEnroll} className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4 text-xs">
            <div>
              <span className="text-[11px] font-mono uppercase text-[var(--accent-primary)] font-bold block">METHOD A &amp; B</span>
              <h3 className="mm-page-title text-lg">PHYSICAL &amp; REMOTE ENROLLMENT</h3>
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Search &amp; Select Member *</label>
              <input
                type="text"
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                placeholder="Search by Client ID (MM...), name, phone, or email..."
                className="w-full min-h-[40px] mb-2 bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 text-[var(--text-primary)]"
              />
              <select
                required
                value={manualForm.clientProfileId}
                onChange={(e) => setManualForm({ ...manualForm, clientProfileId: e.target.value })}
                className="w-full min-h-[44px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 text-[var(--text-primary)]"
              >
                <option value="">Choose a gym member</option>
                {clientsList.map((c) => (
                  <option key={c.profileId || c.id} value={c.profileId || ''} disabled={!c.profileId}>
                    {c.clientId || '—'} — {c.name} ({c.phone || 'No phone'}) {!c.profileId ? '[No ClientProfile — cannot enroll]' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Biometric Device *</label>
                <select
                  required
                  value={manualForm.deviceId}
                  onChange={(e) => setManualForm({ ...manualForm, deviceId: e.target.value })}
                  className="w-full min-h-[44px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 text-[var(--text-primary)]"
                >
                  <option value="">Select device</option>
                  {devices.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.branchId?.city} — {d.deviceName} ({d.model})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Biometric User ID (Uses Member ID if blank)</label>
                <input
                  type="text"
                  value={manualForm.biometricUserId}
                  onChange={(e) => setManualForm({ ...manualForm, biometricUserId: e.target.value })}
                  placeholder="Uses Member ID automatically (e.g. 1001)"
                  className="w-full min-h-[44px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 text-[var(--text-primary)] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Capture Type</label>
                <select
                  value={manualForm.captureType}
                  onChange={(e) => setManualForm({ ...manualForm, captureType: e.target.value })}
                  className="w-full min-h-[44px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 text-[var(--text-primary)]"
                >
                  <option value="FACE">Face</option>
                  <option value="FINGERPRINT">Fingerprint</option>
                  <option value="BOTH">Face + Fingerprint</option>
                </select>
              </div>
              <label className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer self-end">
                <input
                  type="checkbox"
                  checked={manualForm.verifiedByDevice}
                  onChange={(e) => setManualForm({ ...manualForm, verifiedByDevice: e.target.checked })}
                />
                <span>Verified on X2008 User List</span>
              </label>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="submit"
                disabled={manualBusy}
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white font-bold uppercase cursor-pointer"
              >
                {manualBusy ? 'Saving...' : 'Confirm Physical Face Enrollment'}
              </button>
              <button
                type="button"
                disabled={manualBusy}
                onClick={handleRemoteEnroll}
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] font-bold uppercase cursor-pointer"
              >
                Initiate Remote Face Enrollment
              </button>
            </div>
          </form>

          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-3 text-xs text-[var(--text-muted)]">
            <h4 className="font-display text-base font-bold uppercase text-[var(--text-primary)]">
              eSSL X2008 Physical Enrollment Guide
            </h4>
            <ol className="space-y-2 list-decimal list-inside leading-relaxed">
              <li>Select the member and branch device on the left.</li>
              <li>On the physical eSSL X2008, open <strong>Menu → User Mgt → New User</strong>.</li>
              <li>Enter the exact <strong>Biometric User ID</strong> shown/assigned in your workspace.</li>
              <li>Capture the member&apos;s <strong>Face (Face VX3.5)</strong> or <strong>Fingerprint (Finger VX10.0)</strong> on the terminal and save.</li>
              <li>Click <strong>Confirm Physical Face Enrollment</strong> to store the permanent Member ↔ Biometric ID mapping.</li>
            </ol>
            <p className="text-[11px] text-[var(--text-muted)] pt-2 border-t border-[var(--border-secondary)]">
              Note: Standard ADMS push firmware (ZMM510-NF24VB-Ver1.3.13) does not support remote unattended face capture; clicking Remote Enrollment will honestly report firmware capability.
            </p>
          </div>
        </div>
          )}

          {/* ── EXISTING BIOMETRIC USERS MIGRATION SUB-TAB ── */}
          {enrollmentSubTab === 'migration' && (
        <div className="space-y-4">
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-mono uppercase text-[var(--accent-primary)] font-bold block">NON-DESTRUCTIVE MIGRATION</span>
                <h3 className="mm-page-title text-lg">EXISTING DEVICE USERS MIGRATION</h3>
                <p className="text-[var(--text-muted)] mt-1">
                  Automatically loads users discovered from the device&apos;s ADMS OPERLOG. Review match suggestions, run a dry-run check, and confirm mappings in MongoDB without modifying X2008 templates.
                </p>
              </div>
              <button
                type="button"
                disabled={migBusy || !migDeviceId}
                onClick={() => loadMigrationPreview(migDeviceId, migFilter, migSearch)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] font-bold uppercase inline-flex items-center gap-2 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${migBusy ? 'animate-spin' : ''}`} />
                <span>Refresh Discovered</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={migDeviceId}
                onChange={(e) => {
                  setMigDeviceId(e.target.value);
                  setMigSelectedPins({});
                  setMigBulkReport(null);
                }}
                className="min-h-[44px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 text-[var(--text-primary)]"
              >
                <option value="">Select Target Device</option>
                {devices.map((d) => (
                  <option key={d._id} value={d._id}>{d.branchId?.city} — {d.deviceName}</option>
                ))}
              </select>

              <select
                value={migFilter}
                onChange={(e) => setMigFilter(e.target.value)}
                className="min-h-[44px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 text-[var(--text-primary)]"
              >
                <option value="ALL">All Discovered Users</option>
                <option value="UNMAPPED">Unmapped Only</option>
                <option value="MAPPED">Mapped Only</option>
                <option value="DUPLICATES">Potential Duplicates</option>
                <option value="CONFLICTS">Conflicts</option>
              </select>

              <input
                type="text"
                value={migSearch}
                onChange={(e) => setMigSearch(e.target.value)}
                placeholder="Search PIN, device name, or member..."
                className="min-h-[44px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 text-[var(--text-primary)]"
              />
            </div>
          </div>

          {migPreview && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[var(--text-muted)] block">Discovered</span>
                  <span className="text-xl font-bold font-mono text-[var(--text-primary)]">{migPreview.summary.totalDiscovered}</span>
                </div>
                <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[var(--text-muted)] block">Mapped</span>
                  <span className="text-xl font-bold font-mono text-emerald-400">{migPreview.summary.mappedCount}</span>
                </div>
                <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[var(--text-muted)] block">Unmapped</span>
                  <span className="text-xl font-bold font-mono text-amber-400">{migPreview.summary.unmappedCount}</span>
                </div>
                <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[var(--text-muted)] block">Duplicates</span>
                  <span className="text-xl font-bold font-mono text-amber-300">{migPreview.summary.potentialDuplicatesCount}</span>
                </div>
                <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[var(--text-muted)] block">Conflicts</span>
                  <span className="text-xl font-bold font-mono text-[#FF493B]">{migPreview.summary.conflictsCount}</span>
                </div>
              </div>

              {Object.values(migSelectedPins).some(Boolean) && (
                <div className="bg-[var(--bg-card)] border border-[var(--accent-primary)]/40 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <span className="font-mono text-[var(--text-primary)]">
                    <strong>{Object.values(migSelectedPins).filter(Boolean).length}</strong> user(s) selected for bulk mapping
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={migBusy}
                      onClick={() => handleBulkMapMigration(true)}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] font-bold uppercase cursor-pointer"
                    >
                      Dry Run Validation
                    </button>
                    <button
                      type="button"
                      disabled={migBusy}
                      onClick={() => handleBulkMapMigration(false)}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white font-bold uppercase cursor-pointer"
                    >
                      Confirm Bulk Mapping
                    </button>
                  </div>
                </div>
              )}

              {migBulkReport && (
                <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[var(--accent-primary)] uppercase">
                      {migBulkReport.dryRun ? 'Dry-Run Reconciliation Report' : 'Bulk Migration Report'}
                    </span>
                    <button type="button" onClick={() => setMigBulkReport(null)} className="text-[var(--text-muted)] hover:text-white">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-[var(--text-muted)]">
                    Succeeded: <strong className="text-emerald-400">{migBulkReport.succeededCount}</strong> • Failed:{' '}
                    <strong className="text-[#FF493B]">{migBulkReport.failedCount}</strong> • Active Mappings:{' '}
                    <strong className="font-mono">{migBulkReport.beforeCounts.activeMappings} → {migBulkReport.afterCounts.activeMappings}</strong>
                  </p>
                  {migBulkReport.results.some((r) => r.status === 'FAILED') && (
                    <div className="space-y-1 pt-1">
                      {migBulkReport.results.filter((r) => r.status === 'FAILED').map((r, i) => (
                        <div key={i} className="text-[#FF6A5E] font-mono text-[11px]">
                          PIN {r.biometricUserId}: {r.error}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
                {migPreview.users.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[var(--text-muted)] italic">
                    No discovered device users match the current filter. When the X2008 pushes OPERLOG user records, they appear here automatically.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-secondary)]">
                    {migPreview.users.map((u) => (
                      <div key={u.biometricUserId} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                        <div className="flex items-start gap-3">
                          {u.mappingStatus === 'UNMAPPED' && (
                            <input
                              type="checkbox"
                              checked={Boolean(migSelectedPins[u.biometricUserId])}
                              onChange={(e) =>
                                setMigSelectedPins((prev) => ({ ...prev, [u.biometricUserId]: e.target.checked }))
                              }
                              className="mt-1"
                            />
                          )}
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-[var(--accent-primary)]">PIN: {u.biometricUserId}</span>
                              <span className="font-bold text-[var(--text-primary)]">{u.deviceUserName || '(No Device Name)'}</span>
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${
                                  u.mappingStatus === 'MAPPED'
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                    : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                }`}
                              >
                                {u.mappingStatus}
                              </span>
                              {u.mappingStatus === 'UNMAPPED' && (
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                                    u.confidence === 'HIGH'
                                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                      : u.confidence === 'POSSIBLE'
                                        ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]'
                                  }`}
                                >
                                  Match: {u.confidence}
                                </span>
                              )}
                              {u.hasConflict && (
                                <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-[var(--accent-solid)]/15 text-[#FF493B] border border-[var(--accent-primary)]/35">
                                  CONFLICT: {u.conflictReason}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {u.branchName} • {u.deviceName}
                              {u.mappedClient && (
                                <> → Mapped to <strong className="text-[var(--text-primary)]">{u.mappedClient.clientId} {u.mappedClient.name}</strong></>
                              )}
                              {!u.mappedClient && u.suggestedClient && (
                                <> • Suggested: <strong className="text-emerald-300">{u.suggestedClient.clientId} {u.suggestedClient.name}</strong></>
                              )}
                            </p>
                          </div>
                        </div>

                        {u.mappingStatus === 'UNMAPPED' && (
                          <div className="flex items-center gap-2 shrink-0">
                            <select
                              value={migAssignMap[u.biometricUserId] || ''}
                              onChange={(e) => setMigAssignMap({ ...migAssignMap, [u.biometricUserId]: e.target.value })}
                              className="min-h-[38px] max-w-[260px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 text-xs text-[var(--text-primary)]"
                            >
                              <option value="">Select Member to Confirm</option>
                              {(u.candidates?.length > 0 ? u.candidates : []).map((cand) => (
                                <option key={`cand-${cand.clientProfileId}`} value={cand.clientProfileId}>
                                  [Suggested] {cand.clientId || '—'} — {cand.name}
                                </option>
                              ))}
                              {clientsList.map((c) => (
                                <option key={c.profileId || c.id} value={c.profileId || ''} disabled={!c.profileId}>
                                  {c.clientId || '—'} — {c.name} {!c.profileId ? '[No ClientProfile]' : ''}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => handleMapMigrationRow(u.biometricUserId)}
                              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-bold uppercase cursor-pointer"
                            >
                              Confirm Map
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
          )}
        </div>
      )}

      {/* ── ENROLLMENT DETAILS MODAL ── */}
      {(selectedEnrollmentDetail || enrDetailLoading) && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedEnrollmentDetail(null)}
        >
          <div
            className="bg-[var(--bg-card)] border-t sm:border border-[var(--border-primary)] rounded-t-2xl sm:rounded-lg w-full sm:max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--border-secondary)] flex items-center justify-between shrink-0">
              <div>
                <span className="text-[11px] font-mono uppercase text-[var(--accent-primary)] font-bold block">ENROLLMENT REQUEST DETAILS</span>
                <h3 className="mm-page-title text-lg">
                  {selectedEnrollmentDetail?.enrollment?.clientProfileId?.name || 'Loading...'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEnrollmentDetail(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {enrDetailLoading || !selectedEnrollmentDetail?.enrollment ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading enrollment details...</div>
            ) : (() => {
              const e = selectedEnrollmentDetail.enrollment;
              const mem = selectedEnrollmentDetail.latestMembership;
              return (
                <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded-xl p-4">
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Client ID</span>
                      <span className="font-mono font-bold text-[var(--accent-primary)]">{e.clientProfileId?.clientId || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Branch</span>
                      <span className="font-bold text-[var(--text-primary)]">{e.branchId?.city || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Request ID</span>
                      <span className="font-mono text-[var(--text-muted)]">{String(e._id).slice(-8)}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Consent Status</span>
                      <span className="font-mono font-bold text-[var(--text-primary)]">{e.consentStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Capture Status</span>
                      <span className="font-mono text-[var(--text-primary)]">{e.mobileCaptureStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Identity Verification</span>
                      <span className="font-mono text-[var(--text-primary)]">{e.identityVerificationStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Admin Approval</span>
                      <span className="font-mono text-[var(--text-primary)]">{e.adminApprovalStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Device Enrollment</span>
                      <span className="font-mono text-[var(--text-primary)]">{e.deviceEnrollmentStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Face / Finger</span>
                      <span className="font-mono text-[var(--text-primary)]">{e.faceEnrollmentStatus} / {e.fingerprintEnrollmentStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Assigned Device</span>
                      <span className="text-[var(--text-primary)]">{e.assignedDeviceId ? `${e.assignedDeviceId.model} (${e.assignedDeviceId.deviceName})` : '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Biometric User ID</span>
                      <span className="font-mono font-bold text-[var(--text-primary)]">{e.biometricUserId || 'Not assigned'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Membership</span>
                      <span className="font-mono text-[var(--text-primary)]">{mem ? `${mem.planName} (${mem.status})` : 'None'}</span>
                    </div>
                  </div>

                  {e.captureQuality && e.captureQuality.frameCount > 0 && (
                    <div className="bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded-xl p-3.5 flex flex-wrap gap-4 font-mono">
                      <span>Brightness: <strong>{e.captureQuality.brightnessScore}</strong></span>
                      <span>Sharpness: <strong>{e.captureQuality.sharpnessScore}</strong></span>
                      <span>Frames: <strong>{e.captureQuality.frameCount}</strong></span>
                      <span>Liveness: <strong>{e.captureQuality.livenessPassed ? 'Passed' : 'Failed'}</strong></span>
                    </div>
                  )}

                  {e.failureReason && (
                    <div className="p-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-primary)]/35 text-[#FF6A5E]">
                      <strong>Failure / Rejection Reason:</strong> {e.failureReason}
                    </div>
                  )}

                  {(e.biometricUserId || e.deviceUserSyncStatus !== 'NOT_STARTED') && (
                    <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-secondary)] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono uppercase text-[var(--text-muted)]">Device User Sync</span>
                        <span className={`font-mono text-[11px] font-bold uppercase ${
                          e.deviceUserSyncStatus === 'VERIFIED' || e.deviceUserSyncStatus === 'ACKNOWLEDGED' || e.status === 'DEVICE_USER_READY'
                            ? 'text-emerald-400'
                            : e.deviceUserSyncStatus === 'FAILED'
                            ? 'text-[#FF6A5E]'
                            : 'text-amber-400'
                        }`}>
                          {e.deviceUserSyncStatus === 'VERIFIED' || e.deviceUserSyncStatus === 'ACKNOWLEDGED' || e.status === 'DEVICE_USER_READY'
                            ? 'READY'
                            : e.deviceUserSyncStatus === 'FAILED'
                            ? 'SYNC FAILED'
                            : 'Syncing...'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-[var(--text-muted)]">
                        <div>Client: <strong className="font-mono text-[var(--text-primary)]">{e.clientProfileId?.clientId || '—'}</strong></div>
                        <div>Biometric ID: <strong className="font-mono text-[var(--text-primary)]">{e.biometricUserId || '—'}</strong></div>
                        <div>Device: <strong className="text-[var(--text-primary)]">{e.assignedDeviceId?.deviceName || '—'}</strong></div>
                        <div>Enrollment: <strong className="font-mono text-[var(--text-primary)]">{e.adminApprovalStatus || 'PENDING'}</strong></div>
                        <div>Face Enrollment: <strong className="font-mono text-[var(--text-primary)]">{e.faceEnrollmentStatus || 'PENDING'}</strong></div>
                      </div>
                      {(e.status === 'DEVICE_USER_READY' || e.deviceUserSyncStatus === 'VERIFIED' || e.deviceUserSyncStatus === 'ACKNOWLEDGED') && (
                        <p className="text-[11px] text-emerald-300 font-semibold">
                          DEVICE USER READY — The client can now visit the biometric machine and enroll their face.
                        </p>
                      )}
                      {e.deviceUserSyncStatus === 'FAILED' && e.deviceUserSyncError && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-[#FF6A5E]">Reason: {e.deviceUserSyncError}</span>
                          {e.status !== 'ENROLLED' && (
                            <button
                              type="button"
                              onClick={() => handleRetryEnrollmentSync(e)}
                              className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] text-[11px] font-bold uppercase cursor-pointer shrink-0"
                            >
                              Retry Sync
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <span className="text-[11px] font-mono uppercase text-[var(--text-muted)] block">Enrollment History</span>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {(e.history || []).map((h, i) => (
                        <div key={i} className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)] flex justify-between gap-2">
                          <div>
                            <span className="font-mono font-bold text-[var(--accent-primary)]">{h.action}</span>
                            {h.note && <p className="text-[var(--text-muted)] mt-0.5">{h.note}</p>}
                          </div>
                          <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                            {new Date(h.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[var(--border-secondary)] flex flex-wrap justify-end gap-2">
                    {['CAPTURE_SUBMITTED', 'PENDING_REVIEW'].includes(e.status) && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleApproveEnrollment(e)}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold uppercase cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRejectEnrollment(e)}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--accent-solid)]/20 text-[#FF493B] border border-[var(--accent-primary)]/40 font-bold uppercase cursor-pointer"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {e.status !== 'ENROLLED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setManualForm({
                            enrollmentId: e._id,
                            clientProfileId: e.clientProfileId?._id || '',
                            deviceId: e.assignedDeviceId?._id || devices[0]?._id || '',
                            biometricUserId: e.biometricUserId || '',
                            captureType: 'FACE',
                            verifiedByDevice: false,
                          });
                          setSelectedEnrollmentDetail(null);
                          setActiveTab('enrollments', 'manual');
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--accent-solid)] text-white font-bold uppercase cursor-pointer"
                      >
                        {['FAILED', 'REJECTED'].includes(e.status) ? 'Retry / Complete on Device' : 'Confirm Physical Face Enrollment'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── DEVICE DETAIL DRAWER ── */}
      {selectedDeviceId && (
        <div
          className="fixed inset-0 z-50 bg-black/50 -[2px] flex items-end sm:items-center sm:justify-end"
          onClick={() => {
            setSelectedDeviceId(null);
            setDeviceDetail(null);
            setDeviceHealth(null);
          }}
        >
          <div
            className="w-full sm:max-w-2xl bg-[var(--bg-secondary)] border-t sm:border-l border-[var(--border-primary)] rounded-t-xl sm:rounded-none h-[92dvh] sm:h-full flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Device Header */}
            <div className="px-5 py-4 border-b border-[var(--border-primary)] flex items-start justify-between gap-3 shrink-0 bg-[var(--bg-card)]">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                  <span className="font-medium text-[var(--accent-primary)]">
                    {deviceDetail?.device?.branchId?.name || deviceDetail?.device?.branchId?.city || 'Branch'}
                  </span>
                  <span>·</span>
                  <span>
                    {deviceDetail?.device?.devicePurpose === 'CHECK_OUT' ? 'Check-out' : 'Check-in'}
                  </span>
                  {deviceDetail?.device && (
                    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium border ${getStatusPill(deviceDetail.device.effectiveStatus, deviceHealth?.diagnosticState).cls}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${getStatusPill(deviceDetail.device.effectiveStatus, deviceHealth?.diagnosticState).dot}`} />
                      {getStatusPill(deviceDetail.device.effectiveStatus, deviceHealth?.diagnosticState).label}
                    </span>
                  )}
                </div>
                <h3 className="font-display text-lg sm:text-xl font-bold text-[var(--text-primary)] truncate">
                  {deviceDetail?.device?.deviceName || 'Loading...'}
                </h3>
                {deviceDetail?.device && (
                  <p className="text-xs text-[var(--text-muted)]">
                    {deviceDetail.device.manufacturer} {deviceDetail.device.model} · Serial:{' '}
                    <span className="font-mono text-[#D4D4D4]">{deviceDetail.device.serialNumber}</span>
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close device details"
                onClick={() => {
                  setSelectedDeviceId(null);
                  setDeviceDetail(null);
                  setDeviceHealth(null);
                }}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailLoading || !deviceDetail ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading device details...</div>
            ) : (
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Drawer Tabs */}
                <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-primary)] pb-3">
                  {[
                    { key: 'overview', label: 'Overview' },
                    { key: 'mappings', label: `User Mappings (${deviceDetail.device.mappedMembersCount ?? deviceDetail.mappings.length})` },
                    { key: 'commands', label: 'Commands' },
                    { key: 'logs', label: 'Connection Logs' },
                  ].map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => {
                        setDetailTab(t.key);
                        if (t.key === 'commands') fetchDeviceCommands(deviceDetail.device._id);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                        detailTab === t.key
                          ? 'bg-[var(--accent-solid)] text-white'
                          : 'bg-[var(--bg-card)] hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-primary)]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {detailTab === 'overview' && (
                  <div className="space-y-4">
                    {/* Connection Overview */}
                    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4 space-y-3">
                      <h4 className="text-xs font-semibold text-[var(--text-primary)]">Connection Overview</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">GymOS Connect Status</span>
                          <span className={`font-medium ${deviceDetail.device.bridgeStatus?.available ? 'text-emerald-400' : 'text-[#FF493B]'}`}>
                            {deviceDetail.device.bridgeStatus?.available ? 'Running & Connected' : 'Not Connected'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">Biometric Machine Status</span>
                          <span className="font-medium text-[var(--text-primary)]">
                            {getStatusPill(deviceDetail.device.effectiveStatus, deviceHealth?.diagnosticState).label}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">Configured Device IP</span>
                          <span className="font-mono text-[var(--text-primary)]">
                            {deviceDetail.device.configuredIp || deviceDetail.device.localIp || 'Not configured'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">Last Detected Device IP</span>
                          <span className="font-mono text-[var(--text-primary)]">
                            {deviceDetail.device.detectedIp || deviceDetail.device.lastKnownNetworkAddress || 'Not detected yet'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">ADMS Port / Protocol</span>
                          <span className="font-mono text-[var(--text-primary)]">
                            {deviceDetail.device.communicationProtocol} · Port {deviceDetail.device.admsServerPort}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">TCP Port / Device ID</span>
                          <span className="font-mono text-[var(--text-primary)]">
                            Port {deviceDetail.device.tcpPort} · ID #{deviceDetail.device.deviceId}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">Last Connected</span>
                          <span className="text-[var(--text-primary)]">
                            {formatLastSeen(deviceDetail.device.lastSeenAt, deviceDetail.device.lastSeenSecondsAgo)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[var(--text-muted)] block">Last Successful Sync</span>
                          <span className="text-[var(--text-primary)]">
                            {deviceDetail.device.lastSyncSuccessAt || deviceDetail.device.lastSyncAt
                              ? new Date(deviceDetail.device.lastSyncSuccessAt || deviceDetail.device.lastSyncAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
                              : 'Never'}
                          </span>
                        </div>
                      </div>

                      {deviceDetail.device.ipMismatch && (
                        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{deviceDetail.device.ipMismatchWarning}</span>
                        </div>
                      )}

                      {(deviceDetail.device.lastAdmsError || deviceDetail.device.errorMessage) && (
                        <div className="p-3 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-primary)]/30 text-xs text-[#FF6A5E]">
                          <strong className="block mb-0.5">Connection Failure Reason</strong>
                          {deviceDetail.device.lastAdmsError || deviceDetail.device.errorMessage}
                        </div>
                      )}

                      {Array.isArray(deviceHealth?.troubleshooting) && deviceHealth.troubleshooting.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {deviceHealth.troubleshooting.map((item, idx) => (
                            <div
                              key={`${item.code}-${idx}`}
                              className={`p-2.5 rounded-lg border text-xs ${
                                item.severity === 'ERROR'
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)]/30 text-[#FF6A5E]'
                                  : item.severity === 'WARNING'
                                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                                    : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] text-[#D4D4D4]'
                              }`}
                            >
                              {item.message}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Device Statistics */}
                    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4 space-y-3">
                      <h4 className="text-xs font-semibold text-[var(--text-primary)]">Device Statistics</h4>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                          <span className="text-[11px] text-[var(--text-muted)] block">Mapped Members</span>
                          <span className="font-mono font-bold text-[var(--text-primary)] text-sm">
                            {deviceDetail.device.mappedMembersCount ?? 0}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                          <span className="text-[11px] text-[var(--text-muted)] block">Events Today</span>
                          <span className="font-mono font-bold text-[var(--accent-primary)] text-sm">
                            {deviceDetail.device.attendanceToday ?? 0}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                          <span className="text-[11px] text-[var(--text-muted)] block">This Month</span>
                          <span className="font-mono font-bold text-[var(--text-primary)] text-sm">
                            {deviceDetail.device.attendanceThisMonth ?? 0}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                          <span className="text-[11px] text-[var(--text-muted)] block">Pending Sync</span>
                          <span className="font-mono font-bold text-amber-400 text-sm">
                            {deviceDetail.device.pendingSyncCount ?? 0}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                          <span className="text-[11px] text-[var(--text-muted)] block">Failed Sync</span>
                          <span className="font-mono font-bold text-[#FF493B] text-sm">
                            {deviceDetail.device.failedSyncCount ?? 0}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Membership-Based Door Access */}
                    {accessSyncStatus && (
                      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-xs font-semibold text-[var(--text-primary)]">Membership-Based Door Access</h4>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                              accessSyncStatus.hardwareRelayVerified
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {accessSyncStatus.hardwareRelayVerified
                              ? 'Door Relay Verified'
                              : 'Door Relay Not Verified'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                          <div>
                            <span className="text-[11px] text-[var(--text-muted)] block">Automatic Sync</span>
                            <span className="font-medium text-[var(--text-primary)]">
                              {accessSyncStatus.accessControlSyncEnabled ? 'Enabled' : 'Disabled'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[var(--text-muted)] block">Confirmed Access</span>
                            <span className="font-mono font-bold text-emerald-400">
                              {(accessSyncStatus.memberStatuses || []).filter((m) => m.accessSyncStatus === 'CONFIRMED' && m.desiredAccessState === 'ALLOWED').length}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[var(--text-muted)] block">Confirmed Restricted</span>
                            <span className="font-mono font-bold text-amber-400">
                              {(accessSyncStatus.memberStatuses || []).filter((m) => m.accessSyncStatus === 'CONFIRMED' && m.desiredAccessState !== 'ALLOWED').length}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[var(--text-muted)] block">Pending Updates</span>
                            <span className="font-mono text-[var(--text-primary)]">
                              {(accessSyncStatus.statusCounts?.QUEUED || 0) +
                                (accessSyncStatus.statusCounts?.DISPATCHED || 0) +
                                (accessSyncStatus.statusCounts?.ACKNOWLEDGED || 0)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[var(--text-muted)] block">Failed Updates</span>
                            <span className="font-mono text-[#FF493B]">{accessSyncStatus.failedCount || 0}</span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[var(--text-muted)] block">Last Successful Sync</span>
                            <span className="text-[var(--text-primary)]">
                              {accessSyncStatus.lastSuccessfulSyncAt
                                ? new Date(accessSyncStatus.lastSuccessfulSyncAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
                                : 'Never'}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleAccessControlSync(deviceDetail.device)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                          >
                            {accessSyncStatus.accessControlSyncEnabled ? 'Disable Automatic Sync' : 'Enable Automatic Sync'}
                          </button>
                          <button
                            type="button"
                            disabled={reconcilingAccess || !deviceDetail.device.isActive}
                            onClick={() => handleReconcileAccessSync(deviceDetail.device._id)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                          >
                            {reconcilingAccess
                              ? 'Syncing...'
                              : (accessSyncStatus.failedCount || 0) > 0
                                ? 'Retry Failed Updates'
                                : 'Sync Access Permissions'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowDoorAccessAdvanced((prev) => !prev)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            {showDoorAccessAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            Advanced Diagnostics
                          </button>
                        </div>

                        {showDoorAccessAdvanced && (
                          <div className="pt-3 border-t border-[var(--border-primary)] space-y-3">
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                              <div className="p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                                <span className="text-[var(--text-muted)] block">1. Queued</span>
                                <span className="font-mono text-[var(--text-primary)]">{accessSyncStatus.statusCounts?.QUEUED || 0}</span>
                              </div>
                              <div className="p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                                <span className="text-[var(--text-muted)] block">2. Sent</span>
                                <span className="font-mono text-[var(--text-primary)]">{accessSyncStatus.statusCounts?.DISPATCHED || 0}</span>
                              </div>
                              <div className="p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                                <span className="text-[var(--text-muted)] block">3. Acknowledged</span>
                                <span className="font-mono text-sky-400">{accessSyncStatus.statusCounts?.ACKNOWLEDGED || 0}</span>
                              </div>
                              <div className="p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                                <span className="text-[var(--text-muted)] block">4. Confirmed</span>
                                <span className="font-mono text-emerald-400">{accessSyncStatus.statusCounts?.CONFIRMED || 0}</span>
                              </div>
                              <div className="p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)]">
                                <span className="text-[var(--text-muted)] block">5. Relay Verified</span>
                                <span className="font-mono text-[var(--text-primary)]">{accessSyncStatus.hardwareRelayVerified ? 'Yes' : 'No'}</span>
                              </div>
                            </div>

                            {accessSyncStatus.deviceConfigReadiness?.requiresManualTzSetup && (
                              <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-amber-500/30 text-[11px] text-amber-200">
                                <span className="font-semibold block text-amber-300">
                                  Terminal Access Time Zone Configuration ({accessSyncStatus.deviceConfigReadiness.accessGroupModel})
                                </span>
                                <span className="text-[var(--text-secondary)] block mt-0.5">
                                  {accessSyncStatus.deviceConfigReadiness.manualSetupSummary}
                                </span>
                              </div>
                            )}

                            {Array.isArray(accessSyncStatus.memberStatuses) && accessSyncStatus.memberStatuses.length > 0 && (
                              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                {accessSyncStatus.memberStatuses.map((m) => (
                                  <div
                                    key={m.enrollmentId}
                                    className="p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-secondary)] flex items-center justify-between gap-2 text-[11px]"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-medium text-[var(--text-primary)] truncate">
                                        {m.clientName} <span className="font-mono text-[var(--text-muted)]">(PIN {m.biometricUserId})</span>
                                      </div>
                                      <div className="text-[var(--text-muted)] truncate">
                                        Desired: {m.desiredAccessState} (Grp={m.desiredAccessGroup ?? '—'}, TZ={m.desiredTimezone || '—'}) · Reported: {m.appliedAccessGroup ?? 'Unreported'}{m.appliedTimezone ? ` / ${m.appliedTimezone}` : ''}
                                      </div>
                                      <div className="text-[var(--text-muted)] font-mono truncate">
                                        {m.lastAccessCommandId ? `CMD ${m.lastAccessCommandId}${m.commandStatus ? ` (${m.commandStatus})` : ''}` : 'No command'}
                                        {Number(m.retryCount || 0) > 0 ? ` · Retries: ${m.retryCount}` : ''}
                                        {m.accessSyncError ? ` · ${m.accessSyncError}` : ''}
                                      </div>
                                    </div>
                                    <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] font-mono text-[11px] text-[#D4D4D4] shrink-0">
                                      {m.accessSyncStatus}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Reorganized Device Actions */}
                    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4 space-y-4">
                      <div>
                        <span className="text-[11px] font-medium text-[var(--text-muted)] block mb-2">Primary Actions</span>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={!deviceDetail.device.isActive}
                            onClick={() => handleSyncDevice(deviceDetail.device._id)}
                            className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-solid)] disabled:opacity-45 text-xs font-medium text-white cursor-pointer"
                          >
                            Sync Device
                          </button>
                          <button
                            type="button"
                            disabled={!deviceDetail.device.isActive}
                            onClick={() => handleTestConnection(deviceDetail.device._id)}
                            className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-45 border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                          >
                            Test Connection
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(deviceDetail.device)}
                            className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                          >
                            Edit Device
                          </button>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[var(--border-primary)]">
                        <span className="text-[11px] font-medium text-[var(--text-muted)] block mb-2">Device Management</span>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => openReplaceDialog(deviceDetail.device)}
                            className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                            Replace Device
                          </button>
                          <button
                            type="button"
                            onClick={() => requestToggleDevice(deviceDetail.device)}
                            className={`min-h-[38px] px-3.5 py-2 rounded-lg border text-xs font-medium cursor-pointer ${
                              deviceDetail.device.isActive
                                ? 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[#D4D4D4] border-[var(--border-primary)]'
                                : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            }`}
                          >
                            {deviceDetail.device.isActive ? 'Disconnect Device' : 'Reconnect Device'}
                          </button>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[var(--accent-primary)]/25 bg-[var(--accent-solid)]/5 -mx-4 -mb-4 p-4 rounded-b-xl space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-semibold text-[#FF493B] block">Danger Zone</span>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              Removes this device registration and revokes its credentials from GymOS. Stored data on the physical machine and historical attendance remain intact.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openDeleteDialog(deviceDetail.device)}
                            className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[var(--accent-solid)]/15 hover:bg-[var(--accent-solid)]/25 border border-[var(--accent-primary)]/40 text-xs font-semibold text-[#FF493B] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete Device
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {detailTab === 'mappings' && (
                  <div className="space-y-4">
                    <form onSubmit={handleMapUser} className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4 space-y-3">
                      <span className="text-xs font-semibold text-[var(--text-primary)] block">Map Biometric User ID</span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          required
                          value={mapBioId}
                          onChange={(e) => setMapBioId(e.target.value)}
                          placeholder="Device User ID (e.g. 101)"
                          className="min-h-[40px] px-3 py-2 bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg text-xs text-[var(--text-primary)] font-mono"
                        />
                        <select
                          required
                          value={mapClientProfileId}
                          onChange={(e) => setMapClientProfileId(e.target.value)}
                          className="min-h-[40px] px-3 py-2 bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg text-xs text-[var(--text-primary)]"
                        >
                          <option value="">Select Member</option>
                          {clientsList.map((c) => (
                            <option key={c.profileId || c.id} value={c.profileId || ''} disabled={!c.profileId}>
                              {c.clientId || '—'} — {c.name} {!c.profileId ? '[No ClientProfile]' : ''}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          disabled={mappingBusy}
                          className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--accent-solid)] text-white text-xs font-medium cursor-pointer"
                        >
                          {mappingBusy ? 'Mapping...' : 'Map User'}
                        </button>
                      </div>
                    </form>

                    {/* Search, Filters & Reconcile */}
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={mapSearch}
                          onChange={(e) => {
                            setMapSearch(e.target.value);
                            setMapPage(1);
                          }}
                          placeholder="Search name, member ID, or device user ID..."
                          className="w-full min-h-[38px] pl-8 pr-3 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-xs text-[var(--text-primary)]"
                        />
                      </div>
                      <select
                        value={mapStatusFilter}
                        onChange={(e) => {
                          setMapStatusFilter(e.target.value);
                          setMapPage(1);
                        }}
                        className="min-h-[38px] px-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-xs text-[var(--text-primary)]"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="ACTIVE">Active</option>
                        <option value="INACTIVE">Inactive</option>
                      </select>
                      <select
                        value={mapSyncFilter}
                        onChange={(e) => {
                          setMapSyncFilter(e.target.value);
                          setMapPage(1);
                        }}
                        className="min-h-[38px] px-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-xs text-[var(--text-primary)]"
                      >
                        <option value="ALL">All Sync</option>
                        <option value="VERIFIED">Verified</option>
                        <option value="PENDING">Pending</option>
                        <option value="FAILED">Failed</option>
                        <option value="UNSYNCED">Unsynced</option>
                      </select>
                      <button
                        type="button"
                        disabled={reconcilingMappings}
                        onClick={handleReconcileMappings}
                        className="min-h-[38px] px-3 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {reconcilingMappings ? 'Reconciling...' : 'Reconcile'}
                      </button>
                    </div>

                    {mappingsLoading ? (
                      <div className="p-6 text-center text-xs text-[var(--text-muted)]">Loading user mappings...</div>
                    ) : mappingsData.items.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[var(--text-muted)] bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl">
                        No biometric user mappings match your filters.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {mappingsData.items.map((m) => (
                          <div key={m._id} className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-primary)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold text-[var(--accent-primary)]">ID: {m.biometricUserId}</span>
                                <span className="font-semibold text-[var(--text-primary)] truncate">
                                  {m.clientProfileId?.name || 'Unlinked'}
                                </span>
                                {m.clientProfileId?.clientId && (
                                  <span className="font-mono text-[11px] text-[var(--text-muted)]">#{m.clientProfileId.clientId}</span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                                <span>Mapping: <strong className="text-[var(--text-primary)]">{m.status}</strong></span>
                                <span>·</span>
                                <span>Enrollment: <strong className={m.mappingType === 'LEGACY_MISMATCH' || !m.enrollmentId ? 'text-amber-400' : 'text-[var(--text-primary)]'}>{
                                  m.mappingType === 'LEGACY_MISMATCH' ? 'Requires admin review (legacy ID mismatch)'
                                    : !m.enrollmentId ? 'Awaiting provisioning'
                                    : m.enrollmentStatus === 'DEVICE_USER_SYNCING' ? 'Awaiting device response'
                                    : m.enrollmentStatus === 'DEVICE_USER_READY' ? 'Ready for enrollment'
                                    : m.enrollmentStatus === 'AWAITING_PHYSICAL_ENROLLMENT' ? 'Pending physical scan'
                                    : m.enrollmentStatus
                                }</strong></span>
                                <span>·</span>
                                <span>Sync: <strong className={
                                  m.syncStatus === 'FAILED' ? 'text-rose-400'
                                    : ['VERIFIED', 'ACKNOWLEDGED'].includes(m.syncStatus) ? 'text-emerald-400'
                                    : ['PENDING', 'SENT'].includes(m.syncStatus) ? 'text-amber-400'
                                    : 'text-[var(--text-primary)]'
                                }>{
                                  m.syncStatus === 'PENDING' ? 'Queued for synchronization'
                                    : m.syncStatus === 'SENT' ? 'Awaiting device response'
                                    : ['VERIFIED', 'ACKNOWLEDGED'].includes(m.syncStatus) ? 'Synchronized'
                                    : m.syncStatus === 'FAILED' ? 'Synchronization failed'
                                    : m.syncStatus === 'UNSYNCED' ? 'Not yet synchronized'
                                    : m.syncStatus
                                }</strong></span>
                                <span>·</span>
                                <span>Membership: <strong className={m.membershipStatus === 'INACTIVE' ? 'text-amber-400' : 'text-[var(--text-primary)]'}>{
                                  m.membershipStatus === 'INACTIVE' ? 'Inactive (access denied)' : m.membershipStatus
                                }</strong></span>
                                {m.lastSyncedAt && (
                                  <>
                                    <span>·</span>
                                    <span>Last sync: {new Date(m.lastSyncedAt).toLocaleDateString('en-IN')}</span>
                                  </>
                                )}
                              </div>
                              {m.failureReason && (
                                <p className="text-[11px] text-rose-400">{m.failureReason}</p>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {m.enrollmentId && ['FAILED', 'UNSYNCED', 'PENDING', 'SENT'].includes(m.syncStatus) && (
                                <button
                                  type="button"
                                  onClick={() => handleRetryMappingSync(m.enrollmentId)}
                                  className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] text-[11px] font-medium cursor-pointer"
                                >
                                  Retry Sync
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => requestUnmapUser(m)}
                                className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--accent-solid)]/20 text-[#FF493B] text-[11px] font-medium cursor-pointer"
                              >
                                Unmap
                              </button>
                            </div>
                          </div>
                        ))}

                        {mappingsData.pagination.totalPages > 1 && (
                          <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-muted)]">
                            <span>
                              Page {mappingsData.pagination.page} of {mappingsData.pagination.totalPages} ({mappingsData.pagination.total} total)
                            </span>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={mappingsData.pagination.page <= 1}
                                onClick={() => setMapPage((p) => Math.max(1, p - 1))}
                                className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                              >
                                Previous
                              </button>
                              <button
                                type="button"
                                disabled={mappingsData.pagination.page >= mappingsData.pagination.totalPages}
                                onClick={() => setMapPage((p) => p + 1)}
                                className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {detailTab === 'commands' && (
                  <div className="space-y-4 text-xs">
                    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-4 space-y-3">
                      <span className="font-mono uppercase text-[var(--accent-primary)] font-bold block">
                        Safe Read-Only ADMS Commands
                      </span>
                      <p className="text-[var(--text-muted)] text-[11px]">
                        Only allowlisted read-only commands are permitted. Destructive commands (CLEAR, DELETE, RESET) are permanently blocked.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {[
                          { type: 'INFO', label: 'Query Device INFO' },
                          { type: 'CHECK', label: 'Trigger CHECK' },
                          { type: 'DATA_QUERY_USERINFO', label: 'Query USERINFO' },
                        ].map((c) => (
                          <button
                            key={c.type}
                            type="button"
                            disabled={queueCmdBusy}
                            onClick={() => handleQueueCommand(c.type)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] font-bold uppercase cursor-pointer disabled:opacity-50"
                          >
                            {c.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={queueCmdBusy}
                          onClick={handleReconcileQueue}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[var(--accent-solid)] hover:bg-[#BD2417] text-white font-bold uppercase cursor-pointer disabled:opacity-50"
                        >
                          {queueCmdBusy ? 'Reconciling...' : 'Reconcile & Deduplicate Queue'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                      <div className="p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-primary)]">
                        <span className="text-[11px] text-[var(--text-muted)] block">Pending</span>
                        <span className="font-mono font-bold text-amber-400">{deviceCommandsData.counts.pending}</span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-primary)]">
                        <span className="text-[11px] text-[var(--text-muted)] block">Sent</span>
                        <span className="font-mono font-bold text-sky-400">{deviceCommandsData.counts.sent}</span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-primary)]">
                        <span className="text-[11px] text-[var(--text-muted)] block">Acknowledged</span>
                        <span className="font-mono font-bold text-indigo-400">
                          {deviceCommandsData.counts.acknowledged ?? 0}
                        </span>
                        {(deviceCommandsData.counts.acknowledgedDeletes || 0) > 0 && (
                          <span className="text-[10px] text-[var(--text-muted)] block">
                            {deviceCommandsData.counts.acknowledgedUserSync || 0} sync / {deviceCommandsData.counts.acknowledgedDeletes} del
                          </span>
                        )}
                      </div>
                      <div className="p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-primary)]">
                        <span className="text-[11px] text-[var(--text-muted)] block">Completed</span>
                        <span className="font-mono font-bold text-emerald-400">{deviceCommandsData.counts.completed}</span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-primary)]">
                        <span className="text-[11px] text-[var(--text-muted)] block">Failed</span>
                        <span className="font-mono font-bold text-[#FF493B]">{deviceCommandsData.counts.failed}</span>
                      </div>
                    </div>

                    {commandsLoading ? (
                      <p className="text-[var(--text-muted)] font-mono">Loading command queue...</p>
                    ) : deviceCommandsData.commands.length === 0 ? (
                      <p className="text-[var(--text-muted)] italic">No ADMS commands queued yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {deviceCommandsData.commands.map((cmd) => (
                          <div key={cmd._id} className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-primary)] flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-[var(--text-primary)]">{cmd.commandType}</span>
                                <span className="font-mono text-[11px] text-[var(--text-muted)]">ID: {cmd.commandId}</span>
                                {cmd.targetPin && (
                                  <span className="font-mono text-[11px] text-sky-300">PIN: {cmd.targetPin}</span>
                                )}
                                <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-[var(--bg-elevated)] text-amber-300 border border-[var(--border-primary)]">
                                  {cmd.status}
                                </span>
                                {Number(cmd.retryCount || 0) > 0 && (
                                  <span className="text-[11px] font-mono text-amber-400">
                                    Retries: {cmd.retryCount}/{cmd.maxRetries ?? 3}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)] mt-1 font-mono">
                                {cmd.createdAt && <span>Queued: {new Date(cmd.createdAt).toLocaleString()}</span>}
                                {cmd.sentAt && <span>Sent: {new Date(cmd.sentAt).toLocaleString()}</span>}
                                {cmd.acknowledgedAt && <span>Ack: {new Date(cmd.acknowledgedAt).toLocaleString()}</span>}
                              </div>
                              {cmd.response && (
                                <p className="text-emerald-300 font-mono text-[11px] mt-1 break-all">
                                  Response: {cmd.response}
                                </p>
                              )}
                              {cmd.error && <p className="text-[#FF6A5E] text-[11px] mt-1">{cmd.error}</p>}
                            </div>
                            {['PENDING', 'SENT'].includes(cmd.status) && (
                              <button
                                type="button"
                                onClick={() => handleCancelCommand(cmd._id)}
                                className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] text-[#FF493B] text-[11px] font-bold uppercase cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {detailTab === 'logs' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <select
                        value={logsCategory}
                        onChange={(e) => {
                          setLogsCategory(e.target.value);
                          setLogsPage(1);
                        }}
                        className="min-h-[36px] px-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-xs text-[var(--text-primary)]"
                      >
                        <option value="ALL">All Categories</option>
                        <option value="HEARTBEAT">Heartbeat</option>
                        <option value="ATTENDANCE_SYNC">Attendance Sync</option>
                        <option value="USER_SYNC">User Sync</option>
                        <option value="CONNECTION_TEST">Connection Test</option>
                        <option value="ERROR">Error</option>
                        <option value="ADMIN_ACTION">Admin Action</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => fetchDeviceLogs(deviceDetail.device._id)}
                        className="min-h-[36px] px-3 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] cursor-pointer"
                      >
                        Refresh Logs
                      </button>
                    </div>

                    {logsLoading ? (
                      <div className="p-6 text-center text-xs text-[var(--text-muted)]">Loading connection logs...</div>
                    ) : logsData.items.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[var(--text-muted)] bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl">
                        No connection or audit logs recorded for this filter.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {logsData.items.map((l) => (
                          <div key={l._id} className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[var(--accent-primary)]">
                                {l.category} {l.action ? `· ${l.action}` : ''}
                              </span>
                              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                {new Date(l.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                              </span>
                            </div>
                            <p className="text-[var(--text-primary)]">{l.message}</p>
                          </div>
                        ))}

                        {logsData.pagination.totalPages > 1 && (
                          <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-muted)]">
                            <span>
                              Page {logsData.pagination.page} of {logsData.pagination.totalPages} ({logsData.pagination.total} logs)
                            </span>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={logsData.pagination.page <= 1}
                                onClick={() => setLogsPage((p) => Math.max(1, p - 1))}
                                className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                              >
                                Previous
                              </button>
                              <button
                                type="button"
                                disabled={logsData.pagination.page >= logsData.pagination.totalPages}
                                onClick={() => setLogsPage((p) => p + 1)}
                                className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── ADD / EDIT DEVICE MODAL ── */}
      {isDeviceModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 -[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !savingDevice && setIsDeviceModalOpen(false)}
        >
          <div
            className="bg-[var(--bg-card)] border-t sm:border border-[var(--border-primary)] rounded-t-xl sm:rounded-xl w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--border-primary)] flex items-center justify-between shrink-0">
              <div>
                <h3 className="mm-page-title text-lg">
                  {editingDevice ? 'Edit Biometric Device' : 'Register Biometric Device'}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Configure basic terminal details and network settings
                </p>
              </div>
              <button
                type="button"
                disabled={savingDevice}
                onClick={() => setIsDeviceModalOpen(false)}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDevice} className="flex-1 flex flex-col min-h-0 text-xs">
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {deviceModalError && (
                  <div className="p-3 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-primary)] text-[var(--text-primary)]">
                    {deviceModalError}
                  </div>
                )}

                {/* Basic Configuration */}
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold text-[var(--text-primary)]">Basic Configuration</h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Branch *</label>
                      <select
                        required
                        value={deviceForm.branchId}
                        onChange={(e) => setDeviceForm({ ...deviceForm, branchId: e.target.value })}
                        className="w-full min-h-[42px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)]"
                      >
                        {branches.map((b) => (
                          <option key={b._id} value={b._id}>{b.name || b.city}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Device Purpose *</label>
                      <select
                        required
                        value={deviceForm.devicePurpose}
                        onChange={(e) => setDeviceForm({ ...deviceForm, devicePurpose: e.target.value })}
                        className="w-full min-h-[42px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)]"
                      >
                        <option value="CHECK_IN">Check-in</option>
                        <option value="CHECK_OUT">Check-out</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Device Name *</label>
                    <input
                      type="text"
                      required
                      value={deviceForm.deviceName}
                      onChange={(e) => setDeviceForm({ ...deviceForm, deviceName: e.target.value })}
                      placeholder="e.g. Main Entrance Terminal"
                      className="w-full min-h-[42px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Manufacturer</label>
                      <input
                        type="text"
                        value={deviceForm.manufacturer}
                        onChange={(e) => setDeviceForm({ ...deviceForm, manufacturer: e.target.value })}
                        placeholder="e.g. eSSL"
                        className="w-full min-h-[42px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Model</label>
                      <input
                        type="text"
                        value={deviceForm.model}
                        onChange={(e) => setDeviceForm({ ...deviceForm, model: e.target.value })}
                        placeholder="e.g. X2008"
                        className="w-full min-h-[42px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Serial Number *</label>
                      <input
                        type="text"
                        required
                        readOnly={Boolean(editingDevice)}
                        disabled={Boolean(editingDevice)}
                        value={deviceForm.serialNumber}
                        onChange={(e) => setDeviceForm({ ...deviceForm, serialNumber: e.target.value })}
                        placeholder="Enter hardware serial number"
                        className="w-full min-h-[42px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)] font-mono disabled:opacity-60"
                      />
                      {editingDevice && (
                        <p className="text-[11px] text-[var(--text-muted)] mt-1">
                          Read-only. To swap physical hardware, use <button type="button" onClick={() => { setIsDeviceModalOpen(false); openReplaceDialog(editingDevice); }} className="text-[var(--accent-primary)] underline cursor-pointer">Replace Device</button>.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Configured Device IP</label>
                      <input
                        type="text"
                        value={deviceForm.localIp}
                        onChange={(e) => setDeviceForm({ ...deviceForm, localIp: e.target.value })}
                        placeholder="e.g. 192.168.1.50"
                        className="w-full min-h-[42px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)] font-mono"
                      />
                      <p className="text-[11px] text-[var(--text-muted)] mt-1">
                        Static LAN IP assigned to this machine. Never overwritten by ADMS heartbeats.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Collapsible Advanced Configuration */}
                <div className="border border-[var(--border-primary)] rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedForm((prev) => !prev)}
                    className="w-full px-4 py-3 bg-[var(--bg-secondary)] flex items-center justify-between text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    <span>Advanced Configuration</span>
                    {showAdvancedForm ? <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" /> : <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />}
                  </button>
                  {showAdvancedForm && (
                    <div className="p-4 space-y-3 border-t border-[var(--border-primary)] bg-[var(--bg-card)]">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Internal Device ID</label>
                          <input
                            type="number"
                            min="1"
                            required
                            value={deviceForm.deviceId}
                            onChange={(e) => setDeviceForm({ ...deviceForm, deviceId: e.target.value })}
                            className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)] font-mono"
                          />
                          <p className="text-[11px] text-[var(--text-muted)] mt-1">Unique numeric ID within this branch.</p>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">MAC Address</label>
                          <input
                            type="text"
                            value={deviceForm.macAddress}
                            onChange={(e) => setDeviceForm({ ...deviceForm, macAddress: e.target.value })}
                            placeholder="aa:bb:cc:dd:ee:ff"
                            className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)] font-mono"
                          />
                          <p className="text-[11px] text-[var(--text-muted)] mt-1">Optional hardware Ethernet MAC address.</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Protocol</label>
                          <select
                            value={deviceForm.communicationProtocol}
                            onChange={(e) => setDeviceForm({ ...deviceForm, communicationProtocol: e.target.value })}
                            className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)]"
                          >
                            <option value="ADMS">ADMS</option>
                            <option value="TCP">TCP</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">ADMS Port</label>
                          <input
                            type="number"
                            min="1"
                            max="65535"
                            value={deviceForm.admsServerPort}
                            onChange={(e) => setDeviceForm({ ...deviceForm, admsServerPort: e.target.value })}
                            className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)] font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">TCP Port</label>
                          <input
                            type="number"
                            min="1"
                            max="65535"
                            value={deviceForm.tcpPort}
                            onChange={(e) => setDeviceForm({ ...deviceForm, tcpPort: e.target.value })}
                            className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)] font-mono"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        ADMS port (typically 8081) is the GymOS Connect listener port; TCP port (typically 4370) is used for local LAN diagnostics.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Fixed Footer */}
              <div className="px-5 py-3.5 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingDevice}
                  onClick={() => setIsDeviceModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-muted)] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingDevice}
                  className="min-h-[40px] px-5 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-solid)] text-white font-medium cursor-pointer disabled:opacity-50"
                >
                  {savingDevice ? 'Saving...' : editingDevice ? 'Save Changes' : 'Register Device'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── DEDICATED REPLACE DEVICE MODAL ── */}
      {replaceModalDevice && (
        <div
          className="fixed inset-0 z-50 bg-black/50 -[2px] flex items-center justify-center p-4"
          onClick={() => {
            if (!replacingDevice) {
              setReplaceModalDevice(null);
              setReplacePreview(null);
              setReplaceConfirmed(false);
            }
          }}
        >
          <div
            className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl max-w-lg w-full max-h-[92dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--border-primary)] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] flex items-center justify-center">
                  <ArrowRightLeft className="w-4 h-4 text-[var(--accent-primary)]" />
                </div>
                <div>
                  <h4 className="mm-page-title text-lg text-[var(--text-primary)]">Replace Biometric Device</h4>
                  <p className="text-xs text-[var(--text-muted)]">Migrate member mappings to replacement hardware</p>
                </div>
              </div>
              <button
                type="button"
                disabled={replacingDevice}
                onClick={() => {
                  setReplaceModalDevice(null);
                  setReplacePreview(null);
                  setReplaceConfirmed(false);
                }}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmReplaceDevice} className="flex-1 flex flex-col min-h-0 text-xs">
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {replaceError && (
                  <div className="p-3 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-primary)] text-[#FF6A5E]">
                    {replaceError}
                  </div>
                )}

                <div className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-2">
                  <span className="text-[11px] font-semibold text-[var(--text-muted)] block">Existing Device</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Name</span>
                      <span className="font-medium text-[var(--text-primary)]">{replacePreview?.deviceName || replaceModalDevice.deviceName}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Serial Number</span>
                      <span className="font-mono text-[var(--text-primary)]">{replacePreview?.serialNumber || replaceModalDevice.serialNumber}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Associated Members</span>
                      <span className="font-mono text-[var(--text-primary)]">
                        {replacePreviewLoading ? 'Loading...' : replacePreview?.associatedMembersCount ?? 0}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Pending Sync Tasks</span>
                      <span className="font-mono text-[var(--text-primary)]">
                        {replacePreviewLoading ? 'Checking...' : replacePreview?.pendingSyncCount ?? 0}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <span className="text-[11px] font-semibold text-[var(--text-primary)] block">Replacement Hardware Details</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">New Serial Number *</label>
                      <input
                        type="text"
                        required
                        value={replaceForm.newSerialNumber}
                        onChange={(e) => setReplaceForm({ ...replaceForm, newSerialNumber: e.target.value })}
                        placeholder="Enter new serial number"
                        className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)] font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">New Local IP Address</label>
                      <input
                        type="text"
                        value={replaceForm.localIp}
                        onChange={(e) => setReplaceForm({ ...replaceForm, localIp: e.target.value })}
                        placeholder="e.g. 192.168.1.55"
                        className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)] font-mono"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Manufacturer</label>
                      <input
                        type="text"
                        value={replaceForm.manufacturer}
                        onChange={(e) => setReplaceForm({ ...replaceForm, manufacturer: e.target.value })}
                        className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Model</label>
                      <input
                        type="text"
                        value={replaceForm.model}
                        onChange={(e) => setReplaceForm({ ...replaceForm, model: e.target.value })}
                        className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Replacement Reason (Optional)</label>
                    <input
                      type="text"
                      value={replaceForm.replacementReason}
                      onChange={(e) => setReplaceForm({ ...replaceForm, replacementReason: e.target.value })}
                      placeholder="e.g. Hardware upgrade or sensor failure"
                      className="w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 text-[var(--text-primary)]"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 leading-relaxed">
                  Historical attendance records, member profiles, and unified member IDs will be preserved, and old device credentials will be revoked without erasing the old physical unit. Physical biometric enrollment on the new machine may still be required.
                </div>

                <label className="flex items-start gap-2.5 text-xs text-[#D4D4D4] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={replaceConfirmed}
                    disabled={replacingDevice}
                    onChange={(e) => setReplaceConfirmed(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-[var(--border-primary)] accent-[#F03B2E] cursor-pointer"
                  />
                  <span>
                    I confirm replacing this biometric device and migrating its active member mappings to the new serial number.
                  </span>
                </label>
              </div>

              <div className="px-5 py-3.5 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={replacingDevice}
                  onClick={() => {
                    setReplaceModalDevice(null);
                    setReplacePreview(null);
                    setReplaceConfirmed(false);
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-muted)] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!replaceConfirmed || replacingDevice}
                  className="min-h-[40px] px-5 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-solid)] disabled:opacity-45 text-white font-medium cursor-pointer"
                >
                  {replacingDevice ? 'Replacing...' : 'Replace Device'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── CONFIRM DIALOG ── */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setConfirmDialog(null)}>
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg max-w-sm w-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h4 className="mm-page-title text-lg">{confirmDialog.title}</h4>
            <p className="text-xs text-[var(--text-muted)]">{confirmDialog.description}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmDialog(null)} className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--bg-elevated)] text-xs font-bold uppercase text-[var(--text-muted)] cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={confirmDialog.onConfirm} className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--accent-solid)] text-xs font-bold uppercase text-white cursor-pointer">
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── DELETE DEVICE CONFIRMATION DIALOG ── */}
      {deleteModalDevice && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingDevice) {
              setDeleteModalDevice(null);
              setDeletePreview(null);
              setDeleteConfirmed(false);
            }
          }}
        >
          <div
            className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg max-w-lg w-full p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[var(--accent-solid)]/15 border border-[var(--accent-primary)]/35 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4 text-[#FF493B]" />
                </div>
                <div>
                  <h4 className="mm-page-title text-lg text-[var(--text-primary)]">Delete Biometric Device</h4>
                  <p className="text-xs text-[var(--text-muted)]">Review device details before removing this registration</p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingDevice}
                onClick={() => {
                  setDeleteModalDevice(null);
                  setDeletePreview(null);
                  setDeleteConfirmed(false);
                }}
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Device Name</span>
                <span className="font-semibold text-[var(--text-primary)] text-right">
                  {deletePreview?.deviceName || deleteModalDevice.deviceName}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Serial Number</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {deletePreview?.serialNumber || deleteModalDevice.serialNumber}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Branch</span>
                <span className="text-[var(--text-primary)]">
                  {deletePreview?.branchName || deleteModalDevice.branchId?.name || 'Branch'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">IP Address</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {deletePreview?.ipAddress || deleteModalDevice.localIp || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3 items-center">
                <span className="text-[var(--text-muted)]">Connection Status</span>
                <span className="font-mono font-bold text-[var(--text-primary)]">
                  {deletePreview?.connectionStatus || deleteModalDevice.effectiveStatus || 'OFFLINE'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Associated Members</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {deletePreviewLoading ? 'Loading...' : deletePreview?.associatedMembersCount ?? 0}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Pending Synchronization</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {deletePreviewLoading
                    ? 'Checking...'
                    : (deletePreview?.pendingSyncCount ?? 0) > 0
                      ? `${deletePreview.pendingSyncCount} pending`
                      : 'None pending'}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-primary)]/30 text-xs text-[var(--text-primary)] leading-relaxed">
              Deleting this device will remove it from your GymOS account and stop future attendance synchronization. Existing member profiles, biometric attendance history, and financial records will remain unaffected.
            </div>

            <label className="flex items-start gap-2.5 text-xs text-[#D4D4D4] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={deleteConfirmed}
                disabled={deletingDevice}
                onChange={(e) => setDeleteConfirmed(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-[var(--border-primary)] accent-[#F03B2E] cursor-pointer"
              />
              <span>
                I confirm that I want to delete this device registration from GymOS. Stored data on the physical biometric machine will not be erased.
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingDevice}
                onClick={() => {
                  setDeleteModalDevice(null);
                  setDeletePreview(null);
                  setDeleteConfirmed(false);
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-bold uppercase text-[var(--text-muted)] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!deleteConfirmed || deletingDevice}
                onClick={handleConfirmDeleteDevice}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold uppercase text-white inline-flex items-center gap-2 cursor-pointer"
              >
                {deletingDevice ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Device
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ── GUIDED 8-STEP BIOMETRIC ONBOARDING WIZARD ── */}
      <BiometricOnboardingWizard
        isOpen={isWizardOpen}
        onClose={() => {
          setIsWizardOpen(false);
          setWizardDraftDevice(null);
        }}
        branches={branches}
        initialDevice={wizardDraftDevice}
        onCompleted={fetchDevices}
        showToast={showToast}
      />
      <BiometricDeviceSetupWizard
        isOpen={isSetupWizardOpen}
        onClose={() => setIsSetupWizardOpen(false)}
        initialBranchId={branchFilter !== 'ALL' ? branchFilter : ''}
        onSuccess={() => fetchDevices()}
        onOpenDoorAccess={(dev) => dev?._id && openDeviceDetail(dev._id)}
        onNavigate={onNavigate}
        onNavigateTab={setActiveTab}
      />
    </div>
  );
}
