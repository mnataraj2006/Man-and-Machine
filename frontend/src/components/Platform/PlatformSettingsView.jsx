import React, { useEffect, useMemo, useState } from 'react';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Cpu,
  CreditCard,
  Database,
  ExternalLink,
  History,
  LifeBuoy,
  Lock,
  Monitor,
  Moon,
  Palette,
  Plug,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Shield,
  Sliders,
  Sparkles,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import platformService from '../../services/platformService';
import { useTheme } from '../../context/ThemeContext';

const CATEGORIES = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'branding', label: 'Branding', icon: Palette },
  { id: 'security', label: 'Security & Access', icon: Shield },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'payments', label: 'Payment & Sandbox', icon: CreditCard },
  { id: 'defaults', label: 'Platform Defaults', icon: Sliders },
  { id: 'support', label: 'Customer Support', icon: LifeBuoy },
  { id: 'features', label: 'Features & Modules', icon: Sparkles },
  { id: 'maintenance', label: 'Maintenance', icon: Wrench },
  { id: 'retention', label: 'Data & Retention', icon: Database },
  { id: 'advanced', label: 'Advanced', icon: Cpu },
];

const DEFAULT_BRANDING = {
  primaryColor: '#F24B3D',
  accentColor: '#F97316',
  logoUrl: '',
  faviconUrl: '',
  loginSubtitle: 'Gym Operations & Biometric Control',
  emailHeaderName: `${DEFAULT_SAAS_BRAND.appName} SaaS`,
};

function normalizeDraft(s) {
  if (!s) return null;
  return {
    businessName: s.businessName || `${DEFAULT_SAAS_BRAND.appName} SaaS`,
    supportEmail: s.supportEmail || '',
    supportPhone: s.supportPhone || '',
    supportConfig: {
      phoneEnabled: Boolean(s.supportConfig?.phoneEnabled),
      whatsappEnabled: Boolean(s.supportConfig?.whatsappEnabled),
      whatsappNumber: s.supportConfig?.whatsappNumber || '',
      emailEnabled: Boolean(s.supportConfig?.emailEnabled),
      businessDays: s.supportConfig?.businessDays || 'Monday – Saturday',
      openingHour: s.supportConfig?.openingHour || '09:00',
      closingHour: s.supportConfig?.closingHour || '19:00',
      timezone: s.supportConfig?.timezone || 'Asia/Kolkata',
      availabilityMessage: s.supportConfig?.availabilityMessage || '',
    },
    defaultCurrency: s.defaultCurrency || 'INR',
    supportedCurrencies: Array.isArray(s.supportedCurrencies) ? s.supportedCurrencies : ['INR', 'USD'],
    general: {
      description: s.general?.description || '',
      websiteUrl: s.general?.websiteUrl || '',
      defaultTimezone: s.general?.defaultTimezone || 'Asia/Kolkata',
      defaultLocale: s.general?.defaultLocale || 'en-IN',
      defaultDateFormat: s.general?.defaultDateFormat || 'DD/MM/YYYY',
      defaultTimeFormat: s.general?.defaultTimeFormat || '12h',
    },
    platformBranding: {
      primaryColor: s.platformBranding?.primaryColor || '#F24B3D',
      accentColor: s.platformBranding?.accentColor || '#F97316',
      logoUrl: s.platformBranding?.logoUrl || '',
      faviconUrl: s.platformBranding?.faviconUrl || '',
      loginSubtitle: s.platformBranding?.loginSubtitle || 'Gym Operations & Biometric Control',
      emailHeaderName: s.platformBranding?.emailHeaderName || `${DEFAULT_SAAS_BRAND.appName} SaaS`,
    },
    securityPolicy: {
      minPasswordLength: s.securityPolicy?.minPasswordLength ?? 8,
      requireUppercase: s.securityPolicy?.requireUppercase !== false,
      requireNumber: s.securityPolicy?.requireNumber !== false,
      requireSpecialChar: Boolean(s.securityPolicy?.requireSpecialChar),
      maxLoginAttempts: s.securityPolicy?.maxLoginAttempts ?? 5,
      lockoutDurationMinutes: s.securityPolicy?.lockoutDurationMinutes ?? 15,
      requirePlatformMfa: Boolean(s.securityPolicy?.requirePlatformMfa),
      sessionExpirationMinutes: s.securityPolicy?.sessionExpirationMinutes ?? 1440,
      sessionInactivityMinutes: s.securityPolicy?.sessionInactivityMinutes ?? 0,
      allowSupportAccess: s.securityPolicy?.allowSupportAccess !== false,
      maxSupportSessionMinutes: s.securityPolicy?.maxSupportSessionMinutes ?? 60,
    },
    notificationDefaults: {
      inAppEnabled: s.notificationDefaults?.inAppEnabled !== false,
      emailEnabled: s.notificationDefaults?.emailEnabled !== false,
      whatsappEnabled: Boolean(s.notificationDefaults?.whatsappEnabled),
      senderDisplayName: s.notificationDefaults?.senderDisplayName || DEFAULT_SAAS_BRAND.appName,
      senderEmail: s.notificationDefaults?.senderEmail || '',
      retryAttempts: s.notificationDefaults?.retryAttempts ?? 3,
      defaultChannels: Array.isArray(s.notificationDefaults?.defaultChannels)
        ? s.notificationDefaults.defaultChannels
        : ['IN_APP'],
    },
    platformDefaults: {
      defaultTrialDays: s.platformDefaults?.defaultTrialDays ?? 14,
      defaultGracePeriodDays: s.platformDefaults?.defaultGracePeriodDays ?? 7,
      defaultTimezone: s.platformDefaults?.defaultTimezone || 'Asia/Kolkata',
      defaultLocale: s.platformDefaults?.defaultLocale || 'en-IN',
      defaultBranchCurrency: s.platformDefaults?.defaultBranchCurrency || 'INR',
      allowPublicGymSignup: s.platformDefaults?.allowPublicGymSignup !== false,
    },
    retentionPolicy: {
      auditLogRetentionDays: s.retentionPolicy?.auditLogRetentionDays ?? 365,
      securityActivityRetentionDays: s.retentionPolicy?.securityActivityRetentionDays ?? 90,
      notificationHistoryRetentionDays: s.retentionPolicy?.notificationHistoryRetentionDays ?? 90,
      archivedAnnouncementRetentionDays: s.retentionPolicy?.archivedAnnouncementRetentionDays ?? 180,
      expiredSupportSessionRetentionDays: s.retentionPolicy?.expiredSupportSessionRetentionDays ?? 90,
      backupRetentionDays: s.retentionPolicy?.backupRetentionDays ?? 30,
      retentionExecution: {
        enabled: Boolean(s.retentionPolicy?.retentionExecution?.enabled),
        lastDryRunAt: s.retentionPolicy?.retentionExecution?.lastDryRunAt || null,
        lastRunAt: s.retentionPolicy?.retentionExecution?.lastRunAt || null,
        lastSummary: s.retentionPolicy?.retentionExecution?.lastSummary || null,
      },
    },
    maintenanceMode: {
      enabled: Boolean(s.maintenanceMode?.enabled),
      message: s.maintenanceMode?.message || 'Scheduled maintenance in progress.',
      scheduledStart: s.maintenanceMode?.scheduledStart
        ? new Date(s.maintenanceMode.scheduledStart).toISOString().slice(0, 16)
        : '',
      scheduledEnd: s.maintenanceMode?.scheduledEnd
        ? new Date(s.maintenanceMode.scheduledEnd).toISOString().slice(0, 16)
        : '',
      reason: s.maintenanceMode?.reason || '',
      allowPlatformAdmins: true,
      affectedPortals: Array.isArray(s.maintenanceMode?.affectedPortals)
        ? s.maintenanceMode.affectedPortals
        : ['TENANT_ADMIN', 'MEMBER', 'TRAINER', 'PUBLIC_SIGNUP'],
    },
    featureFlags: {
      ...(s.featureFlags || {}),
      publicGymRegistration: s.featureFlags?.publicGymRegistration !== false,
      freeTrialsEnabled: s.featureFlags?.freeTrialsEnabled !== false,
    },
  };
}

