import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  Lock,
  RotateCcw,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import saasBillingService from '../../services/saasBillingService';

const EDITOR_TABS = [
  { id: 'GENERAL', label: 'General' },
  { id: 'PRICING', label: 'Pricing' },
  { id: 'LIMITS', label: 'Usage Limits' },
  { id: 'FEATURES', label: 'Features' },
  { id: 'PUBLISHING', label: 'Publishing' },
];

const BILLING_PERIODS = [
  { key: 'monthly', label: 'Monthly', months: 1, durationText: '1 month' },
  { key: 'quarterly', label: 'Quarterly', months: 3, durationText: '3 months' },
  { key: 'halfYearly', label: 'Half-yearly', months: 6, durationText: '6 months' },
  { key: 'annual', label: 'Annual', months: 12, durationText: '12 months' },
];

const CAPACITY_LIMITS = [
  { key: 'maxBranches', label: 'Branches', help: 'Maximum gym locations under this account' },
  { key: 'maxActiveClients', label: 'Active Members', help: 'Active member profiles across all branches' },
  { key: 'maxTrainers', label: 'Trainers', help: 'Trainer accounts with coaching access' },
  { key: 'maxEmployees', label: 'Employees', help: 'Non-trainer staff & front-desk accounts' },
  { key: 'maxAdmins', label: 'Administrators', help: 'Gym owner & branch admin logins' },
  { key: 'maxBiometricDevices', label: 'Biometric Devices', help: 'Connected eSSL / ADMS terminals' },
];

const COMM_LIMITS = [
  { key: 'maxSmsPerMonth', label: 'SMS messages per month', help: 'Resets on the 1st of each calendar month' },
  { key: 'maxWhatsappPerMonth', label: 'WhatsApp messages per month', help: 'Resets on the 1st of each calendar month' },
  { key: 'maxEmailsPerMonth', label: 'Emails per month', help: 'Transactional alerts & receipts per month' },
];

const INFRA_LIMITS = [
  { key: 'maxStorageMb', label: 'File storage (MB)', help: 'Member photos, documents & invoice PDFs (1024 MB = 1 GB)' },
  { key: 'maxIntegrations', label: 'Connected integrations', help: 'External hardware bridges & API keys' },
];

const EMPTY_DRAFT = {
  _id: null,
  version: 1,
  code: '',
  name: '',
  displayLabel: '',
  description: '',
  status: 'DRAFT',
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
  isPublic: true,
  isRecommended: false,
  isCustom: false,
  subscriberPolicy: 'GRANDFATHER_EXISTING',
  sortOrder: 1,
  enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT'],
};

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const suggestPlanCode = (name) =>
  String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

function planToDraft(p) {
  if (!p) return { ...EMPTY_DRAFT };
  return {
    _id: p._id,
    version: Number(p.version || 1),
    code: p.code || '',
    name: p.name || '',
    displayLabel: p.displayLabel || '',
    description: p.description || '',
    status: p.status || 'DRAFT',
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
    maxSmsPerMonth: p.limits?.maxSmsPerMonth ?? 500,
    maxWhatsappPerMonth: p.limits?.maxWhatsappPerMonth ?? 0,
    maxEmailsPerMonth: p.limits?.maxEmailsPerMonth ?? 1000,
    maxStorageMb: p.limits?.maxStorageMb ?? 1024,
    maxIntegrations: p.limits?.maxIntegrations ?? 2,
    isPublic: p.isPublic !== false,
    isRecommended: Boolean(p.isRecommended),
    isCustom: Boolean(p.isCustom),
    subscriberPolicy: p.subscriberPolicy || 'GRANDFATHER_EXISTING',
    sortOrder: p.sortOrder ?? 1,
    enabledFeatures: Array.isArray(p.enabledFeatures) ? [...p.enabledFeatures] : [],
  };
}

