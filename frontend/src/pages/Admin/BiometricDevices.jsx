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
} from 'lucide-react';
import biometricService from '../../services/biometricService.js';
import adminService from '../../services/adminService.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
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

const getStatusPill = (effectiveStatus) => {
  switch (effectiveStatus) {
    case 'ONLINE':
      return {
        dot: 'bg-emerald-400',
        cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
        label: 'ONLINE (Healthy)',
      };
    case 'SYNCING':
    case 'CONNECTING':
      return {
        dot: 'bg-amber-400 animate-pulse',
        cls: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
        label: effectiveStatus,
      };
    case 'DISABLED':
      return {
        dot: 'bg-[#9CA0A8]',
        cls: 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]',
        label: 'DISABLED',
      };
    case 'ERROR':
      return {
        dot: 'bg-[#F03B2E]',
        cls: 'bg-[#F03B2E]/15 text-[#FF493B] border-[#F03B2E]/35',
        label: 'ERROR',
      };
    case 'OFFLINE':
    default:
      return {
        dot: 'bg-[#F03B2E]',
        cls: 'bg-[#F03B2E]/15 text-[#FF493B] border-[#F03B2E]/35',
        label: 'OFFLINE / NOT CONNECTED',
      };
  }
};

const VALID_TABS = new Set(['devices', 'enrollments', 'access-control', 'attendance', 'diagnostics']);
const VALID_ENROLLMENT_SUBS = new Set(['requests', 'manual', 'migration']);

