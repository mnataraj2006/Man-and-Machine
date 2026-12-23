import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  History,
  Info,
  Layers,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import platformService from '../../services/platformService';

const TABS = [
  { id: 'CATALOG', label: 'Feature Catalog' },
  { id: 'PLAN_ACCESS', label: 'Plan Access' },
  { id: 'OVERRIDES', label: 'Gym Overrides' },
];

const TAB_STORAGE_KEY = 'mm_platform_features_tab';

const OVERRIDE_REASON_PRESETS = [
  'Complimentary feature access',
  'Promotional trial',
  'Special customer arrangement',
  'Temporary support requirement',
  'Controlled restriction',
];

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

const toLocalDatetimeInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function FeaturesSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading Feature Management">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-20 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)]" />
        ))}
      </div>
      <div className="h-96 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)]" />
    </div>
  );
}

import { FeatureHistoryRollbackPanel } from './PlatformPhase2Panels.jsx';

export default function PlatformFeaturesView({
  features = [],
  plans = [],
  summary = null,
  loading,
  error,
  onRefresh,
  onSavePlanFeatures,
  onBulkSavePlanMatrix,
  onPreviewPlanChanges,
  onToggleStatus,
  onNavigateSection,
  onNotify,
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (() => {
    const fromUrl = String(searchParams.get('tab') || '').toUpperCase();
    if (TABS.some((t) => t.id === fromUrl)) return fromUrl;
    try {
      const saved = String(sessionStorage.getItem(TAB_STORAGE_KEY) || '').toUpperCase();
      if (TABS.some((t) => t.id === saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return 'PLAN_ACCESS';
  })();

  const [activeTab, setActiveTabState] = useState(initialTab);
  const setActiveTab = useCallback(
    (tabId) => {
      setActiveTabState(tabId);
      try {
        sessionStorage.setItem(TAB_STORAGE_KEY, tabId);
      } catch {
        // ignore
      }
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', tabId);
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  // =========================================================================
  // TAB 2: PLAN ACCESS MATRIX STATE
  // =========================================================================
  const [matrixDraft, setMatrixDraft] = useState({});
  const [matrixSearch, setMatrixSearch] = useState('');
  const [matrixCategory, setMatrixCategory] = useState('ALL');
  const [matrixAvailability, setMatrixAvailability] = useState('ALL');
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [matrixNotice, setMatrixNotice] = useState('');
  const [matrixSaving, setMatrixSaving] = useState(false);
  const [matrixPreview, setMatrixPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [changeNote, setChangeNote] = useState('');
  const [copySourcePlanId, setCopySourcePlanId] = useState('');
  const [bulkTargetPlanId, setBulkTargetPlanId] = useState('');
  const [mobileFocusPlanId, setMobileFocusPlanId] = useState('');

  useEffect(() => {
    const initial = {};
    for (const p of plans) {
      initial[p._id] = Array.isArray(p.enabledFeatures) ? [...p.enabledFeatures] : [];
    }
    setMatrixDraft(initial);
    setMatrixPreview(null);
    if (plans.length > 0) {
      setBulkTargetPlanId((prev) => (plans.some((p) => p._id === prev) ? prev : plans[0]._id));
      setMobileFocusPlanId((prev) => (plans.some((p) => p._id === prev) ? prev : plans[0]._id));
    }
    if (plans.length >= 2) {
      setCopySourcePlanId((prev) => (plans.some((p) => p._id === prev) ? prev : plans[0]._id));
    }
  }, [plans]);

  const featureByKey = useMemo(() => new Map(features.map((f) => [f.key, f])), [features]);

  const dirtyPlanIds = useMemo(() => {
    return plans
      .filter((p) => {
        const orig = new Set(p.enabledFeatures || []);
        const curr = new Set(matrixDraft[p._id] || []);
        if (orig.size !== curr.size) return true;
        for (const k of orig) {
          if (!curr.has(k)) return true;
        }
        return false;
      })
      .map((p) => p._id);
  }, [plans, matrixDraft]);

  const pendingChangesCount = useMemo(() => {
    let count = 0;
    for (const p of plans) {
      const orig = new Set(p.enabledFeatures || []);
      const curr = new Set(matrixDraft[p._id] || []);
      for (const k of curr) if (!orig.has(k)) count += 1;
      for (const k of orig) if (!curr.has(k)) count += 1;
    }
    return count;
  }, [plans, matrixDraft]);

  // Warn before browser refresh/close if unsaved matrix edits exist
  useEffect(() => {
    if (dirtyPlanIds.length === 0) return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirtyPlanIds.length]);

  const toggleMatrixFeature = useCallback(
    (planId, featureKey) => {
      const featMeta = featureByKey.get(featureKey);
      if (featMeta && featMeta.supportedByCode === false) {
        setMatrixNotice(`${featMeta.displayName} is not implemented yet and cannot be enabled.`);
        return;
      }
      if (featMeta && featMeta.isActive === false) {
        setMatrixNotice(`${featMeta.displayName} is globally disabled. Enable it in Feature Catalog first.`);
        return;
      }

      setMatrixNotice('');
      setMatrixDraft((prev) => {
        const current = new Set(prev[planId] || []);
        if (current.has(featureKey)) {
          if (featMeta?.isSystemCore) {
            setMatrixNotice(`${featMeta.displayName} is a core platform capability and must stay enabled.`);
            return prev;
          }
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
            setMatrixNotice(`Also disabled dependent features: ${removedDeps.join(', ')}.`);
          }
        } else {
          const addedDeps = [];
          const addWithDeps = (k) => {
            if (current.has(k)) return;
            const def = featureByKey.get(k);
            if (!def || def.supportedByCode === false || def.isActive === false) return;
            for (const dep of def.dependsOn || []) {
              if (!current.has(dep)) {
                addWithDeps(dep);
                const depDef = featureByKey.get(dep);
                addedDeps.push(depDef?.displayName || dep);
              }
            }
            current.add(k);
          };
          addWithDeps(featureKey);
          if (addedDeps.length > 0) {
            setMatrixNotice(`Automatically included required dependencies: ${Array.from(new Set(addedDeps)).join(', ')}.`);
          }
        }
        return { ...prev, [planId]: Array.from(current) };
      });
    },
    [featureByKey, features]
  );

  const handleBulkEnableOptional = () => {
    if (!bulkTargetPlanId) return;
    const enabled = features.filter((f) => f.isActive && f.supportedByCode !== false).map((f) => f.key);
    setMatrixDraft((prev) => ({ ...prev, [bulkTargetPlanId]: enabled }));
    const targetPlan = plans.find((p) => p._id === bulkTargetPlanId);
    setMatrixNotice(`Enabled all active features for ${targetPlan?.name || 'selected plan'} in draft.`);
  };

  const handleBulkDisableOptional = () => {
    if (!bulkTargetPlanId) return;
    const coreOnly = features.filter((f) => f.isSystemCore && f.isActive).map((f) => f.key);
    setMatrixDraft((prev) => ({ ...prev, [bulkTargetPlanId]: coreOnly }));
    const targetPlan = plans.find((p) => p._id === bulkTargetPlanId);
    setMatrixNotice(`Disabled all optional features for ${targetPlan?.name || 'selected plan'} in draft (core capabilities retained).`);
  };

  const handleCopyFromPlan = () => {
    if (!copySourcePlanId || !bulkTargetPlanId || copySourcePlanId === bulkTargetPlanId) return;
    const sourceList = [...(matrixDraft[copySourcePlanId] || [])];
    setMatrixDraft((prev) => ({ ...prev, [bulkTargetPlanId]: sourceList }));
    const src = plans.find((p) => p._id === copySourcePlanId);
    const dst = plans.find((p) => p._id === bulkTargetPlanId);
    setMatrixNotice(`Copied feature assignments from ${src?.name || 'source'} to ${dst?.name || 'target'} in draft.`);
  };

  const handleDiscardMatrix = () => {
    const reset = {};
    for (const p of plans) {
      reset[p._id] = Array.isArray(p.enabledFeatures) ? [...p.enabledFeatures] : [];
    }
    setMatrixDraft(reset);
    setMatrixPreview(null);
    setMatrixNotice('Unsaved draft changes discarded.');
  };

  const handleReviewAndSave = async () => {
    if (!onPreviewPlanChanges || dirtyPlanIds.length === 0) return;
    setPreviewLoading(true);
    setMatrixNotice('');
    try {
      const previews = await Promise.all(
        dirtyPlanIds.map(async (pid) => {
          const plan = plans.find((p) => p._id === pid);
          const preview = await onPreviewPlanChanges(pid, matrixDraft[pid] || []);
          return {
            planId: pid,
            planName: plan?.name || pid,
            expectedVersion: plan?.version,
            ...preview,
          };
        })
      );
      setMatrixPreview(previews);
    } catch (err) {
      setMatrixNotice(err.message || 'Unable to compute change impact preview.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirmMatrixSave = async () => {
    if (dirtyPlanIds.length === 0) return;
    setMatrixSaving(true);
    setMatrixNotice('');
    try {
      const updates = dirtyPlanIds.map((pid) => {
        const plan = plans.find((p) => p._id === pid);
        return {
          planId: pid,
          enabledFeatures: matrixDraft[pid] || [],
          expectedVersion: plan?.version,
        };
      });
      if (onBulkSavePlanMatrix) {
        await onBulkSavePlanMatrix(updates, changeNote || 'Updated via Feature Management Plan Access matrix');
      } else if (onSavePlanFeatures) {
        for (const u of updates) {
          await onSavePlanFeatures(u.planId, u.enabledFeatures, changeNote || 'Updated via Plan Access matrix');
        }
      }
      setMatrixPreview(null);
      setChangeNote('');
      setMatrixNotice('Plan feature assignments saved and synced.');
    } catch (err) {
      setMatrixNotice(err.message || 'Failed to save plan feature assignments.');
    } finally {
      setMatrixSaving(false);
    }
  };

  const categories = useMemo(
    () => Array.from(new Set(features.map((f) => f.category).filter(Boolean))).sort(),
    [features]
  );

  const groupedMatrixFeatures = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    const filteredList = features.filter((f) => {
      if (matrixCategory !== 'ALL' && f.category !== matrixCategory) return false;
      if (matrixAvailability === 'ACTIVE' && !f.isActive) return false;
      if (matrixAvailability === 'INACTIVE' && f.isActive) return false;
      if (onlyDifferences && plans.length > 1) {
        const states = plans.map((p) => (matrixDraft[p._id] || []).includes(f.key));
        if (states.every((v) => v === states[0])) return false;
      }
      if (!q) return true;
      return (
        String(f.displayName || '').toLowerCase().includes(q) ||
        String(f.description || '').toLowerCase().includes(q) ||
        String(f.category || '').toLowerCase().includes(q)
      );
    });

    const groups = new Map();
    for (const f of filteredList) {
      const cat = f.category || 'Other';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(f);
    }
    return Array.from(groups.entries());
  }, [features, matrixSearch, matrixCategory, matrixAvailability, onlyDifferences, plans, matrixDraft]);

  // =========================================================================
  // TAB 1: FEATURE CATALOG STATE
  // =========================================================================
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('ALL');
  const [catalogAvailability, setCatalogAvailability] = useState('ALL');
  const [catalogSort, setCatalogSort] = useState('CATEGORY');
  const [detailFeature, setDetailFeature] = useState(null);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const list = features.filter((f) => {
      if (catalogCategory !== 'ALL' && f.category !== catalogCategory) return false;
      if (catalogAvailability === 'ACTIVE' && !f.isActive) return false;
      if (catalogAvailability === 'INACTIVE' && f.isActive) return false;
      if (!q) return true;
      return (
        String(f.displayName || '').toLowerCase().includes(q) ||
        String(f.description || '').toLowerCase().includes(q) ||
        String(f.category || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (catalogSort === 'NAME') {
      sorted.sort((a, b) => String(a.displayName || '').localeCompare(String(b.displayName || '')));
    } else if (catalogSort === 'PLANS') {
      sorted.sort((a, b) => Number(b.plansCount || 0) - Number(a.plansCount || 0));
    } else if (catalogSort === 'GYMS') {
      sorted.sort((a, b) => Number(b.tenantsCount || 0) - Number(a.tenantsCount || 0));
    } else {
      sorted.sort((a, b) => {
        const c = String(a.category || '').localeCompare(String(b.category || ''));
        return c !== 0 ? c : Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
      });
    }
    return sorted;
  }, [features, catalogSearch, catalogCategory, catalogAvailability, catalogSort]);

  const handleConfirmStatusToggle = async () => {
    if (!statusConfirm || !onToggleStatus) return;
    setStatusSubmitting(true);
    try {
      await onToggleStatus(statusConfirm.feature.key, statusConfirm.nextActive);
      if (detailFeature?.key === statusConfirm.feature.key) {
        setDetailFeature((prev) => (prev ? { ...prev, isActive: statusConfirm.nextActive } : null));
      }
      setStatusConfirm(null);
    } catch (err) {
      onNotify?.('error', err.message || 'Unable to update feature status.');
    } finally {
      setStatusSubmitting(false);
    }
  };

  // =========================================================================
  // TAB 3: GYM OVERRIDES STATE (SERVER-SIDE SEARCH + PAGINATION)
  // =========================================================================
  const [gymSearchInput, setGymSearchInput] = useState('');
  const [gymSearchQuery, setGymSearchQuery] = useState('');
  const [gymPage, setGymPage] = useState(1);
  const [gymsList, setGymsList] = useState([]);
  const [gymsPagination, setGymsPagination] = useState({ total: 0, page: 1, totalPages: 1 });
  const [gymsLoading, setGymsLoading] = useState(false);
  const [gymsError, setGymsError] = useState('');

  const [selectedGymId, setSelectedGymId] = useState('');
  const [gymDetail, setGymDetail] = useState(null);
  const [gymDetailLoading, setGymDetailLoading] = useState(false);
  const [gymDetailError, setGymDetailError] = useState('');
  const [overrideModal, setOverrideModal] = useState(null);
  const [overrideForm, setOverrideForm] = useState({
    mode: 'GRANT',
    durationType: 'PERMANENT',
    startsAt: '',
    expiresAt: '',
    reason: '',
  });
  const [overrideSaving, setOverrideSaving] = useState(false);
  const [overrideError, setOverrideError] = useState('');

  const gymsAbortRef = useRef(null);
  const gymDetailAbortRef = useRef(null);

  // Debounce gym search
  useEffect(() => {
    const t = setTimeout(() => {
      setGymPage(1);
      setGymSearchQuery(gymSearchInput.trim());
    }, 280);
    return () => clearTimeout(t);
  }, [gymSearchInput]);

  const loadGyms = useCallback(async () => {
    if (activeTab !== 'OVERRIDES') return;
    if (gymsAbortRef.current) gymsAbortRef.current.abort();
    const controller = new AbortController();
    gymsAbortRef.current = controller;
    setGymsLoading(true);
    setGymsError('');
    try {
      const res = await platformService.searchOverrideGyms(
        { search: gymSearchQuery, page: gymPage, limit: 8 },
        controller.signal
      );
      setGymsList(res.gyms || []);
      setGymsPagination(res.pagination || { total: 0, page: 1, totalPages: 1 });
      if (!selectedGymId && res.gyms?.length > 0) {
        setSelectedGymId(res.gyms[0].tenantId);
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setGymsError(err.message || 'Unable to load gyms.');
      }
    } finally {
      setGymsLoading(false);
    }
  }, [activeTab, gymSearchQuery, gymPage, selectedGymId]);

  useEffect(() => {
    loadGyms();
    return () => gymsAbortRef.current?.abort();
  }, [loadGyms]);

  const loadGymDetail = useCallback(async (tenantId) => {
    if (!tenantId) {
      setGymDetail(null);
      return;
    }
    if (gymDetailAbortRef.current) gymDetailAbortRef.current.abort();
    const controller = new AbortController();
    gymDetailAbortRef.current = controller;
    setGymDetailLoading(true);
    setGymDetailError('');
    try {
      const res = await platformService.getTenantFeatureOverrides(tenantId, controller.signal);
      setGymDetail(res);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setGymDetailError(err.message || 'Unable to load gym entitlements.');
      }
    } finally {
      setGymDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'OVERRIDES' && selectedGymId) {
      loadGymDetail(selectedGymId);
    }
    return () => gymDetailAbortRef.current?.abort();
  }, [activeTab, selectedGymId, loadGymDetail]);

  const openOverrideModal = (row) => {
    setOverrideError('');
    setOverrideModal(row);
    const hasOverride = row.overrideMode === 'GRANT' || row.overrideMode === 'RESTRICT';
    setOverrideForm({
      mode: hasOverride ? row.overrideMode : row.planIncluded ? 'RESTRICT' : 'GRANT',
      durationType: row.expiresAt ? 'TEMPORARY' : 'PERMANENT',
      startsAt: toLocalDatetimeInput(row.startsAt),
      expiresAt: toLocalDatetimeInput(row.expiresAt),
      reason: row.overrideReason || '',
    });
  };

  const handleSaveOverride = async (e) => {
    e.preventDefault();
    if (!overrideModal || !selectedGymId) return;
    setOverrideError('');
    if (overrideForm.mode !== 'PLAN_DEFAULT' && overrideForm.reason.trim().length < 3) {
      setOverrideError('Please enter a brief reason (at least 3 characters).');
      return;
    }
    if (overrideForm.mode !== 'PLAN_DEFAULT' && overrideForm.durationType === 'TEMPORARY' && !overrideForm.expiresAt) {
      setOverrideError('Please choose an expiration date for a temporary override.');
      return;
    }

    setOverrideSaving(true);
    try {
      const payload = {
        featureKey: overrideModal.key,
        mode: overrideForm.mode,
        reason: overrideForm.reason.trim(),
        startsAt:
          overrideForm.mode !== 'PLAN_DEFAULT' && overrideForm.durationType === 'TEMPORARY' && overrideForm.startsAt
            ? new Date(overrideForm.startsAt).toISOString()
            : null,
        expiresAt:
          overrideForm.mode !== 'PLAN_DEFAULT' && overrideForm.durationType === 'TEMPORARY' && overrideForm.expiresAt
            ? new Date(overrideForm.expiresAt).toISOString()
            : null,
      };
      const updated = await platformService.updateTenantFeatureOverride(selectedGymId, payload);
      setGymDetail(updated);
      setOverrideModal(null);
      onNotify?.('success', `Updated ${overrideModal.displayName} for ${updated.gym?.name || 'gym'}.`);
      loadGyms();
      onRefresh?.();
    } catch (err) {
      setOverrideError(err.message || 'Unable to save override.');
    } finally {
      setOverrideSaving(false);
    }
  };

  if (loading && features.length === 0) return <FeaturesSkeleton />;

  const totalFeatures = summary?.totalFeatures ?? features.length;
  const activeFeatures = summary?.activeFeatures ?? features.filter((f) => f.isActive).length;
  const totalPlans = summary?.totalPlans ?? plans.length;
  const gymsWithOverrides = summary?.gymsWithOverrides ?? 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">Feature Management</h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
            Manage feature availability across subscription plans and individual gyms.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onNavigateSection && (
            <button
              type="button"
              onClick={() => onNavigateSection('plans')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Subscription Plans</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-400">
          {error}
        </div>
      )}

      {/* Compact Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Total Features</div>
          <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">{totalFeatures}</div>
        </div>
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Active Features</div>
          <div className="text-xl font-bold text-emerald-400 mt-0.5 tabular-nums">{activeFeatures}</div>
        </div>
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Subscription Plans</div>
          <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">{totalPlans}</div>
        </div>
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Gyms with Overrides</div>
          <div className="text-xl font-bold text-amber-400 mt-0.5 tabular-nums">{gymsWithOverrides}</div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-[var(--border-primary)] flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="Feature management sections">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-[#D62E1F] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
              {tab.id === 'PLAN_ACCESS' && pendingChangesCount > 0 && (
                <span className="ml-2 inline-flex items-center justify-center rounded-md bg-[#D62E1F] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {pendingChangesCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 2 (DEFAULT): PLAN ACCESS MATRIX                                 */}
      {/* =================================================================== */}
      {activeTab === 'PLAN_ACCESS' && (
        <div className="space-y-4">
          {/* Search, Filter & Scoped Bulk Controls */}
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
              <div className="md:col-span-4 relative">
                <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={matrixSearch}
                  onChange={(e) => setMatrixSearch(e.target.value)}
                  placeholder="Search features..."
                  aria-label="Search features in plan access matrix"
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)] placeholder-[#9CA0A8]"
                />
              </div>
              <div className="md:col-span-3">
                <select
                  value={matrixCategory}
                  onChange={(e) => setMatrixCategory(e.target.value)}
                  aria-label="Filter by category"
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="ALL">All Categories</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <select
                  value={matrixAvailability}
                  onChange={(e) => setMatrixAvailability(e.target.value)}
                  aria-label="Filter by availability"
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="ACTIVE">Active Only</option>
                  <option value="INACTIVE">Inactive Only</option>
                </select>
              </div>
              <label className="md:col-span-3 inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none px-1">
                <input
                  type="checkbox"
                  checked={onlyDifferences}
                  onChange={(e) => setOnlyDifferences(e.target.checked)}
                  className="h-4 w-4 accent-[#D62E1F] rounded"
                />
                <span>Show plan differences only</span>
              </label>
            </div>

            {plans.length > 0 && (
              <div className="pt-2.5 border-t border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[var(--text-muted)] font-medium">Bulk edit plan:</span>
                  <select
                    value={bulkTargetPlanId}
                    onChange={(e) => setBulkTargetPlanId(e.target.value)}
                    aria-label="Select plan for bulk action"
                    className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    {plans.map((p) => (
                      <option key={p._id} value={p._id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleBulkEnableOptional}
                    className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    Enable All Active
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkDisableOptional}
                    className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    Disable Optional
                  </button>
                </div>

                {plans.length >= 2 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[var(--text-muted)]">Copy from:</span>
                    <select
                      value={copySourcePlanId}
                      onChange={(e) => setCopySourcePlanId(e.target.value)}
                      aria-label="Source plan to copy features from"
                      className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      {plans.map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={copySourcePlanId === bulkTargetPlanId}
                      onClick={handleCopyFromPlan}
                      className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      Apply Copy
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {matrixNotice && (
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300 flex items-center justify-between gap-3">
              <span>{matrixNotice}</span>
              <button
                type="button"
                onClick={() => setMatrixNotice('')}
                className="text-xs font-medium underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Mobile Single-Plan Selector (< 640px) */}
          {plans.length > 0 && (
            <div className="sm:hidden flex items-center justify-between gap-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2.5">
              <span className="text-xs font-medium text-[var(--text-muted)]">Editing Plan:</span>
              <select
                value={mobileFocusPlanId}
                onChange={(e) => setMobileFocusPlanId(e.target.value)}
                aria-label="Select plan to edit on mobile"
                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
              >
                {plans.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} ({p.subscribersCount || 0} gyms)
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Plan Comparison Matrix Table */}
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
            <div className="overflow-x-auto max-h-[68vh]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 z-20 bg-[var(--bg-secondary)] border-b border-[var(--border-primary)]">
                  <tr>
                    <th className="sticky left-0 z-30 bg-[var(--bg-secondary)] px-4 py-3 font-semibold text-[var(--text-secondary)] min-w-[230px] border-r border-[var(--border-secondary)]">
                      Feature
                    </th>
                    {plans.map((plan) => {
                      const isDirty = dirtyPlanIds.includes(plan._id);
                      const isMobileVisible = plan._id === mobileFocusPlanId;
                      return (
                        <th
                          key={plan._id}
                          className={`${isMobileVisible ? 'table-cell' : 'hidden sm:table-cell'} px-4 py-3 text-center min-w-[140px]`}
                        >
                          <div className="font-semibold text-[var(--text-primary)]">
                            {plan.name}
                            {isDirty && <span className="ml-1.5 text-[#F24B3D]">*</span>}
                          </div>
                          <div className="text-[11px] font-normal text-[var(--text-muted)] mt-0.5">
                            {plan.subscribersCount || 0} active {plan.subscribersCount === 1 ? 'gym' : 'gyms'}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {groupedMatrixFeatures.length === 0 ? (
                    <tr>
                      <td colSpan={Math.max(2, plans.length + 1)} className="px-4 py-10 text-center text-[var(--text-muted)]">
                        No features match your current filter.
                      </td>
                    </tr>
                  ) : (
                    groupedMatrixFeatures.map(([categoryName, categoryFeatures]) => (
                      <React.Fragment key={categoryName}>
                        <tr className="bg-[var(--bg-secondary)]/60">
                          <td
                            colSpan={Math.max(2, plans.length + 1)}
                            className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
                          >
                            {categoryName}
                          </td>
                        </tr>
                        {categoryFeatures.map((feature) => {
                          const isDisabledGlobally = feature.supportedByCode === false || feature.isActive === false;
                          return (
                            <tr key={feature.key} className="hover:bg-[var(--bg-elevated)]/50">
                              <td className="sticky left-0 z-10 bg-[var(--bg-card)] px-4 py-2.5 border-r border-[var(--border-secondary)]">
                                <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                                  <span>{feature.displayName}</span>
                                  {feature.isSystemCore && (
                                    <span
                                      title="Protected core platform capability"
                                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[var(--text-muted)] border border-[var(--border-primary)] rounded px-1.5 py-0.5"
                                    >
                                      <Lock className="h-2.5 w-2.5" />
                                      Core
                                    </span>
                                  )}
                                  {isDisabledGlobally && (
                                    <span className="text-[10px] text-amber-400">(Unavailable)</span>
                                  )}
                                </div>
                                {(feature.dependsOn || []).length > 0 && (
                                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                    Requires:{' '}
                                    {feature.dependsOn
                                      .map((depKey) => featureByKey.get(depKey)?.displayName || depKey)
                                      .join(', ')}
                                  </div>
                                )}
                              </td>
                              {plans.map((plan) => {
                                const origIncluded = (plan.enabledFeatures || []).includes(feature.key);
                                const draftIncluded = (matrixDraft[plan._id] || []).includes(feature.key);
                                const changed = origIncluded !== draftIncluded;
                                const locked = isDisabledGlobally || (feature.isSystemCore && draftIncluded);
                                const isMobileVisible = plan._id === mobileFocusPlanId;
                                return (
                                  <td
                                    key={`${plan._id}-${feature.key}`}
                                    className={`${isMobileVisible ? 'table-cell' : 'hidden sm:table-cell'} px-4 py-2.5 text-center ${
                                      changed ? 'bg-[#D62E1F]/10' : ''
                                    }`}
                                  >
                                    <label className="inline-flex items-center justify-center gap-2 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={draftIncluded}
                                        disabled={locked}
                                        onChange={() => toggleMatrixFeature(plan._id, feature.key)}
                                        aria-label={`${draftIncluded ? 'Enabled' : 'Disabled'} ${feature.displayName} for ${plan.name}`}
                                        className="h-4 w-4 accent-[#D62E1F] rounded cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                      />
                                      <span
                                        className={`text-[11px] font-medium ${
                                          draftIncluded ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                                        }`}
                                      >
                                        {draftIncluded ? 'Enabled' : 'Disabled'}
                                      </span>
                                    </label>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sticky Unsaved Draft Action Bar */}
          {pendingChangesCount > 0 && (
            <div className="sticky bottom-3 z-30 rounded-md border border-[#F24B3D]/50 bg-[var(--bg-card)] px-4 py-3 shadow-lg flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-primary)]">
                <strong className="font-semibold">{pendingChangesCount}</strong> unsaved{' '}
                {pendingChangesCount === 1 ? 'change' : 'changes'} across{' '}
                <strong className="font-semibold">{dirtyPlanIds.length}</strong>{' '}
                {dirtyPlanIds.length === 1 ? 'plan' : 'plans'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDiscardMatrix}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Discard Changes</span>
                </button>
                <button
                  type="button"
                  disabled={previewLoading}
                  onClick={handleReviewAndSave}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B82417] disabled:opacity-60 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{previewLoading ? 'Calculating Impact...' : 'Review & Save Changes'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 1: FEATURE CATALOG                                              */}
      {/* =================================================================== */}
      {activeTab === 'CATALOG' && (
        <div className="space-y-4">
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
            <div className="lg:col-span-5 relative">
              <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search by feature name or description..."
                aria-label="Search feature catalog"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)] placeholder-[#9CA0A8]"
              />
            </div>
            <div className="lg:col-span-3">
              <select
                value={catalogCategory}
                onChange={(e) => setCatalogCategory(e.target.value)}
                aria-label="Filter catalog by category"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="ALL">All Categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="lg:col-span-2">
              <select
                value={catalogAvailability}
                onChange={(e) => setCatalogAvailability(e.target.value)}
                aria-label="Filter catalog by availability"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="ALL">All Availability</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </div>
            <div className="lg:col-span-2">
              <select
                value={catalogSort}
                onChange={(e) => setCatalogSort(e.target.value)}
                aria-label="Sort feature catalog"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="CATEGORY">Sort: Category</option>
                <option value="NAME">Sort: Name</option>
                <option value="PLANS">Sort: Plans</option>
                <option value="GYMS">Sort: Gyms</option>
              </select>
            </div>
          </div>

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Feature Name</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold">Availability</th>
                    <th className="px-4 py-3 font-semibold">Included Plans</th>
                    <th className="px-4 py-3 font-semibold text-right">Gyms with Access</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {filteredCatalog.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-[var(--text-muted)]">
                        No features match your filters.
                      </td>
                    </tr>
                  ) : (
                    filteredCatalog.map((f) => (
                      <tr
                        key={f.key}
                        onClick={() => {
                          setShowTechDetails(false);
                          setDetailFeature(f);
                        }}
                        className="hover:bg-[var(--bg-elevated)]/60 cursor-pointer"
                      >
                        <td className="px-4 py-3 max-w-xs">
                          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                            <span>{f.displayName}</span>
                            {f.isSystemCore && (
                              <Lock className="h-3 w-3 text-[var(--text-muted)]" aria-label="Protected core capability" />
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{f.description}</div>
                        </td>
                        <td className="px-4 py-3 text-[var(--text-secondary)] whitespace-nowrap">{f.category}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              f.isActive ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${f.isActive ? 'bg-emerald-400' : 'bg-[#9CA0A8]'}`}
                            />
                            {f.isActive ? 'Active' : f.supportedByCode === false ? 'Planned' : 'Inactive'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[var(--text-secondary)]">
                          {(f.plans || []).length > 0 ? f.plans.map((p) => p.name).join(', ') : 'None'}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-[var(--text-primary)] tabular-nums">
                          {f.tenantsCount ?? 0}
                        </td>
                        <td
                          className="px-4 py-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setShowTechDetails(false);
                                setDetailFeature(f);
                              }}
                              className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              Details
                            </button>
                            {!f.isSystemCore && f.supportedByCode !== false && (
                              <button
                                type="button"
                                onClick={() => setStatusConfirm({ feature: f, nextActive: !f.isActive })}
                                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                {f.isActive ? 'Disable' : 'Enable'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: GYM OVERRIDES                                                */}
      {/* =================================================================== */}
      {activeTab === 'OVERRIDES' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Searchable Paginated Gym Selector */}
          <div className="lg:col-span-4 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Select Registered Gym</h2>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Search by gym name, slug, city, or owner name/email.
              </p>
            </div>

            <div className="relative">
              <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={gymSearchInput}
                onChange={(e) => setGymSearchInput(e.target.value)}
                placeholder="Search gyms..."
                aria-label="Search registered gyms"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)] placeholder-[#9CA0A8]"
              />
            </div>

            {gymsError && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-400">
                {gymsError}
              </div>
            )}

            <div className="divide-y divide-[var(--border-secondary)] border border-[var(--border-secondary)] rounded-lg overflow-hidden">
              {gymsLoading ? (
                <div className="p-4 text-xs text-[var(--text-muted)]">Searching gyms...</div>
              ) : gymsList.length === 0 ? (
                <div className="p-4 text-xs text-[var(--text-muted)]">No matching gyms found.</div>
              ) : (
                gymsList.map((g) => {
                  const selected = String(g.tenantId) === String(selectedGymId);
                  return (
                    <button
                      key={g.tenantId}
                      type="button"
                      onClick={() => setSelectedGymId(g.tenantId)}
                      className={`w-full text-left px-3 py-2.5 transition-colors cursor-pointer ${
                        selected ? 'bg-[#D62E1F]/12 border-l-2 border-l-[#D62E1F]' : 'hover:bg-[var(--bg-elevated)]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">{g.name}</span>
                        {g.activeOverridesCount > 0 && (
                          <span className="text-[10px] font-semibold text-amber-400 shrink-0">
                            {g.activeOverridesCount} {g.activeOverridesCount === 1 ? 'override' : 'overrides'}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate">{g.planName}</span>
                        <span>{g.subscriptionStatus}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>
                Page {gymsPagination.page} of {gymsPagination.totalPages} ({gymsPagination.total} total)
              </span>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={gymPage <= 1 || gymsLoading}
                  onClick={() => setGymPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous gyms page"
                  className="p-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={gymPage >= (gymsPagination.totalPages || 1) || gymsLoading}
                  onClick={() => setGymPage((p) => p + 1)}
                  aria-label="Next gyms page"
                  className="p-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Selected Gym Effective Access + History */}
          <div className="lg:col-span-8 space-y-4">
            {!selectedGymId ? (
              <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
                Select a gym from the list to review its subscription entitlements and manage overrides.
              </div>
            ) : gymDetailLoading ? (
              <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
                Loading gym entitlements...
              </div>
            ) : gymDetailError ? (
              <div className="rounded-md border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-400">
                {gymDetailError}
              </div>
            ) : gymDetail ? (
              <>
                {/* Selected Gym Summary */}
                <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-[#F24B3D]" />
                      <h2 className="text-base font-bold text-[var(--text-primary)]">{gymDetail.gym.name}</h2>
                      {gymDetail.gym.city && (
                        <span className="text-xs text-[var(--text-muted)]">· {gymDetail.gym.city}</span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-1">
                      Plan: <strong className="text-[var(--text-primary)]">{gymDetail.gym.planName}</strong> · Status:{' '}
                      <strong className="text-[var(--text-primary)]">{gymDetail.gym.subscriptionStatus}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <div>
                      <div className="text-[11px] text-[var(--text-muted)]">Effective Features</div>
                      <div className="font-bold text-[var(--text-primary)] tabular-nums">{gymDetail.gym.effectiveFeaturesCount}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--text-muted)]">Active Overrides</div>
                      <div className="font-bold text-amber-400 tabular-nums">{gymDetail.gym.activeOverridesCount}</div>
                    </div>
                  </div>
                </div>

                {/* Effective Feature Access Table */}
                <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--border-secondary)] flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Effective Feature Access
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[var(--text-muted)]">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Feature</th>
                          <th className="px-4 py-2.5 font-semibold">Plan Access</th>
                          <th className="px-4 py-2.5 font-semibold">Override</th>
                          <th className="px-4 py-2.5 font-semibold">Effective Access</th>
                          <th className="px-4 py-2.5 font-semibold">Expiry</th>
                          <th className="px-4 py-2.5 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-secondary)]">
                        {(gymDetail.features || []).map((row) => (
                          <tr key={row.key} className="hover:bg-[var(--bg-elevated)]/50">
                            <td className="px-4 py-2.5">
                              <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                                <span>{row.displayName}</span>
                                {row.isSystemCore && <Lock className="h-3 w-3 text-[var(--text-muted)]" />}
                              </div>
                              {row.blockedReason && (
                                <div className="text-[11px] text-amber-400 mt-0.5">{row.blockedReason}</div>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                              {row.planIncluded ? 'Included' : 'Not Included'}
                            </td>
                            <td className="px-4 py-2.5">
                              {row.overrideStatus === 'NONE' && <span className="text-[var(--text-muted)]">None</span>}
                              {row.overrideStatus === 'ACTIVE' && row.overrideMode === 'GRANT' && (
                                <span className="font-medium text-emerald-400">Granted</span>
                              )}
                              {row.overrideStatus === 'ACTIVE' && row.overrideMode === 'RESTRICT' && (
                                <span className="font-medium text-red-400">Restricted</span>
                              )}
                              {row.overrideStatus === 'SCHEDULED' && (
                                <span className="font-medium text-sky-400">Scheduled ({row.overrideMode})</span>
                              )}
                              {row.overrideStatus === 'EXPIRED' && (
                                <span className="text-[var(--text-muted)]">Expired</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`font-semibold ${
                                  row.effectiveEnabled ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {row.effectiveEnabled ? 'Enabled' : 'Disabled'}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-[var(--text-muted)] whitespace-nowrap">
                              {row.expiresAt ? formatDate(row.expiresAt) : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={!gymDetail.gym.hasSubscription}
                                onClick={() => openOverrideModal(row)}
                                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                              >
                                {row.overrideStatus === 'ACTIVE' || row.overrideStatus === 'SCHEDULED'
                                  ? 'Edit'
                                  : 'Manage'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Override Audit History */}
                <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--border-secondary)] flex items-center gap-2">
                    <History className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Override Audit History
                    </h3>
                  </div>
                  {(gymDetail.history || []).length === 0 ? (
                    <div className="p-4 text-xs text-[var(--text-muted)]">No override history recorded for this gym yet.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[var(--text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">Feature</th>
                            <th className="px-4 py-2.5 font-semibold">Previous</th>
                            <th className="px-4 py-2.5 font-semibold">New</th>
                            <th className="px-4 py-2.5 font-semibold">Reason</th>
                            <th className="px-4 py-2.5 font-semibold">Changed By</th>
                            <th className="px-4 py-2.5 font-semibold">Date</th>
                            <th className="px-4 py-2.5 font-semibold">Expiry</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-secondary)]">
                          {gymDetail.history.map((h, idx) => (
                            <tr key={`${h.featureKey}-${idx}`}>
                              <td className="px-4 py-2.5 font-medium text-[var(--text-primary)]">{h.featureName}</td>
                              <td className="px-4 py-2.5 text-[var(--text-muted)]">{h.previousAccess || '—'}</td>
                              <td className="px-4 py-2.5 font-medium text-[var(--text-secondary)]">{h.newAccess || '—'}</td>
                              <td className="px-4 py-2.5 text-[var(--text-secondary)]">{h.reason || '—'}</td>
                              <td className="px-4 py-2.5 text-[var(--text-muted)]">{h.actorName || 'Platform Admin'}</td>
                              <td className="px-4 py-2.5 text-[var(--text-muted)] whitespace-nowrap">{formatDateTime(h.timestamp)}</td>
                              <td className="px-4 py-2.5 text-[var(--text-muted)] whitespace-nowrap">{formatDate(h.expiresAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* FEATURE DETAILS SLIDE-OVER PANEL                                    */}
      {/* =================================================================== */}
      {detailFeature && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70 "
          role="dialog"
          aria-modal="true"
          aria-label={`${detailFeature.displayName} details`}
        >
          <div className="w-full max-w-lg bg-[var(--bg-card)] border-l border-[var(--border-primary)] h-full overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-medium text-[var(--text-muted)]">{detailFeature.category}</div>
                <h2 className="text-lg font-bold text-[var(--text-primary)] mt-0.5">{detailFeature.displayName}</h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailFeature(null)}
                aria-label="Close feature details"
                className="p-1.5 rounded-lg border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{detailFeature.description}</p>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">Global Availability</div>
                <div className={`font-semibold mt-0.5 ${detailFeature.isActive ? 'text-emerald-400' : 'text-[var(--text-muted)]'}`}>
                  {detailFeature.isActive ? 'Active' : detailFeature.supportedByCode === false ? 'Not Implemented' : 'Disabled'}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">Gyms with Effective Access</div>
                <div className="font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">{detailFeature.tenantsCount ?? 0}</div>
              </div>
            </div>

            {detailFeature.isSystemCore ? (
              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-secondary)] flex items-start gap-2">
                <Lock className="h-4 w-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
                <span>
                  This is a protected core platform capability required for authentication, tenant isolation, or financial record integrity. It cannot be disabled globally.
                </span>
              </div>
            ) : detailFeature.supportedByCode !== false ? (
              <div className="flex items-center justify-between rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 text-xs">
                <span className="text-[var(--text-secondary)]">Global platform switch</span>
                <button
                  type="button"
                  onClick={() => setStatusConfirm({ feature: detailFeature, nextActive: !detailFeature.isActive })}
                  className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  {detailFeature.isActive ? 'Disable Globally' : 'Enable Globally'}
                </button>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text-primary)]">Included Subscription Plans</div>
              {(detailFeature.plans || []).length === 0 ? (
                <div className="text-xs text-[var(--text-muted)]">Not assigned to any subscription plan.</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {detailFeature.plans.map((p) => (
                    <span
                      key={p._id}
                      className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
                    >
                      {p.name}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text-primary)]">Dependencies</div>
              {(detailFeature.dependsOn || []).length === 0 ? (
                <div className="text-xs text-[var(--text-muted)]">No prerequisite features required.</div>
              ) : (
                <div className="text-xs text-[var(--text-secondary)]">
                  Requires:{' '}
                  {detailFeature.dependsOn
                    .map((k) => featureByKey.get(k)?.displayName || k)
                    .join(', ')}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">Recent Changes</div>
              {(detailFeature.recentChanges || []).length === 0 ? (
                <div className="text-xs text-[var(--text-muted)]">No recent changes recorded.</div>
              ) : (
                <div className="space-y-1.5">
                  {detailFeature.recentChanges.map((rc, i) => (
                    <div key={i} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-2 text-[11px]">
                      <div className="flex items-center justify-between text-[var(--text-primary)] font-medium">
                        <span>{rc.action}</span>
                        <span className="text-[var(--text-muted)]">{formatDateTime(rc.createdAt)}</span>
                      </div>
                      {rc.reason && <div className="text-[var(--text-muted)] mt-0.5">{rc.reason}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Collapsed Advanced Technical Details */}
            <div className="border-t border-[var(--border-secondary)] pt-3">
              <button
                type="button"
                onClick={() => setShowTechDetails((v) => !v)}
                className="flex items-center justify-between w-full text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <span>Advanced technical details</span>
                <ChevronDown className={`h-4 w-4 transition-transform ${showTechDetails ? 'rotate-180' : ''}`} />
              </button>
              {showTechDetails && (
                <div className="mt-2.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 space-y-1.5 text-[11px] font-mono text-[var(--text-muted)]">
                  <div>Feature Key: {detailFeature.key}</div>
                  <div>Config Type: {detailFeature.configType || 'BOOLEAN'}</div>
                  <div>Supported By Code: {detailFeature.supportedByCode !== false ? 'true' : 'false'}</div>
                  <div>Last Updated: {formatDateTime(detailFeature.updatedAt)}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* CHANGE IMPACT PREVIEW MODAL (TAB 2)                                 */}
      {/* =================================================================== */}
      {matrixPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Review plan feature changes"
        >
          <div className="w-full max-w-2xl rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">Review Plan Access Changes</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Verify the impact on existing and future gym subscriptions before saving.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMatrixPreview(null)}
                aria-label="Close impact preview"
                className="p-1.5 rounded-lg border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              {matrixPreview.map((pv) => {
                const addedNames = (pv.addedFeatures || []).map((k) => featureByKey.get(k)?.displayName || k);
                const removedNames = (pv.removedFeatures || []).map((k) => featureByKey.get(k)?.displayName || k);
                return (
                  <div key={pv.planId} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-[var(--text-primary)]">
                        {pv.planName} (v{pv.currentVersion} → v{pv.nextVersion})
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {pv.affectedSubscribersCount} active{' '}
                        {pv.affectedSubscribersCount === 1 ? 'gym' : 'gyms'} on this plan
                      </span>
                    </div>

                    {addedNames.length > 0 && (
                      <div className="text-emerald-400">
                        <strong>Enabling:</strong> {addedNames.join(', ')}
                      </div>
                    )}
                    {removedNames.length > 0 && (
                      <div className="text-amber-400">
                        <strong>Disabling:</strong> {removedNames.join(', ')}
                      </div>
                    )}

                    <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-card)] p-2.5 text-[11px] text-[var(--text-secondary)] space-y-1">
                      <div>
                        • <strong>Future subscriptions:</strong> Will receive the updated feature set immediately upon signup or renewal.
                      </div>
                      <div>
                        • <strong>Existing subscriptions:</strong>{' '}
                        {pv.subscriberPolicy === 'APPLY_IMMEDIATELY'
                          ? `${pv.immediatelyAffectedCount} existing gym(s) will be updated immediately under this plan's Immediate policy.`
                          : `${pv.grandfatheredCount} existing gym(s) retain their grandfathered plan snapshot until renewal (${pv.subscriberPolicy}).`}
                      </div>
                      {pv.overriddenGymsCount > 0 && (
                        <div>
                          • <strong>Gym overrides:</strong> {pv.overriddenGymsCount} gym(s) on this plan have individual feature overrides that remain applicable.
                        </div>
                      )}
                    </div>

                    {pv.validation && !pv.validation.valid && (
                      <div className="rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-400">
                        {(pv.validation.errors || []).join(' ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Change summary (optional, recorded in audit log)
              </label>
              <input
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
                placeholder="e.g., Added Biometric Integration to Pro plan"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder-[#9CA0A8]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMatrixPreview(null)}
                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={matrixSaving || matrixPreview.some((p) => p.validation && !p.validation.valid)}
                onClick={handleConfirmMatrixSave}
                className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B82417] disabled:opacity-50 cursor-pointer"
              >
                {matrixSaving ? 'Saving Changes...' : 'Confirm & Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* GLOBAL FEATURE STATUS CONFIRMATION MODAL (TAB 1)                    */}
      {/* =================================================================== */}
      {statusConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm global feature status change"
        >
          <div className="w-full max-w-md rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {statusConfirm.nextActive ? 'Enable Feature Globally' : 'Disable Feature Globally'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {statusConfirm.nextActive
                ? `Enable "${statusConfirm.feature.displayName}" across GymOS so plans and gym overrides can grant access.`
                : `Disable "${statusConfirm.feature.displayName}" globally? All ${statusConfirm.feature.tenantsCount || 0} gym(s) currently using this feature will lose access immediately. Existing member, payment, invoice, and attendance records will be preserved.`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusConfirm(null)}
                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={statusSubmitting}
                onClick={handleConfirmStatusToggle}
                className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B82417] disabled:opacity-50 cursor-pointer"
              >
                {statusSubmitting ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* GYM OVERRIDE MODAL (TAB 3)                                          */}
      {/* =================================================================== */}
      {overrideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Manage override for ${overrideModal.displayName}`}
        >
          <form
            onSubmit={handleSaveOverride}
            className="w-full max-w-lg rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">Manage Feature Override</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {overrideModal.displayName} · {gymDetail?.gym?.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverrideModal(null)}
                aria-label="Close override modal"
                className="p-1.5 rounded-lg border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {overrideError && (
              <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
                {overrideError}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Access Rule</div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'PLAN_DEFAULT', label: 'Use Plan Default', disabled: false },
                  { id: 'GRANT', label: 'Grant Access', disabled: !overrideModal.globallyActive },
                  { id: 'RESTRICT', label: 'Restrict Access', disabled: overrideModal.isSystemCore },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => setOverrideForm((f) => ({ ...f, mode: opt.id }))}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      overrideForm.mode === opt.id
                        ? 'border-[#D62E1F] bg-[#D62E1F]/15 text-white'
                        : 'border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {overrideModal.isSystemCore && (
                <div className="text-[11px] text-[var(--text-muted)]">
                  Protected core capabilities cannot be restricted.
                </div>
              )}
            </div>

            {overrideForm.mode !== 'PLAN_DEFAULT' && (
              <>
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Duration</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setOverrideForm((f) => ({ ...f, durationType: 'PERMANENT', startsAt: '', expiresAt: '' }))}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                        overrideForm.durationType === 'PERMANENT'
                          ? 'border-[#D62E1F] bg-[#D62E1F]/15 text-white'
                          : 'border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Permanent
                    </button>
                    <button
                      type="button"
                      onClick={() => setOverrideForm((f) => ({ ...f, durationType: 'TEMPORARY' }))}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                        overrideForm.durationType === 'TEMPORARY'
                          ? 'border-[#D62E1F] bg-[#D62E1F]/15 text-white'
                          : 'border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Temporary (with Expiry)
                    </button>
                  </div>
                </div>

                {overrideForm.durationType === 'TEMPORARY' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Start Date (Optional)</label>
                      <input
                        type="datetime-local"
                        value={overrideForm.startsAt}
                        onChange={(e) => setOverrideForm((f) => ({ ...f, startsAt: e.target.value }))}
                        className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Expiration Date *</label>
                      <input
                        type="datetime-local"
                        required
                        value={overrideForm.expiresAt}
                        onChange={(e) => setOverrideForm((f) => ({ ...f, expiresAt: e.target.value }))}
                        className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Reason for Override *</label>
                  <input
                    required
                    value={overrideForm.reason}
                    onChange={(e) => setOverrideForm((f) => ({ ...f, reason: e.target.value }))}
                    placeholder="Enter business reason..."
                    className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder-[#9CA0A8]"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {OVERRIDE_REASON_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setOverrideForm((f) => ({ ...f, reason: preset }))}
                        className="rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setOverrideModal(null)}
                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={overrideSaving}
                className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B82417] disabled:opacity-50 cursor-pointer"
              >
                {overrideSaving ? 'Saving...' : 'Save Override'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Phase 2: Feature Configuration History & Rollback */}
      <div className="pt-4 border-t border-[var(--border-secondary)]">
        <FeatureHistoryRollbackPanel />
      </div>
    </div>
  );
}