function draftToPayload(d, changeSummary = '') {
  return {
    code: String(d.code || suggestPlanCode(d.name)).trim().toUpperCase(),
    name: String(d.name || '').trim(),
    displayLabel: String(d.displayLabel || '').trim(),
    description: String(d.description || '').trim(),
    status: d.status || 'DRAFT',
    pricing: {
      monthly: Number(d.monthly) || 0,
      quarterly: Number(d.quarterly) || 0,
      halfYearly: Number(d.halfYearly) || 0,
      annual: Number(d.annual) || 0,
      currency: d.currency || 'INR',
      setupFee: Number(d.setupFee) || 0,
      discounts: {
        monthly: Number(d.discountMonthly) || 0,
        quarterly: Number(d.discountQuarterly) || 0,
        halfYearly: Number(d.discountHalfYearly) || 0,
        annual: Number(d.discountAnnual) || 0,
      },
      taxSettings: {
        taxMode: d.taxMode || 'PLATFORM_DEFAULT',
        customTaxRatePercent: Number(d.customTaxRatePercent) || 0,
        taxInclusive: Boolean(d.taxInclusive),
      },
    },
    trialDays: Math.max(0, Math.floor(Number(d.trialDays) || 0)),
    limits: {
      maxBranches: Number(d.maxBranches),
      maxActiveClients: Number(d.maxActiveClients),
      maxActiveMembers: Number(d.maxActiveClients),
      maxTrainers: Number(d.maxTrainers),
      maxEmployees: Number(d.maxEmployees),
      maxAdmins: Number(d.maxAdmins),
      maxBiometricDevices: Number(d.maxBiometricDevices),
      maxSmsPerMonth: Number(d.maxSmsPerMonth),
      maxWhatsappPerMonth: Number(d.maxWhatsappPerMonth),
      maxEmailsPerMonth: Number(d.maxEmailsPerMonth),
      maxStorageMb: Number(d.maxStorageMb),
      maxIntegrations: Number(d.maxIntegrations),
    },
    enabledFeatures: d.enabledFeatures,
    isPublic: Boolean(d.isPublic),
    isRecommended: Boolean(d.isRecommended),
    isCustom: Boolean(d.isCustom),
    subscriberPolicy: d.subscriberPolicy || 'GRANDFATHER_EXISTING',
    sortOrder: Number(d.sortOrder) || 1,
    ...(d._id ? { expectedVersion: d.version } : {}),
    ...(changeSummary ? { changeSummary } : {}),
  };
}

