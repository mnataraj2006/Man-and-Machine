import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Camera,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  LayoutGrid,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import authService from '../../../services/auth.js';
import adminService from '../../../services/adminService.js';
import settingsService from '../../../services/settingsService.js';
import { useTheme } from '../../../context/ThemeContext.jsx';
import { useAdmin } from '../../Admin/AdminLayout.jsx';
import { useAttendanceNotifications } from '../../../context/AttendanceNotificationContext.jsx';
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

const TIMEZONE_OPTIONS = [
  { value: '', label: 'Use gym default timezone' },
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST, UTC+05:30)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (GST, UTC+04:00)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT, UTC+08:00)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'America/New_York', label: 'America/New_York (EST/EDT)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (PST/PDT)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT)' },
];

/* -------------------------------------------------------------------------- */
/* 1. MY ACCOUNT                                                              */
/* -------------------------------------------------------------------------- */
export function MyAccountSection({ onDirtyChange }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [account, setAccount] = useState(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    language: 'en',
    timezone: '',
    currentPassword: '',
  });
  const [initialForm, setInitialForm] = useState(null);

  const loadAccount = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/account`, { headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Unable to load account details.');
      const acc = data.account;
      setAccount(acc);
      const next = {
        name: acc.name || '',
        email: acc.email || '',
        phone: acc.phone || '',
        language: acc.preferences?.language || 'en',
        timezone: acc.preferences?.timezone || '',
        currentPassword: '',
      };
      setForm(next);
      setInitialForm(next);
    } catch (err) {
      setError(err.message || 'Failed to load account.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAccount();
  }, [loadAccount]);

  const dirty = useMemo(() => {
    if (!initialForm) return false;
    return (
      form.name !== initialForm.name ||
      form.email !== initialForm.email ||
      form.phone !== initialForm.phone ||
      form.language !== initialForm.language ||
      form.timezone !== initialForm.timezone
    );
  }, [form, initialForm]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const emailChanged = initialForm && form.email.trim().toLowerCase() !== initialForm.email.trim().toLowerCase();

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/account`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Failed to update account.');

      const next = { ...form, currentPassword: '' };
      setForm(next);
      setInitialForm(next);
      setSuccess('Account details saved.');
      // Sync local cached user display name/email
      try {
        const stored = JSON.parse(localStorage.getItem('mm_auth_user') || 'null');
        if (stored) {
          stored.name = data.account.name;
          stored.email = data.account.email;
          stored.phone = data.account.phone;
          localStorage.setItem('mm_auth_user', JSON.stringify(stored));
        }
      } catch {
        // ignore
      }
    } catch (err) {
      setError(err.message || 'Unable to save account.');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError('');
    setSuccess('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const token = authService.getToken() || localStorage.getItem('mm_auth_token') || '';
      const res = await fetch(`${API_BASE_URL}/admin/account/photo`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Photo upload failed.');
      setAccount((prev) => (prev ? { ...prev, profilePhoto: data.profilePhoto } : prev));
      setSuccess('Profile photograph updated.');
    } catch (err) {
      setError(err.message || 'Failed to upload profile photo.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  if (loading) {
    return <div className="h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />;
  }

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="My Account"
        description="Manage your personal profile information, contact details, and regional preferences."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Profile Photograph" description="PNG, JPG, or WEBP up to 2 MB.">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-primary)] overflow-hidden flex items-center justify-center shrink-0">
            {account?.profilePhoto ? (
              <img
                src={resolveAssetUrl(account.profilePhoto)}
                alt={account.name || 'Profile'}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-lg font-semibold text-[var(--text-secondary)]">
                {(account?.name || 'U').slice(0, 2).toUpperCase()}
              </span>
            )}
          </div>
          <div>
            <label className={btnSecondaryCls}>
              {uploadingPhoto ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
              <span>{uploadingPhoto ? 'Uploading...' : 'Change photograph'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                disabled={uploadingPhoto}
                onChange={handlePhotoUpload}
              />
            </label>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard title="Personal Information">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SettingsField label="Full name" required htmlFor="acc-name">
            <input
              id="acc-name"
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={inputCls}
            />
          </SettingsField>
          <SettingsField label="Phone number" htmlFor="acc-phone">
            <input
              id="acc-phone"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className={inputCls}
            />
          </SettingsField>
          <SettingsField label="Email address" required htmlFor="acc-email">
            <input
              id="acc-email"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className={inputCls}
            />
          </SettingsField>
          {emailChanged && (
            <SettingsField
              label="Current password (required to change email)"
              required
              htmlFor="acc-cur-pw"
            >
              <input
                id="acc-cur-pw"
                type="password"
                value={form.currentPassword}
                onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
                className={inputCls}
                placeholder="Enter current password"
              />
            </SettingsField>
          )}
          <SettingsField label="Preferred language" htmlFor="acc-lang">
            <select
              id="acc-lang"
              value={form.language}
              onChange={(e) => setForm({ ...form, language: e.target.value })}
              className={inputCls}
            >
              <option value="en">English</option>
              <option value="ta">Tamil (தமிழ்)</option>
            </select>
          </SettingsField>
          <SettingsField label="Personal timezone" htmlFor="acc-tz">
            <select
              id="acc-tz"
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              className={inputCls}
            >
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz.value || 'default'} value={tz.value}>
                  {tz.label}
                </option>
              ))}
            </select>
          </SettingsField>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Role & Assignment"
        description="Managed by your Gym Owner or administrator."
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <span className="block text-xs text-[var(--text-muted)]">Account role</span>
            <span className="font-medium text-[var(--text-primary)]">{account?.role || '—'}</span>
          </div>
          <div>
            <span className="block text-xs text-[var(--text-muted)]">Assigned gym</span>
            <span className="font-medium text-[var(--text-primary)]">{account?.tenantName || '—'}</span>
          </div>
          <div>
            <span className="block text-xs text-[var(--text-muted)]">Assigned branches</span>
            <span className="font-medium text-[var(--text-primary)]">
              {account?.assignedBranches?.length
                ? account.assignedBranches.map((b) => b.name).join(', ')
                : 'All gym branches'}
            </span>
          </div>
        </div>
      </SettingsCard>

      <SettingsSaveBar
        dirty={dirty}
        saving={saving}
        onSave={handleSave}
        onDiscard={() => {
          setForm(initialForm);
          setError('');
        }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. SECURITY                                                                */
/* -------------------------------------------------------------------------- */
function getPasswordStrength(pw) {
  if (!pw) return { score: 0, label: '', color: '' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  if (score <= 2) return { score, label: 'Weak', color: 'bg-red-500' };
  if (score === 3) return { score, label: 'Fair', color: 'bg-amber-500' };
  if (score === 4) return { score, label: 'Good', color: 'bg-sky-500' };
  return { score, label: 'Strong', color: 'bg-emerald-500' };
}

export function SecuritySection() {
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState({ mfaEnabled: false, mfaEnrolledAt: null, sessions: [], activity: [] });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Password form
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [showPw, setShowPw] = useState({ current: false, next: false, confirm: false });
  const [changingPw, setChangingPw] = useState(false);

  // MFA enrollment/disable state
  const [mfaStep, setMfaStep] = useState('idle'); // idle | enrolling | disabling
  const [mfaEnrollment, setMfaEnrollment] = useState(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaDisableForm, setMfaDisableForm] = useState({ currentPassword: '', code: '' });
  const [mfaBusy, setMfaBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const loadSecurity = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/security/overview`, { headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setOverview({
          mfaEnabled: Boolean(data.mfaEnabled),
          mfaEnrolledAt: data.mfaEnrolledAt || null,
          sessions: data.sessions || [],
          activity: data.activity || [],
        });
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSecurity();
  }, [loadSecurity]);

  const strength = getPasswordStrength(pwForm.newPassword);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (pwForm.newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    setChangingPw(true);
    try {
      await adminService.changeAdminPassword({
        currentPassword: pwForm.currentPassword,
        newPassword: pwForm.newPassword,
      });
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setSuccess('Password updated successfully.');
      loadSecurity();
    } catch (err) {
      setError(err.message || 'Unable to update password.');
    } finally {
      setChangingPw(false);
    }
  };

  const handleStartMfa = async () => {
    setError('');
    setSuccess('');
    setMfaBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/mfa/enroll`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Unable to start two-factor setup.');
      setMfaEnrollment(data);
      setMfaCode('');
      setMfaStep('enrolling');
    } catch (err) {
      setError(err.message || 'Failed to start two-factor setup.');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleVerifyMfa = async (e) => {
    e.preventDefault();
    setError('');
    setMfaBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/mfa/verify`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ code: mfaCode.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Verification failed.');
      setMfaStep('idle');
      setMfaEnrollment(null);
      setSuccess('Two-factor authentication is now enabled.');
      loadSecurity();
    } catch (err) {
      setError(err.message || 'Invalid verification code.');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleCancelMfa = async () => {
    await fetch(`${API_BASE_URL}/auth/mfa/cancel`, { method: 'POST', headers: authHeaders() }).catch(() => {});
    setMfaStep('idle');
    setMfaEnrollment(null);
  };

  const handleDisableMfa = async (e) => {
    e.preventDefault();
    setError('');
    setMfaBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/mfa/disable`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(mfaDisableForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Unable to disable two-factor authentication.');
      setMfaStep('idle');
      setMfaDisableForm({ currentPassword: '', code: '' });
      setSuccess('Two-factor authentication has been disabled.');
      loadSecurity();
    } catch (err) {
      setError(err.message || 'Failed to disable two-factor authentication.');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleRevokeSession = async (sessionKey) => {
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/security/sessions/${encodeURIComponent(sessionKey)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Could not sign out session.');
      setSuccess(data.message || 'Session signed out.');
      loadSecurity();
    } catch (err) {
      setError(err.message || 'Failed to sign out session.');
    }
  };

  const handleRevokeOthers = async () => {
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/security/sessions/revoke-others`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Could not sign out other sessions.');
      setSuccess(data.message || 'Other sessions signed out.');
      loadSecurity();
    } catch (err) {
      setError(err.message || 'Failed to sign out other sessions.');
    }
  };

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Security"
        description="Manage your password, two-factor authentication, active login sessions, and recent security activity."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard title="Change Password" description="Use a strong password with at least 8 characters.">
        <form onSubmit={handlePasswordSubmit} className="space-y-4 max-w-lg">
          <SettingsField label="Current password" required htmlFor="sec-cur-pw">
            <div className="relative">
              <input
                id="sec-cur-pw"
                type={showPw.current ? 'text' : 'password'}
                required
                value={pwForm.currentPassword}
                onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                className={`${inputCls} pr-10`}
              />
              <button
                type="button"
                aria-label="Toggle current password visibility"
                onClick={() => setShowPw((s) => ({ ...s, current: !s.current }))}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showPw.current ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </SettingsField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SettingsField label="New password" required htmlFor="sec-new-pw">
              <div className="relative">
                <input
                  id="sec-new-pw"
                  type={showPw.next ? 'text' : 'password'}
                  required
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                  className={`${inputCls} pr-10`}
                />
                <button
                  type="button"
                  aria-label="Toggle new password visibility"
                  onClick={() => setShowPw((s) => ({ ...s, next: !s.next }))}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showPw.next ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </SettingsField>

            <SettingsField label="Confirm new password" required htmlFor="sec-conf-pw">
              <div className="relative">
                <input
                  id="sec-conf-pw"
                  type={showPw.confirm ? 'text' : 'password'}
                  required
                  value={pwForm.confirmPassword}
                  onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                  className={`${inputCls} pr-10`}
                />
                <button
                  type="button"
                  aria-label="Toggle confirm password visibility"
                  onClick={() => setShowPw((s) => ({ ...s, confirm: !s.confirm }))}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showPw.confirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </SettingsField>
          </div>

          {pwForm.newPassword && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-muted)]">Password strength</span>
                <span className="font-medium text-[var(--text-primary)]">{strength.label}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--bg-muted)] overflow-hidden">
                <div
                  className={`h-full transition-all ${strength.color}`}
                  style={{ width: `${Math.min(100, (strength.score / 5) * 100)}%` }}
                />
              </div>
            </div>
          )}

          <button type="submit" disabled={changingPw} className={btnPrimaryCls}>
            <KeyRound className="w-4 h-4" />
            <span>{changingPw ? 'Updating...' : 'Update password'}</span>
          </button>
        </form>
      </SettingsCard>

      <SettingsCard
        title="Two-Factor Authentication (2FA)"
        description="Protect your account with an authenticator app (TOTP) and recovery codes."
        action={
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
              overview.mfaEnabled
                ? 'bg-emerald-500/10 text-[var(--success)] border-emerald-500/30'
                : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]'
            }`}
          >
            {overview.mfaEnabled ? 'Enabled' : 'Not enabled'}
          </span>
        }
      >
        {mfaStep === 'idle' && !overview.mfaEnabled && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[var(--text-muted)]">
              Add an extra layer of verification when signing in from new devices.
            </p>
            <button type="button" onClick={handleStartMfa} disabled={mfaBusy} className={btnPrimaryCls}>
              <ShieldCheck className="w-4 h-4" />
              <span>{mfaBusy ? 'Preparing...' : 'Enable two-factor auth'}</span>
            </button>
          </div>
        )}

        {mfaStep === 'idle' && overview.mfaEnabled && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[var(--text-muted)]">
              Two-factor authentication is active
              {overview.mfaEnrolledAt
                ? ` since ${new Date(overview.mfaEnrolledAt).toLocaleDateString()}`
                : '.'}
            </p>
            <button
              type="button"
              onClick={() => setMfaStep('disabling')}
              className={btnSecondaryCls}
            >
              Disable two-factor auth
            </button>
          </div>
        )}

        {mfaStep === 'enrolling' && mfaEnrollment && (
          <form onSubmit={handleVerifyMfa} className="space-y-4">
            <div className="p-3.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-2">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                1. Add this setup key to your authenticator app (Google Authenticator, Authy, or 1Password):
              </p>
              <div className="flex items-center gap-2">
                <code className="text-xs font-mono px-2.5 py-1.5 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] break-all">
                  {mfaEnrollment.secret}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(mfaEnrollment.secret);
                    setCopiedSecret(true);
                    setTimeout(() => setCopiedSecret(false), 2000);
                  }}
                  className={btnSecondaryCls}
                >
                  {copiedSecret ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {Array.isArray(mfaEnrollment.recoveryCodes) && mfaEnrollment.recoveryCodes.length > 0 && (
              <div className="p-3.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-2">
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  2. Save these one-time recovery codes in a safe place:
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {mfaEnrollment.recoveryCodes.map((code) => (
                    <code
                      key={code}
                      className="text-xs font-mono px-2 py-1 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] text-center text-[var(--text-primary)]"
                    >
                      {code}
                    </code>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 max-w-xs">
                <SettingsField label="3. Enter 6-digit verification code" required htmlFor="mfa-verify-code">
                  <input
                    id="mfa-verify-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="123456"
                    className={inputCls}
                  />
                </SettingsField>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={handleCancelMfa} className={btnSecondaryCls}>
                  Cancel
                </button>
                <button type="submit" disabled={mfaBusy} className={btnPrimaryCls}>
                  {mfaBusy ? 'Verifying...' : 'Verify and enable'}
                </button>
              </div>
            </div>
          </form>
        )}

        {mfaStep === 'disabling' && (
          <form onSubmit={handleDisableMfa} className="space-y-3 max-w-md">
            <SettingsField label="Current password" required htmlFor="mfa-dis-pw">
              <input
                id="mfa-dis-pw"
                type="password"
                required
                value={mfaDisableForm.currentPassword}
                onChange={(e) => setMfaDisableForm({ ...mfaDisableForm, currentPassword: e.target.value })}
                className={inputCls}
              />
            </SettingsField>
            <SettingsField label="Authenticator code" required htmlFor="mfa-dis-code">
              <input
                id="mfa-dis-code"
                type="text"
                inputMode="numeric"
                required
                value={mfaDisableForm.code}
                onChange={(e) => setMfaDisableForm({ ...mfaDisableForm, code: e.target.value })}
                placeholder="6-digit code"
                className={inputCls}
              />
            </SettingsField>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setMfaStep('idle')} className={btnSecondaryCls}>
                Cancel
              </button>
              <button type="submit" disabled={mfaBusy} className={btnPrimaryCls}>
                {mfaBusy ? 'Disabling...' : 'Confirm disable'}
              </button>
            </div>
          </form>
        )}
      </SettingsCard>

      <SettingsCard
        title="Active Login Sessions"
        description="Devices currently signed in to your account."
        action={
          overview.sessions.filter((s) => !s.isCurrent).length > 0 && (
            <button type="button" onClick={handleRevokeOthers} className={btnSecondaryCls}>
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out other sessions</span>
            </button>
          )
        }
      >
        {loading ? (
          <div className="text-xs text-[var(--text-muted)]">Loading sessions...</div>
        ) : overview.sessions.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            No tracked sessions recorded for your current login yet. New sign-ins appear here automatically.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-secondary)]">
            {overview.sessions.map((s) => (
              <div key={s.id || s.sessionKey} className="py-2.5 flex items-center justify-between gap-3 first:pt-0 last:pb-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] flex items-center justify-center text-[var(--text-secondary)] shrink-0">
                    {/Android|iOS/i.test(s.os) ? <Smartphone className="w-4 h-4" /> : <Laptop className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {s.deviceLabel}
                      </span>
                      {s.isCurrent && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-[var(--success)] border border-emerald-500/25">
                          Current session
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      IP: {s.ipAddress} · Last active {new Date(s.lastActiveAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    onClick={() => handleRevokeSession(s.sessionKey)}
                    className={btnSecondaryCls}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Sign out</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </SettingsCard>

      <SettingsCard title="Recent Security Activity" description="Latest sign-ins and account security changes.">
        {overview.activity.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No recent security events recorded.</p>
        ) : (
          <div className="divide-y divide-[var(--border-secondary)]">
            {overview.activity.slice(0, 8).map((ev) => (
              <div key={ev.id} className="py-2 flex items-center justify-between gap-3 text-xs first:pt-0 last:pb-0">
                <div>
                  <span className="font-medium text-[var(--text-primary)]">{ev.summary}</span>
                  {ev.ipAddress && (
                    <span className="text-[var(--text-muted)]"> · {ev.ipAddress}</span>
                  )}
                </div>
                <span className="text-[var(--text-muted)] shrink-0">
                  {new Date(ev.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </SettingsCard>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. APPEARANCE                                                              */
/* -------------------------------------------------------------------------- */
const THEME_OPTIONS = [
  { value: 'light', label: 'Light', description: 'Clean daylight interface', icon: Sun },
  { value: 'dark', label: 'Dark', description: 'Low-light charcoal surfaces', icon: Moon },
  { value: 'system', label: 'System default', description: 'Matches your device settings', icon: Monitor },
];

export function AppearanceSection() {
  const { theme, systemTheme, setTheme, appearance, updateAppearance, isSaving, saveStatus, error } = useTheme();

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Appearance"
        description="Customize how GymOS looks and feels for your account across sessions and devices."
        action={
          isSaving ? (
            <span className="text-xs text-[var(--text-muted)]">Saving...</span>
          ) : saveStatus && !error ? (
            <span className="inline-flex items-center gap-1 text-xs text-[var(--success)]">
              <Check className="w-3.5 h-3.5" />
              Saved
            </span>
          ) : null
        }
      />
      <SettingsStatusBanner error={error} success={null} />

      <SettingsCard
        title="Theme Mode"
        description={theme === 'system' ? `Currently following OS (${systemTheme}).` : 'Changes apply immediately.'}
      >
        <div role="radiogroup" aria-label="Theme mode" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {THEME_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTheme(opt.value)}
                className={`flex items-start gap-3 p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    active ? 'bg-[var(--accent-solid)] text-white' : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[var(--text-primary)]">{opt.label}</div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5">{opt.description}</div>
                </div>
              </button>
            );
          })}
        </div>
      </SettingsCard>

      <SettingsCard title="Display & Accessibility" description="Personalize spacing, text scale, and animations.">
        <SettingsRow
          label="Display density"
          description="Choose comfortable spacing or compact layouts for data-dense pages."
          htmlFor="app-density"
        >
          <select
            id="app-density"
            value={appearance.density}
            onChange={(e) => updateAppearance({ density: e.target.value })}
            className={`${inputCls} w-40`}
          >
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </SettingsRow>

        <SettingsRow
          label="Interface text size"
          description="Adjust base typography size across tables and forms."
          htmlFor="app-font"
        >
          <select
            id="app-font"
            value={appearance.fontSize}
            onChange={(e) => updateAppearance({ fontSize: e.target.value })}
            className={`${inputCls} w-40`}
          >
            <option value="small">Small</option>
            <option value="default">Default</option>
            <option value="large">Large</option>
          </select>
        </SettingsRow>

        <SettingsRow
          label="Default sidebar state"
          description="Choose whether the navigation sidebar starts expanded or collapsed."
          htmlFor="app-sidebar"
        >
          <select
            id="app-sidebar"
            value={appearance.sidebarCollapsed ? 'collapsed' : 'expanded'}
            onChange={(e) => updateAppearance({ sidebarCollapsed: e.target.value === 'collapsed' })}
            className={`${inputCls} w-40`}
          >
            <option value="expanded">Expanded</option>
            <option value="collapsed">Collapsed</option>
          </select>
        </SettingsRow>

        <SettingsRow
          label="Reduced animations"
          description="Minimize transitions and motion effects throughout the portal."
          htmlFor="app-motion"
        >
          <SettingsToggle
            id="app-motion"
            label="Reduced animations"
            checked={appearance.reducedMotion}
            onChange={(v) => updateAppearance({ reducedMotion: v })}
          />
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. WORKSPACE                                                               */
/* -------------------------------------------------------------------------- */
export function WorkspaceSection({ onNavigate }) {
  const { openCustomizeSidebar } = useAdmin();

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Workspace"
        description="Configure your sidebar navigation arrangement and dashboard KPI layout."
      />

      <SettingsCard
        title="Sidebar Navigation Customization"
        description="Reorder navigation items, pin favorites, hide unused pages, collapse groups, or configure your gym default layout."
        action={
          <button
            type="button"
            onClick={() => openCustomizeSidebar && openCustomizeSidebar()}
            className={btnPrimaryCls}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Customize sidebar</span>
          </button>
        }
      >
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          Changes save to your account (and optionally as the gym-wide default for owners/administrators) while respecting role permissions and subscription entitlements. Essential items like Settings and Help &amp; Support remain accessible at all times.
        </p>
      </SettingsCard>

      <SettingsCard
        title="Dashboard Customization"
        description="Configure visible KPI cards, card arrangement, reminder lists, date ranges, and branch-specific dashboard defaults."
        action={
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('/admin/settings/value-configuration')}
            className={btnSecondaryCls}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>Open dashboard configuration</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        }
      >
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          Manage branch-level KPI thresholds, chart visibility, reminder windows, and default filters using the canonical Dashboard Value Configuration system.
        </p>
      </SettingsCard>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. NOTIFICATIONS                                                           */
/* -------------------------------------------------------------------------- */
const NOTIFICATION_ITEMS = [
  { key: 'desktopAttendance', label: 'Desktop attendance notifications', desc: 'Show live desktop alerts when members or staff check in on connected biometric devices.' },
  { key: 'memberCheckIn', label: 'Member check-in alerts', desc: 'Notify when members check in at reception or biometric terminals.' },
  { key: 'employeeCheckInOut', label: 'Employee check-in & check-out alerts', desc: 'Notify when staff members punch in or punch out.' },
  { key: 'membershipExpiry', label: 'Membership expiry reminders', desc: 'Alert staff about upcoming and recently expired memberships.' },
  { key: 'paymentReminders', label: 'Payment reminders', desc: 'Alert on overdue balances, pending cash approvals, and installment dues.' },
  { key: 'biometricOffline', label: 'Biometric device disconnection alerts', desc: 'Warn when a connected biometric device goes offline beyond its heartbeat threshold.' },
  { key: 'syncFailure', label: 'Synchronization failure alerts', desc: 'Alert when biometric user or attendance synchronization jobs fail.' },
  { key: 'subscriptionRenewal', label: 'Subscription renewal reminders', desc: 'Notify owners and billing admins before the GymOS plan renewal date.' },
  { key: 'platformAnnouncements', label: 'Platform announcements', desc: 'Receive important product updates and maintenance notices from GymOS.' },
];

export function NotificationsSection({ onDirtyChange }) {
  const {
    permissionState,
    desktopEnabled,
    socketConnected,
    requestDesktopPermission,
    setDesktopEnabled,
  } = useAttendanceNotifications();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [prefs, setPrefs] = useState(null);
  const [initialPrefs, setInitialPrefs] = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await settingsService.getSettings();
        const n = res?.preferences?.notifications || {};
        setPrefs(n);
        setInitialPrefs(n);
      } catch (err) {
        setError(err.message || 'Failed to load notification preferences.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const dirty = useMemo(() => {
    if (!prefs || !initialPrefs) return false;
    return JSON.stringify(prefs) !== JSON.stringify(initialPrefs);
  }, [prefs, initialPrefs]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await settingsService.updatePreferences({ notifications: prefs });
      const saved = res?.preferences?.notifications || prefs;
      setPrefs(saved);
      setInitialPrefs(saved);
      if (saved.desktopAttendance !== undefined) {
        setDesktopEnabled(Boolean(saved.desktopAttendance));
      }
      setSuccess('Notification preferences saved.');
    } catch (err) {
      setError(err.message || 'Unable to save notification preferences.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !prefs) {
    return <div className="h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />;
  }

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Notifications"
        description="Control real-time attendance alerts, reminders, and browser notification permissions."
      />
      <SettingsStatusBanner error={error} success={success} />

      <SettingsCard
        title="Browser Notification Permission"
        description={`Live event stream: ${socketConnected ? 'Connected' : 'Connecting...'}`}
        action={
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
              permissionState === 'granted'
                ? 'bg-emerald-500/10 text-[var(--success)] border-emerald-500/30'
                : permissionState === 'denied'
                ? 'bg-red-500/10 text-[var(--danger)] border-red-500/30'
                : 'bg-amber-500/10 text-[var(--warning)] border-amber-500/30'
            }`}
          >
            Browser permission: {permissionState}
          </span>
        }
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[var(--text-muted)]">
            {permissionState === 'unsupported'
              ? 'This browser does not support native desktop notifications. In-app alerts remain active.'
              : permissionState === 'denied'
              ? 'Notifications are blocked in your browser site settings. Click the lock icon in the address bar to allow notifications, then refresh.'
              : permissionState === 'granted'
              ? 'Desktop notifications are permitted by your browser.'
              : 'Grant browser permission to receive desktop alerts even when another tab is active.'}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            {permissionState === 'default' && (
              <button type="button" onClick={requestDesktopPermission} className={btnPrimaryCls}>
                <Bell className="w-4 h-4" />
                <span>Allow notifications</span>
              </button>
            )}
            <SettingsToggle
              label="Enable desktop notifications"
              disabled={permissionState === 'unsupported'}
              checked={Boolean(desktopEnabled && permissionState === 'granted')}
              onChange={async (v) => {
                if (v && permissionState === 'default') {
                  await requestDesktopPermission();
                } else {
                  setDesktopEnabled(v);
                }
                setPrefs((p) => ({ ...p, desktopAttendance: v }));
              }}
            />
          </div>
        </div>
      </SettingsCard>

      <SettingsCard title="Delivery Channels" description="Choose where you receive notifications.">
        <SettingsRow label="In-app alerts" description="Live toast notifications and notification center inside GymOS.">
          <SettingsToggle
            label="In-app alerts"
            checked={prefs.channels?.inApp !== false}
            onChange={(v) => setPrefs((p) => ({ ...p, channels: { ...(p.channels || {}), inApp: v } }))}
          />
        </SettingsRow>
        <SettingsRow label="Desktop browser alerts" description="Native OS notifications when the browser tab is in the background.">
          <SettingsToggle
            label="Desktop browser alerts"
            checked={prefs.channels?.desktop !== false}
            onChange={(v) => setPrefs((p) => ({ ...p, channels: { ...(p.channels || {}), desktop: v } }))}
          />
        </SettingsRow>
        <SettingsRow label="Email summaries" description="Important account, billing, and reminder notifications via email.">
          <SettingsToggle
            label="Email summaries"
            checked={prefs.channels?.email !== false}
            onChange={(v) => setPrefs((p) => ({ ...p, channels: { ...(p.channels || {}), email: v } }))}
          />
        </SettingsRow>
      </SettingsCard>

      <SettingsCard title="Notification Types" description="Choose which events trigger alerts for your account.">
        {NOTIFICATION_ITEMS.map((item) => (
          <SettingsRow key={item.key} label={item.label} description={item.desc}>
            <SettingsToggle
              label={item.label}
              checked={prefs[item.key] !== false}
              onChange={(v) => setPrefs((p) => ({ ...p, [item.key]: v }))}
            />
          </SettingsRow>
        ))}
      </SettingsCard>

      <SettingsSaveBar
        dirty={dirty}
        saving={saving}
        onSave={handleSave}
        onDiscard={() => setPrefs(initialPrefs)}
      />
    </div>
  );
}
