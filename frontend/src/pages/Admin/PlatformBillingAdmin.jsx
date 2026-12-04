import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Building2,
  Check,
  Copy,
  Edit3,
  Eye,
  History,
  Layers,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import saasBillingService from '../../services/saasBillingService';
import platformService from '../../services/platformService';

const EMPTY_PLAN_FORM = {
  _id: null,
  code: '',
  name: '',
  displayLabel: '',
  description: '',
  monthly: 1499,
  quarterly: 3999,
  halfYearly: 7499,
  annual: 14999,
  currency: 'INR',
  setupFee: 0,
  discountMonthly: 0,
  discountQuarterly: 0,
  discountHalfYearly: 0,
  discountAnnual: 0,
  taxMode: 'PLATFORM_DEFAULT',
  customTaxRatePercent: 18,
  taxInclusive: false,
  trialDays: 14,
  maxBranches: 1,
  maxActiveClients: 250,
  maxTrainers: 5,
  maxEmployees: 10,
  maxAdmins: 3,
  maxBiometricDevices: 2,
  maxSmsPerMonth: 500,
  maxWhatsappPerMonth: 0,
  maxEmailsPerMonth: 1000,
  maxStorageMb: 1024,
  maxIntegrations: 2,
  status: 'PUBLISHED',
  isPublic: true,
  isRecommended: false,
  isCustom: false,
  subscriberPolicy: 'GRANDFATHER_EXISTING',
  sortOrder: 1,
  changeSummary: '',
  enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT'],
};

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;
const formatLimit = (val) => (Number(val) < 0 ? 'Unlimited' : Number(val || 0).toLocaleString('en-IN'));
const formatDate = (val) =>
  val ? new Date(val).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

