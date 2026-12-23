import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Building2,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  History,
  MoreVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import saasBillingService from '../../services/saasBillingService';
import platformService from '../../services/platformService';
import PlatformPlanEditor from '../../components/Platform/PlatformPlanEditor';
import { PlatformMetricStrip } from '../../components/Platform/PlatformUI';
import PortalActionMenu from '../../components/Common/PortalActionMenu';

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;
const formatDate = (val) =>
  val ? new Date(val).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const formatDateTime = (val) =>
  val
    ? new Date(val).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

const pluralizeLimit = (val, singular, plural) => {
  const n = Number(val);
  if (n < 0) return `Unlimited ${plural}`;
  return `${n.toLocaleString('en-IN')} ${n === 1 ? singular : plural}`;
};

const suggestPlanCode = (name) =>
  String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

function PlanStatusText({ status }) {
  const s = String(status || 'DRAFT').toUpperCase();
  if (s === 'PUBLISHED') return <span className="font-semibold text-emerald-400">Published</span>;
  if (s === 'INACTIVE') return <span className="font-medium text-[var(--text-muted)]">Inactive</span>;
  if (s === 'ARCHIVED') return <span className="font-medium text-[var(--text-muted)]">Archived</span>;
  return <span className="font-semibold text-amber-400">Draft</span>;
}

function PlansSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading subscription plans">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-20 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)]" />
        ))}
      </div>
      <div className="h-72 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)]" />
    </div>
  );
}

import { CouponsManagerPanel } from '../../components/Platform/PlatformPhase2Panels.jsx';