function StatusPill({ status }) {
  const s = String(status || '').toUpperCase();
  const cls =
    s.includes('CONFIGURED_LIVE') || s === 'CONNECTED' || s === 'CONFIGURED' || s === 'COMPLETED' || s === 'ONLINE_ACTIVITY_DETECTED' || s === 'HEALTHY'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : s.includes('SANDBOX') || s === 'READY_TO_VERIFY' || s === 'READY' || s === 'NO_LIVE_HEARTBEAT' || s === 'NO_BACKUPS_YET'
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      : 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase ${cls}`}>
      {s.replace(/_/g, ' ')}
    </span>
  );
}

export default function PlatformSettingsView({
  settings,
  workspace,
  loading,
  error,
  onRefresh,
  onSaveSettings,
  onNotify,
  onNavigateSection,
}) {
  const { theme, resolvedTheme, setTheme, isSaving: isThemeSaving } = useTheme();
  const [activeTab, setActiveTab] = useState('general');
  const [draft, setDraft] = useState(() => normalizeDraft(settings));
  const [baselineJson, setBaselineJson] = useState(() => JSON.stringify(normalizeDraft(settings)));
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [confirmSaveModal, setConfirmSaveModal] = useState(null);
  const [testingKey, setTestingKey] = useState('');
  const [testResults, setTestResults] = useState({});
  const [runningBackup, setRunningBackup] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyCategory, setHistoryCategory] = useState('ALL');
  const [paymentConfig, setPaymentConfig] = useState(null);
  const [paymentConfigLoading, setPaymentConfigLoading] = useState(false);
  const [reusableCodeInput, setReusableCodeInput] = useState('');
  const [generatedReusableCode, setGeneratedReusableCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [testerBusy, setTesterBusy] = useState(false);
  const [testerError, setTesterError] = useState('');
  const [maintenanceHistory, setMaintenanceHistory] = useState([]);

  useEffect(() => {
    if (activeTab !== 'maintenance') return;
    let cancelled = false;
    platformService
      .getSettingsHistory({ category: 'maintenance', limit: 8 })
      .then((res) => {
        if (!cancelled) setMaintenanceHistory(res.items || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeTab, settings?.configVersion]);

  useEffect(() => {
    if (activeTab !== 'payments') return;
    let cancelled = false;
    setPaymentConfigLoading(true);
    platformService
      .getPaymentConfig()
      .then((res) => {
        if (!cancelled) setPaymentConfig(res.config || null);
      })
      .catch((err) => {
        if (!cancelled) setTesterError(err.message || 'Failed to load payment configuration.');
      })
      .finally(() => {
        if (!cancelled) setPaymentConfigLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    const next = normalizeDraft(settings);
    if (next) {
      setDraft(next);
      setBaselineJson(JSON.stringify(next));
      setValidationError('');
    }
  }, [settings]);

  const isDirty = useMemo(() => {
    if (!draft) return false;
    return JSON.stringify(draft) !== baselineJson;
  }, [draft, baselineJson]);

  useEffect(() => {
    const handler = (e) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  const handleResetUnsaved = () => {
    const clean = normalizeDraft(settings);
    setDraft(clean);
    setValidationError('');
    onNotify?.('info', 'Unsaved changes reset.');
  };

  const validateDraft = (d) => {
    if (!d.businessName.trim()) return 'Platform display name is required.';
    if (d.supportEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.supportEmail.trim())) {
      return 'Please enter a valid support email address.';
    }
    if (d.supportConfig?.emailEnabled && !d.supportEmail.trim()) {
      return 'Support email address is required when Email Support is enabled.';
    }
    if (d.supportConfig?.phoneEnabled && !d.supportPhone.trim()) {
      return 'Support phone number is required when Phone Support is enabled.';
    }
    if (d.supportConfig?.whatsappEnabled && !d.supportConfig?.whatsappNumber?.trim()) {
      return 'WhatsApp number is required when WhatsApp Support is enabled.';
    }
    if (d.general.websiteUrl.trim()) {
      const u = d.general.websiteUrl.trim();
      if (!(u.startsWith('http://') || u.startsWith('https://') || (u.startsWith('/') && !u.startsWith('//')))) {
        return 'Official website URL must start with http://, https://, or /.';
      }
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(d.platformBranding.primaryColor.trim())) {
      return 'Primary brand color must be a valid 6-digit hex color (e.g. #F24B3D).';
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(d.platformBranding.accentColor.trim())) {
      return 'Accent color must be a valid 6-digit hex color (e.g. #F97316).';
    }
    if (Number(d.securityPolicy.minPasswordLength) < 8) {
      return 'Minimum password length cannot be lowered below 8 characters.';
    }
    if (d.notificationDefaults.senderEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.notificationDefaults.senderEmail.trim())) {
      return 'Notification sender email must be a valid email address.';
    }
    if (
      d.maintenanceMode.scheduledStart &&
      d.maintenanceMode.scheduledEnd &&
      new Date(d.maintenanceMode.scheduledEnd) <= new Date(d.maintenanceMode.scheduledStart)
    ) {
      return 'Maintenance end time must be after start time.';
    }
    return '';
  };

  const executeSave = async () => {
    setSaving(true);
    setValidationError('');
    try {
      const payload = {
        ...draft,
        expectedVersion: settings?.configVersion || 1,
        auditCategory: activeTab,
        maintenanceMode: {
          ...draft.maintenanceMode,
          scheduledStart: draft.maintenanceMode.scheduledStart || null,
          scheduledEnd: draft.maintenanceMode.scheduledEnd || null,
          allowPlatformAdmins: true,
        },
      };
      await onSaveSettings(payload);
      setConfirmSaveModal(null);
    } catch (err) {
      setValidationError(err.message || 'Failed to save platform settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = () => {
    if (!draft || !isDirty || saving) return;
    const errMsg = validateDraft(draft);
    if (errMsg) {
      setValidationError(errMsg);
      return;
    }
    const prev = normalizeDraft(settings);
    const enablingMaint = !prev?.maintenanceMode?.enabled && draft.maintenanceMode.enabled;
    const securityChanged = JSON.stringify(prev?.securityPolicy) !== JSON.stringify(draft.securityPolicy);
    const defaultsChanged = JSON.stringify(prev?.platformDefaults) !== JSON.stringify(draft.platformDefaults);

    if (enablingMaint || securityChanged || defaultsChanged) {
      const impacts = [];
      if (enablingMaint) {
        impacts.push('Maintenance Mode will restrict tenant, trainer, member, and public signup portals (Platform Admins remain allowed).');
      }
      if (securityChanged) {
        impacts.push('Security Policy updates apply globally to password and login protection rules.');
      }
      if (defaultsChanged) {
        impacts.push('Platform Defaults apply only to newly created tenants and will NOT overwrite existing tenant settings.');
      }
      setConfirmSaveModal({
        title: enablingMaint ? 'Confirm Maintenance Mode Activation' : 'Confirm Global Configuration Change',
        impacts,
      });
      return;
    }
    executeSave();
  };

  const handleTestIntegration = async (providerKey) => {
    setTestingKey(providerKey);
    try {
      const res = await platformService.testIntegration(providerKey);
      setTestResults((prev) => ({ ...prev, [providerKey]: res.result }));
      onNotify?.(
        res.result?.status === 'CONNECTED' ? 'success' : 'info',
        `${providerKey}: ${res.result?.message || res.result?.status}`
      );
    } catch (err) {
      onNotify?.('error', err.message || `Failed to test ${providerKey}`);
    } finally {
      setTestingKey('');
    }
  };

  const handleRunBackup = async () => {
    setRunningBackup(true);
    try {
      await platformService.runBackupNow();
      onNotify?.('success', 'Encrypted backup completed.');
      onRefresh?.();
    } catch (err) {
      onNotify?.('error', err.message || 'Backup execution failed.');
    } finally {
      setRunningBackup(false);
    }
  };

  const loadHistory = async (cat = historyCategory) => {
    setHistoryLoading(true);
    try {
      const res = await platformService.getSettingsHistory({ category: cat, limit: 30 });
      setHistoryItems(res.items || []);
    } catch (err) {
      onNotify?.('error', err.message || 'Failed to load configuration history.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const openHistoryModal = () => {
    setHistoryOpen(true);
    loadHistory(historyCategory);
  };

  if (loading && !draft) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-lg bg-[var(--bg-card)] border border-[var(--border-secondary)] animate-pulse" />
        <div className="h-96 rounded-lg bg-[var(--bg-card)] border border-[var(--border-secondary)] animate-pulse" />
      </div>
    );
  }

  if (error && !draft) {
    return (
      <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-6 flex items-center justify-between gap-4 text-xs">
        <div>
          <h2 className="text-sm font-bold uppercase text-rose-300">Unable to load platform settings</h2>
          <p className="text-rose-200/80 mt-0.5">{error}</p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded-xl bg-[#D62E1F] px-4 py-2 font-medium text-white cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!draft) return null;

  const integrations = workspace?.integrations || [];
  const securityOverview = workspace?.securityOverview || {};
  const featuresSummary = workspace?.featuresSummary || {};
  const operationalHealth = workspace?.operationalHealth || {};
  const advancedInfo = workspace?.advancedInfo || {};

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-[var(--text-primary)]">Platform Settings</h1>
            {isDirty && (
              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase text-amber-300">
                Unsaved Changes
              </span>
            )}
            {draft.maintenanceMode.enabled && (
              <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase text-rose-300">
                Maintenance Active
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Configure global platform behavior, security, integrations, and operational preferences.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[#7E7E7E]">
            <span>
              Last updated:{' '}
              <strong className="text-[#C8C8C8]">
                {settings?.updatedAt ? new Date(settings.updatedAt).toLocaleString() : '—'}
              </strong>
            </span>
            <span>
              Updated by:{' '}
              <strong className="text-[#C8C8C8]">
                {settings?.updatedBy?.name || settings?.updatedBy?.email || 'System Default'}
              </strong>
            </span>
            <span className="font-mono text-[var(--text-muted)]">Config v{settings?.configVersion || 1}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 py-2 font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Settings
          </button>
          <button
            type="button"
            onClick={openHistoryModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 py-2 font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
          >
            <History className="h-3.5 w-3.5" /> Configuration History
          </button>
          {isDirty && (
            <button
              type="button"
              onClick={handleResetUnsaved}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Unsaved Changes
            </button>
          )}
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={handleSaveClick}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 font-medium text-white disabled:opacity-40 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>

      {validationError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-2">
          <span>{validationError}</span>
          <button type="button" onClick={() => setValidationError('')} className="text-rose-300 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Layout: Sidebar on Desktop, Scrollable Tabs on Mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <nav aria-label="Platform settings categories" className="lg:col-span-3">
          <div className="flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-2">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const active = activeTab === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveTab(cat.id)}
                  className={`flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D62E1F] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[#1E1E1E] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="lg:col-span-9 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-5 text-xs">
          {/* 1. GENERAL */}
          {activeTab === 'support' && (
            <div className="space-y-5 text-xs">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Customer Support Channels &amp; Hours</h2>
                <p className="text-[var(--text-muted)] mt-0.5">
                  Configure direct phone, WhatsApp, and email support shown to all registered gyms on their Help &amp; Support page.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2.5">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="font-semibold text-[var(--text-primary)]">Phone Support</span>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.supportConfig?.phoneEnabled)}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          supportConfig: { ...d.supportConfig, phoneEnabled: e.target.checked },
                        }))
                      }
                    />
                  </label>
                  <input
                    value={draft.supportPhone}
                    onChange={(e) => setDraft((d) => ({ ...d, supportPhone: e.target.value }))}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>

                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2.5">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="font-semibold text-[var(--text-primary)]">WhatsApp Support</span>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.supportConfig?.whatsappEnabled)}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          supportConfig: { ...d.supportConfig, whatsappEnabled: e.target.checked },
                        }))
                      }
                    />
                  </label>
                  <input
                    value={draft.supportConfig?.whatsappNumber || ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        supportConfig: { ...d.supportConfig, whatsappNumber: e.target.value },
                      }))
                    }
                    placeholder="+91 98765 43210"
                    className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>

                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2.5">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="font-semibold text-[var(--text-primary)]">Email Support</span>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.supportConfig?.emailEnabled)}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          supportConfig: { ...d.supportConfig, emailEnabled: e.target.checked },
                        }))
                      }
                    />
                  </label>
                  <input
                    type="email"
                    value={draft.supportEmail}
                    onChange={(e) => setDraft((d) => ({ ...d, supportEmail: e.target.value }))}
                    placeholder="support@yourdomain.com"
                    className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Business Days</label>
                  <input
                    value={draft.supportConfig?.businessDays || ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        supportConfig: { ...d.supportConfig, businessDays: e.target.value },
                      }))
                    }
                    placeholder="Monday – Saturday"
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Opening Hour</label>
                  <input
                    value={draft.supportConfig?.openingHour || ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        supportConfig: { ...d.supportConfig, openingHour: e.target.value },
                      }))
                    }
                    placeholder="09:00"
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Closing Hour</label>
                  <input
                    value={draft.supportConfig?.closingHour || ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        supportConfig: { ...d.supportConfig, closingHour: e.target.value },
                      }))
                    }
                    placeholder="19:00"
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Support Timezone</label>
                  <input
                    value={draft.supportConfig?.timezone || ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        supportConfig: { ...d.supportConfig, timezone: e.target.value },
                      }))
                    }
                    placeholder="Asia/Kolkata"
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Availability Message</label>
                  <input
                    value={draft.supportConfig?.availabilityMessage || ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        supportConfig: { ...d.supportConfig, availabilityMessage: e.target.value },
                      }))
                    }
                    placeholder="Our team responds to calls and WhatsApp messages during business hours."
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'general' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">General Platform Settings</h2>
                <p className="text-[#8E8E8E] mt-0.5">
                  Global SaaS identity and regional defaults. Existing tenants retain their own branch currency, timezone, and locale overrides.
                </p>
              </div>

              {/* Appearance (Light / Dark / System Theme) */}
              <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="font-bold text-[var(--text-primary)]">Control Center Appearance</div>
                  <div className="text-[11px] text-[#8E8E8E]">
                    Switch between Dark, Light, or System theme for your Platform Control Center (saved per user).
                    Active: <strong className="uppercase text-[#D0D0D0]">{resolvedTheme}</strong>
                  </div>
                </div>
                <div className="inline-flex rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-1 gap-1 shrink-0">
                  {[
                    { id: 'dark', label: 'Dark', icon: Moon },
                    { id: 'light', label: 'Light', icon: Sun },
                    { id: 'system', label: 'System', icon: Monitor },
                  ].map((opt) => {
                    const TIcon = opt.icon;
                    const active = theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isThemeSaving}
                        onClick={() => {
                          setTheme(opt.id);
                          onNotify?.('success', `Platform theme switched to ${opt.label}.`);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#D62E1F] text-white'
                            : 'text-[var(--text-secondary)] hover:bg-[#1E1E1E] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <TIcon className="h-3.5 w-3.5" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Platform Display Name *</label>
                  <input
                    value={draft.businessName}
                    onChange={(e) => setDraft((d) => ({ ...d, businessName: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Support Email *</label>
                  <input
                    type="email"
                    value={draft.supportEmail}
                    onChange={(e) => setDraft((d) => ({ ...d, supportEmail: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Support Phone Number</label>
                  <input
                    value={draft.supportPhone}
                    onChange={(e) => setDraft((d) => ({ ...d, supportPhone: e.target.value }))}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Official Website URL</label>
                  <input
                    value={draft.general.websiteUrl}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, general: { ...d.general, websiteUrl: e.target.value } }))
                    }
                    placeholder="https://manandmachine.in"
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Platform Description</label>
                  <textarea
                    rows={2}
                    value={draft.general.description}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, general: { ...d.general, description: e.target.value } }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Default Currency (Global / New Tenants)</label>
                  <select
                    value={draft.defaultCurrency}
                    onChange={(e) => setDraft((d) => ({ ...d, defaultCurrency: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  >
                    {['INR', 'USD', 'AED', 'GBP', 'EUR', 'SGD'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Default Timezone</label>
                  <select
                    value={draft.general.defaultTimezone}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, general: { ...d.general, defaultTimezone: e.target.value } }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  >
                    {['Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'Asia/Singapore'].map((tz) => (
                      <option key={tz} value={tz}>{tz}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Default Locale</label>
                  <select
                    value={draft.general.defaultLocale}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, general: { ...d.general, defaultLocale: e.target.value } }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  >
                    <option value="en-IN">en-IN (India)</option>
                    <option value="en-US">en-US (United States)</option>
                    <option value="en-GB">en-GB (United Kingdom)</option>
                    <option value="en-AE">en-AE (UAE)</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Date Format</label>
                    <select
                      value={draft.general.defaultDateFormat}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, general: { ...d.general, defaultDateFormat: e.target.value } }))
                      }
                      className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                    >
                      <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                      <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                      <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Time Format</label>
                    <select
                      value={draft.general.defaultTimeFormat}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, general: { ...d.general, defaultTimeFormat: e.target.value } }))
                      }
                      className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                    >
                      <option value="12h">12-hour</option>
                      <option value="24h">24-hour</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. BRANDING */}
          {activeTab === 'branding' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Platform Branding</h2>
                  <p className="text-[#8E8E8E] mt-0.5">
                    Manage SaaS-level branding and login/email headers. Individual gym tenants keep their own custom branding.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, platformBranding: { ...DEFAULT_BRANDING } }))}
                  className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 text-[11px] font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
                >
                  Reset to Default
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Primary Brand Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/^#[0-9A-Fa-f]{6}$/.test(draft.platformBranding.primaryColor) ? draft.platformBranding.primaryColor : '#F24B3D'}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, platformBranding: { ...d.platformBranding, primaryColor: e.target.value } }))
                      }
                      className="h-9 w-12 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] cursor-pointer"
                    />
                    <input
                      value={draft.platformBranding.primaryColor}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, platformBranding: { ...d.platformBranding, primaryColor: e.target.value } }))
                      }
                      className="flex-1 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 font-mono text-[var(--text-primary)]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Accent Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/^#[0-9A-Fa-f]{6}$/.test(draft.platformBranding.accentColor) ? draft.platformBranding.accentColor : '#F97316'}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, platformBranding: { ...d.platformBranding, accentColor: e.target.value } }))
                      }
                      className="h-9 w-12 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] cursor-pointer"
                    />
                    <input
                      value={draft.platformBranding.accentColor}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, platformBranding: { ...d.platformBranding, accentColor: e.target.value } }))
                      }
                      className="flex-1 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 font-mono text-[var(--text-primary)]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Logo URL (https:// or /path)</label>
                  <input
                    value={draft.platformBranding.logoUrl}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, platformBranding: { ...d.platformBranding, logoUrl: e.target.value } }))
                    }
                    placeholder="/logo.png"
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Favicon URL</label>
                  <input
                    value={draft.platformBranding.faviconUrl}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, platformBranding: { ...d.platformBranding, faviconUrl: e.target.value } }))
                    }
                    placeholder="/favicon.ico"
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Login Screen Subtitle</label>
                  <input
                    value={draft.platformBranding.loginSubtitle}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, platformBranding: { ...d.platformBranding, loginSubtitle: e.target.value } }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Email Header Name</label>
                  <input
                    value={draft.platformBranding.emailHeaderName}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, platformBranding: { ...d.platformBranding, emailHeaderName: e.target.value } }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2">
                <div className="text-[11px] uppercase text-[var(--text-muted)]">Live Branding Preview</div>
                <div className="flex items-center justify-between rounded-xl border border-[#2C2C2C] bg-[var(--bg-secondary)] p-4">
                  <div className="flex items-center gap-3">
                    <div
                      className="h-9 w-9 rounded-lg flex items-center justify-center font-black text-[var(--text-primary)] text-xs"
                      style={{ backgroundColor: draft.platformBranding.primaryColor || '#F24B3D' }}
                    >
                      {(draft.businessName || 'MM').slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="font-bold text-[var(--text-primary)]">{draft.businessName}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">{draft.platformBranding.loginSubtitle}</div>
                    </div>
                  </div>
                  <span
                    className="rounded-lg px-3 py-1.5 text-[11px] font-bold uppercase text-[var(--text-primary)]"
                    style={{ backgroundColor: draft.platformBranding.accentColor || '#F97316' }}
                  >
                    Primary CTA
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* 3. SECURITY & ACCESS */}
          {activeTab === 'security' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Security & Access Policies</h2>
                <p className="text-[#8E8E8E] mt-0.5">
                  Centralized password, login protection, and support-access controls. Existing JWT & RBAC enforcement cannot be bypassed.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
                  <div className="font-bold uppercase text-[#F24B3D] text-[11px]">Password & Login Policy</div>
                  <div>
                    <label className="block text-[var(--text-muted)] text-[11px] uppercase mb-1">Minimum Password Length (min 8)</label>
                    <input
                      type="number"
                      min={8}
                      max={64}
                      value={draft.securityPolicy.minPasswordLength}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          securityPolicy: { ...d.securityPolicy, minPasswordLength: Number(e.target.value) },
                        }))
                      }
                      className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[var(--text-muted)] text-[11px] uppercase mb-1">Max Login Attempts</label>
                      <input
                        type="number"
                        min={3}
                        max={20}
                        value={draft.securityPolicy.maxLoginAttempts}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            securityPolicy: { ...d.securityPolicy, maxLoginAttempts: Number(e.target.value) },
                          }))
                        }
                        className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[var(--text-muted)] text-[11px] uppercase mb-1">Lockout (Minutes)</label>
                      <input
                        type="number"
                        min={5}
                        max={1440}
                        value={draft.securityPolicy.lockoutDurationMinutes}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            securityPolicy: { ...d.securityPolicy, lockoutDurationMinutes: Number(e.target.value) },
                          }))
                        }
                        className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.securityPolicy.requireUppercase}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          securityPolicy: { ...d.securityPolicy, requireUppercase: e.target.checked },
                        }))
                      }
                    />
                    Require uppercase letter
                  </label>
                  <label className="flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.securityPolicy.requireNumber}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          securityPolicy: { ...d.securityPolicy, requireNumber: e.target.checked },
                        }))
                      }
                    />
                    Require numeric digit
                  </label>
                  <label className="flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.securityPolicy.requireSpecialChar}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          securityPolicy: { ...d.securityPolicy, requireSpecialChar: e.target.checked },
                        }))
                      }
                    />
                    Require special character
                  </label>
                </div>

                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
                  <div className="font-bold uppercase text-[#F24B3D] text-[11px]">Session & Access Enforcement</div>
                  <div className="space-y-1.5 text-[11px] text-[var(--text-secondary)]">
                    <div>JWT Lifetime (Env): <strong className="text-[var(--text-primary)]">{securityOverview.jwtExpiresIn || '7d'}</strong></div>
                    <div>Password Hashing: <strong className="text-[var(--text-primary)]">{securityOverview.passwordHashing || 'bcrypt'}</strong></div>
                    <div>Token Revocation (tokenVersion): <strong className="text-emerald-400">ACTIVE</strong></div>
                    <div>Auth Rate Limiting: <strong className="text-emerald-400">ACTIVE</strong></div>
                    <div>Platform RBAC Roles: <strong className="text-[var(--text-primary)]">{securityOverview.platformRolesCount ?? 0}</strong></div>
                    <div className="rounded-lg border border-[#2D2D2D] bg-[var(--bg-card)] p-2.5 text-[var(--text-muted)]">
                      Two-Factor Auth (2FA):{' '}
                      <strong className={securityOverview.twoFactorAuth?.available ? 'text-emerald-400' : 'text-amber-300'}>
                        {securityOverview.twoFactorAuth?.available ? 'Available (TOTP MFA)' : 'Unavailable'}
                      </strong>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-[var(--border-primary)] space-y-2.5">
                    <label className="flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.securityPolicy.requirePlatformMfa)}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            securityPolicy: { ...d.securityPolicy, requirePlatformMfa: e.target.checked },
                          }))
                        }
                      />
                      Require TOTP MFA for Platform Staff (Owner recovery remains accessible)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[var(--text-muted)] text-[11px] uppercase mb-1">Session Expiration (Minutes, 60–10080)</label>
                        <input
                          type="number"
                          min={60}
                          max={10080}
                          value={draft.securityPolicy.sessionExpirationMinutes ?? 1440}
                          onChange={(e) =>
                            setDraft((d) => ({
                              ...d,
                              securityPolicy: { ...d.securityPolicy, sessionExpirationMinutes: Number(e.target.value) },
                            }))
                          }
                          className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 text-[var(--text-primary)]"
                        />
                      </div>
                      <div>
                        <label className="block text-[var(--text-muted)] text-[11px] uppercase mb-1">Inactivity Timeout (Minutes, 0 = disabled)</label>
                        <input
                          type="number"
                          min={0}
                          max={1440}
                          value={draft.securityPolicy.sessionInactivityMinutes ?? 0}
                          onChange={(e) =>
                            setDraft((d) => ({
                              ...d,
                              securityPolicy: { ...d.securityPolicy, sessionInactivityMinutes: Number(e.target.value) },
                            }))
                          }
                          className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 text-[var(--text-primary)]"
                        />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.securityPolicy.allowSupportAccess}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            securityPolicy: { ...d.securityPolicy, allowSupportAccess: e.target.checked },
                          }))
                        }
                      />
                      Allow audited read-only Support Access sessions
                    </label>
                    <div>
                      <label className="block text-[var(--text-muted)] text-[11px] uppercase mb-1">Max Support Session (Minutes)</label>
                      <input
                        type="number"
                        min={15}
                        max={120}
                        value={draft.securityPolicy.maxSupportSessionMinutes}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            securityPolicy: { ...d.securityPolicy, maxSupportSessionMinutes: Number(e.target.value) },
                          }))
                        }
                        className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 4. NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Notification & Communication Defaults</h2>
                <p className="text-[#8E8E8E] mt-0.5">
                  Platform-wide delivery defaults. Provider credentials stay in server environment variables and are never shown here.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { key: 'inAppEnabled', label: 'In-App Notifications', status: 'CONFIGURED' },
                  {
                    key: 'emailEnabled',
                    label: 'Email (SMTP)',
                    status: integrations.find((i) => i.key === 'EMAIL')?.configurationStatus || 'NOT_CONFIGURED',
                  },
                  {
                    key: 'whatsappEnabled',
                    label: 'WhatsApp Cloud API',
                    status: integrations.find((i) => i.key === 'WHATSAPP')?.configurationStatus || 'NOT_CONFIGURED',
                  },
                ].map((ch) => (
                  <div key={ch.key} className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">{ch.label}</span>
                      <StatusPill status={ch.status} />
                    </div>
                    <label className="flex items-center gap-2 text-[#C8C8C8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.notificationDefaults[ch.key])}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            notificationDefaults: { ...d.notificationDefaults, [ch.key]: e.target.checked },
                          }))
                        }
                      />
                      Enabled globally
                    </label>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Sender Display Name</label>
                  <input
                    value={draft.notificationDefaults.senderDisplayName}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        notificationDefaults: { ...d.notificationDefaults, senderDisplayName: e.target.value },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Default Sender Email</label>
                  <input
                    type="email"
                    value={draft.notificationDefaults.senderEmail}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        notificationDefaults: { ...d.notificationDefaults, senderEmail: e.target.value },
                      }))
                    }
                    placeholder="noreply@manandmachine.in"
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Retry Attempts</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={draft.notificationDefaults.retryAttempts}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        notificationDefaults: { ...d.notificationDefaults, retryAttempts: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 5B. PAYMENT & SANDBOX CONFIGURATION */}
          {activeTab === 'payments' && (
            <div className="space-y-5 font-sans">
              <div className="border-b border-[var(--border-secondary)] pb-3">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                  Payment &amp; Sandbox
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mt-1">
                  Review payment gateway status and manage the reusable sandbox access code for test gym registrations.
                </p>
              </div>

              {testerError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] text-sm"
                >
                  {testerError}
                </div>
              )}

              {paymentConfigLoading && !paymentConfig ? (
                <div className="p-6 text-center text-sm text-[var(--text-muted)]">
                  Loading payment configuration...
                </div>
              ) : paymentConfig ? (
                <>
                  {paymentConfig.sandboxTestingEnabled && (
                    <div className="p-4 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
                      <div className="text-sm text-[#78350F] space-y-1">
                        <div className="font-semibold text-[#92400E]">Sandbox Testing Mode Enabled</div>
                        <p className="leading-relaxed">
                          Simulated payment completion is active. Test gyms and test transactions are isolated from live revenue analytics. Switch PAYMENT_MODE to live and set ALLOW_SANDBOX_PAYMENTS to false before commercial launch.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Payment Configuration */}
                    <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3 shadow-sm">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        Payment Configuration
                      </h3>
                      <dl className="space-y-2.5 text-sm">
                        <div className="flex items-center justify-between">
                          <dt className="text-[var(--text-secondary)]">Current payment mode</dt>
                          <dd className="font-medium text-[var(--text-primary)]">
                            {paymentConfig.paymentMode === 'LIVE' ? 'Live' : 'Sandbox'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className="text-[var(--text-secondary)]">Payment gateway</dt>
                          <dd
                            className={`font-medium ${
                              paymentConfig.gatewayConfigured
                                ? 'text-[#047857]'
                                : 'text-[#B45309]'
                            }`}
                          >
                            {paymentConfig.gatewayConfigured ? 'Configured' : 'Not Configured'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className="text-[var(--text-secondary)]">Sandbox status</dt>
                          <dd
                            className={`font-medium ${
                              paymentConfig.sandboxTestingEnabled
                                ? 'text-[#047857]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {paymentConfig.sandboxTestingEnabled ? 'Enabled' : 'Disabled'}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {/* Test Data Summary */}
                    <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3 shadow-sm">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        Test Data Summary
                      </h3>
                      <dl className="space-y-2.5 text-sm">
                        <div className="flex items-center justify-between">
                          <dt className="text-[var(--text-secondary)]">Total test gyms</dt>
                          <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                            {paymentConfig.testTenantCount}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className="text-[var(--text-secondary)]">Total test transactions</dt>
                          <dd className="font-semibold tabular-nums text-[var(--text-primary)]">
                            {paymentConfig.testTransactionCount}
                          </dd>
                        </div>
                      </dl>
                      <p className="text-xs text-[var(--text-muted)] pt-1 border-t border-[var(--border-secondary)]">
                        Test transactions and test gyms are excluded from real revenue, MRR, and ARR.
                      </p>
                    </div>
                  </div>

                  {/* Reusable Sandbox Access Code */}
                  <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <h3 className="text-base font-semibold text-[var(--text-primary)]">
                          Reusable Sandbox Access Code
                        </h3>
                        <p className="text-sm text-[var(--text-secondary)]">
                          One reusable access code authorizes all test gym registrations across any valid email address. Stored securely as a hash.
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium border ${
                          paymentConfig.reusableAccessCode?.enabled
                            ? 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]'
                        }`}
                      >
                        {paymentConfig.reusableAccessCode?.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="password"
                        value={reusableCodeInput}
                        onChange={(e) => setReusableCodeInput(e.target.value)}
                        placeholder="Enter reusable access code (min 6 characters)"
                        aria-label="Reusable sandbox access code"
                        className="flex-1 min-w-[240px] px-3.5 py-2.5 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-primary)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
                      />
                      <button
                        type="button"
                        disabled={testerBusy || reusableCodeInput.trim().length < 6}
                        onClick={async () => {
                          setTesterBusy(true);
                          setTesterError('');
                          setGeneratedReusableCode('');
                          setCopiedCode(false);
                          try {
                            const res = await platformService.manageSandboxTesters({
                              action: 'SET_REUSABLE_CODE',
                              accessCode: reusableCodeInput.trim(),
                              enabled: true,
                            });
                            setPaymentConfig(res.config);
                            setReusableCodeInput('');
                          } catch (err) {
                            setTesterError(err.message || 'Failed to save reusable access code.');
                          } finally {
                            setTesterBusy(false);
                          }
                        }}
                        className="px-4 py-2.5 rounded-lg bg-[#D62E1F] hover:bg-[#B52115] text-white text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        Save &amp; Enable
                      </button>
                      <button
                        type="button"
                        disabled={testerBusy}
                        onClick={async () => {
                          setTesterBusy(true);
                          setTesterError('');
                          setCopiedCode(false);
                          try {
                            const res = await platformService.manageSandboxTesters({
                              action: 'SET_REUSABLE_CODE',
                              enabled: true,
                              rotate: true,
                            });
                            setPaymentConfig(res.config);
                            setGeneratedReusableCode(res.generatedCode || '');
                          } catch (err) {
                            setTesterError(err.message || 'Failed to rotate access code.');
                          } finally {
                            setTesterBusy(false);
                          }
                        }}
                        className="px-4 py-2.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] text-sm font-medium cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        Rotate / Generate Code
                      </button>
                      {paymentConfig.reusableAccessCode?.enabled && (
                        <button
                          type="button"
                          disabled={testerBusy}
                          onClick={async () => {
                            setTesterBusy(true);
                            setTesterError('');
                            setGeneratedReusableCode('');
                            setCopiedCode(false);
                            try {
                              const res = await platformService.manageSandboxTesters({
                                action: 'SET_REUSABLE_CODE',
                                enabled: false,
                              });
                              setPaymentConfig(res.config);
                            } catch (err) {
                              setTesterError(err.message || 'Failed to disable access code.');
                            } finally {
                              setTesterBusy(false);
                            }
                          }}
                          className="px-4 py-2.5 rounded-lg bg-white hover:bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-sm font-medium cursor-pointer disabled:opacity-50 transition-colors"
                        >
                          Disable Code
                        </button>
                      )}
                    </div>

                    {generatedReusableCode && (
                      <div className="p-3.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-sm text-[#065F46] flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="font-medium">
                            New access code generated (copy now — shown only once):
                          </div>
                          <div className="font-semibold text-[#064E3B] select-all">
                            {generatedReusableCode}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(generatedReusableCode).catch(() => {});
                              setCopiedCode(true);
                            }}
                            className="px-3 py-1.5 rounded-md bg-white border border-[#A7F3D0] text-[#065F46] text-xs font-medium hover:bg-[#D1FAE5] cursor-pointer"
                          >
                            {copiedCode ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGeneratedReusableCode('');
                              setCopiedCode(false);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-[#065F46] hover:underline cursor-pointer"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          )}

          {/* 5. INTEGRATIONS */}
          {activeTab === 'integrations' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Integrations Management</h2>
                <p className="text-[#8E8E8E] mt-0.5">
                  Live status of platform integrations. Configuration presence does not imply live device or provider connectivity.
                </p>
              </div>
              <div className="space-y-3">
                {integrations.map((intg) => {
                  const testRes = testResults[intg.key];
                  return (
                    <div key={intg.key} className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-[var(--text-primary)] text-sm">{intg.name}</span>
                          <StatusPill status={intg.configurationStatus} />
                          <StatusPill status={testRes?.status || intg.connectionStatus} />
                        </div>
                        <p className="text-[var(--text-muted)]">{intg.purpose}</p>
                        <div className="text-[11px] text-[var(--text-muted)]">Source: {intg.configurationSource}</div>
                        {intg.lastError && <div className="text-[11px] text-rose-400">Note: {intg.lastError}</div>}
                        {testRes?.message && (
                          <div className="text-[11px] text-sky-300">Last check: {testRes.message}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {intg.testSupported && (
                          <button
                            type="button"
                            disabled={testingKey === intg.key}
                            onClick={() => handleTestIntegration(intg.key)}
                            className="rounded-xl border border-[#343434] bg-[var(--bg-card)] px-3 py-2 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[#F24B3D] disabled:opacity-50 cursor-pointer"
                          >
                            {testingKey === intg.key ? 'Testing...' : 'Test Connection'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. PLATFORM DEFAULTS */}
          {activeTab === 'defaults' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">New Tenant Defaults</h2>
                <p className="text-[#8E8E8E] mt-0.5">
                  Applied only when onboarding new gym tenants. Existing tenants and their active subscriptions are never overwritten.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Default Trial Period (Days)</label>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={draft.platformDefaults.defaultTrialDays}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        platformDefaults: { ...d.platformDefaults, defaultTrialDays: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Default Grace Period (Days)</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={draft.platformDefaults.defaultGracePeriodDays}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        platformDefaults: { ...d.platformDefaults, defaultGracePeriodDays: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Default Branch Currency</label>
                  <select
                    value={draft.platformDefaults.defaultBranchCurrency}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        platformDefaults: { ...d.platformDefaults, defaultBranchCurrency: e.target.value },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  >
                    {['INR', 'USD', 'AED', 'GBP', 'EUR', 'SGD'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Default Tenant Timezone</label>
                  <select
                    value={draft.platformDefaults.defaultTimezone}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        platformDefaults: { ...d.platformDefaults, defaultTimezone: e.target.value },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  >
                    {['Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'Asia/Singapore'].map((tz) => (
                      <option key={tz} value={tz}>{tz}</option>
                    ))}
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.platformDefaults.allowPublicGymSignup}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      platformDefaults: { ...d.platformDefaults, allowPublicGymSignup: e.target.checked },
                    }))
                  }
                />
                Allow self-serve public gym registration on landing page
              </label>
            </div>
          )}

          {/* 7. FEATURES & MODULES */}
          {activeTab === 'features' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Features & Modules</h2>
                  <p className="text-[#8E8E8E] mt-0.5">
                    Centralized summary of platform feature flags. Full feature toggles, plan mappings, and gym overrides live in Feature Management.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateSection?.('features')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-medium text-white cursor-pointer"
                >
                  Open Feature Management <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">Catalog Features</div>
                  <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-1">{featuresSummary.totalCatalogFeatures ?? 0}</div>
                </div>
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">Globally Disabled</div>
                  <div className="text-2xl font-bold font-mono text-amber-300 mt-1">{featuresSummary.globallyDisabledCount ?? 0}</div>
                </div>
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">Public Registration</div>
                  <div className="text-sm font-bold text-emerald-400 mt-2">
                    {draft.featureFlags.publicGymRegistration ? 'ENABLED' : 'DISABLED'}
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2.5">
                <label className="flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.featureFlags.publicGymRegistration)}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        featureFlags: { ...d.featureFlags, publicGymRegistration: e.target.checked },
                      }))
                    }
                  />
                  Enable Public Gym Registration Flow (/signup)
                </label>
                <label className="flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.featureFlags.freeTrialsEnabled)}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        featureFlags: { ...d.featureFlags, freeTrialsEnabled: e.target.checked },
                      }))
                    }
                  />
                  Enable Free Trial Provisioning on New Subscriptions
                </label>
              </div>
            </div>
          )}

          {/* 8. MAINTENANCE */}
          {activeTab === 'maintenance' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Maintenance &amp; Operational Health</h2>
                  <p className="text-[#8E8E8E] mt-0.5">
                    Control platform maintenance mode and view live operational readiness. Platform administrators always retain access.
                  </p>
                </div>
                <StatusPill status={workspace?.maintenanceState?.status || (draft.maintenanceMode.enabled ? 'ACTIVE' : 'INACTIVE')} />
              </div>

              <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-secondary)]">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Last updated:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {settings?.maintenanceMode?.updatedAt
                        ? new Date(settings.maintenanceMode.updatedAt).toLocaleString()
                        : 'Never'}
                    </strong>
                    {settings?.maintenanceMode?.updatedBy?.name && (
                      <span> by <strong className="text-[var(--text-primary)]">{settings.maintenanceMode.updatedBy.name}</strong></span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          maintenanceMode: {
                            ...d.maintenanceMode,
                            enabled: true,
                            scheduledStart: '',
                          },
                        }))
                      }
                      className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-300 cursor-pointer"
                    >
                      Enable Now
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          maintenanceMode: {
                            ...d.maintenanceMode,
                            enabled: false,
                            scheduledStart: '',
                            scheduledEnd: '',
                          },
                        }))
                      }
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 cursor-pointer"
                    >
                      Disable Maintenance
                    </button>
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="font-bold text-[var(--text-primary)]">Enable Maintenance Mode</div>
                    <div className="text-[11px] text-[var(--text-muted)]">Returns HTTP 503 (MAINTENANCE_MODE) on tenant, trainer, member, and public signup portals.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.maintenanceMode.enabled}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        maintenanceMode: { ...d.maintenanceMode, enabled: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[#F24B3D]"
                  />
                </label>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Maintenance Message</label>
                  <input
                    value={draft.maintenanceMode.message}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        maintenanceMode: { ...d.maintenanceMode, message: e.target.value },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Reason for Change (Audit Log)</label>
                  <input
                    value={draft.maintenanceMode.reason || ''}
                    placeholder="e.g. Database index migration or urgent hotfix"
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        maintenanceMode: { ...d.maintenanceMode, reason: e.target.value },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Scheduled Start (Optional)</label>
                    <input
                      type="datetime-local"
                      value={draft.maintenanceMode.scheduledStart}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          maintenanceMode: { ...d.maintenanceMode, scheduledStart: e.target.value },
                        }))
                      }
                      className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Scheduled End (Optional)</label>
                    <input
                      type="datetime-local"
                      value={draft.maintenanceMode.scheduledEnd}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          maintenanceMode: { ...d.maintenanceMode, scheduledEnd: e.target.value },
                        }))
                      }
                      className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Platform Administrators, health probes, webhooks, ADMS devices, and GymOS Connect heartbeats remain exempt.
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">Backend API</div>
                  <div className={`font-bold mt-1 ${operationalHealth.databaseConnected ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {operationalHealth.apiStatus || 'UNAVAILABLE'}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">MongoDB</div>
                  <div className={`font-bold mt-1 ${operationalHealth.databaseConnected ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {operationalHealth.databaseConnected ? 'CONNECTED' : 'DISCONNECTED'}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">Active Bridges</div>
                  <div className="font-bold text-[var(--text-primary)] mt-1">{operationalHealth.activeBridges ?? 0}</div>
                </div>
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">Failed Webhooks</div>
                  <div className="font-bold text-[var(--text-primary)] mt-1">{operationalHealth.failedWebhooks ?? 0}</div>
                </div>
              </div>

              {maintenanceHistory.length > 0 && (
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2">
                  <div className="text-[11px] font-bold uppercase text-[var(--text-muted)]">Recent Maintenance History</div>
                  <div className="divide-y divide-[var(--border-secondary)]">
                    {maintenanceHistory.map((h) => (
                      <div key={h._id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div>
                          <span className="font-mono text-[#F24B3D]">{h.action}</span>
                          {h.reason && <span className="ml-2 text-[var(--text-primary)]">— {h.reason}</span>}
                        </div>
                        <span className="font-mono text-[var(--text-muted)]">{new Date(h.createdAt).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 9. DATA & RETENTION */}
          {activeTab === 'retention' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Data Management & Retention</h2>
                  <p className="text-[#8E8E8E] mt-0.5">
                    Configure retention windows and trigger encrypted AES-256-GCM backups. Destructive database purges are disabled here for safety.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={runningBackup}
                  onClick={handleRunBackup}
                  className="rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
                >
                  {runningBackup ? 'Running Backup...' : 'Run Encrypted Backup'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Audit Log Retention (Days)</label>
                  <input
                    type="number"
                    min={30}
                    max={3650}
                    value={draft.retentionPolicy.auditLogRetentionDays}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        retentionPolicy: { ...d.retentionPolicy, auditLogRetentionDays: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Notification History Retention (Days)</label>
                  <input
                    type="number"
                    min={7}
                    max={365}
                    value={draft.retentionPolicy.notificationHistoryRetentionDays}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        retentionPolicy: { ...d.retentionPolicy, notificationHistoryRetentionDays: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Archived Announcement Retention (Days)</label>
                  <input
                    type="number"
                    min={30}
                    max={1825}
                    value={draft.retentionPolicy.archivedAnnouncementRetentionDays}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        retentionPolicy: { ...d.retentionPolicy, archivedAnnouncementRetentionDays: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Security Activity Retention (Days)</label>
                  <input
                    type="number"
                    min={30}
                    max={365}
                    value={draft.retentionPolicy.securityActivityRetentionDays ?? 90}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        retentionPolicy: { ...d.retentionPolicy, securityActivityRetentionDays: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Expired Support Session Retention (Days)</label>
                  <input
                    type="number"
                    min={30}
                    max={365}
                    value={draft.retentionPolicy.expiredSupportSessionRetentionDays ?? 90}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        retentionPolicy: { ...d.retentionPolicy, expiredSupportSessionRetentionDays: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] text-xs font-medium mb-1">Backup Archive Retention (Days)</label>
                  <input
                    type="number"
                    min={7}
                    max={365}
                    value={draft.retentionPolicy.backupRetentionDays}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        retentionPolicy: { ...d.retentionPolicy, backupRetentionDays: Number(e.target.value) },
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div className="mt-4 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">Retention Cleanup Preview &amp; Safeguards</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Destructive execution is disabled by default; financial/refund audit evidence and the latest valid backup are always protected.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await platformService.runRetentionDryRun();
                          const total = (res.categories || []).reduce((sum, c) => sum + (c.eligibleCount || 0), 0);
                          onNotify?.(`Retention dry-run complete: ${total} eligible record(s) across ${res.categories?.length || 0} categories.`, 'success');
                        } catch (err) {
                          onNotify?.(err.message || 'Dry-run failed', 'error');
                        }
                      }}
                      className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Run Dry-Run Preview
                    </button>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.retentionPolicy.retentionExecution?.enabled)}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        retentionPolicy: {
                          ...d.retentionPolicy,
                          retentionExecution: {
                            ...(d.retentionPolicy.retentionExecution || {}),
                            enabled: e.target.checked,
                          },
                        },
                      }))
                    }
                  />
                  Enable approved destructive retention execution (save settings before running cleanup)
                </label>
              </div>
              <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-[var(--text-primary)]">Latest Encrypted Backup</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {operationalHealth.backupSummary?.latestBackup
                      ? `${operationalHealth.backupSummary.latestBackup.backupId} • ${operationalHealth.backupSummary.latestBackup.status} • ${operationalHealth.backupSummary.latestBackup.storageTarget} • ${new Date(operationalHealth.backupSummary.latestBackup.createdAt).toLocaleString()}`
                      : 'No verified backup runs recorded yet.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateSection?.('health')}
                  className="text-[#F24B3D] font-semibold hover:underline cursor-pointer"
                >
                  View System Health &amp; Backup History →
                </button>
              </div>
            </div>
          )}

          {/* 10. ADVANCED CONFIGURATION */}
          {activeTab === 'advanced' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Advanced & Environment Configuration</h2>
                <p className="text-[#8E8E8E] mt-0.5">
                  Read-only runtime diagnostics. Secrets and infrastructure credentials are managed exclusively through deployment environment variables.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">App Version</div>
                  <div className="font-mono font-bold text-[var(--text-primary)] mt-1">{advancedInfo.appVersion || '1.0.0'}</div>
                </div>
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">Environment</div>
                  <div className="font-mono font-bold text-[var(--text-primary)] mt-1">{advancedInfo.nodeEnv || 'development'}</div>
                </div>
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">Config Version</div>
                  <div className="font-mono font-bold text-[var(--text-primary)] mt-1">v{advancedInfo.configVersion || 1}</div>
                </div>
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                  <div className="text-[11px] uppercase text-[var(--text-muted)]">Background Schedulers</div>
                  <div className="font-bold text-[var(--text-primary)] mt-1">
                    {Object.values(advancedInfo.schedulers || {}).filter((s) => s === 'HEALTHY').length} / {Object.keys(advancedInfo.schedulers || {}).length || 5} HEALTHY
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2">
                <div className="flex items-center gap-2 font-bold uppercase text-[#D0D0D0] text-[11px]">
                  <Lock className="h-3.5 w-3.5 text-[#F24B3D]" /> Environment-Managed Secrets (Read-Only Presence)
                </div>
                <div className="divide-y divide-[#242424]">
                  {(advancedInfo.envManagedSecrets || []).map((item) => (
                    <div key={item.key} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-[var(--text-primary)]">{item.key}</span>
                        <span className="ml-2 text-[var(--text-muted)]">({item.category})</span>
                      </div>
                      <StatusPill status={item.configured ? 'CONFIGURED' : 'NOT_CONFIGURED'} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmSaveModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">{confirmSaveModal.title}</h3>
                <ul className="mt-2 space-y-1.5 text-[var(--text-secondary)] list-disc pl-4">
                  {confirmSaveModal.impacts.map((imp) => (
                    <li key={imp}>{imp}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSaveModal(null)}
                className="rounded-xl border border-[#333] px-4 py-2 text-[#D0D0D0] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={executeSave}
                className="rounded-xl bg-[#D62E1F] px-4 py-2 font-medium text-white cursor-pointer"
              >
                {saving ? 'Applying...' : 'Confirm & Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Configuration History Modal */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold uppercase text-[var(--text-primary)]">Configuration History</h3>
                <p className="text-[var(--text-muted)]">Audited platform settings updates and integration checks (secrets redacted).</p>
              </div>
              <button type="button" onClick={() => setHistoryOpen(false)} className="text-[#999] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={historyCategory}
                onChange={(e) => {
                  setHistoryCategory(e.target.value);
                  loadHistory(e.target.value);
                }}
                className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
              >
                <option value="ALL">All Categories</option>
                <option value="general">General</option>
                <option value="branding">Branding</option>
                <option value="security">Security</option>
                <option value="notifications">Notifications</option>
                <option value="defaults">Platform Defaults</option>
                <option value="maintenance">Maintenance</option>
                <option value="retention">Retention</option>
              </select>
            </div>
            {historyLoading ? (
              <div className="py-8 text-center text-[var(--text-muted)]">Loading configuration history...</div>
            ) : historyItems.length === 0 ? (
              <div className="py-8 text-center text-[var(--text-muted)]">No configuration changes recorded yet.</div>
            ) : (
              <div className="divide-y divide-[#222]">
                {historyItems.map((h) => (
                  <div key={h._id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <span className="font-mono text-[#F24B3D]">{h.action}</span>
                      {h.reason && <span className="ml-2 text-[var(--text-primary)]">— {h.reason}</span>}
                      <div className="text-[11px] text-[var(--text-muted)]">
                        By {h.actorUserId?.name || h.actorUserId?.email || h.actorRole}
                      </div>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)]">
                      {new Date(h.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
