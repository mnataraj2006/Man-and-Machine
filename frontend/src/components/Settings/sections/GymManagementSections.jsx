import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  Loader2,
  MessageCircle,
  MessageSquare,
  Plus,
  Upload,
} from 'lucide-react';
import authService from '../../../services/auth.js';
import { applyTenantTheme } from '../../../config/branding.js';
import { hasAdminFeature } from '../../../config/adminNavigation.js';
import {
  SettingsCard,
  SettingsField,
  SettingsRow,
  SettingsSaveBar,
  SettingsSectionHeader,
  SettingsStatusBanner,
  SettingsToggle,
  btnSecondaryCls,
  inputCls,
} from '../SettingsUI.jsx';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

const authHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
});

const resolveAssetUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  return `${API_ORIGIN}${url}`;
};

const CURRENCIES = [
  { code: 'INR', symbol: '₹', label: 'INR (₹) — Indian Rupee' },
  { code: 'USD', symbol: '$', label: 'USD ($) — US Dollar' },
  { code: 'AED', symbol: 'د.إ', label: 'AED (د.إ) — UAE Dirham' },
  { code: 'EUR', symbol: '€', label: 'EUR (€) — Euro' },
  { code: 'GBP', symbol: '£', label: 'GBP (£) — British Pound' },
  { code: 'SGD', symbol: 'S$', label: 'SGD (S$) — Singapore Dollar' },
  { code: 'AUD', symbol: 'A$', label: 'AUD (A$) — Australian Dollar' },
  { code: 'CAD', symbol: 'C$', label: 'CAD (C$) — Canadian Dollar' },
];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

async function fetchTenantConfig() {
  const res = await fetch(`${API_BASE_URL}/admin/tenant-config`, { headers: authHeaders() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Failed to load gym configuration.');
  return data;
}

async function saveTenantSection(section, body) {
  const res = await fetch(`${API_BASE_URL}/admin/tenant-config/${section}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Failed to save ${section} settings.`);
  return data;
}

/* -------------------------------------------------------------------------- */
/* 6. GYM PROFILE                                                             */
/* -------------------------------------------------------------------------- */
export function GymProfileSection({ onDirtyChange }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(null);
  const [initial, setInitial] = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const data = await fetchTenantConfig();
        const t = data.tenant || {};
        const next = {
          name: t.name || '',
          legalName: t.legalName || '',
          businessRegistrationNumber: t.businessRegistrationNumber || '',
          gstin: t.gstin || '',
          contactEmail: t.contactEmail || '',
          contactPhone: t.contactPhone || '',
          address: t.address || '',
          city: t.city || '',
          state: t.state || '',
          country: t.country || 'India',
          website: t.website || '',
          socialLinks: {
            instagram: t.socialLinks?.instagram || '',
            facebook: t.socialLinks?.facebook || '',
            youtube: t.socialLinks?.youtube || '',
            twitter: t.socialLinks?.twitter || '',
          },
        };
        setForm(next);
        setInitial(next);
      } catch (err) {
        setError(err.message || 'Unable to load gym profile.');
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
      const data = await saveTenantSection('general', form);
      setInitial(form);
      if (data.tenant) applyTenantTheme(data.tenant);
      setSuccess('Gym profile updated across invoices, receipts, and portal.');
    } catch (err) {
      setError(err.message || 'Failed to update gym profile.');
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
        title="Gym Profile"
        description="Manage your gym identity, official business details, and contact information used on receipts and invoices."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Business Identity">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SettingsField label="Gym display name" required htmlFor="gym-name">
            <input id="gym-name" type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Registered business name" htmlFor="gym-legal">
            <input id="gym-legal" type="text" value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} className={inputCls} placeholder="e.g., IronWorks Fitness Pvt. Ltd." />
          </SettingsField>
          <SettingsField label="GSTIN / Tax registration number" htmlFor="gym-gstin">
            <input id="gym-gstin" type="text" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className={inputCls} placeholder="22AAAAA0000A1Z5" />
          </SettingsField>
          <SettingsField label="Business registration / CIN" htmlFor="gym-reg">
            <input id="gym-reg" type="text" value={form.businessRegistrationNumber} onChange={(e) => setForm({ ...form, businessRegistrationNumber: e.target.value })} className={inputCls} />
          </SettingsField>
        </div>
      </SettingsCard>

      <SettingsCard title="Contact & Address">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SettingsField label="Official email address" htmlFor="gym-email">
            <input id="gym-email" type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Contact phone number" htmlFor="gym-phone">
            <input id="gym-phone" type="tel" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} className={inputCls} />
          </SettingsField>
          <div className="sm:col-span-2">
            <SettingsField label="Business address" htmlFor="gym-addr">
              <input id="gym-addr" type="text" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputCls} />
            </SettingsField>
          </div>
          <SettingsField label="City" htmlFor="gym-city">
            <input id="gym-city" type="text" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="State" htmlFor="gym-state">
            <input id="gym-state" type="text" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Country" htmlFor="gym-country">
            <input id="gym-country" type="text" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Website" htmlFor="gym-web">
            <input id="gym-web" type="url" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className={inputCls} placeholder="https://yourgym.com" />
          </SettingsField>
        </div>
      </SettingsCard>

      <SettingsSaveBar dirty={dirty} saving={saving} onSave={handleSave} onDiscard={() => setForm(initial)} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 7. BRANDING                                                                */
