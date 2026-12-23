import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Fingerprint,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import authService from '../../../services/auth.js';
import biometricService from '../../../services/biometricService.js';
import { ReceiptModal } from '../../Finance/FinanceShared.jsx';
import {
  computeValidityProgress,
  fmtDate,
  fmtDateTime,
  fmtDays,
  fmtMoney,
  humanizeEnum,
  humanizeEventTitle,
  sanitizeApiError,
  statusBadgeClass,
} from './memberProfileUtils.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const authHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
});

function Pill({ status, label }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${statusBadgeClass(
        status
      )}`}
    >
      {label || humanizeEnum(status, 'Unknown')}
    </span>
  );
}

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
  const isExpiringSoon = derivedStatus === 'ACTIVE' && Number(remainingDays ?? 99) <= 7;
  const displayStatus = isExpiringSoon ? 'EXPIRING_SOON' : derivedStatus;
  const progress = computeValidityProgress(
    currentMembership?.startDate,
    currentMembership?.expiryDate,
    derivedStatus
  );

  return (
    <div className="space-y-4 min-w-0">
      {/* Focused Current Membership Panel */}
      <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-secondary)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              Current Membership
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {currentMembership ? currentMembership.planName : 'No membership on record'}
              </h2>
              <Pill
                status={displayStatus}
                label={
                  isExpiringSoon
                    ? `Expiring (${fmtDays(remainingDays)})`
                    : humanizeEnum(derivedStatus, 'No membership')
                }
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onRenew && (
              <button
                type="button"
                onClick={onRenew}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent-solid)',
                  color: 'var(--accent-foreground, #FFFFFF)',
                }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{derivedStatus === 'ACTIVE' ? 'Renew / Extend' : 'Assign / Renew Plan'}</span>
              </button>
            )}
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/admin/memberships')}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Manage in Memberships
              </button>
            )}
          </div>
        </div>

        {currentMembership && (
          <div className="p-4 space-y-3">
            <div
              className="h-1.5 w-full rounded-full bg-[var(--border-primary)] overflow-hidden"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Membership validity elapsed"
            >
              <div
                className={`h-full rounded-full transition-all ${
                  derivedStatus === 'EXPIRED' || derivedStatus === 'CANCELLED'
                    ? 'bg-[var(--danger)]'
                    : isExpiringSoon
                    ? 'bg-[var(--warning)]'
                    : derivedStatus === 'FROZEN'
                    ? 'bg-[var(--info)]'
                    : 'bg-[var(--success)]'
                }`}
                style={{ width: `${progress}%` }}
              />
            </div>
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 text-xs">
              <div>
                <dt className="text-[11px] text-[var(--text-muted)]">Start date</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums mt-0.5">
                  {fmtDate(currentMembership.startDate)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--text-muted)]">Expiry date</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums mt-0.5">
                  {fmtDate(currentMembership.expiryDate)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--text-muted)]">Duration</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums mt-0.5">
                  {currentMembership.durationDays ? fmtDays(currentMembership.durationDays) : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--text-muted)]">Remaining</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums mt-0.5">
                  {derivedStatus === 'ACTIVE' ? fmtDays(remainingDays) : '0 days'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--text-muted)]">Plan fee</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums mt-0.5">
                  {currentMembership.feeStatus === 'NOT_RECORDED'
                    ? 'Not recorded'
                    : fmtMoney(
                        currentMembership.finalAmount ??
                          currentMembership.totalAmount ??
                          currentMembership.amount ??
                          0,
                        currencySymbol
                      )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--text-muted)]">Amount paid</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums mt-0.5">
                  {currentMembership.feeStatus === 'NOT_RECORDED'
                    ? 'Not recorded'
                    : fmtMoney(
                        currentMembership.paidAmount ?? currentMembership.amountPaid ?? 0,
                        currencySymbol
                      )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--text-muted)]">Discount</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums mt-0.5">
                  {currentMembership.discountAmount
                    ? fmtMoney(currentMembership.discountAmount, currencySymbol)
                    : 'None'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--text-muted)]">Branch</dt>
                <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                  {currentMembership.branchId?.name || currentMembership.branchId?.city || '—'}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </section>

      {/* Membership History Table */}
      <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          Membership History ({memberships.length})
        </div>
        {memberships.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            No memberships have been recorded for this member yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                  <th className="py-2 px-3 font-medium">Plan</th>
                  <th className="py-2 px-3 font-medium">Start</th>
                  <th className="py-2 px-3 font-medium">Expiry</th>
                  <th className="py-2 px-3 font-medium text-right">Fee</th>
                  <th className="py-2 px-3 font-medium text-right">Paid</th>
                  <th className="py-2 px-3 font-medium">Payment</th>
                  <th className="py-2 px-3 font-medium">Branch</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {memberships.map((m) => (
                  <tr key={m._id} className="hover:bg-[var(--bg-elevated)]/40 transition-colors">
                    <td className="py-2 px-3 font-medium text-[var(--text-primary)]">{m.planName || '—'}</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                      {fmtDate(m.startDate)}
                    </td>
                    <td className="py-2 px-3 text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                      {fmtDate(m.expiryDate)}
                    </td>
                    <td className="py-2 px-3 text-right text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                      {m.feeStatus === 'NOT_RECORDED'
                        ? 'Not recorded'
                        : fmtMoney(m.finalAmount ?? m.totalAmount ?? m.amount ?? 0, currencySymbol)}
                    </td>
                    <td className="py-2 px-3 text-right text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                      {m.feeStatus === 'NOT_RECORDED'
                        ? '—'
                        : fmtMoney(m.paidAmount ?? m.amountPaid ?? 0, currencySymbol)}
                    </td>
                    <td className="py-2 px-3">
                      <Pill status={m.paymentStatus || (m.feeStatus === 'NOT_RECORDED' ? 'NOT_RECORDED' : 'UNKNOWN')} />
                    </td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">{m.branchId?.name || '—'}</td>
                    <td className="py-2 px-3">
                      <Pill status={m.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />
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
  const [activeReceipt, setActiveReceipt] = useState(null);

  const loadPayments = useCallback(
    async (signal) => {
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
          throw new Error(
            sanitizeApiError(json.message, 'Unable to load payment and billing records. Please try again.')
          );
        }
        if (!signal?.aborted) setData(json);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setData(null);
        setError(
          sanitizeApiError(err?.message, 'Unable to load payment and billing records. Please try again.')
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [memberId, status, page, refreshKey]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadPayments(controller.signal);
    return () => controller.abort();
  }, [loadPayments]);

  const sym = data?.currencySymbol || '₹';
  const sum = data?.summary || null;
  const hasSummary = Boolean(!loading && !error && sum);

  const openReceiptPreview = (p) => {
    const inv = p.invoiceId && typeof p.invoiceId === 'object' ? p.invoiceId : null;
    const ms = p.membershipId && typeof p.membershipId === 'object' ? p.membershipId : null;
    const branch = p.branchId && typeof p.branchId === 'object' ? p.branchId : null;
    const membershipPeriod =
      ms?.startDate && ms?.expiryDate
        ? `${fmtDate(ms.startDate)} – ${fmtDate(ms.expiryDate)}`
        : '';
    const originalAmount = inv?.subtotal ?? ms?.basePrice ?? null;
    const discountAmount = Number(inv?.discount ?? ms?.discountAmount ?? 0);
    const taxAmount = Number(inv?.taxAmount ?? 0);
    const invoiceTotal = Number(inv?.totalAmount ?? ms?.finalAmount ?? ms?.amount ?? p.amount ?? 0);
    const totalPaidToDate = Number(inv?.paidAmount ?? ms?.paidAmount ?? p.amount ?? 0);
    const balanceRemaining =
      inv?.balanceAmount !== undefined && inv?.balanceAmount !== null
        ? Number(inv.balanceAmount)
        : Math.max(0, invoiceTotal - totalPaidToDate);

    setActiveReceipt({
      receiptNumber: p.receiptNumber || p.transactionId || 'RCP',
      transactionId: p.transactionId || '',
      invoiceNumber: inv?.invoiceNumber || 'N/A',
      date: p.date || p.createdAt,
      branch,
      showBranchAddress: true,
      member: data?.member || { name: 'Member' },
      service: ms?.planName || p.description || 'Membership Payment',
      membershipPeriod,
      originalAmount,
      discountAmount,
      taxAmount,
      taxRate: Number(inv?.taxRate || 0),
      invoiceTotal,
      amountPaidNow: Number(p.amount ?? 0),
      totalPaidToDate,
      refundedAmount: Number(p.refundedAmount ?? 0),
      balanceRemaining,
      paymentMethod: p.paymentMethod || '—',
      referenceNumber: p.referenceNumber || '',
      status: p.status || 'PAID',
      receivedBy: p.recordedByName || p.createdBy?.name || p.approvedBy?.name || 'System',
      currencySymbol: sym,
    });
  };

  const exportCsv = () => {
    const rows = data?.payments || [];
    if (!rows.length) return;
    const csv = [
      ['Transaction Ref', 'Date', 'Amount', 'Refunded', 'Method', 'Plan', 'Invoice', 'Receipt', 'Recorded By', 'Status', 'Branch'].join(','),
      ...rows.map((p) =>
        [
          p.transactionId || '',
          fmtDate(p.date || p.createdAt),
          p.amount ?? 0,
          p.refundedAmount ?? 0,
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
    <div className="space-y-4 min-w-0">
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2 text-xs text-[var(--danger)]">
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

      {/* Compact Hairline-Divided Financial Summary Strip */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-[var(--border-secondary)] overflow-hidden">
        <div className="px-4 py-3 min-w-0 sm:border-r lg:border-r-0 sm:border-b lg:border-b-0 border-[var(--border-secondary)]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Total verified payments
          </div>
          <div className="text-lg font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
            {loading ? (
              <span className="inline-block h-6 w-20 rounded bg-[var(--bg-elevated)] animate-pulse" />
            ) : hasSummary ? (
              fmtMoney(sum.totalVerifiedPayments, sym)
            ) : (
              'Unavailable'
            )}
          </div>
          {hasSummary && Number(sum.pendingPaymentsTotal || 0) > 0 && (
            <div className="text-[11px] text-[var(--warning)] tabular-nums mt-0.5">
              {fmtMoney(sum.pendingPaymentsTotal, sym)} pending verification
            </div>
          )}
        </div>

        <div className="px-4 py-3 min-w-0 sm:border-b lg:border-b-0 border-[var(--border-secondary)]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Outstanding balance
          </div>
          <div
            className={`text-lg font-semibold tabular-nums mt-0.5 ${
              hasSummary && Number(sum.outstandingDues || 0) > 0
                ? 'text-[var(--danger)]'
                : 'text-[var(--text-primary)]'
            }`}
          >
            {loading ? (
              <span className="inline-block h-6 w-20 rounded bg-[var(--bg-elevated)] animate-pulse" />
            ) : hasSummary ? (
              fmtMoney(sum.outstandingDues, sym)
            ) : (
              'Unavailable'
            )}
          </div>
          {hasSummary && Number(sum.advanceCredit || 0) > 0 && (
            <div className="text-[11px] text-[var(--success)] tabular-nums mt-0.5">
              Advance credit: {fmtMoney(sum.advanceCredit, sym)}
            </div>
          )}
        </div>

        <div className="px-4 py-3 min-w-0 sm:border-r lg:border-r-0 border-[var(--border-secondary)]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Last payment
          </div>
          <div className="text-sm font-semibold text-[var(--text-primary)] tabular-nums mt-1">
            {loading ? (
              <span className="inline-block h-5 w-28 rounded bg-[var(--bg-elevated)] animate-pulse" />
            ) : !hasSummary ? (
              'Unavailable'
            ) : sum.lastPaymentAmount !== null && sum.lastPaymentAmount !== undefined ? (
              `${fmtMoney(sum.lastPaymentAmount, sym)} · ${fmtDate(sum.lastPaymentDate)}`
            ) : (
              'No verified payments'
            )}
          </div>
        </div>

        <div className="px-4 py-3 min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
            Refunds &amp; adjustments
          </div>
          <div className="text-lg font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
            {loading ? (
              <span className="inline-block h-6 w-16 rounded bg-[var(--bg-elevated)] animate-pulse" />
            ) : hasSummary ? (
              fmtMoney(sum.refundsTotal, sym)
            ) : (
              'Unavailable'
            )}
          </div>
        </div>
      </div>

      {/* Ledger Table */}
      <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              aria-label="Filter payments by status"
              className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
            >
              <option value="ALL">All statuses</option>
              <option value="PAID">Paid</option>
              <option value="PENDING">Pending</option>
              <option value="PENDING_APPROVAL">Pending approval</option>
              <option value="REFUNDED">Refunded</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/admin/finance/invoices')}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Open Invoices
              </button>
            )}
            <button
              type="button"
              onClick={exportCsv}
              disabled={!(data?.payments?.length) || loading || Boolean(error)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading payment ledger...</div>
        ) : error ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            Payment history could not be loaded. Use the Retry button above to try again.
          </div>
        ) : !(data?.payments?.length) ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            No recorded payment transactions found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                  <th className="py-2 px-3 font-medium">Date</th>
                  <th className="py-2 px-3 font-medium">Ref / Invoice</th>
                  <th className="py-2 px-3 font-medium">Description / Plan</th>
                  <th className="py-2 px-3 font-medium">Method</th>
                  <th className="py-2 px-3 font-medium text-right">Amount</th>
                  <th className="py-2 px-3 font-medium">Recorded by</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {data.payments.map((p) => (
                  <tr key={p._id} className="hover:bg-[var(--bg-elevated)]/40 transition-colors">
                    <td className="py-2 px-3 text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                      {fmtDate(p.date || p.createdAt)}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[var(--text-secondary)]">
                      <div>{p.invoiceId?.invoiceNumber || p.receiptNumber || '—'}</div>
                      {p.transactionId && (
                        <div className="text-[10px] text-[var(--text-muted)] truncate max-w-[140px]" title={p.transactionId}>
                          {p.transactionId}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[var(--text-primary)]">
                      <div className="font-medium">{p.membershipId?.planName || p.description || 'Payment'}</div>
                      {p.sourceOrigin === 'MIGRATED' && (
                        <span className="text-[10px] text-[var(--info)]">Imported record</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">{p.paymentMethod || '—'}</td>
                    <td className="py-2 px-3 text-right font-semibold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                      {fmtMoney(p.amount ?? 0, sym)}
                      {Number(p.refundedAmount || 0) > 0 && (
                        <div className="text-[10px] font-normal text-[var(--danger)]">
                          −{fmtMoney(p.refundedAmount, sym)} refunded
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">
                      {p.recordedByName || p.createdBy?.name || p.approvedBy?.name || p.recordedBy?.name || 'System'}
                    </td>
                    <td className="py-2 px-3">
                      <Pill status={p.status} />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => openReceiptPreview(p)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Receipt</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.totalPages > 1 && (
          <div className="px-4 py-2 border-t border-[var(--border-secondary)] flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="tabular-nums">Page {data.page} of {data.totalPages}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous page"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Next page"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                className="p-1.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      <ReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />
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
      return 'Not enrolled';
    case 'VERIFICATION_PENDING':
      return 'Pending check';
    case 'VERIFICATION_UNAVAILABLE':
      return 'Unavailable';
    case 'DEVICE_OFFLINE':
      return 'Device offline';
    case 'NOT_VERIFIED':
    default:
      return 'Not verified';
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

  const loadBiometrics = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`${API_BASE_URL}/admin/clients/${memberId}/biometrics-360`, {
          headers: authHeaders(),
          signal,
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(sanitizeApiError(json.message, 'Unable to load biometric status.'));
        }
        if (!signal?.aborted) setData(json);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setError(sanitizeApiError(err?.message, 'Unable to load biometric status.'));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [memberId]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadBiometrics(controller.signal);
    return () => controller.abort();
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
      if (!res.ok) throw new Error(sanitizeApiError(json.message, 'Synchronization request failed.'));
      setMsg(json.message || 'Biometric synchronization queued.');
      await loadBiometrics();
      if (onRefreshProfile) onRefreshProfile();
    } catch (err) {
      setError(sanitizeApiError(err?.message, 'Synchronization failed.'));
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
      setError(sanitizeApiError(err?.message, 'Failed to verify enrollment status.'));
    } finally {
      setVerifying(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
        <div className="h-44 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
      </div>
    );
  }

  const devices = data?.devices || [];
  const eligibility = data?.membershipEligibility;
  const anyEnrolled = devices.some((d) => d.enrollment?.fingerprintEnrolled || d.enrollment?.faceEnrolled);
  const anySynced = devices.some((d) => d.userSyncStatus === 'SYNCHRONIZED');
  const anyFailed = devices.some((d) => d.userSyncStatus === 'FAILED');
  const overallSyncStatus = anyFailed ? 'FAILED' : anySynced ? 'SYNCHRONIZED' : devices.length > 0 ? 'PENDING_SYNC' : 'NOT_CONFIGURED';

  return (
    <div className="space-y-4 min-w-0">
      {error && (
        <div role="alert" className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/30 flex items-center justify-between gap-2 text-xs text-[var(--danger)]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadBiometrics()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}
      {msg && (
        <div role="status" className="px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-[var(--success)]">
          {msg}
        </div>
      )}
      {data?.pinConflict && (
        <div className="px-4 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-[var(--warning)] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Conflicting biometric PINs detected across device records ({(data.conflictingPins || []).join(', ')}). Review before syncing.
          </span>
        </div>
      )}

      {/* Biometric Summary Panel */}
      <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] shrink-0">
              <Fingerprint className="w-4 h-4 text-[var(--accent-primary)]" />
            </div>
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                Biometric PIN
              </div>
              <div className="text-base font-semibold font-mono text-[var(--text-primary)]">
                {data?.biometricPin || 'Not assigned'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleVerifyEnrollment}
              disabled={verifying || syncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
              <span>{verifying ? 'Verifying...' : 'Verify Enrollment'}</span>
            </button>
            <button
              type="button"
              onClick={handleSyncMember}
              disabled={syncing || verifying}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-solid)',
                color: 'var(--accent-foreground, #FFFFFF)',
              }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Synchronizing...' : 'Synchronize Member'}</span>
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/admin/biometric')}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Manage Devices
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] border-t border-[var(--border-secondary)] bg-[var(--bg-elevated)]/40 text-xs">
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">Associated devices</span>
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">{devices.length}</span>
          </div>
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">Enrollment status</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {anyEnrolled ? 'Enrolled' : devices.length > 0 ? 'Not verified' : 'Not configured'}
            </span>
          </div>
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">Physical access</span>
            <div className="mt-0.5">
              {eligibility ? (
                <Pill
                  status={eligibility.eligible ? 'GRANTED' : 'DENIED'}
                  label={eligibility.eligible ? 'Eligible (Granted)' : 'Ineligible (Denied)'}
                />
              ) : (
                <span className="text-[var(--text-muted)]">Unknown</span>
              )}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-muted)] block">User synchronization</span>
            <div className="mt-0.5">
              <Pill status={overallSyncStatus} />
            </div>
          </div>
        </div>
      </section>

      {/* Device-wise Table with Expandable Diagnostics */}
      <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          Device Synchronization Status ({devices.length})
        </div>

        {devices.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            No biometric devices are assigned to this member yet. Use &ldquo;Synchronize Member&rdquo; to push to active branch terminals.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[760px]">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                  <th className="py-2 px-3 font-medium">Device / Model</th>
                  <th className="py-2 px-3 font-medium">Connectivity</th>
                  <th className="py-2 px-3 font-medium">User Sync</th>
                  <th className="py-2 px-3 font-medium">Fingerprint / Face</th>
                  <th className="py-2 px-3 font-medium">Access</th>
                  <th className="py-2 px-3 font-medium">Last Sync</th>
                  <th className="py-2 px-3 text-right font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {devices.map((d) => {
                  const connStatus = d.connectivity?.connectivityState || d.connectivity?.effectiveStatus || 'UNKNOWN';
                  const isExpanded = expandedDeviceId === d.deviceId;
                  const cmd = d.latestCommand;
                  return (
                    <React.Fragment key={d.deviceId}>
                      <tr className="hover:bg-[var(--bg-elevated)]/40 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-[var(--text-primary)]">{d.deviceName}</div>
                          <div className="text-[11px] text-[var(--text-muted)] font-mono">
                            {d.model || '—'} · PIN {d.biometricPin || '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <Pill status={connStatus} />
                        </td>
                        <td className="py-2.5 px-3">
                          <Pill status={d.userSyncStatus} />
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                          <div>FP: {formatModalityStatus(d.enrollment?.fingerprintStatus)}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            Face: {formatModalityStatus(d.enrollment?.faceStatus)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <Pill status={d.desiredAccessState} label={humanizeEnum(d.desiredAccessState, 'Unknown')} />
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                          {d.enrollment?.lastSyncedAt ? fmtDate(d.enrollment.lastSyncedAt) : 'Pending'}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setExpandedDeviceId(isExpanded ? null : d.deviceId)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                          >
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            <span>{isExpanded ? 'Hide' : 'Diagnostics'}</span>
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[var(--bg-elevated)]/50">
                          <td colSpan={7} className="px-4 py-3">
                            {d.enrollment?.accessSyncError && (
                              <div className="mb-2 p-2 rounded bg-red-500/10 border border-red-500/25 text-[11px] text-[var(--danger)]">
                                {d.enrollment.accessSyncError}
                              </div>
                            )}
                            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
                              <div>
                                <dt className="text-[var(--text-muted)]">Mapping status</dt>
                                <dd className="font-mono text-[var(--text-primary)]">{d.mappingStatus || 'UNMAPPED'}</dd>
                              </div>
                              <div>
                                <dt className="text-[var(--text-muted)]">Device-confirmed access</dt>
                                <dd className="font-mono text-[var(--text-primary)]">
                                  {d.enrollment?.accessState || 'UNKNOWN'} ({d.enrollment?.accessSyncStatus || 'UNKNOWN'})
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[var(--text-muted)]">Consent status</dt>
                                <dd className="font-mono text-[var(--text-primary)]">{d.enrollment?.consentStatus || 'PENDING'}</dd>
                              </div>
                              <div>
                                <dt className="text-[var(--text-muted)]">Last verified</dt>
                                <dd className="text-[var(--text-primary)] tabular-nums">
                                  {d.enrollment?.lastVerifiedAt ? fmtDate(d.enrollment.lastVerifiedAt) : 'Not verified'}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[var(--text-muted)]">Latest command ID</dt>
                                <dd className="font-mono text-[var(--text-primary)]">{cmd?.commandId || '—'}</dd>
                              </div>
                              <div>
                                <dt className="text-[var(--text-muted)]">Command type / status</dt>
                                <dd className="font-mono text-[var(--text-primary)]">
                                  {cmd ? `${cmd.commandType} (${cmd.status})` : '—'}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[var(--text-muted)]">Retries</dt>
                                <dd className="font-mono text-[var(--text-primary)]">{cmd?.retryCount ?? 0}</dd>
                              </div>
                              <div>
                                <dt className="text-[var(--text-muted)]">Acknowledged at</dt>
                                <dd className="text-[var(--text-primary)] tabular-nums">
                                  {cmd?.acknowledgedAt ? fmtDateTime(cmd.acknowledgedAt) : '—'}
                                </dd>
                              </div>
                              {(cmd?.deviceResponse || cmd?.failureReason) && (
                                <div className="col-span-2 sm:col-span-4">
                                  <dt className="text-[var(--text-muted)]">Device response / error</dt>
                                  <dd className="font-mono text-[var(--text-primary)] break-all">
                                    {cmd.failureReason || cmd.deviceResponse}
                                  </dd>
                                </div>
                              )}
                            </dl>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />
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
  const [search, setSearch] = useState('');

  const loadActivity = useCallback(
    async (signal) => {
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
          throw new Error(sanitizeApiError(json.message, 'Unable to load activity history. Please try again.'));
        }
        if (!signal?.aborted) setEvents(json.events || []);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setEvents([]);
        setError(sanitizeApiError(err?.message, 'Unable to load activity history. Please try again.'));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [memberId, category, startDate, endDate]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadActivity(controller.signal);
    return () => controller.abort();
  }, [loadActivity]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return events;
    return events.filter((ev) => {
      const hay = `${humanizeEventTitle(ev.title, ev.type)} ${ev.detail || ''} ${ev.actor || ''} ${ev.category || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [events, search]);

  const hasFilters = category !== 'ALL' || Boolean(startDate) || Boolean(endDate) || Boolean(search.trim());

  return (
    <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search activity..."
            aria-label="Search activity history"
            className="w-full pl-8 pr-3 py-1.5 bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Filter by category"
          className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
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
          aria-label="From date"
          className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)]"
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          aria-label="To date"
          className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)]"
        />
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setCategory('ALL');
              setStartDate('');
              setEndDate('');
              setSearch('');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading activity timeline...</div>
      ) : error ? (
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--danger)]">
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
      ) : filteredEvents.length === 0 ? (
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">
          No recorded events match the selected filters.
        </div>
      ) : (
        <ol className="divide-y divide-[var(--border-secondary)]">
          {filteredEvents.map((ev) => (
            <li
              key={ev.id}
              className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs hover:bg-[var(--bg-elevated)]/40 transition-colors"
            >
              <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)] shrink-0">
                  {ev.category}
                </span>
                <span className="font-medium text-[var(--text-primary)]">
                  {humanizeEventTitle(ev.title, ev.type)}
                </span>
                {ev.detail && <span className="text-[var(--text-secondary)]">· {ev.detail}</span>}
                {ev.actor && <span className="text-[var(--text-muted)]">· by {ev.actor}</span>}
              </div>
              <time className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                {fmtDateTime(ev.timestamp)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
