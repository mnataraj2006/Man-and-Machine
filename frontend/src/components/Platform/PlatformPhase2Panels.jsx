import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Download,
  History,
  Play,
  RefreshCw,
  RotateCcw,
  Tag,
  TrendingDown,
  UserCheck,
} from 'lucide-react';
import p2 from '../../services/platformPhase2Service.js';

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const fmtINR = (n) => `₹${Number(n ?? 0).toLocaleString('en-IN')}`;

const OFFBOARDING_TRANSITIONS = {
  INITIATED: ['REVIEWED', 'CANCELLED', 'RESTORED'],
  REVIEWED: ['SCHEDULED', 'EXPORTED', 'CANCELLED', 'RESTORED'],
  SCHEDULED: ['EXPORTED', 'RESTRICTED', 'CANCELLED', 'RESTORED'],
  EXPORTED: ['RESTRICTED', 'ARCHIVED', 'CANCELLED', 'RESTORED'],
  RESTRICTED: ['ARCHIVED', 'RESTORED', 'CANCELLED'],
  ARCHIVED: ['COMPLETED', 'RESTORED'],
  COMPLETED: [],
  CANCELLED: [],
  RESTORED: [],
};

/* -------------------------------------------------------------------------- */
/* PO-11: OWNERSHIP TRANSFER PANEL                                            */
/* -------------------------------------------------------------------------- */
export function OwnershipTransferPanel({ tenantId }) {
  const [transfers, setTransfers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ recipientEmail: '', recipientName: '', previousOwnerNextRole: 'GYM_ADMIN', reason: '' });
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await p2.listOwnershipTransfers({ tenantId });
      setTransfers(res.transfers || []);
    } catch (err) {
      setError(err.message || 'Unable to load ownership transfers.');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    if (tenantId) load();
  }, [tenantId, load]);

  const handleInitiate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setMsg('');
    try {
      await p2.initiateOwnershipTransfer(tenantId, form);
      setMsg('Ownership transfer initiated. Awaiting recipient acceptance and current-owner confirmation.');
      setForm({ recipientEmail: '', recipientName: '', previousOwnerNextRole: 'GYM_ADMIN', reason: '' });
      load();
    } catch (err) {
      setError(err.message || 'Transfer initiation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {error && <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[var(--danger)]">{error}</div>}
      {msg && <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[var(--success)]">{msg}</div>}

      <form onSubmit={handleInitiate} className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-3">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          <UserCheck className="w-4 h-4 text-[var(--accent-primary)]" />
          <span>Initiate Gym Ownership Transfer</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input required type="email" placeholder="Recipient email *" value={form.recipientEmail} onChange={(e) => setForm({ ...form, recipientEmail: e.target.value })} className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]" />
          <input placeholder="Recipient name" value={form.recipientName} onChange={(e) => setForm({ ...form, recipientName: e.target.value })} className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]" />
          <select value={form.previousOwnerNextRole} onChange={(e) => setForm({ ...form, previousOwnerNextRole: e.target.value })} className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]">
            <option value="GYM_ADMIN">Previous owner → Gym Admin</option>
            <option value="MANAGER">Previous owner → Manager</option>
            <option value="INACTIVE">Previous owner → Inactive</option>
          </select>
          <input required placeholder="Reason for transfer *" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]" />
        </div>
        <button type="submit" disabled={submitting} className="px-3.5 py-1.5 rounded-lg font-semibold text-white cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--accent-solid)' }}>
          {submitting ? 'Submitting...' : 'Initiate Transfer'}
        </button>
      </form>

      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] font-semibold text-[var(--text-muted)] uppercase text-[11px]">Transfer History ({transfers.length})</div>
        {loading ? (
          <div className="p-4 text-[var(--text-muted)]">Loading...</div>
        ) : transfers.length === 0 ? (
          <div className="p-4 text-[var(--text-muted)]">No ownership transfers recorded for this gym.</div>
        ) : (
          <div className="divide-y divide-[var(--border-secondary)]">
            {transfers.map((t) => {
              const canExecute = t.status === 'READY_FOR_TRANSFER' && (t.isRecoveryTransfer || (t.recipientAcceptedAt && t.currentOwnerConfirmedAt));
              const isOpen = ['AWAITING_RECIPIENT_ACCEPTANCE', 'AWAITING_CONFIRMATION', 'READY_FOR_TRANSFER'].includes(t.status);
              return (
                <div key={t._id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">
                      {t.recipientEmail} · <span className="text-[11px] font-mono">{t.status}</span>
                      {t.isRecoveryTransfer && <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 text-[var(--warning)] text-[10px] font-semibold">RECOVERY</span>}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {t.reason} · {fmtDate(t.createdAt)} · Accepted: {t.recipientAcceptedAt ? fmtDate(t.recipientAcceptedAt) : 'Pending'} · Owner Confirmed: {t.currentOwnerConfirmedAt ? fmtDate(t.currentOwnerConfirmedAt) : 'Pending'}
                    </div>
                  </div>
                  {isOpen && (
                    <div className="flex gap-2">
                      {canExecute && (
                        <button type="button" onClick={async () => { try { await p2.executeOwnershipTransfer(t._id, 'Approved by Platform Owner'); setMsg('Ownership transfer executed.'); load(); } catch (err) { setError(err.message); } }} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-medium cursor-pointer">Execute</button>
                      )}
                      <button type="button" onClick={async () => { try { await p2.cancelOwnershipTransfer(t._id, 'Cancelled by operator'); load(); } catch (err) { setError(err.message); } }} className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer">Cancel</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PO-12: CUSTOMER OFFBOARDING PANEL                                          */
/* -------------------------------------------------------------------------- */
export function CustomerOffboardingPanel({ tenantId }) {
  const [records, setRecords] = useState([]);
  const [allowedTransitions, setAllowedTransitions] = useState(OFFBOARDING_TRANSITIONS);
  const [reason, setReason] = useState('');
  const [holdNote, setHoldNote] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await p2.listOffboardings({ tenantId });
      setRecords(res.offboardings || []);
      if (res.allowedTransitions) setAllowedTransitions(res.allowedTransitions);
    } catch (err) {
      setError(err.message);
    }
  }, [tenantId]);

  useEffect(() => {
    if (tenantId) load();
  }, [tenantId, load]);

  return (
    <div className="space-y-4 text-xs">
      {error && <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[var(--danger)]">{error}</div>}
      {msg && <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[var(--success)]">{msg}</div>}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-3">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          <Archive className="w-4 h-4 text-[var(--warning)]" />
          <span>Controlled Customer Offboarding</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <input placeholder="Offboarding reason *" value={reason} onChange={(e) => setReason(e.target.value)} className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]" />
          <button type="button" onClick={async () => { if (!reason.trim()) return; try { await p2.initiateOffboarding(tenantId, { reason }); setReason(''); setMsg('Offboarding initiated.'); load(); } catch (err) { setError(err.message); } }} className="px-3.5 py-1.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer">
            Initiate Offboarding
          </button>
        </div>
      </div>
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg divide-y divide-[var(--border-secondary)]">
        {records.length === 0 ? (
          <div className="p-4 text-[var(--text-muted)]">No offboarding cases for this gym.</div>
        ) : (
          records.map((r) => {
            const nextStages = allowedTransitions[r.stage] || [];
            return (
              <div key={r._id} className="p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[var(--text-primary)]">{r.stage}</span>
                    {r.retentionHold && <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 text-[var(--warning)] text-[10px] font-semibold">RETENTION HOLD</span>}
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {r.reason} · Retention until {fmtDate(r.retentionExpiresAt)} · Previous Status: {r.snapshot?.previousTenantStatus || 'ACTIVE'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {nextStages.map((stage) => (
                    <button
                      key={stage}
                      type="button"
                      onClick={async () => {
                        try {
                          await p2.advanceOffboardingStage(r._id, stage, `Transitioned to ${stage}`);
                          setMsg(`Offboarding moved to ${stage}.`);
                          load();
                        } catch (err) {
                          setError(err.message);
                        }
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                        stage === 'ARCHIVED' || stage === 'COMPLETED'
                          ? 'bg-red-600 text-white'
                          : stage === 'RESTORED'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)]'
                      }`}
                    >
                      → {stage}
                    </button>
                  ))}
                  {nextStages.length > 0 && (
                    <div className="flex items-center gap-1.5 ml-auto">
                      <input
                        placeholder="Hold justification"
                        value={holdNote}
                        onChange={(e) => setHoldNote(e.target.value)}
                        className="px-2 py-1 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] w-36"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await p2.toggleRetentionHold(r._id, !r.retentionHold, holdNote || 'Operator legal review');
                            setHoldNote('');
                            load();
                          } catch (err) {
                            setError(err.message);
                          }
                        }}
                        className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] cursor-pointer"
                      >
                        {r.retentionHold ? 'Remove Hold' : 'Add Hold'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PO-13: TENANT DATA EXPORT PANEL                                            */
/* -------------------------------------------------------------------------- */
export function TenantDataExportPanel({ tenantId }) {
  const [jobs, setJobs] = useState([]);
  const [purpose, setPurpose] = useState('');
  const [format, setFormat] = useState('ZIP');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await p2.listTenantExportJobs(tenantId);
      setJobs(res.jobs || []);
    } catch (err) {
      setError(err.message);
    }
  }, [tenantId]);

  useEffect(() => {
    if (tenantId) load();
  }, [tenantId, load]);

  return (
    <div className="space-y-4 text-xs">
      {error && <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[var(--danger)]">{error}</div>}
      {msg && <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[var(--success)]">{msg}</div>}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-3">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          <Download className="w-4 h-4 text-[var(--accent-primary)]" />
          <span>Authorized Full-Tenant Data Export</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <input placeholder="Export purpose *" value={purpose} onChange={(e) => setPurpose(e.target.value)} className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]" />
          <select value={format} onChange={(e) => setFormat(e.target.value)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]">
            <option value="ZIP">ZIP (CSV bundle)</option>
            <option value="JSON">JSON</option>
            <option value="CSV">CSV</option>
          </select>
          <button type="button" onClick={async () => { if (!purpose.trim()) return; try { await p2.createTenantExportJob(tenantId, { purpose, format }); setPurpose(''); setMsg('Export job created.'); load(); } catch (err) { setError(err.message); } }} className="px-3.5 py-1.5 rounded-lg font-semibold text-white cursor-pointer" style={{ backgroundColor: 'var(--accent-solid)' }}>
            Request Export
          </button>
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">Allowlisted extraction only — excludes passwords, MFA secrets, recovery codes, API/bridge credentials, and raw biometric templates. Archives are AES-256-GCM encrypted in private object storage.</p>
      </div>
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg divide-y divide-[var(--border-secondary)]">
        {jobs.length === 0 ? (
          <div className="p-4 text-[var(--text-muted)]">No exports generated yet.</div>
        ) : (
          jobs.map((j) => (
            <div key={j._id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono font-semibold text-[var(--text-primary)]">{j.exportId} · {j.status}</div>
                <div className="text-[11px] text-[var(--text-muted)]">{j.format} · {j.manifest?.totalRecords ?? 0} records · {j.purpose} · {fmtDate(j.createdAt)}</div>
                {j.failureReason && <div className="text-[11px] text-[var(--warning)] mt-0.5">{j.failureReason}</div>}
              </div>
              <div className="flex gap-2">
                {j.status === 'READY' && (
                  <button type="button" onClick={async () => { try { await p2.downloadTenantExport(j.exportId); load(); } catch (err) { setError(err.message); } }} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-medium cursor-pointer">
                    <Download className="w-3 h-3" />Download
                  </button>
                )}
                {['FAILED', 'STORAGE_REQUIRED'].includes(j.status) && (
                  <button type="button" onClick={async () => { try { await p2.retryTenantExportJob(j.exportId); load(); } catch (err) { setError(err.message); } }} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer">
                    <RefreshCw className="w-3 h-3" />Retry
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PO-23: SAAS COUPONS PANEL                                                  */
/* -------------------------------------------------------------------------- */
export function CouponsManagerPanel() {
  const [coupons, setCoupons] = useState([]);
  const [form, setForm] = useState({ code: '', name: '', discountType: 'PERCENTAGE', discountValue: '10' });
  const [error, setError] = useState('');
  const [redemptions, setRedemptions] = useState({ couponCode: '', items: null });

  const load = useCallback(async () => {
    try {
      const res = await p2.listCoupons();
      setCoupons(res.coupons || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4 text-xs">
      {error && <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[var(--danger)]">{error}</div>}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await p2.createCoupon({ ...form, discountValue: Number(form.discountValue) });
            setForm({ code: '', name: '', discountType: 'PERCENTAGE', discountValue: '10' });
            load();
          } catch (err) {
            setError(err.message);
          }
        }}
        className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 flex flex-wrap gap-2 items-center"
      >
        <Tag className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
        <input required placeholder="CODE (e.g. LAUNCH20)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] font-mono" />
        <input required placeholder="Display name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]" />
        <select value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value })} className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]">
          <option value="PERCENTAGE">%</option>
          <option value="FIXED">₹ Fixed</option>
        </select>
        <input required type="number" min="1" step="0.01" value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: e.target.value })} className="w-24 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]" />
        <button type="submit" className="px-3.5 py-1.5 rounded-lg font-semibold text-white cursor-pointer" style={{ backgroundColor: 'var(--accent-solid)' }}>Create Coupon</button>
      </form>
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg divide-y divide-[var(--border-secondary)]">
        {coupons.length === 0 ? (
          <div className="p-4 text-[var(--text-muted)]">No SaaS coupons created yet.</div>
        ) : (
          coupons.map((c) => (
            <div key={c._id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono font-bold text-[var(--text-primary)]">{c.code}</span>
                <span className="ml-2 text-[var(--text-secondary)]">{c.name}</span>
                <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {c.discountType === 'PERCENTAGE' ? `${c.discountValue}%` : fmtINR(c.discountValue)} · Used {c.redemptionCount || 0} · {c.status}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {c.status !== 'ACTIVE' && c.status !== 'ARCHIVED' && (
                  <button type="button" onClick={async () => { try { await p2.updateCouponStatus(c._id, 'ACTIVE'); load(); } catch (err) { setError(err.message); } }} className="px-2 py-1 rounded bg-emerald-600 text-white cursor-pointer">Activate</button>
                )}
                {c.status === 'ACTIVE' && (
                  <button type="button" onClick={async () => { try { await p2.updateCouponStatus(c._id, 'INACTIVE'); load(); } catch (err) { setError(err.message); } }} className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] cursor-pointer">Deactivate</button>
                )}
                {c.status !== 'ARCHIVED' && (
                  <button type="button" onClick={async () => { try { await p2.updateCouponStatus(c._id, 'ARCHIVED'); load(); } catch (err) { setError(err.message); } }} className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--danger)] cursor-pointer">Archive</button>
                )}
                <button type="button" onClick={async () => { try { const r = await p2.listCouponRedemptions(c._id); setRedemptions({ couponCode: c.code, items: r.redemptions || [] }); } catch (err) { setError(err.message); } }} className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] cursor-pointer">History</button>
              </div>
            </div>
          ))
        )}
      </div>
      {redemptions.items && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-2">
          <div className="flex justify-between items-center font-semibold text-[var(--text-primary)]">
            <span>Redemptions for {redemptions.couponCode} ({redemptions.items.length})</span>
            <button type="button" onClick={() => setRedemptions({ couponCode: '', items: null })} className="text-[11px] text-[var(--text-muted)] cursor-pointer">Close</button>
          </div>
          {redemptions.items.length === 0 ? (
            <div className="text-[var(--text-muted)]">No redemptions recorded yet.</div>
          ) : (
            redemptions.items.map((r) => (
              <div key={r._id} className="text-[11px] text-[var(--text-secondary)] flex justify-between">
                <span>{r.tenantId?.name || 'Pending Registration'} · {r.status}</span>
                <span className="tabular-nums">-{fmtINR(r.discountAmount)}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PO-24: CHURN & DUNNING PANEL                                               */
/* -------------------------------------------------------------------------- */
export function ChurnAndDunningPanel() {
  const [months, setMonths] = useState(6);
  const [analytics, setAnalytics] = useState(null);
  const [followUps, setFollowUps] = useState({ subscriptionsAtRisk: [], failedPayments: [] });
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async (period) => {
    try {
      const [a, f] = await Promise.all([p2.getChurnAnalytics(period), p2.listFailedPaymentFollowUps()]);
      setAnalytics(a.analytics);
      setFollowUps(f);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load(months);
  }, [months, load]);

  return (
    <div className="space-y-4 text-xs">
      {error && <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[var(--danger)]">{error}</div>}
      {msg && <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[var(--success)]">{msg}</div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <select value={months} onChange={(e) => setMonths(Number(e.target.value))} className="px-2.5 py-1 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]">
            <option value={1}>Last 1 month</option>
            <option value={3}>Last 3 months</option>
            <option value={6}>Last 6 months</option>
            <option value={12}>Last 12 months</option>
          </select>
          {analytics?.sandboxExcluded && (
            <span className="text-[11px] text-[var(--text-muted)]">Sandbox excluded ({analytics.sandboxSubscriptionsExcludedCount || 0} filtered)</span>
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={async () => { try { const r = await p2.runDunning(true); setMsg(`Dry run: evaluated ${r.evaluatedCount} at-risk subscriptions, ${r.results.length} reminders eligible.`); } catch (err) { setError(err.message); } }} className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] cursor-pointer">Preview Dunning</button>
          <button type="button" onClick={async () => { try { const r = await p2.runDunning(false); setMsg(`Dunning complete: ${r.sentCount} sent, ${r.unconfiguredCount || 0} provider not configured, ${r.failedCount || 0} failed, ${r.skippedCount} skipped.`); } catch (err) { setError(err.message); } }} className="inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold text-white cursor-pointer" style={{ backgroundColor: 'var(--accent-solid)' }}>
            <Play className="w-3 h-3" />Run Dunning
          </button>
        </div>
      </div>
      {analytics && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg grid grid-cols-2 sm:grid-cols-4 divide-x divide-[var(--border-secondary)] overflow-hidden">
          <div className="p-3.5"><div className="text-[11px] text-[var(--text-muted)] uppercase">MRR (Live)</div><div className="text-base font-semibold tabular-nums text-[var(--text-primary)]">{fmtINR(analytics.revenue?.mrr)}</div></div>
          <div className="p-3.5"><div className="text-[11px] text-[var(--text-muted)] uppercase">ARR (Live)</div><div className="text-base font-semibold tabular-nums text-[var(--text-primary)]">{fmtINR(analytics.revenue?.arr)}</div></div>
          <div className="p-3.5"><div className="text-[11px] text-[var(--text-muted)] uppercase">Churn Rate</div><div className="text-base font-semibold tabular-nums text-[var(--text-primary)]">{analytics.rates?.customerChurnRate !== null ? `${analytics.rates.customerChurnRate}%` : 'Insufficient data'}</div></div>
          <div className="p-3.5"><div className="text-[11px] text-[var(--text-muted)] uppercase">Retention Rate</div><div className="text-base font-semibold tabular-nums text-[var(--success)]">{analytics.rates?.retentionRate !== null ? `${analytics.rates.retentionRate}%` : 'Insufficient data'}</div></div>
        </div>
      )}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center gap-1.5 font-semibold text-[var(--text-muted)] uppercase text-[11px]">
          <TrendingDown className="w-3.5 h-3.5" />
          <span>At-Risk Subscriptions ({followUps.subscriptionsAtRisk?.length || 0})</span>
        </div>
        {!(followUps.subscriptionsAtRisk?.length) ? (
          <div className="p-4 text-[var(--text-muted)]">No subscriptions currently past due or in grace period.</div>
        ) : (
          <div className="divide-y divide-[var(--border-secondary)]">
            {followUps.subscriptionsAtRisk.map((s) => (
              <div key={s._id} className="px-4 py-2.5 flex justify-between gap-2">
                <span className="font-medium text-[var(--text-primary)]">{s.tenantId?.name || 'Gym'}</span>
                <span className="font-mono text-[var(--warning)]">{s.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PO-30: FEATURE CONFIG HISTORY & ROLLBACK PANEL                             */
/* -------------------------------------------------------------------------- */
export function FeatureHistoryRollbackPanel() {
  const [versions, setVersions] = useState([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await p2.listFeatureConfigVersions();
      setVersions(res.versions || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const latestVersion = versions[0]?.versionNumber ?? null;

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden text-xs">
      <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--text-muted)] uppercase text-[11px]">
          <History className="w-3.5 h-3.5" />
          <span>Feature Configuration History ({versions.length})</span>
        </div>
        <button type="button" onClick={load} className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] cursor-pointer"><RefreshCw className="w-3 h-3" />Refresh</button>
      </div>
      {error && <div className="m-3 p-2.5 rounded bg-red-500/10 text-[var(--danger)]">{error}</div>}
      {msg && <div className="m-3 p-2.5 rounded bg-emerald-500/10 text-[var(--success)]">{msg}</div>}
      {versions.length === 0 ? (
        <div className="p-4 text-[var(--text-muted)]">No configuration versions recorded yet.</div>
      ) : (
        <div className="divide-y divide-[var(--border-secondary)]">
          {versions.map((v) => {
            const rollbackSupported = ['GLOBAL_FEATURE', 'PLAN_MATRIX', 'TENANT_OVERRIDE'].includes(v.scope);
            return (
              <div key={v._id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    <span className="font-mono font-bold mr-2">v{v.versionNumber}</span>
                    {v.scope} {v.featureKey ? `· ${v.featureKey}` : ''}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">{v.reason || 'No reason provided'} · {v.changedByName || 'System'} · {fmtDate(v.createdAt)}</div>
                </div>
                {rollbackSupported && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await p2.rollbackFeatureConfigVersion(v.versionNumber, 'Operator rollback', latestVersion);
                        setMsg(`Rolled back v${v.versionNumber} as a new version.`);
                        load();
                      } catch (err) {
                        setError(err.message);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Rollback</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PO-11: PARTICIPANT ACCEPTANCE / CONFIRMATION UI                            */
/* -------------------------------------------------------------------------- */
export function PendingOwnershipTransferActionPanel({ transfer, currentUser, onUpdated }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!transfer || !currentUser) return null;
  const isRecipient = String(currentUser.email || '').toLowerCase() === String(transfer.recipientEmail || '').toLowerCase();
  const isCurrentOwner = String(currentUser._id || currentUser.id) === String(transfer.currentOwnerId?._id || transfer.currentOwnerId);
  const canAccept = isRecipient && !transfer.recipientAcceptedAt && ['AWAITING_RECIPIENT_ACCEPTANCE', 'AWAITING_CONFIRMATION'].includes(transfer.status);
  const canConfirm = isCurrentOwner && !transfer.currentOwnerConfirmedAt && ['AWAITING_RECIPIENT_ACCEPTANCE', 'AWAITING_CONFIRMATION'].includes(transfer.status);

  if (!canAccept && !canConfirm) return null;

  const act = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      onUpdated?.();
    } catch (err) {
      setError(err.message || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-2.5 text-xs">
      <div className="font-semibold text-[var(--text-primary)]">Pending Ownership Transfer Action</div>
      <div className="text-[var(--text-secondary)]">{transfer.reason} · Expires {fmtDate(transfer.expiresAt)}</div>
      {error && <div className="text-[var(--danger)]">{error}</div>}
      <div className="flex flex-wrap gap-2">
        {canAccept && (
          <button disabled={busy} type="button" onClick={() => act(() => p2.acceptOwnershipTransfer(transfer._id))} className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold cursor-pointer disabled:opacity-50">
            Accept Ownership
          </button>
        )}
        {canConfirm && (
          <button disabled={busy} type="button" onClick={() => act(() => p2.confirmOwnershipTransfer(transfer._id))} className="px-3 py-1.5 rounded font-semibold text-white cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--accent-solid)' }}>
            Confirm Transfer
          </button>
        )}
        <button disabled={busy} type="button" onClick={() => act(() => p2.rejectOwnershipTransfer(transfer._id, 'Declined by participant'))} className="px-3 py-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--danger)] cursor-pointer disabled:opacity-50">
          Reject
        </button>
      </div>
    </div>
  );
}


export function MyPendingOwnershipTransfersWidget({ currentUser }) {
  const [transfers, setTransfers] = useState([]);

  const load = useCallback(async () => {
    try {
      const res = await p2.getMyPendingOwnershipTransfers();
      setTransfers(res.transfers || []);
    } catch {
      setTransfers([]);
    }
  }, []);

  useEffect(() => {
    if (currentUser) load();
  }, [currentUser, load]);

  if (!transfers.length) return null;
  return (
    <div className="space-y-3 mb-4">
      {transfers.map((t) => (
        <PendingOwnershipTransferActionPanel key={t._id} transfer={t} currentUser={currentUser} onUpdated={load} />
      ))}
    </div>
  );
}