export default function PlatformBillingAdmin({ activePath = '/platform/plans', onNavigate }) {
  const editorRoute = useMemo(() => {
    const clean = String(activePath || '').replace(/\/+$/, '');
    if (clean === '/platform/plans/new') return { mode: 'NEW', planId: null };
    const editMatch = clean.match(/^\/platform\/plans\/([a-f0-9]{24})\/edit$/i);
    if (editMatch) return { mode: 'EDIT', planId: editMatch[1] };
    return { mode: 'LIST', planId: null };
  }, [activePath]);

  const [plans, setPlans] = useState([]);
  const [featureCatalog, setFeatureCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [toast, setToast] = useState(null);

  // Filters & Sorting
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [visibilityFilter, setVisibilityFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('ORDER');

  // Contextual Menu & Modals
  const [openMenuPlanId, setOpenMenuPlanId] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [versionsData, setVersionsData] = useState(null);
  const [restoringVersion, setRestoringVersion] = useState(null);
  const [duplicateModal, setDuplicateModal] = useState(null);
  const [dupName, setDupName] = useState('');
  const [dupCode, setDupCode] = useState('');
  const [dupError, setDupError] = useState('');
  const [statusConfirm, setStatusConfirm] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [mutating, setMutating] = useState(false);
  const [showPricingPreview, setShowPricingPreview] = useState(false);
  const [previewPlanFilter, setPreviewPlanFilter] = useState(null);

  const showNotice = useCallback((type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [pRes, fRes] = await Promise.all([
        saasBillingService.listAllPlans(),
        platformService.getFeatureCatalog().catch(() => ({ features: [] })),
      ]);
      setPlans(pRes.plans || []);
      setFeatureCatalog(fRes.features || []);
    } catch (err) {
      const msg = err.message || 'Unable to load subscription plans.';
      setLoadError(msg);
      showNotice('error', msg);
    } finally {
      setLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Close row contextual menu when clicking outside
  useEffect(() => {
    if (!openMenuPlanId) return undefined;
    const onDocClick = () => setOpenMenuPlanId(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [openMenuPlanId]);

  const featureNameMap = useMemo(
    () => new Map(featureCatalog.map((f) => [f.key, f.displayName])),
    [featureCatalog]
  );

  const summary = useMemo(() => {
    const totalPlans = plans.length;
    const activePlans = plans.filter((p) => p.status === 'PUBLISHED').length;
    const draftOrInactive = plans.filter((p) => p.status !== 'PUBLISHED').length;
    const activeSubscriptions = plans.reduce(
      (sum, p) => sum + Number(p.usage?.activeSubscriptions || 0),
      0
    );
    return { totalPlans, activePlans, draftOrInactive, activeSubscriptions };
  }, [plans]);

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = plans.filter((p) => {
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (visibilityFilter === 'PUBLIC' && (p.isPublic === false || p.isCustom)) return false;
      if (visibilityFilter === 'PRIVATE' && (p.isPublic !== false || p.isCustom)) return false;
      if (visibilityFilter === 'CUSTOM' && !p.isCustom) return false;
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.displayLabel || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q) ||
        String(p.code || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortBy === 'NAME') {
      sorted.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    } else if (sortBy === 'PRICE_ASC') {
      sorted.sort((a, b) => Number(a.pricing?.monthly || 0) - Number(b.pricing?.monthly || 0));
    } else if (sortBy === 'PRICE_DESC') {
      sorted.sort((a, b) => Number(b.pricing?.monthly || 0) - Number(a.pricing?.monthly || 0));
    } else if (sortBy === 'SUBS') {
      sorted.sort((a, b) => Number(b.usage?.activeSubscriptions || 0) - Number(a.usage?.activeSubscriptions || 0));
    } else {
      sorted.sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
    }
    return sorted;
  }, [plans, search, statusFilter, visibilityFilter, sortBy]);

  const navigateTo = useCallback(
    (path) => {
      if (onNavigate) onNavigate(path);
    },
    [onNavigate]
  );

  const openDetails = async (plan) => {
    setDetailLoading(true);
    setDetailData({ plan, loading: true });
    try {
      const res = await saasBillingService.getPlanDetails(plan._id);
      setDetailData(res);
    } catch (err) {
      setDetailData(null);
      showNotice('error', err.message || 'Unable to load plan details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const openVersions = async (plan) => {
    try {
      const res = await saasBillingService.getPlanVersions(plan._id);
      setVersionsData({ plan, versions: res.versions || [], auditLogs: res.auditLogs || [] });
    } catch (err) {
      showNotice('error', err.message || 'Unable to load version history.');
    }
  };

  const handleRestoreVersion = async (planId, versionNum) => {
    setRestoringVersion(versionNum);
    try {
      await saasBillingService.restorePlanVersion(planId, versionNum);
      showNotice('success', `Restored v${versionNum} as a new plan version.`);
      const res = await saasBillingService.getPlanVersions(planId);
      setVersionsData((prev) => (prev ? { ...prev, versions: res.versions || [], auditLogs: res.auditLogs || [] } : null));
      await loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Unable to restore version.');
    } finally {
      setRestoringVersion(null);
    }
  };

  const openDuplicate = (plan) => {
    const baseName = `${plan.name} (Copy)`;
    setDupName(baseName);
    setDupCode(suggestPlanCode(baseName));
    setDupError('');
    setDuplicateModal(plan);
  };

  const handleDuplicateSubmit = async (e) => {
    e.preventDefault();
    if (!duplicateModal) return;
    if (!dupName.trim()) {
      setDupError('Plan name is required.');
      return;
    }
    setMutating(true);
    setDupError('');
    try {
      await saasBillingService.duplicatePlan(duplicateModal._id, {
        name: dupName.trim(),
        code: dupCode.trim() || suggestPlanCode(dupName),
        status: 'DRAFT',
      });
      showNotice('success', `Created draft plan "${dupName.trim()}".`);
      setDuplicateModal(null);
      await loadAll();
    } catch (err) {
      setDupError(err.message || 'Unable to duplicate plan.');
    } finally {
      setMutating(false);
    }
  };

  const handleConfirmStatus = async () => {
    if (!statusConfirm) return;
    setMutating(true);
    try {
      await saasBillingService.updatePlanStatus(statusConfirm.plan._id, {
        status: statusConfirm.nextStatus,
        reason: `Status changed to ${statusConfirm.nextStatus}`,
      });
      showNotice('success', `Plan "${statusConfirm.plan.name}" updated to ${statusConfirm.nextStatus.toLowerCase()}.`);
      setStatusConfirm(null);
      await loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Unable to update plan status.');
    } finally {
      setMutating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm) return;
    setMutating(true);
    try {
      await saasBillingService.deletePlan(deleteConfirm._id);
      showNotice('success', `Plan "${deleteConfirm.name}" deleted.`);
      setDeleteConfirm(null);
      await loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Cannot delete plan; consider archiving it instead.');
      setDeleteConfirm(null);
    } finally {
      setMutating(false);
    }
  };

  // Dedicated 5-Tab Plan Editor View (/platform/plans/new or /platform/plans/:id/edit)
  if (editorRoute.mode === 'NEW' || editorRoute.mode === 'EDIT') {
    return (
      <PlatformPlanEditor
        planId={editorRoute.planId}
        allPlans={plans}
        featureCatalog={featureCatalog}
        onCancel={() => navigateTo('/platform/plans')}
        onSaved={async () => {
          await loadAll();
          navigateTo('/platform/plans');
        }}
        onManageFeatures={() => navigateTo('/platform/features?tab=PLAN_ACCESS')}
        onNotify={showNotice}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">Plans & Subscriptions</h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
            Manage subscription plans, pricing, billing periods and usage limits.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setPreviewPlanFilter(null);
              setShowPricingPreview(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Preview Pricing Page</span>
          </button>
          <button
            type="button"
            onClick={loadAll}
            aria-label="Refresh plans"
            title="Refresh plans"
            className="inline-flex items-center justify-center rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => navigateTo('/platform/plans/new')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B82417] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Add Plan</span>
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            toast.type === 'error'
              ? 'border-red-500/40 bg-red-500/10 text-red-400'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {loading && plans.length === 0 ? (
        <PlansSkeleton />
      ) : loadError && plans.length === 0 ? (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-5 flex items-center justify-between gap-4 text-xs">
          <span className="text-red-400">{loadError}</span>
          <button
            type="button"
            onClick={loadAll}
            className="rounded-lg bg-[#D62E1F] px-3 py-1.5 font-semibold text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* 4 Compact Summary Metrics */}
          <PlatformMetricStrip
            columns={4}
            items={[
              { label: 'Total Plans', value: summary.totalPlans },
              { label: 'Active Plans', value: summary.activePlans },
              { label: 'Draft / Inactive Plans', value: summary.draftOrInactive },
              { label: 'Active Subscriptions', value: summary.activeSubscriptions },
            ]}
          />

          {/* Compact Filter & Sort Toolbar */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search plans..."
                aria-label="Search plans"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] pl-9 pr-8 py-2 text-xs text-[var(--text-primary)] placeholder-[#9CA0A8]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by plan status"
              className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All Statuses</option>
              <option value="PUBLISHED">Published</option>
              <option value="DRAFT">Draft</option>
              <option value="INACTIVE">Inactive</option>
              <option value="ARCHIVED">Archived</option>
            </select>

            <select
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value)}
              aria-label="Filter by visibility"
              className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All Visibility</option>
              <option value="PUBLIC">Public</option>
              <option value="PRIVATE">Private</option>
              <option value="CUSTOM">Custom</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort plans"
              className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="ORDER">Sort: Display Order</option>
              <option value="NAME">Sort: Name</option>
              <option value="PRICE_ASC">Sort: Price (Low–High)</option>
              <option value="PRICE_DESC">Sort: Price (High–Low)</option>
              <option value="SUBS">Sort: Most Subscribed</option>
            </select>
          </div>

          {/* Professional 6-Column Plan Table */}
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-visible">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Plan</th>
                    <th className="px-4 py-3 font-semibold">Pricing</th>
                    <th className="px-4 py-3 font-semibold">Usage Limits</th>
                    <th className="px-4 py-3 font-semibold text-right">Subscribed Gyms</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {filteredPlans.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-[var(--text-muted)]">
                        {plans.length === 0
                          ? 'No subscription plans configured yet. Click "+ Add Plan" to create your first plan.'
                          : 'No subscription plans match your filters.'}
                      </td>
                    </tr>
                  ) : (
                    filteredPlans.map((p) => {
                      const activeCount = Number(p.usage?.activeSubscriptions || 0);
                      const visibilityLabel = p.isCustom ? 'Custom' : p.isPublic !== false ? 'Public' : 'Private';
                      const annualMonthly =
                        Number(p.pricing?.annual || 0) > 0 ? Math.round(Number(p.pricing.annual) / 12) : null;
                      const membersLim = p.limits?.maxActiveClients ?? p.limits?.maxActiveMembers ?? 0;

                      return (
                        <tr key={p._id} className="hover:bg-[var(--bg-elevated)]/50">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                              <span>{p.name}</span>
                              {p.isRecommended && (
                                <span className="text-[10px] font-semibold text-[#F24B3D]">Recommended</span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                              {p.displayLabel ? `${p.displayLabel} · ` : ''}
                              {visibilityLabel}
                              {Number(p.trialDays) > 0 ? ` · ${p.trialDays}-day trial` : ''}
                            </div>
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-semibold text-[var(--text-primary)] tabular-nums">
                              {formatCurrency(p.pricing?.monthly)}/month
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {annualMonthly ? `${formatCurrency(annualMonthly)}/mo billed annually` : 'Monthly billing'}
                            </div>
                          </td>

                          <td className="px-4 py-3 text-[var(--text-secondary)]">
                            <div>
                              {pluralizeLimit(membersLim, 'member', 'members')} ·{' '}
                              {pluralizeLimit(p.limits?.maxBranches ?? 1, 'branch', 'branches')}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {pluralizeLimit(p.limits?.maxBiometricDevices ?? 0, 'device', 'devices')}
                            </div>
                          </td>

                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => navigateTo(`/platform/tenants?planId=${p._id}`)}
                              title="View subscribed gyms"
                              className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] hover:text-[#F24B3D] underline-offset-2 hover:underline tabular-nums cursor-pointer"
                            >
                              <span>{activeCount}</span>
                            </button>
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            <PlanStatusText status={p.status} />
                          </td>

                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5 relative">
                              <button
                                type="button"
                                onClick={() => navigateTo(`/platform/plans/${p._id}/edit`)}
                                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                              >
                                Edit
                              </button>
                              <PortalActionMenu
                                open={openMenuPlanId === p._id}
                                onOpenChange={(nextOpen) => setOpenMenuPlanId(nextOpen ? p._id : null)}
                                menuWidth={196}
                                theme="dark"
                                ariaLabel={`More actions for ${p.name}`}
                                trigger={
                                  <button
                                    type="button"
                                    aria-label={`More actions for ${p.name}`}
                                    aria-haspopup="menu"
                                    aria-expanded={openMenuPlanId === p._id}
                                    onClick={() => setOpenMenuPlanId((prev) => (prev === p._id ? null : p._id))}
                                    className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                  >
                                    <MoreVertical className="h-3.5 w-3.5" />
                                  </button>
                                }
                              >
                                <div className="text-xs">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPlanId(null);
                                      openDetails(p);
                                    }}
                                    className="w-full px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                                  >
                                    <Eye className="h-3.5 w-3.5" /> View Details
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPlanId(null);
                                      navigateTo(`/platform/tenants?planId=${p._id}`);
                                    }}
                                    className="w-full px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                                  >
                                    <Building2 className="h-3.5 w-3.5" /> View Subscribed Gyms
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPlanId(null);
                                      openDuplicate(p);
                                    }}
                                    className="w-full px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                                  >
                                    <Copy className="h-3.5 w-3.5" /> Duplicate Plan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPlanId(null);
                                      openVersions(p);
                                    }}
                                    className="w-full px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                                  >
                                    <History className="h-3.5 w-3.5" /> Version History
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPlanId(null);
                                      setPreviewPlanFilter(p);
                                      setShowPricingPreview(true);
                                    }}
                                    className="w-full px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                                  >
                                    <Sparkles className="h-3.5 w-3.5" /> Preview Public Plan
                                  </button>
                                  <div className="my-1 border-t border-[var(--border-secondary)]" />
                                  {p.status !== 'PUBLISHED' ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuPlanId(null);
                                        setStatusConfirm({ plan: p, nextStatus: 'PUBLISHED' });
                                      }}
                                      className="w-full px-3.5 py-2 text-emerald-400 hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                                    >
                                      <Check className="h-3.5 w-3.5" /> Activate Plan
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuPlanId(null);
                                        setStatusConfirm({ plan: p, nextStatus: 'INACTIVE' });
                                      }}
                                      className="w-full px-3.5 py-2 text-amber-400 hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                                    >
                                      <Archive className="h-3.5 w-3.5" /> Deactivate Plan
                                    </button>
                                  )}
                                  {p.status !== 'ARCHIVED' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuPlanId(null);
                                        setStatusConfirm({ plan: p, nextStatus: 'ARCHIVED' });
                                      }}
                                      className="w-full px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                                    >
                                      <Archive className="h-3.5 w-3.5" /> Archive Plan
                                    </button>
                                  )}
                                  {Number(p.usage?.totalSubscriptions || 0) === 0 && Number(p.version || 1) <= 1 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuPlanId(null);
                                        setDeleteConfirm(p);
                                      }}
                                      className="w-full px-3.5 py-2 text-red-400 hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" /> Delete Plan
                                    </button>
                                  )}
                                </div>
                              </PortalActionMenu>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ================================================================= */}
      {/* READ-ONLY PLAN DETAILS SLIDE-OVER                                 */}
      {/* ================================================================= */}
      {detailData && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70 "
          role="dialog"
          aria-modal="true"
          aria-label="Plan details"
        >
          <div className="w-full max-w-lg bg-[var(--bg-card)] border-l border-[var(--border-primary)] h-full overflow-y-auto p-6 space-y-5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  <PlanStatusText status={detailData.plan?.status} /> · {detailData.plan?.isPublic !== false ? 'Public' : 'Private'}
                </div>
                <h2 className="text-lg font-bold text-[var(--text-primary)] mt-0.5">{detailData.plan?.name}</h2>
                {detailData.plan?.displayLabel && (
                  <div className="text-xs text-[#F24B3D]">{detailData.plan.displayLabel}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                aria-label="Close plan details"
                className="p-1.5 rounded-lg border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading ? (
              <div className="text-[var(--text-muted)]">Loading plan details...</div>
            ) : (
              <>
                {detailData.plan?.description && (
                  <p className="text-[var(--text-secondary)] leading-relaxed">{detailData.plan.description}</p>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const id = detailData.plan._id;
                      setDetailData(null);
                      navigateTo(`/platform/plans/${id}/edit`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-3 py-1.5 font-semibold text-white cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Edit Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailData(null);
                      navigateTo('/platform/features?tab=PLAN_ACCESS');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Manage Features
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const id = detailData.plan._id;
                      setDetailData(null);
                      navigateTo(`/platform/tenants?planId=${id}`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Building2 className="h-3.5 w-3.5" /> View Subscribed Gyms ({detailData.usage?.activeSubscriptions || 0})
                  </button>
                </div>

                <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3.5 space-y-2">
                  <div className="font-semibold text-[var(--text-primary)]">Billing & Pricing</div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-[var(--text-secondary)]">
                    <div>Monthly: <strong className="text-[var(--text-primary)]">{formatCurrency(detailData.plan?.pricing?.monthly)}</strong></div>
                    <div>Quarterly: <strong className="text-[var(--text-primary)]">{formatCurrency(detailData.plan?.pricing?.quarterly)}</strong></div>
                    <div>Half-yearly: <strong className="text-[var(--text-primary)]">{formatCurrency(detailData.plan?.pricing?.halfYearly)}</strong></div>
                    <div>Annual: <strong className="text-[var(--text-primary)]">{formatCurrency(detailData.plan?.pricing?.annual)}</strong></div>
                    <div>Setup Fee: <strong className="text-[var(--text-primary)]">{formatCurrency(detailData.plan?.pricing?.setupFee)}</strong></div>
                    <div>Trial: <strong className="text-[var(--text-primary)]">{detailData.plan?.trialDays || 0} days</strong></div>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3.5 space-y-2">
                  <div className="font-semibold text-[var(--text-primary)]">Usage Limits</div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-[var(--text-secondary)]">
                    <div>{pluralizeLimit(detailData.plan?.limits?.maxBranches ?? 1, 'branch', 'branches')}</div>
                    <div>{pluralizeLimit(detailData.plan?.limits?.maxActiveClients ?? 0, 'member', 'members')}</div>
                    <div>{pluralizeLimit(detailData.plan?.limits?.maxTrainers ?? 0, 'trainer', 'trainers')}</div>
                    <div>{pluralizeLimit(detailData.plan?.limits?.maxEmployees ?? 0, 'employee', 'employees')}</div>
                    <div>{pluralizeLimit(detailData.plan?.limits?.maxBiometricDevices ?? 0, 'device', 'devices')}</div>
                    <div>Storage: {Number(detailData.plan?.limits?.maxStorageMb) < 0 ? 'Unlimited' : `${detailData.plan?.limits?.maxStorageMb || 0} MB`}</div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Included Features ({detailData.plan?.enabledFeatures?.length || 0})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(detailData.plan?.enabledFeatures || []).map((k) => (
                      <span key={k} className="rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">
                        {featureNameMap.get(k) || k}
                      </span>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* DUPLICATE PLAN MODAL                                              */}
      {/* ================================================================= */}
      {duplicateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Duplicate plan"
        >
          <form onSubmit={handleDuplicateSubmit} className="w-full max-w-md rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4 text-xs">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">Duplicate Plan</h3>
                <p className="text-[var(--text-muted)] mt-0.5">
                  Creates a new draft copy of "{duplicateModal.name}" without copying existing subscribers or billing history.
                </p>
              </div>
              <button type="button" onClick={() => setDuplicateModal(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            {dupError && <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-red-400">{dupError}</div>}
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">New Plan Name *</label>
              <input
                required
                value={dupName}
                onChange={(e) => {
                  setDupName(e.target.value);
                  setDupCode(suggestPlanCode(e.target.value));
                }}
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">Plan Code *</label>
              <input
                required
                value={dupCode}
                onChange={(e) => setDupCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDuplicateModal(null)} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-2 text-[var(--text-secondary)] cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={mutating} className="rounded-lg bg-[#D62E1F] px-4 py-2 font-semibold text-white cursor-pointer">
                {mutating ? 'Duplicating...' : 'Create Draft Copy'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* VERSION HISTORY MODAL                                             */}
      {/* ================================================================= */}
      {versionsData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Plan version history"
        >
          <div className="w-full max-w-2xl rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4 max-h-[85vh] overflow-y-auto text-xs">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">Version History — {versionsData.plan?.name}</h3>
                <p className="text-[var(--text-muted)] mt-0.5">
                  Restoring an earlier version safely creates a new plan version without altering historical invoices.
                </p>
              </div>
              <button type="button" onClick={() => setVersionsData(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            {versionsData.versions.length === 0 ? (
              <div className="text-[var(--text-muted)]">No historical versions recorded yet.</div>
            ) : (
              <div className="space-y-2.5">
                {versionsData.versions.map((v, idx) => (
                  <div key={v._id || v.version} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-[var(--text-primary)]">
                        Version {v.version} {idx === 0 ? '(Current)' : ''} · {formatCurrency(v.pricing?.monthly)}/month
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[var(--text-muted)]">{formatDateTime(v.createdAt)}</span>
                        {idx > 0 && (
                          <button
                            type="button"
                            disabled={restoringVersion === v.version}
                            onClick={() => handleRestoreVersion(versionsData.plan._id, v.version)}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{restoringVersion === v.version ? 'Restoring...' : 'Restore'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {v.changeSummary || 'Plan configuration updated'} · {v.enabledFeatures?.length || 0} features ·{' '}
                      {pluralizeLimit(v.limits?.maxActiveClients ?? 0, 'member', 'members')}
                      {v.createdBy?.name ? ` · By ${v.createdBy.name}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* LIFECYCLE STATUS CONFIRMATION MODAL                               */}
      {/* ================================================================= */}
      {statusConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm plan status change"
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {statusConfirm.nextStatus === 'PUBLISHED'
                ? 'Activate & Publish Plan'
                : statusConfirm.nextStatus === 'ARCHIVED'
                  ? 'Archive Plan'
                  : 'Deactivate Plan'}
            </h3>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              {statusConfirm.nextStatus === 'PUBLISHED'
                ? `Make "${statusConfirm.plan.name}" active so gyms can subscribe to it.`
                : `Changing "${statusConfirm.plan.name}" to ${statusConfirm.nextStatus.toLowerCase()} prevents new gyms from subscribing and hides it from public pricing. Existing active subscriptions continue uninterrupted and historical financial records remain intact.`}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setStatusConfirm(null)} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-2 text-[var(--text-secondary)] cursor-pointer">
                Cancel
              </button>
              <button type="button" disabled={mutating} onClick={handleConfirmStatus} className="rounded-lg bg-[#D62E1F] px-4 py-2 font-semibold text-white cursor-pointer">
                {mutating ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SAFE DELETE CONFIRMATION MODAL                                    */}
      {/* ================================================================= */}
      {deleteConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm plan deletion"
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold text-[var(--text-primary)]">Delete Unused Plan</h3>
            <p className="text-[var(--text-secondary)]">
              Are you sure you want to permanently delete "{deleteConfirm.name}"? Plans with any historical subscriptions or billing records cannot be deleted.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteConfirm(null)} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-2 text-[var(--text-secondary)] cursor-pointer">
                Cancel
              </button>
              <button type="button" disabled={mutating} onClick={handleConfirmDelete} className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white cursor-pointer">
                {mutating ? 'Deleting...' : 'Delete Plan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* PUBLIC PRICING PAGE PREVIEW MODAL                                 */}
      {/* ================================================================= */}
      {showPricingPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Public pricing page preview"
        >
          <div className="w-full max-w-4xl rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4 max-h-[88vh] overflow-y-auto text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">Public Pricing Page Preview</h3>
                <p className="text-[var(--text-muted)] mt-0.5">
                  Reflects published public plans as gyms see them on the GymOS pricing page.
                </p>
              </div>
              <button type="button" onClick={() => setShowPricingPreview(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(previewPlanFilter
                ? [previewPlanFilter]
                : plans.filter((p) => p.status === 'PUBLISHED' && p.isPublic !== false && !p.isCustom)
              ).map((p) => (
                <div
                  key={p._id}
                  className={`rounded-xl border p-4 space-y-3 bg-[var(--bg-secondary)] ${
                    p.isRecommended ? 'border-[#D62E1F]' : 'border-[var(--border-primary)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-[var(--text-primary)]">{p.name}</span>
                    {p.isRecommended && (
                      <span className="rounded bg-[#D62E1F] px-2 py-0.5 text-[10px] font-bold text-white">
                        Recommended
                      </span>
                    )}
                  </div>
                  <div className="text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {formatCurrency(p.pricing?.monthly)}
                    <span className="text-xs font-normal text-[var(--text-muted)]"> / month</span>
                  </div>
                  {p.description && <p className="text-[11px] text-[var(--text-muted)]">{p.description}</p>}
                  <div className="text-[11px] text-[var(--text-secondary)] space-y-1 pt-2 border-t border-[var(--border-secondary)]">
                    <div>• {pluralizeLimit(p.limits?.maxActiveClients ?? 0, 'member', 'members')}</div>
                    <div>• {pluralizeLimit(p.limits?.maxBranches ?? 1, 'branch', 'branches')}</div>
                    <div>• {p.enabledFeatures?.length || 0} platform features</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Phase 2: SaaS Discount & Coupon Management */}
      <div className="pt-4 border-t border-[var(--border-secondary)] space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          Coupons &amp; Promotional Offers
        </h3>
        <CouponsManagerPanel />
      </div>
    </div>
  );
}
