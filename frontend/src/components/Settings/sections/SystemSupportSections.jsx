import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Fingerprint,
  Mail,
  MessageCircle,
  Phone,
  Shield,
} from 'lucide-react';
import authService from '../../../services/auth.js';
import saasBillingService from '../../../services/saasBillingService.js';
import { DEFAULT_SAAS_BRAND } from '../../../config/branding.js';
import {
  SettingsCard,
  SettingsField,
  SettingsRow,
  SettingsSaveBar,
  SettingsSectionHeader,
  SettingsStatusBanner,
  SettingsToggle,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../SettingsUI.jsx';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const authHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
});

/* -------------------------------------------------------------------------- */
/* 14. BIOMETRIC PREFERENCES                                                  */
/* -------------------------------------------------------------------------- */
export function BiometricPreferencesSection({ onDirtyChange, onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [devices, setDevices] = useState([]);
  const [branches, setBranches] = useState([]);
  const [form, setForm] = useState(null);
  const [initial, setInitial] = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [cfgRes, devRes] = await Promise.all([
          fetch(`${API_BASE_URL}/admin/tenant-config`, { headers: authHeaders() }).then((r) => r.json()),
          fetch(`${API_BASE_URL}/biometric/devices`, { headers: authHeaders() }).then((r) => r.json()).catch(() => ({})),
        ]);
        const b = cfgRes.tenant?.biometricSettings || {};
        setBranches(cfgRes.branches || []);
        setDevices(devRes.devices || devRes.data || []);
        const next = {
          defaultDeviceId: b.defaultDeviceId || '',
          branchDefaultDevices: b.branchDefaultDevices || {},
          autoSyncOnCreate: b.autoSyncOnCreate !== false,
          autoRetryFailedSync: b.autoRetryFailedSync !== false,
          maxSyncRetries: b.maxSyncRetries ?? 3,
          notifyOnDeviceOffline: b.notifyOnDeviceOffline !== false,
          notifyOnSyncFailure: b.notifyOnSyncFailure !== false,
        };
        setForm(next);
        setInitial(next);
      } catch (err) {
        setError(err.message || 'Unable to load biometric preferences.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const dirty = useMemo(() => Boolean(form && initial && JSON.stringify(form) !== JSON.stringify(initial)), [form, initial]);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/tenant-config/biometric`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Failed to save biometric preferences.');
      setInitial(form);
      setSuccess('Biometric preferences saved.');
    } catch (err) {
      setError(err.message || 'Failed to save biometric preferences.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !form) {
    return <div className="h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />;
  }

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Biometric Preferences"
        description="Configure default enrollment devices, synchronization retry behavior, and GymOS Connect alerts."
        action={
          onNavigate && (
            <button type="button" onClick={() => onNavigate('/admin/biometric')} className={btnSecondaryCls}>
              <Fingerprint className="w-4 h-4" />
              <span>Biometric Devices</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )
        }
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Default Enrollment Devices">
        <SettingsField label="Gym-wide default enrollment device" htmlFor="bio-default-dev">
          <select
            id="bio-default-dev"
            value={form.defaultDeviceId}
            onChange={(e) => setForm({ ...form, defaultDeviceId: e.target.value })}
            className={inputCls}
          >
            <option value="">Select manually during enrollment</option>
            {devices.map((d) => (
              <option key={d._id} value={d._id}>
                {d.deviceName || d.name || d.serialNumber} ({d.connectivityStatus || d.status || 'Unknown'})
              </option>
            ))}
          </select>
        </SettingsField>

        {branches.length > 0 && (
          <div className="space-y-2 pt-2">
            <div className="text-xs font-medium text-[var(--text-secondary)]">Branch-specific default devices</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {branches.map((br) => (
                <SettingsField key={br._id} label={br.name} htmlFor={`bio-br-${br._id}`}>
                  <select
                    id={`bio-br-${br._id}`}
                    value={form.branchDefaultDevices?.[br._id] || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        branchDefaultDevices: {
                          ...(form.branchDefaultDevices || {}),
                          [br._id]: e.target.value,
                        },
                      })
                    }
                    className={inputCls}
                  >
                    <option value="">Inherit gym default</option>
                    {devices
                      .filter((d) => !d.branchId || String(d.branchId?._id || d.branchId) === String(br._id))
                      .map((d) => (
                        <option key={d._id} value={d._id}>
                          {d.deviceName || d.name || d.serialNumber}
                        </option>
                      ))}
                  </select>
                </SettingsField>
              ))}
            </div>
          </div>
        )}
      </SettingsCard>

      <SettingsCard title="Synchronization & Connectivity Alerts">
        <SettingsRow
          label="Auto-sync new members and staff"
          description="Queue device synchronization automatically when a member or employee is created with a biometric PIN."
        >
          <SettingsToggle
            label="Auto-sync on create"
            checked={form.autoSyncOnCreate}
            onChange={(v) => setForm({ ...form, autoSyncOnCreate: v })}
          />
        </SettingsRow>
        <SettingsRow
          label="Auto-retry failed synchronization"
          description="Automatically re-queue failed sync commands when a biometric device reconnects."
        >
          <SettingsToggle
            label="Auto-retry failed sync"
            checked={form.autoRetryFailedSync}
            onChange={(v) => setForm({ ...form, autoRetryFailedSync: v })}
          />
        </SettingsRow>
        <SettingsField label="Maximum automatic retry attempts" htmlFor="bio-retries">
          <input
            id="bio-retries"
            type="number"
            min={0}
            max={10}
            disabled={!form.autoRetryFailedSync}
            value={form.maxSyncRetries}
            onChange={(e) => setForm({ ...form, maxSyncRetries: Number(e.target.value) })}
            className={`${inputCls} max-w-[160px]`}
          />
        </SettingsField>
        <SettingsRow label="Alert on device disconnection" description="Show alerts when a biometric terminal goes offline.">
          <SettingsToggle
            label="Alert on device offline"
            checked={form.notifyOnDeviceOffline}
            onChange={(v) => setForm({ ...form, notifyOnDeviceOffline: v })}
          />
        </SettingsRow>
        <SettingsRow label="Alert on synchronization failure" description="Notify administrators when a sync command fails.">
          <SettingsToggle
            label="Alert on sync failure"
            checked={form.notifyOnSyncFailure}
            onChange={(v) => setForm({ ...form, notifyOnSyncFailure: v })}
          />
        </SettingsRow>
      </SettingsCard>

      <SettingsCard
        title="GymOS Connect Bridge"
        description="Install or manage the local GymOS Connect service for compatible biometric terminals."
        action={
          onNavigate && (
            <button type="button" onClick={() => onNavigate('/admin/biometric')} className={btnSecondaryCls}>
              <span>Open setup &amp; downloads</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )
        }
      >
        <p className="text-xs text-[var(--text-muted)]">
          GymOS Connect bridges your local network biometric machines securely with your cloud gym workspace.
        </p>
      </SettingsCard>

      <SettingsSaveBar dirty={dirty} saving={saving} onSave={handleSave} onDiscard={() => setForm(initial)} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 15. DATA & PRIVACY                                                         */
