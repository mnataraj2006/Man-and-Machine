import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  Download,
  Plus,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  AlertTriangle,
  UserCheck,
  Building,
  CreditCard,
  CalendarCheck,
  Receipt,
  KeyRound,
  Edit,
  Eye,
  X,
  Mail,
  Phone,
  Calendar,
  Dumbbell,
  SlidersHorizontal,
  PauseCircle,
  CheckCircle2,
  UserPlus,
  RotateCcw,
  Wallet,
  ShieldCheck,
  UserCog,
  Fingerprint,
  Trash2,
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import biometricService from '../../services/biometricService.js';
import TrainerAvatar from '../../components/UI/TrainerAvatar.jsx';
import BiometricAccessModal from '../../components/Admin/BiometricAccessModal.jsx';
import MembershipRenewalModal from '../../components/Admin/MembershipRenewalModal.jsx';
import MemberDirectoryView from '../../components/Admin/MemberDirectoryView.jsx';
import MemberDeleteConfirmModal from '../../components/Admin/MemberDeleteConfirmModal.jsx';
import BulkDeletionProgressModal, { ACTIVE_BULK_DELETE_STORAGE_KEY } from '../../components/Admin/BulkDeletionProgressModal.jsx';
import { mapBiometricUiState } from '../../utils/biometricStatus.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';

