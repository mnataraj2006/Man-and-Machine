import React, { useMemo, useState } from 'react';
import { KeyRound, Lock, RefreshCw, Shield, ShieldAlert, ShieldCheck, UserPlus, X } from 'lucide-react';
import platformService from '../../services/platformService';

const ROLE_PERMISSION_PREVIEW = {
  PLATFORM_OWNER: ['ALL_PERMISSIONS (16/16)', 'Manage Platform Users & Owners', 'MFA Reset & Security Policies', 'Refunds & Billing', 'Retention Execution'],
  PLATFORM_ADMIN: ['Manage Tenants & Onboarding', 'Manage Subscriptions & Plans', 'Refunds & Billing', 'Support & Device Fleet', 'Platform Settings (cannot modify Owners)'],
  PLATFORM_FINANCE: ['View Dashboard & Billing', 'Issue Refunds', 'Export Revenue CSV', 'Manage Subscriptions & Plans'],
  PLATFORM_SUPPORT: ['View Dashboard & Tenants', 'Manage Support Tickets', 'View Device Fleet', 'Controlled Read-Only Support Access'],
  PLATFORM_TECHNICAL_SUPPORT: ['View Dashboard & System Health', 'View & Manage Device Fleet', 'Manage Support Tickets'],
};

export default function PlatformUsersView({ users = [], onRefresh, onNotify }) {
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', role: 'PLATFORM_SUPPORT', sendInvite: true });
  const [creating, setCreating] = useState(false);

  // Role/Status update modal
  const [editTarget, setEditTarget] = useState(null);
  const [editRole, setEditRole] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editUnlock, setEditUnlock] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Session revocation modal
  const [sessionTarget, setSessionTarget] = useState(null);
  const [sessionData, setSessionData] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  // Admin MFA Reset modal
  const [mfaResetTarget, setMfaResetTarget] = useState(null);
  const [mfaResetPassword, setMfaResetPassword] = useState('');
  const [mfaResetReason, setMfaResetReason] = useState('');
  const [resettingMfa, setResettingMfa] = useState(false);

  // Self-service MFA enrollment panel
  const [mfaPending, setMfaPending] = useState(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [disableMfaForm, setDisableMfaForm] = useState({ open: false, currentPassword: '', code: '' });
  const [regenCodes, setRegenCodes] = useState(null);
  const [regenForm, setRegenForm] = useState({ open: false, currentPassword: '', code: '' });

  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('mm_auth_user') || 'null');
    } catch {
      return null;
    }
  }, []);

  const currentUserRecord = useMemo(
    () => users.find((u) => String(u._id) === String(currentUser?._id || currentUser?.id)) || null,
    [users, currentUser]
  );

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      await platformService.createPlatformUser({
        ...form,
        password: form.sendInvite ? undefined : form.password,
      });
      setForm({ name: '', email: '', phone: '', password: '', role: 'PLATFORM_SUPPORT', sendInvite: true });
      onNotify?.(form.sendInvite ? 'Platform staff invitation created.' : 'Platform staff user created.', 'success');
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Failed to create platform user', 'error');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (u) => {
    setEditTarget(u);
    setEditRole(u.role);
    setEditStatus(u.status);
    setEditReason('');
    setEditUnlock(false);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      await platformService.updatePlatformUser(editTarget._id, {
        role: editRole,
        status: editStatus,
        unlockAccount: editUnlock,
        reason: editReason,
      });
      onNotify?.('Platform staff account updated. Relevant sessions invalidated.', 'success');
      setEditTarget(null);
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Failed to update user', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const openSessionsModal = async (u) => {
    setSessionTarget(u);
    setSessionData(null);
    setRevokeReason('');
    setSessionLoading(true);
    try {
      const data = await platformService.listUserSessions(u._id);
      setSessionData(data);
    } catch (err) {
      onNotify?.(err.message || 'Failed to load user sessions', 'error');
    } finally {
      setSessionLoading(false);
    }
  };

  const handleRevokeAllSessions = async (e) => {
    e.preventDefault();
    if (!sessionTarget) return;
    setRevoking(true);
    try {
      await platformService.revokeUserSessions(sessionTarget._id, { reason: revokeReason });
      onNotify?.(`All sessions revoked for ${sessionTarget.email}.`, 'success');
      setSessionTarget(null);
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Failed to revoke sessions', 'error');
    } finally {
      setRevoking(false);
    }
  };

  const handleResetMfa = async (e) => {
    e.preventDefault();
    if (!mfaResetTarget) return;
    setResettingMfa(true);
    try {
      await platformService.resetUserMfa(mfaResetTarget._id, {
        currentPassword: mfaResetPassword,
        reason: mfaResetReason,
      });
      onNotify?.(`MFA reset and sessions invalidated for ${mfaResetTarget.email}.`, 'success');
      setMfaResetTarget(null);
      setMfaResetPassword('');
      setMfaResetReason('');
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Failed to reset MFA', 'error');
    } finally {
      setResettingMfa(false);
    }
  };

  const handleStartMfaEnroll = async () => {
    setMfaBusy(true);
    try {
      const res = await platformService.enrollMfa();
      setMfaPending(res);
      setMfaVerifyCode('');
    } catch (err) {
      onNotify?.(err.message || 'Failed to start MFA enrollment', 'error');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleVerifyMfaEnroll = async (e) => {
    e.preventDefault();
    setMfaBusy(true);
    try {
      await platformService.verifyMfaEnrollment(mfaVerifyCode);
      setMfaPending(null);
      setMfaVerifyCode('');
      onNotify?.('Two-factor authentication (TOTP) enabled on your account.', 'success');
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Invalid TOTP verification code', 'error');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleDisableMyMfa = async (e) => {
    e.preventDefault();
    setMfaBusy(true);
    try {
      await platformService.disableMfa({
        currentPassword: disableMfaForm.currentPassword,
        code: disableMfaForm.code,
      });
      setDisableMfaForm({ open: false, currentPassword: '', code: '' });
      onNotify?.('MFA disabled on your account.', 'success');
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Failed to disable MFA', 'error');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleRegenerateCodes = async (e) => {
    e.preventDefault();
    setMfaBusy(true);
    try {
      const res = await platformService.regenerateRecoveryCodes({
        currentPassword: regenForm.currentPassword,
        code: regenForm.code,
      });
      setRegenCodes(res.recoveryCodes || []);
      setRegenForm({ open: false, currentPassword: '', code: '' });
      onNotify?.('New single-use MFA recovery codes generated.', 'success');
    } catch (err) {
      onNotify?.(err.message || 'Failed to regenerate recovery codes', 'error');
    } finally {
      setMfaBusy(false);
    }
  };

  const myMfaEnabled = Boolean(currentUserRecord?.mfaEnabled || currentUser?.mfaEnabled);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="mm-page-title">Platform Staff, MFA &amp; Session Governance</h1>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">
          Manage platform staff roles, enforce TOTP MFA, inspect active session metadata, and revoke compromised sessions.
        </p>
      </div>

      {/* Self-service MFA Enrollment & Recovery */}
      <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {myMfaEnabled ? (
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-amber-400" />
            )}
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Your Account MFA Status: {myMfaEnabled ? 'Enabled (TOTP)' : 'Not Enrolled'}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Single-use recovery codes and TOTP verification protect privileged platform operations.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!myMfaEnabled && !mfaPending && (
              <button
                type="button"
                disabled={mfaBusy}
                onClick={handleStartMfaEnroll}
                className="rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Enroll TOTP MFA
              </button>
            )}
            {myMfaEnabled && (
              <>
                <button
                  type="button"
                  onClick={() => setRegenForm((f) => ({ ...f, open: !f.open }))}
                  className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Regenerate Recovery Codes
                </button>
                <button
                  type="button"
                  onClick={() => setDisableMfaForm((f) => ({ ...f, open: !f.open }))}
                  className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 cursor-pointer"
                >
                  Disable MFA
                </button>
              </>
            )}
          </div>
        </div>

        {mfaPending && (
          <form onSubmit={handleVerifyMfaEnroll} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 space-y-3">
            <div className="text-xs text-[var(--text-primary)] font-semibold">Complete TOTP Setup</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1.5">
                <div className="text-[var(--text-muted)]">Authenticator Secret (Base32):</div>
                <div className="font-mono text-emerald-300 bg-[var(--bg-card)] p-2 rounded border border-[var(--border-primary)] select-all break-all">
                  {mfaPending.secret}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] break-all">URI: {mfaPending.otpauthUri}</div>
              </div>
              <div className="space-y-1.5">
                <div className="text-[var(--text-muted)]">Single-Use Recovery Codes (save securely now):</div>
                <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] text-amber-300 bg-[var(--bg-card)] p-2 rounded border border-[var(--border-primary)]">
                  {(mfaPending.recoveryCodes || []).map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                required
                placeholder="Enter 6-digit TOTP code"
                value={mfaVerifyCode}
                onChange={(e) => setMfaVerifyCode(e.target.value)}
                className="mm-input max-w-[200px]"
              />
              <button type="submit" disabled={mfaBusy} className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
                Verify &amp; Activate
              </button>
              <button
                type="button"
                onClick={() => {
                  platformService.cancelMfaEnrollment().catch(() => {});
                  setMfaPending(null);
                }}
                className="rounded-lg border border-[var(--border-primary)] px-3 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {regenCodes && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs space-y-1">
            <div className="font-semibold text-amber-300">New Single-Use Recovery Codes (previous codes invalidated):</div>
            <div className="font-mono text-amber-200 flex flex-wrap gap-3">
              {regenCodes.map((c) => <span key={c}>{c}</span>)}
            </div>
          </div>
        )}

        {regenForm.open && (
          <form onSubmit={handleRegenerateCodes} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 flex flex-wrap items-center gap-2 text-xs">
            <input
              required
              type="password"
              placeholder="Current password"
              value={regenForm.currentPassword}
              onChange={(e) => setRegenForm((f) => ({ ...f, currentPassword: e.target.value }))}
              className="mm-input max-w-[180px]"
            />
            <input
              required
              placeholder="6-digit TOTP code"
              value={regenForm.code}
              onChange={(e) => setRegenForm((f) => ({ ...f, code: e.target.value }))}
              className="mm-input max-w-[150px]"
            />
            <button type="submit" disabled={mfaBusy} className="rounded-lg bg-[#D62E1F] px-3 py-2 font-semibold text-white cursor-pointer">
              Confirm Regenerate
            </button>
          </form>
        )}

        {disableMfaForm.open && (
          <form onSubmit={handleDisableMyMfa} className="rounded-lg border border-red-500/30 bg-[var(--bg-secondary)] p-3 flex flex-wrap items-center gap-2 text-xs">
            <input
              required
              type="password"
              placeholder="Current password"
              value={disableMfaForm.currentPassword}
              onChange={(e) => setDisableMfaForm((f) => ({ ...f, currentPassword: e.target.value }))}
              className="mm-input max-w-[180px]"
            />
            <input
              required
              placeholder="6-digit TOTP code"
              value={disableMfaForm.code}
              onChange={(e) => setDisableMfaForm((f) => ({ ...f, code: e.target.value }))}
              className="mm-input max-w-[150px]"
            />
            <button type="submit" disabled={mfaBusy} className="rounded-lg bg-red-600 px-3 py-2 font-semibold text-white cursor-pointer">
              Confirm Disable MFA
            </button>
          </form>
        )}
      </div>

      {/* Create Staff Form + Role Permission Preview */}
      <form onSubmit={handleCreate} className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-[#F24B3D]" /> Add Platform Staff User
          </h2>
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={form.sendInvite}
              onChange={(e) => setForm((f) => ({ ...f, sendInvite: e.target.checked }))}
            />
            Send secure 72h activation invite (recommended)
          </label>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <input required placeholder="Full Name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="mm-input" />
          <input required type="email" placeholder="Email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} className="mm-input" />
          {!form.sendInvite ? (
            <input required type="password" placeholder="Password (policy enforced)" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} className="mm-input" />
          ) : (
            <input placeholder="Phone (optional)" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} className="mm-input" />
          )}
          <select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))} className="mm-select">
            <option value="PLATFORM_SUPPORT">PLATFORM_SUPPORT</option>
            <option value="PLATFORM_FINANCE">PLATFORM_FINANCE</option>
            <option value="PLATFORM_TECHNICAL_SUPPORT">PLATFORM_TECHNICAL_SUPPORT</option>
            <option value="PLATFORM_ADMIN">PLATFORM_ADMIN</option>
            <option value="PLATFORM_OWNER">PLATFORM_OWNER</option>
          </select>
        </div>
        <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[11px] text-[var(--text-muted)]">
          <span className="font-semibold text-[var(--text-secondary)]">Role Permission Preview ({form.role}): </span>
          {(ROLE_PERMISSION_PREVIEW[form.role] || []).join(' • ')}
        </div>
        <button type="submit" disabled={creating} className="min-h-[40px] rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-4 py-2 text-xs font-semibold text-white cursor-pointer">
          {creating ? 'Provisioning...' : form.sendInvite ? 'Invite Platform Staff' : 'Create Platform User'}
        </button>
      </form>

      {/* Staff Directory */}
      <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
        <div className="mm-table-wrap">
          <table className="mm-table">
            <thead>
              <tr>
                <th>Staff Member</th>
                <th>Role</th>
                <th>MFA</th>
                <th>Status &amp; Lock</th>
                <th>Last Activity</th>
                <th className="text-right">Governance Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf =
                  (currentUser?._id && String(u._id) === String(currentUser._id)) ||
                  (currentUser?.id && String(u._id) === String(currentUser.id));
                return (
                  <tr key={u._id}>
                    <td>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {u.name} {isSelf && <span className="text-[10px] text-amber-400">(You)</span>}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">{u.email}</div>
                    </td>
                    <td className="font-mono text-xs text-[var(--text-secondary)]">{u.role}</td>
                    <td className="text-xs">
                      <span className={u.mfaEnabled ? 'text-emerald-400 font-medium' : 'text-[var(--text-muted)]'}>
                        {u.mfaEnabled ? 'Enrolled' : 'Not enrolled'}
                      </span>
                    </td>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            u.status === 'ACTIVE'
                              ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35'
                              : u.status === 'PENDING_ACTIVATION'
                                ? 'bg-amber-500/12 text-amber-300 border-amber-500/35'
                                : 'bg-red-500/12 text-red-300 border-red-500/35'
                          }`}
                        >
                          {u.status}
                        </span>
                        {u.isLocked && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-red-500/15 text-red-300 border border-red-500/30">
                            <Lock className="h-2.5 w-2.5" /> Locked
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="text-xs text-[var(--text-muted)] mm-tabular">
                      {u.lastActivityAt || u.lastLoginAt
                        ? new Date(u.lastActivityAt || u.lastLoginAt).toLocaleString('en-IN')
                        : 'Never'}
                    </td>
                    <td className="text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openSessionsModal(u)}
                          className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Sessions (v{u.tokenVersion || 0})
                        </button>
                        {u.mfaEnabled && !isSelf && (
                          <button
                            type="button"
                            onClick={() => {
                              setMfaResetTarget(u);
                              setMfaResetPassword('');
                              setMfaResetReason('');
                            }}
                            className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                          >
                            Reset MFA
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[#F24B3D] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Manage
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Role / Status Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEdit} className="w-full max-w-md rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Manage {editTarget.name}</h3>
              <button type="button" onClick={() => setEditTarget(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Role</label>
                <select value={editRole} onChange={(e) => setEditRole(e.target.value)} className="mm-select w-full">
                  <option value="PLATFORM_SUPPORT">PLATFORM_SUPPORT</option>
                  <option value="PLATFORM_FINANCE">PLATFORM_FINANCE</option>
                  <option value="PLATFORM_TECHNICAL_SUPPORT">PLATFORM_TECHNICAL_SUPPORT</option>
                  <option value="PLATFORM_ADMIN">PLATFORM_ADMIN</option>
                  <option value="PLATFORM_OWNER">PLATFORM_OWNER</option>
                </select>
                <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {(ROLE_PERMISSION_PREVIEW[editRole] || []).join(' • ')}
                </div>
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Account Status</label>
                <select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} className="mm-select w-full">
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
              </div>
              {editTarget.isLocked && (
                <label className="flex items-center gap-2 text-amber-300 cursor-pointer">
                  <input type="checkbox" checked={editUnlock} onChange={(e) => setEditUnlock(e.target.checked)} />
                  Clear failed-login account lockout
                </label>
              )}
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Administrative Reason (required for role/status changes)</label>
                <input
                  required={editRole !== editTarget.role || editStatus !== editTarget.status}
                  placeholder="e.g., Role rotation / offboarding"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  className="mm-input w-full"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditTarget(null)} className="rounded-lg border border-[var(--border-primary)] px-3 py-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">Cancel</button>
              <button type="submit" disabled={savingEdit} className="rounded-lg bg-[#D62E1F] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer">
                {savingEdit ? 'Saving...' : 'Save & Invalidate Sessions'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Session Inspection & All-Session Revocation Modal */}
      {sessionTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Session Governance — {sessionTarget.email}</h3>
              <button type="button" onClick={() => setSessionTarget(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            {sessionLoading ? (
              <div className="text-xs text-[var(--text-muted)] py-4 flex items-center gap-2"><RefreshCw className="h-3.5 w-3.5 animate-spin" /> Loading session metadata...</div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 grid grid-cols-2 gap-2">
                  <div><span className="text-[var(--text-muted)]">Token Version:</span> <span className="font-mono text-[var(--text-primary)]">v{sessionData?.user?.tokenVersion ?? 0}</span></div>
                  <div><span className="text-[var(--text-muted)]">Revocation Scope:</span> <span className="text-amber-300">All active sessions</span></div>
                  <div><span className="text-[var(--text-muted)]">Last Login:</span> {sessionData?.user?.lastLoginAt ? new Date(sessionData.user.lastLoginAt).toLocaleString('en-IN') : 'Never'}</div>
                  <div><span className="text-[var(--text-muted)]">Last Activity:</span> {sessionData?.user?.lastActivityAt ? new Date(sessionData.user.lastActivityAt).toLocaleString('en-IN') : '—'}</div>
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1.5">
                  {(sessionData?.sessions || []).length === 0 ? (
                    <div className="text-[var(--text-muted)] text-center py-3">No individual login session records recorded.</div>
                  ) : (
                    (sessionData?.sessions || []).map((s) => (
                      <div key={s._id} className="rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-2 flex justify-between items-center">
                        <div>
                          <div className="text-[var(--text-primary)] font-medium">{s.deviceLabel || 'Web Session'} • {s.ipAddress || '—'}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">Created {new Date(s.createdAt).toLocaleString('en-IN')}</div>
                        </div>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${s.isRevoked ? 'bg-red-500/15 text-red-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                          {s.isRevoked ? 'REVOKED' : 'ACTIVE'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={handleRevokeAllSessions} className="space-y-2 pt-2 border-t border-[var(--border-primary)]">
                  <input
                    required
                    placeholder="Reason for revoking all sessions (required)"
                    value={revokeReason}
                    onChange={(e) => setRevokeReason(e.target.value)}
                    className="mm-input w-full"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setSessionTarget(null)} className="rounded-lg border border-[var(--border-primary)] px-3 py-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">Close</button>
                    <button type="submit" disabled={revoking} className="rounded-lg bg-red-600 hover:bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer">
                      {revoking ? 'Revoking...' : 'Revoke All Sessions'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin MFA Reset Modal */}
      {mfaResetTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleResetMfa} className="w-full max-w-md rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2"><KeyRound className="h-4 w-4 text-amber-400" /> Reset MFA for {mfaResetTarget.email}</h3>
              <button type="button" onClick={() => setMfaResetTarget(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              This clears the user&apos;s TOTP secret and recovery codes and immediately revokes all active sessions.
            </p>
            <div className="space-y-3 text-xs">
              <input
                required
                type="password"
                placeholder="Confirm your administrator password"
                value={mfaResetPassword}
                onChange={(e) => setMfaResetPassword(e.target.value)}
                className="mm-input w-full"
              />
              <input
                required
                placeholder="Reason for MFA reset (required)"
                value={mfaResetReason}
                onChange={(e) => setMfaResetReason(e.target.value)}
                className="mm-input w-full"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMfaResetTarget(null)} className="rounded-lg border border-[var(--border-primary)] px-3 py-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">Cancel</button>
              <button type="submit" disabled={resettingMfa} className="rounded-lg bg-amber-600 hover:bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer">
                {resettingMfa ? 'Resetting...' : 'Reset MFA & Revoke Sessions'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
