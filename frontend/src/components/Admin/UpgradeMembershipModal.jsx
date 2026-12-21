import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ArrowUpCircle,
  CalendarClock,
  Zap,
  AlertTriangle,
  CheckCircle2,
  Search,
  ChevronLeft,
  ChevronRight,
  Banknote,
  Smartphone,
  CreditCard,
  Building2,
  ShieldCheck,
  Check,
} from 'lucide-react';
import adminService from '../../services/adminService.js';

const fmtMoney = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
const fmtDate = (d) =>
  d
    ? new Date(d).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';

const getDateStrIST = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(date));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};

const STEPS = [
  { id: 1, label: 'Plan & Schedule' },
  { id: 2, label: 'Payment' },
  { id: 3, label: 'Review & Confirm' },
];

const PAYMENT_METHODS = [
  { key: 'CASH', label: 'Cash', desc: 'Instant desk confirmation', icon: Banknote },
  { key: 'UPI', label: 'UPI', desc: 'Manual UPI receipt recording', icon: Smartphone },
  { key: 'CARD', label: 'Card', desc: 'POS terminal receipt', icon: CreditCard },
  { key: 'BANK_TRANSFER', label: 'Bank Transfer', desc: 'NEFT / IMPS / RTGS', icon: Building2 },
];

export default function UpgradeMembershipModal({ membership, plans = [], onClose, onSuccess }) {
  // Resolve real member info from populated or flat fields
  const initialMemberName =
    membership?.clientProfileId?.name ||
    membership?.userId?.name ||
    membership?.clientName ||
    membership?.memberName ||
    membership?.member?.name ||
    'Member';
  const initialMemberCode =
    membership?.clientProfileId?.clientId ||
    membership?.clientId ||
    membership?.member?.clientId ||
    '';
  const initialBranchName =
    membership?.branchId?.name ||
    membership?.branchId?.city ||
    membership?.branch?.name ||
    membership?.branchName ||
    '';

  const todayStr = getDateStrIST();
  const expiryStr = membership?.expiryDate ? getDateStrIST(membership.expiryDate) : todayStr;
  const isExpired = membership?.status === 'EXPIRED' || expiryStr < todayStr;
  const isFrozen = membership?.status === 'FROZEN' || membership?.status === 'PAUSED';
  const isIneligible = ['CANCELLED', 'UPGRADED'].includes(membership?.status);

  const [step, setStep] = useState(1);
  const [planQuery, setPlanQuery] = useState('');
  const [targetPlanId, setTargetPlanId] = useState('');
  const [upgradeType, setUpgradeType] = useState(isExpired ? 'IMMEDIATE' : 'SCHEDULED');

  const [paymentOption, setPaymentOption] = useState('FULL');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [amountReceived, setAmountReceived] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [receiptConfirmed, setReceiptConfirmed] = useState(false);

  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [allowScheduleAfterUpcoming, setAllowScheduleAfterUpcoming] = useState(false);

  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [stepError, setStepError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, submitting]);

  const currentPlanId = String(membership?.planId?._id || membership?.planId || '');
  const eligiblePlans = useMemo(() => {
    const q = planQuery.trim().toLowerCase();
    return plans.filter((p) => {
      if (p.isActive === false || p.isArchived) return false;
      if (String(p._id) === currentPlanId) return false;
      if (!q) return true;
      return String(p.name || '').toLowerCase().includes(q) || String(p.category || '').toLowerCase().includes(q);
    });
  }, [plans, currentPlanId, planQuery]);

  const selectedPlan = useMemo(
    () => plans.find((p) => String(p._id) === String(targetPlanId)) || null,
    [plans, targetPlanId]
  );

  // Reset receipt confirmation whenever payment method or amount changes
  useEffect(() => {
    setReceiptConfirmed(false);
  }, [paymentMethod, paymentOption, targetPlanId, upgradeType]);

  // Fetch authoritative backend quote whenever plan or upgrade type changes
  useEffect(() => {
    if (!targetPlanId || !membership?._id || isIneligible) {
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
  }, [membership?._id, targetPlanId, upgradeType, isIneligible]);

  if (!membership) return null;

  const memberName = quote?.member?.name || initialMemberName;
  const memberCode = quote?.member?.clientId || initialMemberCode;
  const branchName = quote?.member?.branchName || initialBranchName;

  const finalPayable = Number(quote?.pricing?.finalPayableAmount ?? 0);
  const isZeroPayable = Boolean(quote) && finalPayable === 0;
  const paidNow = isZeroPayable
    ? 0
    : paymentOption === 'FULL'
    ? finalPayable
    : paymentOption === 'PAY_LATER'
    ? 0
    : Math.min(finalPayable, Math.max(0, Number(amountReceived) || 0));
  const remainingBalance = Math.max(0, Math.round((finalPayable - paidNow) * 100) / 100);

  const hasUpcomingConflict = Boolean(
    quote?.existingUpcoming?.length > 0 && upgradeType === 'SCHEDULED' && !allowScheduleAfterUpcoming
  );

  const validateStep1 = () => {
    if (isIneligible) return 'Cancelled or already upgraded memberships cannot be upgraded.';
    if (!targetPlanId) return 'Select a new membership plan to continue.';
    if (quoteLoading) return 'Please wait for the pricing quote to finish loading.';
    if (quoteError || !quote) return quoteError || 'A valid server quote is required before continuing.';
    if (hasUpcomingConflict) return 'Please confirm scheduling after the existing upcoming membership.';
    return '';
  };

  const validateStep2 = () => {
    if (isZeroPayable || paymentOption === 'PAY_LATER') return '';
    if (paymentOption === 'PARTIAL' && (paidNow <= 0 || paidNow >= finalPayable)) {
      return `Partial payment must be between ₹1 and ${fmtMoney(finalPayable - 1)}.`;
    }
    if (paymentMethod !== 'CASH' && !referenceNumber.trim()) {
      return `Enter the ${paymentMethod.replace('_', ' ')} transaction reference number.`;
    }
    if (!receiptConfirmed) {
      return paymentMethod === 'CASH'
        ? `Confirm that you have physically received ${fmtMoney(paidNow)} in cash.`
        : `Confirm that the ${paymentMethod.replace('_', ' ')} payment of ${fmtMoney(paidNow)} has been received.`;
    }
    return '';
  };

  const handleNext = () => {
    const err = step === 1 ? validateStep1() : step === 2 ? validateStep2() : '';
    if (err) {
      setStepError(err);
      return;
    }
    setStepError('');
    setStep((s) => Math.min(3, s + 1));
  };

  const handleBack = () => {
    setStepError('');
    setSubmitError('');
    setStep((s) => Math.max(1, s - 1));
  };

  const getConfirmButtonLabel = () => {
    if (submitting) return 'Processing upgrade...';
    if (isZeroPayable) {
      return upgradeType === 'IMMEDIATE' ? 'Confirm Immediate Upgrade' : 'Confirm Scheduled Upgrade';
    }
    if (paymentOption === 'PAY_LATER') return 'Confirm Upgrade — Pay Later';
    if (paymentMethod === 'CASH') return 'Confirm Cash Payment & Upgrade';
    if (paymentMethod === 'UPI') return 'Confirm UPI Payment & Upgrade';
    if (paymentMethod === 'CARD') return 'Confirm Card Payment & Upgrade';
    if (paymentMethod === 'BANK_TRANSFER') return 'Confirm Bank Transfer & Upgrade';
    return 'Confirm Membership Upgrade';
  };

  const handleConfirm = async () => {
    if (!reason.trim() || reason.trim().length < 3) {
      setSubmitError('Please provide a meaningful reason for this upgrade (minimum 3 characters).');
      return;
    }
    const s1 = validateStep1();
    if (s1) {
      setStep(1);
      setStepError(s1);
      return;
    }
    const s2 = validateStep2();
    if (s2) {
      setStep(2);
      setStepError(s2);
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
          paymentMethod: isZeroPayable ? 'CREDIT_ADJUSTMENT' : paymentOption === 'PAY_LATER' ? 'NONE' : paymentMethod,
          paymentOption: isZeroPayable ? 'FULL' : paymentOption,
          amountReceived: paidNow,
          referenceNumber: paymentMethod === 'CASH' || paymentOption === 'PAY_LATER' ? '' : referenceNumber.trim(),
          reason: reason.trim(),
          notes: notes.trim(),
          allowScheduleAfterUpcoming,
        },
        idempotencyKey
      );
      setResult(res);
      if (onSuccess) onSuccess(res);
    } catch (err) {
      setSubmitError(err.message || 'Upgrade failed. No changes were applied.');
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadgeClass = (st) => {
    const s = String(st || '').toUpperCase();
    if (s === 'ACTIVE' || s === 'PAID' || s === 'COMPLETED') return 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30';
    if (s === 'EXPIRED' || s === 'CANCELLED') return 'bg-red-500/10 text-red-700 border-red-500/30';
    if (s === 'UPCOMING' || s === 'SCHEDULED' || s === 'FROZEN') return 'bg-amber-500/10 text-amber-700 border-amber-500/30';
    return 'bg-slate-100 text-slate-700 border-slate-200';
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60"
      onClick={() => !submitting && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Upgrade Membership"
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#F03B2E]/10 border border-[#F03B2E]/20 flex items-center justify-center shrink-0">
              <ArrowUpCircle className="w-4 h-4 text-[#F03B2E]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 truncate">Upgrade Membership</h2>
              <p className="text-xs text-slate-600 truncate">
                {memberName}
                {memberCode ? ` · ID: ${memberCode}` : ''}
                {branchName ? ` · ${branchName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close upgrade wizard"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Progress Indicator */}
        {!result && (
          <div className="px-5 py-3 border-b border-slate-200 bg-white flex items-center gap-2 sm:gap-4 shrink-0 overflow-x-auto">
            {STEPS.map((st, idx) => {
              const isCurrent = step === st.id;
              const isDone = step > st.id;
              return (
                <React.Fragment key={st.id}>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`w-6 h-6 rounded-full text-[11px] font-semibold flex items-center justify-center border transition-colors ${
                        isDone
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : isCurrent
                          ? 'bg-[#F03B2E] text-white border-[#F03B2E]'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}
                    >
                      {isDone ? <Check className="w-3.5 h-3.5" /> : st.id}
                    </span>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        isCurrent ? 'text-slate-900' : isDone ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {st.label}
                    </span>
                  </div>
                  {idx < STEPS.length - 1 && <div className="flex-1 h-px bg-slate-200 min-w-[16px]" />}
                </React.Fragment>
              );
            })}
          </div>
        )}

        {/* Completion Screen */}
        {result ? (
          <div className="p-6 space-y-5 overflow-y-auto flex-1">
            <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <div className="text-sm font-semibold text-emerald-800">
                  {result.upgrade?.upgradeType === 'IMMEDIATE'
                    ? 'Membership Upgrade Completed'
                    : 'Scheduled Upgrade Created'}
                </div>
                <p className="text-slate-700">
                  {result.upgrade?.previousPlanName} → <strong>{result.upgrade?.newPlanName}</strong> for{' '}
                  <strong>{result.upgrade?.memberName || memberName}</strong>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs border border-slate-200 rounded-lg p-4 bg-slate-50">
              <div>
                <span className="text-slate-500 block">Effective date</span>
                <span className="font-medium text-slate-900">{fmtDate(result.upgrade?.effectiveDate)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">New expiry date</span>
                <span className="font-medium text-slate-900">{fmtDate(result.upgrade?.newExpiryDate)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Payment status</span>
                <span className={`inline-flex mt-0.5 px-2 py-0.5 rounded border text-[11px] font-medium ${statusBadgeClass(result.upgrade?.paymentStatus)}`}>
                  {result.upgrade?.paymentStatus}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Credit applied</span>
                <span className="font-medium text-emerald-700">{fmtMoney(result.upgrade?.creditApplied)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Amount collected</span>
                <span className="font-semibold text-slate-900">{fmtMoney(result.upgrade?.amountCollected)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Outstanding balance</span>
                <span className="font-medium text-slate-900">{fmtMoney(result.upgrade?.outstandingAmount)}</span>
              </div>
              {result.invoice?.invoiceNumber && (
                <div className="col-span-2 sm:col-span-3 pt-2 border-t border-slate-200 text-slate-600">
                  Invoice: <strong className="text-slate-900">{result.invoice.invoiceNumber}</strong>
                  {result.payment?.receiptNumber ? ` · Receipt: ${result.payment.receiptNumber}` : ''}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-[#F03B2E] hover:bg-[#DC2626] text-white text-xs font-medium cursor-pointer"
              >
                Return to Memberships
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Step 1 — Plan & Schedule */}
              {step === 1 && (
                <>
                  {/* Current Membership Summary */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Current membership
                      </span>
                      <span className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-medium ${statusBadgeClass(membership.status)}`}>
                        {membership.status}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <span className="text-slate-500 block">Plan</span>
                        <span className="font-medium text-slate-900">{membership.planName}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Period</span>
                        <span className="text-slate-700">
                          {fmtDate(membership.startDate)} – {fmtDate(membership.expiryDate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Paid amount</span>
                        <span className="font-medium text-slate-900">{fmtMoney(membership.paidAmount)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Outstanding dues</span>
                        <span className="font-medium text-slate-900">{fmtMoney(membership.outstandingAmount)}</span>
                      </div>
                    </div>
                  </div>

                  {isIneligible && (
                    <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-700 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        This membership is <strong>{membership.status}</strong> and cannot be upgraded. Use Create or Renew Membership instead.
                      </span>
                    </div>
                  )}

                  {isExpired && !isIneligible && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        This membership has expired. Scheduled Upgrade is disabled and no unused credit applies. The new plan will start today.
                      </span>
                    </div>
                  )}

                  {/* Searchable Plan Selector */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-medium text-slate-700">Select new membership plan *</label>
                      <div className="relative w-48 sm:w-56">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={planQuery}
                          onChange={(e) => setPlanQuery(e.target.value)}
                          placeholder="Search plans..."
                          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#F03B2E]"
                        />
                      </div>
                    </div>
                    <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-48 overflow-y-auto bg-white">
                      {eligiblePlans.length === 0 ? (
                        <div className="p-4 text-center text-slate-500">No eligible plans match your search.</div>
                      ) : (
                        eligiblePlans.map((p) => {
                          const active = String(targetPlanId) === String(p._id);
                          return (
                            <button
                              key={p._id}
                              type="button"
                              onClick={() => {
                                setTargetPlanId(String(p._id));
                                setStepError('');
                              }}
                              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                                active ? 'bg-[#F03B2E]/5' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-900 flex items-center gap-2">
                                  <span>{p.name}</span>
                                  {active && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F03B2E] text-white font-medium">
                                      Selected
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {p.durationDays || 30} days
                                  {p.category ? ` · ${p.category}` : ''}
                                </div>
                              </div>
                              <div className="font-semibold text-slate-900 tabular-nums shrink-0">
                                {fmtMoney(p.price)}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Upgrade Type Selection */}
                  <div className="space-y-2">
                    <label className="font-medium text-slate-700 block">Upgrade type</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={isExpired || isIneligible}
                        onClick={() => {
                          setUpgradeType('SCHEDULED');
                          setStepError('');
                        }}
                        className={`p-3 rounded-lg border text-left transition-colors ${
                          isExpired || isIneligible
                            ? 'opacity-50 cursor-not-allowed bg-slate-50 border-slate-200'
                            : upgradeType === 'SCHEDULED'
                            ? 'bg-[#F03B2E]/5 border-[#F03B2E] cursor-pointer'
                            : 'bg-white border-slate-200 hover:border-slate-300 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-medium text-slate-900">
                          <CalendarClock className="w-4 h-4 text-[#F03B2E]" />
                          Scheduled upgrade
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {isExpired
                            ? 'Unavailable for expired memberships.'
                            : 'Starts after current membership expires. No credit applied.'}
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={isFrozen || isIneligible}
                        onClick={() => {
                          setUpgradeType('IMMEDIATE');
                          setStepError('');
                        }}
                        className={`p-3 rounded-lg border text-left transition-colors ${
                          isFrozen || isIneligible
                            ? 'opacity-50 cursor-not-allowed bg-slate-50 border-slate-200'
                            : upgradeType === 'IMMEDIATE'
                            ? 'bg-[#F03B2E]/5 border-[#F03B2E] cursor-pointer'
                            : 'bg-white border-slate-200 hover:border-slate-300 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-medium text-slate-900">
                          <Zap className="w-4 h-4 text-amber-600" />
                          {isExpired ? 'Immediate plan switch' : 'Immediate upgrade'}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {isFrozen
                            ? 'Resume frozen membership before immediate upgrade.'
                            : isExpired
                            ? 'Starts today with ₹0 unused credit.'
                            : 'Starts today and applies eligible prorated paid credit.'}
                        </p>
                      </button>
                    </div>
                  </div>

                  {/* Quote Error / Loading / Timeline */}
                  {quoteLoading && (
                    <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
                      Calculating authoritative server quote...
                    </div>
                  )}
                  {quoteError && (
                    <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-700 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{quoteError}</span>
                    </div>
                  )}
                  {quote && !quoteLoading && (
                    <div className="space-y-3">
                      {quote.existingUpcoming?.length > 0 && upgradeType === 'SCHEDULED' && (
                        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 space-y-1.5">
                          <div className="font-medium">
                            Existing upcoming membership: {quote.existingUpcoming[0].planName} (
                            {fmtDate(quote.existingUpcoming[0].startDate)} – {fmtDate(quote.existingUpcoming[0].expiryDate)})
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

                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <span className="text-slate-500 block">Remaining days</span>
                          <span className="font-medium text-slate-900">{quote.timeline.remainingDays} days</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">New start date</span>
                          <span className="font-medium text-slate-900">{fmtDate(quote.timeline.effectiveStartDate)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">New expiry date</span>
                          <span className="font-medium text-slate-900">{fmtDate(quote.timeline.newExpiryDate)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Expected status</span>
                          <span className={`inline-flex mt-0.5 px-2 py-0.5 rounded border text-[11px] font-medium ${statusBadgeClass(quote.timeline.expectedStatus)}`}>
                            {quote.timeline.expectedStatus}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Step 2 — Payment */}
              {step === 2 && quote && (
                <>
                  {/* Financial Summary */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                      Upgrade pricing breakdown
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">New plan price ({quote.targetPlan.name})</span>
                      <span className="text-slate-900 tabular-nums">{fmtMoney(quote.pricing.newPlanPrice)}</span>
                    </div>
                    {quote.pricing.discountAmount > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Discount</span>
                        <span className="text-emerald-700 tabular-nums">−{fmtMoney(quote.pricing.discountAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-600">Eligible unused credit</span>
                      <span className="text-emerald-700 tabular-nums">−{fmtMoney(quote.pricing.creditApplied)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-semibold">
                      <span className="text-slate-900">Upgrade amount payable</span>
                      <span className="text-slate-900 tabular-nums">{fmtMoney(finalPayable)}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">{quote.pricing.creditNote}</div>
                    {quote.pricing.outstandingBalance > 0 && (
                      <div className="pt-2 border-t border-slate-200 flex justify-between text-[11px] text-amber-700">
                        <span>Existing outstanding dues (separate from upgrade)</span>
                        <span className="font-semibold tabular-nums">{fmtMoney(quote.pricing.outstandingBalance)}</span>
                      </div>
                    )}
                  </div>

                  {isZeroPayable ? (
                    <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 flex items-start gap-2.5">
                      <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">No additional payment required</div>
                        <p className="mt-0.5 text-xs">
                          Eligible membership credit fully covers the new plan price. No cash or UPI payment record will be created.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Payment Option */}
                      <div>
                        <label className="block font-medium text-slate-700 mb-1.5">Payment option</label>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { key: 'FULL', label: 'Full Payment', desc: fmtMoney(finalPayable) },
                            { key: 'PARTIAL', label: 'Partial Payment', desc: 'Collect part now' },
                            { key: 'PAY_LATER', label: 'Pay Later', desc: 'No payment now' },
                          ].map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => {
                                setPaymentOption(opt.key);
                                setStepError('');
                                if (opt.key === 'FULL') setAmountReceived(String(finalPayable));
                                if (opt.key === 'PAY_LATER') setAmountReceived('0');
                              }}
                              className={`p-2.5 rounded-lg border text-left cursor-pointer transition-colors ${
                                paymentOption === opt.key
                                  ? 'bg-[#F03B2E]/5 border-[#F03B2E]'
                                  : 'bg-white border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div className="font-medium text-slate-900">{opt.label}</div>
                              <div className="text-[11px] text-slate-500">{opt.desc}</div>
                            </button>
                          ))}
                        </div>
                      </div>

                      {paymentOption === 'PAY_LATER' ? (
                        <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800">
                          No payment will be recorded now. Remaining balance will be <strong>{fmtMoney(finalPayable)}</strong> and the new membership will remain <strong>PENDING_PAYMENT</strong> until settled.
                        </div>
                      ) : (
                        <>
                          {paymentOption === 'PARTIAL' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block font-medium text-slate-700 mb-1">Amount received (₹) *</label>
                                <input
                                  type="number"
                                  min="1"
                                  max={finalPayable - 1}
                                  value={amountReceived}
                                  onChange={(e) => setAmountReceived(e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-mono"
                                />
                              </div>
                              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-center">
                                <span className="text-[11px] text-slate-500">Remaining balance</span>
                                <span className="font-semibold text-amber-700 tabular-nums">{fmtMoney(remainingBalance)}</span>
                              </div>
                            </div>
                          )}

                          {/* Dynamic Payment Method Selector */}
                          <div>
                            <label className="block font-medium text-slate-700 mb-1.5">Payment method</label>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {PAYMENT_METHODS.map((pm) => {
                                const Icon = pm.icon;
                                const active = paymentMethod === pm.key;
                                return (
                                  <button
                                    key={pm.key}
                                    type="button"
                                    onClick={() => {
                                      setPaymentMethod(pm.key);
                                      setReferenceNumber('');
                                      setStepError('');
                                    }}
                                    className={`p-2.5 rounded-lg border text-left cursor-pointer transition-colors ${
                                      active
                                        ? 'bg-[#F03B2E]/5 border-[#F03B2E]'
                                        : 'bg-white border-slate-200 hover:border-slate-300'
                                    }`}
                                  >
                                    <Icon className={`w-4 h-4 mb-1 ${active ? 'text-[#F03B2E]' : 'text-slate-500'}`} />
                                    <div className="font-medium text-slate-900">{pm.label}</div>
                                    <div className="text-[10px] text-slate-500">{pm.desc}</div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Method-specific details */}
                          {paymentMethod !== 'CASH' && (
                            <div>
                              <label className="block font-medium text-slate-700 mb-1">
                                {paymentMethod.replace('_', ' ')} transaction reference *
                              </label>
                              <input
                                type="text"
                                value={referenceNumber}
                                onChange={(e) => setReferenceNumber(e.target.value)}
                                placeholder="Enter actual transaction / UTR reference"
                                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-mono"
                              />
                              <p className="text-[11px] text-slate-500 mt-1">
                                Recorded as a manually verified {paymentMethod.replace('_', ' ')} receipt (not gateway auto-verified).
                              </p>
                            </div>
                          )}

                          {/* Explicit Receipt Confirmation */}
                          <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={receiptConfirmed}
                              onChange={(e) => {
                                setReceiptConfirmed(e.target.checked);
                                setStepError('');
                              }}
                              className="mt-0.5"
                            />
                            <span className="text-slate-700 leading-relaxed">
                              {paymentMethod === 'CASH' ? (
                                <>
                                  I confirm that I have physically received <strong>{fmtMoney(paidNow)}</strong> in cash from the member. Payment will be confirmed immediately with an invoice and receipt.
                                </>
                              ) : (
                                <>
                                  I confirm that the <strong>{paymentMethod.replace('_', ' ')}</strong> payment of <strong>{fmtMoney(paidNow)}</strong> has been received and verified.
                                </>
                              )}
                            </span>
                          </label>
                        </>
                      )}
                    </>
                  )}
                </>
              )}

              {/* Step 3 — Review & Confirm */}
              {step === 3 && quote && (
                <>
                  {upgradeType === 'IMMEDIATE' && !isExpired && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Finalizing this immediate upgrade will supersede the current <strong>{membership.planName}</strong> membership and mark it as <strong>UPGRADED</strong>. Historical records remain preserved.
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Membership transition
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Previous plan</span>
                        <span className="text-slate-900 font-medium">{membership.planName}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">New plan</span>
                        <span className="text-slate-900 font-semibold">{selectedPlan?.name || quote.targetPlan.name}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Upgrade type</span>
                        <span className="text-slate-900">{upgradeType}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Start date</span>
                        <span className="text-slate-900">{fmtDate(quote.timeline.effectiveStartDate)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Expiry date</span>
                        <span className="text-slate-900">{fmtDate(quote.timeline.newExpiryDate)}</span>
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Payment summary
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Plan price</span>
                        <span className="text-slate-900">{fmtMoney(quote.pricing.newPlanPrice)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Credit applied</span>
                        <span className="text-emerald-700">−{fmtMoney(quote.pricing.creditApplied)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Payment method</span>
                        <span className="text-slate-900">
                          {isZeroPayable ? 'Credit Adjustment' : paymentOption === 'PAY_LATER' ? 'Pay Later' : paymentMethod}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Collected now</span>
                        <span className="text-slate-900 font-semibold">{fmtMoney(paidNow)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Remaining balance</span>
                        <span className="text-slate-900">{fmtMoney(remainingBalance)}</span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Reason for upgrade *</label>
                    <input
                      type="text"
                      required
                      value={reason}
                      onChange={(e) => {
                        setReason(e.target.value);
                        setSubmitError('');
                      }}
                      placeholder="e.g. Member upgraded to include cardio access"
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-[#F03B2E]"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Internal notes (Optional)</label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                    />
                  </div>
                </>
              )}

              {/* Validation / Submit Errors */}
              {(stepError || submitError) && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{submitError || stepError}</span>
                </div>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={step === 1 ? onClose : handleBack}
                disabled={submitting}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium cursor-pointer"
              >
                {step > 1 && <ChevronLeft className="w-3.5 h-3.5" />}
                {step === 1 ? 'Cancel' : 'Back'}
              </button>

              {step < 3 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  disabled={step === 1 && (isIneligible || !targetPlanId || quoteLoading || Boolean(quoteError))}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-[#F03B2E] hover:bg-[#DC2626] text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-[#F03B2E] hover:bg-[#DC2626] text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
                >
                  {getConfirmButtonLabel()}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
