import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  SlidersHorizontal,
  Search,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Bell,
  LayoutGrid,
  ArrowUp,
  ArrowDown,
  BarChart3,
  Eye,
  ExternalLink,
  Lock,
  Undo2,
  X,
} from 'lucide-react';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import adminService from '../../services/adminService.js';
import { ADMIN_ROUTES } from '../../config/adminRoutes.js';
import { PageSkeleton, LoadingButton, ContentReveal } from '../../components/UI/LoadingSystem.jsx';
import {
  DASHBOARD_KPI_CATEGORIES,
  DASHBOARD_WIDGET_DEFINITIONS,
  METRIC_GROUPS,
  REMINDER_LIST_DEFINITIONS,
  REMINDER_CATEGORIES,
  CHART_DEFINITIONS,
  SECTION_DEFINITIONS,
  DASHBOARD_PRESETS,
  DEFAULT_DASHBOARD_VALUES_CLIENT,
  DEFAULT_REMINDER_LISTS_CLIENT,
  DEFAULT_CHARTS_CLIENT,
  DEFAULT_SECTIONS_CLIENT,
  DEFAULT_KPI_ORDER_CLIENT,
  DEFAULT_REMINDER_ORDER_CLIENT,
} from '../../config/dashboardWidgetRegistry.js';

const TABS = [
  { id: 'cards', label: 'Dashboard Cards', icon: LayoutGrid },
  { id: 'charts', label: 'Charts & Analytics', icon: BarChart3 },
  { id: 'reminders', label: 'Reminders & Alerts', icon: Bell },
  { id: 'layout', label: 'Layout & Preview', icon: Eye },
];

const WINDOW_PRESETS = [
  { value: 0, label: 'Today (0d)' },
  { value: 3, label: '3 days' },
  { value: 7, label: '7 days' },
  { value: 15, label: '15 days' },
  { value: 30, label: '30 days' },
];

const LIMIT_PRESETS = [5, 10, 15, 20];

function cloneConfig(cfg) {
  return JSON.parse(JSON.stringify(cfg));
}