function PlanStatusBadge({ status }) {
  const s = String(status || 'DRAFT').toUpperCase();
  const label =
    s === 'PUBLISHED' ? 'Active' : s === 'INACTIVE' ? 'Inactive' : s === 'ARCHIVED' ? 'Archived' : 'Draft';
  const cls =
    s === 'PUBLISHED'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : s === 'INACTIVE' || s === 'ARCHIVED'
      ? 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
      : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${cls}`}>
      {label}
    </span>
  );
}

function PlansSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-24 rounded-2xl border border-[#202027] bg-[#16161A]" />
        ))}
      </div>
      <div className="h-64 rounded-2xl border border-[#202027] bg-[#16161A]" />
    </div>
  );
}

export default function PlatformBillingAdmin() {
  const [analytics, setAnalytics] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [plans, setPlans] = useState([]);
  const [planSummary, setPlanSummary] = useState(null);
  const [featureCatalog, setFeatureCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [toast, setToast] = useState(null);

  // Filters & Sorting
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [visibilityFilter, setVisibilityFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('DEFAULT');

  // Modals
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planForm, setPlanForm] = useState(EMPTY_PLAN_FORM);
  const [formError, setFormError] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [statusConfirm, setStatusConfirm] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [mutating, setMutating] = useState(false);
  const [versionsData, setVersionsData] = useState(null);
  const [impactPreview, setImpactPreview] = useState(null);
  const [showLandingPreview, setShowLandingPreview] = useState(false);

  const showNotice = useCallback((type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [aRes, tRes, pRes, fRes] = await Promise.all([
        saasBillingService.getPlatformAnalytics(),
        saasBillingService.listPlatformTenants(),
        saasBillingService.listAllPlans(),
        platformService.getFeatureCatalog().catch(() => ({ features: [] })),
      ]);
      setAnalytics(aRes);
      setTenants(tRes.tenants || []);
      setPlans(pRes.plans || []);
      setPlanSummary(pRes.summary || null);
      setFeatureCatalog(fRes.features || []);
    } catch (err) {
      const msg = err.message || 'Unable to load subscription plans';
      setLoadError(msg);
      showNotice('error', msg);
    } finally {
      setLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredPlans = useMemo(() => {
    const q = String(search || '').trim().toLowerCase();
    const list = plans.filter((p) => {
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (visibilityFilter === 'PUBLIC' && p.isPublic === false) return false;
      if (visibilityFilter === 'PRIVATE' && p.isPublic !== false) return false;
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.code || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q) ||
        String(p._id || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortBy === 'NAME') {
      sorted.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    } else if (sortBy === 'PRICE') {
      sorted.sort((a, b) => Number(a.pricing?.monthly || 0) - Number(b.pricing?.monthly || 0));
    } else if (sortBy === 'USAGE') {
      sorted.sort(
        (a, b) => Number(b.usage?.activeSubscriptions || 0) - Number(a.usage?.activeSubscriptions || 0)
      );
    } else if (sortBy === 'UPDATED') {
      sorted.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
    } else {
      sorted.sort((a, b) => {
        const aPub = a.status === 'PUBLISHED' ? 0 : 1;
        const bPub = b.status === 'PUBLISHED' ? 0 : 1;
        if (aPub !== bPub) return aPub - bPub;
        return Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
      });
    }
    return sorted;
  }, [plans, search, statusFilter, visibilityFilter, sortBy]);

  const openCreatePlan = () => {
    setFormError('');
    setImpactPreview(null);
    setPlanForm({ ...EMPTY_PLAN_FORM });
    setShowPlanModal(true);
  };

  const openEditPlan = (p) => {
    setFormError('');
    setImpactPreview(null);
    setPlanForm({
      _id: p._id,
      code: p.code || '',
      name: p.name || '',
      displayLabel: p.displayLabel || '',
      description: p.description || '',
      monthly: p.pricing?.monthly ?? 0,
      quarterly: p.pricing?.quarterly ?? 0,
      halfYearly: p.pricing?.halfYearly ?? 0,
      annual: p.pricing?.annual ?? 0,
      currency: p.pricing?.currency || 'INR',
      setupFee: p.pricing?.setupFee ?? 0,
      discountMonthly: p.pricing?.discounts?.monthly ?? 0,
      discountQuarterly: p.pricing?.discounts?.quarterly ?? 0,
      discountHalfYearly: p.pricing?.discounts?.halfYearly ?? 0,
      discountAnnual: p.pricing?.discounts?.annual ?? 0,
      taxMode: p.pricing?.taxSettings?.taxMode || 'PLATFORM_DEFAULT',
      customTaxRatePercent: p.pricing?.taxSettings?.customTaxRatePercent ?? 18,
      taxInclusive: Boolean(p.pricing?.taxSettings?.taxInclusive),
      trialDays: p.trialDays ?? 14,
      maxBranches: p.limits?.maxBranches ?? 1,
      maxActiveClients: p.limits?.maxActiveClients ?? p.limits?.maxActiveMembers ?? 250,
      maxTrainers: p.limits?.maxTrainers ?? 5,
      maxEmployees: p.limits?.maxEmployees ?? 10,
      maxAdmins: p.limits?.maxAdmins ?? 3,
      maxBiometricDevices: p.limits?.maxBiometricDevices ?? 2,
      maxSmsPerMonth: p.limits?.maxSmsPerMonth ?? -1,
      maxWhatsappPerMonth: p.limits?.maxWhatsappPerMonth ?? -1,
      maxEmailsPerMonth: p.limits?.maxEmailsPerMonth ?? -1,
      maxStorageMb: p.limits?.maxStorageMb ?? 1024,
      maxIntegrations: p.limits?.maxIntegrations ?? 2,
      status: p.status || 'PUBLISHED',
      isPublic: p.isPublic !== false,
      isRecommended: Boolean(p.isRecommended),
      isCustom: Boolean(p.isCustom),
      subscriberPolicy: p.subscriberPolicy || 'GRANDFATHER_EXISTING',
      sortOrder: p.sortOrder ?? 1,
      changeSummary: '',
      enabledFeatures: Array.isArray(p.enabledFeatures) ? [...p.enabledFeatures] : [],
    });
    setShowPlanModal(true);
  };

  const handleDuplicatePlan = async (plan) => {
    setMutating(true);
    try {
      await saasBillingService.duplicatePlan(plan._id, {});
      showNotice('success', `Plan "${plan.name}" duplicated as a new draft.`);
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Unable to duplicate plan.');
    } finally {
      setMutating(false);
    }
  };

  const openVersionHistory = async (plan) => {
    try {
      const res = await saasBillingService.getPlanVersions(plan._id);
      setVersionsData({ plan, versions: res.versions || [], auditLogs: res.auditLogs || [] });
    } catch (err) {
      showNotice('error', err.message || 'Unable to load plan version history.');
    }
  };

  const openPlanDetails = async (planId) => {
    setDetailLoading(true);
    try {
      const res = await saasBillingService.getPlanDetails(planId);
      setDetailData(res);
    } catch (err) {
      showNotice('error', err.message || 'Failed to load plan details');
    } finally {
      setDetailLoading(false);
    }
  };

  const toggleFeature = (key) => {
    const featMeta = featureCatalog.find((x) => x.key === key);
    if (featMeta && featMeta.supportedByCode === false) return;

    setPlanForm((f) => {
      const current = new Set(f.enabledFeatures);
      if (current.has(key)) {
        current.delete(key);
        // Cascade-remove features that depend on `key`
        let changed = true;
        while (changed) {
          changed = false;
          for (const item of featureCatalog) {
            if (current.has(item.key) && (item.dependsOn || []).some((dep) => !current.has(dep))) {
              current.delete(item.key);
              changed = true;
            }
          }
        }
      } else {
        const addWithDeps = (k) => {
          if (current.has(k)) return;
          const def = featureCatalog.find((x) => x.key === k);
          if (def?.supportedByCode === false) return;
          current.add(k);
          for (const dep of def?.dependsOn || []) {
            addWithDeps(dep);
          }
        };
        addWithDeps(key);
      }
      return { ...f, enabledFeatures: Array.from(current) };
    });
  };

  const buildPlanPayload = () => ({
    code: planForm.code,
    name: planForm.name.trim(),
    displayLabel: planForm.displayLabel.trim(),
    description: planForm.description.trim(),
    pricing: {
      monthly: Number(planForm.monthly),
      quarterly: Number(planForm.quarterly),
      halfYearly: Number(planForm.halfYearly),
      annual: Number(planForm.annual),
      currency: planForm.currency || 'INR',
      setupFee: Number(planForm.setupFee || 0),
      discounts: {
        monthly: Number(planForm.discountMonthly || 0),
        quarterly: Number(planForm.discountQuarterly || 0),
        halfYearly: Number(planForm.discountHalfYearly || 0),
        annual: Number(planForm.discountAnnual || 0),
      },
      taxSettings: {
        taxMode: planForm.taxMode || 'PLATFORM_DEFAULT',
        customTaxRatePercent: Number(planForm.customTaxRatePercent || 0),
        taxInclusive: Boolean(planForm.taxInclusive),
      },
    },
    trialDays: Number(planForm.trialDays),
    limits: {
      maxBranches: Number(planForm.maxBranches),
      maxActiveMembers: Number(planForm.maxActiveClients),
      maxActiveClients: Number(planForm.maxActiveClients),
      maxTrainers: Number(planForm.maxTrainers),
      maxEmployees: Number(planForm.maxEmployees),
      maxAdmins: Number(planForm.maxAdmins),
      maxBiometricDevices: Number(planForm.maxBiometricDevices),
      maxSmsPerMonth: Number(planForm.maxSmsPerMonth),
      maxWhatsappPerMonth: Number(planForm.maxWhatsappPerMonth),
      maxEmailsPerMonth: Number(planForm.maxEmailsPerMonth),
      maxStorageMb: Number(planForm.maxStorageMb),
      maxIntegrations: Number(planForm.maxIntegrations),
    },
    enabledFeatures: planForm.enabledFeatures,
    status: planForm.status,
    isPublic: Boolean(planForm.isPublic),
    isRecommended: Boolean(planForm.isRecommended),
    isCustom: Boolean(planForm.isCustom),
    subscriberPolicy: planForm.subscriberPolicy || 'GRANDFATHER_EXISTING',
    sortOrder: Number(planForm.sortOrder || 0),
    changeSummary: planForm.changeSummary || '',
  });

  const handlePreviewImpact = async () => {
    if (!planForm._id) return;
    setFormError('');
    try {
      const res = await saasBillingService.previewPlanChanges(planForm._id, buildPlanPayload());
      setImpactPreview(res.preview);
    } catch (err) {
      setFormError(err.message || 'Unable to preview plan impact.');
    }
  };

  const handleSavePlan = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!planForm.name.trim()) {
      setFormError('Plan name is required.');
      return;
    }
    if (
      Number(planForm.monthly) < 0 ||
      Number(planForm.quarterly) < 0 ||
      Number(planForm.halfYearly) < 0 ||
      Number(planForm.annual) < 0
    ) {
      setFormError('Pricing values cannot be negative.');
      return;
    }
    if (Number(planForm.trialDays) < 0) {
      setFormError('Trial days cannot be negative.');
      return;
    }

    setSavingPlan(true);
    try {
      const payload = buildPlanPayload();

      if (planForm._id) {
        await saasBillingService.updatePlan(planForm._id, payload);
        showNotice('success', `Plan "${planForm.name}" updated successfully.`);
      } else {
        await saasBillingService.createPlan(payload);
        showNotice('success', `Plan "${planForm.name}" created successfully.`);
      }
      setShowPlanModal(false);
      loadAll();
    } catch (err) {
      setFormError(err.message || 'Unable to save plan. Please try again.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleConfirmPlanStatus = async () => {
    if (!statusConfirm) return;
    setMutating(true);
    try {
      await saasBillingService.updatePlanStatus(statusConfirm.plan._id, {
        status: statusConfirm.nextStatus,
        reason: `Status updated from Platform Plans (${statusConfirm.nextStatus})`,
      });
      showNotice(
        'success',
        `Plan "${statusConfirm.plan.name}" ${statusConfirm.nextStatus === 'PUBLISHED' ? 'activated' : 'deactivated'} successfully.`
      );
      setStatusConfirm(null);
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Unable to update plan status.');
    } finally {
      setMutating(false);
    }
  };

  const handleConfirmDeletePlan = async () => {
    if (!deleteConfirm) return;
    setMutating(true);
    try {
      await saasBillingService.deletePlan(deleteConfirm._id);
      showNotice('success', `Plan "${deleteConfirm.name}" deleted.`);
      setDeleteConfirm(null);
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Cannot delete plan.');
      setDeleteConfirm(null);
    } finally {
      setMutating(false);
    }
  };

  const handleSuspend = async (subId) => {
    try {
      await saasBillingService.suspendSubscription(subId, { reason: 'Suspended via Platform Admin' });
      showNotice('success', 'Tenant subscription suspended.');
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Failed to suspend');
    }
  };

  const handleReactivate = async (subId) => {
    try {
      await saasBillingService.reactivateSubscription(subId, { reason: 'Reactivated via Platform Admin' });
      showNotice('success', 'Tenant subscription reactivated.');
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Failed to reactivate');
    }
  };

  const handleExtendTrial = async (subId) => {
    try {
      await saasBillingService.extendTrial(subId, { extraDays: 7, reason: 'Platform admin 7-day extension' });
      showNotice('success', 'Trial extended by 7 days.');
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Failed to extend trial');
    }
  };

  const computedTotalPlans = planSummary?.totalPlans ?? plans.length;
  const computedActivePlans =
    planSummary?.activePlans ?? plans.filter((p) => p.status === 'PUBLISHED').length;
  const computedInactivePlans = computedTotalPlans - computedActivePlans;
  const computedMostUsed = planSummary?.mostUsedPlan;
  const computedActiveSubs =
    planSummary?.totalActiveSubscriptions ??
    plans.reduce((s, p) => s + Number(p.usage?.activeSubscriptions || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold uppercase tracking-wider text-white">
            Plans &amp; Subscriptions
          </h1>
          <p className="text-xs text-[#9CA0A8] mt-0.5">
            Create and manage SaaS subscription plans available across your platform.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowLandingPreview(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5" /> Preview Landing
          </button>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={openCreatePlan}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Add Plan
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
            toast.type === 'error'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Loading State */}
      {loading && plans.length === 0 && <PlansSkeleton />}

      {/* Error State */}
      {!loading && loadError && plans.length === 0 && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold uppercase text-rose-300">
              Unable to load subscription plans
            </h2>
            <p className="text-xs text-rose-200/80 mt-0.5">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Top Summary Cards */}
      {(!loading || plans.length > 0) && !loadError && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-[#F24B3D]" /> Total Plans
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-white">{computedTotalPlans}</div>
            </div>
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Active Plans
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-emerald-400">{computedActivePlans}</div>
            </div>
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8]">Inactive / Draft</span>
              <div className="mt-1 text-2xl font-bold font-mono text-[#C2C5CC]">{computedInactivePlans}</div>
            </div>
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-amber-400" /> Most Used Plan
              </span>
              <div className="mt-1 text-sm font-bold text-white truncate">
                {computedMostUsed?.count > 0 ? computedMostUsed.name : '—'}
              </div>
              <div className="text-[11px] text-[#9CA0A8]">
                {computedMostUsed?.count > 0 ? `${computedMostUsed.count} active tenants` : 'No subscriptions yet'}
              </div>
            </div>
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 col-span-2 md:col-span-1">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 text-emerald-400" /> Active Subscriptions
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-white">{computedActiveSubs}</div>
              {analytics && (
                <div className="text-[11px] text-emerald-400">MRR: {formatCurrency(analytics.mrr)}</div>
              )}
            </div>
          </div>

          {/* Search, Filters & Sort */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 rounded-2xl border border-[#2A2A32] bg-[#16161A] p-3.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-[#9CA0A8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by plan name, code, ID, description..."
                className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] pl-8 pr-8 py-2 text-xs text-white"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Reset search"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA0A8] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter plans by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="PUBLISHED">Active (Published)</option>
              <option value="INACTIVE">Inactive</option>
              <option value="DRAFT">Draft</option>
              <option value="ARCHIVED">Archived</option>
            </select>

            <select
              aria-label="Filter plans by visibility"
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value)}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Visibility</option>
              <option value="PUBLIC">Public (Landing Page)</option>
              <option value="PRIVATE">Internal / Private</option>
            </select>

            <select
              aria-label="Sort plans"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs text-white"
            >
              <option value="DEFAULT">Sort: Active First</option>
              <option value="NAME">Sort: Name</option>
              <option value="PRICE">Sort: Monthly Price</option>
              <option value="USAGE">Sort: Active Tenants</option>
              <option value="UPDATED">Sort: Updated Date</option>
            </select>
          </div>

          {/* Empty States */}
          {plans.length === 0 ? (
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-8 text-center space-y-3">
              <p className="text-sm font-bold text-white">No plans have been created yet.</p>
              <button
                type="button"
                onClick={openCreatePlan}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Create your first plan
              </button>
            </div>
          ) : filteredPlans.length === 0 ? (
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-8 text-center space-y-3">
              <p className="text-sm font-bold text-white">No plans found</p>
              <p className="text-xs text-[#9CA0A8]">No plans match your current search or filter criteria.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('ALL');
                  setVisibilityFilter('ALL');
                }}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-4 py-2 text-xs font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
              >
                Reset search
              </button>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                      <th className="py-2.5 pr-3">Plan</th>
                      <th className="py-2.5 pr-3">Pricing</th>
                      <th className="py-2.5 pr-3">Limits</th>
                      <th className="py-2.5 pr-3 text-right">Tenants</th>
                      <th className="py-2.5 pr-3">Updated</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPlans.map((p) => {
                      const annualMonthly =
                        Number(p.pricing?.annual || 0) > 0
                          ? Math.round(Number(p.pricing.annual) / 12)
                          : 0;
                      const refCount = Number(p.usage?.totalSubscriptions || 0);
                      return (
                        <tr key={p._id} className="border-b border-[#1E1E24] hover:bg-[#1E1E24] transition-colors">
                          <td className="py-3 pr-3">
                            <button
                              type="button"
                              onClick={() => openPlanDetails(p._id)}
                              className="text-left font-bold text-white hover:text-[#F24B3D] cursor-pointer"
                            >
                              {p.name}
                            </button>
                            <div className="font-mono text-[11px] text-[#9CA0A8]">
                              {p.code} • {p.isPublic ? 'Global Public' : 'Private'} • {p.trialDays ?? 0}d trial
                            </div>
                          </td>
                          <td className="py-3 pr-3">
                            <div className="font-mono font-bold text-emerald-400">
                              {formatCurrency(p.pricing?.monthly)}/mo
                            </div>
                            <div className="text-[11px] text-[#9CA0A8]">
                              {formatCurrency(p.pricing?.quarterly)}/qtr • {formatCurrency(p.pricing?.annual)}/yr
                              {annualMonthly > 0 ? ` (${formatCurrency(annualMonthly)}/mo)` : ''}
                            </div>
                          </td>
                          <td className="py-3 pr-3 text-[#C2C5CC]">
                            {formatLimit(p.limits?.maxBranches)} branches •{' '}
                            {formatLimit(p.limits?.maxActiveMembers)} members •{' '}
                            {formatLimit(p.limits?.maxBiometricDevices)} devices
                          </td>
                          <td className="py-3 pr-3 text-right font-mono text-white">
                            {p.usage?.activeSubscriptions ?? 0}
                          </td>
                          <td className="py-3 pr-3 text-[#9CA0A8]">{formatDate(p.updatedAt)}</td>
                          <td className="py-3 pr-3">
                            <PlanStatusBadge status={p.status} />
                          </td>
                          <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => openPlanDetails(p._id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-white hover:border-[#F24B3D] cursor-pointer"
                            >
                              <Eye className="h-3 w-3" /> View
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditPlan(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicatePlan(p)}
                              disabled={mutating}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
                              title="Duplicate plan"
                            >
                              <Copy className="h-3 w-3" /> Copy
                            </button>
                            <button
                              type="button"
                              onClick={() => openVersionHistory(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
                              title="Version & audit history"
                            >
                              <History className="h-3 w-3" /> v{p.version || 1}
                            </button>
                            {p.status === 'PUBLISHED' ? (
                              <button
                                type="button"
                                onClick={() => setStatusConfirm({ plan: p, nextStatus: 'INACTIVE' })}
                                className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-400 cursor-pointer"
                              >
                                Deactivate
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setStatusConfirm({ plan: p, nextStatus: 'PUBLISHED' })}
                                className="rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[11px] text-emerald-400 cursor-pointer"
                              >
                                Activate
                              </button>
                            )}
                            {refCount === 0 && (
                              <button
                                type="button"
                                aria-label={`Delete ${p.name}`}
                                onClick={() => setDeleteConfirm(p)}
                                className="rounded-lg border border-rose-500/30 px-2 py-1 text-[11px] text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Tablet Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:hidden">
                {filteredPlans.map((p) => (
                  <div key={p._id} className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-white">{p.name}</div>
                        <div className="font-mono text-[11px] text-[#9CA0A8]">
                          {p.code} • {p.isPublic ? 'Global Public' : 'Private'}
                        </div>
                      </div>
                      <PlanStatusBadge status={p.status} />
                    </div>
                    <div className="font-mono text-base font-bold text-emerald-400">
                      {formatCurrency(p.pricing?.monthly)}/mo{' '}
                      <span className="text-[11px] text-[#9CA0A8]">• {formatCurrency(p.pricing?.annual)}/yr</span>
                    </div>
                    <div className="text-[#A5A5A5]">
                      {formatLimit(p.limits?.maxBranches)} branches • {formatLimit(p.limits?.maxActiveMembers)} members •{' '}
                      {p.usage?.activeSubscriptions ?? 0} active tenants
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openPlanDetails(p._id)}
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[11px] text-white cursor-pointer"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditPlan(p)}
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[11px] text-[#D0D0D0] cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setStatusConfirm({
                            plan: p,
                            nextStatus: p.status === 'PUBLISHED' ? 'INACTIVE' : 'PUBLISHED',
                          })
                        }
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[11px] text-[#F24B3D] cursor-pointer"
                      >
                        {p.status === 'PUBLISHED' ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {/* Plan Detail Modal */}
      {(detailData || detailLoading) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-[#2B2B2B] bg-[#16161A] p-6 space-y-5 text-xs my-8">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold uppercase text-white">
                {detailData?.plan?.name || 'Loading Plan Details...'}
              </h3>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                className="text-[#9CA0A8] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading && !detailData ? (
              <div className="h-32 rounded-xl bg-[#16161A] animate-pulse" />
            ) : (
              detailData && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3">
                      <div className="text-[11px] uppercase text-[#9CA0A8]">Total Subs</div>
                      <div className="text-lg font-bold font-mono text-white">
                        {detailData.usage?.totalSubscriptions ?? 0}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3">
                      <div className="text-[11px] uppercase text-[#9CA0A8]">Active</div>
                      <div className="text-lg font-bold font-mono text-emerald-400">
                        {detailData.usage?.activeSubscriptions ?? 0}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3">
                      <div className="text-[11px] uppercase text-[#9CA0A8]">Trialing</div>
                      <div className="text-lg font-bold font-mono text-amber-400">
                        {detailData.usage?.trialSubscriptions ?? 0}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3">
                      <div className="text-[11px] uppercase text-[#9CA0A8]">Expired/Cancelled</div>
                      <div className="text-lg font-bold font-mono text-[#9CA0A8]">
                        {detailData.usage?.expiredOrCancelled ?? 0}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-2">
                    <div className="font-bold text-white uppercase text-[11px]">Enabled Features</div>
                    <div className="flex flex-wrap gap-1.5">
                      {(detailData.plan?.enabledFeatures || []).length === 0 ? (
                        <span className="text-[#9CA0A8]">Core capabilities only</span>
                      ) : (
                        detailData.plan.enabledFeatures.map((fk) => (
                          <span
                            key={fk}
                            className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-mono text-emerald-300"
                          >
                            {fk}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-2">
                    <div className="font-bold text-white uppercase text-[11px]">
                      Tenant Usage ({detailData.tenants?.length || 0})
                    </div>
                    {(detailData.tenants || []).length === 0 ? (
                      <p className="text-[#9CA0A8]">No tenants are currently subscribed to this plan.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        {detailData.tenants.map((tu) => (
                          <div
                            key={tu.subscriptionId}
                            className="flex items-center justify-between border-b border-[#202027] py-1.5"
                          >
                            <div>
                              <span className="font-semibold text-white">{tu.tenantName}</span>
                              {tu.tenantCity && <span className="text-[#9CA0A8]"> • {tu.tenantCity}</span>}
                            </div>
                            <span className="font-mono text-[11px] text-emerald-400">
                              {tu.subscriptionStatus} ({tu.billingInterval})
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Plan Modal */}
      {showPlanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <form
            onSubmit={handleSavePlan}
            className="w-full max-w-3xl rounded-2xl border border-[#2B2B2B] bg-[#16161A] p-6 space-y-5 text-xs my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold uppercase text-white">
                {planForm._id ? `Edit Plan: ${planForm.name}` : 'Create SaaS Plan'}
              </h3>
              <button
                type="button"
                onClick={() => setShowPlanModal(false)}
                className="text-[#9CA0A8] hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-300">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[#9CA0A8] uppercase text-[11px] mb-1">Code</label>
                <input
                  required
                  disabled={Boolean(planForm._id)}
                  value={planForm.code}
                  onChange={(e) => setPlanForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[#9CA0A8] uppercase text-[11px] mb-1">Plan Name</label>
                <input
                  required
                  value={planForm.name}
                  onChange={(e) => setPlanForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-[#9CA0A8] uppercase text-[11px] mb-1">Display Label / Badge</label>
                <input
                  placeholder="e.g. Most Popular"
                  value={planForm.displayLabel}
                  onChange={(e) => setPlanForm((f) => ({ ...f, displayLabel: e.target.value }))}
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-[#9CA0A8] uppercase text-[11px] mb-1">Status</label>
                <select
                  value={planForm.status}
                  onChange={(e) => setPlanForm((f) => ({ ...f, status: e.target.value }))}
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white"
                >
                  <option value="PUBLISHED">PUBLISHED (Active)</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="INACTIVE">INACTIVE</option>
                  <option value="ARCHIVED">ARCHIVED</option>
                </select>
              </div>
            </div>

            <input
              placeholder="Description"
              value={planForm.description}
              onChange={(e) => setPlanForm((f) => ({ ...f, description: e.target.value }))}
              className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white"
            />

            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              {[
                ['monthly', 'Monthly'],
                ['quarterly', 'Quarterly'],
                ['halfYearly', 'Half-Yearly'],
                ['annual', 'Annual'],
                ['setupFee', 'Setup Fee'],
                ['trialDays', 'Trial Days'],
              ].map(([k, lbl]) => (
                <div key={k}>
                  <label className="block text-[#9CA0A8] uppercase text-[11px] mb-1">{lbl}</label>
                  <input
                    type="number"
                    min="0"
                    value={planForm[k]}
                    onChange={(e) => setPlanForm((f) => ({ ...f, [k]: e.target.value }))}
                    className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              {[
                ['discountMonthly', 'Mo Disc %'],
                ['discountQuarterly', 'Qtr Disc %'],
                ['discountHalfYearly', '6M Disc %'],
                ['discountAnnual', 'Yr Disc %'],
              ].map(([k, lbl]) => (
                <div key={k}>
                  <label className="block text-[#9CA0A8] uppercase text-[11px] mb-1">{lbl}</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={planForm[k]}
                    onChange={(e) => setPlanForm((f) => ({ ...f, [k]: e.target.value }))}
                    className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white"
                  />
                </div>
              ))}
              <div>
                <label className="block text-[#9CA0A8] uppercase text-[11px] mb-1">Tax Mode</label>
                <select
                  value={planForm.taxMode}
                  onChange={(e) => setPlanForm((f) => ({ ...f, taxMode: e.target.value }))}
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white"
                >
                  <option value="PLATFORM_DEFAULT">Platform GST</option>
                  <option value="EXEMPT">Tax Exempt</option>
                  <option value="CUSTOM_RATE">Custom %</option>
                </select>
              </div>
              <div>
                <label className="block text-[#9CA0A8] uppercase text-[11px] mb-1">Existing Policy</label>
                <select
                  value={planForm.subscriberPolicy}
                  onChange={(e) => setPlanForm((f) => ({ ...f, subscriberPolicy: e.target.value }))}
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white"
                >
                  <option value="GRANDFATHER_EXISTING">Grandfather</option>
                  <option value="APPLY_ON_RENEWAL">On Renewal</option>
                  <option value="APPLY_IMMEDIATELY">Immediate</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                ['maxBranches', 'Branches (-1=∞)'],
                ['maxActiveClients', 'Active Clients (-1=∞)'],
                ['maxTrainers', 'Trainers (-1=∞)'],
                ['maxEmployees', 'Employees (-1=∞)'],
                ['maxAdmins', 'Admins (-1=∞)'],
                ['maxBiometricDevices', 'Biometrics (-1=∞)'],
                ['maxSmsPerMonth', 'SMS/mo (-1=∞)'],
                ['maxWhatsappPerMonth', 'WhatsApp/mo (-1=∞)'],
                ['maxEmailsPerMonth', 'Emails/mo (-1=∞)'],
                ['maxStorageMb', 'Storage MB (-1=∞)'],
                ['maxIntegrations', 'Integrations (-1=∞)'],
                ['sortOrder', 'Display Order'],
              ].map(([k, lbl]) => (
                <div key={k}>
                  <label className="block text-[#9CA0A8] uppercase text-[11px] mb-1">{lbl}</label>
                  <input
                    type="number"
                    min={k === 'sortOrder' ? '0' : '-1'}
                    value={planForm[k]}
                    onChange={(e) => setPlanForm((f) => ({ ...f, [k]: e.target.value }))}
                    className="w-full rounded-xl border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-white"
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="block text-[#9CA0A8] uppercase text-[11px] mb-2">
                Feature Entitlement Matrix (dependencies auto-enforced)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {featureCatalog.map((feat) => {
                  const checked = planForm.enabledFeatures.includes(feat.key);
                  const unsupported = feat.supportedByCode === false;
                  return (
                    <button
                      key={feat.key}
                      type="button"
                      disabled={unsupported}
                      onClick={() => toggleFeature(feat.key)}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left ${
                        unsupported
                          ? 'border-[#2A2A32] bg-[#141417] text-[#6B7280] opacity-60 cursor-not-allowed'
                          : checked
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-white cursor-pointer'
                            : 'border-[#2A2A32] bg-[#191919] text-[#9CA0A8] cursor-pointer'
                      }`}
                    >
                      <div>
                        <div>{feat.displayName}</div>
                        <div className="text-[10px] text-[#9CA0A8]">
                          {feat.category}
                          {feat.dependsOn?.length ? ` • Requires ${feat.dependsOn.join(', ')}` : ''}
                          {unsupported ? ' • Not implemented in code' : ''}
                        </div>
                      </div>
                      {checked && <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {impactPreview && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-1 text-[11px] text-amber-200">
                <div className="font-bold uppercase">
                  Change Impact Preview (v{impactPreview.currentVersion} → v{impactPreview.nextVersion})
                </div>
                <div>
                  Affected active/trialing gyms: <strong>{impactPreview.affectedSubscribersCount}</strong> • Gyms exceeding new limits (preserved, no deletion):{' '}
                  <strong>{impactPreview.gymsExceedingNewLimitsCount}</strong>
                </div>
                {impactPreview.addedFeatures?.length > 0 && (
                  <div className="text-emerald-300">+ Added: {impactPreview.addedFeatures.join(', ')}</div>
                )}
                {impactPreview.removedFeatures?.length > 0 && (
                  <div className="text-rose-300">- Removed: {impactPreview.removedFeatures.join(', ')}</div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap gap-4">
                <label className="inline-flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={planForm.isPublic}
                    onChange={(e) => setPlanForm((f) => ({ ...f, isPublic: e.target.checked }))}
                  />
                  <span>Public Landing Page</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={planForm.isRecommended}
                    onChange={(e) => setPlanForm((f) => ({ ...f, isRecommended: e.target.checked }))}
                  />
                  <span>Recommended</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={planForm.isCustom}
                    onChange={(e) => setPlanForm((f) => ({ ...f, isCustom: e.target.checked }))}
                  />
                  <span>Custom Gym Plan</span>
                </label>
              </div>

              <div className="flex gap-2">
                {planForm._id && (
                  <button
                    type="button"
                    onClick={handlePreviewImpact}
                    className="rounded-xl border border-amber-500/40 px-3 py-2 text-xs text-amber-300 cursor-pointer"
                  >
                    Preview Impact
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPlanModal(false)}
                  className="rounded-xl border border-[#2A2A32] px-4 py-2 text-xs text-[#C2C5CC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPlan}
                  className="rounded-xl bg-[#D62E1F] px-5 py-2 text-xs font-bold uppercase text-white cursor-pointer disabled:opacity-50"
                >
                  {savingPlan ? 'Saving...' : 'Save Plan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Activate / Deactivate Confirmation Dialog */}
      {statusConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold uppercase text-white">
              {statusConfirm.nextStatus === 'PUBLISHED' ? 'Activate' : 'Deactivate'} {statusConfirm.plan.name}?
            </h3>
            <p className="text-[#9CA0A8]">
              {statusConfirm.nextStatus === 'PUBLISHED'
                ? 'Activating this plan makes it available for new tenant subscriptions.'
                : 'Existing subscriptions will not be deleted. The plan will no longer be available for new signups.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusConfirm(null)}
                className="rounded-xl border border-[#2A2A32] px-4 py-2 text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={handleConfirmPlanStatus}
                className="rounded-xl bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50"
              >
                {mutating ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Plan Confirmation Dialog */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold uppercase text-white">
              Delete {deleteConfirm.name}?
            </h3>
            <p className="text-[#9CA0A8]">
              This unused SaaS plan will be permanently removed. Plans referenced by tenant subscriptions cannot be deleted.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="rounded-xl border border-[#2A2A32] px-4 py-2 text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={handleConfirmDeletePlan}
                className="rounded-xl bg-rose-600 px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50"
              >
                {mutating ? 'Deleting...' : 'Delete Plan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tenants & Subscriptions Table */}
      <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
        <h3 className="text-sm font-bold uppercase text-white flex items-center gap-2">
          <Users className="h-4 w-4 text-[#F24B3D]" /> Gym Tenants &amp; Subscriptions
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8]">
                <th className="py-2">Gym Name</th>
                <th className="py-2">Plan</th>
                <th className="py-2">Status</th>
                <th className="py-2">Usage (Members/Branches)</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {tenants.map((t) => (
                <tr key={t._id} className="border-b border-[#1E1E24]">
                  <td className="py-2.5">
                    <div className="font-semibold text-white">{t.name}</div>
                    <div className="text-[11px] font-mono text-[#9CA0A8]">{t.slug}</div>
                  </td>
                  <td className="py-2.5">{t.subscription?.planId?.name || 'Legacy / Unassigned'}</td>
                  <td className="py-2.5 font-mono">{t.subscription?.status || t.status}</td>
                  <td className="py-2.5 font-mono">
                    {t.usage?.activeMembers || 0} / {t.usage?.branches || 0}
                  </td>
                  <td className="py-2.5 text-right space-x-2">
                    {t.subscription?._id && t.subscription?.status === 'TRIALING' && (
                      <button
                        type="button"
                        onClick={() => handleExtendTrial(t.subscription._id)}
                        className="rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-amber-300 cursor-pointer"
                      >
                        +7d Trial
                      </button>
                    )}
                    {t.subscription?._id && t.subscription?.status !== 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => handleSuspend(t.subscription._id)}
                        className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-400 cursor-pointer"
                      >
                        Suspend
                      </button>
                    )}
                    {t.subscription?._id && t.subscription?.status === 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => handleReactivate(t.subscription._id)}
                        className="rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[11px] text-emerald-400 cursor-pointer"
                      >
                        Reactivate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {/* Version History Modal */}
      {versionsData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-[#2B2B2B] bg-[#16161A] p-6 space-y-4 text-xs my-8">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold uppercase text-white">
                {versionsData.plan?.name} — Version &amp; Audit History
              </h3>
              <button type="button" onClick={() => setVersionsData(null)} className="text-[#9CA0A8] hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {(versionsData.versions || []).map((v) => (
                <div key={v._id} className="rounded-xl border border-[#2A2A32] bg-[#111114] p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">
                      v{v.version} • {v.name} ({v.status})
                    </span>
                    <span className="text-[#9CA0A8]">{formatDate(v.createdAt)}</span>
                  </div>
                  <div className="text-[#C2C5CC]">
                    Monthly: {formatCurrency(v.pricing?.monthly)} • Quarterly: {formatCurrency(v.pricing?.quarterly)} • Annual: {formatCurrency(v.pricing?.annual)}
                  </div>
                  <div className="text-[11px] text-[#9CA0A8]">
                    {v.enabledFeatures?.length || 0} features • Policy: {v.subscriberPolicy}
                    {v.changeSummary ? ` • ${v.changeSummary}` : ''}
                  </div>
                </div>
              ))}
              {(!versionsData.versions || versionsData.versions.length === 0) && (
                <p className="text-[#9CA0A8]">No historical versions recorded yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Landing Page Pricing Preview Modal */}
      {showLandingPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <div className="w-full max-w-4xl rounded-2xl border border-[#2B2B2B] bg-[#09090B] p-6 space-y-5 text-xs my-8">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold uppercase text-white">Landing Page Pricing Preview</h3>
                <p className="text-[#9CA0A8]">Shows only PUBLISHED + Public plans in display order.</p>
              </div>
              <button type="button" onClick={() => setShowLandingPreview(false)} className="text-[#9CA0A8] hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {plans
                .filter((p) => p.status === 'PUBLISHED' && p.isPublic !== false)
                .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0))
                .map((p) => (
                  <div
                    key={p._id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      p.isRecommended ? 'border-[#F24B3D] bg-[#16161A]' : 'border-[#2A2A32] bg-[#111114]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-white">{p.name}</div>
                        <div className="text-[11px] text-[#9CA0A8]">{p.description}</div>
                      </div>
                      {(p.isRecommended || p.displayLabel) && (
                        <span className="rounded bg-[#D62E1F] px-2 py-0.5 text-[10px] font-bold text-white">
                          {p.displayLabel || 'Recommended'}
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-bold text-white font-mono">
                      {formatCurrency(p.pricing?.monthly)} <span className="text-[11px] font-normal text-[#9CA0A8]">/ mo</span>
                    </div>
                    <div className="text-[11px] text-[#C2C5CC]">
                      {p.enabledFeatures?.length || 0} entitled features • {formatLimit(p.limits?.maxActiveClients ?? p.limits?.maxActiveMembers)} clients
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
