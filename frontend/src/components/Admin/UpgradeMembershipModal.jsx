import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, ArrowUpCircle, CalendarClock, Zap, AlertTriangle, CheckCircle2 } from 'lucide-react';
import adminService from '../../services/adminService.js';

const fmtMoney = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export default function UpgradeMembershipModal({ membership, plans = [], onClose, onSuccess }) {
  const [targetPlanId, setTargetPlanId] = useState('');
  const [upgradeType, setUpgradeType] = useState('SCHEDULED');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [paymentOption, setPaymentOption] = useState('FULL');
  const [amountReceived, setAmountReceived] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [allowScheduleAfterUpcoming, setAllowScheduleAfterUpcoming] = useState(false);

  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [result, setResult] = useState(null);

  const eligiblePlans = useMemo(() => {
    const currentPlanId = String(membership?.planId?._id || membership?.planId || '');
    return plans.filter((p) => p.isActive !== false && !p.isArchived && String(p._id) !== currentPlanId);
  }, [plans, membership]);

  useEffect(() => {
    if (!targetPlanId || !membership?._id) {
      setQuote(null);
      setQuoteError('');
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    setQuoteError('');
    adminService
      .getUpgradeQuote(membership._id, {
        targetPlanId,
        upgradeType,
      })
      .then((res) => {
        if (cancelled) return;
        setQuote(res);
        setAmountReceived(String(res.pricing?.finalPayableAmount ?? 0));
      })
      .catch((err) => {
        if (cancelled) return;
        setQuote(null);
        setQuoteError(err.message || 'Unable to calculate upgrade quote.');
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [membership?._id, targetPlanId, upgradeType]);

  if (!membership) return null;

  const finalPayable = Number(quote?.pricing?.finalPayableAmount ?? 0);
  const paidNow =
    paymentOption === 'FULL'
      ? finalPayable
      : paymentOption === 'PAY_LATER'
      ? 0
      : Math.min(finalPayable, Math.max(0, Number(amountReceived) || 0));
  const remaining = Math.max(0, finalPayable - paidNow);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!targetPlanId) {
      setSubmitError('Please select a target membership plan.');
      return;
    }
    if (!reason.trim() || reason.trim().length < 3) {
      setSubmitError('Please provide a meaningful reason for this upgrade.');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const idempotencyKey = `upg:${membership._id}:${targetPlanId}:${upgradeType}:${Date.now()}`;
      const res = await adminService.executeMembershipUpgrade(
        membership._id,
        {
          targetPlanId,
          upgradeType,
          paymentMethod,
          paymentOption,
          amountReceived: paidNow,
          referenceNumber,
          reason: reason.trim(),
          notes: notes.trim(),
          allowScheduleAfterUpcoming,
        },
        idempotencyKey
      );
      setResult(res);
      if (onSuccess) onSuccess(res);
    } catch (err) {
      setSubmitError(err.message || 'Upgrade failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Upgrade Membership"
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ArrowUpCircle className="w-5 h-5 text-[#F03B2E]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Upgrade Membership</h2>
              <p className="text-xs text-slate-600">
                {membership.clientName || membership.memberName || 'Member'}
                {membership.clientId ? ` · ID: ${membership.clientId}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {result ? (
          <div className="p-6 space-y-4">
            <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <div className="text-sm font-semibold text-emerald-700">
                  {result.upgrade?.upgradeType === 'IMMEDIATE'
                    ? 'Immediate Upgrade Completed'
                    : 'Scheduled Upgrade Created'}
                </div>
                <p className="text-slate-700">
                  {result.upgrade?.previousPlanName} → <strong>{result.upgrade?.newPlanName}</strong>
                </p>
                <p className="text-slate-600">
                  Effective: {fmtDate(result.upgrade?.effectiveDate)} · Expiry: {fmtDate(result.upgrade?.newExpiryDate)}
                </p>
                <p className="text-slate-600">
                  Collected: {fmtMoney(result.upgrade?.amountCollected)} · Credit applied: {fmtMoney(result.upgrade?.creditApplied)}
                  {result.invoice?.invoiceNumber ? ` · Invoice: ${result.invoice.invoiceNumber}` : ''}
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-[#F03B2E] text-white text-xs font-medium cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Current Membership Summary */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="text-slate-500 block">Current plan</span>
                  <span className="font-medium text-slate-900">{membership.planName}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Status</span>
                  <span className="font-medium text-slate-900">{membership.status}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Current period</span>
                  <span className="text-slate-700">{fmtDate(membership.startDate)} – {fmtDate(membership.expiryDate)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Paid / Balance</span>
                  <span className="text-slate-700">
                    {fmtMoney(membership.paidAmount)} / {fmtMoney(membership.outstandingAmount)}
                  </span>
                </div>
              </div>

              {/* Select Target Plan */}
              <div>
                <label className="block text-slate-600 font-medium mb-1">Select new membership plan *</label>
                <select
                  value={targetPlanId}
                  onChange={(e) => setTargetPlanId(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-none focus:border-[#F03B2E]"
                >
                  <option value="">Choose an eligible plan...</option>
                  {eligiblePlans.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name} — {p.durationDays || 30} days — {fmtMoney(p.price)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Upgrade Type */}
              <div>
                <label className="block text-slate-600 font-medium mb-1.5">Upgrade type</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setUpgradeType('SCHEDULED')}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      upgradeType === 'SCHEDULED'
                        ? 'bg-[#F03B2E]/10 border-[#F03B2E] text-slate-900'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-medium text-slate-900">
                      <CalendarClock className="w-4 h-4 text-[#F03B2E]" />
                      After current membership expires
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Preserves all remaining days. Scheduled as Upcoming (default).
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpgradeType('IMMEDIATE')}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      upgradeType === 'IMMEDIATE'
                        ? 'bg-[#F03B2E]/10 border-[#F03B2E] text-slate-900'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-medium text-slate-900">
                      <Zap className="w-4 h-4 text-amber-600" />
                      Upgrade immediately
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Starts today and applies eligible prorated unused paid credit.
                    </p>
                  </button>
                </div>
              </div>

              {/* Quote Error */}
              {quoteError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{quoteError}</span>
                </div>
              )}

              {/* Timeline & Payment Summary */}
              {quoteLoading && <div className="text-slate-600">Calculating server quote...</div>}
              {quote && !quoteLoading && (
                <>
                  {quote.existingUpcoming?.length > 0 && upgradeType === 'SCHEDULED' && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 space-y-1.5">
                      <div className="font-medium">
                        Existing upcoming membership: {quote.existingUpcoming[0].planName} ({fmtDate(quote.existingUpcoming[0].startDate)} – {fmtDate(quote.existingUpcoming[0].expiryDate)})
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowScheduleAfterUpcoming}
                          onChange={(e) => setAllowScheduleAfterUpcoming(e.target.checked)}
                        />
                        Schedule this upgrade after the existing upcoming membership
                      </label>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-medium text-slate-700 mb-1">Timeline</div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Remaining days</span>
                        <span className="text-slate-900">{quote.timeline.remainingDays} days</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">New start date</span>
                        <span className="text-slate-900">{fmtDate(quote.timeline.effectiveStartDate)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">New expiry date</span>
                        <span className="text-slate-900">{fmtDate(quote.timeline.newExpiryDate)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Expected status</span>
                        <span className="text-emerald-600 font-medium">{quote.timeline.expectedStatus}</span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-medium text-slate-700 mb-1">Payment summary</div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">New plan price</span>
                        <span className="text-slate-900">{fmtMoney(quote.pricing.newPlanPrice)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Eligible credit</span>
                        <span className="text-emerald-600">−{fmtMoney(quote.pricing.creditApplied)}</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
                        <span className="text-slate-900">Amount payable</span>
                        <span className="text-slate-900">{fmtMoney(quote.pricing.finalPayableAmount)}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 pt-0.5">{quote.pricing.creditNote}</div>
                    </div>
                  </div>
                </>
              )}

              {/* Payment Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">Payment option</label>
                  <select
                    value={paymentOption}
                    onChange={(e) => setPaymentOption(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                  >
                    <option value="FULL">Full Payment</option>
                    <option value="PARTIAL">Partial Payment</option>
                    <option value="PAY_LATER">Pay Later</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Payment method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </select>
                </div>
                {paymentOption === 'PARTIAL' ? (
                  <div>
                    <label className="block text-slate-600 mb-1">Amount received (₹)</label>
                    <input
                      type="number"
                      min="0"
                      max={finalPayable}
                      value={amountReceived}
                      onChange={(e) => setAmountReceived(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-slate-600 mb-1">Reference # (Optional)</label>
                    <input
                      type="text"
                      value={referenceNumber}
                      onChange={(e) => setReferenceNumber(e.target.value)}
                      placeholder="UPI Ref / Receipt"
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                    />
                  </div>
                )}
              </div>

              {paymentOption === 'PARTIAL' && quote && (
                <div className="text-[11px] text-amber-700">
                  Remaining balance after this payment: <strong>{fmtMoney(remaining)}</strong>
                </div>
              )}

              {/* Mandatory Reason */}
              <div>
                <label className="block text-slate-600 font-medium mb-1">Reason for upgrade *</label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Member requested cardio access"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-[#F03B2E]"
                />
              </div>

              <div>
                <label className="block text-slate-600 mb-1">Internal notes (Optional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                />
              </div>

              {submitError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !quote || quoteLoading || Boolean(quoteError)}
                className="px-4 py-2 rounded-lg bg-[#F03B2E] hover:bg-[#DC2626] text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
              >
                {submitting
                  ? 'Processing...'
                  : paymentMethod === 'CASH' && paymentOption !== 'PAY_LATER' && paidNow > 0
                  ? 'Confirm Cash Received & Upgrade'
                  : 'Confirm Membership Upgrade'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