export default function Clients({ onNavigate = null }) {
  const { branches, selectedBranch, hasFeature, user } = useAdmin();
  const canCreateClientLogin = hasFeature ? hasFeature('CLIENT_LOGIN') : true;
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionFeedback, setActionFeedback] = useState(null);

  // Pagination & Filtering
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [searchParams] = useSearchParams();
  const [summary, setSummary] = useState(null);
  const [sortBy, setSortBy] = useState(() => {
    try {
      const saved = sessionStorage.getItem('mm_members_sort_state');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.sortBy === 'string' && parsed.sortBy) return parsed.sortBy;
      }
    } catch {
      // ignore storage errors
    }
    return 'createdAt';
  });
  const [sortOrder, setSortOrder] = useState(() => {
    try {
      const saved = sessionStorage.getItem('mm_members_sort_state');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.sortOrder === 'asc' || parsed.sortOrder === 'desc') return parsed.sortOrder;
      }
    } catch {
      // ignore storage errors
    }
    return 'desc';
  });
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [appliedSearch, setAppliedSearch] = useState(() => searchParams.get('search') || '');
  const [branchFilter, setBranchFilter] = useState(selectedBranch);
  const [membershipStatus, setMembershipStatus] = useState(() => {
    const ms = String(searchParams.get('membershipStatus') || '').toUpperCase();
    return ['ACTIVE', 'EXPIRED', 'NONE', 'FROZEN', 'PAUSED', 'PENDING'].includes(ms) ? ms : 'ALL';
  });
  const [accountStatus, setAccountStatus] = useState('ALL');
  const [trainerFilter, setTrainerFilter] = useState('ALL');
  const [biometricStatusFilter, setBiometricStatusFilter] = useState('ALL');
  const [registrationSourceFilter, setRegistrationSourceFilter] = useState('ALL');
  const [planFilter, setPlanFilter] = useState(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('planName');
      return p || 'ALL';
    } catch {
      return 'ALL';
    }
  });
  const [joiningDateFrom, setJoiningDateFrom] = useState('');
  const [joiningDateTo, setJoiningDateTo] = useState('');
  const [expiryDateFrom, setExpiryDateFrom] = useState('');
  const [expiryDateTo, setExpiryDateTo] = useState('');
  const [biometricDevices, setBiometricDevices] = useState([]);

  // Modals & Bottom Sheets
  const [selectedClientId, setSelectedClientId] = useState(null);
  const [clientDetailData, setClientDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTargetSection, setDetailTargetSection] = useState(null);

  const [actionSheetClient, setActionSheetClient] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [busyClientId, setBusyClientId] = useState(null);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addError, setAddError] = useState(null);
  const [addDuplicateClient, setAddDuplicateClient] = useState(null);
  const [newlyCreatedClient, setNewlyCreatedClient] = useState(null);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editTargetId, setEditTargetId] = useState(null);
  const [editError, setEditError] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [passwordTargetClient, setPasswordTargetClient] = useState(null);
  const [passwordError, setPasswordError] = useState(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [assignTargetClient, setAssignTargetClient] = useState(null);
  const [assignError, setAssignError] = useState(null);
  const [assignForm, setAssignForm] = useState({
    planId: '',
    startDate: new Date().toISOString().slice(0, 10),
    amount: '',
    paymentMethod: 'CASH',
    paymentStatus: 'FULL',
    referenceNumber: '',
  });
  const [assignLoading, setAssignLoading] = useState(false);
  const [renewalModalTarget, setRenewalModalTarget] = useState(null);

  const [isTrainerModalOpen, setIsTrainerModalOpen] = useState(false);
  const [trainerModalClient, setTrainerModalClient] = useState(null);
  const [selectedTrainerId, setSelectedTrainerId] = useState('');
  const [trainerAssignError, setTrainerAssignError] = useState(null);
  const [assigningTrainer, setAssigningTrainer] = useState(false);

  const [trainersList, setTrainersList] = useState([]);
  const [plans, setPlans] = useState([]);

  // Record Payment modal state
  const [isRecordPaymentOpen, setIsRecordPaymentOpen] = useState(false);
  const [recordPaymentInvoice, setRecordPaymentInvoice] = useState(null);
  const [recordPaymentForm, setRecordPaymentForm] = useState({
    amount: '',
    paymentMethod: 'CASH',
    paymentDate: new Date().toISOString().slice(0, 10),
    referenceNumber: '',
    notes: '',
  });
  const [recordPaymentLoading, setRecordPaymentLoading] = useState(false);
  const [recordPaymentError, setRecordPaymentError] = useState(null);

  // Client invoices state
  const [clientInvoices, setClientInvoices] = useState([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);

  // Create Login Access & Resend Invitation state
  const [creatingLoginAccess, setCreatingLoginAccess] = useState(false);
  const [resendingInvitation, setResendingInvitation] = useState(false);
  const [loginAccessResult, setLoginAccessResult] = useState(null);

  // Unified Biometric Access Modal state
  const [isBioEnrollModalOpen, setIsBioEnrollModalOpen] = useState(false);
  const [bioEnrollDevices, setBioEnrollDevices] = useState([]);
  const [bioEnrollForm, setBioEnrollForm] = useState({
    branchId: '',
    deviceId: '',
    biometricUserId: '',
    captureType: 'FACE',
  });
  const [bioEnrollDetails, setBioEnrollDetails] = useState(null);
  const [bioEnrollBusy, setBioEnrollBusy] = useState(false);
  const [bioEnrollError, setBioEnrollError] = useState(null);

  // Section scroll refs inside Dossier
  const membershipSectionRef = useRef(null);
  const attendanceSectionRef = useRef(null);
  const paymentSectionRef = useRef(null);

  // Form states
  const [addForm, setAddForm] = useState({
    name: '',
    email: '',
    phone: '',
    gender: '',
    age: '',
    dateOfBirth: '',
    address: '',
    emergencyContact: '',
    registrationDate: new Date().toISOString().slice(0, 10),
    notes: '',
    createLoginAccess: false,
    branchId: '',
    fitnessGoal: 'General Fitness',
    experienceLevel: 'Beginner',
    trainerId: '',
    assignMembershipNow: true,
    planId: '',
    startDate: new Date().toISOString().slice(0, 10),
    durationDays: 30,
    amount: '',
    paymentMethod: 'CASH',
    paymentStatus: 'PAID',
    paidAmount: '',
    allowAccessWithBalance: true,
  });

  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    email: '',
    gender: '',
    age: '',
    dateOfBirth: '',
    address: '',
    emergencyContact: '',
    notes: '',
    branchId: '',
    fitnessGoal: '',
    experienceLevel: '',
  });

  const [newPassword, setNewPassword] = useState('');
  const [bioLogsOpen, setBioLogsOpen] = useState(false);
  const [bioLogsLoading, setBioLogsLoading] = useState(false);
  const [bioLogsData, setBioLogsData] = useState(null);
  const [bioLogsError, setBioLogsError] = useState('');
  const [bioActionLoading, setBioActionLoading] = useState(false);

  const activeTrainers = trainersList.filter((t) => t.status === 'ACTIVE');

  useEffect(() => {
    const nextSearch = searchParams.get('search') || '';
    const nextMsRaw = String(searchParams.get('membershipStatus') || '').toUpperCase();
    const nextMs = ['ACTIVE', 'EXPIRED', 'NONE', 'FROZEN', 'PAUSED', 'PENDING'].includes(nextMsRaw) ? nextMsRaw : 'ALL';
    if (nextSearch !== appliedSearch) {
      setSearch(nextSearch);
      setAppliedSearch(nextSearch);
      setPage(1);
    }
    if (searchParams.has('membershipStatus') && nextMs !== membershipStatus) {
      setMembershipStatus(nextMs);
      setPage(1);
    }
  }, [searchParams]);

  useEffect(() => {
    setBranchFilter(selectedBranch);
    setPage(1);
  }, [selectedBranch]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('mm_members_list_state');
      if (saved) {
        const parsed = JSON.parse(saved);
        sessionStorage.removeItem('mm_members_list_state');
        if (typeof parsed.searchQuery === 'string') setSearchQuery(parsed.searchQuery);
        if (typeof parsed.branchFilter === 'string') setBranchFilter(parsed.branchFilter);
        if (typeof parsed.statusFilter === 'string') setStatusFilter(parsed.statusFilter);
        if (typeof parsed.page === 'number' && parsed.page >= 1) setPage(parsed.page);
        if (typeof parsed.scrollY === 'number') {
          setTimeout(() => window.scrollTo(0, parsed.scrollY), 120);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const memberIdParam = params.get('memberId');
    if (memberIdParam) {
      if (onNavigate) onNavigate(`/admin/members/${memberIdParam}`);
      return;
    }
    if (params.get('add') === '1' && branches.length > 0 && !isAddModalOpen) {
      handleOpenAddModal();
      window.history.replaceState({}, '', '/admin/clients');
    }
  }, [branches]);

  useEffect(() => {
    if (!isAddModalOpen || branches.length === 0 || addForm.branchId) return;
    const defaultBranchId =
      selectedBranch && selectedBranch !== 'ALL' && branches.some((b) => b._id === selectedBranch)
        ? selectedBranch
        : branches[0]?._id || '';
    if (!defaultBranchId) return;
    const branchPlans = getActivePlansForBranch(defaultBranchId);
    const firstPlan = branchPlans[0] || null;
    const firstPrice = firstPlan ? getPlanPricingForBranch(firstPlan, defaultBranchId).finalPrice : '';
    const firstDays = firstPlan ? firstPlan.durationDays || (firstPlan.durationMonths || 1) * 30 : 30;
    setAddForm((prev) => ({
      ...prev,
      branchId: defaultBranchId,
      planId: prev.planId || firstPlan?._id || '',
      amount: prev.amount === '' ? firstPrice : prev.amount,
      paidAmount: prev.paidAmount === '' ? firstPrice : prev.paidAmount,
      durationDays: prev.durationDays || firstDays,
    }));
  }, [isAddModalOpen, branches, plans, addForm.branchId]);

  const anyOverlayOpen = Boolean(
    selectedClientId ||
      actionSheetClient ||
      confirmDialog ||
      isAddModalOpen ||
      isEditModalOpen ||
      isPasswordModalOpen ||
      isAssignModalOpen ||
      isTrainerModalOpen ||
      isRecordPaymentOpen
  );

  // Lock background scroll whenever any modal or sheet is open
  useEffect(() => {
    if (!anyOverlayOpen) return undefined;
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
    };
  }, [anyOverlayOpen]);

  // Escape key closes topmost overlay
  useEffect(() => {
    if (!anyOverlayOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (confirmDialog) setConfirmDialog(null);
      else if (isPasswordModalOpen) {
        setIsPasswordModalOpen(false);
        setPasswordError(null);
      } else if (isAssignModalOpen) {
        setIsAssignModalOpen(false);
        setAssignError(null);
      } else if (isTrainerModalOpen) {
        setIsTrainerModalOpen(false);
        setTrainerAssignError(null);
      } else if (isEditModalOpen) {
        setIsEditModalOpen(false);
        setEditError(null);
      } else if (isAddModalOpen) {
        setIsAddModalOpen(false);
        setAddError(null);
      } else if (actionSheetClient) {
        setActionSheetClient(null);
      } else if (selectedClientId) {
        setSelectedClientId(null);
        setClientDetailData(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    anyOverlayOpen,
    confirmDialog,
    isPasswordModalOpen,
    isAssignModalOpen,
    isTrainerModalOpen,
    isEditModalOpen,
    isAddModalOpen,
    actionSheetClient,
    selectedClientId,
  ]);

  const showFeedback = (type, message) => {
    setActionFeedback({ type, message });
    setTimeout(() => {
      setActionFeedback((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  };

  const fetchSeqRef = useRef(0);
  const abortControllerRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = search.trim();
      setAppliedSearch((prev) => {
        if (prev !== trimmed) setPage(1);
        return trimmed;
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchClients = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getClients(
        {
          page,
          limit: pageSize,
          sortBy,
          sortOrder,
          search: appliedSearch,
          branchId: branchFilter,
          membershipStatus,
          accountStatus,
          trainerId: trainerFilter,
          biometricStatus: biometricStatusFilter,
          registrationSource: registrationSourceFilter,
          planName: planFilter,
          joiningDateFrom,
          joiningDateTo,
          expiryDateFrom,
          expiryDateTo,
        },
        { signal: controller.signal }
      );
      if (seq !== fetchSeqRef.current) return;
      setClients(res.clients || []);
      setTotalPages(Math.max(1, res.totalPages || 1));
      setTotalCount(res.total || 0);
      if (res.summary) setSummary(res.summary);
    } catch (err) {
      if (err?.name === 'AbortError' || seq !== fetchSeqRef.current) return;
      setError(err.message || 'Failed to fetch members');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [
    page,
    pageSize,
    sortBy,
    sortOrder,
    appliedSearch,
    branchFilter,
    membershipStatus,
    accountStatus,
    trainerFilter,
    biometricStatusFilter,
    registrationSourceFilter,
    planFilter,
    joiningDateFrom,
    joiningDateTo,
    expiryDateFrom,
    expiryDateTo,
  ]);

  const fetchTrainersAndPlans = useCallback(async () => {
    try {
      const [trRes, plansRes, devRes] = await Promise.all([
        adminService.getTrainers(),
        adminService.getMembershipPlans().catch(() => ({ plans: [] })),
        biometricService.getDevices().catch(() => ({ devices: [] })),
      ]);
      if (trRes.trainers) setTrainersList(trRes.trainers);
      if (plansRes.plans) setPlans(plansRes.plans);
      if (devRes.devices) setBiometricDevices(devRes.devices);
    } catch (err) {
      console.error('Failed to load trainers, plans, or biometric devices:', err);
    }
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem('mm_members_sort_state', JSON.stringify({ sortBy, sortOrder }));
    } catch {
      // ignore storage errors
    }
  }, [sortBy, sortOrder]);

  useEffect(() => {
    fetchClients();
  }, [fetchClients]);

  useEffect(() => {
    fetchTrainersAndPlans();
  }, [fetchTrainersAndPlans]);

  // Scroll to requested section inside Dossier once loaded
  useEffect(() => {
    if (!clientDetailData || !detailTargetSection) return;
    const refMap = {
      membership: membershipSectionRef,
      attendance: attendanceSectionRef,
      payments: paymentSectionRef,
    };
    const targetRef = refMap[detailTargetSection];
    if (targetRef?.current) {
      setTimeout(() => {
        targetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
    setDetailTargetSection(null);
  }, [clientDetailData, detailTargetSection]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(search.trim());
  };

  const handleClearSearch = () => {
    setSearch('');
    setPage(1);
    setAppliedSearch('');
  };

  const handleResetFilters = () => {
    setSearch('');
    setAppliedSearch('');
    setBranchFilter('ALL');
    setMembershipStatus('ALL');
    setAccountStatus('ALL');
    setTrainerFilter('ALL');
    setBiometricStatusFilter('ALL');
    setRegistrationSourceFilter('ALL');
    setPlanFilter('ALL');
    setJoiningDateFrom('');
    setJoiningDateTo('');
    setExpiryDateFrom('');
    setExpiryDateTo('');
    setPage(1);
  };

  const handleSortChange = (field, explicitOrder = null) => {
    if (explicitOrder === 'asc' || explicitOrder === 'desc') {
      if (sortBy === field && sortOrder === explicitOrder) return;
      setSortBy(field);
      setSortOrder(explicitOrder);
      setPage(1);
      return;
    }
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder(field === 'createdAt' || field === 'lastAttendanceAt' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const handleResetSort = () => {
    if (sortBy === 'createdAt' && sortOrder === 'desc') return;
    setSortBy('createdAt');
    setSortOrder('desc');
    setPage(1);
  };

  const handleBulkExport = (selectedMembersList) => {
    if (!selectedMembersList || selectedMembersList.length === 0) return;
    const headers = ['Member ID', 'Name', 'Phone', 'Email', 'Branch', 'Plan', 'Membership Status', 'Expiry Date', 'Biometric Status'];
    const rows = selectedMembersList.map((c) => [
      c.clientId || '',
      c.name || '',
      c.phone || '',
      c.email || '',
      c.branch?.name || c.branch?.city || '',
      c.membership?.planName || '',
      c.membership?.status || 'NO_MEMBERSHIP',
      c.membership?.expiryDate ? new Date(c.membership.expiryDate).toLocaleDateString('en-GB') : '',
      c.biometricStatus || 'NOT_CONFIGURED',
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gymos-selected-members-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showFeedback('success', `Exported ${selectedMembersList.length} selected member(s) to CSV.`);
  };

  const handleBulkAssignTrainer = async (memberIds, trainerId) => {
    try {
      const res = await adminService.bulkAssignTrainer({ memberIds, trainerId });
      showFeedback('success', res.message || 'Trainer assigned.');
      await fetchClients();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to assign trainer.');
    }
  };

  const handleBulkSyncBiometric = async (memberIds, deviceIds) => {
    try {
      const res = await adminService.bulkSyncBiometricMembers({ memberIds, deviceIds });
      showFeedback('success', res.message || 'Biometric synchronization completed.');
      await fetchClients();
      return res;
    } catch (err) {
      showFeedback('error', err.message || 'Failed to synchronize members.');
      return null;
    }
  };

  const handleBulkSendReminders = async (memberIds) => {
    try {
      const res = await adminService.bulkSendReminders({ memberIds });
      showFeedback('success', res.message || 'Reminders sent.');
    } catch (err) {
      showFeedback('error', err.message || 'Failed to send reminders.');
    }
  };

  const handleBulkArchive = async (memberIds) => {
    try {
      const res = await adminService.bulkArchiveMembers({ memberIds });
      showFeedback('success', res.message || 'Selected members archived.');
      await fetchClients();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to archive members.');
    }
  };

  const [activeBulkDeleteJob, setActiveBulkDeleteJob] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = sessionStorage.getItem(ACTIVE_BULK_DELETE_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed?.jobId && parsed?.operation === 'SOFT_DELETE') {
            const res = await adminService.getBulkDeletionJobStatus(parsed.jobId);
            if (!cancelled && res?.job && ['QUEUED', 'RUNNING'].includes(res.job.status)) {
              setActiveBulkDeleteJob(res.job);
              return;
            }
          }
        }
        const activeRes = await adminService.getActiveBulkDeletionJob('SOFT_DELETE');
        if (!cancelled && activeRes?.job) {
          setActiveBulkDeleteJob(activeRes.job);
        }
      } catch {
        // ignore reconnect errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const [deleteModal, setDeleteModal] = useState({
    open: false,
    memberIds: [],
    selectAllMatching: false,
    loadingPreview: false,
    preview: null,
    previewError: '',
    reason: '',
    confirmText: '',
    submitting: false,
    submitError: '',
  });

  const openDeleteConfirmation = async ({ memberIds = [], selectAllMatching = false }) => {
    const filters = {
      search: appliedSearch || undefined,
      branchId: branchFilter !== 'ALL' ? branchFilter : undefined,
      membershipStatus: membershipStatus !== 'ALL' ? membershipStatus : undefined,
      accountStatus: accountStatus !== 'ALL' ? accountStatus : undefined,
      trainerId: trainerFilter !== 'ALL' ? trainerFilter : undefined,
    };
    setDeleteModal({
      open: true,
      memberIds,
      selectAllMatching,
      loadingPreview: true,
      preview: null,
      previewError: '',
      reason: '',
      confirmText: '',
      submitting: false,
      submitError: '',
    });
    try {
      const preview = await adminService.previewMemberDeletion({
        memberIds,
        selectAllMatching,
        filters,
      });
      setDeleteModal((prev) => ({ ...prev, loadingPreview: false, preview }));
    } catch (err) {
      setDeleteModal((prev) => ({
        ...prev,
        loadingPreview: false,
        previewError: err.message || 'Failed to inspect member deletion impact.',
      }));
    }
  };

  const handleConfirmMemberDeletion = async () => {
    if (deleteModal.submitting) return;
    setDeleteModal((prev) => ({ ...prev, submitting: true, submitError: '' }));
    const filters = {
      search: appliedSearch || undefined,
      branchId: branchFilter !== 'ALL' ? branchFilter : undefined,
      membershipStatus: membershipStatus !== 'ALL' ? membershipStatus : undefined,
      accountStatus: accountStatus !== 'ALL' ? accountStatus : undefined,
      trainerId: trainerFilter !== 'ALL' ? trainerFilter : undefined,
    };
    try {
      let res;
      if (deleteModal.selectAllMatching || deleteModal.memberIds.length > 1) {
        res = await adminService.bulkDeleteMembers({
          memberIds: deleteModal.memberIds,
          selectAllMatching: deleteModal.selectAllMatching,
          filters,
          reason: deleteModal.reason,
        });
      } else {
        res = await adminService.deleteMember(deleteModal.memberIds[0], {
          reason: deleteModal.reason,
        });
      }
      setDeleteModal((prev) => ({ ...prev, open: false, submitting: false }));
      setSelectedClientId(null);
      setClientDetailData(null);
      setActionSheetClient(null);
      if (res?.async && res?.job) {
        setActiveBulkDeleteJob(res.job);
        showFeedback('success', res.message || 'Deletion started successfully.');
      } else {
        window.dispatchEvent(new CustomEvent('mm:clear-member-selection'));
        showFeedback('success', res.message || 'Member(s) deleted safely.');
        await fetchClients();
      }
    } catch (err) {
      setDeleteModal((prev) => ({
        ...prev,
        submitting: false,
        submitError: err.message || 'Failed to delete member(s).',
      }));
    }
  };

  const handleArchiveSingleMember = (c) => {
    const memberId = c.id || c._id;
    setConfirmDialog({
      title: 'Archive Member',
      description: `Archive ${c.name}? They will be marked inactive, while historical attendance, memberships, and payment records remain intact.`,
      confirmLabel: 'Archive Member',
      isDanger: true,
      onConfirm: async () => {
        setConfirmDialog(null);
        await handleBulkArchive([memberId]);
      },
    });
  };

  const hasActiveFilters = Boolean(
    appliedSearch ||
      branchFilter !== 'ALL' ||
      membershipStatus !== 'ALL' ||
      accountStatus !== 'ALL' ||
      trainerFilter !== 'ALL' ||
      biometricStatusFilter !== 'ALL' ||
      registrationSourceFilter !== 'ALL' ||
      planFilter !== 'ALL' ||
      joiningDateFrom ||
      joiningDateTo ||
      expiryDateFrom ||
      expiryDateTo
  );

  const getBiometricStatusBadge = (status) => {
    switch (status) {
      case 'ENROLLED':
      case 'FINGERPRINT_ENROLLED':
      case 'FACE_ENROLLED':
        return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
      case 'DEVICE_USER_READY':
      case 'AWAITING_PHYSICAL_ENROLLMENT':
      case 'PENDING':
        return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
      case 'DEVICE_USER_SYNCING':
        return 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30';
      case 'ENROLLMENT_UNKNOWN':
      case 'UNKNOWN':
        return 'bg-purple-500/15 text-purple-300 border-purple-500/30';
      case 'SYNC_FAILED':
      case 'DEVICE_OFFLINE':
      case 'REVOKED':
        return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
      case 'DISABLED':
        return 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]';
      case 'NOT_ENROLLED':
      default:
        return 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]';
    }
  };

  const getBiometricStatusLabel = (status) => {
    switch (status) {
      case 'ENROLLED':
        return 'Enrolled';
      case 'FINGERPRINT_ENROLLED':
        return 'Fingerprint enrolled';
      case 'FACE_ENROLLED':
        return 'Face enrolled';
      case 'ENROLLMENT_UNKNOWN':
      case 'UNKNOWN':
        return 'Enrollment unknown';
      case 'DEVICE_USER_READY':
      case 'AWAITING_PHYSICAL_ENROLLMENT':
        return 'Enrollment required';
      case 'DEVICE_USER_SYNCING':
        return 'Synchronization pending';
      case 'PENDING':
        return 'Admin Approved';
      case 'SYNC_FAILED':
        return 'Synchronization failed';
      case 'DEVICE_OFFLINE':
        return 'Device Offline';
      case 'REVOKED':
        return 'Revoked';
      case 'DISABLED':
        return 'Disabled';
      case 'NOT_ENROLLED':
        return 'Not configured';
      default:
        return String(status || 'NOT_ENROLLED').replace(/_/g, ' ');
    }
  };

  const handleToggleBiometricLogs = async () => {
    if (bioLogsOpen) {
      setBioLogsOpen(false);
      return;
    }
    const targetId = clientDetailData?.profile?._id || clientDetailData?.client?.id;
    if (!targetId) return;
    setBioLogsOpen(true);
    if (bioLogsData) return;
    try {
      setBioLogsLoading(true);
      setBioLogsError('');
      const res = await biometricService.getClientLogs(targetId, {
        branchId: selectedBranch !== 'ALL' ? selectedBranch : '',
      });
      setBioLogsData(res);
    } catch (err) {
      setBioLogsError(err.message || 'Failed to load biometric logs.');
    } finally {
      setBioLogsLoading(false);
    }
  };

  const loadBioEnrollDevices = async (branchIdVal) => {
    try {
      const res = await biometricService.getDevices({ branchId: branchIdVal || 'ALL' });
      const activeList = (res.devices || []).filter((d) => d.isActive && d.status !== 'DISABLED');
      const preferred =
        activeList.find((d) => d.supportsRemoteEnrollment && d.status === 'ONLINE') ||
        activeList.find((d) => d.supportsRemoteEnrollment) ||
        activeList[0];
      setBioEnrollDevices(activeList);
      setBioEnrollForm((prev) => ({
        ...prev,
        deviceId: activeList.some((d) => d._id === prev.deviceId) ? prev.deviceId : (preferred?._id || ''),
      }));
      return preferred?._id || '';
    } catch (err) {
      setBioEnrollDevices([]);
      return '';
    }
  };

  const refreshBioEnrollmentDetails = async (enrollmentId) => {
    if (!enrollmentId) {
      setBioEnrollDetails(null);
      return null;
    }
    try {
      const details = await biometricService.getEnrollmentDetails(enrollmentId);
      setBioEnrollDetails(details);
      return details;
    } catch {
      return null;
    }
  };

  const openBiometricWorkflowModal = async () => {
    const bio = clientDetailData?.biometricSummary;
    const defaultBranchId =
      clientDetailData?.client?.branch?._id ||
      clientDetailData?.client?.branch ||
      clientDetailData?.profile?.branchId?._id ||
      clientDetailData?.profile?.branchId ||
      branches[0]?._id ||
      '';
    setBioEnrollError(null);
    setBioEnrollDetails(null);
    setBioEnrollForm({
      branchId: defaultBranchId,
      deviceId: bio?.deviceId || '',
      biometricUserId: bio?.biometricUserId || '',
      captureType: 'FACE',
    });
    setIsBioEnrollModalOpen(true);
    await Promise.all([
      loadBioEnrollDevices(defaultBranchId),
      bio?.enrollmentId ? refreshBioEnrollmentDetails(bio.enrollmentId) : Promise.resolve(null),
    ]);
  };

  const handleStartBiometricSetup = async () => {
    const bio = clientDetailData?.biometricSummary;
    const profileId = clientDetailData?.profile?._id;
    if (!profileId || !bioEnrollForm.deviceId) {
      setBioEnrollError('A registered branch biometric device is required.');
      return;
    }
    // Never create a second enrollment if one already exists
    if (bio?.enrollmentId) {
      await refreshBioEnrollmentDetails(bio.enrollmentId);
      return;
    }
    try {
      setBioEnrollBusy(true);
      setBioEnrollError(null);
      const created = await biometricService.initiatePhysicalEnrollment({
        clientProfileId: profileId,
        deviceId: bioEnrollForm.deviceId,
      });
      const enrollmentId = created?.enrollment?._id;
      if (enrollmentId) {
        await biometricService.approveEnrollment(enrollmentId, {
          deviceId: bioEnrollForm.deviceId,
          biometricUserId: created.enrollment?.biometricUserId || '',
        });
        await refreshBioEnrollmentDetails(enrollmentId);
      }
      showFeedback('success', 'Biometric access setup initiated.');
      await handleOpenClientDetails(clientDetailData.client.id);
    } catch (err) {
      setBioEnrollError(err.message || 'Failed to set up biometric access.');
    } finally {
      setBioEnrollBusy(false);
    }
  };

  const handleRetryBiometricSync = async () => {
    const enrollmentId = clientDetailData?.biometricSummary?.enrollmentId;
    if (!enrollmentId) return;
    try {
      setBioEnrollBusy(true);
      setBioActionLoading(true);
      setBioEnrollError(null);
      await biometricService.retryEnrollmentSync(enrollmentId);
      showFeedback('success', 'Biometric setup retry triggered.');
      await Promise.all([
        handleOpenClientDetails(clientDetailData.client.id),
        refreshBioEnrollmentDetails(enrollmentId),
      ]);
    } catch (err) {
      const msg = err.message || 'Failed to retry biometric setup.';
      setBioEnrollError(msg);
      showFeedback('error', msg);
    } finally {
      setBioEnrollBusy(false);
      setBioActionLoading(false);
    }
  };

  const handleRefreshBiometricModal = async () => {
    const enrollmentId = clientDetailData?.biometricSummary?.enrollmentId;
    if (!enrollmentId) return;
    try {
      setBioEnrollBusy(true);
      await Promise.all([
        handleOpenClientDetails(clientDetailData.client.id),
        refreshBioEnrollmentDetails(enrollmentId),
      ]);
    } finally {
      setBioEnrollBusy(false);
    }
  };

  const handleConfirmPhysicalFaceEnrollment = async () => {
    const enrollmentId = clientDetailData?.biometricSummary?.enrollmentId;
    if (!enrollmentId) return;
    try {
      setBioEnrollBusy(true);
      setBioEnrollError(null);
      await biometricService.confirmPhysicalFaceEnrollment(enrollmentId);
      showFeedback('success', 'Physical face enrollment confirmed. Biometric access is now active.');
      await Promise.all([
        handleOpenClientDetails(clientDetailData.client.id),
        refreshBioEnrollmentDetails(enrollmentId),
      ]);
    } catch (err) {
      setBioEnrollError(err.message || 'Failed to confirm physical face enrollment.');
    } finally {
      setBioEnrollBusy(false);
    }
  };

  const handleDisableBiometric = async () => {
    const mappingId = clientDetailData?.biometricSummary?.mappingId;
    if (!mappingId) return;
    if (!window.confirm('Disable biometric access for this member on the terminal?')) return;
    try {
      setBioActionLoading(true);
      await biometricService.unmapUser(mappingId);
      showFeedback('success', 'Biometric access disabled.');
      await handleOpenClientDetails(clientDetailData.client.id);
    } catch (err) {
      showFeedback('error', err.message || 'Failed to disable biometric access.');
    } finally {
      setBioActionLoading(false);
    }
  };

  const handleExportCSV = () => {
    const exportData = clients.map((c) => ({
      ClientID: c.clientId || '—',
      Name: c.name,
      Email: c.email,
      Phone: c.phone,
      Branch: c.branch?.city || '',
      Status: c.status,
      MembershipPlan: c.membership?.planName || 'None',
      MembershipStatus: c.membership?.status || 'NO_MEMBERSHIP',
      ExpiryDate: c.membership?.expiryDate ? new Date(c.membership.expiryDate).toLocaleDateString() : '—',
      Trainer: c.trainer?.name || 'No Trainer Assigned',
      RegisteredOn: new Date(c.createdAt).toLocaleDateString(),
    }));
    adminService.exportToCSV(exportData, `clients_${Date.now()}.csv`);
  };

  const handleOpenClientDetails = async (id, focusSection = null) => {
    setActionSheetClient(null);
    if (!id) return;
    try {
      sessionStorage.setItem(
        'mm_members_list_state',
        JSON.stringify({
          searchQuery,
          branchFilter,
          statusFilter,
          page,
          scrollY: window.scrollY || 0,
        })
      );
    } catch {
      // ignore storage errors
    }
    const tabMap = {
      biometric: 'biometrics',
      biometrics: 'biometrics',
      payments: 'payments',
      memberships: 'memberships',
      attendance: 'attendance',
      activity: 'activity',
    };
    const targetTab = tabMap[String(focusSection || '').toLowerCase()] || 'overview';
    if (onNavigate) {
      onNavigate(`/admin/members/${id}?tab=${targetTab}`);
      return;
    }
  };

  // Legacy fallback block preserved unreachable
  const _legacyUnusedOpen = async (id) => {
    try {
      const [res, invRes] = await Promise.all([
        adminService.getClientDetails(id),
        adminService.getClientInvoices(id).catch(() => ({ invoices: [] })),
      ]);
      setClientDetailData(res);
      setClientInvoices(invRes.invoices || []);
    } catch (err) {
      setSelectedClientId(null);
      showFeedback('error', err.message || 'Failed to fetch client dossier');
    } finally {
      setDetailLoading(false);
      setInvoicesLoading(false);
    }
  };

  const handleOpenEdit = (c) => {
    setActionSheetClient(null);
    setEditError(null);
    const id = c.id || c._id;
    setEditTargetId(id);
    const profile = clientDetailData?.profile;
    setEditForm({
      name: c.name || '',
      phone: c.phone || '',
      email: c.email || '',
      gender: profile?.gender || c.gender || '',
      age: profile?.age ?? c.age ?? '',
      dateOfBirth: profile?.dateOfBirth ? new Date(profile.dateOfBirth).toISOString().slice(0, 10) : '',
      address: profile?.address || c.address || '',
      emergencyContact: profile?.emergencyContact || c.emergencyContact || '',
      notes: profile?.notes || c.notes || '',
      branchId: c.branch?._id || '',
      fitnessGoal: c.fitnessGoal || profile?.fitnessGoal || 'General Fitness',
      experienceLevel: c.experienceLevel || profile?.experienceLevel || 'Beginner',
    });
    setIsEditModalOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTargetId) return;
    setEditError(null);
    try {
      setSavingEdit(true);
      await adminService.updateClient(editTargetId, editForm);
      setIsEditModalOpen(false);
      showFeedback('success', 'Client profile updated successfully.');
      await fetchClients();
      if (selectedClientId === editTargetId) {
        handleOpenClientDetails(editTargetId);
      }
    } catch (err) {
      setEditError(err.message || 'Failed to update client');
    } finally {
      setSavingEdit(false);
    }
  };

  const requestToggleStatus = (client) => {
    setActionSheetClient(null);
    const targetId = client.id || client._id;
    const newSt = client.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const isSuspending = newSt === 'SUSPENDED';

    setConfirmDialog({
      title: isSuspending ? 'Suspend Client Account' : 'Reactivate Client Account',
      confirmLabel: isSuspending ? 'Suspend Account' : 'Reactivate Account',
      tone: isSuspending ? 'red' : 'emerald',
      description: isSuspending
        ? `Suspend ${client.name}? They will not be able to log in or access member features until reactivated.`
        : `Restore active Member Portal access for ${client.name}?`,
      onConfirm: async () => {
        try {
          setBusyClientId(targetId);
          await adminService.updateClientStatus(targetId, newSt);
          setConfirmDialog(null);
          showFeedback('success', `${client.name} status updated to ${newSt}.`);
          await fetchClients();
          if (selectedClientId === targetId) {
            handleOpenClientDetails(targetId);
          }
        } catch (err) {
          setConfirmDialog(null);
          showFeedback('error', err.message || 'Failed to update status');
        } finally {
          setBusyClientId(null);
        }
      },
    });
  };

  const handleOpenTrainerModal = (client) => {
    setActionSheetClient(null);
    setTrainerAssignError(null);
    setTrainerModalClient(client);
    setSelectedTrainerId(client.trainer?._id || client.trainer?.id || '');
    setIsTrainerModalOpen(true);
  };

  const handleConfirmTrainerModal = async (e) => {
    e.preventDefault();
    const targetId = trainerModalClient?.id || trainerModalClient?._id;
    if (!targetId) return;
    setTrainerAssignError(null);
    try {
      setAssigningTrainer(true);
      await adminService.assignTrainer(targetId, selectedTrainerId);
      setIsTrainerModalOpen(false);
      showFeedback(
        'success',
        selectedTrainerId ? 'Trainer assigned successfully.' : 'Trainer unassigned successfully.'
      );
      await fetchClients();
      if (selectedClientId === targetId) {
        handleOpenClientDetails(targetId);
      }
    } catch (err) {
      setTrainerAssignError(err.message || 'Failed to assign trainer');
    } finally {
      setAssigningTrainer(false);
    }
  };

  const handleAssignTrainerInline = async (trainerId) => {
    if (!selectedClientId) return;
    const chosenTrainer = activeTrainers.find((t) => t.id === trainerId);
    setConfirmDialog({
      title: trainerId ? 'Confirm Trainer Assignment' : 'Remove Trainer Assignment',
      confirmLabel: trainerId ? 'Assign Trainer' : 'Unassign Trainer',
      tone: 'red',
      description: trainerId
        ? `Assign ${chosenTrainer?.name || 'selected trainer'} to ${clientDetailData?.client?.name}?`
        : `Remove assigned trainer for ${clientDetailData?.client?.name}?`,
      onConfirm: async () => {
        try {
          await adminService.assignTrainer(selectedClientId, trainerId);
          setConfirmDialog(null);
          showFeedback(
            'success',
            trainerId ? 'Trainer assigned successfully.' : 'Trainer unassigned successfully.'
          );
          await handleOpenClientDetails(selectedClientId);
          await fetchClients();
        } catch (err) {
          setConfirmDialog(null);
          showFeedback('error', err.message || 'Failed to assign trainer');
        }
      },
    });
  };

  const handleOpenPasswordModal = (client) => {
    setActionSheetClient(null);
    setPasswordError(null);
    setNewPassword('');
    setPasswordTargetClient(client);
    setIsPasswordModalOpen(true);
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setPasswordError(null);
    const targetId = passwordTargetClient?.id || passwordTargetClient?._id || selectedClientId;
    if (!targetId) return;
    if (newPassword.length < 8) {
      setPasswordError('Password must be at least 8 characters long.');
      return;
    }
    try {
      setSavingPassword(true);
      await adminService.resetClientPassword(targetId, newPassword);
      setIsPasswordModalOpen(false);
      setNewPassword('');
      showFeedback('success', 'Client password reset successfully.');
    } catch (err) {
      setPasswordError(err.message || 'Failed to reset password');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleOpenAddModal = () => {
    setAddError(null);
    setAddDuplicateClient(null);
    setNewlyCreatedClient(null);
    const defaultBranchId =
      selectedBranch && selectedBranch !== 'ALL' && branches.some((b) => b._id === selectedBranch)
        ? selectedBranch
        : branches[0]?._id || '';
    const branchPlans = getActivePlansForBranch(defaultBranchId);
    const firstPlan = branchPlans[0] || null;
    const firstPrice = firstPlan ? getPlanPricingForBranch(firstPlan, defaultBranchId).finalPrice : '';
    const firstDays = firstPlan ? firstPlan.durationDays || (firstPlan.durationMonths || 1) * 30 : 30;
    const todayStr = new Date().toISOString().slice(0, 10);
    setAddForm({
      name: '',
      email: '',
      phone: '',
      gender: '',
      age: '',
      dateOfBirth: '',
      address: '',
      emergencyContact: '',
      registrationDate: todayStr,
      notes: '',
      createLoginAccess: false,
      branchId: defaultBranchId,
      fitnessGoal: 'General Fitness',
      experienceLevel: 'Beginner',
      trainerId: '',
      assignMembershipNow: true,
      planId: firstPlan?._id || '',
      startDate: todayStr,
      durationDays: firstDays,
      amount: firstPrice,
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      paidAmount: firstPrice,
      allowAccessWithBalance: true,
      biometricConsentAgreed: false,
    });
    setIsAddModalOpen(true);
  };

  const handleCreateClientSubmit = async (e) => {
    e.preventDefault();
    if (submittingAdd) return;
    setAddError(null);
    setAddDuplicateClient(null);
    try {
      setSubmittingAdd(true);
      const { biometricConsentAgreed, ...clientPayload } = addForm;
      const res = await adminService.createClient({
        ...clientPayload,
        biometricConsentAgreed: Boolean(biometricConsentAgreed),
      });
      const createdProfileId = res.client?.profileId || res.client?.id;
      let assignedMembership = null;
      let generatedInvoice = null;
      let generatedPayment = null;
      let backendBioEnrollment = res.biometricEnrollment || null;
      let biometricSyncStatus = res.biometricSyncStatus || 'NOT_REQUESTED';

      if (addForm.assignMembershipNow && addForm.planId && createdProfileId) {
        const totalFee = Number(addForm.amount || 0);
        const computedPaid =
          addForm.paymentStatus === 'PENDING'
            ? 0
            : addForm.paymentStatus === 'PARTIAL'
            ? Math.min(totalFee, Math.max(0, Number(addForm.paidAmount || 0)))
            : totalFee;

        const memRes = await adminService.createClientMembership({
          ...(res.client?.userId ? { userId: res.client.userId } : { clientProfileId: createdProfileId }),
          branchId: addForm.branchId,
          planId: addForm.planId,
          durationDays: Number(addForm.durationDays) || 30,
          amount: totalFee,
          startDate: addForm.startDate,
          paymentMethod: addForm.paymentMethod,
          paymentStatus: addForm.paymentStatus,
          paidAmount: computedPaid,
          allowAccessWithBalance: addForm.allowAccessWithBalance,
          biometricConsentAgreed: Boolean(biometricConsentAgreed),
        });
        assignedMembership = memRes.membership || null;
        generatedInvoice = memRes.invoice || null;
        generatedPayment = memRes.payment || null;
        if (memRes.biometricEnrollment) {
          backendBioEnrollment = memRes.biometricEnrollment;
        }
        if (memRes.biometricSyncStatus) {
          biometricSyncStatus = memRes.biometricSyncStatus;
        }
      }

      const branchObj = branches.find((b) => b._id === addForm.branchId);
      const confirmedClient = {
        ...res.client,
        id: res.client?.id || res.client?.profileId,
        profileId: createdProfileId,
        branch: branchObj || { _id: addForm.branchId },
        branchId: res.client?.branchId || addForm.branchId,
        membership: assignedMembership,
        activeMembership: assignedMembership,
        membershipStatus: assignedMembership?.status || 'NONE',
        invoice: generatedInvoice,
        payment: generatedPayment,
        biometricEnrollment: backendBioEnrollment,
        biometricSyncStatus,
        emailDelivered: res.emailDelivered ?? false,
        emailNotice: res.emailNotice || null,
        manualActivationUrl: res.manualActivationUrl || null,
      };

      // Only optimistically prepend when the new member matches active branch, filters,
      // default newest-first sorting, and pagination page 1.
      const effectiveBranchFilter = branchFilter || selectedBranch || 'ALL';
      const matchesBranch =
        effectiveBranchFilter === 'ALL' ||
        String(confirmedClient.branchId) === String(effectiveBranchFilter);
      const hasSearch = Boolean(appliedSearch && appliedSearch.trim());
      const matchesMembershipFilter =
        !membershipStatus ||
        membershipStatus === 'ALL' ||
        String(confirmedClient.membershipStatus || 'NONE').toUpperCase() === String(membershipStatus).toUpperCase();
      const matchesAccountFilter =
        !accountStatus || accountStatus === 'ALL' || String(confirmedClient.accountAccessStatus || '').toUpperCase() === String(accountStatus).toUpperCase();
      const matchesTrainerFilter = !trainerFilter || trainerFilter === 'ALL';
      const matchesBioFilter = !biometricStatusFilter || biometricStatusFilter === 'ALL';
      const matchesSourceFilter =
        !registrationSourceFilter || registrationSourceFilter === 'ALL' || registrationSourceFilter === 'ADMIN_REGISTERED';
      const matchesPlanFilter = !planFilter || planFilter === 'ALL';
      const isDefaultNewestSort =
        (!sortBy || sortBy === 'createdAt' || sortBy === 'joiningDate' || sortBy === 'newest') &&
        (!sortOrder || sortOrder === 'desc');

      if (
        page === 1 &&
        matchesBranch &&
        !hasSearch &&
        matchesMembershipFilter &&
        matchesAccountFilter &&
        matchesTrainerFilter &&
        matchesBioFilter &&
        matchesSourceFilter &&
        matchesPlanFilter &&
        isDefaultNewestSort
      ) {
        setClients((prev) => {
          if (!Array.isArray(prev)) return [confirmedClient];
          const exists = prev.some((c) => String(c.id || c._id || c.profileId) === String(confirmedClient.id));
          if (exists) return prev;
          return [confirmedClient, ...prev].slice(0, pageSize || 25);
        });
      }
      setNewlyCreatedClient(confirmedClient);
      showFeedback(
        'success',
        biometricSyncStatus === 'QUEUED'
          ? 'Member registered successfully. Biometric sync is queued durably in the background.'
          : biometricSyncStatus === 'ENQUEUE_FAILED'
          ? 'Member registered successfully, but biometric sync could not be queued. Please retry from Biometric Devices.'
          : 'Member registered successfully.'
      );

      // Refresh directory silently in the background to reconcile server-computed stats, sorting & pagination
      Promise.resolve().then(() => {
        fetchClients();
      });
    } catch (err) {
      if (err.status === 409 && err.data?.existingClient) {
        setAddDuplicateClient(err.data.existingClient);
      }
      setAddError(err.message || 'Failed to create client');
    } finally {
      setSubmittingAdd(false);
    }
  };

  const getActivePlansForBranch = (branchId) => {
    return plans.filter((p) => {
      if (p.isActive === false) return false;
      if (!branchId || !p.branchPricing || p.branchPricing.length === 0) return true;
      const bp = p.branchPricing.find(
        (b) => (b.branchId?._id || b.branchId || '').toString() === branchId.toString()
      );
      return !bp || bp.isAvailable !== false;
    });
  };

  const getPlanPricingForBranch = (plan, branchId) => {
    if (!plan) return { basePrice: 0, joiningFee: 0, discount: 0, finalPrice: 0 };
    const bp = branchId
      ? plan.branchPricing?.find(
          (b) => (b.branchId?._id || b.branchId || '').toString() === branchId.toString()
        )
      : null;
    const basePrice = bp?.price ?? plan.price ?? 0;
    const joiningFee = bp?.joiningFee ?? plan.joiningFee ?? 0;
    const discount = bp?.discount ?? plan.discount ?? 0;
    const finalPrice = bp?.finalPrice ?? Math.max(0, basePrice + joiningFee - discount);
    return { basePrice, joiningFee, discount, finalPrice };
  };

  const handleOpenRenewalModal = (client) => {
    setActionSheetClient(null);
    const profileId = client?.profileId || client?._id || null;
    const uId = client?.userId || client?.id || null;
    setRenewalModalTarget({
      clientProfileId: profileId,
      userId: uId,
    });
  };

  const handleOpenAssignMembershipModal = (client) => {
    setActionSheetClient(null);
    setAssignError(null);
    const targetBranchId = client.branch?._id || client.branch || branches[0]?._id;
    const branchPlans = getActivePlansForBranch(targetBranchId);
    const defaultPlan = branchPlans[0] || plans[0];
    const pricing = getPlanPricingForBranch(defaultPlan, targetBranchId);
    setAssignTargetClient(client);
    setAssignForm({
      planId: defaultPlan?._id || '',
      startDate: new Date().toISOString().slice(0, 10),
      amount: pricing.finalPrice,
      partialAmount: '',
      paymentMethod: 'CASH',
      paymentStatus: 'FULL',
      referenceNumber: '',
      biometricConsentAgreed: false,
    });
    setIsAssignModalOpen(true);
  };

  const handleAssignMembership = async (e) => {
    e.preventDefault();
    setAssignError(null);
    if (!assignForm.planId) {
      setAssignError('Please select a membership plan.');
      return;
    }
    const clientObj = assignTargetClient || clientDetailData?.client;
    const clientId = clientObj?.id || clientObj?._id || selectedClientId;
    if (!clientId) {
      setAssignError('No client selected.');
      return;
    }
    try {
      setAssignLoading(true);
      const selectedPlan = plans.find((p) => p._id === assignForm.planId);
      const branchId = clientObj?.branch?._id || clientObj?.branch || branches[0]?._id;
      const isWalkIn = clientObj?.accountAccessStatus === 'NOT_CREATED' || clientObj?.status === 'NOT_CREATED';

      // Determine paid amount based on payment status
      let paidAmount;
      if (assignForm.paymentStatus === 'FULL') {
        paidAmount = assignForm.amount !== '' ? Number(assignForm.amount) : undefined;
      } else if (assignForm.paymentStatus === 'PARTIAL') {
        paidAmount = assignForm.partialAmount !== '' ? Number(assignForm.partialAmount) : 0;
      } else {
        // PENDING
        paidAmount = 0;
      }

      const assignRes = await adminService.createClientMembership({
        ...(isWalkIn ? { clientProfileId: clientId } : { userId: clientId }),
        branchId,
        planId: assignForm.planId,
        planName: selectedPlan?.name,
        amount: assignForm.amount !== '' ? Number(assignForm.amount) : undefined,
        paidAmount,
        paymentMethod: assignForm.paymentMethod || 'CASH',
        paymentStatus: assignForm.paymentStatus,
        referenceNumber: assignForm.referenceNumber || undefined,
        startDate: assignForm.startDate,
        allowAccessWithBalance: false,
        biometricConsentAgreed: Boolean(assignForm.biometricConsentAgreed),
      });

      setIsAssignModalOpen(false);
      showFeedback(
        'success',
        assignRes?.biometricEnrollment
          ? 'Membership assigned. Biometric setup will start automatically after consent. The client must complete face enrollment at the branch device.'
          : 'Membership assigned successfully.'
      );
      await fetchClients();
      if (selectedClientId === clientId) {
        handleOpenClientDetails(clientId);
      }
    } catch (err) {
      setAssignError(err.message || 'Failed to assign membership');
    } finally {
      setAssignLoading(false);
    }
  };

  // ── Record Payment handler ──
  const handleOpenRecordPayment = (invoice) => {
    setRecordPaymentInvoice(invoice);
    setRecordPaymentError(null);
    setRecordPaymentForm({
      amount: invoice.balanceAmount || '',
      paymentMethod: 'CASH',
      paymentDate: new Date().toISOString().slice(0, 10),
      referenceNumber: '',
      notes: '',
    });
    setIsRecordPaymentOpen(true);
  };

  const handleSubmitRecordPayment = async (e) => {
    e.preventDefault();
    if (!recordPaymentInvoice) return;
    setRecordPaymentError(null);
    try {
      setRecordPaymentLoading(true);
      await adminService.recordInvoicePayment(recordPaymentInvoice._id || recordPaymentInvoice.id, {
        amount: Number(recordPaymentForm.amount),
        paymentMethod: recordPaymentForm.paymentMethod,
        paymentDate: recordPaymentForm.paymentDate,
        referenceNumber: recordPaymentForm.referenceNumber || undefined,
        notes: recordPaymentForm.notes || undefined,
      });
      setIsRecordPaymentOpen(false);
      showFeedback('success', `Payment of ₹${recordPaymentForm.amount} recorded successfully.`);
      if (selectedClientId) {
        await handleOpenClientDetails(selectedClientId);
        // Refresh invoices
        const invRes = await adminService.getClientInvoices(selectedClientId).catch(() => ({ invoices: [] }));
        setClientInvoices(invRes.invoices || []);
      }
    } catch (err) {
      setRecordPaymentError(err.message || 'Failed to record payment');
    } finally {
      setRecordPaymentLoading(false);
    }
  };

  // ── Create Login Access handler ──
  const handleCreateLoginAccess = async () => {
    if (!selectedClientId) return;
    setCreatingLoginAccess(true);
    setLoginAccessResult(null);
    try {
      const res = await adminService.createClientLoginAccess(selectedClientId);
      setLoginAccessResult({ success: true, message: res.message || 'Login access created.', url: res.manualActivationUrl });
      showFeedback('success', 'Login access created successfully.');
      await handleOpenClientDetails(selectedClientId);
    } catch (err) {
      setLoginAccessResult({ success: false, message: err.message || 'Failed to create login access' });
    } finally {
      setCreatingLoginAccess(false);
    }
  };

  // ── Resend Invitation handler ──
  const handleResendClientInvitation = async () => {
    if (!selectedClientId) return;
    setResendingInvitation(true);
    setLoginAccessResult(null);
    try {
      const res = await adminService.resendClientInvitation(selectedClientId);
      setLoginAccessResult({
        success: true,
        message: res.message || 'Activation invitation processed.',
        url: res.manualActivationUrl || null,
      });
      showFeedback('success', res.emailDelivered ? 'Activation invitation emailed.' : 'New activation link generated.');
    } catch (err) {
      setLoginAccessResult({ success: false, message: err.message || 'Failed to resend invitation' });
    } finally {
      setResendingInvitation(false);
    }
  };

  const getMembershipDisplay = (membership) => {
    if (!membership) {
      return {
        hasRecord: false,
        label: 'NO MEMBERSHIP',
        badgeClass: 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]',
        state: 'NONE',
      };
    }
    const isActive = membership.status === 'ACTIVE' && !membership.isExpired;
    if (isActive) {
      return {
        hasRecord: true,
        label: 'ACTIVE',
        badgeClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
        state: 'ACTIVE',
      };
    }
    if (membership.status === 'PENDING' || membership.status === 'PENDING_PAYMENT') {
      return {
        hasRecord: true,
        label: 'PENDING PAYMENT',
        badgeClass: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
        state: 'PENDING',
      };
    }
    if (membership.status === 'CANCELLED') {
      return {
        hasRecord: true,
        label: 'CANCELLED',
        badgeClass: 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]',
        state: 'CANCELLED',
      };
    }
    return {
      hasRecord: true,
      label: 'EXPIRED',
      badgeClass: 'bg-[#F03B2E]/15 text-[#FF493B] border-[#F03B2E]/35',
      state: 'EXPIRED',
    };
  };

  const renderAccountBadge = (status) => {
    if (status === 'ACTIVE') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 whitespace-nowrap">
          ACTIVE
        </span>
      );
    }
    if (status === 'SUSPENDED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[#F03B2E]/15 text-[#FF493B] border border-[#F03B2E]/35 whitespace-nowrap">
          SUSPENDED
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[#1E1E24] text-[#9CA0A8] border border-[#2A2A32] whitespace-nowrap">
        {status || 'INACTIVE'}
      </span>
    );
  };

  const startIndex = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(totalCount, page * pageSize);

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      <MemberDirectoryView
        clients={clients}
        summary={summary}
        totalCount={totalCount}
        page={page}
        totalPages={totalPages}
        pageSize={pageSize}
        setPage={setPage}
        setPageSize={setPageSize}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={handleSortChange}
        onResetSort={handleResetSort}
        loading={loading}
        error={error}
        onRetry={fetchClients}
        search={search}
        setSearch={setSearch}
        branchFilter={branchFilter}
        setBranchFilter={setBranchFilter}
        membershipStatus={membershipStatus}
        setMembershipStatus={setMembershipStatus}
        accountStatus={accountStatus}
        setAccountStatus={setAccountStatus}
        trainerFilter={trainerFilter}
        setTrainerFilter={setTrainerFilter}
        biometricStatusFilter={biometricStatusFilter}
        setBiometricStatusFilter={setBiometricStatusFilter}
        registrationSourceFilter={registrationSourceFilter}
        setRegistrationSourceFilter={setRegistrationSourceFilter}
        planFilter={planFilter}
        setPlanFilter={setPlanFilter}
        joiningDateFrom={joiningDateFrom}
        setJoiningDateFrom={setJoiningDateFrom}
        joiningDateTo={joiningDateTo}
        setJoiningDateTo={setJoiningDateTo}
        expiryDateFrom={expiryDateFrom}
        setExpiryDateFrom={setExpiryDateFrom}
        expiryDateTo={expiryDateTo}
        setExpiryDateTo={setExpiryDateTo}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        branches={branches}
        plans={plans}
        activeTrainers={activeTrainers}
        actionFeedback={actionFeedback}
        setActionFeedback={setActionFeedback}
        onNavigate={onNavigate}
        onExportCsv={handleExportCSV}
        onOpenAddMember={handleOpenAddModal}
        onViewProfile={handleOpenClientDetails}
        onEditMember={handleOpenEdit}
        onRenewMembership={(c) => handleOpenRenewalModal(c)}
        onAssignMembership={(c) => handleOpenAssignMembershipModal(c)}
        onRecordPayment={(c) => handleOpenClientDetails(c.id || c._id, "payments")}
        onManageBiometric={(c) => handleOpenClientDetails(c.id || c._id)}
        onAssignTrainer={(c) => handleOpenTrainerModal(c)}
        onToggleAccountStatus={(c) => requestToggleStatus(c)}
        onCreateOnlineAccount={(c) => handleOpenClientDetails(c.id || c._id)}
        onArchiveSingleMember={handleArchiveSingleMember}
        onBulkExport={handleBulkExport}
        onBulkAssignTrainer={handleBulkAssignTrainer}
        onBulkSyncBiometric={handleBulkSyncBiometric}
        onBulkSendReminders={handleBulkSendReminders}
        onBulkArchive={handleBulkArchive}
        onDeleteSingleMember={(c) => openDeleteConfirmation({ memberIds: [c.id || c._id], selectAllMatching: false })}
        onBulkDelete={({ memberIds, selectAllMatching }) =>
          openDeleteConfirmation({ memberIds, selectAllMatching })
        }
        onMemberRestored={fetchClients}
        onFeedback={showFeedback}
        userRole={user?.role}
        biometricDevices={biometricDevices}
      />

      {/* ── MOBILE CLIENT ACTION BOTTOM SHEET ── */}
      {actionSheetClient && (() => {
        const mInfo = getMembershipDisplay(actionSheetClient.membership);
        const sheetId = actionSheetClient.id || actionSheetClient._id;
        return (
          <div
            id="client-action-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`Manage ${actionSheetClient.name}`}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 "
            onClick={() => setActionSheetClient(null)}
          >
            <div
              className="bg-[#16161A] border-t sm:border border-[#2A2A32] rounded-t-2xl sm:rounded-xl w-full sm:max-w-md max-h-[88dvh] flex flex-col overflow-hidden shadow-lg pb-[env(safe-area-inset-bottom)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="pt-2.5 sm:pt-4 px-5 pb-4 border-b border-[#1E1E24] shrink-0">
                <div className="w-10 h-1 bg-[#2A2A32] rounded-full mx-auto mb-3 sm:hidden" />
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-label text-[#F03B2E] block mb-0.5">CLIENT ACTIONS</span>
                    <h3 className="mm-page-title text-lg sm:text-xl truncate">
                      {actionSheetClient.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5">
                      {renderAccountBadge(actionSheetClient.status)}
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold uppercase border ${mInfo.badgeClass}`}
                      >
                        {mInfo.label}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActionSheetClient(null)}
                    aria-label="Close action menu"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#9CA0A8] hover:text-white border border-[#2A2A32] cursor-pointer shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleOpenClientDetails(sheetId)}
                    className="min-h-[48px] px-3 py-2.5 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider text-[#F5F5F7] flex items-center gap-2 cursor-pointer"
                  >
                    <Eye className="w-4 h-4 text-[#F03B2E] shrink-0" />
                    <span className="truncate">View Profile</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenEdit(actionSheetClient)}
                    className="min-h-[48px] px-3 py-2.5 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider text-[#F5F5F7] flex items-center gap-2 cursor-pointer"
                  >
                    <Edit className="w-4 h-4 text-[#F03B2E] shrink-0" />
                    <span className="truncate">Edit Details</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenTrainerModal(actionSheetClient)}
                    className="min-h-[48px] px-3 py-2.5 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider text-[#F5F5F7] flex items-center gap-2 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4 text-[#F03B2E] shrink-0" />
                    <span className="truncate">
                      {actionSheetClient.trainer ? 'Change Trainer' : 'Assign Trainer'}
                    </span>
                  </button>

                  {mInfo.state === 'ACTIVE' || mInfo.state === 'PENDING' ? (
                    <button
                      type="button"
                      onClick={() => handleOpenClientDetails(sheetId, 'membership')}
                      className="min-h-[48px] px-3 py-2.5 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider text-[#F5F5F7] flex items-center gap-2 cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4 text-[#F03B2E] shrink-0" />
                      <span className="truncate">View Membership</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        mInfo.state === 'EXPIRED' || mInfo.state === 'CANCELLED'
                          ? handleOpenRenewalModal(actionSheetClient)
                          : handleOpenAssignMembershipModal(actionSheetClient)
                      }
                      className="min-h-[48px] px-3 py-2.5 rounded-xl bg-[#F03B2E]/15 hover:bg-[#F03B2E]/25 border border-[#F03B2E]/40 text-xs font-bold uppercase tracking-wider text-[#F5F5F7] flex items-center gap-2 cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4 text-[#F03B2E] shrink-0" />
                      <span className="truncate">
                        {mInfo.state === 'EXPIRED' || mInfo.state === 'CANCELLED'
                          ? 'Renew membership'
                          : 'Assign Membership'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleOpenClientDetails(sheetId, 'attendance')}
                    className="min-h-[48px] px-3 py-2.5 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider text-[#F5F5F7] flex items-center gap-2 cursor-pointer"
                  >
                    <CalendarCheck className="w-4 h-4 text-[#F03B2E] shrink-0" />
                    <span className="truncate">Attendance</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenClientDetails(sheetId, 'payments')}
                    className="min-h-[48px] px-3 py-2.5 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider text-[#F5F5F7] flex items-center gap-2 cursor-pointer"
                  >
                    <Receipt className="w-4 h-4 text-[#F03B2E] shrink-0" />
                    <span className="truncate">Payments</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenPasswordModal(actionSheetClient)}
                    className="min-h-[48px] px-3 py-2.5 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider text-[#F5F5F7] flex items-center gap-2 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4 text-[#F03B2E] shrink-0" />
                    <span className="truncate">Reset Password</span>
                  </button>

                  {actionSheetClient.status === 'ACTIVE' ? (
                    <button
                      type="button"
                      onClick={() => requestToggleStatus(actionSheetClient)}
                      className="min-h-[48px] px-3 py-2.5 rounded-xl bg-[#F03B2E]/15 hover:bg-[#F03B2E]/25 border border-[#F03B2E]/40 text-xs font-bold uppercase tracking-wider text-[#FF493B] flex items-center gap-2 cursor-pointer"
                    >
                      <PauseCircle className="w-4 h-4 shrink-0" />
                      <span className="truncate">Suspend</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => requestToggleStatus(actionSheetClient)}
                      className="min-h-[48px] px-3 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span className="truncate">Reactivate</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActionSheetClient(null);
                      openDeleteConfirmation({ memberIds: [sheetId], selectAllMatching: false });
                    }}
                    className="col-span-2 min-h-[48px] px-3 py-2.5 rounded-xl bg-red-600/15 hover:bg-red-600/25 border border-red-500/40 text-xs font-bold uppercase tracking-wider text-red-400 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>Delete Member</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── CONFIRMATION DIALOG ── */}
      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={confirmDialog.title}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 "
          onClick={() => setConfirmDialog(null)}
        >
          <div
            className="bg-[#16161A] border-t sm:border border-[#2A2A32] rounded-t-2xl sm:rounded-xl w-full sm:max-w-md p-5 sm:p-6 space-y-4 shadow-lg pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-label text-[#F03B2E] block mb-1">CONFIRM ACTION</span>
                <h3 className="mm-page-title text-lg sm:text-xl">{confirmDialog.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                aria-label="Close confirmation dialog"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#9CA0A8] hover:text-white border border-[#2A2A32] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-[#9CA0A8] leading-relaxed">
              {confirmDialog.description}
            </p>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase text-[#9CA0A8] cursor-pointer w-full sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                className={`min-h-[44px] px-5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider text-white cursor-pointer w-full sm:w-auto ${
                  confirmDialog.tone === 'emerald'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-[#F03B2E] hover:bg-[#FF493B]'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── CLIENT 360 DOSSIER DRAWER / BOTTOM SHEET (6 ORGANIZED SECTIONS) ── */}
      {selectedClientId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Member Profile"
          className="fixed inset-0 z-50 flex items-end sm:items-center sm:justify-end bg-black/80 "
          onClick={() => {
            setSelectedClientId(null);
            setClientDetailData(null);
          }}
        >
          <div
            className="w-full sm:max-w-2xl bg-[#111114] border-t sm:border-t-0 sm:border-l border-[#2A2A32] rounded-t-2xl sm:rounded-none h-[92dvh] sm:h-full flex flex-col overflow-hidden shadow-lg pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="px-5 py-4 border-b border-[#2A2A32] bg-[#111114] flex items-start justify-between gap-3 shrink-0">
              {clientDetailData ? (
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-full bg-[#F03B2E]/20 border border-[#F03B2E]/40 flex items-center justify-center text-[#F03B2E] font-bold text-base shrink-0">
                    {clientDetailData.client.name ? clientDetailData.client.name[0].toUpperCase() : 'U'}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <h3 className="font-display text-lg sm:text-xl font-bold uppercase text-[#F5F5F7] truncate">
                      {clientDetailData.client.name}
                    </h3>
                    <span className="text-[11px] text-[#9CA0A8] font-mono truncate">
                      <strong className="text-[#F03B2E]">{clientDetailData.client.clientId || clientDetailData.profile?.clientId || '—'}</strong> • Joined{' '}
                      {new Date(clientDetailData.client.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-sm font-bold uppercase text-[#F5F5F7]">Loading Member Profile...</div>
              )}

              <button
                type="button"
                onClick={() => {
                  setSelectedClientId(null);
                  setClientDetailData(null);
                }}
                aria-label="Close member profile"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#9CA0A8] hover:text-white border border-[#2A2A32] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Independently Scrollable 6 Sections */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5">
              {detailLoading || !clientDetailData ? (
                <div className="py-12 text-center text-xs text-[#9CA0A8]">Loading member profile...</div>
              ) : (
                <>
                  {/* 1. Personal Information */}
                  <section className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold block">
                        1. Personal Information
                      </span>
                      {clientDetailData.client.accountAccessStatus === 'NOT_CREATED' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-[#2A2A32] text-[#9CA0A8] border border-[#404040]">
                          WALK-IN
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Full Name</span>
                        <p className="font-bold text-[#F5F5F7] mt-0.5">{clientDetailData.client.name}</p>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Email</span>
                        <p className="font-bold text-[#F5F5F7] mt-0.5 break-all">
                          {clientDetailData.client.email || <span className="text-[#9CA0A8] italic">Not provided</span>}
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Mobile</span>
                        <p className="font-mono font-bold text-[#F5F5F7] mt-0.5">
                          {clientDetailData.client.phone || <span className="text-[#9CA0A8] italic">Not provided</span>}
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Goal &amp; Level</span>
                        <p className="font-bold text-[#F5F5F7] mt-0.5">
                          {clientDetailData.profile?.fitnessGoal || 'General Fitness'} •{' '}
                          {clientDetailData.profile?.experienceLevel || 'Beginner'}
                        </p>
                      </div>
                      {clientDetailData.profile?.gender && (
                        <div>
                          <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Gender</span>
                          <p className="font-bold text-[#F5F5F7] mt-0.5">{clientDetailData.profile.gender}</p>
                        </div>
                      )}
                      {clientDetailData.profile?.dateOfBirth && (
                        <div>
                          <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Date of Birth</span>
                          <p className="font-mono font-bold text-[#F5F5F7] mt-0.5">
                            {new Date(clientDetailData.profile.dateOfBirth).toLocaleDateString()}
                          </p>
                        </div>
                      )}
                      {clientDetailData.profile?.address && (
                        <div className="sm:col-span-2">
                          <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Address</span>
                          <p className="font-bold text-[#F5F5F7] mt-0.5">{clientDetailData.profile.address}</p>
                        </div>
                      )}
                      {clientDetailData.profile?.emergencyContact && (
                        <div>
                          <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Emergency Contact</span>
                          <p className="font-bold text-[#F5F5F7] mt-0.5">{clientDetailData.profile.emergencyContact}</p>
                        </div>
                      )}
                      {clientDetailData.profile?.registrationSource && (
                        <div>
                          <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Registration</span>
                          <p className="font-bold text-[#F5F5F7] mt-0.5">
                            {clientDetailData.profile.registrationSource === 'ADMIN_REGISTERED' ? 'Admin Registered' : 'Self Registered'}
                          </p>
                        </div>
                      )}
                      {clientDetailData.profile?.notes && (
                        <div className="sm:col-span-2">
                          <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Notes</span>
                          <p className="text-[#9CA0A8] mt-0.5 italic">{clientDetailData.profile.notes}</p>
                        </div>
                      )}
                      <div className="sm:col-span-2 pt-2 border-t border-[#1E1E24] flex flex-wrap gap-2">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-mono border ${clientDetailData.client.phone ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25' : 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]'}`}>
                          WhatsApp: {clientDetailData.client.phone ? (clientDetailData.profile?.whatsappOptIn === false ? 'Opted Out' : 'Available') : 'Unavailable'}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[11px] font-mono border ${clientDetailData.client.email ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25' : 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]'}`}>
                          Email: {clientDetailData.client.email ? 'Available' : 'Unavailable'}
                        </span>
                      </div>
                    </div>
                  </section>

                  {/* 2. Account Information */}
                  <section className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold">
                        2. Account Information
                      </span>
                      {renderAccountBadge(clientDetailData.client.status)}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Home Branch</span>
                        <p className="font-bold text-[#F5F5F7] mt-0.5">
                          {clientDetailData.client.branch?.city || clientDetailData.client.branch?.name || 'Primary Branch'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Registered</span>
                        <p className="font-mono text-[#F5F5F7] mt-0.5">
                          {new Date(clientDetailData.client.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Portal Access</span>
                        <p className="font-bold mt-0.5">
                          {clientDetailData.client.accountAccessStatus === 'NOT_CREATED'
                            ? <span className="text-[#9CA0A8]">Account Not Created</span>
                            : clientDetailData.client.accountAccessStatus === 'INVITATION_PENDING'
                            ? <span className="text-amber-400">INVITATION_PENDING</span>
                            : <span className="text-emerald-400">ACTIVE</span>
                          }
                        </p>
                      </div>
                    </div>

                    {loginAccessResult && (
                      <div className={`p-3 rounded-lg border text-xs ${loginAccessResult.success ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' : 'bg-[#F03B2E]/10 border-[#F03B2E]/30 text-[#FF6A5E]'}`}>
                        <p>{loginAccessResult.message}</p>
                        {loginAccessResult.url && (
                          <p className="font-mono mt-1 break-all text-[11px] text-[#9CA0A8]">
                            Activation URL: {loginAccessResult.url}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-2 border-t border-[#1E1E24]">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(clientDetailData.client)}
                        className="min-h-[40px] flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] text-xs font-semibold text-[#F5F5F7] border border-[#2A2A32] cursor-pointer"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Edit Profile</span>
                      </button>

                      {clientDetailData.client.accountAccessStatus !== 'NOT_CREATED' ? (
                        <>
                          {clientDetailData.client.accountAccessStatus === 'INVITATION_PENDING' && (
                            <button
                              type="button"
                              onClick={handleResendClientInvitation}
                              disabled={resendingInvitation}
                              className="min-h-[40px] flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-xs font-semibold text-amber-300 border border-amber-500/35 cursor-pointer disabled:opacity-50"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>{resendingInvitation ? 'Sending...' : 'Resend Invitation'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleOpenPasswordModal(clientDetailData.client)}
                            className="min-h-[40px] flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] text-xs font-semibold text-[#F5F5F7] border border-[#2A2A32] cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Reset Password</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => requestToggleStatus(clientDetailData.client)}
                            className={`min-h-[40px] flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                              clientDetailData.client.status === 'ACTIVE'
                                ? 'bg-[#F03B2E]/10 text-[#FF493B] border-[#F03B2E]/35'
                                : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            }`}
                          >
                            <span>
                              {clientDetailData.client.status === 'ACTIVE' ? 'Suspend Account' : 'Reactivate Account'}
                            </span>
                          </button>
                        </>
                      ) : canCreateClientLogin ? (
                        <button
                          type="button"
                          onClick={handleCreateLoginAccess}
                          disabled={creatingLoginAccess}
                          className="min-h-[40px] flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-400 border border-emerald-500/30 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{creatingLoginAccess ? 'Creating...' : 'Create Login Access'}</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1E24] text-[11px] text-[#9CA0A8] border border-[#2A2A32]">
                          Client login requires Client Login entitlement
                        </span>
                      )}
                    </div>
                  </section>

                  {/* 3. Membership Information */}
                  <section
                    ref={membershipSectionRef}
                    className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold">
                        3. Membership Information
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded border ${
                          clientDetailData.activeMembership
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                            : 'bg-[#1E1E24] text-[#9CA0A8] border-[#2A2A32]'
                        }`}
                      >
                        {clientDetailData.activeMembership ? 'ACTIVE' : 'NO ACTIVE MEMBERSHIP'}
                      </span>
                    </div>

                    {clientDetailData.activeMembership ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block uppercase">Plan</span>
                            <p className="font-bold text-[#F5F5F7]">{clientDetailData.activeMembership.planName}</p>
                          </div>
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block uppercase">Start Date</span>
                            <p className="font-mono text-[#F5F5F7]">
                              {new Date(clientDetailData.activeMembership.startDate).toLocaleDateString()}
                            </p>
                          </div>
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block uppercase">Expiry Date</span>
                            <p className="font-mono text-emerald-400 font-bold">
                              {new Date(clientDetailData.activeMembership.expiryDate).toLocaleDateString()}
                            </p>
                          </div>
                          <div>
                            <span className="text-[11px] text-[#9CA0A8] block uppercase">Price</span>
                            <p className="font-bold text-[#F03B2E]">
                              ₹{clientDetailData.activeMembership.finalAmount || clientDetailData.activeMembership.amount || 0}
                            </p>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-[#1E1E24] flex items-center justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenRenewalModal({
                                profileId: clientDetailData.profile?._id,
                                id: clientDetailData.client?.id,
                              })
                            }
                            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-xs font-semibold transition-all cursor-pointer"
                          >
                            Renew membership
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3">
                        <p className="text-xs font-mono font-bold text-[#9CA0A8]">
                          NO ACTIVE MEMBERSHIP
                          {clientDetailData.latestMembership
                            ? ` (Latest record: ${clientDetailData.latestMembership.planName} — ${clientDetailData.latestMembership.status})`
                            : ''}
                        </p>
                        <div className="pt-2 border-t border-[#1E1E24] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <p className="text-xs text-[#9CA0A8]">
                            {clientDetailData.latestMembership
                              ? 'Renew membership with plan selection, billing summary, and biometric sync.'
                              : 'Assign a verified plan pass directly from Admin.'}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              clientDetailData.latestMembership
                                ? handleOpenRenewalModal({
                                    profileId: clientDetailData.profile?._id,
                                    id: clientDetailData.client?.id,
                                  })
                                : handleOpenAssignMembershipModal(clientDetailData.client)
                            }
                            className="min-h-[44px] px-4 py-2 rounded-lg bg-[#F03B2E] hover:bg-[#FF493B] text-white text-xs font-bold uppercase transition-all cursor-pointer w-full sm:w-auto"
                          >
                            {clientDetailData.latestMembership ? 'Renew membership' : 'Assign Membership'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Membership Renewal History */}
                    {(clientDetailData.memberships || []).length > 0 && (
                      <div className="pt-3 border-t border-[#1E1E24] space-y-2">
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8] font-bold block">
                          Membership &amp; Renewal History
                        </span>
                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {clientDetailData.memberships.map((m) => (
                            <div
                              key={m._id}
                              className="p-2.5 rounded-lg bg-[#111114] border border-[#22222A] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-[#F5F5F7]">{m.planName}</span>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#1E1E24] text-[#9CA0A8]">
                                    {m.transactionType || 'INITIAL'}
                                  </span>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#1E1E24] text-[#F5F5F7]">
                                    {m.status}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#9CA0A8]">
                                  {new Date(m.startDate).toLocaleDateString()} – {new Date(m.expiryDate).toLocaleDateString()}
                                  {m.invoiceNumber ? ` · Inv: ${m.invoiceNumber}` : ''}
                                  {m.renewedBy?.name ? ` · Renewed by ${m.renewedBy.name}` : ''}
                                </p>
                                {m.notes && <p className="text-[11px] text-[#9CA0A8] italic">{m.notes}</p>}
                              </div>
                              <div className="text-left sm:text-right shrink-0">
                                <div className="font-semibold text-[#F5F5F7]">
                                  ₹{m.finalAmount ?? m.amount ?? 0}
                                </div>
                                <div className="text-[10px] text-[#9CA0A8]">
                                  {m.paymentStatus || 'PAID'}
                                  {m.discountAmount > 0 ? ` · Disc: ₹${m.discountAmount}` : ''}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>

                  {/* 4. Trainer Information */}
                  <section className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-3">
                    <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold block">
                      4. Trainer Information
                    </span>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 text-xs">
                        {clientDetailData.profile?.trainerId && (
                          <TrainerAvatar trainer={clientDetailData.profile.trainerId} size="sm" rounded="rounded-lg" />
                        )}
                        <div>
                          <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">
                            Assigned Coach
                          </span>
                          <p className="font-bold text-[#F5F5F7] mt-0.5">
                            {clientDetailData.profile?.trainerId?.name || 'No Trainer Assigned'}
                          </p>
                        </div>
                      </div>
                      <select
                        aria-label="Assign active trainer"
                        value={clientDetailData.profile?.trainerId?._id || ''}
                        onChange={(e) => handleAssignTrainerInline(e.target.value)}
                        className="min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7] px-3 py-2 focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] w-full sm:w-auto"
                      >
                        <option value="">No Trainer Assigned</option>
                        {activeTrainers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.branch?.city})
                          </option>
                        ))}
                      </select>
                    </div>
                  </section>

                  {/* 5. Biometric Information */}
                  <section className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-3">
                    {(() => {
                      const bio = clientDetailData.biometricSummary || {};
                      const uiState = mapBiometricUiState(bio);
                      const status = bio.displayStatus || 'NOT_ENROLLED';
                      return (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold flex items-center gap-1.5">
                              <Fingerprint className="w-3.5 h-3.5" />
                              5. Biometric Information
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold uppercase border ${uiState.badgeClass}`}>
                              {uiState.label}
                            </span>
                          </div>

                          {['DEVICE_USER_READY', 'AWAITING_PHYSICAL_ENROLLMENT', 'DEVICE_USER_SYNCING', 'PENDING'].includes(status) && (
                            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                              {status === 'DEVICE_USER_READY'
                                ? `Device user PIN ${bio.biometricUserId || ''} is confirmed on the terminal, but physical face enrollment is still pending.`
                                : status === 'DEVICE_USER_SYNCING'
                                  ? `Syncing PIN ${bio.biometricUserId || ''} to ${bio.deviceName || 'the biometric device'}. Physical face enrollment is still pending.`
                                  : `Member still needs physical face enrollment at ${bio.deviceName || 'the branch terminal'} under PIN ${bio.biometricUserId || 'assigned PIN'}.`}
                            </div>
                          )}

                          {bio.failureReason && (
                            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                              {bio.failureReason}
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">
                                {bio.biometricUserId && (clientDetailData?.client?.clientId || clientDetailData?.profile?.clientId) && String(bio.biometricUserId) !== String(clientDetailData?.client?.clientId || clientDetailData?.profile?.clientId)
                                  ? 'Biometric PIN (Legacy / Exception)'
                                  : 'Member ID (Device PIN)'}
                              </span>
                              <p className="font-mono font-bold text-[#F5F5F7] mt-0.5">{bio.biometricUserId || clientDetailData?.client?.clientId || clientDetailData?.profile?.clientId || 'Not Assigned'}</p>
                              {(!bio.biometricUserId || ((clientDetailData?.client?.clientId || clientDetailData?.profile?.clientId) && String(bio.biometricUserId) === String(clientDetailData?.client?.clientId || clientDetailData?.profile?.clientId))) && (
                                <span className="text-[10px] text-[#9CA0A8]">This Member ID is also used on connected biometric devices.</span>
                              )}
                            </div>
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Gym Access Status</span>
                              <p className="font-mono font-bold text-[#F5F5F7] mt-0.5">{(bio.gymAccessStatus || 'NOT_ENROLLED').replace(/_/g, ' ')}</p>
                            </div>
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Device User Status</span>
                              <p className="font-mono text-[#F5F5F7] mt-0.5">{(bio.deviceEnrollmentStatus || 'NOT_STARTED').replace(/_/g, ' ')}</p>
                            </div>
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Face Enrollment Status</span>
                              <p className="font-mono text-[#F5F5F7] mt-0.5">{(bio.faceEnrollmentStatus || 'NOT_ENROLLED').replace(/_/g, ' ')}</p>
                            </div>
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Registered Device</span>
                              <p className="text-[#F5F5F7] mt-0.5">{bio.deviceName || 'Not Assigned'}</p>
                            </div>
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Device Serial Number</span>
                              <p className="font-mono text-[#F5F5F7] mt-0.5">{bio.serialNumber || 'Not Assigned'}</p>
                            </div>
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Assigned Branch</span>
                              <p className="text-[#F5F5F7] mt-0.5">{bio.branchName || clientDetailData.client?.branch?.city || 'Not Assigned'}</p>
                            </div>
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Enrollment Date</span>
                              <p className="font-mono text-[#F5F5F7] mt-0.5">
                                {bio.enrollmentDate ? new Date(bio.enrollmentDate).toLocaleDateString() : 'Not Enrolled'}
                              </p>
                            </div>
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Verified Device Sync</span>
                              <p className="font-mono text-[#F5F5F7] mt-0.5">
                                {bio.lastSyncAt ? new Date(bio.lastSyncAt).toLocaleString() : 'Not verified yet'}
                              </p>
                            </div>
                            {bio.lastAcknowledgedAt && !bio.lastSyncAt && (
                              <div>
                                <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Device Command Acknowledged</span>
                                <p className="font-mono text-[#9CA0A8] mt-0.5">
                                  {new Date(bio.lastAcknowledgedAt).toLocaleString()} (unverified)
                                </p>
                              </div>
                            )}
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Last Attendance Punch</span>
                              <p className="font-mono text-[#F5F5F7] mt-0.5">
                                {bio.lastPunchAt ? new Date(bio.lastPunchAt).toLocaleString() : 'No Records'}
                              </p>
                            </div>
                            <div>
                              <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Last Punch Result</span>
                              <p className="font-mono text-[#F5F5F7] mt-0.5">
                                {bio.lastPunchResult ? bio.lastPunchResult.replace(/_/g, ' ') : 'No Records'}
                              </p>
                            </div>
                          </div>

                          {/* Unified Single Primary Biometric Action */}
                          <div className="flex flex-wrap gap-2 pt-2 border-t border-[#1E1E24]">
                            {(uiState.actionType !== 'SETUP' || bio.eligibleToEnroll) && (
                              <button
                                type="button"
                                disabled={bioActionLoading || bioEnrollBusy}
                                onClick={
                                  uiState.actionType === 'RETRY'
                                    ? handleRetryBiometricSync
                                    : openBiometricWorkflowModal
                                }
                                className={`px-3.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50 ${
                                  uiState.actionType === 'SETUP'
                                    ? 'bg-[#F03B2E] hover:bg-[#FF493B] text-white'
                                    : uiState.actionType === 'RETRY'
                                      ? 'bg-amber-600 hover:bg-amber-500 text-white'
                                      : 'bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7]'
                                }`}
                              >
                                {uiState.actionLabel}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleToggleBiometricLogs}
                              className="px-3 py-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[#F5F5F7] text-[11px] font-bold uppercase tracking-wider cursor-pointer"
                            >
                              {bioLogsOpen ? 'Hide Biometric Logs' : 'View Biometric Logs'}
                            </button>
                            {bio.canDisableAccess && (
                              <button
                                type="button"
                                disabled={bioActionLoading}
                                onClick={handleDisableBiometric}
                                className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                              >
                                Disable Biometric Access
                              </button>
                            )}
                          </div>

                          {/* On-Demand Biometric Logs Drawer */}
                          {bioLogsOpen && (
                            <div className="mt-2 p-3 rounded-lg bg-[#111114] border border-[#1E1E24] space-y-2 text-xs">
                              {bioLogsLoading ? (
                                <p className="text-[#9CA0A8] font-mono">Loading biometric logs...</p>
                              ) : bioLogsError ? (
                                <p className="text-rose-400">{bioLogsError}</p>
                              ) : (
                                <>
                                  {(!bioLogsData?.enrollmentHistory?.length && !bioLogsData?.deviceLogs?.length && !bioLogsData?.biometricAttendances?.length) ? (
                                    <p className="text-[#9CA0A8]">No biometric logs recorded for this member.</p>
                                  ) : (
                                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                      {(bioLogsData?.enrollmentHistory || []).map((ev, idx) => (
                                        <div key={`eh-${idx}`} className="flex items-start justify-between gap-2 border-b border-[#1E1E1E] pb-1">
                                          <div>
                                            <span className="font-mono text-[11px] text-[#F03B2E] uppercase">{ev.action}</span>
                                            {ev.note && <p className="text-[11px] text-[#9CA0A8]">{ev.note}</p>}
                                          </div>
                                          <span className="font-mono text-[11px] text-[#9CA0A8] shrink-0">
                                            {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : ''}
                                          </span>
                                        </div>
                                      ))}
                                      {(bioLogsData?.deviceLogs || []).map((dl) => (
                                        <div key={dl._id} className="flex items-start justify-between gap-2 border-b border-[#1E1E1E] pb-1">
                                          <div>
                                            <span className="font-mono text-[11px] text-amber-400 uppercase">{dl.action || dl.category}</span>
                                            <p className="text-[11px] text-[#9CA0A8]">{dl.message}</p>
                                          </div>
                                          <span className="font-mono text-[11px] text-[#9CA0A8] shrink-0">
                                            {new Date(dl.createdAt).toLocaleString()}
                                          </span>
                                        </div>
                                      ))}
                                      {(bioLogsData?.biometricAttendances || []).map((att) => (
                                        <div key={att._id} className="flex items-start justify-between gap-2 border-b border-[#1E1E1E] pb-1">
                                          <div>
                                            <span className="font-mono text-[11px] text-emerald-400 uppercase">BIOMETRIC PUNCH ({att.attendanceStatus})</span>
                                            <p className="text-[11px] text-[#9CA0A8]">PIN {att.biometricUserId || '—'}</p>
                                          </div>
                                          <span className="font-mono text-[11px] text-[#9CA0A8] shrink-0">
                                            {new Date(att.checkInTime || att.date).toLocaleString()}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </section>

                  {/* 6. Attendance History */}
                  <section
                    ref={attendanceSectionRef}
                    className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-2.5"
                  >
                    <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold block">
                      6. Attendance History
                    </span>
                    <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
                      {clientDetailData.attendances?.length > 0 ? (
                        clientDetailData.attendances.map((a) => (
                          <span
                            key={a._id}
                            className="px-2.5 py-1 bg-[#111114] border border-[#2A2A32] rounded text-[11px] font-mono text-[#F5F5F7]"
                          >
                            {new Date(a.date).toLocaleDateString()} •{' '}
                            {new Date(a.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-[#9CA0A8] italic">No attendance visits recorded.</span>
                      )}
                    </div>
                  </section>

                  {/* 6. Invoices & Payment History */}
                  <section
                    ref={paymentSectionRef}
                    className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 space-y-3"
                  >
                    <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold block">
                      6. Invoices &amp; Payment History
                    </span>

                    {/* Outstanding & Past Invoices */}
                    {invoicesLoading ? (
                      <p className="text-xs text-[#9CA0A8]">Loading invoices...</p>
                    ) : clientInvoices.length > 0 && (
                      <div className="space-y-2">
                        <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Invoices</span>
                        <div className="space-y-2 max-h-48 overflow-y-auto">
                          {clientInvoices.map((inv) => {
                            const hasBalance = (inv.balanceAmount || 0) > 0 && inv.status !== 'PAID' && inv.status !== 'CANCELLED';
                            return (
                              <div
                                key={inv._id}
                                className="p-2.5 rounded-lg bg-[#111114] border border-[#1E1E24] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-mono font-bold text-[#F5F5F7]">{inv.invoiceNumber}</span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold border ${
                                        inv.status === 'PAID'
                                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                          : inv.status === 'PARTIALLY_PAID'
                                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                          : 'bg-[#F03B2E]/10 text-[#FF493B] border-[#F03B2E]/30'
                                      }`}
                                    >
                                      {inv.status}
                                    </span>
                                  </div>
                                  <span className="text-[11px] text-[#9CA0A8] font-mono block mt-0.5">
                                    Total: ₹{inv.totalAmount} • Paid: ₹{inv.paidAmount || 0}
                                    {hasBalance && <strong className="text-amber-400"> • Balance: ₹{inv.balanceAmount}</strong>}
                                  </span>
                                </div>
                                {hasBalance && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenRecordPayment(inv)}
                                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F03B2E] hover:bg-[#FF493B] text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer shrink-0"
                                  >
                                    Record Payment
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block pt-1">Payment Ledger</span>
                    {clientDetailData.payments?.length > 0 ? (
                      <>
                        {/* Desktop Ledger Table */}
                        <div className="hidden sm:block bg-[#111114] border border-[#1E1E24] rounded-lg overflow-x-auto max-h-44 overflow-y-auto">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-[#2A2A32] bg-[#16161A] text-[11px] text-[#9CA0A8]">
                                <th className="p-2 font-mono">Date</th>
                                <th className="p-2 font-mono">Tx ID</th>
                                <th className="p-2 font-mono">Amount</th>
                                <th className="p-2 font-mono">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1E1E24]">
                              {clientDetailData.payments.map((p) => (
                                <tr key={p._id}>
                                  <td className="p-2 font-mono">{new Date(p.date).toLocaleDateString()}</td>
                                  <td className="p-2 font-mono truncate max-w-[120px]">{p.transactionId}</td>
                                  <td className="p-2 font-bold text-[#F03B2E]">₹{p.amount}</td>
                                  <td className="p-2">
                                    <span className="text-[11px] font-bold text-emerald-400">{p.status}</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {/* Mobile Payment List */}
                        <div className="sm:hidden space-y-2 max-h-48 overflow-y-auto">
                          {clientDetailData.payments.map((p) => (
                            <div
                              key={p._id}
                              className="p-2.5 rounded-lg bg-[#111114] border border-[#1E1E24] flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-mono text-[#F5F5F7] block">
                                  {new Date(p.date).toLocaleDateString()}
                                </span>
                                <span className="text-[11px] font-mono text-[#9CA0A8] truncate block">
                                  {p.transactionId}
                                </span>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="font-bold text-[#F03B2E] block">₹{p.amount}</span>
                                <span className="text-[11px] font-bold text-emerald-400">{p.status}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-[#9CA0A8] italic">No payment transactions recorded.</p>
                    )}
                  </section>
                </>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="px-5 py-3.5 border-t border-[#1E1E24] bg-[#16161A] flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  openDeleteConfirmation({
                    memberIds: [clientDetailData?.profile?._id || selectedClientId],
                    selectAllMatching: false,
                  })
                }
                className="min-h-[44px] px-4 py-2 rounded-lg bg-red-600/15 hover:bg-red-600/25 border border-red-500/40 text-xs font-bold uppercase text-red-400 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Member
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedClientId(null);
                  setClientDetailData(null);
                }}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase text-[#F5F5F7] cursor-pointer w-full sm:w-auto"
              >
                Close Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── ASSIGN / CHANGE TRAINER MODAL ── */}
      {isTrainerModalOpen && trainerModalClient && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Assign trainer for ${trainerModalClient.name}`}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 "
          onClick={() => setIsTrainerModalOpen(false)}
        >
          <div
            className="bg-[#16161A] border-t sm:border border-[#2A2A32] rounded-t-2xl sm:rounded-xl w-full sm:max-w-md max-h-[90dvh] flex flex-col overflow-hidden shadow-lg pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#1E1E24] flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <span className="font-label text-[#F03B2E] block">COACH ASSIGNMENT</span>
                <h3 className="mm-page-title text-lg sm:text-xl truncate">{trainerModalClient.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsTrainerModalOpen(false)}
                aria-label="Close modal"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#9CA0A8] hover:text-white border border-[#2A2A32] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmTrainerModal} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 overflow-y-auto overscroll-contain space-y-4">
                {trainerAssignError && (
                  <div className="p-3 rounded-lg bg-[#F03B2E]/10 border border-[#F03B2E] text-xs text-[#F5F5F7]">
                    {trainerAssignError}
                  </div>
                )}

                <div className="p-3 rounded-lg bg-[#111114] border border-[#1E1E24] text-xs flex items-center gap-3">
                  {trainerModalClient.trainer && (
                    <TrainerAvatar trainer={trainerModalClient.trainer} size="sm" rounded="rounded-lg" />
                  )}
                  <div>
                    <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Current Trainer</span>
                    <span className="font-bold text-[#F5F5F7] mt-0.5 block">
                      {trainerModalClient.trainer?.name || 'No Trainer Assigned'}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">
                    Select Active Trainer ({trainerModalClient.branch?.city || 'Branch'})
                  </label>
                  <select
                    value={selectedTrainerId}
                    onChange={(e) => setSelectedTrainerId(e.target.value)}
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                  >
                    <option value="">No Trainer Assigned (Self-Managed)</option>
                    {activeTrainers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {t.branch?.city || 'HQ'} ({t.specialization})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="px-5 py-4 border-t border-[#1E1E24] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsTrainerModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold uppercase bg-[#1E1E24] text-[#9CA0A8] cursor-pointer w-full sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={assigningTrainer}
                  className="min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold uppercase bg-[#F03B2E] hover:bg-[#FF493B] text-white cursor-pointer w-full sm:w-auto"
                >
                  {assigningTrainer ? 'Saving...' : 'Confirm Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── EDIT CLIENT MODAL ── */}
      {isEditModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Client Profile"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 "
          onClick={() => setIsEditModalOpen(false)}
        >
          <div
            className="bg-[#16161A] border-t sm:border border-[#2A2A32] rounded-t-2xl sm:rounded-xl w-full sm:max-w-md max-h-[90dvh] flex flex-col overflow-hidden shadow-lg pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#1E1E24] flex items-center justify-between shrink-0">
              <div>
                <span className="font-label text-[#F03B2E] block">Update Member</span>
                <h3 className="mm-page-title text-lg sm:text-xl">EDIT CLIENT DETAILS</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                aria-label="Close edit modal"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#9CA0A8] hover:text-white border border-[#2A2A32] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 overflow-y-auto overscroll-contain space-y-3 flex-1">
                {editError && (
                  <div className="p-3 rounded-lg bg-[#F03B2E]/10 border border-[#F03B2E] text-xs text-[#F5F5F7]">
                    {editError}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Email (Optional)</label>
                    <input
                      type="email"
                      value={editForm.email}
                      onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Phone (Optional)</label>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={editForm.phone}
                      onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Gender</label>
                    <select
                      value={editForm.gender}
                      onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                    >
                      <option value="">Not specified</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Age (Optional)</label>
                    <input
                      type="number"
                      min="1"
                      max="120"
                      value={editForm.age}
                      onChange={(e) => setEditForm({ ...editForm, age: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] font-mono"
                      placeholder="e.g. 26"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Date of Birth</label>
                    <input
                      type="date"
                      value={editForm.dateOfBirth}
                      onChange={(e) => setEditForm({ ...editForm, dateOfBirth: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Address</label>
                  <input
                    type="text"
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Emergency Contact</label>
                  <input
                    type="text"
                    value={editForm.emergencyContact}
                    onChange={(e) => setEditForm({ ...editForm, emergencyContact: e.target.value })}
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Branch</label>
                  <select
                    value={editForm.branchId}
                    onChange={(e) => setEditForm({ ...editForm, branchId: e.target.value })}
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                  >
                    {branches.map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.city} Branch
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Fitness Goal</label>
                    <select
                      value={editForm.fitnessGoal}
                      onChange={(e) => setEditForm({ ...editForm, fitnessGoal: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                    >
                      <option value="Muscle Building">Muscle Building</option>
                      <option value="Weight Loss">Weight Loss</option>
                      <option value="Strength Training">Strength Training</option>
                      <option value="General Fitness">General Fitness</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Experience</label>
                    <select
                      value={editForm.experienceLevel}
                      onChange={(e) => setEditForm({ ...editForm, experienceLevel: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                    >
                      <option value="Beginner">Beginner</option>
                      <option value="Intermediate">Intermediate</option>
                      <option value="Advanced">Advanced</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Notes</label>
                  <textarea
                    rows={2}
                    value={editForm.notes}
                    onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                    className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                    placeholder="Medical notes, walk-in remarks..."
                  />
                </div>
              </div>

              <div className="px-5 py-4 border-t border-[#1E1E24] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold uppercase bg-[#1E1E24] text-[#9CA0A8] cursor-pointer w-full sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold uppercase bg-[#F03B2E] hover:bg-[#FF493B] text-white cursor-pointer w-full sm:w-auto"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── REGISTER NEW MEMBER MODAL ── */}
      {isAddModalOpen && createPortal(
        (() => {
          const todayStr = new Date().toISOString().slice(0, 10);
          const inputCls =
            'w-full min-h-[40px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)] transition-colors';
          const labelCls = 'block text-xs font-medium text-[var(--text-secondary)] mb-1';
          const fmtINR = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

          const feeNum = Math.max(0, Number(addForm.amount || 0));
          const isFreePlan = Boolean(addForm.assignMembershipNow && addForm.planId && feeNum === 0);
          const paidNum = !addForm.assignMembershipNow || !addForm.planId || isFreePlan
            ? 0
            : addForm.paymentStatus === 'PAID'
              ? feeNum
              : addForm.paymentStatus === 'PARTIAL'
                ? Math.min(feeNum, Math.max(0, Number(addForm.paidAmount || 0)))
                : 0;
          const balanceNum = Math.max(0, feeNum - paidNum);

          const calcExpiry = (() => {
            if (!addForm.startDate || !addForm.durationDays) return '—';
            const dt = new Date(`${addForm.startDate}T00:00:00`);
            if (Number.isNaN(dt.getTime())) return '—';
            dt.setDate(dt.getDate() + Math.max(1, Number(addForm.durationDays || 1)));
            return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
          })();

          const branchTrainers = activeTrainers.filter(
            (t) => !addForm.branchId || String(t.branch?._id || t.branch || '') === String(addForm.branchId)
          );

          const primaryButtonLabel = (() => {
            if (submittingAdd) return 'Registering...';
            if (!addForm.assignMembershipNow || !addForm.planId) return 'Register member';
            if (isFreePlan) return 'Register & activate membership';
            if (addForm.paymentStatus === 'PENDING') return 'Register with outstanding balance';
            if (addForm.paymentStatus === 'PARTIAL') return `Record ${fmtINR(paidNum)} & register`;
            if (addForm.paymentMethod === 'CASH') return `Confirm ${fmtINR(paidNum)} cash & register`;
            return `Record ${fmtINR(paidNum)} ${addForm.paymentMethod} & register`;
          })();

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Register New Member"
              className="mm-dashboard-theme fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-[1px]"
              onClick={() => setIsAddModalOpen(false)}
            >
              <div
                className="bg-[var(--bg-card)] border-t sm:border border-[var(--border-primary)] rounded-t-2xl sm:rounded-xl w-full sm:max-w-5xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom)]"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Sticky Header */}
                <div className="px-6 py-4 border-b border-[var(--border-secondary)] flex items-center justify-between gap-4 shrink-0 bg-[var(--bg-card)]">
                  <div>
                    <h3 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight">
                      {newlyCreatedClient ? 'Member Registered' : 'Register New Member'}
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      {newlyCreatedClient
                        ? 'Member profile saved. Identifiers are assigned automatically and remain reserved.'
                        : 'Create a member profile, assign an optional membership, record payment, and capture biometric consent.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAddModalOpen(false)}
                    aria-label="Close modal"
                    className="w-9 h-9 flex items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] cursor-pointer shrink-0 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {newlyCreatedClient ? (
                  <div className="p-6 space-y-4 overflow-y-auto">
                    <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[var(--success)] font-semibold text-sm">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Registration complete</span>
                        </div>
                        {newlyCreatedClient.clientId && (
                          <span className="px-2.5 py-1 rounded-md bg-[var(--bg-card)] border border-emerald-500/30 font-mono text-xs font-semibold text-[var(--success)]">
                            Member ID: {newlyCreatedClient.clientId}
                          </span>
                        )}
                      </div>
                      <p className="text-base font-semibold text-[var(--text-primary)]">{newlyCreatedClient.name}</p>
                      {newlyCreatedClient.clientId && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          This Member ID is also used on connected biometric devices.
                        </p>
                      )}
                      <p className="text-xs text-[var(--text-muted)]">
                        Branch: {newlyCreatedClient.branch?.city || 'Selected Branch'} · Access:{' '}
                        {newlyCreatedClient.accountAccessStatus === 'NOT_CREATED' ? 'Walk-in (no login)' : 'Invitation pending'}
                      </p>
                      {newlyCreatedClient.accountAccessStatus === 'INVITATION_PENDING' && (
                        <div className="pt-2 border-t border-emerald-500/20 text-xs space-y-1">
                          <p className={newlyCreatedClient.emailDelivered ? 'text-[var(--success)]' : 'text-[var(--warning)]'}>
                            {newlyCreatedClient.emailDelivered
                              ? 'Activation invitation emailed to member.'
                              : newlyCreatedClient.emailNotice || 'Email delivery not configured — share this activation link manually:'}
                          </p>
                          {newlyCreatedClient.manualActivationUrl && (
                            <p className="font-mono break-all text-[11px] bg-[var(--bg-secondary)] p-2 rounded border border-[var(--border-primary)] text-[var(--text-primary)]">
                              {newlyCreatedClient.manualActivationUrl}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {newlyCreatedClient.membership ? (
                      <div className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--text-muted)]">Membership plan</span>
                          <span className="font-semibold text-[var(--text-primary)]">{newlyCreatedClient.membership.planName}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--text-muted)]">Validity</span>
                          <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                            {new Date(newlyCreatedClient.membership.startDate).toLocaleDateString('en-IN')} →{' '}
                            {new Date(newlyCreatedClient.membership.expiryDate).toLocaleDateString('en-IN')}
                          </span>
                        </div>
                        {newlyCreatedClient.invoice && (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-[var(--text-muted)]">Invoice / status</span>
                              <span className="font-mono text-[var(--text-primary)]">
                                {newlyCreatedClient.invoice.invoiceNumber} ({newlyCreatedClient.invoice.status})
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[var(--text-muted)]">Paid / balance</span>
                              <span className="font-mono tabular-nums">
                                <span className="text-[var(--success)]">{fmtINR(newlyCreatedClient.invoice.paidAmount)}</span>
                                {' / '}
                                <span className={(newlyCreatedClient.invoice.balanceAmount || 0) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-muted)]'}>
                                  {fmtINR(newlyCreatedClient.invoice.balanceAmount)}
                                </span>
                              </span>
                            </div>
                          </>
                        )}
                        {newlyCreatedClient.payment?.receiptNumber && (
                          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-secondary)]">
                            <span className="text-[var(--text-muted)]">Receipt number</span>
                            <span className="font-mono font-semibold text-[var(--success)]">{newlyCreatedClient.payment.receiptNumber}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--text-muted)]">
                        No membership was assigned yet. You can assign a plan now or return later.
                      </p>
                    )}

                    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-[var(--border-secondary)]">
                      {newlyCreatedClient.payment && (
                        <button
                          type="button"
                          onClick={() => {
                            const target = newlyCreatedClient;
                            setIsAddModalOpen(false);
                            handleOpenClientDetails(target.id);
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
                        >
                          View member &amp; receipt
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsAddModalOpen(false)}
                        className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-secondary)] cursor-pointer"
                      >
                        {newlyCreatedClient.membership ? 'Done' : 'Done (no membership yet)'}
                      </button>
                      {!newlyCreatedClient.membership && (
                        <button
                          type="button"
                          onClick={() => {
                            const target = newlyCreatedClient;
                            setIsAddModalOpen(false);
                            handleOpenAssignMembershipModal(target);
                          }}
                          className="min-h-[40px] px-5 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
                        >
                          Assign membership
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleCreateClientSubmit} className="flex flex-col flex-1 min-h-0">
                    <div className="p-6 overflow-y-auto overscroll-contain flex-1">
                      {addError && (
                        <div className="mb-5 p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-[var(--text-primary)] space-y-2">
                          <p className="text-[var(--danger)] font-medium">{addError}</p>
                          {addDuplicateClient && (
                            <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-[var(--text-primary)] truncate">{addDuplicateClient.name}</p>
                                <p className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                                  {addDuplicateClient.phone || 'No phone'} · {addDuplicateClient.email || 'No email'}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const existingId = addDuplicateClient.id;
                                  setIsAddModalOpen(false);
                                  handleOpenClientDetails(existingId);
                                }}
                                className="px-3 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer shrink-0"
                              >
                                View existing
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                        {/* ── LEFT COLUMN: MEMBER INFORMATION ── */}
                        <div className="lg:col-span-7 space-y-4">
                          <div className="border-b border-[var(--border-secondary)] pb-2">
                            <h4 className="text-sm font-semibold text-[var(--text-primary)]">Member information</h4>
                            <p className="text-[11px] text-[var(--text-muted)]">Member ID and biometric PIN are reserved automatically upon registration.</p>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div className="sm:col-span-2">
                              <label className={labelCls}>Full name <span className="text-[var(--danger)]">*</span></label>
                              <input
                                type="text"
                                required
                                value={addForm.name}
                                onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
                                className={inputCls}
                                placeholder="e.g. S. Karthik"
                              />
                            </div>
                            <div>
                              <label className={labelCls}>Phone number (optional)</label>
                              <input
                                type="tel"
                                inputMode="tel"
                                value={addForm.phone}
                                onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })}
                                className={inputCls}
                                placeholder="e.g. 9876543210"
                              />
                            </div>
                            <div>
                              <label className={labelCls}>
                                Email address {addForm.createLoginAccess ? <span className="text-[var(--danger)]">*</span> : '(optional)'}
                              </label>
                              <input
                                type="email"
                                required={addForm.createLoginAccess}
                                value={addForm.email}
                                onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                                className={inputCls}
                                placeholder="name@example.com"
                              />
                            </div>
                            <div>
                              <label className={labelCls}>Branch <span className="text-[var(--danger)]">*</span></label>
                              <select
                                required
                                value={addForm.branchId}
                                onChange={(e) => {
                                  const nextBranch = e.target.value;
                                  setAddForm((prev) => ({
                                    ...prev,
                                    branchId: nextBranch,
                                    trainerId: '',
                                    planId: '',
                                    amount: '',
                                    paidAmount: '',
                                  }));
                                }}
                                className={inputCls}
                              >
                                {branches.map((b) => (
                                  <option key={b._id} value={b._id}>
                                    {b.name || b.city}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className={labelCls}>Registration date</label>
                              <input
                                type="date"
                                value={addForm.registrationDate}
                                onChange={(e) => setAddForm({ ...addForm, registrationDate: e.target.value })}
                                className={inputCls}
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                            <div>
                              <label className={labelCls}>Gender</label>
                              <select
                                value={addForm.gender}
                                onChange={(e) => setAddForm({ ...addForm, gender: e.target.value })}
                                className={inputCls}
                              >
                                <option value="">Prefer not to say</option>
                                <option value="Male">Male</option>
                                <option value="Female">Female</option>
                                <option value="Other">Other</option>
                              </select>
                            </div>
                            <div>
                              <label className={labelCls}>Date of birth</label>
                              <input
                                type="date"
                                max={todayStr}
                                value={addForm.dateOfBirth}
                                onChange={(e) => {
                                  const dobVal = e.target.value;
                                  let nextAge = addForm.age;
                                  if (dobVal) {
                                    const dob = new Date(`${dobVal}T00:00:00`);
                                    if (!Number.isNaN(dob.getTime())) {
                                      const now = new Date();
                                      let yrs = now.getFullYear() - dob.getFullYear();
                                      const m = now.getMonth() - dob.getMonth();
                                      if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) yrs -= 1;
                                      if (yrs >= 1 && yrs <= 120) nextAge = String(yrs);
                                    }
                                  }
                                  setAddForm({ ...addForm, dateOfBirth: dobVal, age: nextAge });
                                }}
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <label className={labelCls}>Age</label>
                              <input
                                type="number"
                                min="1"
                                max="120"
                                value={addForm.age}
                                onChange={(e) => setAddForm({ ...addForm, age: e.target.value })}
                                className={`${inputCls} tabular-nums`}
                                placeholder="Auto or manual"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div className="sm:col-span-2">
                              <label className={labelCls}>Address (optional)</label>
                              <input
                                type="text"
                                value={addForm.address}
                                onChange={(e) => setAddForm({ ...addForm, address: e.target.value })}
                                className={inputCls}
                                placeholder="Street, area, city"
                              />
                            </div>
                            <div>
                              <label className={labelCls}>Emergency contact (optional)</label>
                              <input
                                type="text"
                                value={addForm.emergencyContact}
                                onChange={(e) => setAddForm({ ...addForm, emergencyContact: e.target.value })}
                                className={inputCls}
                                placeholder="Name / phone number"
                              />
                            </div>
                            <div>
                              <label className={labelCls}>Fitness goal</label>
                              <select
                                value={addForm.fitnessGoal}
                                onChange={(e) => setAddForm({ ...addForm, fitnessGoal: e.target.value })}
                                className={inputCls}
                              >
                                <option value="General Fitness">General Fitness</option>
                                <option value="Muscle Building">Muscle Building</option>
                                <option value="Weight Loss">Weight Loss</option>
                                <option value="Strength Training">Strength Training</option>
                              </select>
                            </div>
                            <div>
                              <label className={labelCls}>Assigned coach (optional)</label>
                              <select
                                value={addForm.trainerId}
                                onChange={(e) => setAddForm({ ...addForm, trainerId: e.target.value })}
                                className={inputCls}
                              >
                                <option value="">No coach assigned</option>
                                {branchTrainers.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}{t.branch?.city ? ` (${t.branch.city})` : ''}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <label className={`flex items-center gap-2.5 min-h-[40px] px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs self-end ${canCreateClientLogin ? 'text-[var(--text-primary)] cursor-pointer' : 'text-[var(--text-muted)] opacity-60 cursor-not-allowed'}`}>
                              <input
                                type="checkbox"
                                disabled={!canCreateClientLogin}
                                checked={canCreateClientLogin && addForm.createLoginAccess}
                                onChange={(e) => setAddForm({ ...addForm, createLoginAccess: e.target.checked })}
                                className="accent-[var(--accent-solid)]"
                              />
                              <span>
                                {canCreateClientLogin
                                  ? 'Create login access'
                                  : 'Login not included in plan'}
                              </span>
                            </label>
                            <div className="sm:col-span-2">
                              <label className={labelCls}>Notes (optional)</label>
                              <textarea
                                rows={2}
                                value={addForm.notes}
                                onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })}
                                className={`${inputCls} min-h-[60px]`}
                                placeholder="Walk-in remarks, medical notes, preferences..."
                              />
                            </div>
                          </div>
                        </div>

                        {/* ── RIGHT COLUMN: MEMBERSHIP, PAYMENT & BIOMETRIC ACCESS ── */}
                        <div className="lg:col-span-5 space-y-4">
                          <div className="border-b border-[var(--border-secondary)] pb-2 flex items-center justify-between gap-2">
                            <h4 className="text-sm font-semibold text-[var(--text-primary)]">Membership &amp; payment</h4>
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={addForm.assignMembershipNow}
                                onChange={(e) => setAddForm({ ...addForm, assignMembershipNow: e.target.checked })}
                                className="accent-[var(--accent-solid)] w-4 h-4"
                              />
                              <span>Assign membership now</span>
                            </label>
                          </div>

                          {addForm.assignMembershipNow ? (
                            <div className="space-y-3.5">
                              <div>
                                <label className={labelCls}>Membership plan <span className="text-[var(--danger)]">*</span></label>
                                <select
                                  required={addForm.assignMembershipNow}
                                  value={addForm.planId}
                                  onChange={(e) => {
                                    const selected = plans.find((p) => p._id === e.target.value);
                                    const price = selected ? getPlanPricingForBranch(selected, addForm.branchId).finalPrice : '';
                                    const days = selected ? selected.durationDays || (selected.durationMonths || 1) * 30 : 30;
                                    setAddForm({
                                      ...addForm,
                                      planId: e.target.value,
                                      durationDays: days,
                                      amount: price,
                                      paidAmount: Number(price) === 0 ? 0 : addForm.paymentStatus === 'PAID' ? price : addForm.paidAmount,
                                    });
                                  }}
                                  className={inputCls}
                                >
                                  <option value="">Select a plan</option>
                                  {getActivePlansForBranch(addForm.branchId).map((p) => {
                                    const pPrice = getPlanPricingForBranch(p, addForm.branchId).finalPrice;
                                    return (
                                      <option key={p._id} value={p._id}>
                                        {p.name} — {pPrice === 0 ? 'Free (₹0)' : fmtINR(pPrice)} ({p.durationDays || 30} days)
                                      </option>
                                    );
                                  })}
                                </select>
                              </div>

                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className={labelCls}>Start date</label>
                                  <input
                                    type="date"
                                    value={addForm.startDate}
                                    onChange={(e) => setAddForm({ ...addForm, startDate: e.target.value })}
                                    className={inputCls}
                                  />
                                </div>
                                <div>
                                  <label className={labelCls}>Duration (days)</label>
                                  <input
                                    type="number"
                                    min="1"
                                    value={addForm.durationDays}
                                    onChange={(e) => setAddForm({ ...addForm, durationDays: e.target.value })}
                                    className={`${inputCls} tabular-nums`}
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs">
                                <span className="text-[var(--text-muted)]">Calculated expiry date</span>
                                <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">{calcExpiry}</span>
                              </div>

                              {isFreePlan ? (
                                <div className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-[var(--success)]">
                                  <strong>Free / ₹0 configured plan.</strong> Membership activates immediately without recording a cash payment.
                                </div>
                              ) : (
                                <>
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div>
                                      <label className={labelCls}>Fee (₹)</label>
                                      <input
                                        type="number"
                                        min="0"
                                        value={addForm.amount}
                                        onChange={(e) => {
                                          const fee = e.target.value;
                                          setAddForm({
                                            ...addForm,
                                            amount: fee,
                                            paidAmount: addForm.paymentStatus === 'PAID' ? fee : addForm.paidAmount,
                                          });
                                        }}
                                        className={`${inputCls} tabular-nums`}
                                      />
                                    </div>
                                    <div>
                                      <label className={labelCls}>Method</label>
                                      <select
                                        value={addForm.paymentMethod}
                                        onChange={(e) => setAddForm({ ...addForm, paymentMethod: e.target.value })}
                                        className={inputCls}
                                      >
                                        <option value="CASH">Cash</option>
                                        <option value="UPI">UPI</option>
                                      </select>
                                    </div>
                                    <div>
                                      <label className={labelCls}>Status</label>
                                      <select
                                        value={addForm.paymentStatus}
                                        onChange={(e) => {
                                          const st = e.target.value;
                                          setAddForm({
                                            ...addForm,
                                            paymentStatus: st,
                                            paidAmount: st === 'PAID' ? addForm.amount : st === 'PENDING' ? 0 : addForm.paidAmount,
                                          });
                                        }}
                                        className={inputCls}
                                      >
                                        <option value="PAID">Paid (Full)</option>
                                        <option value="PARTIAL">Partial</option>
                                        <option value="PENDING">Pending</option>
                                      </select>
                                    </div>
                                  </div>

                                  {addForm.paymentStatus === 'PARTIAL' && (
                                    <div>
                                      <label className={labelCls}>Amount received now (₹)</label>
                                      <input
                                        type="number"
                                        min="0"
                                        max={feeNum}
                                        value={addForm.paidAmount}
                                        onChange={(e) => setAddForm({ ...addForm, paidAmount: e.target.value })}
                                        className={`${inputCls} tabular-nums`}
                                      />
                                    </div>
                                  )}

                                  {addForm.planId && (
                                    <div className="p-3.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-1.5 text-xs">
                                      <div className="flex items-center justify-between">
                                        <span className="text-[var(--text-muted)]">Membership fee</span>
                                        <span className="font-mono tabular-nums text-[var(--text-primary)]">{fmtINR(feeNum)}</span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-[var(--text-muted)]">Amount received</span>
                                        <span className="font-mono tabular-nums font-semibold text-[var(--success)]">{fmtINR(paidNum)}</span>
                                      </div>
                                      <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border-secondary)]">
                                        <span className="font-medium text-[var(--text-secondary)]">Outstanding balance</span>
                                        <span className={`font-mono tabular-nums font-bold ${balanceNum > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]'}`}>
                                          {fmtINR(balanceNum)}
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          ) : (
                            <div className="p-3.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs text-[var(--text-muted)]">
                              Standalone profile registration. No membership, invoice, or payment record will be created.
                            </div>
                          )}

                          {/* Biometric Access & Consent */}
                          <div className="pt-2 space-y-2">
                            <h4 className="text-sm font-semibold text-[var(--text-primary)] border-b border-[var(--border-secondary)] pb-2">
                              Biometric access and consent
                            </h4>
                            <label className="flex items-start gap-3 p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(addForm.biometricConsentAgreed)}
                                onChange={(e) =>
                                  setAddForm((prev) => ({
                                    ...prev,
                                    biometricConsentAgreed: e.target.checked,
                                  }))
                                }
                                className="mt-0.5 accent-[var(--accent-solid)] w-4 h-4 shrink-0"
                              />
                              <span className="space-y-0.5">
                                <span className="text-xs font-medium text-[var(--text-primary)] block">
                                  Explicit biometric consent granted
                                </span>
                                <span className="text-[11px] text-[var(--text-muted)] block leading-snug">
                                  Optional. Device provisioning runs in the background after registration; physical fingerprint or face enrollment is completed separately at the terminal.
                                </span>
                              </span>
                            </label>
                            {!addForm.biometricConsentAgreed && (
                              <p className="text-[11px] text-[var(--warning)]">
                                Without explicit consent, biometric setup remains in Consent Required until granted.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Sticky Footer */}
                    <div className="px-6 py-3.5 border-t border-[var(--border-secondary)] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2 shrink-0 bg-[var(--bg-card)]">
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {addForm.assignMembershipNow && addForm.planId && !isFreePlan && addForm.paymentStatus !== 'PENDING'
                          ? `Confirm that ${fmtINR(paidNum)} has been received via ${addForm.paymentMethod}.`
                          : 'Required fields are marked with *.'}
                      </span>
                      <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsAddModalOpen(false)}
                          className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-secondary)] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={submittingAdd}
                          className="min-h-[40px] px-5 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white cursor-pointer transition-colors"
                        >
                          {primaryButtonLabel}
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            </div>
          );
        })(),
        document.body
      )}

      {/* ── RESET PASSWORD MODAL ── */}
      {isPasswordModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reset Client Password"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 "
          onClick={() => setIsPasswordModalOpen(false)}
        >
          <div
            className="bg-[#16161A] border-t sm:border border-[#2A2A32] rounded-t-2xl sm:rounded-lg w-full sm:max-w-sm p-5 sm:p-6 space-y-4 shadow-lg pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-label text-[#F03B2E] block mb-0.5">ACCOUNT SECURITY</span>
                <h3 className="mm-page-title text-lg">RESET CLIENT PASSWORD</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsPasswordModalOpen(false);
                  setNewPassword('');
                }}
                aria-label="Close modal"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#9CA0A8] hover:text-white border border-[#2A2A32] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#9CA0A8]">
              Enter a new password (minimum 8 characters) for{' '}
              <strong className="text-[#F5F5F7]">{passwordTargetClient?.name || 'this client'}</strong>.
            </p>

            {passwordError && (
              <div className="p-3 rounded-lg bg-[#F03B2E]/10 border border-[#F03B2E] text-xs text-[#F5F5F7]">
                {passwordError}
              </div>
            )}

            <form onSubmit={handleResetPassword} className="space-y-4">
              <input
                type="text"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 8 chars)"
                className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
              />

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPasswordModalOpen(false);
                    setNewPassword('');
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-lg text-xs font-bold uppercase bg-[#1E1E24] text-[#9CA0A8] cursor-pointer w-full sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="min-h-[44px] px-4 py-2 rounded-lg text-xs font-bold uppercase bg-[#F03B2E] hover:bg-[#FF493B] text-white cursor-pointer w-full sm:w-auto"
                >
                  {savingPassword ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── ASSIGN MEMBERSHIP MODAL ── */}
      {isAssignModalOpen && (() => {
        const targetBranchId = assignTargetClient?.branch?._id || assignTargetClient?.branch || clientDetailData?.client?.branch?._id || branches[0]?._id;
        const availablePlans = getActivePlansForBranch(targetBranchId);
        const chosenPlan = availablePlans.find((p) => p._id === assignForm.planId) || plans.find((p) => p._id === assignForm.planId);
        const pricing = getPlanPricingForBranch(chosenPlan, targetBranchId);
        const finalFee = assignForm.amount !== '' ? Number(assignForm.amount) : pricing.finalPrice;
        const paidNow = assignForm.paymentStatus === 'FULL'
          ? finalFee
          : assignForm.paymentStatus === 'PARTIAL'
          ? Math.max(0, Number(assignForm.partialAmount || 0))
          : 0;
        const balanceRemaining = Math.max(0, finalFee - paidNow);

        let computedExpiry = '—';
        if (chosenPlan && assignForm.startDate) {
          const d = new Date(assignForm.startDate);
          if (!Number.isNaN(d.getTime())) {
            if (chosenPlan.durationDays) {
              d.setDate(d.getDate() + Number(chosenPlan.durationDays));
            } else if (chosenPlan.durationMonths) {
              d.setMonth(d.getMonth() + Number(chosenPlan.durationMonths));
            }
            computedExpiry = d.toLocaleDateString();
          }
        }

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Assign Membership Pass"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 "
            onClick={() => setIsAssignModalOpen(false)}
          >
            <div
              className="bg-[#16161A] border-t sm:border border-[#2A2A32] rounded-t-2xl sm:rounded-lg w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden shadow-lg pb-[env(safe-area-inset-bottom)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-[#1E1E24] flex items-center justify-between shrink-0">
                <div>
                  <span className="font-label text-[#F03B2E] block">MEMBERSHIP PASS</span>
                  <h3 className="mm-page-title text-lg sm:text-xl">ASSIGN MEMBERSHIP</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAssignModalOpen(false)}
                  aria-label="Close modal"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#9CA0A8] hover:text-white border border-[#2A2A32] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleAssignMembership} className="flex flex-col flex-1 min-h-0">
                <div className="p-5 overflow-y-auto overscroll-contain space-y-4 flex-1">
                  <div className="p-3 rounded-xl bg-[#111114] border border-[#1E1E24] flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Member</span>
                      <strong className="text-[#F5F5F7]">
                        {assignTargetClient?.name || clientDetailData?.client?.name || 'this client'}
                      </strong>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">Branch</span>
                      <span className="font-mono text-[#F03B2E] font-bold">
                        {assignTargetClient?.branch?.city || branches.find((b) => b._id === targetBranchId)?.city || 'HQ'}
                      </span>
                    </div>
                  </div>

                  {assignError && (
                    <div className="p-3 rounded-lg bg-[#F03B2E]/10 border border-[#F03B2E] text-xs text-[#F5F5F7]">
                      {assignError}
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">
                      Membership Plan (Active Branch Plans) *
                    </label>
                    <select
                      required
                      value={assignForm.planId}
                      onChange={(e) => {
                        const chosen = availablePlans.find((p) => p._id === e.target.value);
                        const pPricing = getPlanPricingForBranch(chosen, targetBranchId);
                        setAssignForm({
                          ...assignForm,
                          planId: e.target.value,
                          amount: pPricing.finalPrice,
                        });
                      }}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                    >
                      <option value="">Select a plan</option>
                      {availablePlans.map((p) => {
                        const pPricing = getPlanPricingForBranch(p, targetBranchId);
                        return (
                          <option key={p._id} value={p._id}>
                            {p.name} ({p.durationMonths ? `${p.durationMonths} Mo` : `${p.durationDays} Days`} — ₹{pPricing.finalPrice})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {chosenPlan && (
                    <div className="p-3 rounded-xl bg-[#111114] border border-[#1E1E24] grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div>
                        <span className="text-[11px] font-mono text-[#9CA0A8] uppercase block">Base Price</span>
                        <span className="font-mono font-bold text-[#F5F5F7]">₹{pricing.basePrice}</span>
                      </div>
                      <div>
                        <span className="text-[11px] font-mono text-[#9CA0A8] uppercase block">Joining Fee</span>
                        <span className="font-mono text-[#F5F5F7]">₹{pricing.joiningFee}</span>
                      </div>
                      <div>
                        <span className="text-[11px] font-mono text-[#9CA0A8] uppercase block">Discount</span>
                        <span className="font-mono text-emerald-400">-₹{pricing.discount}</span>
                      </div>
                      <div>
                        <span className="text-[11px] font-mono text-[#9CA0A8] uppercase block">Expiry Date</span>
                        <span className="font-mono font-bold text-emerald-400">{computedExpiry}</span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">
                        Start Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={assignForm.startDate}
                        onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })}
                        className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">
                        Final Amount (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={assignForm.amount}
                        onChange={(e) => setAssignForm({ ...assignForm, amount: e.target.value })}
                        className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] font-mono"
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#1E1E24] space-y-3">
                    <span className="text-[11px] font-mono uppercase text-[#F03B2E] font-bold block">
                      PAYMENT &amp; ACTIVATION
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">
                          Payment Status
                        </label>
                        <select
                          value={assignForm.paymentStatus}
                          onChange={(e) => setAssignForm({ ...assignForm, paymentStatus: e.target.value })}
                          className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                        >
                          <option value="FULL">Full Payment (Activate Now)</option>
                          <option value="PARTIAL">Partial Payment</option>
                          <option value="PENDING">Pending Payment (Pay Later)</option>
                        </select>
                      </div>

                      {assignForm.paymentStatus !== 'PENDING' && (
                        <div>
                          <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">
                            Payment Method
                          </label>
                          <select
                            value={assignForm.paymentMethod}
                            onChange={(e) => setAssignForm({ ...assignForm, paymentMethod: e.target.value })}
                            className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                          >
                            <option value="CASH">Cash</option>
                            <option value="UPI">UPI</option>
                            <option value="CARD">Card</option>
                            <option value="BANK_TRANSFER">Bank Transfer</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                      )}
                    </div>

                    {assignForm.paymentStatus === 'PARTIAL' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">
                            Amount Received Now (₹) *
                          </label>
                          <input
                            type="number"
                            min="1"
                            max={finalFee}
                            required
                            value={assignForm.partialAmount || ''}
                            onChange={(e) => setAssignForm({ ...assignForm, partialAmount: e.target.value })}
                            className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] font-mono"
                            placeholder="e.g. 1000"
                          />
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#111114] border border-[#1E1E24] flex flex-col justify-center">
                          <span className="text-[11px] font-mono uppercase text-[#9CA0A8]">Outstanding Balance</span>
                          <span className="text-sm font-mono font-bold text-amber-400">₹{balanceRemaining}</span>
                        </div>
                      </div>
                    )}

                    {assignForm.paymentStatus !== 'PENDING' && (
                      <div>
                        <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">
                          Reference / Transaction ID (Optional)
                        </label>
                        <input
                          type="text"
                          value={assignForm.referenceNumber}
                          onChange={(e) => setAssignForm({ ...assignForm, referenceNumber: e.target.value })}
                          className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] font-mono"
                          placeholder="UPI Ref / Receipt #"
                        />
                      </div>
                    )}

                    {assignForm.paymentStatus === 'PENDING' && (
                      <p className="text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5">
                        Membership will be created as <strong>PENDING_PAYMENT</strong> with ₹{finalFee} due. No fake payment will be recorded.
                      </p>
                    )}
                  </div>

                  {/* Biometric Access Consent */}
                  <div className="bg-[#111114] border border-[#1E1E24] rounded-xl p-4 space-y-2">
                    <label className="flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <span className="text-xs font-bold text-[#F5F5F7] block">
                          Client Biometric Consent Granted
                        </span>
                        <span className="text-[11px] text-[#9CA0A8] block mt-0.5">
                          Confirm the client explicitly consents to biometric face check-in. Biometric setup will start automatically once membership is active.
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(assignForm.biometricConsentAgreed)}
                        onChange={(e) =>
                          setAssignForm((prev) => ({
                            ...prev,
                            biometricConsentAgreed: e.target.checked,
                          }))
                        }
                        className="mt-1 shrink-0"
                      />
                    </label>
                    {!assignForm.biometricConsentAgreed && (
                      <p className="text-[11px] text-amber-400">
                        Without explicit consent, biometric setup will remain in Consent Required until granted.
                      </p>
                    )}
                  </div>
                </div>

                <div className="px-5 py-4 border-t border-[#1E1E24] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={assignLoading}
                    onClick={() => setIsAssignModalOpen(false)}
                    className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider bg-[#1E1E24] hover:bg-[#2c2c2c] text-[#9CA0A8] transition-colors cursor-pointer w-full sm:w-auto"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={assignLoading}
                    className="min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider bg-[#F03B2E] hover:bg-[#FF493B] text-white font-semibold transition-all cursor-pointer w-full sm:w-auto"
                  >
                    {assignLoading
                      ? 'Saving...'
                      : assignForm.paymentStatus === 'PENDING'
                      ? 'Create Pending Pass'
                      : assignForm.paymentMethod === 'CASH'
                      ? 'Confirm Cash Received'
                      : 'Record & Assign'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ── RECORD PAYMENT MODAL ── */}
      {isRecordPaymentOpen && recordPaymentInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Record Invoice Payment"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 "
          onClick={() => setIsRecordPaymentOpen(false)}
        >
          <div
            className="bg-[#16161A] border-t sm:border border-[#2A2A32] rounded-t-2xl sm:rounded-lg w-full sm:max-w-md max-h-[90dvh] flex flex-col overflow-hidden shadow-lg pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#1E1E24] flex items-center justify-between shrink-0">
              <div>
                <span className="font-label text-[#F03B2E] block">INVOICE SETTLEMENT</span>
                <h3 className="mm-page-title text-lg sm:text-xl">RECORD PAYMENT</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsRecordPaymentOpen(false)}
                aria-label="Close modal"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#1E1E24] text-[#9CA0A8] hover:text-white border border-[#2A2A32] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitRecordPayment} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 overflow-y-auto overscroll-contain space-y-3.5 flex-1">
                <div className="p-3 rounded-xl bg-[#111114] border border-[#1E1E24] text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#9CA0A8] font-mono">Invoice</span>
                    <span className="font-mono font-bold text-[#F5F5F7]">{recordPaymentInvoice.invoiceNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#9CA0A8] font-mono">Balance Due</span>
                    <span className="font-mono font-bold text-amber-400">₹{recordPaymentInvoice.balanceAmount}</span>
                  </div>
                </div>

                {recordPaymentError && (
                  <div className="p-3 rounded-lg bg-[#F03B2E]/10 border border-[#F03B2E] text-xs text-[#F5F5F7]">
                    {recordPaymentError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">Amount (₹) *</label>
                    <input
                      type="number"
                      min="1"
                      max={recordPaymentInvoice.balanceAmount}
                      required
                      value={recordPaymentForm.amount}
                      onChange={(e) => setRecordPaymentForm({ ...recordPaymentForm, amount: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">Method *</label>
                    <select
                      value={recordPaymentForm.paymentMethod}
                      onChange={(e) => setRecordPaymentForm({ ...recordPaymentForm, paymentMethod: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                    >
                      <option value="CASH">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="CARD">Card</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">Payment Date</label>
                    <input
                      type="date"
                      value={recordPaymentForm.paymentDate}
                      onChange={(e) => setRecordPaymentForm({ ...recordPaymentForm, paymentDate: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">Reference #</label>
                    <input
                      type="text"
                      value={recordPaymentForm.referenceNumber}
                      onChange={(e) => setRecordPaymentForm({ ...recordPaymentForm, referenceNumber: e.target.value })}
                      className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] font-mono"
                      placeholder="Optional"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-[#9CA0A8] uppercase mb-1">Notes</label>
                  <input
                    type="text"
                    value={recordPaymentForm.notes}
                    onChange={(e) => setRecordPaymentForm({ ...recordPaymentForm, notes: e.target.value })}
                    className="w-full min-h-[44px] bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#F03B2E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                    placeholder="Optional payment note"
                  />
                </div>
              </div>

              <div className="px-5 py-4 border-t border-[#1E1E24] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={recordPaymentLoading}
                  onClick={() => setIsRecordPaymentOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold uppercase bg-[#1E1E24] text-[#9CA0A8] cursor-pointer w-full sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={recordPaymentLoading}
                  className="min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold uppercase bg-[#F03B2E] hover:bg-[#FF493B] text-white cursor-pointer w-full sm:w-auto"
                >
                  {recordPaymentLoading
                    ? 'Recording...'
                    : recordPaymentForm.paymentMethod === 'CASH'
                    ? 'Confirm Cash Received'
                    : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── UNIFIED BIOMETRIC ACCESS WORKFLOW MODAL ── */}
      <BiometricAccessModal
        isOpen={isBioEnrollModalOpen}
        onClose={() => setIsBioEnrollModalOpen(false)}
        client={clientDetailData?.client}
        biometricSummary={clientDetailData?.biometricSummary}
        enrollmentDetails={bioEnrollDetails}
        devices={bioEnrollDevices}
        selectedDeviceId={bioEnrollForm.deviceId}
        onSelectDevice={(deviceId) => setBioEnrollForm((prev) => ({ ...prev, deviceId }))}
        busy={bioEnrollBusy}
        error={bioEnrollError}
        onStartSetup={handleStartBiometricSetup}
        onRetrySetup={handleRetryBiometricSync}
        onConfirmFace={handleConfirmPhysicalFaceEnrollment}
        onRefresh={handleRefreshBiometricModal}
      />

      {/* ── REDESIGNED MEMBERSHIP RENEWAL WORKFLOW ── */}
      <MembershipRenewalModal
        isOpen={Boolean(renewalModalTarget)}
        onClose={() => setRenewalModalTarget(null)}
        clientProfileId={renewalModalTarget?.clientProfileId}
        userId={renewalModalTarget?.userId}
        onSuccess={() => {
          fetchClients();
          if (selectedClientId) {
            handleOpenClientDetails(selectedClientId, 'membership');
          }
        }}
      />

      {/* ── MEMBER DELETION CONFIRMATION MODAL ── */}
      <MemberDeleteConfirmModal
        open={deleteModal.open}
        loadingPreview={deleteModal.loadingPreview}
        preview={deleteModal.preview}
        previewError={deleteModal.previewError}
        selectAllMatching={deleteModal.selectAllMatching}
        reason={deleteModal.reason}
        onReasonChange={(val) => setDeleteModal((prev) => ({ ...prev, reason: val }))}
        confirmText={deleteModal.confirmText}
        onConfirmTextChange={(val) => setDeleteModal((prev) => ({ ...prev, confirmText: val }))}
        submitting={deleteModal.submitting}
        submitError={deleteModal.submitError}
        onClose={() => setDeleteModal((prev) => ({ ...prev, open: false }))}
        onConfirm={handleConfirmMemberDeletion}
      />

      <BulkDeletionProgressModal
        job={activeBulkDeleteJob}
        onClose={() => setActiveBulkDeleteJob(null)}
        onComplete={async (completedJob) => {
          window.dispatchEvent(new CustomEvent('mm:clear-member-selection'));
          adminService.invalidateMemberCaches();
          await fetchClients();
          if (completedJob.status === 'COMPLETED') {
            showFeedback('success', `All ${completedJob.succeeded} member(s) deleted successfully.`);
          } else if (completedJob.status === 'PARTIAL_FAILURE') {
            showFeedback('error', `${completedJob.succeeded} deleted, ${completedJob.failed} failed.`);
          } else {
            showFeedback('error', completedJob.errorMessage || 'Bulk deletion failed.');
          }
        }}
      />
    </div>
  );
}
