import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Building2,
  Edit,
  Copy,
  Trash2,
  Power,
  Eye,
  RefreshCw,
  Clock,
  MoreVertical,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  X,
  RotateCcw,
  Users,
  IndianRupee,
  Archive,
  LayoutGrid,
  List as ListIcon,
  ArrowUpDown,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import PortalActionMenu from '../../components/Common/PortalActionMenu.jsx';
import useMediaQuery from '../../hooks/useMediaQuery.js';

const PLAN_TYPE_OPTIONS = [
  { value: 'DAILY', label: 'Daily', defaultDays: 1 },
  { value: 'WEEKLY', label: 'Weekly', defaultDays: 7 },
  { value: 'MONTHLY', label: 'Monthly', defaultDays: 30 },
  { value: 'QUARTERLY', label: 'Quarterly', defaultDays: 90 },
  { value: 'HALF_YEARLY', label: 'Half-Yearly', defaultDays: 180 },
  { value: 'YEARLY', label: 'Yearly', defaultDays: 365 },
  { value: 'SESSION', label: 'Session-Based', defaultDays: 30 },
  { value: 'CUSTOM', label: 'Custom Duration', defaultDays: 45 },
];

const BILLING_FREQUENCY_OPTIONS = [
  { value: 'ONE_TIME', label: 'One-time' },
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'QUARTERLY', label: 'Quarterly' },
  { value: 'HALF_YEARLY', label: 'Half-Yearly' },
  { value: 'YEARLY', label: 'Yearly' },
  { value: 'SESSION', label: 'Per Session' },
];

const CATEGORY_OPTIONS = [
  { value: 'General', label: 'General' },
  { value: 'Personal Training', label: 'Personal Training' },
  { value: 'Group Class', label: 'Group Class' },
  { value: 'Student', label: 'Student' },
  { value: 'Corporate', label: 'Corporate' },
  { value: 'Trial', label: 'Trial' },
  { value: 'Other', label: 'Other' },
];

const ACCESS_TYPE_OPTIONS = [
  { value: 'ALL_BRANCHES', label: 'All Branches' },
  { value: 'SELECTED_BRANCHES', label: 'Selected Branches' },
  { value: 'SINGLE_BRANCH', label: 'Single Branch' },
];

const DEFAULT_BENEFITS = [
  'Gym Floor Access',
  'Cardio Zone',
  'Locker Facility',
  'Group Classes',
  'Personal Trainer Session',
  'Steam & Sauna',
  'Diet Consultation',
  'Parking',
];

const VIEW_STORAGE_KEY = 'gymos_membership_plans_view';
const DENSITY_STORAGE_KEY = 'gymos_membership_plans_density';

function formatCurrency(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
}