export default function PlatformPlanEditor({
  planId = null,
  allPlans = [],
  featureCatalog = [],
  onCancel,
  onSaved,
  onManageFeatures,
  onNotify,
}) {
  const isNew = !planId;
  const [activeTab, setActiveTab] = useState('GENERAL');
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState('');
  const [originalDraft, setOriginalDraft] = useState(() => ({ ...EMPTY_DRAFT }));
  const [draft, setDraft] = useState(() => ({ ...EMPTY_DRAFT }));
  const [showAdvancedCode, setShowAdvancedCode] = useState(false);
  const [showPromoDiscounts, setShowPromoDiscounts] = useState(false);
  const [showExcludedFeatures, setShowExcludedFeatures] = useState(false);
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [saving, setSaving] = useState(false);
  const [impactModal, setImpactModal] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [changeSummary, setChangeSummary] = useState('');

  useEffect(() => {
    let active = true;
    if (isNew) {
      const fresh = { ...EMPTY_DRAFT, sortOrder: allPlans.length + 1 };
      setOriginalDraft(fresh);
      setDraft(fresh);
      setLoading(false);
      setLoadError('');
      return () => {
        active = false;
      };
    }

    setLoading(true);
    setLoadError('');
    saasBillingService
      .getPlanDetails(planId)
      .then((res) => {
        if (!active) return;
        const mapped = planToDraft(res.plan);
        setOriginalDraft(mapped);
        setDraft(mapped);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err.message || 'Unable to load subscription plan.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, planId]);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(originalDraft),
    [draft, originalDraft]
  );

  useEffect(() => {
    if (!isDirty) return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  const validateDraft = useCallback(() => {
    if (!String(draft.name || '').trim()) {
      return 'Plan Name is required.';
    }
    const effectiveCode = String(draft.code || suggestPlanCode(draft.name)).trim();
    if (!effectiveCode) {
      return 'A valid Plan Code is required (letters and numbers).';
    }
    for (const p of BILLING_PERIODS) {
      const val = Number(draft[p.key]);
      if (Number.isNaN(val) || val < 0) {
        return `${p.label} price must be zero or greater.`;
      }
    }
    for (const lim of [...CAPACITY_LIMITS, ...COMM_LIMITS, ...INFRA_LIMITS]) {
      const v = Number(draft[lim.key]);
      if (Number.isNaN(v) || (v !== -1 && (v < 0 || !Number.isInteger(v)))) {
        return `${lim.label} must be a whole number (0 or greater) or set to Unlimited.`;
      }
    }
    return '';
  }, [draft]);

  const buildDiffRows = useMemo(() => {
    if (isNew) return [];
    const rows = [];
    if (draft.name !== originalDraft.name) {
      rows.push({ label: 'Plan Name', prev: originalDraft.name, next: draft.name });
    }
    if (Number(draft.monthly) !== Number(originalDraft.monthly)) {
      rows.push({ label: 'Monthly Price', prev: formatCurrency(originalDraft.monthly), next: formatCurrency(draft.monthly) });
    }
    if (Number(draft.quarterly) !== Number(originalDraft.quarterly)) {
      rows.push({ label: 'Quarterly Price', prev: formatCurrency(originalDraft.quarterly), next: formatCurrency(draft.quarterly) });
    }
    if (Number(draft.halfYearly) !== Number(originalDraft.halfYearly)) {
      rows.push({ label: 'Half-yearly Price', prev: formatCurrency(originalDraft.halfYearly), next: formatCurrency(draft.halfYearly) });
    }
    if (Number(draft.annual) !== Number(originalDraft.annual)) {
      rows.push({ label: 'Annual Price', prev: formatCurrency(originalDraft.annual), next: formatCurrency(draft.annual) });
    }
    if (Number(draft.trialDays) !== Number(originalDraft.trialDays)) {
      rows.push({ label: 'Trial Duration', prev: `${originalDraft.trialDays} days`, next: `${draft.trialDays} days` });
    }
    for (const lim of [...CAPACITY_LIMITS, ...COMM_LIMITS, ...INFRA_LIMITS]) {
      if (Number(draft[lim.key]) !== Number(originalDraft[lim.key])) {
        const fmt = (n) => (Number(n) < 0 ? 'Unlimited' : Number(n).toLocaleString('en-IN'));
        rows.push({ label: lim.label, prev: fmt(originalDraft[lim.key]), next: fmt(draft[lim.key]) });
      }
    }
    if (draft.status !== originalDraft.status) {
      rows.push({ label: 'Status', prev: originalDraft.status, next: draft.status });
    }
    return rows;
  }, [draft, originalDraft, isNew]);

  const handleOpenImpactPreview = async () => {
    const errMsg = validateDraft();
    if (errMsg) {
      setValidationError(errMsg);
      return;
    }
    setValidationError('');
    if (isNew) {
      setImpactModal({ isNew: true, affectedSubscribersCount: 0, gymsExceedingNewLimitsCount: 0, affectedGyms: [] });
      return;
    }
    setPreviewLoading(true);
    try {
      const payload = draftToPayload(draft);
      const res = await saasBillingService.previewPlanChanges(planId, payload);
      setImpactModal(res.preview || { affectedSubscribersCount: 0, affectedGyms: [] });
    } catch (err) {
      setValidationError(err.message || 'Unable to compute plan change impact.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSave = async (overrideStatus = null, note = '') => {
    const nextDraft = overrideStatus ? { ...draft, status: overrideStatus } : draft;
    const errMsg = validateDraft();
    if (errMsg) {
      setValidationError(errMsg);
      onNotify?.('error', errMsg);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setValidationError('');
    setSaving(true);
    try {
      const payload = draftToPayload(nextDraft, note || changeSummary);
      if (isNew) {
        const res = await saasBillingService.createPlan(payload);
        onNotify?.('success', `Subscription plan "${res.plan?.name || payload.name}" created.`);
      } else {
        const res = await saasBillingService.updatePlan(planId, payload);
        onNotify?.('success', `Subscription plan "${res.plan?.name || payload.name}" updated.`);
      }
      setImpactModal(null);
      onSaved?.();
    } catch (err) {
      const msg = err.message || 'Failed to save subscription plan.';
      setValidationError(msg);
      onNotify?.('error', msg);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  const handleCancelClick = () => {
    if (isDirty && !window.confirm('You have unsaved changes. Discard them and return to Plans & Subscriptions?')) {
      return;
    }
    onCancel?.();
  };

  const groupedFeatures = useMemo(() => {
    const includedSet = new Set(draft.enabledFeatures || []);
    const byCat = new Map();
    for (const f of featureCatalog) {
      const cat = f.category || 'Other';
      if (!byCat.has(cat)) byCat.set(cat, { included: [], excluded: [] });
      if (includedSet.has(f.key)) byCat.get(cat).included.push(f);
      else byCat.get(cat).excluded.push(f);
    }
    return Array.from(byCat.entries());
  }, [featureCatalog, draft.enabledFeatures]);

  // Live tax preview for monthly billing
  const pricingSummary = useMemo(() => {
    const monthlyBase = Number(draft.monthly) || 0;
    const promoPct = Math.min(100, Math.max(0, Number(draft.discountMonthly) || 0));
    const afterPromo = Math.max(0, Math.round(monthlyBase * (1 - promoPct / 100)));
    const setup = Math.max(0, Number(draft.setupFee) || 0);
    const taxable = afterPromo + setup;
    let taxRate = 0;
    if (draft.taxMode === 'EXEMPT') taxRate = 0;
    else if (draft.taxMode === 'CUSTOM_RATE') taxRate = Number(draft.customTaxRatePercent || 0);
    else taxRate = 18;
    const taxAmount = draft.taxInclusive ? 0 : Math.round((taxable * taxRate) / 100);
    return {
      subscriptionPrice: afterPromo,
      setupFee: setup,
      taxRate,
      taxAmount,
      totalPayable: taxable + taxAmount,
    };
  }, [draft.monthly, draft.discountMonthly, draft.setupFee, draft.taxMode, draft.customTaxRatePercent, draft.taxInclusive]);

  if (loading) {
    return (
      <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-8 text-xs text-[var(--text-muted)]">
        Loading subscription plan editor...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-6 space-y-3 text-xs">
        <div className="font-semibold text-red-400">{loadError}</div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 text-[var(--text-primary)] cursor-pointer"
        >
          Back to Plans & Subscriptions
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={handleCancelClick}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer mb-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Plans & Subscriptions</span>
          </button>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {isNew ? 'Create Subscription Plan' : `Edit Plan: ${originalDraft.name || 'Subscription Plan'}`}
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {isNew
              ? 'Configure plan identity, billing periods, usage limits, and publishing visibility.'
              : 'Update pricing, capacity limits, and lifecycle policy without affecting historical invoices.'}
          </p>
        </div>
      </div>

      {validationError && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-400">
          {validationError}
        </div>
      )}

      {/* 5 Editor Tabs */}
      <div className="border-b border-[var(--border-primary)] flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="Plan editor sections">
        {EDITOR_TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active ? 'border-[#D62E1F] text-[var(--text-primary)]' : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: GENERAL                                                    */}
      {/* ================================================================= */}
      {activeTab === 'GENERAL' && (
        <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4 max-w-3xl text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">Plan Name *</label>
              <input
                value={draft.name}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft((d) => ({
                    ...d,
                    name: val,
                    ...(isNew && !codeManuallyEdited ? { code: suggestPlanCode(val) } : {}),
                  }));
                }}
                placeholder="e.g., Basic, Pro, Enterprise"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">Display Label (Optional)</label>
              <input
                value={draft.displayLabel}
                onChange={(e) => setDraft((d) => ({ ...d, displayLabel: e.target.value }))}
                placeholder="e.g., Gym Operations"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                Appears as a short subtitle under the plan name on the public pricing page.
              </p>
            </div>
          </div>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">Description</label>
            <textarea
              rows={3}
              value={draft.description}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
              placeholder="Summarize who this plan is built for and its key benefits..."
              className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
          </div>

          <div className="max-w-xs">
            <label className="block font-medium text-[var(--text-secondary)] mb-1">Status</label>
            <select
              value={draft.status}
              onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))}
              className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </div>

          {/* Collapsed Advanced Settings */}
          <div className="border-t border-[var(--border-secondary)] pt-3">
            <button
              type="button"
              onClick={() => setShowAdvancedCode((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span>Advanced Settings</span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showAdvancedCode ? 'rotate-180' : ''}`} />
            </button>
            {showAdvancedCode && (
              <div className="mt-3 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3.5 space-y-2 max-w-sm">
                <label className="block font-medium text-[var(--text-secondary)]">Internal Plan Code</label>
                <input
                  value={draft.code}
                  disabled={!isNew}
                  onChange={(e) => {
                    setCodeManuallyEdited(true);
                    setDraft((d) => ({ ...d, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') }));
                  }}
                  placeholder="AUTO_GENERATED"
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs font-mono text-[var(--text-primary)] disabled:opacity-60"
                />
                <p className="text-[11px] text-[var(--text-muted)]">
                  {isNew
                    ? 'Auto-suggested from plan name. Used as a unique system identifier.'
                    : 'Locked on existing plans to protect active subscriptions and billing references.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PRICING                                                    */}
      {/* ================================================================= */}
      {activeTab === 'PRICING' && (
        <div className="space-y-4 max-w-4xl text-xs">
          {/* Billing Periods Table */}
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-secondary)]">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Billing Periods</h2>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Set the total subscription price for each billing cycle. Effective monthly rate and savings vs monthly are calculated automatically.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Billing Period</th>
                    <th className="px-4 py-2.5 font-semibold">Total Price (₹)</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Effective Monthly Price</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Savings vs Monthly</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {BILLING_PERIODS.map((bp) => {
                    const price = Number(draft[bp.key] || 0);
                    const monthlyBase = Number(draft.monthly || 0);
                    const effMonthly = price / bp.months;
                    const equivMonthlyTotal = monthlyBase * bp.months;
                    const savingsPct =
                      bp.months > 1 && equivMonthlyTotal > 0
                        ? ((1 - price / equivMonthlyTotal) * 100)
                        : null;
                    return (
                      <tr key={bp.key}>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-[var(--text-primary)]">{bp.label}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{bp.durationText}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            type="number"
                            min="0"
                            value={draft[bp.key]}
                            onChange={(e) => setDraft((d) => ({ ...d, [bp.key]: e.target.value }))}
                            aria-label={`${bp.label} total price`}
                            className="w-36 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)] tabular-nums"
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-[var(--text-primary)] tabular-nums">
                          {formatCurrency(effMonthly)}/mo
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {savingsPct === null ? (
                            <span className="text-[var(--text-muted)]">—</span>
                          ) : savingsPct > 0 ? (
                            <span className="font-semibold text-emerald-400">{savingsPct.toFixed(1)}%</span>
                          ) : (
                            <span className="text-[var(--text-muted)]">0%</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Setup Fee, Trial Duration, Tax Configuration */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Setup Fee & Free Trial</h3>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">One-time setup fee (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={draft.setupFee}
                  onChange={(e) => setDraft((d) => ({ ...d, setupFee: e.target.value }))}
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
                <p className="text-[11px] text-[var(--text-muted)] mt-1">Charged once on initial subscription checkout (enter 0 for no setup fee).</p>
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">Free trial duration (days)</label>
                <input
                  type="number"
                  min="0"
                  max="365"
                  value={draft.trialDays}
                  onChange={(e) => setDraft((d) => ({ ...d, trialDays: e.target.value }))}
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Trial begins when a new gym registers or activates a trial on this plan (enter 0 for immediate billing).
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Tax Configuration</h3>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">Tax Handling</label>
                <select
                  value={draft.taxInclusive ? 'INCLUSIVE' : draft.taxMode}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'INCLUSIVE') {
                      setDraft((d) => ({ ...d, taxMode: 'PLATFORM_DEFAULT', taxInclusive: true }));
                    } else {
                      setDraft((d) => ({ ...d, taxMode: v, taxInclusive: false }));
                    }
                  }}
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="PLATFORM_DEFAULT">Use platform tax settings (GST added)</option>
                  <option value="INCLUSIVE">Tax included in price</option>
                  <option value="CUSTOM_RATE">Custom tax rate (added to price)</option>
                  <option value="EXEMPT">Tax exempt (0%)</option>
                </select>
              </div>

              {!draft.taxInclusive && draft.taxMode === 'CUSTOM_RATE' && (
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">Custom tax rate (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="28"
                    value={draft.customTaxRatePercent}
                    onChange={(e) => setDraft((d) => ({ ...d, customTaxRatePercent: e.target.value }))}
                    className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
              )}

              {/* Live Pricing Preview */}
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 space-y-1.5 text-[11px]">
                <div className="font-semibold text-[var(--text-primary)] mb-1">Monthly Checkout Preview</div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Subscription price</span>
                  <span className="tabular-nums">{formatCurrency(pricingSummary.subscriptionPrice)}</span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>One-time setup fee</span>
                  <span className="tabular-nums">{formatCurrency(pricingSummary.setupFee)}</span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>{draft.taxInclusive ? 'Tax (included)' : `Applicable tax (${pricingSummary.taxRate}%)`}</span>
                  <span className="tabular-nums">{formatCurrency(pricingSummary.taxAmount)}</span>
                </div>
                <div className="flex justify-between font-bold text-[var(--text-primary)] border-t border-[var(--border-secondary)] pt-1.5">
                  <span>Total payable</span>
                  <span className="tabular-nums">{formatCurrency(pricingSummary.totalPayable)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Clearly Separated Promotional Discounts */}
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
            <button
              type="button"
              onClick={() => setShowPromoDiscounts((v) => !v)}
              className="flex items-center justify-between w-full text-left cursor-pointer"
            >
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">Promotional Discounts (Optional)</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Additional promotional percentage deducted on top of the billing period price at checkout and on the public pricing page.
                </div>
              </div>
              <ChevronDown className={`h-4 w-4 text-[var(--text-muted)] transition-transform ${showPromoDiscounts ? 'rotate-180' : ''}`} />
            </button>
            {showPromoDiscounts && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-3 border-t border-[var(--border-secondary)]">
                {[
                  { field: 'discountMonthly', label: 'Monthly Promo (%)' },
                  { field: 'discountQuarterly', label: 'Quarterly Promo (%)' },
                  { field: 'discountHalfYearly', label: 'Half-yearly Promo (%)' },
                  { field: 'discountAnnual', label: 'Annual Promo (%)' },
                ].map((item) => (
                  <div key={item.field}>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">{item.label}</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={draft[item.field]}
                      onChange={(e) => setDraft((d) => ({ ...d, [item.field]: e.target.value }))}
                      className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: USAGE LIMITS                                               */}
      {/* ================================================================= */}
      {activeTab === 'LIMITS' && (
        <div className="space-y-4 max-w-4xl text-xs">
          {[
            { title: 'Gym Capacity', items: CAPACITY_LIMITS },
            { title: 'Communication Allowances', items: COMM_LIMITS },
            { title: 'Storage & Integrations', items: INFRA_LIMITS },
          ].map((group) => (
            <div key={group.title} className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border-secondary)]">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">{group.title}</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Resource</th>
                      <th className="px-4 py-2.5 font-semibold">Maximum</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Unlimited</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-secondary)]">
                    {group.items.map((lim) => {
                      const isUnlimited = Number(draft[lim.key]) < 0;
                      return (
                        <tr key={lim.key}>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-[var(--text-primary)]">{lim.label}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">{lim.help}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            {isUnlimited ? (
                              <span className="text-xs font-medium text-emerald-400">Unlimited</span>
                            ) : (
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={draft[lim.key]}
                                onChange={(e) => setDraft((d) => ({ ...d, [lim.key]: e.target.value }))}
                                aria-label={`${lim.label} maximum`}
                                className="w-32 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)] tabular-nums"
                              />
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isUnlimited}
                                onChange={(e) =>
                                  setDraft((d) => ({
                                    ...d,
                                    [lim.key]: e.target.checked ? -1 : Number(originalDraft[lim.key]) >= 0 ? originalDraft[lim.key] : 10,
                                  }))
                                }
                                aria-label={`Unlimited ${lim.label}`}
                                className="h-4 w-4 accent-[#D62E1F] rounded cursor-pointer"
                              />
                              <span className="text-[var(--text-secondary)]">{isUnlimited ? 'Yes' : 'No'}</span>
                            </label>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: FEATURES (CENTRALIZED INTEGRATION)                         */}
      {/* ================================================================= */}
      {activeTab === 'FEATURES' && (
        <div className="space-y-4 max-w-4xl text-xs">
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Plan Feature Summary</h2>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Feature assignments are centrally managed in Feature Management to keep dependencies and gym overrides synchronized.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (isDirty && !window.confirm('You have unsaved plan edits. Leave to Feature Management without saving?')) {
                  return;
                }
                onManageFeatures?.();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B82417] cursor-pointer shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Manage Features</span>
            </button>
          </div>

          {isNew && allPlans.length > 0 && (
            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">Copy Initial Features from an Existing Plan</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Quickly pre-fill this draft plan with a validated feature set before publishing.
                </div>
              </div>
              <select
                defaultValue=""
                onChange={(e) => {
                  const src = allPlans.find((p) => p._id === e.target.value);
                  if (src && Array.isArray(src.enabledFeatures)) {
                    setDraft((d) => ({ ...d, enabledFeatures: [...src.enabledFeatures] }));
                  }
                }}
                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="">Select plan to copy from...</option>
                {allPlans.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} ({p.enabledFeatures?.length || 0} features)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {groupedFeatures.map(([cat, { included }]) =>
              included.length > 0 ? (
                <div key={cat} className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">{cat}</div>
                  <ul className="space-y-1.5">
                    {included.map((f) => (
                      <li key={f.key} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>{f.displayName}</span>
                        {f.isSystemCore && <Lock className="h-3 w-3 text-[var(--text-muted)]" />}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null
            )}
          </div>

          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
            <button
              type="button"
              onClick={() => setShowExcludedFeatures((v) => !v)}
              className="flex items-center justify-between w-full text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span>Excluded features</span>
              <ChevronDown className={`h-4 w-4 transition-transform ${showExcludedFeatures ? 'rotate-180' : ''}`} />
            </button>
            {showExcludedFeatures && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3 border-t border-[var(--border-secondary)]">
                {featureCatalog
                  .filter((f) => !(draft.enabledFeatures || []).includes(f.key))
                  .map((f) => (
                    <div key={f.key} className="text-xs text-[var(--text-muted)]">
                      • {f.displayName} <span className="text-[11px]">({f.category})</span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 5: PUBLISHING                                                 */}
      {/* ================================================================= */}
      {activeTab === 'PUBLISHING' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 max-w-5xl text-xs items-start">
          <div className="lg:col-span-7 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
            <div className="space-y-2">
              <div className="font-semibold text-[var(--text-primary)]">Plan Visibility</div>
              <div className="space-y-2">
                {[
                  {
                    id: 'PUBLIC',
                    label: 'Public plan',
                    desc: 'Visible on the public pricing page and available during gym self-registration.',
                    checked: draft.isPublic && !draft.isCustom,
                    onSelect: () => setDraft((d) => ({ ...d, isPublic: true, isCustom: false })),
                  },
                  {
                    id: 'PRIVATE',
                    label: 'Private plan',
                    desc: 'Hidden from public pricing; can only be assigned directly by platform administrators.',
                    checked: !draft.isPublic && !draft.isCustom,
                    onSelect: () => setDraft((d) => ({ ...d, isPublic: false, isCustom: false })),
                  },
                  {
                    id: 'CUSTOM',
                    label: 'Custom plan for selected gyms',
                    desc: 'Private enterprise or bespoke arrangement for specific gym accounts.',
                    checked: draft.isCustom,
                    onSelect: () => setDraft((d) => ({ ...d, isPublic: false, isCustom: true })),
                  },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer ${
                      opt.checked ? 'border-[#D62E1F] bg-[#D62E1F]/10' : 'border-[var(--border-primary)] bg-[var(--bg-secondary)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="planVisibility"
                      checked={opt.checked}
                      onChange={opt.onSelect}
                      className="mt-0.5 accent-[#D62E1F]"
                    />
                    <div>
                      <div className="font-semibold text-[var(--text-primary)]">{opt.label}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-secondary)]">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isRecommended}
                  onChange={(e) => setDraft((d) => ({ ...d, isRecommended: e.target.checked }))}
                  className="h-4 w-4 accent-[#D62E1F] rounded"
                />
                <div>
                  <div className="font-semibold text-[var(--text-primary)]">Highlight as recommended</div>
                  <div className="text-[11px] text-[var(--text-muted)]">Displays a Recommended badge on pricing cards</div>
                </div>
              </label>

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">Display Order</label>
                <input
                  type="number"
                  min="1"
                  value={draft.sortOrder}
                  onChange={(e) => setDraft((d) => ({ ...d, sortOrder: e.target.value }))}
                  className="w-28 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--border-secondary)]">
              <div className="font-semibold text-[var(--text-primary)]">Policy for Existing Subscribers</div>
              {[
                {
                  id: 'GRANDFATHER_EXISTING',
                  label: 'Preserve existing subscription terms',
                  desc: 'Current gyms retain their existing subscription pricing and entitlements according to their agreed plan version.',
                },
                {
                  id: 'APPLY_ON_RENEWAL',
                  label: 'Apply changes at the next renewal',
                  desc: 'Existing gyms keep current terms until their next billing renewal.',
                },
                {
                  id: 'APPLY_IMMEDIATELY',
                  label: 'Apply changes immediately',
                  desc: 'Updated entitlements and limits apply to existing subscribers immediately (already-paid invoices remain unchanged).',
                },
              ].map((pol) => (
                <label
                  key={pol.id}
                  className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer ${
                    draft.subscriberPolicy === pol.id ? 'border-[#D62E1F] bg-[#D62E1F]/10' : 'border-[var(--border-primary)] bg-[var(--bg-secondary)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="subscriberPolicy"
                    checked={draft.subscriberPolicy === pol.id}
                    onChange={() => setDraft((d) => ({ ...d, subscriberPolicy: pol.id }))}
                    className="mt-0.5 accent-[#D62E1F]"
                  />
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">{pol.label}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">{pol.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Public Pricing Card Preview */}
          <div className="lg:col-span-5 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Public Pricing Preview
              </span>
              {draft.isRecommended && (
                <span className="inline-flex items-center gap-1 rounded bg-[#D62E1F] px-2 py-0.5 text-[10px] font-bold text-white">
                  <Sparkles className="h-3 w-3" /> Recommended
                </span>
              )}
            </div>
            <div>
              <h3 className="text-lg font-bold text-[var(--text-primary)]">{draft.name || 'Untitled Plan'}</h3>
              {draft.displayLabel && <div className="text-xs text-[#F24B3D] font-medium">{draft.displayLabel}</div>}
              <p className="text-xs text-[var(--text-muted)] mt-1">{draft.description || 'Plan description appears here.'}</p>
            </div>
            <div className="pt-2 border-t border-[var(--border-secondary)]">
              <div className="text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {formatCurrency(pricingSummary.subscriptionPrice)}
                <span className="text-xs font-normal text-[var(--text-muted)]"> / month</span>
              </div>
              {Number(draft.trialDays) > 0 && (
                <div className="text-[11px] text-emerald-400 mt-0.5">{draft.trialDays}-day free trial</div>
              )}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] space-y-1 pt-2 border-t border-[var(--border-secondary)]">
              <div>
                • {Number(draft.maxActiveClients) < 0 ? 'Unlimited' : draft.maxActiveClients} active members ·{' '}
                {Number(draft.maxBranches) < 0 ? 'Unlimited' : draft.maxBranches}{' '}
                {Number(draft.maxBranches) === 1 ? 'branch' : 'branches'}
              </div>
              <div>
                • {Number(draft.maxBiometricDevices) < 0 ? 'Unlimited' : draft.maxBiometricDevices}{' '}
                {Number(draft.maxBiometricDevices) === 1 ? 'biometric device' : 'biometric devices'}
              </div>
              <div>• {draft.enabledFeatures?.length || 0} included platform features</div>
            </div>
            {!draft.isPublic && (
              <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-2 text-[11px] text-amber-300">
                This plan is set to {draft.isCustom ? 'Custom' : 'Private'} and will not appear on the public pricing page.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sticky Bottom Action Bar */}
      <div className="fixed bottom-0 left-0 lg:left-64 right-0 z-30 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)]/95 px-4 sm:px-8 py-3">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-muted)]">
            {isDirty ? (
              <span className="text-amber-400 font-medium">Unsaved changes</span>
            ) : (
              <span>All changes saved</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCancelClick}
              className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Cancel
            </button>
            {isDirty && (
              <button
                type="button"
                onClick={() => {
                  setDraft(originalDraft);
                  setValidationError('');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Discard Changes</span>
              </button>
            )}
            {!isNew && (
              <button
                type="button"
                disabled={previewLoading}
                onClick={handleOpenImpactPreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{previewLoading ? 'Checking Impact...' : 'Preview Impact'}</span>
              </button>
            )}
            {isNew ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave('DRAFT')}
                  className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave('PUBLISHED')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B82417] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? 'Saving...' : 'Review & Publish'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B82417] disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Plan Change Impact Preview Modal */}
      {impactModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Plan change impact preview"
        >
          <div className="w-full max-w-2xl rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4 max-h-[88vh] overflow-y-auto text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">Plan Change Impact Preview</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {draft.name} · {impactModal.affectedSubscribersCount || 0} active{' '}
                  {impactModal.affectedSubscribersCount === 1 ? 'gym' : 'gyms'} subscribed
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImpactModal(null)}
                aria-label="Close impact preview"
                className="p-1.5 rounded-lg border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {buildDiffRows.length > 0 ? (
              <table className="w-full text-left text-xs border border-[var(--border-secondary)] rounded-lg overflow-hidden">
                <thead className="bg-[var(--bg-secondary)] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Setting</th>
                    <th className="px-3 py-2 font-semibold">Previous</th>
                    <th className="px-3 py-2 font-semibold">New</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {buildDiffRows.map((r) => (
                    <tr key={r.label}>
                      <td className="px-3 py-2 font-medium text-[var(--text-primary)]">{r.label}</td>
                      <td className="px-3 py-2 text-[var(--text-muted)]">{r.prev}</td>
                      <td className="px-3 py-2 font-semibold text-emerald-400">{r.next}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-[var(--text-muted)]">
                No pricing or usage limit changes detected in draft.
              </div>
            )}

            {impactModal.gymsExceedingNewLimitsCount > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-300 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <strong>
                    {impactModal.gymsExceedingNewLimitsCount} existing{' '}
                    {impactModal.gymsExceedingNewLimitsCount === 1 ? 'gym' : 'gyms'} may exceed the proposed usage limits.
                  </strong>{' '}
                  Existing records will not be deleted; new resource creation may be restricted according to the subscriber policy.
                </div>
              </div>
            )}

            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">Change summary (optional)</label>
              <input
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
                placeholder="e.g., Adjusted annual pricing and member limits"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setImpactModal(null)}
                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(null, changeSummary)}
                className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B82417] disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Confirm & Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