export default function ValueConfiguration({ onNavigate }) {
  const { selectedBranch, branches, hasFeature } = useAdmin();
  const checkFeature = useCallback(
    (code) => (!code ? true : hasFeature ? hasFeature(code) : true),
    [hasFeature]
  );

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('cards');

  const [savedSnapshot, setSavedSnapshot] = useState(null);
  const [dashboardValues, setDashboardValues] = useState({ ...DEFAULT_DASHBOARD_VALUES_CLIENT });
  const [reminderLists, setReminderLists] = useState(() => cloneConfig(DEFAULT_REMINDER_LISTS_CLIENT));
  const [kpiOrder, setKpiOrder] = useState([...DEFAULT_KPI_ORDER_CLIENT]);
  const [charts, setCharts] = useState(() => cloneConfig(DEFAULT_CHARTS_CLIENT));
  const [sections, setSections] = useState({ ...DEFAULT_SECTIONS_CLIENT });
  const [reminderOrder, setReminderOrder] = useState([...DEFAULT_REMINDER_ORDER_CLIENT]);
  const [activePreset, setActivePreset] = useState('recommended');

  const [isBranchRestricted, setIsBranchRestricted] = useState(false);
  const [effectiveBranchId, setEffectiveBranchId] = useState(null);
  const [loadedUpdatedAt, setLoadedUpdatedAt] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | ENABLED | DISABLED | RECOMMENDED
  const [validationErrors, setValidationErrors] = useState({});
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const buildCurrentDraft = useCallback(
    () => ({
      dashboardValues,
      reminderLists,
      kpiOrder,
      charts,
      sections,
      reminderOrder,
      activePreset,
    }),
    [dashboardValues, reminderLists, kpiOrder, charts, sections, reminderOrder, activePreset]
  );

  const hasUnsavedChanges = useMemo(() => {
    if (!savedSnapshot) return false;
    return JSON.stringify(buildCurrentDraft()) !== JSON.stringify(savedSnapshot);
  }, [savedSnapshot, buildCurrentDraft]);

  const fetchConfiguration = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getValueConfiguration(selectedBranch);
      const nextSnapshot = {
        dashboardValues: { ...DEFAULT_DASHBOARD_VALUES_CLIENT, ...(res.dashboardValues || {}) },
        reminderLists: { ...cloneConfig(DEFAULT_REMINDER_LISTS_CLIENT), ...(res.reminderLists || {}) },
        kpiOrder: Array.isArray(res.kpiOrder) && res.kpiOrder.length > 0 ? res.kpiOrder : [...DEFAULT_KPI_ORDER_CLIENT],
        charts: { ...cloneConfig(DEFAULT_CHARTS_CLIENT), ...(res.charts || {}) },
        sections: { ...DEFAULT_SECTIONS_CLIENT, ...(res.sections || {}) },
        reminderOrder:
          Array.isArray(res.reminderOrder) && res.reminderOrder.length > 0
            ? res.reminderOrder
            : [...DEFAULT_REMINDER_ORDER_CLIENT],
        activePreset: res.activePreset || 'recommended',
      };

      setSavedSnapshot(cloneConfig(nextSnapshot));
      setDashboardValues(cloneConfig(nextSnapshot.dashboardValues));
      setReminderLists(cloneConfig(nextSnapshot.reminderLists));
      setKpiOrder([...nextSnapshot.kpiOrder]);
      setCharts(cloneConfig(nextSnapshot.charts));
      setSections({ ...nextSnapshot.sections });
      setReminderOrder([...nextSnapshot.reminderOrder]);
      setActivePreset(nextSnapshot.activePreset);
      setIsBranchRestricted(Boolean(res.isBranchRestricted));
      setEffectiveBranchId(res.branchId || null);
      setLoadedUpdatedAt(res.updatedAt || null);
      setValidationErrors({});
    } catch (err) {
      setError(err.message || 'Failed to load Dashboard Customization settings.');
    } finally {
      setLoading(false);
    }
  }, [selectedBranch]);

  useEffect(() => {
    fetchConfiguration();
  }, [fetchConfiguration]);

  // Warn before browser refresh/close when unsaved changes exist
  useEffect(() => {
    if (!hasUnsavedChanges) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  const activeScopeLabel = useMemo(() => {
    if (branches.length <= 1) return 'Gym-wide Settings';
    if (effectiveBranchId) {
      const b = branches.find((item) => String(item._id) === String(effectiveBranchId));
      return b ? `${b.city || b.name} Branch` : 'Assigned Branch';
    }
    return 'All Branches (Tenant Default)';
  }, [effectiveBranchId, branches]);

  const enabledKpisList = useMemo(() => {
    const defByKey = new Map(DASHBOARD_WIDGET_DEFINITIONS.map((d) => [d.key, d]));
    const ordered = [
      ...kpiOrder.filter((k) => defByKey.has(k)),
      ...DASHBOARD_WIDGET_DEFINITIONS.map((d) => d.key).filter((k) => !kpiOrder.includes(k)),
    ];
    return ordered
      .map((k) => defByKey.get(k))
      .filter((def) => def && dashboardValues[def.key] && checkFeature(def.requiredFeature));
  }, [kpiOrder, dashboardValues, checkFeature]);

  const enabledRemindersCount = useMemo(
    () =>
      REMINDER_LIST_DEFINITIONS.filter(
        (r) => reminderLists[r.key]?.enabled && checkFeature(r.requiredFeature)
      ).length,
    [reminderLists, checkFeature]
  );

  const toggleKpiKey = (key) => {
    setSuccess(null);
    setActivePreset('custom');
    setDashboardValues((prev) => {
      const nextVal = !prev[key];
      if (nextVal && !kpiOrder.includes(key)) {
        setKpiOrder((ord) => [...ord, key]);
      }
      return { ...prev, [key]: nextVal };
    });
  };

  const handleCategoryBulk = (categoryId, nextValue) => {
    setSuccess(null);
    setActivePreset('custom');
    setDashboardValues((prev) => {
      const next = { ...prev };
      for (const def of DASHBOARD_WIDGET_DEFINITIONS) {
        if (def.category === categoryId && checkFeature(def.requiredFeature)) {
          next[def.key] = nextValue;
        }
      }
      return next;
    });
  };

  const handleApplyPreset = (preset) => {
    setSuccess(null);
    const nextValues = {};
    for (const def of DASHBOARD_WIDGET_DEFINITIONS) {
      nextValues[def.key] = preset.enabledKpis.includes(def.key) && checkFeature(def.requiredFeature);
    }
    const nextReminders = cloneConfig(reminderLists);
    for (const def of REMINDER_LIST_DEFINITIONS) {
      nextReminders[def.key] = {
        ...nextReminders[def.key],
        enabled: preset.enabledReminders.includes(def.key) && checkFeature(def.requiredFeature),
      };
    }
    setDashboardValues(nextValues);
    setKpiOrder([...preset.enabledKpis]);
    setCharts((prev) => ({ ...prev, ...preset.charts }));
    setSections((prev) => ({ ...prev, ...preset.sections }));
    setReminderLists(nextReminders);
    setActivePreset(preset.id);
  };

  const moveItem = (list, index, delta, setter) => {
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    setActivePreset('custom');
    setSuccess(null);
    const copy = [...list];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    setter(copy);
  };

  const validateReminderField = (key, field, rawValue) => {
    const num = Number(rawValue);
    if (rawValue === '' || Number.isNaN(num) || !Number.isInteger(num)) {
      return `${field === 'limit' ? 'Maximum records' : 'Days'} must be a whole number.`;
    }
    if (field === 'limit' && (num < 1 || num > 100)) {
      return 'Maximum records must be between 1 and 100.';
    }
    if (field !== 'limit' && (num < 0 || num > 365)) {
      return 'Days must be between 0 and 365.';
    }
    return null;
  };

  const handleReminderToggle = (key) => {
    setSuccess(null);
    setActivePreset('custom');
    setReminderLists((prev) => ({
      ...prev,
      [key]: { ...prev[key], enabled: !prev[key]?.enabled },
    }));
  };

  const handleReminderNumberChange = (key, field, rawValue) => {
    setSuccess(null);
    setActivePreset('custom');
    const parsed = rawValue === '' ? '' : Number(rawValue);
    setReminderLists((prev) => ({
      ...prev,
      [key]: { ...prev[key], [field]: parsed },
    }));
    const fieldError = validateReminderField(key, field, rawValue);
    setValidationErrors((prev) => {
      const next = { ...prev };
      const errKey = `${key}.${field}`;
      if (fieldError) next[errKey] = fieldError;
      else delete next[errKey];
      return next;
    });
  };

  const validateAllBeforeSave = () => {
    const errors = {};
    for (const def of REMINDER_LIST_DEFINITIONS) {
      const item = reminderLists[def.key] || {};
      const limitErr = validateReminderField(def.key, 'limit', item.limit);
      if (limitErr) errors[`${def.key}.limit`] = limitErr;
      const winErr = validateReminderField(def.key, def.windowField, item[def.windowField]);
      if (winErr) errors[`${def.key}.${def.windowField}`] = winErr;
    }
    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async () => {
    setError(null);
    setSuccess(null);
    if (!validateAllBeforeSave()) {
      setError('Please fix the highlighted reminder validation errors before saving.');
      setActiveTab('reminders');
      return;
    }

    setSaving(true);
    try {
      const sanitizedReminders = {};
      for (const def of REMINDER_LIST_DEFINITIONS) {
        const item = reminderLists[def.key] || {};
        sanitizedReminders[def.key] = {
          enabled: Boolean(item.enabled),
          limit: Number(item.limit),
          [def.windowField]: Number(item[def.windowField]),
        };
      }

      const payload = {
        dashboardValues,
        reminderLists: sanitizedReminders,
        kpiOrder,
        charts,
        sections,
        reminderOrder,
        activePreset,
        expectedUpdatedAt: loadedUpdatedAt,
      };

      const res = await adminService.updateValueConfiguration(selectedBranch, payload);
      const savedDraft = {
        dashboardValues: res.dashboardValues || dashboardValues,
        reminderLists: res.reminderLists || sanitizedReminders,
        kpiOrder: res.kpiOrder || kpiOrder,
        charts: res.charts || charts,
        sections: res.sections || sections,
        reminderOrder: res.reminderOrder || reminderOrder,
        activePreset: res.activePreset || activePreset,
      };
      setSavedSnapshot(cloneConfig(savedDraft));
      setLoadedUpdatedAt(res.updatedAt || null);
      setSuccess('Dashboard customization saved and applied.');
    } catch (err) {
      setError(err.message || 'Failed to save dashboard customization.');
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    if (!savedSnapshot) return;
    setDashboardValues(cloneConfig(savedSnapshot.dashboardValues));
    setReminderLists(cloneConfig(savedSnapshot.reminderLists));
    setKpiOrder([...savedSnapshot.kpiOrder]);
    setCharts(cloneConfig(savedSnapshot.charts));
    setSections({ ...savedSnapshot.sections });
    setReminderOrder([...savedSnapshot.reminderOrder]);
    setActivePreset(savedSnapshot.activePreset);
    setValidationErrors({});
    setError(null);
    setSuccess(null);
  };

  const handleResetDraftToDefault = () => {
    setConfirmResetOpen(false);
    setDashboardValues({ ...DEFAULT_DASHBOARD_VALUES_CLIENT });
    setReminderLists(cloneConfig(DEFAULT_REMINDER_LISTS_CLIENT));
    setKpiOrder([...DEFAULT_KPI_ORDER_CLIENT]);
    setCharts(cloneConfig(DEFAULT_CHARTS_CLIENT));
    setSections({ ...DEFAULT_SECTIONS_CLIENT });
    setReminderOrder([...DEFAULT_REMINDER_ORDER_CLIENT]);
    setActivePreset('recommended');
    setValidationErrors({});
    setSuccess('Default configuration loaded into draft. Click Save Changes to apply.');
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredMetricGroupsByCategory = useMemo(() => {
    return DASHBOARD_KPI_CATEGORIES.map((cat) => {
      const groups = METRIC_GROUPS.filter((g) => {
        if (g.category !== cat.id) return false;
        const keys = g.periods ? g.periods.map((p) => p.key) : [g.key];
        const anyEnabled = keys.some((k) => Boolean(dashboardValues[k]));
        if (statusFilter === 'ENABLED' && !anyEnabled) return false;
        if (statusFilter === 'DISABLED' && anyEnabled) return false;
        if (statusFilter === 'RECOMMENDED' && !g.recommended) return false;
        if (!normalizedQuery) return true;
        return (
          g.label.toLowerCase().includes(normalizedQuery) ||
          g.description.toLowerCase().includes(normalizedQuery) ||
          cat.label.toLowerCase().includes(normalizedQuery)
        );
      });
      const allCategoryKeys = DASHBOARD_WIDGET_DEFINITIONS.filter((d) => d.category === cat.id).map((d) => d.key);
      const enabledInCategory = allCategoryKeys.filter((k) => dashboardValues[k]).length;
      return { ...cat, groups, enabledCount: enabledInCategory, totalCount: allCategoryKeys.length };
    }).filter((cat) => cat.groups.length > 0);
  }, [normalizedQuery, statusFilter, dashboardValues]);

  const filteredRemindersByCategory = useMemo(() => {
    return REMINDER_CATEGORIES.map((cat) => {
      const items = REMINDER_LIST_DEFINITIONS.filter((r) => {
        if (r.category !== cat.id) return false;
        const isEnabled = Boolean(reminderLists[r.key]?.enabled);
        if (statusFilter === 'ENABLED' && !isEnabled) return false;
        if (statusFilter === 'DISABLED' && isEnabled) return false;
        if (!normalizedQuery) return true;
        return (
          r.label.toLowerCase().includes(normalizedQuery) ||
          r.description.toLowerCase().includes(normalizedQuery)
        );
      });
      return { ...cat, items };
    }).filter((cat) => cat.items.length > 0);
  }, [normalizedQuery, statusFilter, reminderLists]);

  const navigateWithGuard = (path) => {
    if (hasUnsavedChanges) {
      const ok = window.confirm('You have unsaved dashboard changes. Leave without saving?');
      if (!ok) return;
    }
    onNavigate?.(path);
  };

  if (loading) {
    return <PageSkeleton hasStats={false} rows={7} cols={4} />;
  }

  return (
    <ContentReveal className="space-y-5 pb-24">
      {/* ── COMPACT HEADER ── */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Dashboard Customization
            </h2>
            <span className="px-2.5 py-0.5 rounded-md text-xs font-medium bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
              {activeScopeLabel}
            </span>
          </div>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            Choose what appears on your dashboard and organize the information that matters most to your gym.
          </p>
          <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-[var(--text-muted)] mm-tabular">
            <span>
              <strong className="text-[var(--text-primary)]">{enabledKpisList.length}</strong> cards enabled
            </span>
            <span>&middot;</span>
            <span>
              <strong className="text-[var(--text-primary)]">{enabledRemindersCount}</strong> reminder lists enabled
            </span>
            {isBranchRestricted && (
              <>
                <span>&middot;</span>
                <span>Scoped to your assigned branch</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigateWithGuard(ADMIN_ROUTES.DASHBOARD)}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-primary)] cursor-pointer"
          >
            <span>View Dashboard</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <LoadingButton
            type="button"
            loading={saving}
            loadingText="Saving…"
            disabled={!hasUnsavedChanges}
            onClick={handleSave}
            className="h-9 px-4 rounded-lg text-xs font-semibold bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
          >
            Save Changes
          </LoadingButton>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3.5 flex items-center justify-between gap-3 text-xs text-red-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[var(--danger)] shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={fetchConfiguration} className="font-semibold underline cursor-pointer">
            Reload
          </button>
        </div>
      )}

      {success && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 flex items-center gap-2 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* ── PRESETS & TABS BAR ── */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Dashboard customization sections">
            {TABS.map((t) => {
              const Icon = t.icon;
              const isActive = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--accent-solid)] text-white'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-[var(--text-muted)] mr-1">Preset:</span>
            {DASHBOARD_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleApplyPreset(p)}
                title={p.description}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                  activePreset === p.id
                    ? 'border-[var(--accent-solid)] text-[var(--accent-primary)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {p.label}
              </button>
            ))}
            {activePreset === 'custom' && (
              <span className="px-2.5 py-1 rounded-md text-xs font-medium border border-[var(--accent-solid)] text-[var(--accent-primary)] bg-[var(--accent-soft)]">
                Custom
              </span>
            )}
          </div>
        </div>

        {(activeTab === 'cards' || activeTab === 'reminders') && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-secondary)]">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search metrics, reminders, or categories..."
                className="w-full h-9 pl-9 pr-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'ALL', label: 'All' },
                { id: 'ENABLED', label: 'Enabled' },
                { id: 'DISABLED', label: 'Disabled' },
                ...(activeTab === 'cards' ? [{ id: 'RECOMMENDED', label: 'Recommended' }] : []),
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
                    statusFilter === f.id
                      ? 'bg-[var(--bg-elevated)] border-[var(--text-primary)] text-[var(--text-primary)]'
                      : 'border-[var(--border-primary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── MAIN WORKSPACE + DESKTOP LIVE PREVIEW ── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className={activeTab === 'layout' ? 'xl:col-span-12 space-y-5' : 'xl:col-span-7 space-y-5'}>
          {/* TAB 1: DASHBOARD CARDS */}
          {activeTab === 'cards' && (
            filteredMetricGroupsByCategory.length === 0 ? (
              <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-8 text-center text-xs text-[var(--text-muted)]">
                No metrics match your current search or filter.
              </div>
            ) : (
              filteredMetricGroupsByCategory.map((cat) => (
                <section
                  key={cat.id}
                  className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-[var(--shadow-card)] overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {cat.label}{' '}
                        <span className="text-xs font-normal text-[var(--text-muted)] mm-tabular">
                          ({cat.enabledCount} of {cat.totalCount} enabled)
                        </span>
                      </h3>
                      <p className="text-xs text-[var(--text-muted)]">{cat.description}</p>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => handleCategoryBulk(cat.id, true)}
                        className="font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        Enable All
                      </button>
                      <span className="text-[var(--border-primary)]">|</span>
                      <button
                        type="button"
                        onClick={() => handleCategoryBulk(cat.id, false)}
                        className="font-medium text-[var(--text-secondary)] hover:underline cursor-pointer"
                      >
                        Disable All
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--border-secondary)]">
                    {cat.groups.map((g) => {
                      const entitled = checkFeature(g.requiredFeature);
                      const isMultiPeriod = Array.isArray(g.periods);
                      const enabledSingle = !isMultiPeriod && Boolean(dashboardValues[g.key]);

                      return (
                        <div key={g.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-[var(--text-primary)]">{g.label}</span>
                              {g.recommended && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-[var(--success)] border border-emerald-200">
                                  Recommended
                                </span>
                              )}
                              {!entitled && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-primary)]">
                                  <Lock className="w-2.5 h-2.5" /> Upgrade required
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[var(--text-muted)] mt-0.5">{g.description}</p>
                          </div>

                          {isMultiPeriod ? (
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0" role="group" aria-label={`${g.label} time periods`}>
                              {g.periods.map((p) => {
                                const on = Boolean(dashboardValues[p.key]) && entitled;
                                return (
                                  <button
                                    key={p.key}
                                    type="button"
                                    disabled={!entitled}
                                    aria-pressed={on}
                                    onClick={() => toggleKpiKey(p.key)}
                                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                      on
                                        ? 'bg-[var(--accent-solid)] border-[var(--accent-solid)] text-white'
                                        : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {p.label}
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <button
                              type="button"
                              role="switch"
                              disabled={!entitled}
                              aria-checked={enabledSingle && entitled}
                              aria-label={`Toggle ${g.label}`}
                              onClick={() => toggleKpiKey(g.key)}
                              className={`w-10 h-5 rounded-full transition-colors relative shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                enabledSingle && entitled ? 'bg-[var(--accent-solid)]' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`block w-4 h-4 rounded-full bg-[var(--bg-card)] shadow transition-transform ${
                                  enabledSingle && entitled ? 'translate-x-5' : 'translate-x-0.5'
                                }`}
                              />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))
            )
          )}

          {/* TAB 2: CHARTS & ANALYTICS */}
          {activeTab === 'charts' && (
            <div className="space-y-5">
              <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-[var(--shadow-card)] overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Analytics Charts</h3>
                  <p className="text-xs text-[var(--text-muted)]">Enable, disable, and reorder charts displayed on your dashboard.</p>
                </div>
                <div className="divide-y divide-[var(--border-secondary)]">
                  {(charts.order || []).map((ck, idx) => {
                    const def = CHART_DEFINITIONS.find((c) => c.key === ck);
                    if (!def) return null;
                    const entitled = checkFeature(def.requiredFeature);
                    const on = Boolean(charts[ck]) && entitled;
                    return (
                      <div key={ck} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-[var(--text-primary)]">{def.label}</span>
                            {ck === 'branchComparison' && branches.length <= 1 && (
                              <span className="text-[11px] text-[var(--text-muted)]">(Shows single-branch overview)</span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5">{def.description}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            aria-label={`Move ${def.label} up`}
                            onClick={() => moveItem(charts.order, idx, -1, (next) => setCharts((c) => ({ ...c, order: next })))}
                            className="p-1.5 rounded border border-[var(--border-primary)] text-[var(--text-secondary)] disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === charts.order.length - 1}
                            aria-label={`Move ${def.label} down`}
                            onClick={() => moveItem(charts.order, idx, 1, (next) => setCharts((c) => ({ ...c, order: next })))}
                            className="p-1.5 rounded border border-[var(--border-primary)] text-[var(--text-secondary)] disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            role="switch"
                            disabled={!entitled}
                            aria-checked={on}
                            aria-label={`Toggle ${def.label}`}
                            onClick={() => {
                              setActivePreset('custom');
                              setCharts((c) => ({ ...c, [ck]: !c[ck] }));
                            }}
                            className={`w-10 h-5 rounded-full transition-colors relative cursor-pointer ${
                              on ? 'bg-[var(--accent-solid)]' : 'bg-slate-300'
                            }`}
                          >
                            <span className={`block w-4 h-4 rounded-full bg-[var(--bg-card)] shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-[var(--shadow-card)] overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Dashboard Sections</h3>
                  <p className="text-xs text-[var(--text-muted)]">Control visibility of operational and financial summary panels.</p>
                </div>
                <div className="divide-y divide-[var(--border-secondary)]">
                  {SECTION_DEFINITIONS.map((sec) => {
                    const entitled = checkFeature(sec.requiredFeature);
                    const on = Boolean(sections[sec.key]) && entitled;
                    return (
                      <div key={sec.key} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-medium text-[var(--text-primary)]">{sec.label}</div>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5">{sec.description}</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          disabled={!entitled}
                          aria-checked={on}
                          aria-label={`Toggle ${sec.label}`}
                          onClick={() => {
                            setActivePreset('custom');
                            setSections((s) => ({ ...s, [sec.key]: !s[sec.key] }));
                          }}
                          className={`w-10 h-5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                            on ? 'bg-[var(--accent-solid)]' : 'bg-slate-300'
                          }`}
                        >
                          <span className={`block w-4 h-4 rounded-full bg-[var(--bg-card)] shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: REMINDERS & ALERTS */}
          {activeTab === 'reminders' && (
            <div className="space-y-4">
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
                <span>
                  These settings control what appears on your dashboard only. Automatic WhatsApp, SMS, and email notifications are managed separately.
                </span>
                <button
                  type="button"
                  onClick={() => navigateWithGuard(ADMIN_ROUTES.COMMUNICATIONS_SMS)}
                  className="font-semibold text-blue-800 hover:underline cursor-pointer"
                >
                  Communication Settings &rarr;
                </button>
              </div>

              {filteredRemindersByCategory.map((cat) => (
                <section
                  key={cat.id}
                  className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-[var(--shadow-card)] overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">{cat.label}</h3>
                  </div>

                  <div className="divide-y divide-[var(--border-secondary)]">
                    {cat.items.map((def) => {
                      const item = reminderLists[def.key] || {};
                      const entitled = checkFeature(def.requiredFeature);
                      const enabled = Boolean(item.enabled) && entitled;
                      const winErr = validationErrors[`${def.key}.${def.windowField}`];
                      const limitErr = validationErrors[`${def.key}.limit`];

                      return (
                        <div key={def.key} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="text-sm font-medium text-[var(--text-primary)]">{def.label}</div>
                              <p className="text-xs text-[var(--text-muted)] mt-0.5">{def.description}</p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              disabled={!entitled}
                              aria-checked={enabled}
                              aria-label={`Show ${def.label} on dashboard`}
                              onClick={() => handleReminderToggle(def.key)}
                              className={`w-10 h-5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                                enabled ? 'bg-[var(--accent-solid)]' : 'bg-slate-300'
                              }`}
                            >
                              <span className={`block w-4 h-4 rounded-full bg-[var(--bg-card)] shadow transition-transform ${enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
                            </button>
                          </div>

                          {enabled && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-secondary)] text-xs">
                              <div>
                                <label className="block text-[var(--text-secondary)] font-medium mb-1">
                                  {def.windowSentence} (days)
                                </label>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {WINDOW_PRESETS.map((wp) => (
                                    <button
                                      key={wp.value}
                                      type="button"
                                      onClick={() => handleReminderNumberChange(def.key, def.windowField, wp.value)}
                                      className={`px-2 py-1 rounded border cursor-pointer ${
                                        Number(item[def.windowField]) === wp.value
                                          ? 'bg-[var(--accent-soft)] border-[var(--accent-solid)] text-[var(--accent-primary)] font-semibold'
                                          : 'border-[var(--border-primary)] text-[var(--text-secondary)]'
                                      }`}
                                    >
                                      {wp.label}
                                    </button>
                                  ))}
                                  <input
                                    type="number"
                                    min={0}
                                    max={365}
                                    value={item[def.windowField] ?? ''}
                                    onChange={(e) => handleReminderNumberChange(def.key, def.windowField, e.target.value)}
                                    aria-label={`${def.label} days`}
                                    className="w-16 h-7 px-2 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)] mm-tabular"
                                  />
                                </div>
                                {winErr && <p className="text-[11px] text-[var(--danger)] mt-1">{winErr}</p>}
                              </div>

                              <div>
                                <label className="block text-[var(--text-secondary)] font-medium mb-1">
                                  Maximum records on dashboard
                                </label>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {LIMIT_PRESETS.map((lp) => (
                                    <button
                                      key={lp}
                                      type="button"
                                      onClick={() => handleReminderNumberChange(def.key, 'limit', lp)}
                                      className={`px-2 py-1 rounded border cursor-pointer mm-tabular ${
                                        Number(item.limit) === lp
                                          ? 'bg-[var(--accent-soft)] border-[var(--accent-solid)] text-[var(--accent-primary)] font-semibold'
                                          : 'border-[var(--border-primary)] text-[var(--text-secondary)]'
                                      }`}
                                    >
                                      {lp}
                                    </button>
                                  ))}
                                  <input
                                    type="number"
                                    min={1}
                                    max={100}
                                    value={item.limit ?? ''}
                                    onChange={(e) => handleReminderNumberChange(def.key, 'limit', e.target.value)}
                                    aria-label={`${def.label} max records`}
                                    className="w-16 h-7 px-2 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)] mm-tabular"
                                  />
                                </div>
                                {limitErr && <p className="text-[11px] text-[var(--danger)] mt-1">{limitErr}</p>}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* TAB 4: LAYOUT & PREVIEW */}
          {activeTab === 'layout' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-[var(--shadow-card)] overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Enabled Card Order</h3>
                  <p className="text-xs text-[var(--text-muted)]">Arrange the order in which enabled cards appear on your dashboard.</p>
                </div>
                {enabledKpisList.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--text-muted)]">No dashboard cards enabled.</div>
                ) : (
                  <div className="divide-y divide-[var(--border-secondary)]">
                    {enabledKpisList.map((def, idx) => (
                      <div key={def.key} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[var(--text-primary)]">{def.label}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveItem(enabledKpisList.map((d) => d.key), idx, -1, setKpiOrder)}
                            aria-label={`Move ${def.label} up`}
                            className="p-1 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === enabledKpisList.length - 1}
                            onClick={() => moveItem(enabledKpisList.map((d) => d.key), idx, 1, setKpiOrder)}
                            aria-label={`Move ${def.label} down`}
                            className="p-1 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <LivePreviewPanel
                enabledKpisList={enabledKpisList}
                charts={charts}
                sections={sections}
                reminderLists={reminderLists}
                checkFeature={checkFeature}
              />
            </div>
          )}
        </div>

        {/* DESKTOP STICKY LIVE PREVIEW */}
        {activeTab !== 'layout' && (
          <div className="hidden xl:block xl:col-span-5 sticky top-20">
            <LivePreviewPanel
              enabledKpisList={enabledKpisList}
              charts={charts}
              sections={sections}
              reminderLists={reminderLists}
              checkFeature={checkFeature}
            />
          </div>
        )}
      </div>

      {/* ── PERSISTENT BOTTOM ACTION BAR ── */}
      <div className="fixed bottom-0 left-0 right-0 lg:left-64 z-30 border-t border-[var(--border-primary)] bg-[var(--bg-card)]/95 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shadow-lg">
        <div className="flex items-center gap-2 text-xs">
          {hasUnsavedChanges ? (
            <span className="font-semibold text-[var(--warning)]">You have unsaved changes</span>
          ) : (
            <span className="text-[var(--text-muted)]">All changes saved</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[var(--border-primary)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset to Default</span>
          </button>

          {hasUnsavedChanges && (
            <button
              type="button"
              onClick={handleDiscard}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[var(--border-primary)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Discard Changes</span>
            </button>
          )}

          <LoadingButton
            type="button"
            loading={saving}
            loadingText="Saving…"
            disabled={!hasUnsavedChanges}
            onClick={handleSave}
            className="h-9 px-4 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
          >
            Save Changes
          </LoadingButton>
        </div>
      </div>

      {/* ── RESET CONFIRMATION MODAL ── */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 shadow-md space-y-4">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Reset to Default Layout?</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              This restores the Recommended cards, charts, reminder windows, and section order into your draft. Click Save Changes afterward to persist it.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="h-9 px-3.5 rounded-lg border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleResetDraftToDefault}
                className="h-9 px-4 rounded-lg bg-[var(--accent-solid)] text-white text-xs font-semibold cursor-pointer"
              >
                Load Default Draft
              </button>
            </div>
          </div>
        </div>
      )}
    </ContentReveal>
  );
}

function LivePreviewPanel({ enabledKpisList, charts, sections, reminderLists, checkFeature }) {
  const enabledCharts = (charts.order || []).filter((ck) => charts[ck]);
  const enabledReminders = REMINDER_LIST_DEFINITIONS.filter(
    (r) => reminderLists[r.key]?.enabled && checkFeature(r.requiredFeature)
  );

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 shadow-[var(--shadow-card)] space-y-4">
      <div className="flex items-center justify-between border-b border-[var(--border-secondary)] pb-2.5">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Live Dashboard Preview</h3>
          <p className="text-[11px] text-[var(--text-muted)]">Updates immediately as you customize (unsaved draft)</p>
        </div>
        <SlidersHorizontal className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
      </div>

      {/* KPI Preview */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--text-muted)]">Enabled Cards ({enabledKpisList.length})</div>
        {enabledKpisList.length === 0 ? (
          <div className="p-3 rounded border border-dashed border-[var(--border-primary)] text-xs text-[var(--text-muted)] text-center">
            No cards selected
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {enabledKpisList.slice(0, 8).map((def) => (
              <div key={def.key} className="p-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                <div className="text-[11px] text-[var(--text-secondary)] truncate">{def.label}</div>
                <div className="text-sm font-semibold text-[var(--text-primary)] mt-0.5 mm-tabular">
                  {def.format === 'currency' ? '₹—' : '—'}
                </div>
              </div>
            ))}
          </div>
        )}
        {enabledKpisList.length > 8 && (
          <div className="text-[11px] text-[var(--text-muted)]">+{enabledKpisList.length - 8} more cards</div>
        )}
      </div>

      {/* Charts Preview */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--text-muted)]">Analytics Charts ({enabledCharts.length})</div>
        <div className="grid grid-cols-2 gap-2">
          {enabledCharts.map((ck) => {
            const def = CHART_DEFINITIONS.find((c) => c.key === ck);
            return (
              <div key={ck} className="p-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[11px] font-medium text-[var(--text-primary)] truncate">
                {def?.label || ck}
              </div>
            );
          })}
          {enabledCharts.length === 0 && (
            <div className="col-span-2 p-2.5 rounded border border-dashed border-[var(--border-primary)] text-xs text-[var(--text-muted)] text-center">
              All analytics charts hidden
            </div>
          )}
        </div>
      </div>

      {/* Reminders Preview */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--text-muted)]">Active Reminder Lists ({enabledReminders.length})</div>
        <div className="space-y-1">
          {enabledReminders.map((r) => {
            const cfg = reminderLists[r.key] || {};
            return (
              <div key={r.key} className="px-2.5 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] flex items-center justify-between text-[11px]">
                <span className="font-medium text-[var(--text-primary)] truncate">{r.label}</span>
                <span className="text-[var(--text-muted)] shrink-0 mm-tabular">
                  {cfg[r.windowField] ?? r.defaultDays}d · max {cfg.limit ?? r.defaultLimit}
                </span>
              </div>
            );
          })}
          {enabledReminders.length === 0 && (
            <div className="p-2.5 rounded border border-dashed border-[var(--border-primary)] text-xs text-[var(--text-muted)] text-center">
              No reminder lists enabled
            </div>
          )}
        </div>
      </div>

      {/* Sections Preview */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--text-muted)]">Visible Sections</div>
        <div className="flex flex-wrap gap-1.5">
          {SECTION_DEFINITIONS.filter((s) => sections[s.key] && checkFeature(s.requiredFeature)).map((s) => (
            <span key={s.key} className="px-2 py-0.5 rounded text-[11px] bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
              {s.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
