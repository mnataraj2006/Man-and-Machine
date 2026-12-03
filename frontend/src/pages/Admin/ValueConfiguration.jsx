import React, { useState, useEffect, useMemo } from 'react';
import {
  SlidersHorizontal,
  Search,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Bell,
  LayoutGrid,
  Building2,
  X,
} from 'lucide-react';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import adminService from '../../services/adminService.js';
import {
  DASHBOARD_KPI_CATEGORIES,
  DASHBOARD_WIDGET_DEFINITIONS,
  REMINDER_LIST_DEFINITIONS,
  DEFAULT_DASHBOARD_VALUES_CLIENT,
  DEFAULT_REMINDER_LISTS_CLIENT,
} from '../../config/dashboardWidgetRegistry.js';

export default function ValueConfiguration({ onNavigate }) {
  const { selectedBranch, branches } = useAdmin();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const [dashboardValues, setDashboardValues] = useState({ ...DEFAULT_DASHBOARD_VALUES_CLIENT });
  const [reminderLists, setReminderLists] = useState(() =>
    JSON.parse(JSON.stringify(DEFAULT_REMINDER_LISTS_CLIENT))
  );
  const [isBranchRestricted, setIsBranchRestricted] = useState(false);
  const [effectiveBranchId, setEffectiveBranchId] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [validationErrors, setValidationErrors] = useState({});
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const fetchConfiguration = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getValueConfiguration(selectedBranch);
      setDashboardValues({
        ...DEFAULT_DASHBOARD_VALUES_CLIENT,
        ...(res.dashboardValues || {}),
      });
      setReminderLists({
        ...JSON.parse(JSON.stringify(DEFAULT_REMINDER_LISTS_CLIENT)),
        ...(res.reminderLists || {}),
      });
      setIsBranchRestricted(Boolean(res.isBranchRestricted));
      setEffectiveBranchId(res.branchId || null);
      setValidationErrors({});
    } catch (err) {
      setError(err.message || 'Failed to load Value Configuration.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfiguration();
  }, [selectedBranch]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredKpisByCategory = useMemo(() => {
    return DASHBOARD_KPI_CATEGORIES.map((cat) => {
      const items = DASHBOARD_WIDGET_DEFINITIONS.filter((item) => {
        if (item.category !== cat.id) return false;
        if (!normalizedQuery) return true;
        return (
          item.label.toLowerCase().includes(normalizedQuery) ||
          item.description.toLowerCase().includes(normalizedQuery) ||
          cat.label.toLowerCase().includes(normalizedQuery)
        );
      });
      return { ...cat, items };
    }).filter((cat) => cat.items.length > 0);
  }, [normalizedQuery]);

  const filteredReminders = useMemo(() => {
    if (!normalizedQuery) return REMINDER_LIST_DEFINITIONS;
    return REMINDER_LIST_DEFINITIONS.filter(
      (r) =>
        r.label.toLowerCase().includes(normalizedQuery) ||
        r.description.toLowerCase().includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  const activeScopeLabel = useMemo(() => {
    if (effectiveBranchId) {
      const b = branches.find((item) => String(item._id) === String(effectiveBranchId));
      return b ? `${b.city} Branch` : 'Assigned Branch';
    }
    return 'All Branches (HQ Global Default)';
  }, [effectiveBranchId, branches]);

  const handleToggleKpi = (key) => {
    setSuccess(null);
    setDashboardValues((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCategoryBulkToggle = (categoryId, nextValue) => {
    setSuccess(null);
    setDashboardValues((prev) => {
      const updated = { ...prev };
      for (const item of DASHBOARD_WIDGET_DEFINITIONS) {
        if (item.category === categoryId) {
          updated[item.key] = nextValue;
        }
      }
      return updated;
    });
  };

  const validateReminderField = (key, field, rawValue) => {
    const num = Number(rawValue);
    if (rawValue === '' || Number.isNaN(num) || !Number.isInteger(num)) {
      return `${field === 'limit' ? 'Limit' : 'Days'} must be a whole number.`;
    }
    if (field === 'limit' && (num < 1 || num > 100)) {
      return 'Limit must be between 1 and 100.';
    }
    if (field !== 'limit' && (num < 0 || num > 365)) {
      return 'Days must be between 0 and 365.';
    }
    return null;
  };

  const handleReminderToggle = (key) => {
    setSuccess(null);
    setReminderLists((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        enabled: !prev[key]?.enabled,
      },
    }));
  };

  const handleReminderNumberChange = (key, field, rawValue) => {
    setSuccess(null);
    const parsed = rawValue === '' ? '' : Number(rawValue);
    setReminderLists((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        [field]: parsed,
      },
    }));

    const fieldError = validateReminderField(key, field, rawValue);
    setValidationErrors((prev) => {
      const next = { ...prev };
      const errKey = `${key}.${field}`;
      if (fieldError) {
        next[errKey] = fieldError;
      } else {
        delete next[errKey];
      }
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
      setError('Please fix the highlighted validation errors before saving.');
      return;
    }

    setSaving(true);
    try {
      const sanitizedReminders = {};
      for (const def of REMINDER_LIST_DEFINITIONS) {
        const item = reminderLists[def.key] || {};
        sanitizedReminders[def.key] = {
          enabled: Boolean(item.enabled),
          [def.windowField]: Number(item[def.windowField]),
          limit: Number(item.limit),
        };
      }

      const res = await adminService.updateValueConfiguration(
        {
          dashboardValues,
          reminderLists: sanitizedReminders,
        },
        selectedBranch
      );

      if (res.dashboardValues) setDashboardValues(res.dashboardValues);
      if (res.reminderLists) setReminderLists(res.reminderLists);
      setSuccess(res.message || 'Configuration saved successfully.');
    } catch (err) {
      setError(err.message || 'Failed to save configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetConfirm = async () => {
    setResetting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await adminService.resetValueConfiguration(selectedBranch);
      if (res.dashboardValues) setDashboardValues(res.dashboardValues);
      if (res.reminderLists) setReminderLists(res.reminderLists);
      setValidationErrors({});
      setConfirmResetOpen(false);
      setSuccess(res.message || 'Configuration reset to default successfully.');
    } catch (err) {
      setError(err.message || 'Failed to reset configuration.');
    } finally {
      setResetting(false);
    }
  };

  const enabledKpiCount = Object.values(dashboardValues).filter(Boolean).length;
  const enabledReminderCount = Object.values(reminderLists).filter((r) => r?.enabled).length;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* ── HEADER ── */}
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#F24B3D]">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Settings / Value Configuration
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-[#1E1E24] border border-[#2A2A32] text-[#F5F5F7]">
              <Building2 className="w-3 h-3 text-[#F24B3D]" />
              {activeScopeLabel}
              {isBranchRestricted ? ' (Locked)' : ''}
            </span>
          </div>
          <h2
            className="text-xl sm:text-2xl font-bold uppercase tracking-tight text-[#F5F5F7]"
            style={{ fontFamily: "'Barlow', sans-serif" }}
          >
            Value Configuration
          </h2>
          <p className="text-xs text-[#9CA0A8]">
            Configure which KPI cards and reminder lists appear on your Dashboard.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-3 py-1.5 rounded-xl bg-[#111114] border border-[#2A2A32] text-[11px] font-mono text-[#9CA0A8]">
            <span className="text-[#F5F5F7] font-bold">{enabledKpiCount}</span>/{DASHBOARD_WIDGET_DEFINITIONS.length} KPIs
            <span className="mx-2 text-[#9CA0A8]">|</span>
            <span className="text-[#F5F5F7] font-bold">{enabledReminderCount}</span>/{REMINDER_LIST_DEFINITIONS.length} Lists
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/admin/dashboard')}
              className="px-3.5 py-2 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider text-[#F5F5F7] cursor-pointer"
            >
              View Dashboard
            </button>
          )}
        </div>
      </div>

      {/* ── ALERTS ── */}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* ── SEARCH BAR ── */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#9CA0A8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search configuration (e.g. expiry, collection, birthday, staff)..."
          className="w-full bg-[#16161A] border border-[#2A2A32] rounded-xl pl-10 pr-10 py-2.5 text-xs sm:text-sm text-[#F5F5F7] placeholder-[#9CA0A8] focus:border-[#F24B3D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA0A8] hover:text-[#F5F5F7] cursor-pointer"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div key={n} className="h-24 rounded-2xl bg-[#16161A] border border-[#2A2A32]" />
          ))}
        </div>
      ) : (
        <>
          {/* ── SECTION A: DASHBOARD VALUES ── */}
          <section className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#2A2A32]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#D62E1F]/10 border border-[#F24B3D]/30 flex items-center justify-center text-[#F24B3D]">
                  <LayoutGrid className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    className="text-base sm:text-lg font-bold uppercase tracking-tight text-[#F5F5F7]"
                    style={{ fontFamily: "'Barlow', sans-serif" }}
                  >
                    Section A — Dashboard Values
                  </h3>
                  <p className="text-xs text-[#9CA0A8]">
                    Choose which KPI cards are calculated and displayed on the Dashboard.
                  </p>
                </div>
              </div>
            </div>

            {filteredKpisByCategory.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#9CA0A8]">
                No dashboard metrics match "{searchQuery}".
              </div>
            ) : (
              <div className="space-y-6">
                {filteredKpisByCategory.map((cat) => {
                  const enabledInCat = cat.items.filter((i) => dashboardValues[i.key]).length;
                  return (
                    <div key={cat.id} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-mono uppercase tracking-wider text-[#F24B3D] font-bold">
                            {cat.label} ({enabledInCat}/{cat.items.length})
                          </h4>
                          <p className="text-[11px] text-[#9CA0A8]">{cat.description}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCategoryBulkToggle(cat.id, true)}
                            className="px-2.5 py-1 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-[11px] font-bold text-[#F5F5F7] cursor-pointer"
                          >
                            Enable All
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCategoryBulkToggle(cat.id, false)}
                            className="px-2.5 py-1 rounded-lg bg-[#111114] hover:bg-[#1E1E24] border border-[#2A2A32] text-[11px] font-bold text-[#9CA0A8] cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                        {cat.items.map((item) => {
                          const checked = Boolean(dashboardValues[item.key]);
                          return (
                            <label
                              key={item.key}
                              className={`flex items-start gap-3 p-3.5 rounded-xl border transition-all cursor-pointer select-none ${
                                checked
                                  ? 'bg-[#D62E1F]/10 border-[#F24B3D]/50 text-[#F5F5F7]'
                                  : 'bg-[#111114] border-[#2A2A32] text-[#9CA0A8] hover:border-[#F24B3D]/40'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleKpi(item.key)}
                                className="mt-0.5 h-4 w-4 rounded accent-[#F24B3D] cursor-pointer shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[#F5F5F7] leading-snug">
                                  {item.label}
                                </div>
                                <div className="text-[11px] text-[#9CA0A8] mt-0.5 leading-snug">
                                  {item.description}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* ── SECTION B: REMINDER / LIST CONFIGURATION ── */}
          <section className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center gap-3 pb-4 border-b border-[#2A2A32]">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h3
                  className="text-base sm:text-lg font-bold uppercase tracking-tight text-[#F5F5F7]"
                  style={{ fontFamily: "'Barlow', sans-serif" }}
                >
                  Section B — Reminder &amp; List Configuration
                </h3>
                <p className="text-xs text-[#9CA0A8]">
                  Control which reminder lists appear on the Dashboard, their date window, and max records.
                </p>
              </div>
            </div>

            {filteredReminders.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#9CA0A8]">
                No reminder lists match "{searchQuery}".
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredReminders.map((def) => {
                  const cfg = reminderLists[def.key] || {
                    enabled: false,
                    [def.windowField]: def.defaultDays,
                    limit: def.defaultLimit,
                  };
                  const winErr = validationErrors[`${def.key}.${def.windowField}`];
                  const limitErr = validationErrors[`${def.key}.limit`];

                  return (
                    <div
                      key={def.key}
                      className={`p-4 rounded-xl border transition-all space-y-3 ${
                        cfg.enabled
                          ? 'bg-[#D62E1F]/10 border-[#F24B3D]/50'
                          : 'bg-[#111114] border-[#2A2A32]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h4 className="text-xs sm:text-sm font-bold text-[#F5F5F7]">
                            {def.label}
                          </h4>
                          <p className="text-[11px] text-[#9CA0A8] mt-0.5">{def.description}</p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(cfg.enabled)}
                          onClick={() => handleReminderToggle(def.key)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider border shrink-0 cursor-pointer transition-colors ${
                            cfg.enabled
                              ? 'bg-[#D62E1F] border-[#F24B3D] text-white'
                              : 'bg-[#1E1E24] border-[#2A2A32] text-[#9CA0A8]'
                          }`}
                        >
                          {cfg.enabled ? 'ON' : 'OFF'}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">
                            {def.windowLabel} (0–365)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={365}
                            step={1}
                            value={cfg[def.windowField] ?? def.defaultDays}
                            onChange={(e) =>
                              handleReminderNumberChange(def.key, def.windowField, e.target.value)
                            }
                            className={`w-full bg-[#16161A] border rounded-lg px-3 py-1.5 text-xs text-[#F5F5F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] ${
                              winErr
                                ? 'border-red-500 focus:border-red-400'
                                : 'border-[#2A2A32] focus:border-[#F24B3D]'
                            }`}
                          />
                          {winErr && <p className="text-[11px] text-red-400 mt-1">{winErr}</p>}
                        </div>

                        <div>
                          <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">
                            Item Limit (1–100)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            step={1}
                            value={cfg.limit ?? def.defaultLimit}
                            onChange={(e) =>
                              handleReminderNumberChange(def.key, 'limit', e.target.value)
                            }
                            className={`w-full bg-[#16161A] border rounded-lg px-3 py-1.5 text-xs text-[#F5F5F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] ${
                              limitErr
                                ? 'border-red-500 focus:border-red-400'
                                : 'border-[#2A2A32] focus:border-[#F24B3D]'
                            }`}
                          />
                          {limitErr && <p className="text-[11px] text-red-400 mt-1">{limitErr}</p>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* ── ACTION BAR ── */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={saving || resetting}
              onClick={() => setConfirmResetOpen(true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider text-[#F5F5F7] cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset to Default</span>
            </button>

            <button
              type="button"
              disabled={saving || resetting}
              onClick={handleSave}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#D62E1F] hover:bg-[#FF493B] text-white text-xs font-bold uppercase tracking-wider shadow-lg shadow-[#F24B3D]/20 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
            </button>
          </div>
        </>
      )}

      {/* ── RESET CONFIRMATION MODAL ── */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3
              className="text-lg font-bold uppercase text-[#F5F5F7]"
              style={{ fontFamily: "'Barlow', sans-serif" }}
            >
              Reset Value Configuration?
            </h3>
            <p className="text-xs text-[#9CA0A8]">
              This will restore all Dashboard KPIs and Reminder Lists for{' '}
              <strong className="text-[#F5F5F7]">{activeScopeLabel}</strong> back to their default
              settings.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setConfirmResetOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-bold uppercase text-[#F5F5F7] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={handleResetConfirm}
                className="px-4 py-2 rounded-xl bg-[#D62E1F] hover:bg-[#FF493B] text-xs font-bold uppercase text-white cursor-pointer disabled:opacity-50"
              >
                {resetting ? 'Resetting...' : 'Confirm Reset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
