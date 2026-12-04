import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Edit3,
  Eye,
  Layers,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';

const formatDate = (val) =>
  val ? new Date(val).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

function FeatureStatusBadge({ isActive }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${
        isActive
          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
          : 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${isActive ? 'bg-emerald-400' : 'bg-zinc-400'}`} />
      {isActive ? 'Active' : 'Inactive'}
    </span>
  );
}

function FeaturesSkeleton() {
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

export default function PlatformFeaturesView({
  features = [],
  plans = [],
  summary = null,
  loading,
  error,
  onRefresh,
  onSavePlanFeatures,
  onPreviewPlanChanges,
  onUpdateFeature,
  onToggleStatus,
  onNavigateSection,
  onOpenTenant,
}) {
  const [activeTab, setActiveTab] = useState('REGISTRY'); // 'REGISTRY' | 'MATRIX'
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [coverageFilter, setCoverageFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('DEFAULT');

  // Feature Configuration Matrix state
  const [matrixDraft, setMatrixDraft] = useState({});
  const [matrixNotice, setMatrixNotice] = useState('');
  const [copySourcePlanId, setCopySourcePlanId] = useState('');
  const [copyTargetPlanId, setCopyTargetPlanId] = useState('');
  const [matrixSaving, setMatrixSaving] = useState(false);
  const [matrixPreview, setMatrixPreview] = useState(null);

  React.useEffect(() => {
    const initial = {};
    for (const p of plans) {
      initial[p._id] = Array.isArray(p.enabledFeatures) ? [...p.enabledFeatures] : [];
    }
    setMatrixDraft(initial);
    setMatrixPreview(null);
    if (plans.length >= 2) {
      setCopySourcePlanId((prev) => prev || plans[0]._id);
      setCopyTargetPlanId((prev) => prev || plans[1]._id);
    }
  }, [plans]);

  const toggleMatrixFeature = (planId, featureKey) => {
    const featMeta = features.find((f) => f.key === featureKey);
    if (featMeta && featMeta.supportedByCode === false) {
      setMatrixNotice(`${featMeta.displayName} is not implemented in code and cannot be enabled.`);
      return;
    }
    setMatrixNotice('');
    setMatrixDraft((prev) => {
      const current = new Set(prev[planId] || []);
      if (current.has(featureKey)) {
        current.delete(featureKey);
        const removedDeps = [];
        let changed = true;
        while (changed) {
          changed = false;
          for (const item of features) {
            if (current.has(item.key) && (item.dependsOn || []).some((dep) => !current.has(dep))) {
              current.delete(item.key);
              removedDeps.push(item.displayName || item.key);
              changed = true;
            }
          }
        }
        if (removedDeps.length > 0) {
          setMatrixNotice(`Disabled dependent features: ${removedDeps.join(', ')}.`);
        }
      } else {
        const addedDeps = [];
        const addWithDeps = (k) => {
          if (current.has(k)) return;
          const def = features.find((f) => f.key === k);
          if (def?.supportedByCode === false) return;
          current.add(k);
          if (k !== featureKey) addedDeps.push(def?.displayName || k);
          for (const dep of def?.dependsOn || []) addWithDeps(dep);
        };
        addWithDeps(featureKey);
        if (addedDeps.length > 0) {
          setMatrixNotice(`Auto-enabled prerequisites: ${addedDeps.join(', ')}.`);
        }
      }
      return { ...prev, [planId]: Array.from(current) };
    });
  };

  const handleBulkMatrix = (planId, enable) => {
    setMatrixNotice('');
    setMatrixDraft((prev) => {
      const current = new Set(prev[planId] || []);
      if (enable) {
        const addWithDeps = (k) => {
          if (current.has(k)) return;
          const def = features.find((f) => f.key === k);
          if (def?.supportedByCode === false) return;
          current.add(k);
          for (const dep of def?.dependsOn || []) addWithDeps(dep);
        };
        for (const f of filtered) addWithDeps(f.key);
      } else {
        const targetKeys = new Set(filtered.map((f) => f.key));
        for (const k of targetKeys) current.delete(k);
        let changed = true;
        while (changed) {
          changed = false;
          for (const item of features) {
            if (current.has(item.key) && (item.dependsOn || []).some((dep) => !current.has(dep))) {
              current.delete(item.key);
              changed = true;
            }
          }
        }
      }
      return { ...prev, [planId]: Array.from(current) };
    });
  };

  const handleCopyPlanFeatures = () => {
    if (!copySourcePlanId || !copyTargetPlanId || copySourcePlanId === copyTargetPlanId) return;
    const srcFeatures = matrixDraft[copySourcePlanId] || [];
    setMatrixDraft((prev) => ({ ...prev, [copyTargetPlanId]: [...srcFeatures] }));
    const srcName = plans.find((p) => p._id === copySourcePlanId)?.name || 'Source';
    const tgtName = plans.find((p) => p._id === copyTargetPlanId)?.name || 'Target';
    setMatrixNotice(`Copied ${srcFeatures.length} features from ${srcName} to ${tgtName} (unsaved draft).`);
  };

  const dirtyPlanIds = useMemo(() => {
    return plans
      .filter((p) => {
        const orig = new Set(p.enabledFeatures || []);
        const next = new Set(matrixDraft[p._id] || []);
        if (orig.size !== next.size) return true;
        for (const k of orig) if (!next.has(k)) return true;
        return false;
      })
      .map((p) => p._id);
  }, [plans, matrixDraft]);

  const handlePreviewMatrix = async () => {
    if (!onPreviewPlanChanges || dirtyPlanIds.length === 0) return;
    setMatrixSaving(true);
    try {
      const previews = await Promise.all(
        dirtyPlanIds.map(async (pid) => {
          const plan = plans.find((p) => p._id === pid);
          const preview = await onPreviewPlanChanges(pid, matrixDraft[pid] || []);
          return { planName: plan?.name || pid, ...preview };
        })
      );
      setMatrixPreview(previews);
    } catch (err) {
      setMatrixNotice(err.message || 'Unable to preview matrix changes.');
    } finally {
      setMatrixSaving(false);
    }
  };

  const handlePublishMatrix = async () => {
    if (!onSavePlanFeatures || dirtyPlanIds.length === 0) return;
    setMatrixSaving(true);
    setMatrixNotice('');
    try {
      for (const pid of dirtyPlanIds) {
        await onSavePlanFeatures(pid, matrixDraft[pid] || [], 'Updated via Platform Feature Configuration Matrix');
      }
      setMatrixPreview(null);
      setMatrixNotice('Published feature configuration updates.');
    } catch (err) {
      setMatrixNotice(err.message || 'Failed to publish feature matrix changes.');
    } finally {
      setMatrixSaving(false);
    }
  };

  const [detailFeature, setDetailFeature] = useState(null);
  const [editingFeature, setEditingFeature] = useState(null);
  const [editForm, setEditForm] = useState({ displayName: '', category: '', description: '' });
  const [statusConfirm, setStatusConfirm] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const categories = useMemo(
    () => Array.from(new Set(features.map((f) => f.category).filter(Boolean))).sort(),
    [features]
  );

  const filtered = useMemo(() => {
    const q = String(search || '').trim().toLowerCase();
    const list = features.filter((f) => {
      if (statusFilter === 'ACTIVE' && !f.isActive) return false;
      if (statusFilter === 'INACTIVE' && f.isActive) return false;
      if (categoryFilter !== 'ALL' && f.category !== categoryFilter) return false;
      if (coverageFilter === 'ASSIGNED' && Number(f.plansCount || 0) === 0) return false;
      if (coverageFilter === 'UNASSIGNED' && Number(f.plansCount || 0) > 0) return false;
      if (!q) return true;
      return (
        String(f.displayName || '').toLowerCase().includes(q) ||
        String(f.key || '').toLowerCase().includes(q) ||
        String(f.description || '').toLowerCase().includes(q) ||
        String(f.category || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortBy === 'NAME') {
      sorted.sort((a, b) => String(a.displayName || '').localeCompare(String(b.displayName || '')));
    } else if (sortBy === 'CATEGORY') {
      sorted.sort((a, b) => String(a.category || '').localeCompare(String(b.category || '')));
    } else if (sortBy === 'PLANS') {
      sorted.sort((a, b) => Number(b.plansCount || 0) - Number(a.plansCount || 0));
    } else if (sortBy === 'TENANTS') {
      sorted.sort((a, b) => Number(b.tenantsCount || 0) - Number(a.tenantsCount || 0));
    } else if (sortBy === 'UPDATED') {
      sorted.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
    } else {
      sorted.sort((a, b) => Number(b.isActive) - Number(a.isActive));
    }
    return sorted;
  }, [features, search, statusFilter, categoryFilter, coverageFilter, sortBy]);

  const openEdit = (f) => {
    setFormError('');
    setEditingFeature(f);
    setEditForm({
      displayName: f.displayName || '',
      category: f.category || '',
      description: f.description || '',
    });
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editForm.displayName.trim()) {
      setFormError('Feature name is required.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      await onUpdateFeature(editingFeature.key, editForm);
      setEditingFeature(null);
    } catch (err) {
      setFormError(err.message || 'Failed to update feature.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusConfirm = async () => {
    if (!statusConfirm) return;
    setSubmitting(true);
    try {
      await onToggleStatus(statusConfirm.feature.key, statusConfirm.nextActive);
      setStatusConfirm(null);
    } finally {
      setSubmitting(false);
    }
  };

  const totalFeatures = summary?.totalFeatures ?? features.length;
  const activeFeatures = summary?.activeFeatures ?? features.filter((f) => f.isActive).length;
  const inactiveFeatures = summary?.inactiveFeatures ?? totalFeatures - activeFeatures;
  const planCovered = summary?.planCoveredFeatures ?? features.filter((f) => Number(f.activePlansCount || 0) > 0).length;
  const coveragePct =
    summary?.planCoveragePercent ?? (totalFeatures > 0 ? Math.round((planCovered / totalFeatures) * 100) : 0);
  const totalActiveTenants = summary?.totalActiveTenants ?? 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold uppercase tracking-wider text-white">Platform Features</h1>
          <p className="text-xs text-[#9CA0A8] mt-0.5">
            Manage platform capabilities and control feature availability across your SaaS platform.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex rounded-xl border border-[#2A2A32] bg-[#16161A] p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('REGISTRY')}
              className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                activeTab === 'REGISTRY' ? 'bg-[#D62E1F] text-white' : 'text-[#C2C5CC] hover:text-white'
              }`}
            >
              Feature Registry
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('MATRIX')}
              className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                activeTab === 'MATRIX' ? 'bg-[#D62E1F] text-white' : 'text-[#C2C5CC] hover:text-white'
              }`}
            >
              Plan Matrix ({plans.length})
            </button>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* Loading */}
      {loading && features.length === 0 && <FeaturesSkeleton />}

      {/* Error */}
      {!loading && error && features.length === 0 && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold uppercase text-rose-300">Unable to load platform features</h2>
            <p className="text-xs text-rose-200/80 mt-0.5">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {(!loading || features.length > 0) && !error && (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-[#F24B3D]" /> Total Features
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-white">{totalFeatures}</div>
            </div>
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Active Features
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-emerald-400">{activeFeatures}</div>
            </div>
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8]">Inactive Features</span>
              <div className="mt-1 text-2xl font-bold font-mono text-[#C2C5CC]">{inactiveFeatures}</div>
            </div>
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5 text-amber-400" /> Plan Coverage
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-white">
                {planCovered} / {totalFeatures}
              </div>
              <div className="text-[11px] text-[#9CA0A8]">{coveragePct}% in active plans</div>
            </div>
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 col-span-2 md:col-span-1">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-emerald-400" /> Tenant Adoption
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-white">{totalActiveTenants}</div>
              <div className="text-[11px] text-[#9CA0A8]">Subscribed active tenants</div>
            </div>
          </div>

          {/* Search, Filters & Sort */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 rounded-2xl border border-[#2A2A32] bg-[#16161A] p-3.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-[#9CA0A8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by feature name, key, category, description..."
                className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] pl-8 pr-8 py-2 text-xs text-white"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA0A8] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter features by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>

            <select
              aria-label="Filter features by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter features by plan coverage"
              value={coverageFilter}
              onChange={(e) => setCoverageFilter(e.target.value)}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Plan Coverage</option>
              <option value="ASSIGNED">Assigned to Plans</option>
              <option value="UNASSIGNED">Not Assigned</option>
            </select>

            <select
              aria-label="Sort features"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs text-white"
            >
              <option value="DEFAULT">Sort: Active First</option>
              <option value="NAME">Sort: Name</option>
              <option value="CATEGORY">Sort: Category</option>
              <option value="PLANS">Sort: Plan Coverage</option>
              <option value="TENANTS">Sort: Tenant Adoption</option>
              <option value="UPDATED">Sort: Updated Date</option>
            </select>
          </div>

          {/* Plan Matrix Tab */}
          {activeTab === 'MATRIX' && (
            <div className="space-y-4">
              {plans.length === 0 ? (
                <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-8 text-center text-xs text-[#9CA0A8]">
                  No subscription plans found. Create a plan in Plans &amp; Subscriptions first.
                </div>
              ) : (
                <>
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[#9CA0A8] font-semibold">Copy Plan Features:</span>
                      <select
                        value={copySourcePlanId}
                        onChange={(e) => setCopySourcePlanId(e.target.value)}
                        className="rounded-lg border border-[#2A2A32] bg-[#111114] px-2.5 py-1.5 text-white"
                      >
                        {plans.map((p) => (
                          <option key={p._id} value={p._id}>{p.name}</option>
                        ))}
                      </select>
                      <span className="text-[#9CA0A8]">→</span>
                      <select
                        value={copyTargetPlanId}
                        onChange={(e) => setCopyTargetPlanId(e.target.value)}
                        className="rounded-lg border border-[#2A2A32] bg-[#111114] px-2.5 py-1.5 text-white"
                      >
                        {plans.map((p) => (
                          <option key={p._id} value={p._id}>{p.name}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleCopyPlanFeatures}
                        className="rounded-lg border border-[#343434] px-3 py-1.5 font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
                      >
                        Copy
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {dirtyPlanIds.length > 0 && (
                        <span className="text-amber-300 font-semibold">
                          {dirtyPlanIds.length} plan{dirtyPlanIds.length === 1 ? '' : 's'} modified
                        </span>
                      )}
                      {onPreviewPlanChanges && (
                        <button
                          type="button"
                          disabled={dirtyPlanIds.length === 0 || matrixSaving}
                          onClick={handlePreviewMatrix}
                          className="rounded-lg border border-amber-500/40 px-3 py-1.5 font-semibold text-amber-300 disabled:opacity-40 cursor-pointer"
                        >
                          Preview Impact
                        </button>
                      )}
                      {onSavePlanFeatures && (
                        <button
                          type="button"
                          disabled={dirtyPlanIds.length === 0 || matrixSaving}
                          onClick={handlePublishMatrix}
                          className="rounded-lg bg-[#D62E1F] px-4 py-1.5 font-bold uppercase text-white disabled:opacity-40 cursor-pointer"
                        >
                          {matrixSaving ? 'Publishing...' : 'Publish Changes'}
                        </button>
                      )}
                    </div>
                  </div>

                  {matrixNotice && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                      {matrixNotice}
                    </div>
                  )}

                  {matrixPreview && (
                    <div className="rounded-xl border border-[#F24B3D]/40 bg-[#16161A] p-4 space-y-2 text-xs">
                      <div className="font-bold uppercase text-white">Pre-Publish Impact Preview</div>
                      {matrixPreview.map((mp) => (
                        <div key={mp.planId} className="rounded-lg border border-[#2A2A32] bg-[#111114] p-2.5 space-y-1">
                          <div className="font-semibold text-white">
                            {mp.planName} (v{mp.currentVersion} → v{mp.nextVersion}) • {mp.affectedSubscribersCount} active/trialing gym(s)
                          </div>
                          {mp.addedFeatures?.length > 0 && (
                            <div className="text-emerald-300">+ Enabled: {mp.addedFeatures.join(', ')}</div>
                          )}
                          {mp.removedFeatures?.length > 0 && (
                            <div className="text-rose-300">- Disabled: {mp.removedFeatures.join(', ')}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="overflow-x-auto rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#2A2A32] text-left text-[11px] uppercase text-[#9CA0A8]">
                          <th className="py-2.5 pr-4">Feature &amp; Dependencies</th>
                          {plans.map((p) => (
                            <th key={p._id} className="py-2.5 px-3 text-center">
                              <div className="text-white font-bold">{p.name}</div>
                              <div className="text-[10px] font-normal text-[#9CA0A8]">
                                {p.subscribersCount ?? 0} gyms • v{p.version || 1}
                              </div>
                              <div className="mt-1 flex justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleBulkMatrix(p._id, true)}
                                  className="rounded border border-emerald-500/30 px-1.5 py-0.5 text-[9px] text-emerald-300 cursor-pointer"
                                >
                                  +All
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleBulkMatrix(p._id, false)}
                                  className="rounded border border-rose-500/30 px-1.5 py-0.5 text-[9px] text-rose-300 cursor-pointer"
                                >
                                  -All
                                </button>
                              </div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map((f) => (
                          <tr key={f.key} className="border-b border-[#1E1E24] hover:bg-[#1E1E24]/60">
                            <td className="py-2.5 pr-4">
                              <div className="font-semibold text-white">{f.displayName}</div>
                              <div className="text-[10px] text-[#9CA0A8]">
                                {f.category}
                                {f.dependsOn?.length ? ` • Requires: ${f.dependsOn.join(', ')}` : ''}
                                {f.supportedByCode === false ? ' • Not implemented in code' : ''}
                              </div>
                            </td>
                            {plans.map((p) => {
                              const enabled = (matrixDraft[p._id] || []).includes(f.key);
                              const unsupported = f.supportedByCode === false;
                              return (
                                <td key={p._id} className="py-2.5 px-3 text-center">
                                  <button
                                    type="button"
                                    disabled={unsupported}
                                    onClick={() => toggleMatrixFeature(p._id, f.key)}
                                    aria-label={`Toggle ${f.displayName} for ${p.name}`}
                                    className={`inline-flex h-7 w-14 items-center justify-center rounded-lg border text-[11px] font-bold transition-colors ${
                                      unsupported
                                        ? 'border-[#2A2A32] bg-[#141417] text-[#6B7280] cursor-not-allowed'
                                        : enabled
                                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 cursor-pointer'
                                          : 'border-[#2A2A32] bg-[#111114] text-[#9CA0A8] hover:border-[#F24B3D] cursor-pointer'
                                    }`}
                                  >
                                    {enabled ? 'ON' : 'OFF'}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Empty / No Results (Registry Tab) */}
          {activeTab === 'REGISTRY' && (features.length === 0 ? (
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-8 text-center text-xs text-[#9CA0A8]">
              No platform features have been configured yet.
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-8 text-center space-y-3">
              <p className="text-sm font-bold text-white">No features found</p>
              <p className="text-xs text-[#9CA0A8]">Try clearing your search or filters.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('ALL');
                  setCategoryFilter('ALL');
                  setCoverageFilter('ALL');
                }}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-4 py-2 text-xs font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
              >
                Clear search
              </button>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                      <th className="py-2.5 pr-3">Feature</th>
                      <th className="py-2.5 pr-3">Key</th>
                      <th className="py-2.5 pr-3">Category</th>
                      <th className="py-2.5 pr-3 text-right">Plans</th>
                      <th className="py-2.5 pr-3 text-right">Tenants</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((f) => (
                      <tr key={f.key} className="border-b border-[#1E1E24] hover:bg-[#1E1E24] transition-colors">
                        <td className="py-3 pr-3">
                          <button
                            type="button"
                            onClick={() => setDetailFeature(f)}
                            className="text-left font-bold text-white hover:text-[#F24B3D] cursor-pointer"
                          >
                            {f.displayName}
                          </button>
                          <div className="text-[11px] text-[#9CA0A8] max-w-md truncate">{f.description}</div>
                        </td>
                        <td className="py-3 pr-3 font-mono text-[11px] text-[#9CA0A8]">{f.key}</td>
                        <td className="py-3 pr-3">
                          <span className="rounded-lg border border-[#2A2A32] bg-[#16161A] px-2 py-0.5 text-[11px] font-mono text-[#F24B3D]">
                            {f.category}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono">{f.plansCount ?? 0}</td>
                        <td className="py-3 pr-3 text-right font-mono">{f.tenantsCount ?? 0}</td>
                        <td className="py-3 pr-3">
                          <FeatureStatusBadge isActive={f.isActive} />
                        </td>
                        <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailFeature(f)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-white hover:border-[#F24B3D] cursor-pointer"
                          >
                            <Eye className="h-3 w-3" /> View
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(f)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" /> Edit
                          </button>
                          {f.isActive ? (
                            <button
                              type="button"
                              onClick={() => setStatusConfirm({ feature: f, nextActive: false })}
                              className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-400 cursor-pointer"
                            >
                              Deactivate
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setStatusConfirm({ feature: f, nextActive: true })}
                              className="rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[11px] text-emerald-400 cursor-pointer"
                            >
                              Activate
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Tablet Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
                {filtered.map((f) => (
                  <div key={f.key} className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-white">{f.displayName}</div>
                        <div className="font-mono text-[11px] text-[#9CA0A8]">{f.key} • {f.category}</div>
                      </div>
                      <FeatureStatusBadge isActive={f.isActive} />
                    </div>
                    <p className="text-[11px] text-[#9CA0A8]">{f.description}</p>
                    <div className="text-[11px] text-[#9CA0A8]">
                      {f.plansCount ?? 0} Plans • {f.tenantsCount ?? 0} Active Tenants
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setDetailFeature(f)}
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[11px] text-white cursor-pointer"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(f)}
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[11px] text-[#D0D0D0] cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusConfirm({ feature: f, nextActive: !f.isActive })}
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[11px] text-[#F24B3D] cursor-pointer"
                      >
                        {f.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ))}
        </>
      )}

      {/* Feature Detail Modal */}
      {detailFeature && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-[#2B2B2B] bg-[#16161A] p-6 space-y-5 text-xs my-8">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold uppercase text-white">{detailFeature.displayName}</h3>
                <div className="font-mono text-[11px] text-[#9CA0A8]">{detailFeature.key}</div>
              </div>
              <button
                type="button"
                onClick={() => setDetailFeature(null)}
                className="text-[#9CA0A8] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3">
                <div className="text-[11px] uppercase text-[#9CA0A8]">Category</div>
                <div className="mt-1 font-semibold text-white">{detailFeature.category}</div>
              </div>
              <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3">
                <div className="text-[11px] uppercase text-[#9CA0A8]">Status</div>
                <div className="mt-1">
                  <FeatureStatusBadge isActive={detailFeature.isActive} />
                </div>
              </div>
              <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3 col-span-2 sm:col-span-1">
                <div className="text-[11px] uppercase text-[#9CA0A8]">Updated</div>
                <div className="mt-1 text-white">{formatDate(detailFeature.updatedAt)}</div>
              </div>
            </div>

            <p className="text-[#C2C5CC]">{detailFeature.description}</p>

            {/* Plans Using Feature */}
            <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold uppercase text-white text-[11px]">
                  Plans Using This Feature ({detailFeature.plans?.length || 0})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setDetailFeature(null);
                    onNavigateSection('plans');
                  }}
                  className="text-[#F24B3D] font-semibold hover:underline cursor-pointer"
                >
                  Manage Plans →
                </button>
              </div>
              {(detailFeature.plans || []).length === 0 ? (
                <p className="text-[#9CA0A8]">Not currently assigned to any SaaS plan.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {detailFeature.plans.map((p) => (
                    <span
                      key={p._id}
                      className="rounded-lg border border-[#2A2A32] bg-[#16161A] px-2.5 py-1 font-semibold text-white"
                    >
                      {p.name} <span className="text-[11px] text-[#9CA0A8]">({p.status})</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Tenant Availability */}
            <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold uppercase text-white text-[11px]">
                  Tenant Availability ({detailFeature.tenants?.length || 0})
                </span>
                <span className="text-[11px] text-[#9CA0A8] inline-flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3 text-[#F24B3D]" /> Controlled by SaaS subscription plans
                </span>
              </div>
              {(detailFeature.tenants || []).length === 0 ? (
                <p className="text-[#9CA0A8]">No active subscribed tenants currently have this feature enabled.</p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {detailFeature.tenants.map((t) => (
                    <button
                      key={t.tenantId}
                      type="button"
                      onClick={() => {
                        setDetailFeature(null);
                        onOpenTenant(t.tenantId);
                      }}
                      className="w-full text-left flex items-center justify-between border-b border-[#202027] py-1.5 hover:text-[#F24B3D] cursor-pointer"
                    >
                      <span className="font-semibold text-white">
                        {t.name} {t.city ? `• ${t.city}` : ''}
                      </span>
                      <span className="font-mono text-[11px] text-emerald-400">
                        {t.planName} • Enabled
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Feature Modal */}
      {editingFeature && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handleEditSubmit}
            className="w-full max-w-lg rounded-2xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold uppercase text-white">Edit Platform Feature</h3>
              <button
                type="button"
                onClick={() => setEditingFeature(null)}
                className="text-[#9CA0A8] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">
                {formError}
              </div>
            )}

            <div>
              <label className="block text-[11px] uppercase text-[#9CA0A8] mb-1">
                Feature Key (Read-only)
              </label>
              <input
                disabled
                value={editingFeature.key}
                className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 font-mono text-[#9CA0A8] opacity-70"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase text-[#9CA0A8] mb-1">Display Name *</label>
              <input
                required
                value={editForm.displayName}
                onChange={(e) => setEditForm((f) => ({ ...f, displayName: e.target.value }))}
                className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase text-[#9CA0A8] mb-1">Category</label>
              <input
                required
                value={editForm.category}
                onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
                className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase text-[#9CA0A8] mb-1">Description</label>
              <textarea
                rows={3}
                value={editForm.description}
                onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingFeature(null)}
                className="rounded-xl border border-[#2A2A32] px-4 py-2 text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Activate / Deactivate Confirmation */}
      {statusConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold uppercase text-white">
              {statusConfirm.nextActive ? 'Activate' : 'Deactivate'} {statusConfirm.feature.displayName}?
            </h3>
            <p className="text-[#9CA0A8]">
              {statusConfirm.nextActive
                ? 'Reactivating this feature restores runtime access for all tenants whose SaaS plan includes it.'
                : 'Deactivating this feature disables runtime access globally across the platform while preserving all historical data, biometric mappings, and plan configurations.'}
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
                disabled={submitting}
                onClick={handleStatusConfirm}
                className="rounded-xl bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