function formatDate(dateVal) {
  if (!dateVal) return '—';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function classifyDurationClient(days, planType) {
  if (planType === 'SESSION') return 'SESSION';
  const d = Number(days);
  if (!Number.isFinite(d) || d <= 0) return 'MONTHLY';
  if (d <= 2) return 'DAILY';
  if (d >= 6 && d <= 8) return 'WEEKLY';
  if (d >= 27 && d <= 33) return 'MONTHLY';
  if (d >= 84 && d <= 96) return 'QUARTERLY';
  if (d >= 174 && d <= 190) return 'HALF_YEARLY';
  if (d >= 355 && d <= 375) return 'YEARLY';
  return 'CUSTOM';
}

function getDurationDisplay(plan) {
  if (plan.durationLabel) return plan.durationLabel;
  const days = Number(plan.durationDays || 0);
  const type = plan.effectivePlanType || plan.planType || classifyDurationClient(days, plan.planType);
  if (type === 'SESSION' && plan.sessionCount) {
    return `${plan.sessionCount} Sessions (${days} days)`;
  }
  if (type === 'DAILY') return days === 1 ? '1 Day' : `${days} Days`;
  if (type === 'WEEKLY') return days === 7 ? '1 Week (7 days)' : `${days} Days`;
  if (type === 'MONTHLY') return `1 Month (${days} days)`;
  if (type === 'QUARTERLY') return `3 Months (${days} days)`;
  if (type === 'HALF_YEARLY') return `6 Months (${days} days)`;
  if (type === 'YEARLY') return `1 Year (${days} days)`;
  return `${days} Days`;
}

function getAccessTypeLabel(value) {
  return ACCESS_TYPE_OPTIONS.find((opt) => opt.value === value)?.label || 'Selected Branches';
}

function getBillingLabel(value) {
  return BILLING_FREQUENCY_OPTIONS.find((opt) => opt.value === value)?.label || 'One-time';
}

function getBranchNamesSummary(plan, branches) {
  if (plan.accessType === 'ALL_BRANCHES') {
    return 'All Branches';
  }
  const availableRows = Array.isArray(plan.branchPricing)
    ? plan.branchPricing.filter((bp) => bp.isAvailable !== false && bp.branchId)
    : [];
  if (availableRows.length === 0) {
    return plan.branchId ? '1 Branch' : 'All Branches';
  }
  const names = availableRows
    .map((bp) => {
      const id = typeof bp.branchId === 'object' ? bp.branchId._id : bp.branchId;
      const objName = typeof bp.branchId === 'object' ? (bp.branchId.city || bp.branchId.name) : null;
      const matched = branches.find((br) => String(br._id) === String(id));
      return objName || (matched ? matched.city || matched.name : null);
    })
    .filter(Boolean);
  if (names.length === 0) return `${availableRows.length} ${availableRows.length === 1 ? 'Branch' : 'Branches'}`;
  if (names.length === 1) return names[0];
  if (names.length === 2) return names.join(', ');
  return `${names[0]}, ${names[1]} +${names.length - 2}`;
}

function createInitialForm(branches = []) {
  return {
    name: '',
    code: '',
    category: 'General',
    description: '',
    planType: 'MONTHLY',
    durationDays: 30,
    sessionCount: '',
    billingFrequency: 'ONE_TIME',
    isFree: false,
    price: '',
    taxRatePercent: '0',
    allBranches: true,
    selectedBranchIds: branches.map((b) => String(b._id)),
    branchPrices: {},
    benefits: ['Gym Floor Access', 'Locker Facility'],
    customBenefit: '',
    accessType: 'ALL_BRANCHES',
    biometricAccessEligible: true,
    renewalEligible: true,
    visibleToMembers: true,
    isActive: true,
  };
}

function mapPlanToForm(plan, branches = []) {
  const effectiveType =
    plan.effectivePlanType ||
    plan.planType ||
    classifyDurationClient(plan.durationDays, plan.planType);

  const availableRows = Array.isArray(plan.branchPricing)
    ? plan.branchPricing.filter((bp) => bp.isAvailable !== false && bp.branchId)
    : [];

  const selectedIds =
    availableRows.length > 0
      ? availableRows.map((bp) =>
          typeof bp.branchId === 'object' ? String(bp.branchId._id) : String(bp.branchId)
        )
      : branches.map((b) => String(b._id));

  const branchPrices = {};
  if (Array.isArray(plan.branchPricing)) {
    plan.branchPricing.forEach((bp) => {
      const bId = typeof bp.branchId === 'object' ? String(bp.branchId._id) : String(bp.branchId);
      const rawPrice = bp.finalPrice ?? bp.basePrice ?? bp.price;
      branchPrices[bId] = {
        price: rawPrice !== undefined && rawPrice !== null && Number(rawPrice) > 0 ? String(rawPrice) : '',
        isActive: bp.isAvailable !== false,
      };
    });
  }

  return {
    name: plan.name || '',
    code: plan.code || '',
    category: plan.category || 'General',
    description: plan.description || '',
    planType: effectiveType,
    durationDays: plan.durationDays || 30,
    sessionCount: plan.sessionCount ? String(plan.sessionCount) : '',
    billingFrequency: plan.billingFrequency || 'ONE_TIME',
    isFree: Boolean(plan.isFree || plan.pricingStatus === 'FREE'),
    price:
      plan.price !== undefined && plan.price !== null && Number(plan.price) > 0
        ? String(plan.price)
        : plan.isFree
        ? '0'
        : '',
    taxRatePercent: plan.taxRatePercent !== undefined ? String(plan.taxRatePercent) : '0',
    allBranches: plan.accessType === 'ALL_BRANCHES' || availableRows.length === 0,
    selectedBranchIds: selectedIds,
    branchPrices,
    benefits: Array.isArray(plan.benefits) ? [...plan.benefits] : [],
    customBenefit: '',
    accessType: plan.accessType || 'SELECTED_BRANCHES',
    biometricAccessEligible: plan.biometricAccessEligible !== false,
    renewalEligible: plan.renewalEligible !== false,
    visibleToMembers: plan.visibleToMembers !== false,
    isActive: plan.isActive !== false,
  };
}

export default function MembershipPlans() {
  const navigate = useNavigate();
  const { branches = [], selectedBranch = 'ALL' } = useAdmin();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  // Data state
  const [plans, setPlans] = useState([]);
  const [summary, setSummary] = useState({
    totalPlans: 0,
    activePlans: 0,
    inactivePlans: 0,
    needsConfigurationPlans: 0,
    branchesCovered: 0,
  });

  // Filters & view state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState(selectedBranch || 'ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [planTypeFilter, setPlanTypeFilter] = useState('ALL');
  const [durationFilter, setDurationFilter] = useState('ALL');
  const [billingFilter, setBillingFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [accessTypeFilter, setAccessTypeFilter] = useState('ALL');
  const [benefitFilter, setBenefitFilter] = useState('');
  const [minPriceFilter, setMinPriceFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem(VIEW_STORAGE_KEY) || 'list';
    } catch {
      return 'list';
    }
  });
  const [density, setDensity] = useState(() => {
    try {
      return localStorage.getItem(DENSITY_STORAGE_KEY) || 'comfortable';
    } catch {
      return 'comfortable';
    }
  });

  // Row dropdown menu
  const [openMenuId, setOpenMenuId] = useState(null);
  const isDesktop = useMediaQuery('(min-width: 768px)');

  // Modals & Drawers
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState(null);
  const [formState, setFormState] = useState(() => createInitialForm(branches));
  const [formError, setFormError] = useState('');
  const [submittingForm, setSubmittingForm] = useState(false);

  const [pricingModalPlan, setPricingModalPlan] = useState(null);
  const [pricingCommonPrice, setPricingCommonPrice] = useState('');
  const [pricingIsFree, setPricingIsFree] = useState(false);
  const [pricingBranchMap, setPricingBranchMap] = useState({});
  const [savingPricing, setSavingPricing] = useState(false);

  const [detailsPlanId, setDetailsPlanId] = useState(null);
  const [detailsData, setDetailsData] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [deleteTargetPlan, setDeleteTargetPlan] = useState(null);
  const [deletePreview, setDeletePreview] = useState(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [deletingPlan, setDeletingPlan] = useState(false);

  const [actionBusyId, setActionBusyId] = useState(null);

  // Sync top-level admin branch selector if user changes it
  useEffect(() => {
    setBranchFilter(selectedBranch || 'ALL');
    setPage(1);
  }, [selectedBranch]);

  // Persist preferences
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);

  useEffect(() => {
    try {
      localStorage.setItem(DENSITY_STORAGE_KEY, density);
    } catch {
      // ignore
    }
  }, [density]);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Close 3-dot menu on outside click or Escape
  useEffect(() => {
    const handleOutside = (e) => {
      if (openMenuId && menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setOpenMenuId(null);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenuId]);

  const showToast = useCallback((type, message) => {
    setToast({ type, message });
  }, []);

  const fetchPlans = useCallback(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const params = {
          page,
          limit: pageSize,
          sortBy,
          sortOrder,
        };
        if (debouncedSearch) params.search = debouncedSearch;
        if (branchFilter && branchFilter !== 'ALL') params.branchId = branchFilter;
        if (statusFilter && statusFilter !== 'ALL') params.status = statusFilter;
        if (planTypeFilter && planTypeFilter !== 'ALL') params.planType = planTypeFilter;
        if (durationFilter && durationFilter !== 'ALL') params.durationDays = durationFilter;
        if (billingFilter && billingFilter !== 'ALL') params.billingFrequency = billingFilter;
        if (categoryFilter && categoryFilter !== 'ALL') params.category = categoryFilter;
        if (accessTypeFilter && accessTypeFilter !== 'ALL') params.accessType = accessTypeFilter;
        if (benefitFilter.trim()) params.benefit = benefitFilter.trim();
        if (minPriceFilter !== '') params.minPrice = minPriceFilter;
        if (maxPriceFilter !== '') params.maxPrice = maxPriceFilter;

        const res = await adminService.getMembershipPlans(params, { signal });
        setPlans(res.plans || []);
        setSummary(
          res.summary || {
            totalPlans: 0,
            activePlans: 0,
            inactivePlans: 0,
            needsConfigurationPlans: 0,
            branchesCovered: 0,
          }
        );
        setTotalCount(res.total || 0);
        setTotalPages(res.totalPages || 1);
      } catch (err) {
        if (err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') return;
        setError(err?.response?.data?.message || err?.message || 'Failed to load membership plans.');
      } finally {
        setLoading(false);
      }
    },
    [
      page,
      pageSize,
      sortBy,
      sortOrder,
      debouncedSearch,
      branchFilter,
      statusFilter,
      planTypeFilter,
      durationFilter,
      billingFilter,
      categoryFilter,
      accessTypeFilter,
      benefitFilter,
      minPriceFilter,
      maxPriceFilter,
    ]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchPlans(controller.signal);
    return () => controller.abort();
  }, [fetchPlans]);

  const activeAdvancedFilterCount = [
    planTypeFilter !== 'ALL',
    durationFilter !== 'ALL',
    billingFilter !== 'ALL',
    categoryFilter !== 'ALL',
    accessTypeFilter !== 'ALL',
    benefitFilter.trim() !== '',
    minPriceFilter !== '',
    maxPriceFilter !== '',
  ].filter(Boolean).length;

  const hasAnyFilter =
    Boolean(debouncedSearch) ||
    branchFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    activeAdvancedFilterCount > 0;

  const handleClearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setBranchFilter('ALL');
    setStatusFilter('ALL');
    setPlanTypeFilter('ALL');
    setDurationFilter('ALL');
    setBillingFilter('ALL');
    setCategoryFilter('ALL');
    setAccessTypeFilter('ALL');
    setBenefitFilter('');
    setMinPriceFilter('');
    setMaxPriceFilter('');
    setPage(1);
  };

  const handleSort = (column) => {
    if (sortBy === column) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortOrder(column === 'name' || column === 'price' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  // Modal openers
  const handleOpenCreateModal = () => {
    setEditingPlan(null);
    setFormState(createInitialForm(branches));
    setFormError('');
    setFormModalOpen(true);
  };

  const handleOpenEditModal = (plan) => {
    setOpenMenuId(null);
    setEditingPlan(plan);
    setFormState(mapPlanToForm(plan, branches));
    setFormError('');
    setFormModalOpen(true);
  };

  const handleOpenPricingModal = (plan) => {
    setOpenMenuId(null);
    setPricingModalPlan(plan);
    setPricingIsFree(Boolean(plan.isFree || plan.pricingStatus === 'FREE'));
    setPricingCommonPrice(
      plan.price !== undefined && plan.price !== null && Number(plan.price) > 0
        ? String(plan.price)
        : ''
    );
    const map = {};
    branches.forEach((b) => {
      const existing = Array.isArray(plan.branchPricing)
        ? plan.branchPricing.find((bp) => String(bp.branchId?._id || bp.branchId) === String(b._id))
        : null;
      const existingPrice = existing ? (existing.finalPrice ?? existing.basePrice ?? existing.price) : 0;
      map[b._id] = {
        price: existing && Number(existingPrice) > 0 ? String(existingPrice) : '',
        isActive: existing ? existing.isAvailable !== false : true,
      };
    });
    setPricingBranchMap(map);
  };

  const handleOpenDetails = async (planId) => {
    setOpenMenuId(null);
    setDetailsPlanId(planId);
    setDetailsLoading(true);
    setDetailsData(null);
    try {
      const res = await adminService.getMembershipPlanById(planId);
      setDetailsData(res);
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Failed to load plan details.');
      setDetailsPlanId(null);
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleViewMembers = (plan) => {
    setOpenMenuId(null);
    navigate(`/admin/clients?planName=${encodeURIComponent(plan.name)}`);
  };

  // Actions
  const handleToggleStatus = async (plan) => {
    setOpenMenuId(null);
    setActionBusyId(plan._id);
    try {
      await adminService.toggleMembershipPlanStatus(plan._id, !plan.isActive);
      showToast('success', `${plan.name} is now ${!plan.isActive ? 'active' : 'inactive'}.`);
      fetchPlans();
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Failed to update plan status.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDuplicate = async (plan) => {
    setOpenMenuId(null);
    setActionBusyId(plan._id);
    try {
      await adminService.duplicateMembershipPlan(plan._id);
      showToast('success', `Duplicated "${plan.name}".`);
      fetchPlans();
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Failed to duplicate plan.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleArchive = async (plan) => {
    setOpenMenuId(null);
    setActionBusyId(plan._id);
    try {
      await adminService.archiveMembershipPlan(plan._id);
      showToast('success', `"${plan.name}" has been archived.`);
      fetchPlans();
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Failed to archive plan.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleOpenDeleteModal = async (plan) => {
    setOpenMenuId(null);
    setDeleteTargetPlan(plan);
    setDeletePreview(null);
    setDeletePreviewLoading(true);
    try {
      const res = await adminService.getMembershipPlanDeletePreview(plan._id);
      setDeletePreview(res.preview);
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Could not inspect plan dependencies.');
      setDeleteTargetPlan(null);
    } finally {
      setDeletePreviewLoading(false);
    }
  };

  const handleConfirmDeleteOrArchive = async (archiveInstead = false) => {
    if (!deleteTargetPlan) return;
    setDeletingPlan(true);
    try {
      if (archiveInstead) {
        await adminService.archiveMembershipPlan(deleteTargetPlan._id);
        showToast('success', `"${deleteTargetPlan.name}" was archived safely.`);
      } else {
        await adminService.deleteMembershipPlan(deleteTargetPlan._id, {
          archiveIfReferenced: false,
        });
        showToast('success', `"${deleteTargetPlan.name}" was deleted.`);
      }
      setDeleteTargetPlan(null);
      setDeletePreview(null);
      fetchPlans();
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Action failed.');
    } finally {
      setDeletingPlan(false);
    }
  };

  // Form helpers
  const handleFormPlanTypeChange = (nextType) => {
    const opt = PLAN_TYPE_OPTIONS.find((o) => o.value === nextType);
    setFormState((prev) => ({
      ...prev,
      planType: nextType,
      durationDays: opt ? opt.defaultDays : prev.durationDays,
    }));
  };

  const handleApplyCommonPriceToSelected = () => {
    const common = formState.price;
    if (!common || Number(common) <= 0) {
      setFormError('Enter a valid common price before applying it to branches.');
      return;
    }
    setFormError('');
    setFormState((prev) => {
      const nextBranchPrices = { ...prev.branchPrices };
      const targetIds = prev.allBranches
        ? branches.map((b) => String(b._id))
        : prev.selectedBranchIds.map(String);
      targetIds.forEach((id) => {
        nextBranchPrices[id] = {
          price: String(common),
          isActive: nextBranchPrices[id]?.isActive !== false,
        };
      });
      return { ...prev, branchPrices: nextBranchPrices };
    });
  };

  const handleToggleBenefit = (benefit) => {
    setFormState((prev) => {
      const exists = prev.benefits.includes(benefit);
      return {
        ...prev,
        benefits: exists ? prev.benefits.filter((b) => b !== benefit) : [...prev.benefits, benefit],
      };
    });
  };

  const handleAddCustomBenefit = () => {
    const val = formState.customBenefit.trim();
    if (!val) return;
    setFormState((prev) => ({
      ...prev,
      benefits: prev.benefits.includes(val) ? prev.benefits : [...prev.benefits, val],
      customBenefit: '',
    }));
  };

  const handleSavePlan = async (e) => {
    e.preventDefault();
    setFormError('');

    const trimmedName = formState.name.trim();
    if (!trimmedName) {
      setFormError('Plan name is required.');
      return;
    }
    const durationNum = Number(formState.durationDays);
    if (!Number.isFinite(durationNum) || durationNum < 1) {
      setFormError('Duration must be at least 1 day.');
      return;
    }
    if (formState.planType === 'SESSION' && (!formState.sessionCount || Number(formState.sessionCount) < 1)) {
      setFormError('Please enter the number of sessions for a session-based plan.');
      return;
    }

    const commonPriceNum = Number(formState.price || 0);
    const targetBranchIds = formState.allBranches
      ? branches.map((b) => String(b._id))
      : formState.selectedBranchIds.map(String);

    if (branches.length > 0 && targetBranchIds.length === 0) {
      setFormError('Select at least one branch for this plan.');
      return;
    }

    const branchPricingPayload = branches.map((b) => {
      const bId = String(b._id);
      const isAvailable = targetBranchIds.includes(bId);
      const entry = formState.branchPrices[bId];
      const resolvedBase = formState.isFree
        ? 0
        : entry && entry.price !== '' && Number(entry.price) > 0
        ? Number(entry.price)
        : commonPriceNum;
      return {
        branchId: bId,
        isAvailable,
        basePrice: isAvailable ? resolvedBase : 0,
        joiningFee: 0,
        discountType: 'NONE',
        discountValue: 0,
      };
    });

    const hasPositivePrice =
      commonPriceNum > 0 ||
      branchPricingPayload.some((bp) => bp.isAvailable && Number(bp.basePrice) > 0);

    if (!formState.isFree && !hasPositivePrice) {
      setFormError(
        'Enter a common price or branch price, or toggle "This is a Free Plan (₹0)".'
      );
      return;
    }

    const resolvedAccessType = formState.allBranches
      ? 'ALL_BRANCHES'
      : targetBranchIds.length === 1
      ? 'SINGLE_BRANCH'
      : 'SELECTED_BRANCHES';

    const payload = {
      name: trimmedName,
      code: formState.code.trim() || undefined,
      category: formState.category,
      description: formState.description.trim(),
      planType: formState.planType,
      durationDays: durationNum,
      sessionCount:
        formState.planType === 'SESSION' ? Number(formState.sessionCount) : null,
      billingFrequency: formState.billingFrequency,
      isFree: formState.isFree,
      taxRatePercent: Number(formState.taxRatePercent || 0),
      branchPricing: branchPricingPayload,
      benefits: formState.benefits,
      accessType: resolvedAccessType,
      biometricAccessEligible: formState.biometricAccessEligible,
      renewalEligible: formState.renewalEligible,
      visibleToMembers: formState.visibleToMembers,
      isActive: formState.isActive,
    };

    setSubmittingForm(true);
    try {
      if (editingPlan) {
        await adminService.updateMembershipPlan(editingPlan._id, payload);
        showToast('success', `"${trimmedName}" updated successfully.`);
      } else {
        await adminService.createMembershipPlan(payload);
        showToast('success', `"${trimmedName}" created successfully.`);
      }
      setFormModalOpen(false);
      setEditingPlan(null);
      fetchPlans();
    } catch (err) {
      setFormError(err?.response?.data?.message || 'Failed to save membership plan.');
    } finally {
      setSubmittingForm(false);
    }
  };

  const handleSaveBranchPricing = async (e) => {
    e.preventDefault();
    if (!pricingModalPlan) return;

    const commonNum = Number(pricingCommonPrice || 0);
    const branchPricingPayload = branches.map((b) => {
      const val = pricingBranchMap[b._id] || { price: '', isActive: true };
      const resolvedBase = pricingIsFree
        ? 0
        : val.price !== '' && Number(val.price) > 0
        ? Number(val.price)
        : commonNum;
      return {
        branchId: b._id,
        isAvailable: val.isActive !== false,
        basePrice: val.isActive !== false ? resolvedBase : 0,
        joiningFee: 0,
        discountType: 'NONE',
        discountValue: 0,
      };
    });

    if (
      !pricingIsFree &&
      commonNum <= 0 &&
      !branchPricingPayload.some((bp) => bp.isAvailable && bp.basePrice > 0)
    ) {
      showToast('error', 'Set a common price, a branch price, or mark the plan as Free.');
      return;
    }

    setSavingPricing(true);
    try {
      await adminService.updateMembershipPlan(pricingModalPlan._id, {
        name: pricingModalPlan.name,
        durationDays: pricingModalPlan.durationDays,
        isFree: pricingIsFree,
        branchPricing: branchPricingPayload,
      });
      showToast('success', `Pricing updated for "${pricingModalPlan.name}".`);
      setPricingModalPlan(null);
      fetchPlans();
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Failed to update branch pricing.');
    } finally {
      setSavingPricing(false);
    }
  };

  const renderPriceCell = (plan) => {
    const ps = plan.pricingSummary || {};
    const isFree = ps.pricingStatus === 'FREE' || plan.isFree || plan.pricingStatus === 'FREE';
    const needsConfig =
      ps.pricingStatus === 'NEEDS_CONFIGURATION' || plan.pricingStatus === 'NEEDS_CONFIGURATION';

    if (isFree) {
      return (
        <div>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
            Free
          </span>
        </div>
      );
    }

    if (needsConfig) {
      return (
        <div className="flex flex-col items-start gap-1">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[12px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            Price not configured
          </span>
          <button
            type="button"
            onClick={() => handleOpenPricingModal(plan)}
            className="text-[12px] font-medium text-[#D62E1F] hover:underline"
          >
            Configure price
          </button>
        </div>
      );
    }

    const hasBranchVariance =
      ps.minPrice !== null &&
      ps.maxPrice !== null &&
      ps.minPrice !== ps.maxPrice &&
      ps.branchPrice === null;

    const displayText =
      ps.branchPrice !== null && ps.branchPrice !== undefined
        ? formatCurrency(ps.branchPrice)
        : hasBranchVariance
        ? `${formatCurrency(ps.minPrice)} – ${formatCurrency(ps.maxPrice)}`
        : formatCurrency(ps.minPrice ?? plan.price);

    return (
      <div>
        <div className="text-[16px] font-semibold text-[var(--text-primary)] leading-tight">{displayText}</div>
        <div className="text-[12px] text-[var(--text-muted)] mt-0.5">
          {getBillingLabel(plan.billingFrequency)}
          {hasBranchVariance ? ' • Varies by branch' : ''}
        </div>
      </div>
    );
  };

  const renderStatusBadge = (plan) => {
    if (plan.isArchived) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-primary)]">
          Archived
        </span>
      );
    }
    if (plan.isActive) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          Active
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-primary)]">
        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
        Inactive
      </span>
    );
  };

  const renderActionMenu = (plan) => {
    const isOpen = openMenuId === plan._id;
    const isBusy = actionBusyId === plan._id;
    return (
      <PortalActionMenu
        open={isOpen}
        onOpenChange={(nextOpen) => setOpenMenuId(nextOpen ? plan._id : null)}
        menuWidth={228}
        ariaLabel={`Actions for ${plan.name}`}
        trigger={
          <button
            type="button"
            disabled={isBusy}
            aria-haspopup="menu"
            aria-expanded={isOpen}
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId(isOpen ? null : plan._id);
            }}
            aria-label={`Actions for ${plan.name}`}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 transition-colors cursor-pointer"
          >
            {isBusy ? (
              <RefreshCw className="w-4 h-4 animate-spin text-[var(--text-muted)]" />
            ) : (
              <MoreVertical className="w-4 h-4" />
            )}
          </button>
        }
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => handleOpenDetails(plan._id)}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)] focus:outline-none text-left cursor-pointer"
        >
          <Eye className="w-4 h-4 text-slate-400" />
          View Plan
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => handleOpenEditModal(plan)}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)] focus:outline-none text-left cursor-pointer"
        >
          <Edit className="w-4 h-4 text-slate-400" />
          Edit Plan
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => handleOpenPricingModal(plan)}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)] focus:outline-none text-left cursor-pointer"
        >
          <IndianRupee className="w-4 h-4 text-slate-400" />
          Configure Branch Pricing
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => handleViewMembers(plan)}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)] focus:outline-none text-left cursor-pointer"
        >
          <Users className="w-4 h-4 text-slate-400" />
          View Members
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => handleDuplicate(plan)}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)] focus:outline-none text-left cursor-pointer"
        >
          <Copy className="w-4 h-4 text-slate-400" />
          Duplicate Plan
        </button>

        <div className="my-1 border-t border-slate-100" />

        {!plan.isArchived && (
          <button
            type="button"
            role="menuitem"
            onClick={() => handleToggleStatus(plan)}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)] focus:outline-none text-left cursor-pointer"
          >
            <Power className="w-4 h-4 text-slate-400" />
            {plan.isActive ? 'Deactivate Plan' : 'Activate Plan'}
          </button>
        )}
        {!plan.isArchived && (
          <button
            type="button"
            role="menuitem"
            onClick={() => handleArchive(plan)}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)] focus:outline-none text-left cursor-pointer"
          >
            <Archive className="w-4 h-4 text-slate-400" />
            Archive Plan
          </button>
        )}
        <button
          type="button"
          role="menuitem"
          onClick={() => handleOpenDeleteModal(plan)}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] font-medium text-red-600 hover:bg-red-50 focus:bg-red-50 focus:outline-none text-left cursor-pointer"
        >
          <Trash2 className="w-4 h-4 text-red-500" />
          Delete Plan
        </button>
      </PortalActionMenu>
    );
  };

  const cellPad = density === 'compact' ? 'py-2.5 px-4' : 'py-3.5 px-4';
  const startRow = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(page * pageSize, totalCount);

  return (
    <div className="font-sans text-[var(--text-primary)] bg-[var(--bg-card)] rounded-xl border border-[var(--border-primary)] shadow-sm overflow-hidden">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-[14px] font-medium ${
            toast.type === 'error'
              ? 'bg-red-50 text-red-800 border-red-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <XCircle className="w-4 h-4 text-red-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-2 text-slate-400 hover:text-[var(--text-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[var(--border-primary)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-[26px] sm:text-[28px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">
                Membership Plans
              </h1>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[13px] font-medium bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                {summary.totalPlans} {summary.totalPlans === 1 ? 'plan' : 'plans'}
              </span>
            </div>
            <p className="mt-1 text-[14px] text-[var(--text-secondary)] leading-relaxed">
              Create and manage membership plans, pricing, and benefits across your gym branches.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D62E1F] hover:bg-[#b82518] text-white text-[14px] font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Plan
            </button>
          </div>
        </div>

        {/* Compact Horizontal Summary Strip */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-5 border border-[var(--border-primary)] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] bg-[var(--bg-card)] overflow-hidden">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('ALL');
              setPage(1);
            }}
            className={`px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)] ${
              statusFilter === 'ALL' ? 'bg-[var(--bg-elevated)]' : ''
            }`}
          >
            <div className="text-[12px] font-medium text-[var(--text-muted)]">Total Plans</div>
            <div className="mt-0.5 text-[26px] font-semibold text-[var(--text-primary)] tabular-nums leading-tight">
              {summary.totalPlans}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('ACTIVE');
              setPage(1);
            }}
            className={`px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)] ${
              statusFilter === 'ACTIVE' ? 'bg-emerald-500/10' : ''
            }`}
          >
            <div className="text-[12px] font-medium text-[var(--text-muted)]">Active Plans</div>
            <div className="mt-0.5 text-[26px] font-semibold text-emerald-400 tabular-nums leading-tight">
              {summary.activePlans}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('INACTIVE');
              setPage(1);
            }}
            className={`px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)] ${
              statusFilter === 'INACTIVE' ? 'bg-[var(--bg-elevated)]' : ''
            }`}
          >
            <div className="text-[12px] font-medium text-[var(--text-muted)]">Inactive Plans</div>
            <div className="mt-0.5 text-[26px] font-semibold text-[var(--text-secondary)] tabular-nums leading-tight">
              {summary.inactivePlans}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('NEEDS_CONFIGURATION');
              setPage(1);
            }}
            className={`px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)] ${
              statusFilter === 'NEEDS_CONFIGURATION' ? 'bg-amber-500/10' : ''
            }`}
          >
            <div className="text-[12px] font-medium text-[var(--text-muted)]">Needs Configuration</div>
            <div
              className={`mt-0.5 text-[26px] font-semibold tabular-nums leading-tight ${
                summary.needsConfigurationPlans > 0 ? 'text-amber-400' : 'text-[var(--text-primary)]'
              }`}
            >
              {summary.needsConfigurationPlans}
            </div>
          </button>

          <div className="col-span-2 sm:col-span-1 px-4 py-3 text-left bg-[var(--bg-card)]">
            <div className="text-[12px] font-medium text-[var(--text-muted)]">Branches</div>
            <div className="mt-0.5 text-[26px] font-semibold text-[var(--text-primary)] tabular-nums leading-tight">
              {summary.branchesCovered}
            </div>
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="px-5 sm:px-6 py-3.5 bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Left: Search + Branch */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search plans by name or code..."
                className="w-full pl-9 pr-8 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 focus:border-[#D62E1F]"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[var(--text-secondary)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={branchFilter}
              onChange={(e) => {
                setBranchFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by branch"
              className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 focus:border-[#D62E1F]"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.city || b.name}
                </option>
              ))}
            </select>
          </div>

          {/* Right: Filters, Density, View Mode */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-[13px] font-medium transition-colors ${
                showAdvancedFilters || activeAdvancedFilterCount > 0
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters
              {activeAdvancedFilterCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[11px] bg-[var(--bg-card)] text-[var(--text-primary)] font-semibold">
                  {activeAdvancedFilterCount}
                </span>
              )}
            </button>

            {hasAnyFilter && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear Filters
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                setDensity((prev) => (prev === 'comfortable' ? 'compact' : 'comfortable'))
              }
              title="Toggle table row density"
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              {density === 'comfortable' ? 'Comfortable' : 'Compact'}
            </button>

            <div className="inline-flex items-center rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[13px] font-medium transition-colors ${
                  viewMode === 'list'
                    ? 'bg-slate-900 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <ListIcon className="w-3.5 h-3.5" />
                List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[13px] font-medium transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-slate-900 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Grid
              </button>
            </div>
          </div>
        </div>

        {/* Quick Status Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { value: 'ALL', label: 'All Plans' },
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INACTIVE', label: 'Inactive' },
            { value: 'NEEDS_CONFIGURATION', label: 'Needs Configuration' },
            { value: 'ARCHIVED', label: 'Archived' },
          ].map((pill) => {
            const active = statusFilter === pill.value;
            return (
              <button
                key={pill.value}
                type="button"
                onClick={() => {
                  setStatusFilter(pill.value);
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-full text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Advanced Filters Panel */}
        {showAdvancedFilters && (
          <div className="pt-3 border-t border-[var(--border-primary)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Plan Type
              </label>
              <select
                value={planTypeFilter}
                onChange={(e) => {
                  setPlanTypeFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
              >
                <option value="ALL">All Types</option>
                {PLAN_TYPE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Category
              </label>
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
              >
                <option value="ALL">All Categories</option>
                {CATEGORY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Billing Frequency
              </label>
              <select
                value={billingFilter}
                onChange={(e) => {
                  setBillingFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
              >
                <option value="ALL">All Frequencies</option>
                {BILLING_FREQUENCY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Access Type
              </label>
              <select
                value={accessTypeFilter}
                onChange={(e) => {
                  setAccessTypeFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
              >
                <option value="ALL">All Access Types</option>
                {ACCESS_TYPE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Duration (Days)
              </label>
              <input
                type="number"
                min="1"
                value={durationFilter === 'ALL' ? '' : durationFilter}
                onChange={(e) => {
                  setDurationFilter(e.target.value ? e.target.value : 'ALL');
                  setPage(1);
                }}
                placeholder="e.g. 30, 90, 365"
                className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Min Price (₹)
              </label>
              <input
                type="number"
                min="0"
                value={minPriceFilter}
                onChange={(e) => {
                  setMinPriceFilter(e.target.value);
                  setPage(1);
                }}
                placeholder="0"
                className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Max Price (₹)
              </label>
              <input
                type="number"
                min="0"
                value={maxPriceFilter}
                onChange={(e) => {
                  setMaxPriceFilter(e.target.value);
                  setPage(1);
                }}
                placeholder="50000"
                className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Benefit Keyword
              </label>
              <input
                type="text"
                value={benefitFilter}
                onChange={(e) => {
                  setBenefitFilter(e.target.value);
                  setPage(1);
                }}
                placeholder="e.g. Sauna, Trainer"
                className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Main Content */}
      {error && (
        <div className="m-5 p-4 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[14px] text-red-800">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => fetchPlans()}
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-red-200 text-[13px] font-medium text-red-700 hover:bg-red-50"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-6 space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-14 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
          ))}
        </div>
      ) : plans.length === 0 ? (
        <div className="py-16 px-6 text-center">
          <div className="mx-auto w-12 h-12 rounded-full bg-[var(--bg-elevated)] flex items-center justify-center text-slate-400 mb-3">
            <Tag className="w-6 h-6" />
          </div>
          <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
            {hasAnyFilter ? 'No matching membership plans' : 'No membership plans yet'}
          </h3>
          <p className="mt-1 text-[14px] text-[var(--text-muted)] max-w-md mx-auto">
            {hasAnyFilter
              ? 'Try adjusting your search or filter criteria to see more plans.'
              : 'Create your first membership plan to configure durations, pricing, and branch availability.'}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2.5">
            {hasAnyFilter ? (
              <button
                type="button"
                onClick={handleClearFilters}
                className="px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[14px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Clear Filters
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#b82518] text-white text-[14px] font-semibold"
              >
                <Plus className="w-4 h-4" />
                Add Plan
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {plans.map((plan) => (
            <div
              key={plan._id}
              className="flex flex-col justify-between bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl p-5 hover:border-[var(--border-primary)] transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenDetails(plan._id)}
                        className="text-[16px] font-semibold text-[var(--text-primary)] hover:text-[#D62E1F] text-left"
                      >
                        {plan.name}
                      </button>
                      {plan.code && (
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[12px] font-medium">
                          {plan.code}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[13px] text-[var(--text-muted)]">
                      {plan.category || 'Standard'} • {getDurationDisplay(plan)}
                    </div>
                  </div>
                  {renderActionMenu(plan)}
                </div>

                <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                  {renderPriceCell(plan)}
                  {renderStatusBadge(plan)}
                </div>

                {Array.isArray(plan.benefits) && plan.benefits.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {plan.benefits.slice(0, 3).map((b) => (
                      <span
                        key={b}
                        className="px-2 py-0.5 rounded-md bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[12px] text-[var(--text-secondary)]"
                      >
                        {b}
                      </span>
                    ))}
                    {plan.benefits.length > 3 && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--bg-secondary)] text-[12px] text-[var(--text-muted)]">
                        +{plan.benefits.length - 3} more
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[13px]">
                <button
                  type="button"
                  onClick={() => handleViewMembers(plan)}
                  className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[#D62E1F]"
                >
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  {plan.activeMembersCount ?? 0} active{' '}
                  {(plan.activeMembersCount ?? 0) === 1 ? 'member' : 'members'}
                </button>
                <span className="text-[var(--text-muted)] truncate max-w-[160px]">
                  {getBranchNamesSummary(plan, branches)}
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : isDesktop ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] sticky top-0 z-10">
                <tr>
                  <th className="py-3 px-4 text-[11px] font-medium text-[var(--text-muted)]">
                    <button
                      type="button"
                      onClick={() => handleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      Plan Name
                      <ArrowUpDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-[11px] font-medium text-[var(--text-muted)]">
                    <button
                      type="button"
                      onClick={() => handleSort('durationDays')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      Duration
                      <ArrowUpDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-[11px] font-medium text-[var(--text-muted)]">
                    <button
                      type="button"
                      onClick={() => handleSort('price')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      Price
                      <ArrowUpDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-[11px] font-medium text-[var(--text-muted)]">
                    Active Members
                  </th>
                  <th className="py-3 px-4 text-[11px] font-medium text-[var(--text-muted)]">
                    Branch Availability
                  </th>
                  <th className="py-3 px-4 text-[11px] font-medium text-[var(--text-muted)]">
                    <button
                      type="button"
                      onClick={() => handleSort('status')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      Status
                      <ArrowUpDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right text-[11px] font-medium text-[var(--text-muted)]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {plans.map((plan) => (
                  <tr key={plan._id} className="hover:bg-[var(--bg-hover)] transition-colors">
                    <td className={cellPad}>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenDetails(plan._id)}
                          className="text-[15px] font-semibold text-[var(--text-primary)] hover:text-[#D62E1F] text-left"
                        >
                          {plan.name}
                        </button>
                        {plan.code && (
                          <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[12px] font-medium">
                            {plan.code}
                          </span>
                        )}
                      </div>
                      <div className="text-[13px] text-[var(--text-muted)] mt-0.5">
                        {plan.category || 'Standard'}
                        {plan.description ? ` • ${plan.description}` : ''}
                      </div>
                    </td>

                    <td className={`${cellPad} text-[14px] text-[var(--text-secondary)] whitespace-nowrap`}>
                      <div className="font-medium text-[var(--text-primary)]">{getDurationDisplay(plan)}</div>
                      <div className="text-[12px] text-[var(--text-muted)]">
                        {getAccessTypeLabel(plan.accessType)}
                      </div>
                    </td>

                    <td className={`${cellPad} whitespace-nowrap`}>{renderPriceCell(plan)}</td>

                    <td className={cellPad}>
                      <button
                        type="button"
                        onClick={() => handleViewMembers(plan)}
                        className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--text-primary)] hover:text-[#D62E1F] hover:underline"
                      >
                        <Users className="w-4 h-4 text-slate-400" />
                        <span>{plan.activeMembersCount ?? 0}</span>
                      </button>
                    </td>

                    <td className={`${cellPad} text-[14px] text-[var(--text-secondary)]`}>
                      <div className="inline-flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>{getBranchNamesSummary(plan, branches)}</span>
                      </div>
                    </td>

                    <td className={`${cellPad} whitespace-nowrap`}>{renderStatusBadge(plan)}</td>

                    <td className={`${cellPad} text-right whitespace-nowrap`}>
                      {renderActionMenu(plan)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      ) : (
          <div className="divide-y divide-[var(--border-secondary)]">
            {plans.map((plan) => (
              <div key={plan._id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenDetails(plan._id)}
                        className="text-[16px] font-semibold text-[var(--text-primary)] text-left"
                      >
                        {plan.name}
                      </button>
                      {plan.code && (
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[12px] font-medium">
                          {plan.code}
                        </span>
                      )}
                    </div>
                    <div className="text-[13px] text-[var(--text-muted)] mt-0.5">
                      {getDurationDisplay(plan)} • {plan.category || 'Standard'}
                    </div>
                  </div>
                  {renderActionMenu(plan)}
                </div>

                <div className="flex items-center justify-between gap-2">
                  {renderPriceCell(plan)}
                  {renderStatusBadge(plan)}
                </div>

                <div className="flex items-center justify-between text-[13px] text-[var(--text-secondary)] pt-1">
                  <button
                    type="button"
                    onClick={() => handleViewMembers(plan)}
                    className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] hover:text-[#D62E1F]"
                  >
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                    {plan.activeMembersCount ?? 0} active members
                  </button>
                  <span>{getBranchNamesSummary(plan, branches)}</span>
                </div>
              </div>
            ))}
          </div>
      )}

      {/* Pagination Footer */}
      {!loading && plans.length > 0 && (
        <div className="px-5 sm:px-6 py-3.5 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[var(--text-secondary)]">
          <div className="flex items-center gap-3">
            <span>
              Showing <strong className="text-[var(--text-primary)]">{startRow}</strong>–
              <strong className="text-[var(--text-primary)]">{endRow}</strong> of{' '}
              <strong className="text-[var(--text-primary)]">{totalCount}</strong> plans
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              aria-label="Rows per page"
              className="px-2 py-1 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[13px] text-[var(--text-secondary)]"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-secondary)] font-medium disabled:opacity-40 hover:bg-[var(--bg-hover)]"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>
            <span className="px-2 text-[var(--text-secondary)] font-medium">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-secondary)] font-medium disabled:opacity-40 hover:bg-[var(--bg-hover)]"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Add / Edit Plan Modal */}
      {formModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-[var(--bg-card)] rounded-lg border border-[var(--border-primary)] shadow-lg w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-primary)] flex items-center justify-between">
              <div>
                <h2 className="text-[19px] font-semibold text-[var(--text-primary)]">
                  {editingPlan ? 'Edit Membership Plan' : 'Create Membership Plan'}
                </h2>
                <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
                  Configure plan duration, pricing, branch availability, and member benefits.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePlan} className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {editingPlan && (
                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 flex items-start gap-2.5 text-[13px] text-blue-900">
                  <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <span>
                    Changes apply to new memberships and renewals only. Existing active member plans,
                    prices, expiry dates, and historical invoices remain unchanged.
                  </span>
                </div>
              )}

              {formError && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-[13px] text-red-800">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Section 1: Basic Information */}
              <section className="space-y-3">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)] border-b border-slate-100 pb-2">
                  Basic Information
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                      Plan Name <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formState.name}
                      onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                      placeholder="e.g. Quarterly Strength Pass"
                      className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 focus:border-[#D62E1F]"
                    />
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                      Plan Code <span className="text-slate-400 font-normal">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={formState.code}
                      onChange={(e) => setFormState({ ...formState, code: e.target.value })}
                      placeholder="e.g. QTR-STR"
                      className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 focus:border-[#D62E1F]"
                    />
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                      Category
                    </label>
                    <select
                      value={formState.category}
                      onChange={(e) => setFormState({ ...formState, category: e.target.value })}
                      className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)] bg-[var(--bg-card)]"
                    >
                      {CATEGORY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                      Description
                    </label>
                    <input
                      type="text"
                      value={formState.description}
                      onChange={(e) => setFormState({ ...formState, description: e.target.value })}
                      placeholder="Short summary for staff & members"
                      className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                    />
                  </div>
                </div>
              </section>

              {/* Section 2: Duration & Billing */}
              <section className="space-y-3">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)] border-b border-slate-100 pb-2">
                  Duration & Billing
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                      Plan Type
                    </label>
                    <select
                      value={formState.planType}
                      onChange={(e) => handleFormPlanTypeChange(e.target.value)}
                      className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)] bg-[var(--bg-card)]"
                    >
                      {PLAN_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                      Duration (Days) <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={formState.durationDays}
                      onChange={(e) =>
                        setFormState({ ...formState, durationDays: e.target.value })
                      }
                      className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                    />
                  </div>

                  {formState.planType === 'SESSION' ? (
                    <div>
                      <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                        Sessions Included <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={formState.sessionCount}
                        onChange={(e) =>
                          setFormState({ ...formState, sessionCount: e.target.value })
                        }
                        placeholder="e.g. 12"
                        className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                        Billing Frequency
                      </label>
                      <select
                        value={formState.billingFrequency}
                        onChange={(e) =>
                          setFormState({ ...formState, billingFrequency: e.target.value })
                        }
                        className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)] bg-[var(--bg-card)]"
                      >
                        {BILLING_FREQUENCY_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </section>

              {/* Section 3: Pricing */}
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">Pricing</h3>
                  <label className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.isFree}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          isFree: e.target.checked,
                          price: e.target.checked ? '0' : '',
                        })
                      }
                      className="rounded border-[var(--border-primary)] text-[#D62E1F] focus:ring-[#D62E1F]"
                    />
                    This is a Free Plan (₹0)
                  </label>
                </div>

                {!formState.isFree && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                        Common Price (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={formState.price}
                        onChange={(e) => setFormState({ ...formState, price: e.target.value })}
                        placeholder="e.g. 2500"
                        className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                        Tax Rate (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={formState.taxRatePercent}
                        onChange={(e) =>
                          setFormState({ ...formState, taxRatePercent: e.target.value })
                        }
                        className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                )}
              </section>

              {/* Section 4: Branch Availability & Branch-Specific Pricing */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                    Branch-Specific Pricing & Availability
                  </h3>
                  {!formState.isFree && branches.length > 0 && (
                    <button
                      type="button"
                      onClick={handleApplyCommonPriceToSelected}
                      className="text-[13px] font-medium text-[#D62E1F] hover:underline"
                    >
                      Apply Common Price to Selected Branches
                    </button>
                  )}
                </div>

                <label className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.allBranches}
                    onChange={(e) =>
                      setFormState({ ...formState, allBranches: e.target.checked })
                    }
                    className="rounded border-[var(--border-primary)] text-[#D62E1F] focus:ring-[#D62E1F]"
                  />
                  Available across all branches
                </label>

                {branches.length > 0 && (
                  <div className="border border-[var(--border-primary)] rounded-xl divide-y divide-[var(--border-secondary)]">
                    {branches.map((branch) => {
                      const bId = String(branch._id);
                      const isSelected =
                        formState.allBranches || formState.selectedBranchIds.includes(bId);
                      const branchEntry = formState.branchPrices[bId] || {
                        price: '',
                        isActive: true,
                      };
                      return (
                        <div
                          key={bId}
                          className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <label className="inline-flex items-center gap-2.5 text-[14px] font-medium text-[var(--text-primary)]">
                            <input
                              type="checkbox"
                              disabled={formState.allBranches}
                              checked={isSelected}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setFormState((prev) => ({
                                  ...prev,
                                  selectedBranchIds: checked
                                    ? [...prev.selectedBranchIds, bId]
                                    : prev.selectedBranchIds.filter((id) => id !== bId),
                                }));
                              }}
                              className="rounded border-[var(--border-primary)] text-[#D62E1F] focus:ring-[#D62E1F]"
                            />
                            <span>{branch.city || branch.name}</span>
                          </label>

                          {!formState.isFree && isSelected && (
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] text-[var(--text-muted)]">₹</span>
                              <input
                                type="number"
                                min="0"
                                placeholder={formState.price || 'Branch price'}
                                value={branchEntry.price}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setFormState((prev) => ({
                                    ...prev,
                                    branchPrices: {
                                      ...prev.branchPrices,
                                      [bId]: { ...branchEntry, price: val },
                                    },
                                  }));
                                }}
                                className="w-32 px-2.5 py-1.5 border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Section 5: Membership Benefits */}
              <section className="space-y-3">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)] border-b border-slate-100 pb-2">
                  Membership Benefits
                </h3>
                <div className="flex flex-wrap gap-2">
                  {DEFAULT_BENEFITS.map((benefit) => {
                    const selected = formState.benefits.includes(benefit);
                    return (
                      <button
                        key={benefit}
                        type="button"
                        onClick={() => handleToggleBenefit(benefit)}
                        className={`px-3 py-1.5 rounded-full text-[13px] font-medium border transition-colors ${
                          selected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {benefit}
                      </button>
                    );
                  })}
                  {formState.benefits
                    .filter((b) => !DEFAULT_BENEFITS.includes(b))
                    .map((custom) => (
                      <button
                        key={custom}
                        type="button"
                        onClick={() => handleToggleBenefit(custom)}
                        className="px-3 py-1.5 rounded-full text-[13px] font-medium border bg-slate-900 text-white border-slate-900"
                      >
                        {custom} ×
                      </button>
                    ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={formState.customBenefit}
                    onChange={(e) =>
                      setFormState({ ...formState, customBenefit: e.target.value })
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomBenefit();
                      }
                    }}
                    placeholder="Add custom benefit..."
                    className="flex-1 px-3 py-2 border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomBenefit}
                    className="px-3.5 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  >
                    Add
                  </button>
                </div>
              </section>

              {/* Section 6: Access & Additional Settings */}
              <section className="space-y-3">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)] border-b border-slate-100 pb-2">
                  Access Configuration & Additional Settings
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                      Access Type
                    </label>
                    <select
                      value={formState.accessType}
                      onChange={(e) => setFormState({ ...formState, accessType: e.target.value })}
                      className="w-full px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)] bg-[var(--bg-card)]"
                    >
                      {ACCESS_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <label className="inline-flex items-center gap-2.5 text-[14px] text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.biometricAccessEligible}
                      onChange={(e) =>
                        setFormState({ ...formState, biometricAccessEligible: e.target.checked })
                      }
                      className="rounded border-[var(--border-primary)] text-[#D62E1F]"
                    />
                    Biometric Access Eligible
                  </label>
                  <label className="inline-flex items-center gap-2.5 text-[14px] text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.renewalEligible}
                      onChange={(e) =>
                        setFormState({ ...formState, renewalEligible: e.target.checked })
                      }
                      className="rounded border-[var(--border-primary)] text-[#D62E1F]"
                    />
                    Renewal Eligible
                  </label>
                  <label className="inline-flex items-center gap-2.5 text-[14px] text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.visibleToMembers}
                      onChange={(e) =>
                        setFormState({ ...formState, visibleToMembers: e.target.checked })
                      }
                      className="rounded border-[var(--border-primary)] text-[#D62E1F]"
                    />
                    Visible to Members
                  </label>
                  <label className="inline-flex items-center gap-2.5 text-[14px] text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.isActive}
                      onChange={(e) =>
                        setFormState({ ...formState, isActive: e.target.checked })
                      }
                      className="rounded border-[var(--border-primary)] text-[#D62E1F]"
                    />
                    Active for New Enrollments
                  </label>
                </div>
              </section>

              {/* Fixed Bottom Footer */}
              <div className="sticky bottom-0 -mx-6 -mb-5 px-6 py-4 bg-[var(--bg-card)] border-t border-[var(--border-primary)] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[14px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingForm}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#b82518] text-white text-[14px] font-semibold disabled:opacity-60"
                >
                  {submittingForm && <RefreshCw className="w-4 h-4 animate-spin" />}
                  {editingPlan ? 'Save Changes' : 'Create Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Configure Branch Pricing Modal */}
      {pricingModalPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-[var(--bg-card)] rounded-lg border border-[var(--border-primary)] shadow-lg w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-primary)] flex items-center justify-between">
              <div>
                <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
                  Configure Branch Pricing
                </h2>
                <p className="text-[13px] text-[var(--text-muted)] mt-0.5">{pricingModalPlan.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setPricingModalPlan(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveBranchPricing}
              className="flex-1 overflow-y-auto px-6 py-5 space-y-5"
            >
              <label className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={pricingIsFree}
                  onChange={(e) => setPricingIsFree(e.target.checked)}
                  className="rounded border-[var(--border-primary)] text-[#D62E1F]"
                />
                This is a Free Plan (₹0)
              </label>

              {!pricingIsFree && (
                <>
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1">
                      Common Price (₹)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        value={pricingCommonPrice}
                        onChange={(e) => setPricingCommonPrice(e.target.value)}
                        placeholder="e.g. 2500"
                        className="flex-1 px-3.5 py-2 border border-[var(--border-primary)] rounded-lg text-[14px] text-[var(--text-primary)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!pricingCommonPrice) return;
                          setPricingBranchMap((prev) => {
                            const next = { ...prev };
                            Object.keys(next).forEach((k) => {
                              next[k] = { ...next[k], price: pricingCommonPrice };
                            });
                            return next;
                          });
                        }}
                        className="px-3 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      >
                        Apply to all
                      </button>
                    </div>
                  </div>

                  {branches.length > 0 && (
                    <div className="border border-[var(--border-primary)] rounded-xl divide-y divide-[var(--border-secondary)]">
                      {branches.map((b) => {
                        const row = pricingBranchMap[b._id] || { price: '', isActive: true };
                        return (
                          <div
                            key={b._id}
                            className="px-4 py-2.5 flex items-center justify-between gap-3"
                          >
                            <span className="text-[14px] font-medium text-[var(--text-primary)]">{b.city || b.name}</span>
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] text-[var(--text-muted)]">₹</span>
                              <input
                                type="number"
                                min="0"
                                placeholder={pricingCommonPrice || '0'}
                                value={row.price}
                                onChange={(e) =>
                                  setPricingBranchMap((prev) => ({
                                    ...prev,
                                    [b._id]: { ...row, price: e.target.value },
                                  }))
                                }
                                className="w-32 px-2.5 py-1.5 border border-[var(--border-primary)] rounded-lg text-[13px] text-[var(--text-primary)]"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setPricingModalPlan(null)}
                  className="px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[14px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPricing}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#b82518] text-white text-[14px] font-semibold disabled:opacity-60"
                >
                  {savingPricing && <RefreshCw className="w-4 h-4 animate-spin" />}
                  Save Pricing
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Plan Details Slide-Over Drawer */}
      {detailsPlanId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="bg-[var(--bg-card)] w-full max-w-lg h-full shadow-lg border-l border-[var(--border-primary)] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-primary)] flex items-center justify-between">
              <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">Plan Details</h2>
              <button
                type="button"
                onClick={() => {
                  setDetailsPlanId(null);
                  setDetailsData(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {detailsLoading || !detailsData?.plan ? (
                <div className="space-y-4">
                  <div className="h-8 w-2/3 bg-[var(--bg-elevated)] rounded animate-pulse" />
                  <div className="h-24 bg-[var(--bg-elevated)] rounded-xl animate-pulse" />
                  <div className="h-32 bg-[var(--bg-elevated)] rounded-xl animate-pulse" />
                </div>
              ) : (
                <>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[22px] font-bold text-[var(--text-primary)]">
                        {detailsData.plan.name}
                      </h3>
                      {detailsData.plan.code && (
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[12px] font-medium">
                          {detailsData.plan.code}
                        </span>
                      )}
                      {renderStatusBadge(detailsData.plan)}
                    </div>
                    <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
                      {detailsData.plan.category || 'Standard'} •{' '}
                      {getDurationDisplay(detailsData.plan)}
                    </p>
                    {detailsData.plan.description && (
                      <p className="mt-2 text-[14px] text-[var(--text-secondary)]">
                        {detailsData.plan.description}
                      </p>
                    )}
                  </div>

                  {/* Usage & Revenue Stats */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                      <div className="text-[12px] font-medium text-[var(--text-muted)]">Active Members</div>
                      <div className="mt-1 text-[22px] font-semibold text-[var(--text-primary)]">
                        {detailsData.activeMembershipsCount ?? 0}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                      <div className="text-[12px] font-medium text-[var(--text-muted)]">
                        Historical Memberships
                      </div>
                      <div className="mt-1 text-[22px] font-semibold text-[var(--text-primary)]">
                        {detailsData.totalMembershipsCount ?? 0}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                      <div className="text-[12px] font-medium text-[var(--text-muted)]">Recorded Revenue</div>
                      <div className="mt-1 text-[22px] font-semibold text-[var(--text-primary)]">
                        {formatCurrency(detailsData.revenueTotal || 0)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                      <div className="text-[12px] font-medium text-[var(--text-muted)]">
                        Expiring in 7 Days
                      </div>
                      <div className="mt-1 text-[22px] font-semibold text-[var(--text-primary)]">
                        {detailsData.upcomingExpirationsCount ?? 0}
                      </div>
                    </div>
                  </div>

                  {/* Pricing Overview */}
                  <div className="space-y-2">
                    <h4 className="text-[14px] font-semibold text-[var(--text-primary)]">Pricing Overview</h4>
                    <div className="p-4 rounded-xl border border-[var(--border-primary)] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] text-[var(--text-muted)]">Base Price</span>
                        {renderPriceCell(detailsData.plan)}
                      </div>
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="text-[var(--text-muted)]">Tax Rate</span>
                        <span className="font-medium text-[var(--text-primary)]">
                          {detailsData.plan.taxRatePercent || 0}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="text-[var(--text-muted)]">Branch Coverage</span>
                        <span className="font-medium text-[var(--text-primary)]">
                          {getBranchNamesSummary(detailsData.plan, branches)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Access & Benefits */}
                  <div className="space-y-2">
                    <h4 className="text-[14px] font-semibold text-[var(--text-primary)]">
                      Benefits & Access Rules
                    </h4>
                    <div className="p-4 rounded-xl border border-[var(--border-primary)] space-y-3 text-[13px]">
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--text-muted)]">Access Type</span>
                        <span className="font-medium text-[var(--text-primary)]">
                          {getAccessTypeLabel(detailsData.plan.accessType)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--text-muted)]">Biometric Access</span>
                        <span className="font-medium text-[var(--text-primary)]">
                          {detailsData.plan.biometricAccessEligible !== false ? 'Eligible' : 'No'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--text-muted)]">Last Updated</span>
                        <span className="font-medium text-[var(--text-primary)]">
                          {formatDate(detailsData.plan.updatedAt)}
                        </span>
                      </div>
                      {Array.isArray(detailsData.plan.benefits) &&
                        detailsData.plan.benefits.length > 0 && (
                          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                            {detailsData.plan.benefits.map((b) => (
                              <span
                                key={b}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[12px] font-medium"
                              >
                                <Sparkles className="w-3 h-3 text-[var(--text-muted)]" />
                                {b}
                              </span>
                            ))}
                          </div>
                        )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {detailsData?.plan && (
              <div className="px-6 py-4 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleViewMembers(detailsData.plan)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  <Users className="w-4 h-4" />
                  View Members
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailsData.plan;
                      setDetailsPlanId(null);
                      handleOpenPricingModal(target);
                    }}
                    className="px-3.5 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  >
                    Configure Pricing
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailsData.plan;
                      setDetailsPlanId(null);
                      handleOpenEditModal(target);
                    }}
                    className="px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#b82518] text-white text-[13px] font-semibold"
                  >
                    Edit Plan
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Safe Delete / Archive Preview Modal */}
      {deleteTargetPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-[var(--bg-card)] rounded-lg border border-[var(--border-primary)] shadow-lg w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-primary)] flex items-center justify-between">
              <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
                {deletePreview?.canHardDelete === false ? 'Archive Membership Plan' : 'Delete Membership Plan'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setDeleteTargetPlan(null);
                  setDeletePreview(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-[14px] text-[var(--text-secondary)]">
              {deletePreviewLoading ? (
                <div className="h-24 bg-[var(--bg-elevated)] rounded-xl animate-pulse" />
              ) : deletePreview ? (
                <>
                  <p>
                    Inspecting dependencies for{' '}
                    <strong className="text-[var(--text-primary)]">{deleteTargetPlan.name}</strong>:
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                      <div className="text-[11px] font-medium text-[var(--text-muted)]">Active Members</div>
                      <div className="text-[18px] font-semibold text-[var(--text-primary)]">
                        {deletePreview.activeMembershipsCount}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                      <div className="text-[11px] font-medium text-[var(--text-muted)]">Memberships</div>
                      <div className="text-[18px] font-semibold text-[var(--text-primary)]">
                        {deletePreview.totalMembershipsCount}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
                      <div className="text-[11px] font-medium text-[var(--text-muted)]">Payments</div>
                      <div className="text-[18px] font-semibold text-[var(--text-primary)]">
                        {deletePreview.paymentsCount}
                      </div>
                    </div>
                  </div>

                  {deletePreview.canHardDelete ? (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-[13px] text-amber-900">
                      This plan has no linked memberships or payment records and can be safely
                      deleted.
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-[13px] text-blue-900">
                      This plan is referenced by existing memberships or payments and cannot be
                      permanently deleted. Archive it instead to hide it from new enrollments while
                      preserving all member history and financial records.
                    </div>
                  )}
                </>
              ) : null}
            </div>

            <div className="px-6 py-4 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setDeleteTargetPlan(null);
                  setDeletePreview(null);
                }}
                className="px-4 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] text-[14px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Cancel
              </button>
              {deletePreview?.canHardDelete ? (
                <button
                  type="button"
                  disabled={deletingPlan}
                  onClick={() => handleConfirmDeleteOrArchive(false)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[14px] font-semibold disabled:opacity-60"
                >
                  {deletingPlan && <RefreshCw className="w-4 h-4 animate-spin" />}
                  Delete Plan
                </button>
              ) : (
                <button
                  type="button"
                  disabled={deletingPlan || deletePreviewLoading}
                  onClick={() => handleConfirmDeleteOrArchive(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[14px] font-semibold disabled:opacity-60"
                >
                  {deletingPlan && <RefreshCw className="w-4 h-4 animate-spin" />}
                  Archive Plan
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
