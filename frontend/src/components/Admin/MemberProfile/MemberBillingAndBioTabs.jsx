import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Fingerprint,
  Printer,
  RefreshCw,
} from 'lucide-react';
import authService from '../../../services/auth.js';
import biometricService from '../../../services/biometricService.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const authHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
});

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const sanitizeBillingError = (rawMessage, fallback = 'Unable to load billing information. Please try again.') => {
  const msg = String(rawMessage || '').trim();
  if (!msg) return fallback;
  if (/strictpopulate|cannot populate path|mongoose|mongodb|mongoserver|cast to objectid|e11000|stack trace/i.test(msg)) {
    return fallback;
  }
  return msg;
};

/* -------------------------------------------------------------------------- */
/* MEMBERSHIPS TAB                                                            */
/* -------------------------------------------------------------------------- */
export function MemberMembershipsTab({
  currentMembership,
  memberships = [],
  derivedStatus,
  remainingDays,
  currencySymbol = '₹',
  onRenew,
  onNavigate,
}) {
  const statusLabel = {
    ACTIVE: 'Active',
    FROZEN: 'Frozen',
    EXPIRED: 'Expired',
    CANCELLED: 'Cancelled',
    NO_MEMBERSHIP: 'No Membership',
  }[derivedStatus] || derivedStatus;

  return (
    <div className="space-y-5">
      {/* Current / Latest Membership */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--border-secondary)]">
          <div>
            <div className="text-xs text-[var(--text-muted)]">Current Membership</div>
            <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
              {currentMembership ? currentMembership.planName : 'No membership on record'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)]">
              {statusLabel}
            </span>
            {onRenew && (
              <button
                type="button"
                onClick={onRenew}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium cursor-pointer"
              >
                {derivedStatus === 'ACTIVE' ? 'Renew / Extend' : 'Assign / Renew Plan'}
              </button>
            )}
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/admin/memberships')}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Manage in Memberships
              </button>
            )}
          </div>
        </div>

        {currentMembership && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-[var(--text-muted)] block">Start date</span>
              <span className="font-medium text-[var(--text-primary)]">{fmtDate(currentMembership.startDate)}</span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Expiry date</span>
              <span className="font-medium text-[var(--text-primary)]">{fmtDate(currentMembership.expiryDate)}</span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Duration</span>
              <span className="font-medium text-[var(--text-primary)]">
                {currentMembership.durationDays ? `${currentMembership.durationDays} days` : '—'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Remaining days</span>
              <span className="font-medium text-[var(--text-primary)]">
                {derivedStatus === 'ACTIVE' ? `${remainingDays} day(s)` : '0 days'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Plan amount</span>
              <span className="font-medium text-[var(--text-primary)]">
                {currentMembership.feeStatus === 'NOT_RECORDED'
                  ? 'Not recorded'
                  : `${currencySymbol}${Number(currentMembership.finalAmount ?? currentMembership.totalAmount ?? currentMembership.amount ?? 0).toLocaleString('en-IN')}`}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Amount paid</span>
              <span className="font-medium text-[var(--text-primary)]">
                {currentMembership.feeStatus === 'NOT_RECORDED'
                  ? 'Not recorded'
                  : `${currencySymbol}${Number(currentMembership.paidAmount ?? currentMembership.amountPaid ?? 0).toLocaleString('en-IN')}`}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Discount</span>
              <span className="font-medium text-[var(--text-primary)]">
                {currentMembership.discountAmount
                  ? `${currencySymbol}${Number(currentMembership.discountAmount).toLocaleString('en-IN')}`
                  : 'None'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Branch</span>
              <span className="font-medium text-[var(--text-primary)]">
                {currentMembership.branchId?.name || currentMembership.branchId?.city || '—'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Membership History */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-secondary)] text-sm font-semibold text-[var(--text-primary)]">
          Membership History ({memberships.length})
        </div>
        {memberships.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            This member has never purchased a membership.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">Plan</th>
                  <th className="py-2.5 px-3 font-medium">Start Date</th>
                  <th className="py-2.5 px-3 font-medium">Expiry Date</th>
                  <th className="py-2.5 px-3 font-medium">Amount</th>
                  <th className="py-2.5 px-3 font-medium">Branch</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {memberships.map((m) => (
                  <tr key={m._id}>
                    <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">{m.planName || '—'}</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">{fmtDate(m.startDate)}</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">{fmtDate(m.expiryDate)}</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                      {m.feeStatus === 'NOT_RECORDED'
                        ? 'Not recorded'
                        : `${currencySymbol}${Number(m.finalAmount ?? m.totalAmount ?? m.amount ?? 0).toLocaleString('en-IN')}`}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">{m.branchId?.name || '—'}</td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
                        {m.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PAYMENTS & BILLING TAB                                                     */
/* -------------------------------------------------------------------------- */
export function MemberPaymentsTab({ memberId, onNavigate, refreshKey = 0 }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);

  const loadPayments = useCallback(async (signal) => {
    if (!memberId) return;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '15',
        ...(status !== 'ALL' ? { status } : {}),
      }).toString();
      const res = await fetch(`${API_BASE_URL}/admin/clients/${memberId}/payments-360?${qs}`, {
        headers: authHeaders(),
        signal,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(sanitizeBillingError(json.message, 'Unable to load payment and billing records. Please try again.'));
      }
      if (!signal?.aborted) setData(json);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setData(null);
      setError(sanitizeBillingError(err?.message, 'Unable to load payment and billing records. Please try again.'));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [memberId, status, page, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadPayments(controller.signal);
    return () => controller.abort();
  }, [loadPayments]);

  const sym = data?.currencySymbol || '₹';
  const sum = data?.summary || null;
  const hasSummary = Boolean(!loading && !error && sum);

  const exportCsv = () => {
    const rows = data?.payments || [];
    if (!rows.length) return;
    const csv = [
      ['Date', 'Amount', 'Method', 'Plan', 'Invoice', 'Receipt', 'Recorded By', 'Status', 'Branch'].join(','),
      ...rows.map((p) =>
        [
          fmtDate(p.date || p.createdAt),
          p.amount ?? 0,
          p.paymentMethod || '',
          p.membershipId?.planName || '',
          p.invoiceId?.invoiceNumber || '',
          p.receiptNumber || '',
          p.recordedByName || p.createdBy?.name || p.approvedBy?.name || 'System',
          p.status || '',
          p.branchId?.name || '',
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `member-payments-${memberId}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 min-w-0">
      {error && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-red-500/10 border border-red-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs text-[var(--danger)]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadPayments()}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 min-w-0">
          <div className="text-xs text-[var(--text-muted)]">Total verified payments</div>
          <div className="text-lg font-semibold text-[var(--text-primary)] mt-0.5 break-words">
            {loading ? (
              <span className="inline-block h-6 w-20 rounded bg-[var(--bg-elevated)] animate-pulse" />
            ) : hasSummary ? (
              `${sym}${Number(sum.totalVerifiedPayments ?? 0).toLocaleString('en-IN')}`
            ) : (
              'Unavailable'
            )}
          </div>
          {hasSummary && Number(sum.pendingPaymentsTotal || 0) > 0 && (
            <div className="text-[11px] text-[var(--warning)] mt-0.5">
              {sym}{Number(sum.pendingPaymentsTotal).toLocaleString('en-IN')} pending verification
            </div>
          )}
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 min-w-0">
          <div className="text-xs text-[var(--text-muted)]">Outstanding dues</div>
          <div className="text-lg font-semibold text-[var(--text-primary)] mt-0.5 break-words">
            {loading ? (
              <span className="inline-block h-6 w-20 rounded bg-[var(--bg-elevated)] animate-pulse" />
            ) : hasSummary ? (
              `${sym}${Number(sum.outstandingDues ?? 0).toLocaleString('en-IN')}`
            ) : (
              'Unavailable'
            )}
          </div>
          {hasSummary && Number(sum.advanceCredit || 0) > 0 && (
            <div className="text-[11px] text-[var(--success)] mt-0.5">
              Advance credit: {sym}{Number(sum.advanceCredit).toLocaleString('en-IN')}
            </div>
          )}
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 min-w-0">
          <div className="text-xs text-[var(--text-muted)]">Last payment</div>
          <div className="text-sm font-semibold text-[var(--text-primary)] mt-0.5 break-words">
            {loading ? (
              <span className="inline-block h-5 w-28 rounded bg-[var(--bg-elevated)] animate-pulse" />
            ) : !hasSummary ? (
              'Unavailable'
            ) : sum.lastPaymentAmount !== null && sum.lastPaymentAmount !== undefined ? (
              `${sym}${Number(sum.lastPaymentAmount).toLocaleString('en-IN')} · ${fmtDate(sum.lastPaymentDate)}`
            ) : (
              'No verified payments'
            )}
          </div>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 min-w-0">
          <div className="text-xs text-[var(--text-muted)]">Refunds / Adjustments</div>
          <div className="text-lg font-semibold text-[var(--text-primary)] mt-0.5 break-words">
            {loading ? (
              <span className="inline-block h-6 w-16 rounded bg-[var(--bg-elevated)] animate-pulse" />
            ) : hasSummary ? (
              `${sym}${Number(sum.refundsTotal ?? 0).toLocaleString('en-IN')}`
            ) : (
              'Unavailable'
            )}
          </div>
        </div>
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="p-4 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All statuses</option>
              <option value="PAID">Paid</option>
              <option value="PENDING">Pending</option>
              <option value="PENDING_APPROVAL">Pending Approval</option>
              <option value="REFUNDED">Refunded</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/admin/finance/invoices')}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Open Invoices
              </button>
            )}
            <button
              type="button"
              onClick={exportCsv}
              disabled={!(data?.payments?.length) || loading || Boolean(error)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading payment history...</div>
        ) : error ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            Payment history could not be loaded. Use the retry button above to try again.
          </div>
        ) : !(data?.payments?.length) ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">No recorded payment transactions found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Amount</th>
                  <th className="py-2.5 px-3 font-medium">Method</th>
                  <th className="py-2.5 px-3 font-medium">Plan</th>
                  <th className="py-2.5 px-3 font-medium">Invoice / Receipt</th>
                  <th className="py-2.5 px-3 font-medium">Recorded By</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 text-right font-medium">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {data.payments.map((p) => (
                  <tr key={p._id}>
                    <td className="py-2.5 px-3 text-[var(--text-primary)]">{fmtDate(p.date || p.createdAt)}</td>
                    <td className="py-2.5 px-3 font-semibold text-[var(--text-primary)]">
                      {sym}{Number(p.amount ?? 0).toLocaleString('en-IN')}
                      {Number(p.refundedAmount || 0) > 0 && (
                        <div className="text-[11px] font-normal text-[var(--danger)]">
                          Refunded: {sym}{Number(p.refundedAmount).toLocaleString('en-IN')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">{p.paymentMethod || '—'}</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">{p.membershipId?.planName || '—'}</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                      {p.invoiceId?.invoiceNumber || p.receiptNumber || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                      {p.recordedByName || p.createdBy?.name || p.approvedBy?.name || p.recordedBy?.name || 'System'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1 text-xs text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.totalPages > 1 && (
          <div className="px-4 py-2.5 border-t border-[var(--border-secondary)] flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Page {data.page} of {data.totalPages}</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                className="p-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* BIOMETRICS TAB                                                             */
/* -------------------------------------------------------------------------- */
const formatModalityStatus = (status) => {
  switch (status) {
    case 'ENROLLED':
      return 'Enrolled';
    case 'NOT_ENROLLED_CONFIRMED':
      return 'Not enrolled — confirmed';
    case 'VERIFICATION_PENDING':
      return 'Verification pending';
    case 'VERIFICATION_UNAVAILABLE':
      return 'Verification unavailable';
    case 'DEVICE_OFFLINE':
      return 'Device offline';
    case 'NOT_VERIFIED':
    default:
      return 'Not verified';
  }
};

const formatUserSyncLabel = (status) => {
  switch (status) {
    case 'SYNCHRONIZED':
      return 'Synchronized';
    case 'IN_PROGRESS':
      return 'In progress';
    case 'QUEUED':
      return 'Queued';
    case 'AWAITING_DEVICE':
      return 'Awaiting device connection';
    case 'FAILED':
      return 'Synchronization failed';
    case 'MAPPING_ONLY':
      return 'Mapped only (unconfirmed)';
    case 'NOT_SYNCED':
    default:
      return 'Not synchronized';
  }
};

export function MemberBiometricsTab({ memberId, onNavigate, onRefreshProfile }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [expandedDeviceId, setExpandedDeviceId] = useState(null);

  const loadBiometrics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/clients/${memberId}/biometrics-360`, {
        headers: authHeaders(),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Unable to load biometric status.');
      setData(json);
    } catch (err) {
      setError(err.message || 'Failed to load biometric details.');
    } finally {
      setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    loadBiometrics();
  }, [loadBiometrics]);

  const handleSyncMember = async () => {
    setSyncing(true);
    setMsg('');
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/clients/${memberId}/biometric-sync`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Synchronization request failed.');
      setMsg(json.message || 'Biometric synchronization queued.');
      await loadBiometrics();
      if (onRefreshProfile) onRefreshProfile();
    } catch (err) {
      setError(err.message || 'Synchronization failed.');
    } finally {
      setSyncing(false);
    }
  };

  const handleVerifyEnrollment = async () => {
    setVerifying(true);
    setMsg('');
    setError('');
    try {
      const json = await biometricService.verifyEnrollmentStatus({
        subjectType: 'CLIENT',
        subjectId: memberId,
      });
      setMsg(json.message || 'Enrollment verification completed.');
      await loadBiometrics();
      if (onRefreshProfile) onRefreshProfile();
    } catch (err) {
      setError(err.message || 'Failed to verify enrollment status.');
    } finally {
      setVerifying(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading biometric information...</div>;
  }

  const devices = data?.devices || [];
  const eligibility = data?.membershipEligibility;
  const anyEnrolled = devices.some((d) => d.enrollment?.fingerprintEnrolled || d.enrollment?.faceEnrolled);
  const anySynced = devices.some((d) => d.userSyncStatus === 'SYNCHRONIZED');
  const anyFailed = devices.some((d) => d.userSyncStatus === 'FAILED');
  const overallSyncLabel = anyFailed
    ? 'Attention required'
    : anySynced
      ? 'Synchronized'
      : devices.length > 0
        ? 'Pending synchronization'
        : 'No devices assigned';

  return (
    <div className="space-y-5">
      {error && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-[var(--danger)]">{error}</div>}
      {msg && <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-[var(--success)]">{msg}</div>}
      {data?.pinConflict && (
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-400 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Conflicting biometric PINs detected across device records ({(data.conflictingPins || []).join(', ')}). Review and resolve before syncing.
          </span>
        </div>
      )}

      {/* Compact Biometric Summary */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)]">
              <Fingerprint className="w-5 h-5 text-[var(--accent-primary)]" />
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Original Biometric PIN</div>
              <div className="text-lg font-semibold font-mono text-[var(--text-primary)]">
                {data?.biometricPin || 'Not assigned'}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleVerifyEnrollment}
              disabled={verifying || syncing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
              <span>{verifying ? 'Verifying...' : 'Verify Enrollment'}</span>
            </button>
            <button
              type="button"
              onClick={handleSyncMember}
              disabled={syncing || verifying}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Synchronizing...' : 'Synchronize Member'}</span>
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/admin/biometric')}
                className="px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Manage Devices
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[var(--border-secondary)] text-xs">
          <div>
            <span className="text-[var(--text-muted)] block">Associated Devices</span>
            <span className="font-semibold text-[var(--text-primary)]">{devices.length}</span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] block">Enrollment Status</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {anyEnrolled ? 'Biometric Enrolled' : devices.length > 0 ? 'Not Verified / Pending' : 'Not Configured'}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] block">Membership Access Eligibility</span>
            <span className={`font-semibold ${eligibility?.eligible ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
              {eligibility ? (eligibility.eligible ? 'Eligible (GRANTED)' : `Ineligible (DENIED)`) : 'Unknown'}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] block">Overall Synchronization</span>
            <span className="font-semibold text-[var(--text-primary)]">{overallSyncLabel}</span>
          </div>
        </div>
      </div>

      {devices.length === 0 ? (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-8 text-center text-xs text-[var(--text-muted)]">
          No biometric devices are currently assigned to this member. Click &ldquo;Synchronize Member&rdquo; to sync with active branch devices or &ldquo;Manage Devices&rdquo; to configure terminals.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {devices.map((d) => {
            const connStatus = d.connectivity?.connectivityState || d.connectivity?.effectiveStatus || 'UNKNOWN';
            const isExpanded = expandedDeviceId === d.deviceId;
            const cmd = d.latestCommand;
            return (
              <div key={d.deviceId} className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-secondary)]">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">{d.deviceName}</div>
                    <div className="text-[var(--text-muted)]">{d.model} · SN {d.serialNumber || '—'}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                      connStatus === 'ONLINE'
                        ? 'bg-emerald-500/10 text-[var(--success)] border-emerald-500/30'
                        : connStatus === 'OFFLINE'
                        ? 'bg-red-500/10 text-[var(--danger)] border-red-500/30'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]'
                    }`}
                  >
                    {connStatus}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <span className="text-[var(--text-muted)] block">Device user PIN</span>
                    <span className="font-mono font-medium text-[var(--text-primary)]">{d.biometricPin || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block">User synchronization</span>
                    <span className="font-medium text-[var(--text-primary)]">{formatUserSyncLabel(d.userSyncStatus)}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block">Fingerprint enrollment</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {formatModalityStatus(d.enrollment?.fingerprintStatus)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block">Face enrollment</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {formatModalityStatus(d.enrollment?.faceStatus)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block">Desired access state</span>
                    <span className={`font-medium ${d.desiredAccessState === 'GRANTED' ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                      {d.desiredAccessState || 'UNKNOWN'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block">Device-confirmed access</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {d.enrollment?.accessState || 'UNKNOWN'} ({d.enrollment?.accessSyncStatus || 'UNKNOWN'})
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block">Last synchronized</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {d.enrollment?.lastSyncedAt ? fmtDate(d.enrollment.lastSyncedAt) : 'Pending'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block">Last verified</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {d.enrollment?.lastVerifiedAt ? fmtDate(d.enrollment.lastVerifiedAt) : 'Not verified'}
                    </span>
                  </div>
                </div>

                {d.enrollment?.accessSyncError && (
                  <div className="p-2 rounded bg-red-500/10 border border-red-500/25 text-[var(--danger)]">
                    {d.enrollment.accessSyncError}
                  </div>
                )}

                <div className="pt-2 border-t border-[var(--border-secondary)]">
                  <button
                    type="button"
                    onClick={() => setExpandedDeviceId(isExpanded ? null : d.deviceId)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    <span>Advanced Command Diagnostics</span>
                  </button>
                  {isExpanded && (
                    <div className="mt-2 p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-[var(--text-muted)] block">Mapping Status</span>
                        <span className="font-mono text-[var(--text-primary)]">{d.mappingStatus || 'UNMAPPED'}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block">Consent Status</span>
                        <span className="font-mono text-[var(--text-primary)]">{d.enrollment?.consentStatus || 'PENDING'}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block">Latest Command ID</span>
                        <span className="font-mono text-[var(--text-primary)]">{cmd?.commandId || '—'}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block">Command Type / Status</span>
                        <span className="font-mono text-[var(--text-primary)]">
                          {cmd ? `${cmd.commandType} (${cmd.status})` : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block">Retries</span>
                        <span className="font-mono text-[var(--text-primary)]">{cmd?.retryCount ?? 0}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block">Acknowledged At</span>
                        <span className="font-mono text-[var(--text-primary)]">
                          {cmd?.acknowledgedAt ? fmtDate(cmd.acknowledgedAt) : '—'}
                        </span>
                      </div>
                      {(cmd?.deviceResponse || cmd?.failureReason) && (
                        <div className="col-span-2">
                          <span className="text-[var(--text-muted)] block">Device Response / Error</span>
                          <span className="font-mono text-[var(--text-primary)] break-all">
                            {cmd.failureReason || cmd.deviceResponse}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* ACTIVITY HISTORY TAB                                                       */
/* -------------------------------------------------------------------------- */
export function MemberActivityTab({ memberId }) {
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const loadActivity = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        category,
        ...(startDate ? { startDate } : {}),
        ...(endDate ? { endDate } : {}),
      }).toString();
      const res = await fetch(`${API_BASE_URL}/admin/clients/${memberId}/activity-360?${qs}`, {
        headers: authHeaders(),
        signal,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(sanitizeBillingError(json.message, 'Unable to load activity history. Please try again.'));
      }
      if (!signal?.aborted) setEvents(json.events || []);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setEvents([]);
      setError(sanitizeBillingError(err?.message, 'Unable to load activity history. Please try again.'));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [memberId, category, startDate, endDate]);

  useEffect(() => {
    const controller = new AbortController();
    loadActivity(controller.signal);
    return () => controller.abort();
  }, [loadActivity]);

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
      <div className="p-4 border-b border-[var(--border-secondary)] flex flex-wrap items-center gap-2">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="ALL">All categories</option>
          <option value="PROFILE">Registration &amp; Profile</option>
          <option value="MEMBERSHIP">Memberships</option>
          <option value="PAYMENT">Payments &amp; Refunds</option>
          <option value="ATTENDANCE">Attendance</option>
          <option value="BIOMETRIC">Biometrics</option>
          <option value="MIGRATION">Migration</option>
        </select>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)]"
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)]"
        />
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading activity timeline...</div>
      ) : error ? (
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--danger)]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadActivity()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : events.length === 0 ? (
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">No recorded events match the selected filters.</div>
      ) : (
        <div className="divide-y divide-[var(--border-secondary)]">
          {events.map((ev) => (
            <div key={ev.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <span className="inline-block px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[11px] font-medium text-[var(--text-muted)] mr-2">
                  {ev.category}
                </span>
                <span className="font-medium text-[var(--text-primary)]">{ev.title}</span>
                {ev.detail && <span className="text-[var(--text-muted)]"> · {ev.detail}</span>}
                {ev.actor && <span className="text-[var(--text-muted)]"> · by {ev.actor}</span>}
              </div>
              <span className="text-[var(--text-muted)] shrink-0">
                {new Date(ev.timestamp).toLocaleString('en-IN')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
