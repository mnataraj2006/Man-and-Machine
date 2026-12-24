import React, { useEffect, useState } from 'react';
import { Building2, Palette, MapPin, Globe, Wallet, ClipboardList, Bell, FileText, Upload, Save } from 'lucide-react';
import authService from '../../services/auth.js';
import { applyTenantTheme, getTenantBrand } from '../../config/branding.js';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const TABS = [
  { key: 'general', label: 'General', icon: Building2 },
  { key: 'branding', label: 'Branding', icon: Palette },
  { key: 'branches', label: 'Branches', icon: MapPin },
  { key: 'localization', label: 'Localization', icon: Globe },
  { key: 'finance', label: 'Finance', icon: Wallet },
  { key: 'membership', label: 'Membership', icon: ClipboardList },
  { key: 'notifications', label: 'Notifications', icon: Bell },
  { key: 'documents', label: 'Documents', icon: FileText },
];

export default function TenantConfiguration({ embedded = false, initialTab = 'general' }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [data, setData] = useState(null);

  const [general, setGeneral] = useState({});
  const [branding, setBranding] = useState({ primaryColor: '#F24B3D', secondaryColor: '#16161A', accentColor: '#F59E0B', logoUrl: '', faviconUrl: '' });
  const [localization, setLocalization] = useState({ country: 'India', currency: 'INR', currencySymbol: '₹', dateFormat: 'DD/MM/YYYY', timeFormat: '12h', timezone: 'Asia/Kolkata', language: 'en' });
  const [membership, setMembership] = useState({
    defaultDurationDays: 30,
    gracePeriodDays: 0,
    autoRenewalReminderDays: 7,
    allowSelfRenewal: true,
    termsAndConditions: '',
    memberRegistrationSettings: {
      isPubliclyListed: true,
      allowPublicSelfRegistration: true,
      approvalPolicy: 'AUTO_APPROVE',
      publicRegistrationNote: '',
    },
  });
  const currentUser = authService.getUser();
  const userEnt = currentUser?.entitlements || null;
  const canConfigureSelfRegistration =
    !userEnt ||
    userEnt.isLegacyUnassigned ||
    (Array.isArray(userEnt.features) && userEnt.features.includes('CLIENT_SELF_REGISTRATION'));
  const [documents, setDocuments] = useState({ headerTagline: '', showLogoOnInvoices: true, showBranchAddress: true, invoiceFooter: '', receiptFooter: '' });
  const [finance, setFinance] = useState({ prefix: 'MM', receiptPrefix: 'RCP', expensePrefix: 'EXP', gstEnabled: false, gstRate: 18, gstNumber: '', receiptFooter: '' });
  const [notifications, setNotifications] = useState({ smsEnabled: false, emailEnabled: true, ownerName: '', ownerPhone: '', ownerEmail: '' });
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [branchForm, setBranchForm] = useState({ name: '', address: '', phone: '', email: '', openingHours: '', weeklyHolidays: '', timezone: '' });

  const hydrate = (payload) => {
    setData(payload);
    const t = payload.tenant || {};
    setGeneral({
      name: t.name || '',
      contactEmail: t.contactEmail || '',
      contactPhone: t.contactPhone || '',
      address: t.address || '',
      website: t.website || '',
      country: t.country || 'India',
      state: t.state || '',
      city: t.city || '',
      socialLinks: t.socialLinks || { instagram: '', facebook: '', youtube: '', twitter: '' },
    });
    setBranding({
      primaryColor: t.branding?.primaryColor || '#F24B3D',
      secondaryColor: t.branding?.secondaryColor || '#16161A',
      accentColor: t.branding?.accentColor || '#F59E0B',
      logoUrl: t.logoUrl || '',
      faviconUrl: t.faviconUrl || '',
    });
    setLocalization({
      country: t.country || 'India',
      currency: t.config?.currency || 'INR',
      currencySymbol: t.config?.currencySymbol || '₹',
      dateFormat: t.config?.dateFormat || 'DD/MM/YYYY',
      timeFormat: t.config?.timeFormat || '12h',
      timezone: t.config?.timezone || 'Asia/Kolkata',
      language: t.config?.language || 'en',
    });
    setMembership({
      defaultDurationDays: t.membershipSettings?.defaultDurationDays ?? 30,
      gracePeriodDays: t.membershipSettings?.gracePeriodDays ?? 0,
      autoRenewalReminderDays: t.membershipSettings?.autoRenewalReminderDays ?? 7,
      allowSelfRenewal: t.membershipSettings?.allowSelfRenewal !== false,
      termsAndConditions: t.membershipSettings?.termsAndConditions || '',
      memberRegistrationSettings: {
        isPubliclyListed: t.memberRegistrationSettings?.isPubliclyListed !== false,
        allowPublicSelfRegistration: t.memberRegistrationSettings?.allowPublicSelfRegistration !== false,
        approvalPolicy: t.memberRegistrationSettings?.approvalPolicy || 'AUTO_APPROVE',
        publicRegistrationNote: t.memberRegistrationSettings?.publicRegistrationNote || '',
      },
    });
    setDocuments({
      headerTagline: t.documentBranding?.headerTagline || '',
      showLogoOnInvoices: t.documentBranding?.showLogoOnInvoices !== false,
      showBranchAddress: t.documentBranding?.showBranchAddress !== false,
      invoiceFooter: t.documentBranding?.invoiceFooter || '',
      receiptFooter: t.documentBranding?.receiptFooter || '',
    });
    const inv = payload.financeConfig?.invoiceSettings || {};
    setFinance({
      prefix: inv.prefix || 'MM',
      receiptPrefix: inv.receiptPrefix || 'RCP',
      expensePrefix: inv.expensePrefix || 'EXP',
      gstEnabled: Boolean(inv.gstEnabled),
      gstRate: inv.gstRate ?? 18,
      gstNumber: inv.gstNumber || '',
      receiptFooter: inv.receiptFooter || '',
    });
    const ns = payload.notificationSettings || {};
    setNotifications({
      smsEnabled: ns.smsEnabled !== false,
      emailEnabled: Boolean(ns.emailEnabled),
      ownerName: ns.ownerName || '',
      ownerPhone: ns.ownerPhone || '',
      ownerEmail: ns.ownerEmail || '',
    });
    const branches = payload.branches || [];
    if (branches.length > 0) {
      const first = branches.find((b) => b._id === selectedBranchId) || branches[0];
      setSelectedBranchId(first._id);
      setBranchForm({
        name: first.name || '',
        address: first.address || '',
        phone: first.phone || '',
        email: first.email || '',
        openingHours: first.openingHours || '',
        weeklyHolidays: (first.weeklyHolidays || []).join(', '),
        timezone: first.timezone || '',
      });
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${BASE_URL}/admin/tenant-config`, {
          headers: { Authorization: `Bearer ${authService.getToken()}` },
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || 'Failed to load configuration.');
        hydrate(json);
      } catch (e) {
        setErr(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const saveSection = async (section, body) => {
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch(`${BASE_URL}/admin/tenant-config/${section}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authService.getToken()}`,
        },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to save settings.');
      hydrate(json);
      const user = authService.getUser();
      if (user) {
        const mergedTenant = {
          ...(typeof user.tenantId === 'object' ? user.tenantId : {}),
          ...(user.tenant || {}),
          ...json.tenant,
        };
        const updatedUser = {
          ...user,
          tenant: mergedTenant,
          ...(typeof user.tenantId === 'object' ? { tenantId: mergedTenant } : {}),
        };
        localStorage.setItem('mm_auth_user', JSON.stringify(updatedUser));
        window.dispatchEvent(new CustomEvent('mm-auth-changed', { detail: { user: updatedUser } }));
        applyTenantTheme(getTenantBrand(updatedUser));
      }
      setMsg('Settings saved successfully.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const uploadAsset = async (assetType, file) => {
    if (!file) return;
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`${BASE_URL}/admin/tenant-config/assets/${assetType}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authService.getToken()}` },
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Upload failed.');
      setBranding((p) => ({ ...p, [assetType === 'logo' ? 'logoUrl' : 'faviconUrl']: json.assetUrl }));
      setMsg(`${assetType === 'logo' ? 'Logo' : 'Favicon'} uploaded successfully.`);
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const saveBranch = async () => {
    if (!selectedBranchId) return;
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch(`${BASE_URL}/admin/tenant-config/branches/${selectedBranchId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authService.getToken()}`,
        },
        body: JSON.stringify({
          ...branchForm,
          weeklyHolidays: branchForm.weeklyHolidays.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to update branch.');
      setMsg('Branch settings updated.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-6 text-sm text-[#A0A0A0]">Loading tenant configuration...</div>;

  return (
    <div className={embedded ? 'space-y-5' : 'p-4 sm:p-6 max-w-6xl mx-auto space-y-6'}>
      {!embedded && (
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">Gym Configuration &amp; White-Label Settings</h1>
          <p className="text-xs text-[#A0A0A0] mt-1">Manage your gym identity, branding, localization, branches, finance, and notifications.</p>
        </div>
      )}

      {err && <div className="p-3 rounded-xl bg-[var(--accent-solid)]/10 border border-[#F24B3D]/30 text-xs text-[var(--accent-primary)]">{err}</div>}
      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400">{msg}</div>}

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border cursor-pointer ${
                active ? 'bg-[var(--accent-solid)] border-[#F24B3D] text-white' : 'bg-[var(--bg-card)] border-[#2B2B2B] text-[#C8C8C8] hover:border-[#444]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="bg-[var(--bg-card)] border border-[#2B2B2B] rounded-lg p-6 space-y-4">
        {activeTab === 'general' && (
          <div className="space-y-3">
            <h2 className="text-lg font-bold">General Gym Identity</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input value={general.name || ''} onChange={(e) => setGeneral((p) => ({ ...p, name: e.target.value }))} placeholder="Gym Name" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={general.website || ''} onChange={(e) => setGeneral((p) => ({ ...p, website: e.target.value }))} placeholder="Website URL" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={general.contactEmail || ''} onChange={(e) => setGeneral((p) => ({ ...p, contactEmail: e.target.value }))} placeholder="Contact Email" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={general.contactPhone || ''} onChange={(e) => setGeneral((p) => ({ ...p, contactPhone: e.target.value }))} placeholder="Contact Phone" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
            </div>
            <input value={general.address || ''} onChange={(e) => setGeneral((p) => ({ ...p, address: e.target.value }))} placeholder="Business Address" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
            <button disabled={saving} onClick={() => saveSection('general', general)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer">
              <Save className="w-4 h-4" /><span>Save General</span>
            </button>
          </div>
        )}

        {activeTab === 'branding' && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold">White-Label Colors & Assets</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {['primaryColor', 'secondaryColor', 'accentColor'].map((k) => (
                <div key={k} className="p-3 rounded-xl bg-[#111] border border-[#2B2B2B] flex items-center justify-between">
                  <span className="text-xs font-semibold capitalize">{k.replace('Color', ' Color')}</span>
                  <input type="color" value={branding[k]} onChange={(e) => setBranding((p) => ({ ...p, [k]: e.target.value }))} className="w-10 h-8 rounded cursor-pointer bg-transparent" />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="p-3 rounded-xl bg-[#111] border border-[#2B2B2B] text-xs flex items-center justify-between cursor-pointer">
                <span>Upload Logo (PNG/JPG/WEBP, max 2MB)</span>
                <Upload className="w-4 h-4 text-[var(--accent-primary)]" />
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => uploadAsset('logo', e.target.files?.[0])} />
              </label>
              <label className="p-3 rounded-xl bg-[#111] border border-[#2B2B2B] text-xs flex items-center justify-between cursor-pointer">
                <span>Upload Favicon (max 2MB)</span>
                <Upload className="w-4 h-4 text-[var(--accent-primary)]" />
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => uploadAsset('favicon', e.target.files?.[0])} />
              </label>
            </div>
            <button disabled={saving} onClick={() => saveSection('branding', branding)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">
              Save Branding
            </button>
          </div>
        )}

        {activeTab === 'branches' && (
          <div className="space-y-3">
            <h2 className="text-lg font-bold">Branch Settings</h2>
            <select
              value={selectedBranchId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedBranchId(id);
                const b = (data?.branches || []).find((x) => x._id === id);
                if (b) {
                  setBranchForm({
                    name: b.name || '',
                    address: b.address || '',
                    phone: b.phone || '',
                    email: b.email || '',
                    openingHours: b.openingHours || '',
                    weeklyHolidays: (b.weeklyHolidays || []).join(', '),
                    timezone: b.timezone || '',
                  });
                }
              }}
              className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm"
            >
              {(data?.branches || []).map((b) => (
                <option key={b._id} value={b._id}>{b.name} ({b.city})</option>
              ))}
            </select>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input value={branchForm.name} onChange={(e) => setBranchForm((p) => ({ ...p, name: e.target.value }))} placeholder="Branch Name" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={branchForm.phone} onChange={(e) => setBranchForm((p) => ({ ...p, phone: e.target.value }))} placeholder="Phone" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={branchForm.openingHours} onChange={(e) => setBranchForm((p) => ({ ...p, openingHours: e.target.value }))} placeholder="Opening Hours" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={branchForm.weeklyHolidays} onChange={(e) => setBranchForm((p) => ({ ...p, weeklyHolidays: e.target.value }))} placeholder="Weekly Holidays (comma separated)" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
            </div>
            <button disabled={saving} onClick={saveBranch} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Save Branch Settings</button>
          </div>
        )}

        {activeTab === 'localization' && (
          <div className="space-y-3">
            <h2 className="text-lg font-bold">Regional & Localization</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select value={localization.currency} onChange={(e) => setLocalization((p) => ({ ...p, currency: e.target.value }))} className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm">
                {['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={localization.language} onChange={(e) => setLocalization((p) => ({ ...p, language: e.target.value }))} className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm">
                <option value="en">English (en)</option>
                <option value="ta">Tamil (ta)</option>
              </select>
              <input value={localization.timezone} onChange={(e) => setLocalization((p) => ({ ...p, timezone: e.target.value }))} placeholder="IANA Timezone (e.g. Asia/Kolkata)" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <select value={localization.dateFormat} onChange={(e) => setLocalization((p) => ({ ...p, dateFormat: e.target.value }))} className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm">
                {['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <select value={localization.timeFormat} onChange={(e) => setLocalization((p) => ({ ...p, timeFormat: e.target.value }))} className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm">
                <option value="12h">12-hour</option>
                <option value="24h">24-hour</option>
              </select>
            </div>
            <button disabled={saving} onClick={() => saveSection('localization', localization)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Save Localization</button>
          </div>
        )}

        {activeTab === 'finance' && (
          <div className="space-y-3">
            <h2 className="text-lg font-bold">Finance & Numbering</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input value={finance.prefix} onChange={(e) => setFinance((p) => ({ ...p, prefix: e.target.value }))} placeholder="Invoice Prefix" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={finance.receiptPrefix} onChange={(e) => setFinance((p) => ({ ...p, receiptPrefix: e.target.value }))} placeholder="Receipt Prefix" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={finance.expensePrefix} onChange={(e) => setFinance((p) => ({ ...p, expensePrefix: e.target.value }))} placeholder="Expense Prefix" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
            </div>
            <button disabled={saving} onClick={() => saveSection('finance', { invoiceSettings: finance })} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Save Finance Settings</button>
          </div>
        )}

        {activeTab === 'membership' && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold">Membership Rules</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input type="number" value={membership.defaultDurationDays} onChange={(e) => setMembership((p) => ({ ...p, defaultDurationDays: Number(e.target.value) }))} placeholder="Default Duration (days)" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input type="number" value={membership.gracePeriodDays} onChange={(e) => setMembership((p) => ({ ...p, gracePeriodDays: Number(e.target.value) }))} placeholder="Grace Period (days)" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input type="number" value={membership.autoRenewalReminderDays} onChange={(e) => setMembership((p) => ({ ...p, autoRenewalReminderDays: Number(e.target.value) }))} placeholder="Reminder Days" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
            </div>
            <textarea rows={3} value={membership.termsAndConditions} onChange={(e) => setMembership((p) => ({ ...p, termsAndConditions: e.target.value }))} placeholder="Membership terms and conditions" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />

            <div className="rounded-xl border border-[var(--border-primary)] bg-[#111] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">Public Directory &amp; Member Self-Registration</h3>
                {!canConfigureSelfRegistration && (
                  <span className="rounded-full bg-[#F24B3D]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                    Requires CLIENT_SELF_REGISTRATION
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-6 text-xs text-[#D4D4D8]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canConfigureSelfRegistration}
                    checked={Boolean(membership.memberRegistrationSettings?.isPubliclyListed)}
                    onChange={(e) =>
                      setMembership((p) => ({
                        ...p,
                        memberRegistrationSettings: {
                          ...p.memberRegistrationSettings,
                          isPubliclyListed: e.target.checked,
                        },
                      }))
                    }
                  />
                  List gym in public directory (`/register-member`)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canConfigureSelfRegistration}
                    checked={Boolean(membership.memberRegistrationSettings?.allowPublicSelfRegistration)}
                    onChange={(e) =>
                      setMembership((p) => ({
                        ...p,
                        memberRegistrationSettings: {
                          ...p.memberRegistrationSettings,
                          allowPublicSelfRegistration: e.target.checked,
                        },
                      }))
                    }
                  />
                  Allow online member self-registration
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  disabled={!canConfigureSelfRegistration}
                  value={membership.memberRegistrationSettings?.approvalPolicy || 'AUTO_APPROVE'}
                  onChange={(e) =>
                    setMembership((p) => ({
                      ...p,
                      memberRegistrationSettings: {
                        ...p.memberRegistrationSettings,
                        approvalPolicy: e.target.value,
                      },
                    }))
                  }
                  className="px-3.5 py-2.5 rounded-xl bg-[#18181B] border border-[var(--border-primary)] text-sm disabled:opacity-50"
                >
                  <option value="AUTO_APPROVE">Auto-Approve New Members</option>
                  <option value="ADMIN_APPROVAL">Require Admin Approval</option>
                </select>
                <input
                  disabled={!canConfigureSelfRegistration}
                  value={membership.memberRegistrationSettings?.publicRegistrationNote || ''}
                  onChange={(e) =>
                    setMembership((p) => ({
                      ...p,
                      memberRegistrationSettings: {
                        ...p.memberRegistrationSettings,
                        publicRegistrationNote: e.target.value,
                      },
                    }))
                  }
                  placeholder="Public registration note (optional)"
                  className="px-3.5 py-2.5 rounded-xl bg-[#18181B] border border-[var(--border-primary)] text-sm disabled:opacity-50"
                />
              </div>
            </div>

            <button disabled={saving} onClick={() => saveSection('membership', membership)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Save Membership Rules</button>
          </div>
        )}

        {activeTab === 'notifications' && (
          <div className="space-y-3">
            <h2 className="text-lg font-bold">Notification Preferences</h2>
            <div className="flex gap-6 text-xs">
              <label className="flex items-center gap-2"><input type="checkbox" checked={notifications.emailEnabled} onChange={(e) => setNotifications((p) => ({ ...p, emailEnabled: e.target.checked }))} />Email Enabled</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={notifications.smsEnabled} onChange={(e) => setNotifications((p) => ({ ...p, smsEnabled: e.target.checked }))} />SMS Enabled</label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input value={notifications.ownerName} onChange={(e) => setNotifications((p) => ({ ...p, ownerName: e.target.value }))} placeholder="Owner Name" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={notifications.ownerPhone} onChange={(e) => setNotifications((p) => ({ ...p, ownerPhone: e.target.value }))} placeholder="Owner Phone" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <input value={notifications.ownerEmail} onChange={(e) => setNotifications((p) => ({ ...p, ownerEmail: e.target.value }))} placeholder="Owner Email" className="px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
            </div>
            <button disabled={saving} onClick={() => saveSection('notifications', notifications)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Save Notifications</button>
          </div>
        )}

        {activeTab === 'documents' && (
          <div className="space-y-3">
            <h2 className="text-lg font-bold">Invoice & Receipt Document Branding</h2>
            <input value={documents.headerTagline} onChange={(e) => setDocuments((p) => ({ ...p, headerTagline: e.target.value }))} placeholder="Document Header Tagline" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
            <input value={documents.invoiceFooter} onChange={(e) => setDocuments((p) => ({ ...p, invoiceFooter: e.target.value }))} placeholder="Invoice Footer" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
            <input value={documents.receiptFooter} onChange={(e) => setDocuments((p) => ({ ...p, receiptFooter: e.target.value }))} placeholder="Receipt Footer" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
            <button disabled={saving} onClick={() => saveSection('documents', documents)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Save Document Branding</button>
          </div>
        )}
      </div>
    </div>
  );
}