/* -------------------------------------------------------------------------- */
const EXPORT_TYPES = [
  { type: 'members', title: 'Members Directory', desc: 'Export member profiles, contact details, branch assignments, and biometric PINs.' },
  { type: 'employees', title: 'Employees & Trainers', desc: 'Export staff profiles, departments, designations, roles, and biometric PINs.' },
  { type: 'memberships', title: 'Memberships', desc: 'Export active, expired, and historical membership plans and dates.' },
  { type: 'attendance', title: 'Attendance Logs', desc: 'Export member and staff check-in/check-out records.' },
  { type: 'payments', title: 'Payments & Receipts', desc: 'Export member payment history, receipt numbers, and payment methods.' },
];

export function DataPrivacySection() {
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleExport = async (type) => {
    setDownloading(type);
    setError('');
    setSuccess('');
    try {
      const token = authService.getToken() || localStorage.getItem('mm_auth_token') || '';
      const res = await fetch(`${API_BASE_URL}/admin/data-export/${type}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.message || `Unable to export ${type}.`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gymos-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setSuccess(`Exported ${type} CSV successfully.`);
    } catch (err) {
      setError(err.message || 'Export failed.');
    } finally {
      setDownloading('');
    }
  };

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Data & Privacy"
        description="Export your gym records securely and review data protection safeguards."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard
        title="Data Exports (CSV)"
        description="Exports are strictly scoped to your gym and authorized branches. Passwords, tokens, and biometric templates are never included."
      >
        <div className="divide-y divide-[var(--border-secondary)]">
          {EXPORT_TYPES.map((item) => (
            <div key={item.type} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 first:pt-0 last:pb-0">
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">{item.title}</div>
                <div className="text-xs text-[var(--text-muted)]">{item.desc}</div>
              </div>
              <button
                type="button"
                disabled={downloading === item.type}
                onClick={() => handleExport(item.type)}
                className={btnSecondaryCls}
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloading === item.type ? 'Exporting...' : 'Export CSV'}</span>
              </button>
            </div>
          ))}
        </div>
      </SettingsCard>

      <SettingsCard title="Privacy & Retention Safeguards">
        <div className="flex items-start gap-3 text-xs text-[var(--text-muted)] leading-relaxed">
          <Shield className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <p>
              All gym data is isolated per tenant. Biometric fingerprint and face templates remain stored securely on your physical devices and are never exposed in exports or reports.
            </p>
            <p>
              Financial records, invoices, and payment histories are preserved for audit compliance. For account closure or formal data deletion requests, contact GymOS Support.
            </p>
          </div>
        </div>
      </SettingsCard>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 16. SUBSCRIPTION & BILLING                                                 */
/* -------------------------------------------------------------------------- */
export function SubscriptionBillingSection({ onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await saasBillingService.getOverview();
        setOverview(res);
      } catch (err) {
        setError(err.message || 'Unable to load subscription details.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return <div className="h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />;
  }

  const sub = overview?.subscription || {};
  const plan = overview?.plan || sub?.planId || {};
  const usage = overview?.usage || {};
  const renewalDate = sub.currentPeriodEnd || sub.trialEndsAt;

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Subscription & Billing"
        description="Review your current GymOS plan, renewal schedule, and resource usage."
        action={
          onNavigate && (
            <button type="button" onClick={() => onNavigate('/admin/settings/billing')} className={btnPrimaryCls}>
              <span>Manage subscription</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )
        }
      />
      <SettingsStatusBanner error={error} success="" />

      <SettingsCard title="Current Plan Summary">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <span className="block text-xs text-[var(--text-muted)]">Plan</span>
            <span className="font-semibold text-[var(--text-primary)]">{plan?.name || sub?.planCode || 'Standard'}</span>
          </div>
          <div>
            <span className="block text-xs text-[var(--text-muted)]">Status</span>
            <span className="font-semibold text-[var(--text-primary)]">{sub?.status || 'ACTIVE'}</span>
          </div>
          <div>
            <span className="block text-xs text-[var(--text-muted)]">Renewal / Period End</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {renewalDate ? new Date(renewalDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
            </span>
          </div>
        </div>
      </SettingsCard>

      {usage && Object.keys(usage).length > 0 && (
        <SettingsCard title="Usage & Limits">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            {Object.entries(usage).slice(0, 6).map(([key, val]) => {
              if (!val || typeof val !== 'object') return null;
              return (
                <div key={key} className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
                  <div className="text-[var(--text-muted)] capitalize">{key.replace(/([A-Z])/g, ' $1')}</div>
                  <div className="text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                    {val.used ?? val.current ?? 0} / {val.limit === -1 || val.unlimited ? 'Unlimited' : (val.limit ?? '—')}
                  </div>
                </div>
              );
            })}
          </div>
        </SettingsCard>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 17. HELP & SUPPORT                                                         */
/* -------------------------------------------------------------------------- */
export function HelpSupportSection({ onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [support, setSupport] = useState(null);
  const [gymName, setGymName] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`${API_BASE_URL}/support/contact-info`, { headers: authHeaders() });
        const json = await res.json().catch(() => ({}));
        if (res.ok) {
          setSupport(json.support || null);
          setGymName(json.gymName || '');
        }
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const copyText = (key, val) => {
    if (!val) return;
    navigator.clipboard?.writeText(val);
    setCopied(key);
    setTimeout(() => setCopied(''), 2000);
  };

  if (loading) {
    return <div className="h-48 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />;
  }

  const phone = support?.phoneEnabled && support?.phone ? support.phone : '';
  const whatsapp = support?.whatsappEnabled && support?.whatsappNumber ? support.whatsappNumber : '';
  const email = support?.emailEnabled && support?.email ? support.email : '';
  const waDigits = String(whatsapp).replace(/\D/g, '');
  const waHref = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
        gymName ? `Hello, I need assistance with ${gymName} on GymOS.` : 'Hello, I need assistance with GymOS.'
      )}`
    : '#';

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Help & Support"
        description="Connect directly with the GymOS support team by phone, WhatsApp, or email."
        action={
          onNavigate && (
            <button type="button" onClick={() => onNavigate('/admin/support')} className={btnSecondaryCls}>
              <span>Open Help &amp; Support</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )
        }
      />

      <SettingsCard title="Direct Assistance Channels">
        {!phone && !whatsapp && !email ? (
          <p className="text-xs text-[var(--text-muted)]">
            Support contact channels are currently being configured by the platform administrator.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {phone && (
              <div className="p-4 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <Phone className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>Phone Support</span>
                </div>
                <div className="text-xs font-mono text-[var(--text-secondary)]">{phone}</div>
                <div className="flex items-center gap-2">
                  <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={btnPrimaryCls}>
                    Call Support
                  </a>
                  <button type="button" onClick={() => copyText('phone', phone)} className={btnSecondaryCls}>
                    {copied === 'phone' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            )}

            {whatsapp && (
              <div className="p-4 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <MessageCircle className="w-4 h-4 text-emerald-500" />
                  <span>WhatsApp Support</span>
                </div>
                <div className="text-xs font-mono text-[var(--text-secondary)]">{whatsapp}</div>
                <a href={waHref} target="_blank" rel="noreferrer" className={btnPrimaryCls}>
                  Open WhatsApp
                </a>
              </div>
            )}

            {email && (
              <div className="p-4 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <Mail className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>Email Support</span>
                </div>
                <div className="text-xs font-mono text-[var(--text-secondary)] truncate">{email}</div>
                <div className="flex items-center gap-2">
                  <a href={`mailto:${email}`} className={btnPrimaryCls}>
                    Send Email
                  </a>
                  <button type="button" onClick={() => copyText('email', email)} className={btnSecondaryCls}>
                    {copied === 'email' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {(support?.businessDays || support?.openingHour || support?.availabilityMessage) && (
          <div className="pt-2 flex items-start gap-2.5 text-xs text-[var(--text-muted)]">
            <Clock className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              {support.businessDays && <span className="font-medium text-[var(--text-secondary)]">{support.businessDays}</span>}
              {support.openingHour && support.closingHour && (
                <span> · {support.openingHour} – {support.closingHour} ({support.timezone || 'Asia/Kolkata'})</span>
              )}
              {support.availabilityMessage && <p className="mt-0.5">{support.availabilityMessage}</p>}
            </div>
          </div>
        )}
      </SettingsCard>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 18. ABOUT GYMOS                                                            */
/* -------------------------------------------------------------------------- */
export function AboutGymOSSection() {
  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title={`About ${DEFAULT_SAAS_BRAND.appName}`}
        description="Platform version, release highlights, and legal policies."
      />

      <SettingsCard title="Application Information">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <span className="block text-xs text-[var(--text-muted)]">Platform</span>
            <span className="font-medium text-[var(--text-primary)]">{DEFAULT_SAAS_BRAND.appName} Admin Portal</span>
          </div>
          <div>
            <span className="block text-xs text-[var(--text-muted)]">Version</span>
            <span className="font-mono font-medium text-[var(--text-primary)]">v2.1.0</span>
          </div>
          <div>
            <span className="block text-xs text-[var(--text-muted)]">Release</span>
            <span className="font-medium text-[var(--text-primary)]">Centralized Settings &amp; Workspace Hub</span>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard title="Release Notes">
        <ul className="list-disc pl-5 space-y-1.5 text-xs text-[var(--text-secondary)]">
          <li>Unified two-column Settings Hub with instant search across all authorized settings.</li>
          <li>Account security overview with active login sessions, 2FA management, and security activity.</li>
          <li>Customizable sidebar navigation with persistent collapse states and dashboard KPI configuration.</li>
          <li>Centralized gym profile, branding, regional, membership, finance, attendance, and biometric preferences.</li>
        </ul>
      </SettingsCard>

      <SettingsCard title="Privacy Policy & Terms of Service">
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          {DEFAULT_SAAS_BRAND.appName} processes gym member, staff, attendance, and billing records strictly under your gym&apos;s tenant isolation boundary. Credentials, tokens, and biometric templates are encrypted or retained on local devices and are never shared across tenants.
        </p>
      </SettingsCard>
    </div>
  );
}