export default function BiometricDevices({ onNavigate = null }) {
  const { branches, selectedBranch } = useAdmin();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'devices';
  const normalizedTab =
    rawTab === 'controllers'
      ? 'access-control'
      : rawTab === 'bridges'
        ? 'diagnostics'
        : rawTab === 'manual' || rawTab === 'migration'
          ? 'enrollments'
          : VALID_TABS.has(rawTab)
            ? rawTab
            : 'devices';
  const rawSub = searchParams.get('sub') || (rawTab === 'manual' ? 'manual' : rawTab === 'migration' ? 'migration' : 'requests');
  const activeTab = normalizedTab;
  const enrollmentSubTab = VALID_ENROLLMENT_SUBS.has(rawSub) ? rawSub : 'requests';

  const setActiveTab = useCallback(
    (nextTab, nextSub = null) => {
      const targetTab = VALID_TABS.has(nextTab) ? nextTab : 'devices';
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('tab', targetTab);
      if (targetTab === 'enrollments') {
        nextParams.set('sub', VALID_ENROLLMENT_SUBS.has(nextSub) ? nextSub : enrollmentSubTab);
      } else {
        nextParams.delete('sub');
      }
      setSearchParams(nextParams);
    },
    [searchParams, setSearchParams, enrollmentSubTab]
  );

  const setEnrollmentSubTab = useCallback(
    (sub) => {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('tab', 'enrollments');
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
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  const [deleteModalDevice, setDeleteModalDevice] = useState(null);
  const [deletePreview, setDeletePreview] = useState(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deletingDevice, setDeletingDevice] = useState(false);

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
  const [accessSyncStatus, setAccessSyncStatus] = useState(null);
  const [reconcilingAccess, setReconcilingAccess] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState('overview'); // 'overview' | 'mappings' | 'logs'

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

  // Visibility-aware polling (every 10 seconds when tab is visible)
  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchDevices();
      if (activeTab === 'attendance') fetchAttendance();
    }, 10000);
    return () => clearInterval(timer);
  }, [autoRefresh, activeTab, fetchDevices, fetchAttendance]);

  const openDeviceDetail = async (id) => {
    setSelectedDeviceId(id);
    setDetailLoading(true);
    setDetailTab('overview');
    try {
      const [detailRes, clientsRes, syncRes] = await Promise.all([
        biometricService.getDeviceDetails(id),
        adminService.getClients({ limit: 100 }).catch(() => ({ clients: [] })),
        biometricService.getDeviceAccessSyncStatus(id).catch(() => null),
      ]);
      setDeviceDetail(detailRes);
      setClientsList(clientsRes.clients || []);
      setAccessSyncStatus(syncRes);
    } catch (err) {
      setSelectedDeviceId(null);
      showToast('error', err.message || 'Failed to load device details');
    } finally {
      setDetailLoading(false);
    }
  };

  const openAddModal = () => {
    setIsSetupWizardOpen(true);
  };

  const openEditModal = (d) => {
    setEditingDevice(d);
    setDeviceModalError(null);
    setDeviceForm({
      branchId: d.branchId?._id || d.branchId || '',
      deviceName: d.deviceName || '',
      devicePurpose: d.devicePurpose || 'CHECK_IN',
      manufacturer: d.manufacturer || '',
      model: d.model || '',
      serialNumber: d.serialNumber || '',
      deviceId: d.deviceId || '',
      macAddress: d.macAddress || '',
      localIp: d.localIp || '',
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

  const executeSaveDevice = async () => {
    setDeviceModalError(null);
    setSavingDevice(true);
    try {
      if (editingDevice) {
        const res = await biometricService.updateDevice(editingDevice._id, deviceForm);
        if (res?.replaced) {
          const migrated = res?.migrationSummary?.migratedCount || 0;
          showToast(
            'success',
            `Device replaced (${migrated} PIN mappings migrated). Physical face enrollment on the new device may be required.`
          );
          if (selectedDeviceId && editingDevice?._id === selectedDeviceId && res?.device?._id) {
            setSelectedDeviceId(res.device._id);
          }
        } else {
          showToast('success', 'Device configuration updated.');
        }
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
      const oldSn = String(editingDevice.serialNumber || '').trim().toUpperCase();
      const newSn = String(deviceForm.serialNumber || '').trim().toUpperCase();
      if (oldSn && newSn && oldSn !== newSn) {
        setConfirmDialog({
          title: 'Confirm Physical Device Replacement',
          description: `Changing the serial number from ${oldSn} to ${newSn} will mark ${oldSn} as REPLACED, register ${newSn} as a new active device, and migrate compatible PIN mappings while preserving attendance history. Physical face enrollment on the new hardware may still be required.`,
          confirmLabel: 'Replace Device',
          onConfirm: () => {
            setConfirmDialog(null);
            executeSaveDevice();
          },
        });
        return;
      }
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
          <h1 className="text-2xl font-semibold tracking-tight text-[#F5F5F7]">Biometric Devices</h1>
          <p className="text-xs sm:text-sm text-[#9CA0A8] mt-1">
            Manage biometric devices, member enrollment, attendance and physical access control across your gym branches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            title={autoRefresh ? 'Pause automatic refresh' : 'Resume automatic refresh'}
            className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium border border-[#2A2A32] bg-[#16161A] text-[#9CA0A8] hover:text-[#F5F5F7] inline-flex items-center gap-2 cursor-pointer"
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
            className="min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7] inline-flex items-center gap-2 cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#F03B2E]" />
            <span>Setup Guide</span>
          </button>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/admin/migration?scenario=DEVICE_ONLY')}
              className="min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-[#16161A] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7] inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Import existing biometric users</span>
            </button>
          )}

          <button
            type="button"
            onClick={openAddModal}
            className="min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-[#D62E1F] hover:bg-[#B82518] text-white inline-flex items-center gap-2 cursor-pointer"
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
              : 'bg-[#F03B2E]/10 border-[#F03B2E]/40 text-[#FF6A5E]'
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
          { label: 'Total Devices', value: summary.totalDevices ?? 0, tone: 'text-[#F5F5F7]' },
          { label: 'Online Devices', value: summary.online ?? 0, tone: 'text-emerald-400' },
          { label: 'Offline Devices', value: summary.offline ?? 0, tone: 'text-[#FF6A5E]' },
          { label: "Today's Biometric Scans", value: summary.attendanceToday ?? 0, tone: 'text-[#F5F5F7]' },
        ].map((k, idx) => (
          <div key={idx} className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-3.5">
            <span className="text-xs text-[#9CA0A8] block">{k.label}</span>
            <span className={`text-xl font-semibold tabular-nums mt-1 block ${k.tone}`}>{k.value}</span>
          </div>
        ))}
      </div>

      {/* 4. Consolidated 5-Tab Navigation */}
      <div className="border-b border-[#24242C] overflow-x-auto">
        <nav aria-label="Biometric sections" className="flex items-center gap-1 min-w-max">
          {[
            { key: 'devices', label: `Devices (${devices.length})` },
            { key: 'enrollments', label: 'Enrollments' },
            { key: 'access-control', label: 'Access Control' },
            { key: 'attendance', label: 'Attendance' },
            { key: 'diagnostics', label: 'Diagnostics' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              aria-current={activeTab === t.key ? 'page' : undefined}
              className={`min-h-[42px] px-4 py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === t.key
                  ? 'border-[#D62E1F] text-[#F5F5F7]'
                  : 'border-transparent text-[#9CA0A8] hover:text-[#F5F5F7]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {/* ── DIAGNOSTICS TAB (ADMS Bridge & Technical Controls) ── */}
      {activeTab === 'diagnostics' && (
        <div className="space-y-4">
          {bridgeState && (
            <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      bridgeState.connected ? 'bg-emerald-400' : 'bg-[#F03B2E]'
                    }`}
                  />
                  <span className="text-xs font-mono font-semibold text-[#F5F5F7]">
                    ADMS Bridge Status:{' '}
                    <span className={bridgeState.connected ? 'text-emerald-400' : 'text-[#FF6A5E]'}>
                      {bridgeState.status}
                    </span>
                  </span>
                </div>
                <span className="text-xs font-mono text-[#9CA0A8]">
                  {bridgeState.lastBridgeHeartbeatAt
                    ? `Last heartbeat: ${new Date(bridgeState.lastBridgeHeartbeatAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`
                    : 'No heartbeat received yet'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="bg-[#111114] rounded-lg border border-[#24242C] p-2.5">
                  <span className="text-[#9CA0A8] text-[11px] block">Backend URL</span>
                  <span className="text-[#F5F5F7] font-mono break-all">{bridgeState.backendUrl || 'Not available'}</span>
                </div>
                <div className="bg-[#111114] rounded-lg border border-[#24242C] p-2.5">
                  <span className="text-[#9CA0A8] text-[11px] block">Queue Pending</span>
                  <span className="text-[#F5F5F7] font-mono font-semibold">
                    {typeof bridgeState.queuePending === 'number' ? bridgeState.queuePending : 'Not available'}
                  </span>
                </div>
                <div className="bg-[#111114] rounded-lg border border-[#24242C] p-2.5">
                  <span className="text-[#9CA0A8] text-[11px] block">Queue Failed</span>
                  <span className="text-[#F5F5F7] font-mono font-semibold">
                    {typeof bridgeState.queueFailed === 'number' ? bridgeState.queueFailed : 'Not available'}
                  </span>
                </div>
                <div className="bg-[#111114] rounded-lg border border-[#24242C] p-2.5">
                  <span className="text-[#9CA0A8] text-[11px] block">Bridge Port</span>
                  <span className="text-[#F5F5F7] font-mono">{bridgeState.bridgePort || 8081}</span>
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
          <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl py-12 text-center text-xs text-[#9CA0A8]">
            Loading biometric hardware status...
          </div>
        ) : devices.length === 0 ? (
          <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl py-12 px-4 text-center space-y-3">
            <Fingerprint className="w-8 h-8 text-[#F03B2E] mx-auto" />
            {!hasActiveConnect ? (
              <>
                <h3 className="text-base font-semibold text-[#F5F5F7]">
                  Connect your gym&apos;s biometric devices
                </h3>
                <p className="text-xs sm:text-sm text-[#9CA0A8] max-w-md mx-auto">
                  Install GymOS Connect on your gym&apos;s computer to enable automated attendance and biometric device management.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsSetupWizardOpen(true)}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-xs sm:text-sm font-medium cursor-pointer"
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
                    className="min-h-[40px] px-4 py-2 rounded-lg border border-[#2A2A32] bg-[#1E1E24] hover:bg-[#2A2A32] text-[#F5F5F7] text-xs sm:text-sm font-medium cursor-pointer"
                  >
                    Download GymOS Connect
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-base font-semibold text-[#F5F5F7]">Add your first biometric device</h3>
                <p className="text-xs sm:text-sm text-[#9CA0A8] max-w-md mx-auto">
                  Your gym computer is connected. Register a biometric device to start managing attendance and access.
                </p>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-xs sm:text-sm font-medium cursor-pointer"
                >
                  Add Device
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {devices.map((d) => {
              const pill = getStatusPill(d.effectiveStatus);
              return (
                <div
                  key={d._id}
                  onClick={() => openDeviceDetail(d._id)}
                  className="bg-[#16161A] hover:bg-[#1E1E24] border border-[#2A2A32] hover:border-[#F03B2E] rounded-2xl p-5 space-y-4 transition-all cursor-pointer flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                          <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold">
                            {d.branchId?.city || 'Branch'} • ID #{d.deviceId}
                          </span>
                          <span
                            className={`text-[11px] font-mono uppercase font-bold px-2 py-0.5 rounded-full border ${
                              d.devicePurpose === 'CHECK_OUT'
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                            }`}
                          >
                            {d.devicePurpose === 'CHECK_OUT' ? 'CHECK-OUT' : 'CHECK-IN'}
                          </span>
                        </div>
                        <h3 className="font-display text-lg font-bold uppercase text-[#F5F5F7]">
                          {d.deviceName}
                        </h3>
                        <p className="text-xs text-[#9CA0A8]">
                          {d.manufacturer} {d.model} • SN: <span className="font-mono">{d.serialNumber}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-bold border whitespace-nowrap ${pill.cls}`}>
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
                            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#9CA0A8] hover:text-[#F5F5F7] transition-colors cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                          {openActionMenuId === d._id && (
                            <div
                              role="menu"
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-full mt-1.5 z-30 w-52 bg-[#16161A] border border-[#2A2A32] rounded-xl shadow-2xl py-1.5 overflow-hidden"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  openDeviceDetail(d._id);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[#F5F5F7] hover:bg-[#1E1E24] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 text-[#9CA0A8]" />
                                View Device Details
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  openEditModal(d);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[#F5F5F7] hover:bg-[#1E1E24] cursor-pointer"
                              >
                                <Edit className="w-3.5 h-3.5 text-[#9CA0A8]" />
                                Edit Device
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  handleTestConnection(d._id);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[#F5F5F7] hover:bg-[#1E1E24] cursor-pointer"
                              >
                                <Wifi className="w-3.5 h-3.5 text-[#9CA0A8]" />
                                Test Connection
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  handleSyncDevice(d._id);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[#F5F5F7] hover:bg-[#1E1E24] cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5 text-[#9CA0A8]" />
                                Sync Device
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  requestToggleDevice(d);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-medium text-[#F5F5F7] hover:bg-[#1E1E24] cursor-pointer"
                              >
                                <Power className="w-3.5 h-3.5 text-[#9CA0A8]" />
                                {d.isActive ? 'Disconnect Device' : 'Reconnect Device'}
                              </button>
                              <div className="my-1 border-t border-[#2A2A32]" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => openDeleteDialog(d)}
                                className="w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-left text-xs font-semibold text-[#FF493B] hover:bg-[#F03B2E]/15 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-[#FF493B]" />
                                Delete Device
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-[#111114] border border-[#1E1E24] text-xs space-y-1">
                      <div className="flex justify-between">
                        <span className="text-[#9CA0A8]">Last Seen</span>
                        <span className="font-mono text-[#F5F5F7]">{formatLastSeen(d.lastSeenAt, d.lastSeenSecondsAgo)}</span>
                      </div>
                      {d.lastDeviceHeartbeatAt && d.lastDeviceHeartbeatAt !== d.lastSeenAt && (
                        <div className="flex justify-between">
                          <span className="text-[#9CA0A8]">Device Heartbeat</span>
                          <span className="font-mono text-[#F5F5F7]">{formatLastSeen(d.lastDeviceHeartbeatAt)}</span>
                        </div>
                      )}
                      {d.lastAdmsRequest && (
                        <div className="flex justify-between gap-2">
                          <span className="text-[#9CA0A8] shrink-0">Last ADMS Req</span>
                          <span className="font-mono text-[#9CA0A8] truncate text-right">{d.lastAdmsRequest}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-[#9CA0A8]">Today Check-ins</span>
                        <span className="font-mono font-bold text-[#F03B2E]">{d.todayAttendanceCount || 0}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#9CA0A8]">Protocol / Port</span>
                        <span className="font-mono text-[#9CA0A8]">
                          {d.communicationProtocol} : {d.admsServerPort}
                        </span>
                      </div>
                    </div>

                    {(d.effectiveStatus === 'OFFLINE' || d.effectiveStatus === 'ERROR') && (
                      <div className="p-2.5 rounded-lg bg-[#F03B2E]/10 border border-[#F03B2E]/30 text-[11px] text-[#FF6A5E] space-y-1">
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

                  <div className="flex items-center gap-2 pt-2 border-t border-[#1E1E24]" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => handleTestConnection(d._id)}
                      className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[11px] font-bold uppercase text-[#F5F5F7] cursor-pointer"
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSyncDevice(d._id)}
                      className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[11px] font-bold uppercase text-[#F5F5F7] cursor-pointer"
                    >
                      Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => openDeviceDetail(d._id)}
                      className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#F03B2E]/15 hover:bg-[#F03B2E]/25 border border-[#F03B2E]/35 text-[11px] font-bold uppercase text-[#F5F5F7] cursor-pointer"
                    >
                      Manage
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* ── BIOMETRIC ATTENDANCE TAB ── */}
      {activeTab === 'attendance' && (
        <div className="space-y-4">
          <div className="bg-[#111114] border border-[#2A2A32] rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#9CA0A8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={attSearch}
                onChange={(e) => {
                  setAttSearch(e.target.value);
                  setAttPage(1);
                }}
                placeholder="Search name, MM ID, Bio ID..."
                className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-[#16161A] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7]"
              />
            </div>

            <input
              type="date"
              value={attDate}
              onChange={(e) => {
                setAttDate(e.target.value);
                setAttPage(1);
              }}
              className="w-full min-h-[44px] px-3 py-2 bg-[#16161A] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7] font-mono"
            />

            <select
              value={attDeviceId}
              onChange={(e) => {
                setAttDeviceId(e.target.value);
                setAttPage(1);
              }}
              className="w-full min-h-[44px] px-3 py-2 bg-[#16161A] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7]"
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
              className="w-full min-h-[44px] px-3 py-2 bg-[#16161A] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7]"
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
              className="w-full min-h-[44px] px-3 py-2 bg-[#16161A] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7]"
            >
              <option value="ALL">All Attendance Status</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="FLAGGED_EXPIRED">FLAGGED_EXPIRED</option>
              <option value="FLAGGED_SUSPENDED">FLAGGED_SUSPENDED</option>
              <option value="FLAGGED_NO_MEMBERSHIP">FLAGGED_NO_MEMBERSHIP</option>
              <option value="UNMAPPED_USER">UNMAPPED_USER</option>
            </select>
          </div>

          <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl overflow-hidden">
            {attLoading ? (
              <div className="py-12 text-center text-xs text-[#9CA0A8]">Loading biometric attendance...</div>
            ) : attRecords.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#9CA0A8] italic">
                No biometric attendance events recorded for this date and filter selection.
              </div>
            ) : (
              <>
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#2A2A32] bg-[#111114] text-[11px] font-mono uppercase text-[#9CA0A8]">
                        <th className="py-3 px-4">Member</th>
                        <th className="py-3 px-4">Member ID</th>
                        <th className="py-3 px-4">Branch</th>
                        <th className="py-3 px-4">Device</th>
                        <th className="py-3 px-4">Verification</th>
                        <th className="py-3 px-4">Check-in Time</th>
                        <th className="py-3 px-4">Membership</th>
                        <th className="py-3 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E1E24]">
                      {attRecords.map((r) => (
                        <tr key={r.id} className="hover:bg-[#1E1E24]">
                          <td className="py-3 px-4 font-bold text-[#F5F5F7]">{r.memberName}</td>
                          <td className="py-3 px-4 font-mono text-[#F03B2E] font-bold">{r.memberId}</td>
                          <td className="py-3 px-4">{r.branch}</td>
                          <td className="py-3 px-4 text-[#9CA0A8]">{r.device}</td>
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

                <div className="lg:hidden divide-y divide-[#1E1E24]">
                  {attRecords.map((r) => (
                    <div key={r.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#F5F5F7]">{r.memberName}</span>
                        <span className="font-mono font-bold text-[#F03B2E]">{r.memberId}</span>
                      </div>
                      <div className="flex items-center justify-between text-[#9CA0A8] font-mono text-[11px]">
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
                        <span className="text-[11px] font-mono text-[#9CA0A8]">Membership: {r.membershipStatus}</span>
                        <span className="text-[11px] font-mono font-bold text-amber-400">{r.attendanceStatus}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {attTotalPages > 1 && (
              <div className="px-4 py-3 border-t border-[#2A2A32] flex items-center justify-between text-xs text-[#9CA0A8]">
                <span>Total: {attTotal} • Page {attPage} of {attTotalPages}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={attPage <= 1}
                    onClick={() => setAttPage((p) => p - 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-[#1E1E24] border border-[#2A2A32] disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={attPage >= attTotalPages}
                    onClick={() => setAttPage((p) => p + 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-[#1E1E24] border border-[#2A2A32] disabled:opacity-40"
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
                    ? 'bg-[#D62E1F] text-white border-[#D62E1F]'
                    : 'bg-[#16161A] text-[#9CA0A8] border-[#2A2A32] hover:text-[#F5F5F7]'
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
                <div key={idx} className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">{k.label}</span>
                  <span className="text-xl font-bold font-mono text-[#F5F5F7] mt-1 block">{k.value}</span>
                </div>
              ))}
            </div>
          )}

          <div className="bg-[#111114] border border-[#2A2A32] rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={enrSearch}
              onChange={(e) => setEnrSearch(e.target.value)}
              placeholder="Search member name, Client ID (MM...), phone, Bio ID..."
              className="min-h-[44px] px-3.5 py-2 bg-[#16161A] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7]"
            />
            <select
              value={enrStatusFilter}
              onChange={(e) => setEnrStatusFilter(e.target.value)}
              className="min-h-[44px] px-3 py-2 bg-[#16161A] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7]"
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

          <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl overflow-hidden">
            {enrLoading ? (
              <div className="py-12 text-center text-xs text-[#9CA0A8]">Loading enrollment requests...</div>
            ) : enrollments.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#9CA0A8] italic">
                No biometric enrollment requests match the selected filters.
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#2A2A32] bg-[#111114] text-[11px] font-mono uppercase text-[#9CA0A8]">
                        <th className="py-3 px-4">Member</th>
                        <th className="py-3 px-4">Client ID</th>
                        <th className="py-3 px-4">Branch</th>
                        <th className="py-3 px-4">Method</th>
                        <th className="py-3 px-4">Capture</th>
                        <th className="py-3 px-4">Device Status</th>
                        <th className="py-3 px-4">Overall</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E1E24]">
                      {enrollments.map((enr) => (
                        <tr key={enr._id} className="hover:bg-[#1E1E24]">
                          <td className="py-3 px-4 font-bold text-[#F5F5F7]">{enr.clientProfileId?.name || '—'}</td>
                          <td className="py-3 px-4 font-mono text-[#F03B2E] font-bold">{enr.clientProfileId?.clientId || '—'}</td>
                          <td className="py-3 px-4">{enr.branchId?.city || '—'}</td>
                          <td className="py-3 px-4 font-mono">{enr.enrollmentMethod}</td>
                          <td className="py-3 px-4 font-mono">{enr.mobileCaptureStatus}</td>
                          <td className="py-3 px-4 font-mono">{enr.deviceEnrollmentStatus}</td>
                          <td className="py-3 px-4 font-mono font-bold text-amber-400">{enr.status}</td>
                          <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleOpenEnrollmentDetail(enr._id)}
                              className="px-2.5 py-1 rounded bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7] text-[11px] font-bold uppercase cursor-pointer"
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
                                  className="px-2.5 py-1 rounded bg-[#F03B2E]/20 text-[#FF493B] border border-[#F03B2E]/40 text-[11px] font-bold uppercase cursor-pointer"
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
                                className="px-2.5 py-1 rounded bg-[#F03B2E] hover:bg-[#FF493B] text-white text-[11px] font-bold uppercase cursor-pointer"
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
                <div className="lg:hidden divide-y divide-[#1E1E24]">
                  {enrollments.map((enr) => (
                    <div key={enr._id} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#F5F5F7]">{enr.clientProfileId?.name || '—'}</span>
                        <span className="font-mono font-bold text-[#F03B2E]">{enr.clientProfileId?.clientId || '—'}</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#9CA0A8]">
                        <span>{enr.branchId?.city || '—'} • {enr.enrollmentMethod}</span>
                        <span className="text-amber-400 font-bold">{enr.status}</span>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEnrollmentDetail(enr._id)}
                          className="min-h-[38px] px-3 py-1 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-[#F5F5F7] text-[11px] font-bold uppercase cursor-pointer"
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
                              className="min-h-[38px] px-3 py-1 rounded-lg bg-[#F03B2E]/20 text-[#FF493B] border border-[#F03B2E]/40 text-[11px] font-bold uppercase cursor-pointer"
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
              <div className="px-4 py-3 border-t border-[#2A2A32] flex items-center justify-between text-xs text-[#9CA0A8]">
                <span>Total: {enrTotal} • Page {enrPage} of {enrTotalPages}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={enrPage <= 1}
                    onClick={() => setEnrPage((p) => p - 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-[#1E1E24] border border-[#2A2A32] disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={enrPage >= enrTotalPages}
                    onClick={() => setEnrPage((p) => p + 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-[#1E1E24] border border-[#2A2A32] disabled:opacity-40"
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
          <form onSubmit={handleManualEnroll} className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5 space-y-4 text-xs">
            <div>
              <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold block">METHOD A &amp; B</span>
              <h3 className="mm-page-title text-lg">PHYSICAL &amp; REMOTE ENROLLMENT</h3>
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Search &amp; Select Member *</label>
              <input
                type="text"
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                placeholder="Search by Client ID (MM...), name, phone, or email..."
                className="w-full min-h-[40px] mb-2 bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
              />
              <select
                required
                value={manualForm.clientProfileId}
                onChange={(e) => setManualForm({ ...manualForm, clientProfileId: e.target.value })}
                className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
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
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Biometric Device *</label>
                <select
                  required
                  value={manualForm.deviceId}
                  onChange={(e) => setManualForm({ ...manualForm, deviceId: e.target.value })}
                  className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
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
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Biometric User ID (Uses Member ID if blank)</label>
                <input
                  type="text"
                  value={manualForm.biometricUserId}
                  onChange={(e) => setManualForm({ ...manualForm, biometricUserId: e.target.value })}
                  placeholder="Uses Member ID automatically (e.g. 1001)"
                  className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Capture Type</label>
                <select
                  value={manualForm.captureType}
                  onChange={(e) => setManualForm({ ...manualForm, captureType: e.target.value })}
                  className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
                >
                  <option value="FACE">Face</option>
                  <option value="FINGERPRINT">Fingerprint</option>
                  <option value="BOTH">Face + Fingerprint</option>
                </select>
              </div>
              <label className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-[#111114] border border-[#2A2A32] text-[#F5F5F7] cursor-pointer self-end">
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
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#F03B2E] hover:bg-[#FF493B] text-white font-bold uppercase cursor-pointer"
              >
                {manualBusy ? 'Saving...' : 'Confirm Physical Face Enrollment'}
              </button>
              <button
                type="button"
                disabled={manualBusy}
                onClick={handleRemoteEnroll}
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7] font-bold uppercase cursor-pointer"
              >
                Initiate Remote Face Enrollment
              </button>
            </div>
          </form>

          <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5 space-y-3 text-xs text-[#9CA0A8]">
            <h4 className="font-display text-base font-bold uppercase text-[#F5F5F7]">
              eSSL X2008 Physical Enrollment Guide
            </h4>
            <ol className="space-y-2 list-decimal list-inside leading-relaxed">
              <li>Select the member and branch device on the left.</li>
              <li>On the physical eSSL X2008, open <strong>Menu → User Mgt → New User</strong>.</li>
              <li>Enter the exact <strong>Biometric User ID</strong> shown/assigned in your workspace.</li>
              <li>Capture the member&apos;s <strong>Face (Face VX3.5)</strong> or <strong>Fingerprint (Finger VX10.0)</strong> on the terminal and save.</li>
              <li>Click <strong>Confirm Physical Face Enrollment</strong> to store the permanent Member ↔ Biometric ID mapping.</li>
            </ol>
            <p className="text-[11px] text-[#9CA0A8] pt-2 border-t border-[#1E1E24]">
              Note: Standard ADMS push firmware (ZMM510-NF24VB-Ver1.3.13) does not support remote unattended face capture; clicking Remote Enrollment will honestly report firmware capability.
            </p>
          </div>
        </div>
          )}

          {/* ── EXISTING BIOMETRIC USERS MIGRATION SUB-TAB ── */}
          {enrollmentSubTab === 'migration' && (
        <div className="space-y-4">
          <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold block">NON-DESTRUCTIVE MIGRATION</span>
                <h3 className="mm-page-title text-lg">EXISTING DEVICE USERS MIGRATION</h3>
                <p className="text-[#9CA0A8] mt-1">
                  Automatically loads users discovered from the device&apos;s ADMS OPERLOG. Review match suggestions, run a dry-run check, and confirm mappings in MongoDB without modifying X2008 templates.
                </p>
              </div>
              <button
                type="button"
                disabled={migBusy || !migDeviceId}
                onClick={() => loadMigrationPreview(migDeviceId, migFilter, migSearch)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7] font-bold uppercase inline-flex items-center gap-2 cursor-pointer shrink-0"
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
                className="min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
              >
                <option value="">Select Target Device</option>
                {devices.map((d) => (
                  <option key={d._id} value={d._id}>{d.branchId?.city} — {d.deviceName}</option>
                ))}
              </select>

              <select
                value={migFilter}
                onChange={(e) => setMigFilter(e.target.value)}
                className="min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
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
                className="min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
              />
            </div>
          </div>

          {migPreview && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Discovered</span>
                  <span className="text-xl font-bold font-mono text-[#F5F5F7]">{migPreview.summary.totalDiscovered}</span>
                </div>
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Mapped</span>
                  <span className="text-xl font-bold font-mono text-emerald-400">{migPreview.summary.mappedCount}</span>
                </div>
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Unmapped</span>
                  <span className="text-xl font-bold font-mono text-amber-400">{migPreview.summary.unmappedCount}</span>
                </div>
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Duplicates</span>
                  <span className="text-xl font-bold font-mono text-amber-300">{migPreview.summary.potentialDuplicatesCount}</span>
                </div>
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-3.5">
                  <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Conflicts</span>
                  <span className="text-xl font-bold font-mono text-[#FF493B]">{migPreview.summary.conflictsCount}</span>
                </div>
              </div>

              {Object.values(migSelectedPins).some(Boolean) && (
                <div className="bg-[#16161A] border border-[#F03B2E]/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <span className="font-mono text-[#F5F5F7]">
                    <strong>{Object.values(migSelectedPins).filter(Boolean).length}</strong> user(s) selected for bulk mapping
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={migBusy}
                      onClick={() => handleBulkMapMigration(true)}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7] font-bold uppercase cursor-pointer"
                    >
                      Dry Run Validation
                    </button>
                    <button
                      type="button"
                      disabled={migBusy}
                      onClick={() => handleBulkMapMigration(false)}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#F03B2E] hover:bg-[#FF493B] text-white font-bold uppercase cursor-pointer"
                    >
                      Confirm Bulk Mapping
                    </button>
                  </div>
                </div>
              )}

              {migBulkReport && (
                <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#F03B2E] uppercase">
                      {migBulkReport.dryRun ? 'Dry-Run Reconciliation Report' : 'Bulk Migration Report'}
                    </span>
                    <button type="button" onClick={() => setMigBulkReport(null)} className="text-[#9CA0A8] hover:text-white">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-[#9CA0A8]">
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

              <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl overflow-hidden">
                {migPreview.users.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#9CA0A8] italic">
                    No discovered device users match the current filter. When the X2008 pushes OPERLOG user records, they appear here automatically.
                  </div>
                ) : (
                  <div className="divide-y divide-[#1E1E24]">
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
                              <span className="font-mono font-bold text-[#F03B2E]">PIN: {u.biometricUserId}</span>
                              <span className="font-bold text-[#F5F5F7]">{u.deviceUserName || '(No Device Name)'}</span>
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
                                        : 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]'
                                  }`}
                                >
                                  Match: {u.confidence}
                                </span>
                              )}
                              {u.hasConflict && (
                                <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-[#F03B2E]/15 text-[#FF493B] border border-[#F03B2E]/35">
                                  CONFLICT: {u.conflictReason}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#9CA0A8]">
                              {u.branchName} • {u.deviceName}
                              {u.mappedClient && (
                                <> → Mapped to <strong className="text-[#F5F5F7]">{u.mappedClient.clientId} {u.mappedClient.name}</strong></>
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
                              className="min-h-[38px] max-w-[260px] bg-[#111114] border border-[#2A2A32] rounded-lg px-2.5 text-xs text-[#F5F5F7]"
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
                              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F03B2E] hover:bg-[#FF493B] text-white text-[11px] font-bold uppercase cursor-pointer"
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
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedEnrollmentDetail(null)}
        >
          <div
            className="bg-[#16161A] border-t sm:border border-[#2A2A32] rounded-t-2xl sm:rounded-2xl w-full sm:max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#1E1E24] flex items-center justify-between shrink-0">
              <div>
                <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold block">ENROLLMENT REQUEST DETAILS</span>
                <h3 className="mm-page-title text-lg">
                  {selectedEnrollmentDetail?.enrollment?.clientProfileId?.name || 'Loading...'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEnrollmentDetail(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#F5F5F7]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {enrDetailLoading || !selectedEnrollmentDetail?.enrollment ? (
              <div className="p-8 text-center text-xs text-[#9CA0A8]">Loading enrollment details...</div>
            ) : (() => {
              const e = selectedEnrollmentDetail.enrollment;
              const mem = selectedEnrollmentDetail.latestMembership;
              return (
                <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-[#111114] border border-[#1E1E24] rounded-xl p-4">
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Client ID</span>
                      <span className="font-mono font-bold text-[#F03B2E]">{e.clientProfileId?.clientId || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Branch</span>
                      <span className="font-bold text-[#F5F5F7]">{e.branchId?.city || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Request ID</span>
                      <span className="font-mono text-[#9CA0A8]">{String(e._id).slice(-8)}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Consent Status</span>
                      <span className="font-mono font-bold text-[#F5F5F7]">{e.consentStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Capture Status</span>
                      <span className="font-mono text-[#F5F5F7]">{e.mobileCaptureStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Identity Verification</span>
                      <span className="font-mono text-[#F5F5F7]">{e.identityVerificationStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Admin Approval</span>
                      <span className="font-mono text-[#F5F5F7]">{e.adminApprovalStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Device Enrollment</span>
                      <span className="font-mono text-[#F5F5F7]">{e.deviceEnrollmentStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Face / Finger</span>
                      <span className="font-mono text-[#F5F5F7]">{e.faceEnrollmentStatus} / {e.fingerprintEnrollmentStatus}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Assigned Device</span>
                      <span className="text-[#F5F5F7]">{e.assignedDeviceId ? `${e.assignedDeviceId.model} (${e.assignedDeviceId.deviceName})` : '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Biometric User ID</span>
                      <span className="font-mono font-bold text-[#F5F5F7]">{e.biometricUserId || 'Not assigned'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#9CA0A8] block">Membership</span>
                      <span className="font-mono text-[#F5F5F7]">{mem ? `${mem.planName} (${mem.status})` : 'None'}</span>
                    </div>
                  </div>

                  {e.captureQuality && e.captureQuality.frameCount > 0 && (
                    <div className="bg-[#111114] border border-[#1E1E24] rounded-xl p-3.5 flex flex-wrap gap-4 font-mono">
                      <span>Brightness: <strong>{e.captureQuality.brightnessScore}</strong></span>
                      <span>Sharpness: <strong>{e.captureQuality.sharpnessScore}</strong></span>
                      <span>Frames: <strong>{e.captureQuality.frameCount}</strong></span>
                      <span>Liveness: <strong>{e.captureQuality.livenessPassed ? 'Passed' : 'Failed'}</strong></span>
                    </div>
                  )}

                  {e.failureReason && (
                    <div className="p-3 rounded-xl bg-[#F03B2E]/10 border border-[#F03B2E]/35 text-[#FF6A5E]">
                      <strong>Failure / Rejection Reason:</strong> {e.failureReason}
                    </div>
                  )}

                  {(e.biometricUserId || e.deviceUserSyncStatus !== 'NOT_STARTED') && (
                    <div className="p-4 rounded-xl bg-[#111114] border border-[#1E1E24] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8]">Device User Sync</span>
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
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-[#9CA0A8]">
                        <div>Client: <strong className="font-mono text-[#F5F5F7]">{e.clientProfileId?.clientId || '—'}</strong></div>
                        <div>Biometric ID: <strong className="font-mono text-[#F5F5F7]">{e.biometricUserId || '—'}</strong></div>
                        <div>Device: <strong className="text-[#F5F5F7]">{e.assignedDeviceId?.deviceName || '—'}</strong></div>
                        <div>Enrollment: <strong className="font-mono text-[#F5F5F7]">{e.adminApprovalStatus || 'PENDING'}</strong></div>
                        <div>Face Enrollment: <strong className="font-mono text-[#F5F5F7]">{e.faceEnrollmentStatus || 'PENDING'}</strong></div>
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
                              className="px-3 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7] text-[11px] font-bold uppercase cursor-pointer shrink-0"
                            >
                              Retry Sync
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Enrollment History</span>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {(e.history || []).map((h, i) => (
                        <div key={i} className="p-2.5 rounded-lg bg-[#111114] border border-[#1E1E24] flex justify-between gap-2">
                          <div>
                            <span className="font-mono font-bold text-[#F03B2E]">{h.action}</span>
                            {h.note && <p className="text-[#9CA0A8] mt-0.5">{h.note}</p>}
                          </div>
                          <span className="font-mono text-[11px] text-[#9CA0A8] shrink-0">
                            {new Date(h.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#1E1E24] flex flex-wrap justify-end gap-2">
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
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F03B2E]/20 text-[#FF493B] border border-[#F03B2E]/40 font-bold uppercase cursor-pointer"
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
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F03B2E] text-white font-bold uppercase cursor-pointer"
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
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center sm:justify-end"
          onClick={() => {
            setSelectedDeviceId(null);
            setDeviceDetail(null);
          }}
        >
          <div
            className="w-full sm:max-w-2xl bg-[#111114] border-t sm:border-l border-[#2A2A32] rounded-t-2xl sm:rounded-none h-[92dvh] sm:h-full flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#2A2A32] flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold block">
                  {deviceDetail?.device?.branchId?.city || 'BRANCH'} — BIOMETRIC DEVICE
                </span>
                <h3 className="font-display text-lg sm:text-xl font-bold uppercase text-[#F5F5F7] truncate">
                  {deviceDetail?.device?.deviceName || 'Loading...'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedDeviceId(null);
                  setDeviceDetail(null);
                }}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-[#F5F5F7] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading || !deviceDetail ? (
              <div className="p-8 text-center text-xs text-[#9CA0A8]">Loading device telemetry...</div>
            ) : (
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Drawer Tabs */}
                <div className="flex flex-wrap gap-2 border-b border-[#1E1E24] pb-3">
                  {[
                    { key: 'overview', label: 'Overview & Health' },
                    { key: 'mappings', label: `User Mappings (${deviceDetail.mappings.length})` },
                    { key: 'commands', label: 'Commands' },
                    { key: 'logs', label: `Connection Logs (${deviceDetail.logs.length})` },
                  ].map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => {
                        setDetailTab(t.key);
                        if (t.key === 'commands') fetchDeviceCommands(deviceDetail.device._id);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase cursor-pointer ${
                        detailTab === t.key ? 'bg-[#F03B2E] text-white' : 'bg-[#16161A] text-[#9CA0A8]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {detailTab === 'overview' && (
                  <div className="space-y-4">
                    <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono uppercase text-[#F03B2E] font-bold">Device Health</span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold border ${getStatusPill(deviceDetail.device.effectiveStatus).cls}`}>
                          {getStatusPill(deviceDetail.device.effectiveStatus).label}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <span className="text-[11px] text-[#9CA0A8] block">Manufacturer / Model</span>
                          <span className="font-bold text-[#F5F5F7]">{deviceDetail.device.manufacturer} {deviceDetail.device.model}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[#9CA0A8] block">Serial Number</span>
                          <span className="font-mono font-bold text-[#F5F5F7]">{deviceDetail.device.serialNumber}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[#9CA0A8] block">Device ID / MAC</span>
                          <span className="font-mono text-[#F5F5F7]">#{deviceDetail.device.deviceId} • {deviceDetail.device.macAddress || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[#9CA0A8] block">Firmware</span>
                          <span className="font-mono text-[#F5F5F7]">{deviceDetail.device.firmwareVersion || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[#9CA0A8] block">Protocol / ADMS Port</span>
                          <span className="font-mono text-[#F5F5F7]">{deviceDetail.device.communicationProtocol} : {deviceDetail.device.admsServerPort}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[#9CA0A8] block">Local IP / TCP Port</span>
                          <span className="font-mono text-[#F5F5F7]">{deviceDetail.device.lastKnownNetworkAddress || deviceDetail.device.localIp || '—'} : {deviceDetail.device.tcpPort}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[#9CA0A8] block">Last Seen</span>
                          <span className="font-mono text-[#F5F5F7]">{formatLastSeen(deviceDetail.device.lastSeenAt, deviceDetail.device.lastSeenSecondsAgo)}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-[#9CA0A8] block">Last Sync</span>
                          <span className="font-mono text-[#F5F5F7]">
                            {deviceDetail.device.lastSyncAt ? new Date(deviceDetail.device.lastSyncAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Never'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="text-[11px] text-[#9CA0A8] block">Today</span>
                        <span className="font-mono font-bold text-[#F03B2E]">{deviceDetail.device.attendanceToday}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#9CA0A8] block">This Month</span>
                        <span className="font-mono font-bold text-[#F5F5F7]">{deviceDetail.device.attendanceThisMonth}</span>
                      </div>
                    </div>

                    {accessSyncStatus && (
                      <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-mono uppercase text-[#9CA0A8] font-bold">
                            Physical Access Permission Sync
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold border ${
                              accessSyncStatus.hardwareRelayVerified
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {accessSyncStatus.hardwareRelayVerified
                              ? 'Physical Relay Verified'
                              : 'Physical Relay Verification Unavailable'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block">Auto Sync</span>
                            <span className="font-mono text-[#F5F5F7]">
                              {accessSyncStatus.accessControlSyncEnabled ? 'ENABLED' : 'DISABLED'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block">Last Successful Sync</span>
                            <span className="font-mono text-[#F5F5F7]">
                              {accessSyncStatus.lastSuccessfulSyncAt
                                ? new Date(accessSyncStatus.lastSuccessfulSyncAt).toLocaleString('en-IN', {
                                    timeZone: 'Asia/Kolkata',
                                  })
                                : 'Never'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block">1. Command Sent / Queued</span>
                            <span className="font-mono text-[#F5F5F7]">
                              {(accessSyncStatus.statusCounts?.QUEUED || 0) +
                                (accessSyncStatus.statusCounts?.DISPATCHED || 0)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block">2. Device Acknowledged</span>
                            <span className="font-mono text-sky-400">
                              {accessSyncStatus.statusCounts?.ACKNOWLEDGED || 0}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block">3. Config Confirmed</span>
                            <span className="font-mono text-emerald-400">
                              {accessSyncStatus.statusCounts?.CONFIRMED || 0}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block">Out of Sync / Failed</span>
                            <span className="font-mono text-amber-400">
                              {accessSyncStatus.outOfSyncCount || 0} /{' '}
                              <span className="text-[#FF493B]">{accessSyncStatus.failedCount || 0}</span>
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={reconcilingAccess}
                            onClick={() => handleReconcileAccessSync(deviceDetail.device._id)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[11px] font-bold uppercase text-[#F5F5F7] cursor-pointer disabled:opacity-50"
                          >
                            {reconcilingAccess ? 'Reconciling...' : 'Reconcile / Retry Access Sync'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleAccessControlSync(deviceDetail.device)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[11px] font-bold uppercase text-[#D4D4D4] cursor-pointer"
                          >
                            {accessSyncStatus.accessControlSyncEnabled ? 'Disable Auto Sync' : 'Enable Auto Sync'}
                          </button>
                        </div>

                        {Array.isArray(accessSyncStatus.memberStatuses) &&
                          accessSyncStatus.memberStatuses.length > 0 && (
                            <div className="pt-2 border-t border-[#1E1E24] space-y-1.5 max-h-48 overflow-y-auto">
                              {accessSyncStatus.memberStatuses.map((m) => (
                                <div
                                  key={m.enrollmentId}
                                  className="p-2 rounded-lg bg-[#111114] border border-[#1E1E24] flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-[#F5F5F7] truncate">
                                      {m.clientName}{' '}
                                      <span className="font-mono text-[#9CA0A8]">(PIN {m.biometricUserId})</span>
                                    </div>
                                    <div className="text-[11px] text-[#9CA0A8] truncate">
                                      Desired: {m.desiredAccessState} (Grp={m.desiredAccessGroup}) • Reported:{' '}
                                      {m.appliedAccessGroup !== null && m.appliedAccessGroup !== undefined
                                        ? `Grp=${m.appliedAccessGroup} TZ=${m.appliedTimezone || '—'}`
                                        : 'Unreported'}
                                      {m.accessStateReason ? ` • ${m.accessStateReason}` : ''}
                                      {m.accessSyncError ? ` • Err: ${m.accessSyncError}` : ''}
                                    </div>
                                  </div>
                                  <span className="px-2 py-0.5 rounded bg-[#1E1E24] font-mono text-[11px] text-[#D4D4D4] shrink-0">
                                    {m.accessSyncStatus}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleTestConnection(deviceDetail.device._id)}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase text-[#F5F5F7] cursor-pointer"
                      >
                        Test Connection
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSyncDevice(deviceDetail.device._id)}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase text-[#F5F5F7] cursor-pointer"
                      >
                        Sync Device
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(deviceDetail.device)}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase text-[#F5F5F7] cursor-pointer"
                      >
                        Edit Device
                      </button>
                      <button
                        type="button"
                        onClick={() => requestToggleDevice(deviceDetail.device)}
                        className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold uppercase cursor-pointer ${
                          deviceDetail.device.isActive
                            ? 'bg-[#F03B2E]/10 text-[#FF493B] border-[#F03B2E]/35'
                            : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        }`}
                      >
                        {deviceDetail.device.isActive ? 'Disconnect Device' : 'Reconnect Device'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openDeleteDialog(deviceDetail.device)}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F03B2E]/15 hover:bg-[#F03B2E]/25 border border-[#F03B2E]/40 text-xs font-bold uppercase text-[#FF493B] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Device
                      </button>
                    </div>
                  </div>
                )}

                {detailTab === 'mappings' && (
                  <div className="space-y-4">
                    <form onSubmit={handleMapUser} className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-3">
                      <span className="text-xs font-mono uppercase text-[#F03B2E] font-bold block">Map Biometric User ID</span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          required
                          value={mapBioId}
                          onChange={(e) => setMapBioId(e.target.value)}
                          placeholder="Device User ID (e.g. 101)"
                          className="min-h-[44px] px-3 py-2 bg-[#111114] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7] font-mono"
                        />
                        <select
                          required
                          value={mapClientProfileId}
                          onChange={(e) => setMapClientProfileId(e.target.value)}
                          className="min-h-[44px] px-3 py-2 bg-[#111114] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7]"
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
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F03B2E] text-white text-xs font-bold uppercase cursor-pointer"
                        >
                          {mappingBusy ? 'Mapping...' : 'Map User'}
                        </button>
                      </div>
                    </form>

                    <div className="space-y-2">
                      {deviceDetail.mappings.length === 0 ? (
                        <p className="text-xs text-[#9CA0A8] italic">No biometric user mappings yet.</p>
                      ) : (
                        deviceDetail.mappings.map((m) => (
                          <div key={m._id} className="p-3 rounded-xl bg-[#16161A] border border-[#2A2A32] flex items-center justify-between gap-2 text-xs">
                            <div>
                              <span className="font-mono font-bold text-[#F03B2E]">Bio ID: {m.biometricUserId}</span>
                              <span className="mx-2 text-[#9CA0A8]">→</span>
                              <span className="font-bold text-[#F5F5F7]">
                                {m.clientProfileId?.clientId || ''} {m.clientProfileId?.name}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => requestUnmapUser(m)}
                              className="px-2.5 py-1 rounded-lg bg-[#1E1E24] hover:bg-[#F03B2E]/20 text-[#FF493B] text-[11px] font-bold uppercase cursor-pointer"
                            >
                              Unmap
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {detailTab === 'commands' && (
                  <div className="space-y-4 text-xs">
                    <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-3">
                      <span className="font-mono uppercase text-[#F03B2E] font-bold block">
                        Safe Read-Only ADMS Commands
                      </span>
                      <p className="text-[#9CA0A8] text-[11px]">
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
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7] font-bold uppercase cursor-pointer disabled:opacity-50"
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                      <div className="p-2.5 rounded-xl bg-[#16161A] border border-[#2A2A32]">
                        <span className="text-[11px] text-[#9CA0A8] block">Pending</span>
                        <span className="font-mono font-bold text-amber-400">{deviceCommandsData.counts.pending}</span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[#16161A] border border-[#2A2A32]">
                        <span className="text-[11px] text-[#9CA0A8] block">Sent</span>
                        <span className="font-mono font-bold text-sky-400">{deviceCommandsData.counts.sent}</span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[#16161A] border border-[#2A2A32]">
                        <span className="text-[11px] text-[#9CA0A8] block">Completed</span>
                        <span className="font-mono font-bold text-emerald-400">{deviceCommandsData.counts.completed}</span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[#16161A] border border-[#2A2A32]">
                        <span className="text-[11px] text-[#9CA0A8] block">Failed</span>
                        <span className="font-mono font-bold text-[#FF493B]">{deviceCommandsData.counts.failed}</span>
                      </div>
                    </div>

                    {commandsLoading ? (
                      <p className="text-[#9CA0A8] font-mono">Loading command queue...</p>
                    ) : deviceCommandsData.commands.length === 0 ? (
                      <p className="text-[#9CA0A8] italic">No ADMS commands queued yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {deviceCommandsData.commands.map((cmd) => (
                          <div key={cmd._id} className="p-3 rounded-xl bg-[#16161A] border border-[#2A2A32] flex items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-[#F5F5F7]">{cmd.commandType}</span>
                              <span className="mx-2 font-mono text-[11px] text-[#9CA0A8]">ID: {cmd.commandId}</span>
                              <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-[#1E1E24] text-amber-300 border border-[#2A2A32]">
                                {cmd.status}
                              </span>
                              {cmd.error && <p className="text-[#FF6A5E] text-[11px] mt-1">{cmd.error}</p>}
                            </div>
                            {['PENDING', 'SENT'].includes(cmd.status) && (
                              <button
                                type="button"
                                onClick={() => handleCancelCommand(cmd._id)}
                                className="px-2.5 py-1 rounded bg-[#1E1E24] text-[#FF493B] text-[11px] font-bold uppercase cursor-pointer"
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
                  <div className="space-y-2">
                    {deviceDetail.logs.length === 0 ? (
                      <p className="text-xs text-[#9CA0A8] italic">No connection or audit logs recorded yet.</p>
                    ) : (
                      deviceDetail.logs.map((l) => (
                        <div key={l._id} className="p-3 rounded-xl bg-[#16161A] border border-[#2A2A32] text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-[#F03B2E]">{l.category} {l.action ? `• ${l.action}` : ''}</span>
                            <span className="font-mono text-[11px] text-[#9CA0A8]">
                              {new Date(l.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                            </span>
                          </div>
                          <p className="text-[#F5F5F7]">{l.message}</p>
                        </div>
                      ))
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
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsDeviceModalOpen(false)}
        >
          <div
            className="bg-[#16161A] border-t sm:border border-[#2A2A32] rounded-t-2xl sm:rounded-2xl w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#1E1E24] flex items-center justify-between">
              <h3 className="mm-page-title text-lg">{editingDevice ? 'EDIT BIOMETRIC DEVICE' : 'ADD BIOMETRIC DEVICE'}</h3>
              <button type="button" onClick={() => setIsDeviceModalOpen(false)} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#F5F5F7]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDevice} className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
              {deviceModalError && (
                <div className="p-3 rounded-lg bg-[#F03B2E]/10 border border-[#F03B2E] text-[#F5F5F7]">{deviceModalError}</div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Branch *</label>
                  <select
                    required
                    value={deviceForm.branchId}
                    onChange={(e) => setDeviceForm({ ...deviceForm, branchId: e.target.value })}
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
                  >
                    {branches.map((b) => (
                      <option key={b._id} value={b._id}>{b.city}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Device Purpose *</label>
                  <select
                    required
                    value={deviceForm.devicePurpose}
                    onChange={(e) => setDeviceForm({ ...deviceForm, devicePurpose: e.target.value })}
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
                  >
                    <option value="CHECK_IN">Check-in</option>
                    <option value="CHECK_OUT">Check-out</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Device Name *</label>
                  <input
                    type="text"
                    required
                    value={deviceForm.deviceName}
                    onChange={(e) => setDeviceForm({ ...deviceForm, deviceName: e.target.value })}
                    placeholder="e.g. Main Entrance Terminal"
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Manufacturer</label>
                  <input type="text" value={deviceForm.manufacturer} onChange={(e) => setDeviceForm({ ...deviceForm, manufacturer: e.target.value })} className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]" />
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Model</label>
                  <input type="text" value={deviceForm.model} onChange={(e) => setDeviceForm({ ...deviceForm, model: e.target.value })} className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]" />
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Device ID *</label>
                  <input type="number" min="1" required value={deviceForm.deviceId} onChange={(e) => setDeviceForm({ ...deviceForm, deviceId: e.target.value })} className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7] font-mono" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Serial Number *</label>
                  <input
                    type="text"
                    required
                    disabled={editingDevice?.status === 'REPLACED'}
                    value={deviceForm.serialNumber}
                    onChange={(e) => setDeviceForm({ ...deviceForm, serialNumber: e.target.value })}
                    placeholder="Enter hardware serial number"
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7] font-mono disabled:opacity-50"
                  />
                  {editingDevice && editingDevice.status !== 'REPLACED' && (
                    <p className="text-[11px] text-[#9CA0A8] mt-1">
                      Changing serial number replaces the physical device while preserving history.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">MAC Address</label>
                  <input type="text" value={deviceForm.macAddress} onChange={(e) => setDeviceForm({ ...deviceForm, macAddress: e.target.value })} placeholder="Optional MAC address" className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7] font-mono" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Protocol</label>
                  <select value={deviceForm.communicationProtocol} onChange={(e) => setDeviceForm({ ...deviceForm, communicationProtocol: e.target.value })} className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7]">
                    <option value="ADMS">ADMS</option>
                    <option value="TCP">TCP</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">ADMS Port</label>
                  <input type="number" value={deviceForm.admsServerPort} onChange={(e) => setDeviceForm({ ...deviceForm, admsServerPort: e.target.value })} className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7] font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Local IP (Optional)</label>
                  <input type="text" value={deviceForm.localIp} onChange={(e) => setDeviceForm({ ...deviceForm, localIp: e.target.value })} placeholder="Optional device IP" className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 text-[#F5F5F7] font-mono" />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#111114] border border-[#2A2A32] text-[11px] text-[#9CA0A8]">
                <strong className="text-[#F5F5F7] block mb-0.5">Membership-based door access</strong>
                Door access synchronization is managed separately under device details after physical hardware relay verification.
              </div>

              <div className="pt-3 border-t border-[#1E1E24] flex justify-end gap-2">
                <button type="button" onClick={() => setIsDeviceModalOpen(false)} className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E1E24] text-[#9CA0A8] font-bold uppercase cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={savingDevice} className="min-h-[44px] px-5 py-2 rounded-xl bg-[#F03B2E] text-white font-bold uppercase cursor-pointer">
                  {savingDevice ? 'Saving...' : editingDevice ? 'Save Device' : 'Register Device'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── CONFIRM DIALOG ── */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setConfirmDialog(null)}>
          <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl max-w-sm w-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h4 className="mm-page-title text-lg">{confirmDialog.title}</h4>
            <p className="text-xs text-[#9CA0A8]">{confirmDialog.description}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmDialog(null)} className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1E1E24] text-xs font-bold uppercase text-[#9CA0A8] cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={confirmDialog.onConfirm} className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F03B2E] text-xs font-bold uppercase text-white cursor-pointer">
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── DELETE DEVICE CONFIRMATION DIALOG ── */}
      {deleteModalDevice && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingDevice) {
              setDeleteModalDevice(null);
              setDeletePreview(null);
              setDeleteConfirmed(false);
            }
          }}
        >
          <div
            className="bg-[#16161A] border border-[#2A2A32] rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#F03B2E]/15 border border-[#F03B2E]/35 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4 text-[#FF493B]" />
                </div>
                <div>
                  <h4 className="mm-page-title text-lg text-[#F5F5F7]">Delete Biometric Device</h4>
                  <p className="text-xs text-[#9CA0A8]">Review device details before removing this registration</p>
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
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-[#9CA0A8] hover:text-[#F5F5F7] hover:bg-[#1E1E24] disabled:opacity-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#111114] border border-[#2A2A32] rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-[#9CA0A8]">Device Name</span>
                <span className="font-semibold text-[#F5F5F7] text-right">
                  {deletePreview?.deviceName || deleteModalDevice.deviceName}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#9CA0A8]">Serial Number</span>
                <span className="font-mono text-[#F5F5F7]">
                  {deletePreview?.serialNumber || deleteModalDevice.serialNumber}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#9CA0A8]">Branch</span>
                <span className="text-[#F5F5F7]">
                  {deletePreview?.branchName || deleteModalDevice.branchId?.name || 'Branch'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#9CA0A8]">IP Address</span>
                <span className="font-mono text-[#F5F5F7]">
                  {deletePreview?.ipAddress || deleteModalDevice.localIp || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3 items-center">
                <span className="text-[#9CA0A8]">Connection Status</span>
                <span className="font-mono font-bold text-[#F5F5F7]">
                  {deletePreview?.connectionStatus || deleteModalDevice.effectiveStatus || 'OFFLINE'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#9CA0A8]">Associated Members</span>
                <span className="font-mono text-[#F5F5F7]">
                  {deletePreviewLoading ? 'Loading...' : deletePreview?.associatedMembersCount ?? 0}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#9CA0A8]">Pending Synchronization</span>
                <span className="font-mono text-[#F5F5F7]">
                  {deletePreviewLoading
                    ? 'Checking...'
                    : (deletePreview?.pendingSyncCount ?? 0) > 0
                      ? `${deletePreview.pendingSyncCount} pending`
                      : 'None pending'}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F03B2E]/10 border border-[#F03B2E]/30 text-xs text-[#F5F5F7] leading-relaxed">
              Deleting this device will remove it from your GymOS account and stop future attendance synchronization. Existing member profiles, biometric attendance history, and financial records will remain unaffected.
            </div>

            <label className="flex items-start gap-2.5 text-xs text-[#D4D4D4] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={deleteConfirmed}
                disabled={deletingDevice}
                onChange={(e) => setDeleteConfirmed(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-[#2A2A32] accent-[#F03B2E] cursor-pointer"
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
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase text-[#9CA0A8] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!deleteConfirmed || deletingDevice}
                onClick={handleConfirmDeleteDevice}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D62E1F] hover:bg-[#B82518] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold uppercase text-white inline-flex items-center gap-2 cursor-pointer"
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