/* -------------------------------------------------------------------------- */
export function BrandingSection({ onDirtyChange }) {
  const user = authService.getUser();
  const hasWhiteLabel = hasAdminFeature(user, 'WHITE_LABEL') || hasAdminFeature(user, 'CUSTOM_BRANDING');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(null);
  const [initial, setInitial] = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const data = await fetchTenantConfig();
        const t = data.tenant || {};
        const next = {
          logoUrl: t.logoUrl || '',
          faviconUrl: t.faviconUrl || '',
          primaryColor: t.branding?.primaryColor || '#D62E1F',
          secondaryColor: t.branding?.secondaryColor || '#16161A',
          accentColor: t.branding?.accentColor || '#F59E0B',
          hidePlatformBranding: Boolean(t.branding?.hidePlatformBranding),
          headerTagline: t.documentBranding?.headerTagline || '',
          showLogoOnInvoices: t.documentBranding?.showLogoOnInvoices !== false,
          showBranchAddress: t.documentBranding?.showBranchAddress !== false,
          invoiceFooter: t.documentBranding?.invoiceFooter || '',
          receiptFooter: t.documentBranding?.receiptFooter || '',
        };
        setForm(next);
        setInitial(next);
      } catch (err) {
        setError(err.message || 'Unable to load branding settings.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const dirty = useMemo(() => Boolean(form && initial && JSON.stringify(form) !== JSON.stringify(initial)), [form, initial]);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const handleAssetUpload = async (assetType, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(assetType);
    setError('');
    setSuccess('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const token = authService.getToken() || localStorage.getItem('mm_auth_token') || '';
      const res = await fetch(`${API_BASE_URL}/admin/tenant-config/assets/${assetType}`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Failed to upload ${assetType}.`);
      const field = assetType === 'logo' ? 'logoUrl' : 'faviconUrl';
      setForm((prev) => ({ ...prev, [field]: data.assetUrl }));
      setInitial((prev) => ({ ...prev, [field]: data.assetUrl }));
      if (data.tenant) applyTenantTheme(data.tenant);
      setSuccess(`${assetType === 'logo' ? 'Gym logo' : 'Favicon'} updated.`);
    } catch (err) {
      setError(err.message || 'Upload failed.');
    } finally {
      setUploading('');
      e.target.value = '';
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await saveTenantSection('branding', {
        primaryColor: form.primaryColor,
        secondaryColor: form.secondaryColor,
        accentColor: form.accentColor,
        hidePlatformBranding: hasWhiteLabel ? form.hidePlatformBranding : false,
      });
      const docRes = await saveTenantSection('documents', {
        headerTagline: form.headerTagline,
        showLogoOnInvoices: form.showLogoOnInvoices,
        showBranchAddress: form.showBranchAddress,
        invoiceFooter: form.invoiceFooter,
        receiptFooter: form.receiptFooter,
      });
      if (docRes.tenant) applyTenantTheme(docRes.tenant);
      setInitial(form);
      setSuccess('Branding and document settings saved.');
    } catch (err) {
      setError(err.message || 'Failed to save branding settings.');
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
        title="Branding"
        description="Configure your gym logo, brand colors, and invoice/receipt document styling."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Logo & Favicon" description="PNG, JPG, or WEBP up to 2 MB.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] flex items-center justify-center overflow-hidden shrink-0">
              {form.logoUrl ? (
                <img src={resolveAssetUrl(form.logoUrl)} alt="Gym logo" className="w-full h-full object-contain p-1" />
              ) : (
                <span className="text-xs text-[var(--text-muted)]">No logo</span>
              )}
            </div>
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)] mb-1.5">Gym &amp; Invoice Logo</div>
              <label className={btnSecondaryCls}>
                {uploading === 'logo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{uploading === 'logo' ? 'Uploading...' : 'Upload logo'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleAssetUpload('logo', e)} />
              </label>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] flex items-center justify-center overflow-hidden shrink-0">
              {form.faviconUrl ? (
                <img src={resolveAssetUrl(form.faviconUrl)} alt="Favicon" className="w-full h-full object-contain p-1" />
              ) : (
                <span className="text-[11px] text-[var(--text-muted)]">Icon</span>
              )}
            </div>
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)] mb-1.5">Browser Tab Icon</div>
              <label className={btnSecondaryCls}>
                {uploading === 'favicon' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{uploading === 'favicon' ? 'Uploading...' : 'Upload icon'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleAssetUpload('favicon', e)} />
              </label>
            </div>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Brand Colors & Visibility"
        description={
          hasWhiteLabel
            ? 'Customize your gym accent color and platform branding visibility.'
            : 'Custom white-label color overrides require a plan with White-Label Branding.'
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <SettingsField label="Primary accent color" htmlFor="brand-primary">
            <div className="flex items-center gap-2">
              <input
                id="brand-primary"
                type="color"
                disabled={!hasWhiteLabel}
                value={form.primaryColor}
                onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                className="h-9 w-12 rounded border border-[var(--border-primary)] bg-transparent cursor-pointer disabled:opacity-50"
              />
              <input
                type="text"
                disabled={!hasWhiteLabel}
                value={form.primaryColor}
                onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                className={inputCls}
              />
            </div>
          </SettingsField>
          <SettingsField label="Secondary surface color" htmlFor="brand-secondary">
            <div className="flex items-center gap-2">
              <input
                id="brand-secondary"
                type="color"
                disabled={!hasWhiteLabel}
                value={form.secondaryColor}
                onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })}
                className="h-9 w-12 rounded border border-[var(--border-primary)] bg-transparent cursor-pointer disabled:opacity-50"
              />
              <input
                type="text"
                disabled={!hasWhiteLabel}
                value={form.secondaryColor}
                onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })}
                className={inputCls}
              />
            </div>
          </SettingsField>
          <SettingsField label="Highlight color" htmlFor="brand-accent">
            <div className="flex items-center gap-2">
              <input
                id="brand-accent"
                type="color"
                disabled={!hasWhiteLabel}
                value={form.accentColor}
                onChange={(e) => setForm({ ...form, accentColor: e.target.value })}
                className="h-9 w-12 rounded border border-[var(--border-primary)] bg-transparent cursor-pointer disabled:opacity-50"
              />
              <input
                type="text"
                disabled={!hasWhiteLabel}
                value={form.accentColor}
                onChange={(e) => setForm({ ...form, accentColor: e.target.value })}
                className={inputCls}
              />
            </div>
          </SettingsField>
        </div>

        {hasWhiteLabel && (
          <SettingsRow
            label="Hide Powered by GymOS footer"
            description="Display only your gym branding on member-facing portals and documents."
          >
            <SettingsToggle
              label="Hide Powered by GymOS"
              checked={form.hidePlatformBranding}
              onChange={(v) => setForm({ ...form, hidePlatformBranding: v })}
            />
          </SettingsRow>
        )}
      </SettingsCard>

      <SettingsCard title="Document Branding" description="Customize headers and footers on invoices and receipts.">
        <SettingsField label="Document header tagline" htmlFor="doc-tag">
          <input id="doc-tag" type="text" value={form.headerTagline} onChange={(e) => setForm({ ...form, headerTagline: e.target.value })} className={inputCls} placeholder="e.g., Strength & Conditioning Studio" />
        </SettingsField>
        <SettingsRow label="Show gym logo on invoices" description="Include your uploaded logo in invoice and receipt headers.">
          <SettingsToggle label="Show logo on invoices" checked={form.showLogoOnInvoices} onChange={(v) => setForm({ ...form, showLogoOnInvoices: v })} />
        </SettingsRow>
        <SettingsRow label="Show branch address on documents" description="Print the issuing branch address on receipts and invoices.">
          <SettingsToggle label="Show branch address" checked={form.showBranchAddress} onChange={(v) => setForm({ ...form, showBranchAddress: v })} />
        </SettingsRow>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SettingsField label="Invoice footer text" htmlFor="doc-inv-footer">
            <input id="doc-inv-footer" type="text" value={form.invoiceFooter} onChange={(e) => setForm({ ...form, invoiceFooter: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Receipt footer text" htmlFor="doc-rcp-footer">
            <input id="doc-rcp-footer" type="text" value={form.receiptFooter} onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })} className={inputCls} />
          </SettingsField>
        </div>
      </SettingsCard>

      <SettingsSaveBar dirty={dirty} saving={saving} onSave={handleSave} onDiscard={() => setForm(initial)} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 8. REGIONAL PREFERENCES                                                    */
/* -------------------------------------------------------------------------- */
export function RegionalSection({ onDirtyChange }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(null);
  const [initial, setInitial] = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const data = await fetchTenantConfig();
        const t = data.tenant || {};
        const next = {
          timezone: t.config?.timezone || 'Asia/Kolkata',
          currency: t.config?.currency || 'INR',
          currencySymbol: t.config?.currencySymbol || '₹',
          dateFormat: t.config?.dateFormat || 'DD/MM/YYYY',
          timeFormat: t.config?.timeFormat || '12h',
          financialYearStartMonth: t.config?.financialYearStartMonth ?? 4,
          weekStartDay: t.config?.weekStartDay || 'monday',
          language: t.config?.language || 'en',
        };
        setForm(next);
        setInitial(next);
      } catch (err) {
        setError(err.message || 'Unable to load regional preferences.');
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
      await saveTenantSection('localization', form);
      setInitial(form);
      setSuccess('Regional preferences saved.');
    } catch (err) {
      setError(err.message || 'Failed to save regional preferences.');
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
        title="Regional Preferences"
        description="Configure timezone, currency, date/time formatting, and financial year defaults for your gym."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Locale & Formatting">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SettingsField label="Gym timezone" htmlFor="reg-tz">
            <select id="reg-tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} className={inputCls}>
              <option value="Asia/Kolkata">Asia/Kolkata (IST, UTC+05:30)</option>
              <option value="Asia/Dubai">Asia/Dubai (GST, UTC+04:00)</option>
              <option value="Asia/Singapore">Asia/Singapore (SGT, UTC+08:00)</option>
              <option value="Europe/London">Europe/London (GMT/BST)</option>
              <option value="America/New_York">America/New_York (EST/EDT)</option>
              <option value="America/Los_Angeles">America/Los_Angeles (PST/PDT)</option>
              <option value="Australia/Sydney">Australia/Sydney (AEST/AEDT)</option>
            </select>
          </SettingsField>

          <SettingsField label="Currency" htmlFor="reg-curr">
            <select
              id="reg-curr"
              value={form.currency}
              onChange={(e) => {
                const found = CURRENCIES.find((c) => c.code === e.target.value);
                setForm({ ...form, currency: e.target.value, currencySymbol: found?.symbol || form.currencySymbol });
              }}
              className={inputCls}
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </select>
          </SettingsField>

          <SettingsField label="Date format" htmlFor="reg-date">
            <select id="reg-date" value={form.dateFormat} onChange={(e) => setForm({ ...form, dateFormat: e.target.value })} className={inputCls}>
              <option value="DD/MM/YYYY">DD/MM/YYYY (31/12/2026)</option>
              <option value="MM/DD/YYYY">MM/DD/YYYY (12/31/2026)</option>
              <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-31)</option>
            </select>
          </SettingsField>

          <SettingsField label="Time format" htmlFor="reg-time">
            <select id="reg-time" value={form.timeFormat} onChange={(e) => setForm({ ...form, timeFormat: e.target.value })} className={inputCls}>
              <option value="12h">12-hour (06:30 PM)</option>
              <option value="24h">24-hour (18:30)</option>
            </select>
          </SettingsField>

          <SettingsField label="Financial year start month" htmlFor="reg-fy" hint="April is standard for Indian gyms (Apr–Mar).">
            <select
              id="reg-fy"
              value={form.financialYearStartMonth}
              onChange={(e) => setForm({ ...form, financialYearStartMonth: Number(e.target.value) })}
              className={inputCls}
            >
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>{m}</option>
              ))}
            </select>
          </SettingsField>

          <SettingsField label="Week starts on" htmlFor="reg-week">
            <select id="reg-week" value={form.weekStartDay} onChange={(e) => setForm({ ...form, weekStartDay: e.target.value })} className={inputCls}>
              <option value="monday">Monday</option>
              <option value="sunday">Sunday</option>
            </select>
          </SettingsField>

          <SettingsField label="Default portal language" htmlFor="reg-lang">
            <select id="reg-lang" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} className={inputCls}>
              <option value="en">English</option>
              <option value="ta">Tamil (தமிழ்)</option>
            </select>
          </SettingsField>
        </div>
      </SettingsCard>

      <SettingsSaveBar dirty={dirty} saving={saving} onSave={handleSave} onDiscard={() => setForm(initial)} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 9. MEMBERSHIP SETTINGS                                                     */
/* -------------------------------------------------------------------------- */
export function MembershipSettingsSection({ onDirtyChange }) {
  const user = authService.getUser();
  const canSelfReg = hasAdminFeature(user, 'CLIENT_SELF_REGISTRATION');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(null);
  const [initial, setInitial] = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const data = await fetchTenantConfig();
        const t = data.tenant || {};
        const ms = t.membershipSettings || {};
        const mrs = t.memberRegistrationSettings || {};
        const next = {
          defaultDurationDays: ms.defaultDurationDays ?? 30,
          gracePeriodDays: ms.gracePeriodDays ?? 0,
          autoRenewalReminderDays: ms.autoRenewalReminderDays ?? 7,
          allowSelfRenewal: ms.allowSelfRenewal !== false,
          defaultStartDateMode: ms.defaultStartDateMode || 'PURCHASE_DATE',
          expiredAccessRule: ms.expiredAccessRule || 'ALLOW_GRACE_PERIOD',
          allowMembershipFreeze: ms.allowMembershipFreeze !== false,
          maxFreezeDaysPerYear: ms.maxFreezeDaysPerYear ?? 30,
          allowCancellation: ms.allowCancellation !== false,
          termsAndConditions: ms.termsAndConditions || '',
          memberRegistrationSettings: {
            isPubliclyListed: mrs.isPubliclyListed !== false,
            allowPublicSelfRegistration: mrs.allowPublicSelfRegistration !== false,
            approvalPolicy: mrs.approvalPolicy || 'AUTO_APPROVE',
            publicRegistrationNote: mrs.publicRegistrationNote || '',
          },
        };
        setForm(next);
        setInitial(next);
      } catch (err) {
        setError(err.message || 'Unable to load membership settings.');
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
      await saveTenantSection('membership', form);
      setInitial(form);
      setSuccess('Membership settings saved.');
    } catch (err) {
      setError(err.message || 'Failed to save membership settings.');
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
        title="Membership Settings"
        description="Configure default renewal behavior, grace periods, freeze rules, and expired member access."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Defaults & Renewal Rules" description="Applied to new memberships; existing contracts remain unchanged.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SettingsField label="Default duration (days)" htmlFor="ms-dur">
            <input id="ms-dur" type="number" min={1} max={3650} value={form.defaultDurationDays} onChange={(e) => setForm({ ...form, defaultDurationDays: Number(e.target.value) })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Expiry reminder lead time (days)" htmlFor="ms-rem">
            <input id="ms-rem" type="number" min={1} max={60} value={form.autoRenewalReminderDays} onChange={(e) => setForm({ ...form, autoRenewalReminderDays: Number(e.target.value) })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Default start-date behavior" htmlFor="ms-start">
            <select id="ms-start" value={form.defaultStartDateMode} onChange={(e) => setForm({ ...form, defaultStartDateMode: e.target.value })} className={inputCls}>
              <option value="PURCHASE_DATE">Start on purchase date</option>
              <option value="FIRST_CHECKIN">Start on first check-in</option>
              <option value="CUSTOM">Select custom start date</option>
            </select>
          </SettingsField>
          <SettingsField label="Grace period after expiry (days)" htmlFor="ms-grace">
            <input id="ms-grace" type="number" min={0} max={60} value={form.gracePeriodDays} onChange={(e) => setForm({ ...form, gracePeriodDays: Number(e.target.value) })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Expired member access rule" htmlFor="ms-exp">
            <select id="ms-exp" value={form.expiredAccessRule} onChange={(e) => setForm({ ...form, expiredAccessRule: e.target.value })} className={inputCls}>
              <option value="ALLOW_GRACE_PERIOD">Allow check-in during grace period</option>
              <option value="BLOCK_IMMEDIATELY">Block access immediately upon expiry</option>
            </select>
          </SettingsField>
          <SettingsField label="Max freeze days per year" htmlFor="ms-freeze-days">
            <input id="ms-freeze-days" type="number" min={0} max={365} disabled={!form.allowMembershipFreeze} value={form.maxFreezeDaysPerYear} onChange={(e) => setForm({ ...form, maxFreezeDaysPerYear: Number(e.target.value) })} className={inputCls} />
          </SettingsField>
        </div>

        <SettingsRow label="Allow member self-renewal" description="Permit members to renew active or expired plans from the member portal.">
          <SettingsToggle label="Allow self renewal" checked={form.allowSelfRenewal} onChange={(v) => setForm({ ...form, allowSelfRenewal: v })} />
        </SettingsRow>
        <SettingsRow label="Allow membership freeze / pause" description="Allow staff to temporarily pause an active membership.">
          <SettingsToggle label="Allow membership freeze" checked={form.allowMembershipFreeze} onChange={(v) => setForm({ ...form, allowMembershipFreeze: v })} />
        </SettingsRow>
        <SettingsRow label="Allow membership cancellation" description="Permit authorized staff to cancel active memberships.">
          <SettingsToggle label="Allow membership cancellation" checked={form.allowCancellation} onChange={(v) => setForm({ ...form, allowCancellation: v })} />
        </SettingsRow>
      </SettingsCard>

      {canSelfReg && (
        <SettingsCard title="Member Self-Registration" description="Control how new members sign up online.">
          <SettingsRow label="Allow public self-registration" description="Enable new members to register via your gym's public link.">
            <SettingsToggle
              label="Allow public self-registration"
              checked={form.memberRegistrationSettings.allowPublicSelfRegistration}
              onChange={(v) => setForm({ ...form, memberRegistrationSettings: { ...form.memberRegistrationSettings, allowPublicSelfRegistration: v } })}
            />
          </SettingsRow>
          <SettingsField label="Registration approval policy" htmlFor="ms-approval">
            <select
              id="ms-approval"
              value={form.memberRegistrationSettings.approvalPolicy}
              onChange={(e) => setForm({ ...form, memberRegistrationSettings: { ...form.memberRegistrationSettings, approvalPolicy: e.target.value } })}
              className={inputCls}
            >
              <option value="AUTO_APPROVE">Auto-approve immediately</option>
              <option value="ADMIN_APPROVAL">Require reception approval</option>
            </select>
          </SettingsField>
        </SettingsCard>
      )}

      <SettingsCard title="Membership Terms & Conditions">
        <textarea
          rows={4}
          value={form.termsAndConditions}
          onChange={(e) => setForm({ ...form, termsAndConditions: e.target.value })}
          className={inputCls}
          placeholder="Enter standard gym membership terms shown to new members..."
        />
      </SettingsCard>

      <SettingsSaveBar dirty={dirty} saving={saving} onSave={handleSave} onDiscard={() => setForm(initial)} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 10. FINANCE SETTINGS                                                       */
/* -------------------------------------------------------------------------- */
export function FinanceSettingsSection({ onDirtyChange, onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [tenantMeta, setTenantMeta] = useState({ name: 'Your Gym', currencySymbol: '₹' });
  const [form, setForm] = useState(null);
  const [initial, setInitial] = useState(null);
  const [newMethod, setNewMethod] = useState('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const data = await fetchTenantConfig();
        const inv = data.financeConfig?.invoiceSettings || {};
        setTenantMeta({
          name: data.tenant?.name || 'Your Gym',
          currencySymbol: data.tenant?.config?.currencySymbol || '₹',
        });
        const next = {
          paymentMethods: data.financeConfig?.paymentMethods || [],
          invoiceSettings: {
            prefix: inv.prefix || 'MM',
            receiptPrefix: inv.receiptPrefix || 'RCP',
            expensePrefix: inv.expensePrefix || 'EXP',
            sequenceStart: inv.sequenceStart ?? 1,
            gstEnabled: Boolean(inv.gstEnabled),
            gstRate: inv.gstRate ?? 18,
            gstNumber: inv.gstNumber || '',
            receiptFooter: inv.receiptFooter || '',
          },
        };
        setForm(next);
        setInitial(next);
      } catch (err) {
        setError(err.message || 'Unable to load finance settings.');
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
      await saveTenantSection('finance', form);
      setInitial(form);
      setSuccess('Finance settings saved. Existing invoice numbers and payment history remain preserved.');
    } catch (err) {
      setError(err.message || 'Failed to save finance settings.');
    } finally {
      setSaving(false);
    }
  };

  const addMethod = () => {
    const label = newMethod.trim();
    if (!label) return;
    const code = label.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    if (form.paymentMethods.some((m) => m.code === code)) return;
    setForm({
      ...form,
      paymentMethods: [...form.paymentMethods, { code, label, isActive: true }],
    });
    setNewMethod('');
  };

  if (loading || !form) {
    return <div className="h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />;
  }

  const inv = form.invoiceSettings;
  const sampleNum = String(inv.sequenceStart || 1).padStart(4, '0');

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Finance Settings"
        description="Configure GST/tax rules, invoice and receipt numbering, and accepted payment methods."
        action={
          onNavigate && (
            <button type="button" onClick={() => onNavigate('/admin/finance/config')} className={btnSecondaryCls}>
              <span>Expense categories</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )
        }
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Tax & GST Configuration">
        <SettingsRow label="Enable GST on member invoices" description="Automatically calculate GST breakdown on new invoices.">
          <SettingsToggle
            label="Enable GST"
            checked={inv.gstEnabled}
            onChange={(v) => setForm({ ...form, invoiceSettings: { ...inv, gstEnabled: v } })}
          />
        </SettingsRow>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SettingsField label="GST Rate (%)" htmlFor="fin-gst-rate">
            <input
              id="fin-gst-rate"
              type="number"
              min={0}
              max={100}
              disabled={!inv.gstEnabled}
              value={inv.gstRate}
              onChange={(e) => setForm({ ...form, invoiceSettings: { ...inv, gstRate: Number(e.target.value) } })}
              className={inputCls}
            />
          </SettingsField>
          <SettingsField label="GSTIN" htmlFor="fin-gst-no">
            <input
              id="fin-gst-no"
              type="text"
              value={inv.gstNumber}
              onChange={(e) => setForm({ ...form, invoiceSettings: { ...inv, gstNumber: e.target.value.toUpperCase() } })}
              className={inputCls}
              placeholder="22AAAAA0000A1Z5"
            />
          </SettingsField>
        </div>
      </SettingsCard>

      <SettingsCard title="Document Numbering & Preview">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <SettingsField label="Invoice prefix" htmlFor="fin-inv-pfx">
            <input id="fin-inv-pfx" type="text" maxLength={6} value={inv.prefix} onChange={(e) => setForm({ ...form, invoiceSettings: { ...inv, prefix: e.target.value.toUpperCase() } })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Receipt prefix" htmlFor="fin-rcp-pfx">
            <input id="fin-rcp-pfx" type="text" maxLength={6} value={inv.receiptPrefix} onChange={(e) => setForm({ ...form, invoiceSettings: { ...inv, receiptPrefix: e.target.value.toUpperCase() } })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Expense prefix" htmlFor="fin-exp-pfx">
            <input id="fin-exp-pfx" type="text" maxLength={6} value={inv.expensePrefix} onChange={(e) => setForm({ ...form, invoiceSettings: { ...inv, expensePrefix: e.target.value.toUpperCase() } })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Next sequence" htmlFor="fin-seq">
            <input id="fin-seq" type="number" min={1} value={inv.sequenceStart} onChange={(e) => setForm({ ...form, invoiceSettings: { ...inv, sequenceStart: Number(e.target.value) } })} className={inputCls} />
          </SettingsField>
        </div>

        <SettingsField label="Receipt footer note" htmlFor="fin-footer">
          <input id="fin-footer" type="text" value={inv.receiptFooter} onChange={(e) => setForm({ ...form, invoiceSettings: { ...inv, receiptFooter: e.target.value } })} className={inputCls} placeholder="Thank you for your payment." />
        </SettingsField>

        <div className="p-3.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs space-y-1">
          <div className="font-semibold text-[var(--text-primary)]">Document Preview — {tenantMeta.name}</div>
          <div className="text-[var(--text-muted)]">
            Sample Invoice: <span className="font-mono text-[var(--text-primary)]">{inv.prefix || 'MM'}-{sampleNum}</span> · Sample Receipt: <span className="font-mono text-[var(--text-primary)]">{inv.receiptPrefix || 'RCP'}-{sampleNum}</span>
            {inv.gstEnabled ? ` · GST ${inv.gstRate}% included` : ' · Tax-exempt / non-GST'}
          </div>
          {inv.receiptFooter && <div className="text-[var(--text-secondary)] italic">{inv.receiptFooter}</div>}
        </div>
      </SettingsCard>

      <SettingsCard title="Accepted Payment Methods">
        <div className="space-y-2">
          {form.paymentMethods.map((m, idx) => (
            <SettingsRow key={m.code} label={m.label} description={`Code: ${m.code}`}>
              <SettingsToggle
                label={`Enable ${m.label}`}
                checked={m.isActive !== false}
                onChange={(v) =>
                  setForm({
                    ...form,
                    paymentMethods: form.paymentMethods.map((item, i) => (i === idx ? { ...item, isActive: v } : item)),
                  })
                }
              />
            </SettingsRow>
          ))}
        </div>
        <div className="flex items-center gap-2 pt-2">
          <input
            type="text"
            value={newMethod}
            onChange={(e) => setNewMethod(e.target.value)}
            placeholder="Add payment method (e.g., Bank Cheque)"
            className={`${inputCls} max-w-xs`}
          />
          <button type="button" onClick={addMethod} className={btnSecondaryCls}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
      </SettingsCard>

      <SettingsSaveBar dirty={dirty} saving={saving} onSave={handleSave} onDiscard={() => setForm(initial)} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 11. ATTENDANCE SETTINGS                                                    */
/* -------------------------------------------------------------------------- */
export function AttendanceSettingsSection({ onDirtyChange }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(null);
  const [initial, setInitial] = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const data = await fetchTenantConfig();
        const a = data.tenant?.attendanceSettings || {};
        const next = {
          allowMemberCheckIn: a.allowMemberCheckIn !== false,
          duplicatePunchWindowSeconds: a.duplicatePunchWindowSeconds ?? 60,
          defaultStaffShiftStart: a.defaultStaffShiftStart || '06:00',
          defaultStaffShiftEnd: a.defaultStaffShiftEnd || '22:00',
          lateArrivalGraceMinutes: a.lateArrivalGraceMinutes ?? 15,
          earlyDepartureGraceMinutes: a.earlyDepartureGraceMinutes ?? 15,
          autoMarkCheckoutAfterHours: a.autoMarkCheckoutAfterHours ?? 12,
          notifyOnEmployeePunch: a.notifyOnEmployeePunch !== false,
          notifyOnMemberCheckIn: Boolean(a.notifyOnMemberCheckIn),
        };
        setForm(next);
        setInitial(next);
      } catch (err) {
        setError(err.message || 'Unable to load attendance settings.');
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
      await saveTenantSection('attendance', form);
      setInitial(form);
      setSuccess('Attendance rules saved. Historical attendance records remain unchanged.');
    } catch (err) {
      setError(err.message || 'Failed to save attendance settings.');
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
        title="Attendance Settings"
        description="Configure gym-wide member check-in rules, duplicate punch cooldown, and staff shift defaults."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Member & Biometric Check-in Rules">
        <SettingsRow label="Allow member check-in" description="Permit members to check in via reception or biometric terminals.">
          <SettingsToggle label="Allow member check-in" checked={form.allowMemberCheckIn} onChange={(v) => setForm({ ...form, allowMemberCheckIn: v })} />
        </SettingsRow>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <SettingsField label="Duplicate punch ignore window (seconds)" htmlFor="att-dup" hint="Prevents accidental double-taps on biometric devices.">
            <input id="att-dup" type="number" min={10} max={3600} value={form.duplicatePunchWindowSeconds} onChange={(e) => setForm({ ...form, duplicatePunchWindowSeconds: Number(e.target.value) })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Auto-checkout open sessions after (hours)" htmlFor="att-auto">
            <input id="att-auto" type="number" min={1} max={24} value={form.autoMarkCheckoutAfterHours} onChange={(e) => setForm({ ...form, autoMarkCheckoutAfterHours: Number(e.target.value) })} className={inputCls} />
          </SettingsField>
        </div>
      </SettingsCard>

      <SettingsCard title="Staff Working Hours & Grace Rules" description="Default gym-wide schedule when an employee has no custom shift override.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SettingsField label="Default shift start" htmlFor="att-start">
            <input id="att-start" type="time" value={form.defaultStaffShiftStart} onChange={(e) => setForm({ ...form, defaultStaffShiftStart: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Default shift end" htmlFor="att-end">
            <input id="att-end" type="time" value={form.defaultStaffShiftEnd} onChange={(e) => setForm({ ...form, defaultStaffShiftEnd: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Late arrival grace period (minutes)" htmlFor="att-late">
            <input id="att-late" type="number" min={0} max={180} value={form.lateArrivalGraceMinutes} onChange={(e) => setForm({ ...form, lateArrivalGraceMinutes: Number(e.target.value) })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Early departure grace period (minutes)" htmlFor="att-early">
            <input id="att-early" type="number" min={0} max={180} value={form.earlyDepartureGraceMinutes} onChange={(e) => setForm({ ...form, earlyDepartureGraceMinutes: Number(e.target.value) })} className={inputCls} />
          </SettingsField>
        </div>
      </SettingsCard>

      <SettingsCard title="Attendance Notification Defaults">
        <SettingsRow label="Notify on staff check-in / check-out" description="Emit real-time alerts when employees punch in or out.">
          <SettingsToggle label="Notify on employee punch" checked={form.notifyOnEmployeePunch} onChange={(v) => setForm({ ...form, notifyOnEmployeePunch: v })} />
        </SettingsRow>
        <SettingsRow label="Notify on member check-in" description="Emit real-time alerts when members check in.">
          <SettingsToggle label="Notify on member check-in" checked={form.notifyOnMemberCheckIn} onChange={(v) => setForm({ ...form, notifyOnMemberCheckIn: v })} />
        </SettingsRow>
      </SettingsCard>

      <SettingsSaveBar dirty={dirty} saving={saving} onSave={handleSave} onDiscard={() => setForm(initial)} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 12. STAFF & ACCESS                                                         */
/* -------------------------------------------------------------------------- */
export function StaffAccessSection({ onNavigate }) {
  const currentUser = authService.getUser();
  const canManageRoles =
    ['GYM_OWNER', 'ADMIN'].includes(currentUser?.role) ||
    (Array.isArray(currentUser?.effectivePermissions) && currentUser.effectivePermissions.includes('roles.manage'));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [data, setData] = useState({ users: [], customRoles: [], branches: [] });
  const [busyId, setBusyId] = useState('');

  const loadStaffAccess = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/staff-access`, { headers: authHeaders() });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Unable to load staff access list.');
      setData({ users: json.users || [], customRoles: json.customRoles || [], branches: json.branches || [] });
    } catch (err) {
      setError(err.message || 'Failed to load staff access.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStaffAccess();
  }, [loadStaffAccess]);

  const handleStatusToggle = async (u) => {
    const nextStatus = u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setBusyId(u.id);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/staff-access/${u.id}/status`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Could not update account status.');
      setSuccess(`${u.name}'s portal access is now ${nextStatus.toLowerCase()}.`);
      loadStaffAccess();
    } catch (err) {
      setError(err.message || 'Failed to update status.');
    } finally {
      setBusyId('');
    }
  };

  const handleRoleChange = async (u, nextRole) => {
    setBusyId(u.id);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/staff-access/${u.id}/role`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ role: nextRole }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Could not update role.');
      setSuccess(`Updated ${u.name}'s role to ${nextRole}.`);
      loadStaffAccess();
    } catch (err) {
      setError(err.message || 'Failed to update role.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Staff & Access"
        description="Manage portal login accounts, roles, branch access, and activation status."
        action={
          onNavigate && (
            <button type="button" onClick={() => onNavigate('/admin/employees')} className={btnSecondaryCls}>
              <span>Manage employees</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )
        }
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard
        title="Portal User Accounts"
        description="Employees without portal access remain in the Employees directory without login credentials."
      >
        {loading ? (
          <div className="text-xs text-[var(--text-muted)]">Loading staff accounts...</div>
        ) : data.users.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No staff portal accounts found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-primary)] text-[var(--text-muted)]">
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">Role</th>
                  <th className="py-2 pr-3 font-medium">Branch</th>
                  <th className="py-2 pr-3 font-medium">2FA</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  {canManageRoles && <th className="py-2 text-right font-medium">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {data.users.map((u) => {
                  const isSelf = String(u.id) === String(currentUser?.id || currentUser?._id);
                  const isOwner = u.role === 'GYM_OWNER';
                  return (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-[var(--text-primary)]">{u.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{u.email}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        {canManageRoles && !isSelf && !isOwner ? (
                          <select
                            aria-label={`Role for ${u.name}`}
                            value={u.role}
                            disabled={busyId === u.id}
                            onChange={(e) => handleRoleChange(u, e.target.value)}
                            className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded px-2 py-1 text-xs text-[var(--text-primary)]"
                          >
                            <option value="GYM_ADMIN">GYM_ADMIN</option>
                            <option value="BRANCH_MANAGER">BRANCH_MANAGER</option>
                            <option value="RECEPTIONIST">RECEPTIONIST</option>
                            <option value="ACCOUNTANT">ACCOUNTANT</option>
                            <option value="TRAINER">TRAINER</option>
                            <option value="EMPLOYEE">EMPLOYEE</option>
                          </select>
                        ) : (
                          <span className="font-medium text-[var(--text-secondary)]">{u.role}</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                        {u.branch?.name || 'All branches'}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className={u.mfaEnabled ? 'text-[var(--success)]' : 'text-[var(--text-muted)]'}>
                          {u.mfaEnabled ? 'Enabled' : 'Off'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            u.status === 'ACTIVE'
                              ? 'bg-emerald-500/10 text-[var(--success)]'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      {canManageRoles && (
                        <td className="py-2.5 text-right">
                          {!isSelf && !isOwner && (
                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() => handleStatusToggle(u)}
                              className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer disabled:opacity-50"
                            >
                              {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SettingsCard>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 13. COMMUNICATION                                                          */
/* -------------------------------------------------------------------------- */
export function CommunicationSection({ onDirtyChange, onNavigate }) {
  const user = authService.getUser();
  const hasWhatsapp = hasAdminFeature(user, 'WHATSAPP_NOTIFICATIONS');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(null);
  const [initial, setInitial] = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const data = await fetchTenantConfig();
        const ns = data.notificationSettings || {};
        const next = {
          smsEnabled: ns.smsEnabled !== false,
          emailEnabled: Boolean(ns.emailEnabled),
          ownerName: ns.ownerName || '',
          ownerPhone: ns.ownerPhone || '',
          ownerEmail: ns.ownerEmail || '',
        };
        setForm(next);
        setInitial(next);
      } catch (err) {
        setError(err.message || 'Unable to load communication settings.');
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
      await saveTenantSection('notifications', form);
      setInitial(form);
      setSuccess('Communication preferences saved.');
    } catch (err) {
      setError(err.message || 'Failed to save communication settings.');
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
        title="Communication"
        description="Manage SMS, Email, and WhatsApp channels, sender contacts, and automated member reminders."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Channels & Owner Contacts">
        <SettingsRow label="Enable SMS notifications" description="Send transactional SMS alerts and membership reminders.">
          <SettingsToggle label="Enable SMS" checked={form.smsEnabled} onChange={(v) => setForm({ ...form, smsEnabled: v })} />
        </SettingsRow>
        <SettingsRow label="Enable Email notifications" description="Send automated receipts, renewal reminders, and onboarding emails.">
          <SettingsToggle label="Enable Email" checked={form.emailEnabled} onChange={(v) => setForm({ ...form, emailEnabled: v })} />
        </SettingsRow>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <SettingsField label="Owner / Sender name" htmlFor="comm-name">
            <input id="comm-name" type="text" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Owner alert phone" htmlFor="comm-phone">
            <input id="comm-phone" type="tel" value={form.ownerPhone} onChange={(e) => setForm({ ...form, ownerPhone: e.target.value })} className={inputCls} />
          </SettingsField>
          <SettingsField label="Owner alert email" htmlFor="comm-email">
            <input id="comm-email" type="email" value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} className={inputCls} />
          </SettingsField>
        </div>
      </SettingsCard>

      <SettingsCard title="Templates, Logs & Automation">
        <div className="flex flex-wrap gap-3">
          {onNavigate && (
            <button type="button" onClick={() => onNavigate('/admin/settings/sms')} className={btnSecondaryCls}>
              <MessageSquare className="w-4 h-4" />
              <span>SMS &amp; Email templates and logs</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          {hasWhatsapp && onNavigate && (
            <button type="button" onClick={() => onNavigate('/admin/settings/whatsapp')} className={btnSecondaryCls}>
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp Business &amp; automation</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </SettingsCard>

      <SettingsSaveBar dirty={dirty} saving={saving} onSave={handleSave} onDiscard={() => setForm(initial)} />
    </div>
  );
}
