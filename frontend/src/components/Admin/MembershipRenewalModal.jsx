import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, AlertTriangle, CheckCircle2, ShieldAlert, Printer, Download, FileText, User } from 'lucide-react';
import adminService from '../../services/adminService.js';
import authService from '../../services/auth.js';
import { buildPaymentReceiptHtml, printDocumentHtml } from '../../services/printService.js';

function formatCurrency(amount, symbol = '₹') {
  const num = Number(amount || 0);
  return `${symbol}${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDisplayDate(dateInput) {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getStatusBadgeClass(state) {
  switch (state) {
    case 'ACTIVE':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'EXPIRING_SOON':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'UPCOMING':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'SUSPENDED':
    case 'EXPIRED':
    case 'CANCELLED':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'FROZEN':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    default:
      return 'bg-gray-100 text-gray-700 border-gray-200';
  }
}

function getBiometricBadgeClass(status) {
  switch (status) {
    case 'ACCESS_UNCHANGED_ELIGIBLE':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'SYNC_IN_PROGRESS':
    case 'SYNC_PENDING':
    case 'SCHEDULED_FUTURE_START':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'SYNC_QUEUED_DEVICE_OFFLINE':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'SUSPENDED_RESTRICTED':
    case 'SYNC_FAILED':
      return 'bg-red-50 text-red-700 border-red-200';
    default:
      return 'bg-gray-100 text-gray-700 border-gray-200';
  }
}

export default function MembershipRenewalModal({
  isOpen,
  onClose,
  clientProfileId = null,
  userId = null,
  membershipId = null,
  onSuccess = null,
  onNavigate = null,
}) {
  const modalRef = useRef(null);
  const previousFocusRef = useRef(null);
  const idempotencyKeyRef = useRef(null);

  const [loadingContext, setLoadingContext] = useState(false);
  const [contextError, setContextError] = useState('');
  const [context, setContext] = useState(null);

  // Form state
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [startDateStr, setStartDateStr] = useState('');
  const [discountType, setDiscountType] = useState('NONE');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [paymentOption, setPaymentOption] = useState('PAID_IN_FULL');
  const [amountReceived, setAmountReceived] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [paymentDateStr, setPaymentDateStr] = useState('');
  const [transactionReference, setTransactionReference] = useState('');
  const [allowAccessWithBalance, setAllowAccessWithBalance] = useState(false);
  const [notes, setNotes] = useState('');

  // Preview & submission state
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [successResult, setSuccessResult] = useState(null);

  // Focus trap & restore
  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement;
    idempotencyKeyRef.current = `renew-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
        return;
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, submitting, onClose]);

  // Load authoritative renewal context
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoadingContext(true);
    setContextError('');
    setSuccessResult(null);
    setSubmitError('');
    setPreviewError('');
    setDiscountType('NONE');
    setDiscountValue('');
    setDiscountReason('');
    setPaymentOption('PAID_IN_FULL');
    setAmountReceived('');
    setTransactionReference('');
    setAllowAccessWithBalance(false);
    setNotes('');

    adminService
      .getMembershipRenewalContext({ clientProfileId, userId, membershipId })
      .then((res) => {
        if (!active) return;
        setContext(res);
        const currentPlan = res.eligiblePlans?.find((p) => p.isCurrentPlan) || res.eligiblePlans?.[0] || null;
        setSelectedPlanId(currentPlan ? currentPlan._id : '');
        setStartDateStr(res.defaultStartDateStr || res.todayDateStr || '');
        setPaymentDateStr(res.todayDateStr || '');
        setPaymentMethod(res.paymentMethods?.[0]?.code || 'CASH');
      })
      .catch((err) => {
        if (!active) return;
        setContextError(err.message || 'Failed to load membership renewal details.');
      })
      .finally(() => {
        if (active) setLoadingContext(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, clientProfileId, userId, membershipId]);

  const selectedPlan = useMemo(
    () => context?.eligiblePlans?.find((p) => String(p._id) === String(selectedPlanId)) || null,
    [context, selectedPlanId]
  );

  // Sync authoritative backend preview whenever form inputs change
  useEffect(() => {
    if (!isOpen || !context || !selectedPlanId || !startDateStr || successResult) return;

    const timer = setTimeout(() => {
      setPreviewLoading(true);
      setPreviewError('');
      const payload = {
        clientProfileId: context.member.clientProfileId,
        userId: context.member.userId,
        membershipId,
        planId: selectedPlanId,
        startDateStr,
        discountType,
        discountValue: Number(discountValue || 0),
        discountReason: discountReason || (Number(discountValue || 0) > 0 ? 'Pending reason' : ''),
        paymentOption,
        amountReceived:
          paymentOption === 'PAID_IN_FULL'
            ? undefined
            : paymentOption === 'UNPAID'
            ? 0
            : Number(amountReceived || 0),
        paymentMethod,
        paymentDateStr,
        transactionReference,
        allowAccessWithBalance,
        notes,
      };

      adminService
        .previewMembershipRenewal(payload)
        .then((res) => {
          setPreview(res.preview);
          if (paymentOption === 'PAID_IN_FULL' && res.preview) {
            setAmountReceived(String(res.preview.totalPayable));
          }
        })
        .catch((err) => {
          setPreviewError(err.message || 'Invalid renewal configuration.');
        })
        .finally(() => {
          setPreviewLoading(false);
        });
    }, 150);

    return () => clearTimeout(timer);
  }, [
    isOpen,
    context,
    selectedPlanId,
    startDateStr,
    discountType,
    discountValue,
    discountReason,
    paymentOption,
    amountReceived,
    paymentMethod,
    paymentDateStr,
    transactionReference,
    allowAccessWithBalance,
    notes,
    membershipId,
    successResult,
  ]);

  if (!isOpen) return null;

  const currencySymbol = context?.currency?.symbol || '₹';

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (submitting || !context) return;

    if (!selectedPlanId) {
      setSubmitError('Please select an eligible membership plan.');
      return;
    }
    if (Number(discountValue || 0) > 0 && discountType !== 'NONE' && !discountReason.trim()) {
      setSubmitError('Please enter a discount reason.');
      return;
    }

    setSubmitting(true);
    setSubmitError('');

    try {
      const result = await adminService.renewClientMembership(
        {
          clientProfileId: context.member.clientProfileId,
          userId: context.member.userId,
          membershipId,
          planId: selectedPlanId,
          startDateStr,
          discountType,
          discountValue: Number(discountValue || 0),
          discountReason: discountReason.trim(),
          paymentOption,
          amountReceived:
            paymentOption === 'PAID_IN_FULL'
              ? preview?.totalPayable
              : paymentOption === 'UNPAID'
              ? 0
              : Number(amountReceived || 0),
          paymentMethod,
          paymentDateStr,
          transactionReference: transactionReference.trim(),
          allowAccessWithBalance,
          notes: notes.trim(),
        },
        idempotencyKeyRef.current
      );

      setSuccessResult(result);
      if (typeof onSuccess === 'function') {
        onSuccess(result);
      }
    } catch (err) {
      setSubmitError(err.message || 'Failed to confirm membership renewal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintReceipt = () => {
    if (!successResult) return;
    const { summary, invoice, payment } = successResult;
    const html = buildPaymentReceiptHtml({
      receiptNumber: payment?.receiptNumber || invoice?.invoiceNumber || 'Receipt',
      transactionId: payment?.transactionId || '',
      invoiceNumber: invoice?.invoiceNumber || 'N/A',
      date: payment?.date || new Date(),
      member: { name: summary?.memberName || 'Member' },
      service: summary?.planName || 'Membership Renewal',
      membershipPeriod:
        summary?.startDateStr && summary?.expiryDateStr
          ? `${summary.startDateStr} – ${summary.expiryDateStr}`
          : '',
      invoiceTotal: summary?.totalPayable ?? 0,
      amountPaidNow: summary?.amountReceived ?? 0,
      totalPaidToDate: summary?.amountReceived ?? 0,
      balanceRemaining: summary?.newOutstanding ?? 0,
      paymentMethod: payment?.paymentMethod || '—',
      status: payment?.status || (Number(summary?.newOutstanding || 0) > 0 ? 'PARTIAL' : 'PAID'),
      receivedBy: authService.getUser()?.name || 'Admin Desk',
      currencySymbol,
    });
    printDocumentHtml(html);
  };

  const handleDownloadReceipt = () => {
    if (!successResult) return;
    const { summary, invoice, payment } = successResult;
    const lines = [
      'GYMOS MEMBERSHIP RENEWAL RECEIPT',
      '================================',
      `Member        : ${summary?.memberName || ''}`,
      `Plan          : ${summary?.planName || ''}`,
      `Validity      : ${summary?.startDateStr || ''} to ${summary?.expiryDateStr || ''}`,
      `Invoice No.   : ${invoice?.invoiceNumber || 'N/A'}`,
      `Receipt No.   : ${payment?.receiptNumber || 'N/A'}`,
      `Payment Method: ${payment?.paymentMethod || 'N/A'}`,
      `Total Payable : ${formatCurrency(summary?.totalPayable, currencySymbol)}`,
      `Amount Paid   : ${formatCurrency(summary?.amountReceived, currencySymbol)}`,
      `Balance Due   : ${formatCurrency(summary?.newOutstanding, currencySymbol)}`,
      `Date          : ${new Date().toLocaleString('en-IN')}`,
    ].join('\n');

    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${payment?.receiptNumber || invoice?.invoiceNumber || 'renewal-receipt'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const currentMem = context?.currentStatus?.currentMembership;
  const currentPlanUnavailable =
    currentMem?.planId && !context?.eligiblePlans?.some((p) => String(p._id) === String(currentMem.planId));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="renewal-modal-title"
    >
      <div
        ref={modalRef}
        style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
        className="bg-white text-slate-900 border border-slate-200 rounded-xl shadow-md w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-slate-200 bg-white shrink-0">
          <div>
            <h2 id="renewal-modal-title" className="text-[18px] font-semibold text-slate-900">
              Renew Membership
            </h2>
            <p className="text-[13px] text-slate-600 mt-0.5">
              Review plan validity, billing summary, payment recording, and biometric access synchronization.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#F8F9FA]">
          {loadingContext ? (
            <div className="py-12 text-center text-sm text-[#52525E]" aria-live="polite">
              Loading member details, eligible plans, and billing configuration...
            </div>
          ) : contextError ? (
            <div className="p-4 rounded-md bg-red-50 border border-red-200 text-sm text-red-700" role="alert">
              {contextError}
            </div>
          ) : successResult ? (
            /* Post-Success Confirmation View */
            <div className="max-w-2xl mx-auto bg-white border border-[#E2E4E9] rounded-lg p-5 sm:p-6 space-y-5" aria-live="polite">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[#141418]">Membership renewed successfully</h3>
                  <p className="text-xs text-[#52525E] mt-0.5">
                    The new membership period and financial records have been committed.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-b border-[#E2E4E9] py-4">
                <div>
                  <span className="text-[#52525E] block">Member name</span>
                  <span className="font-semibold text-[#141418]">{successResult.summary?.memberName}</span>
                </div>
                <div>
                  <span className="text-[#52525E] block">Renewed membership plan</span>
                  <span className="font-semibold text-[#141418]">{successResult.summary?.planName}</span>
                </div>
                <div>
                  <span className="text-[#52525E] block">New validity period</span>
                  <span className="font-semibold text-[#141418]">
                    {formatDisplayDate(successResult.summary?.startDateStr)} – {formatDisplayDate(successResult.summary?.expiryDateStr)}
                  </span>
                </div>
                <div>
                  <span className="text-[#52525E] block">Invoice reference</span>
                  <span className="font-semibold text-[#141418]">
                    {successResult.invoice?.invoiceNumber || 'No invoice generated'}
                  </span>
                </div>
                <div>
                  <span className="text-[#52525E] block">Amount received</span>
                  <span className="font-semibold text-emerald-700">
                    {formatCurrency(successResult.summary?.amountReceived, currencySymbol)}
                  </span>
                </div>
                <div>
                  <span className="text-[#52525E] block">Outstanding balance (this renewal)</span>
                  <span className="font-semibold text-[#141418]">
                    {formatCurrency(successResult.summary?.newOutstanding, currencySymbol)}
                  </span>
                </div>
              </div>

              {successResult.biometricSync && (
                <div className="p-3 rounded-md border border-[#E2E4E9] bg-[#FAFAFB] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#141418]">Biometric synchronization status</span>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded border ${getBiometricBadgeClass(
                        successResult.biometricSync.status
                      )}`}
                    >
                      {successResult.biometricSync.label}
                    </span>
                  </div>
                  <p className="text-xs text-[#52525E]">{successResult.biometricSync.message}</p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {onNavigate && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate('/admin/clients');
                      }}
                      className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] cursor-pointer"
                    >
                      View member profile
                    </button>
                    {successResult.invoice?._id && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigate('/admin/payments');
                        }}
                        className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        View invoice
                      </button>
                    )}
                  </>
                )}
                {successResult.payment && (
                  <>
                    <button
                      type="button"
                      onClick={handleDownloadReceipt}
                      className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download receipt
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintReceipt}
                      className="h-9 px-3 rounded-md border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-xs font-medium text-[#141418] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print receipt
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded-md bg-[#D62E1F] hover:bg-[#B82518] text-white text-xs font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          ) : context ? (
            <form id="membership-renewal-form" onSubmit={handleConfirm} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left Column: Sections 1-4 */}
              <div className="lg:col-span-7 space-y-4">
                {/* 1. Member Information */}
                <section className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {context.member.photoUrl ? (
                        <img
                          src={context.member.photoUrl}
                          alt={context.member.name}
                          className="w-10 h-10 rounded-md object-cover border border-[#E2E4E9] shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-md bg-[#F3F4F6] border border-[#E2E4E9] flex items-center justify-center text-[#52525E] shrink-0">
                          <User className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[#141418] truncate">{context.member.name}</h3>
                        <p className="text-xs text-[#52525E]">
                          Member ID: <span className="font-medium text-[#141418]">{context.member.memberId}</span> · Branch:{' '}
                          <span className="font-medium text-[#141418]">{context.member.branch.name}</span>
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded border shrink-0 ${getStatusBadgeClass(
                        context.currentStatus.state
                      )}`}
                    >
                      {context.currentStatus.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#E2E4E9] text-xs">
                    <div>
                      <span className="text-[#52525E] block">Current plan</span>
                      <span className="font-medium text-[#141418]">{currentMem?.planName || 'None'}</span>
                    </div>
                    <div>
                      <span className="text-[#52525E] block">Start date</span>
                      <span className="font-medium text-[#141418]">{formatDisplayDate(currentMem?.startDate)}</span>
                    </div>
                    <div>
                      <span className="text-[#52525E] block">Expiry date</span>
                      <span className="font-medium text-[#141418]">{formatDisplayDate(currentMem?.expiryDate)}</span>
                    </div>
                    <div>
                      <span className="text-[#52525E] block">Remaining days</span>
                      <span className="font-medium text-[#141418]">
                        {context.currentStatus.remainingDays > 0 ? `${context.currentStatus.remainingDays} days` : '0 days'}
                      </span>
                    </div>
                  </div>

                  {context.previousOutstandingBalance > 0 && (
                    <div className="p-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                      <span>Existing unpaid invoices balance:</span>
                      <span className="font-semibold">
                        {formatCurrency(context.previousOutstandingBalance, currencySymbol)}
                      </span>
                    </div>
                  )}

                  {(context.currentStatus.state === 'SUSPENDED' || context.currentStatus.state === 'FROZEN') && (
                    <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        This member is currently <strong>{context.currentStatus.label.toLowerCase()}</strong>. Recording a renewal
                        will preserve the financial transaction, but will not automatically bypass suspension or restore biometric access.
                      </span>
                    </div>
                  )}

                  {context.currentStatus.hasUpcomingMembership && (
                    <div className="p-2.5 rounded-md bg-blue-50 border border-blue-200 text-xs text-blue-800 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        An upcoming membership already exists. The renewal start date defaults to the next available date (
                        {formatDisplayDate(context.defaultStartDateStr)}) to prevent overlapping periods.
                      </span>
                    </div>
                  )}
                </section>

                {/* 2. Membership Selection */}
                <section className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#141418]">Membership selection</h3>
                    <span className="text-xs text-[#52525E]">{context.eligiblePlans.length} eligible plans</span>
                  </div>

                  {currentPlanUnavailable && (
                    <div className="p-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      The member&apos;s previous plan is inactive or unavailable for this branch. Please select an active replacement plan.
                    </div>
                  )}

                  <div>
                    <label htmlFor="renewal-plan-select" className="block text-xs font-medium text-[#141418] mb-1">
                      Membership plan
                    </label>
                    <select
                      id="renewal-plan-select"
                      value={selectedPlanId}
                      onChange={(e) => setSelectedPlanId(e.target.value)}
                      required
                      className="w-full h-10 px-3 rounded-md border border-[#D1D5DB] bg-white text-sm text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 focus:border-[#D62E1F]"
                    >
                      <option value="">Select a membership plan...</option>
                      {context.eligiblePlans.map((plan) => (
                        <option key={plan._id} value={plan._id}>
                          {plan.name} ({plan.durationMonths ? `${plan.durationMonths} mo` : `${plan.durationDays} days`}) —{' '}
                          {formatCurrency(plan.finalPrice, currencySymbol)}
                          {plan.isCurrentPlan ? ' (Current plan)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedPlan && (
                    <div className="p-3 rounded-md bg-[#FAFAFB] border border-[#E2E4E9] text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#141418]">{selectedPlan.name}</span>
                        <span className="font-semibold text-[#141418]">
                          {formatCurrency(selectedPlan.finalPrice, currencySymbol)}
                          {context.taxConfig.gstEnabled ? ` + ${context.taxConfig.gstRate}% GST` : ''}
                        </span>
                      </div>
                      {selectedPlan.description && <p className="text-[#52525E]">{selectedPlan.description}</p>}
                      {selectedPlan.benefits?.length > 0 && (
                        <p className="text-[#52525E]">Benefits: {selectedPlan.benefits.join(' · ')}</p>
                      )}
                    </div>
                  )}
                </section>

                {/* 3. Renewal Validity */}
                <section className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#141418]">Renewal validity</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="renewal-start-date" className="block text-xs font-medium text-[#141418] mb-1">
                        Renewal start date
                      </label>
                      <input
                        id="renewal-start-date"
                        type="date"
                        value={startDateStr}
                        onChange={(e) => setStartDateStr(e.target.value)}
                        min={!context.permissions.canBackdate ? context.todayDateStr : undefined}
                        required
                        className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-sm text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/20 focus:border-[#D62E1F]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#141418] mb-1">Calculated expiry date</label>
                      <div className="h-9 px-3 rounded-md border border-[#E2E4E9] bg-[#FAFAFB] flex items-center text-sm font-medium text-[#141418]">
                        {preview?.expiryDateStr ? formatDisplayDate(preview.expiryDateStr) : '—'}
                      </div>
                    </div>
                  </div>
                  {context.currentStatus.state === 'ACTIVE' || context.currentStatus.state === 'EXPIRING_SOON' ? (
                    <p className="text-xs text-[#52525E]">
                      Advance renewal starts after the current expiry date so no existing paid membership days are lost.
                    </p>
                  ) : null}
                </section>

                {/* 4. Payment Details & Discounts */}
                <section className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#141418]">Payment details</h3>

                  {context.permissions.canApplyDiscount && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pb-3 border-b border-[#E2E4E9]">
                      <div>
                        <label htmlFor="renewal-discount-type" className="block text-xs font-medium text-[#141418] mb-1">
                          Discount type
                        </label>
                        <select
                          id="renewal-discount-type"
                          value={discountType}
                          onChange={(e) => {
                            setDiscountType(e.target.value);
                            if (e.target.value === 'NONE') {
                              setDiscountValue('');
                              setDiscountReason('');
                            }
                          }}
                          className="w-full h-9 px-2.5 rounded-md border border-[#D1D5DB] bg-white text-xs text-[#141418]"
                        >
                          <option value="NONE">No discount</option>
                          <option value="FIXED">Fixed amount ({currencySymbol})</option>
                          <option value="PERCENTAGE">Percentage (%)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="renewal-discount-value" className="block text-xs font-medium text-[#141418] mb-1">
                          Discount value
                        </label>
                        <input
                          id="renewal-discount-value"
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={discountType === 'NONE'}
                          value={discountValue}
                          onChange={(e) => setDiscountValue(e.target.value)}
                          placeholder="0"
                          className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-xs text-[#141418] disabled:bg-[#F3F4F6]"
                        />
                      </div>
                      <div>
                        <label htmlFor="renewal-discount-reason" className="block text-xs font-medium text-[#141418] mb-1">
                          Discount reason
                        </label>
                        <input
                          id="renewal-discount-reason"
                          type="text"
                          disabled={discountType === 'NONE'}
                          value={discountReason}
                          onChange={(e) => setDiscountReason(e.target.value)}
                          placeholder="e.g. Loyalty offer"
                          className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-xs text-[#141418] disabled:bg-[#F3F4F6]"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'PAID_IN_FULL', label: 'Paid in full' },
                      { id: 'PARTIAL', label: 'Partially paid' },
                      { id: 'UNPAID', label: 'Unpaid' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setPaymentOption(opt.id);
                          if (opt.id === 'UNPAID') setAmountReceived('0');
                          else if (opt.id === 'PAID_IN_FULL' && preview) setAmountReceived(String(preview.totalPayable));
                          else if (opt.id === 'PARTIAL') setAmountReceived('');
                        }}
                        className={`h-9 px-2 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                          paymentOption === opt.id
                            ? 'border-[#D62E1F] bg-[#D62E1F]/5 text-[#D62E1F]'
                            : 'border-[#D1D5DB] bg-white text-[#52525E] hover:bg-[#F3F4F6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {paymentOption !== 'UNPAID' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="renewal-amount-received" className="block text-xs font-medium text-[#141418] mb-1">
                          Amount received ({currencySymbol})
                        </label>
                        <input
                          id="renewal-amount-received"
                          type="number"
                          min="0"
                          step="0.01"
                          readOnly={paymentOption === 'PAID_IN_FULL'}
                          value={amountReceived}
                          onChange={(e) => setAmountReceived(e.target.value)}
                          required
                          className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-sm text-[#141418] read-only:bg-[#F3F4F6]"
                        />
                      </div>
                      <div>
                        <label htmlFor="renewal-payment-method" className="block text-xs font-medium text-[#141418] mb-1">
                          Payment method
                        </label>
                        <select
                          id="renewal-payment-method"
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-sm text-[#141418]"
                        >
                          {context.paymentMethods.map((pm) => (
                            <option key={pm.code} value={pm.code}>
                              {pm.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="renewal-payment-date" className="block text-xs font-medium text-[#141418] mb-1">
                          Payment date
                        </label>
                        <input
                          id="renewal-payment-date"
                          type="date"
                          value={paymentDateStr}
                          onChange={(e) => setPaymentDateStr(e.target.value)}
                          className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-sm text-[#141418]"
                        />
                      </div>
                      <div>
                        <label htmlFor="renewal-txn-ref" className="block text-xs font-medium text-[#141418] mb-1">
                          Transaction reference
                        </label>
                        <input
                          id="renewal-txn-ref"
                          type="text"
                          value={transactionReference}
                          onChange={(e) => setTransactionReference(e.target.value)}
                          placeholder="UPI ref / bank UTR / receipt note"
                          className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-sm text-[#141418]"
                        />
                      </div>
                    </div>
                  )}

                  {paymentOption !== 'PAID_IN_FULL' && (
                    <label className="flex items-center gap-2 text-xs text-[#141418] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowAccessWithBalance}
                        onChange={(e) => setAllowAccessWithBalance(e.target.checked)}
                        className="rounded border-[#D1D5DB] text-[#D62E1F]"
                      />
                      Allow gym &amp; biometric access with outstanding balance (policy override)
                    </label>
                  )}

                  {paymentOption !== 'UNPAID' && ['UPI', 'CARD', 'BANK_TRANSFER'].includes(paymentMethod) && (
                    <p className="text-[11px] text-[#52525E]">
                      Manual desk recording: recording a {paymentMethod} payment logs the staff-entered reference and does not perform live payment gateway settlement verification.
                    </p>
                  )}

                  <div>
                    <label htmlFor="renewal-notes" className="block text-xs font-medium text-[#141418] mb-1">
                      Renewal notes (optional)
                    </label>
                    <input
                      id="renewal-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional internal note for invoice and history"
                      className="w-full h-9 px-3 rounded-md border border-[#D1D5DB] bg-white text-xs text-[#141418]"
                    />
                  </div>
                </section>
              </div>

              {/* Right Column: Sections 5-7 (Sticky Summary) */}
              <div className="lg:col-span-5 space-y-4">
                {/* 5. Billing Summary */}
                <section className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#141418]">Billing summary</h3>
                    {previewLoading && <span className="text-[11px] text-[#52525E]">Calculating...</span>}
                  </div>

                  {previewError ? (
                    <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
                      {previewError}
                    </div>
                  ) : preview ? (
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-[#52525E]">Membership plan</span>
                        <span className="font-medium text-[#141418]">{preview.plan.name}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#52525E]">Renewal duration</span>
                        <span className="font-medium text-[#141418]">{preview.durationDays} days</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#52525E]">Validity period</span>
                        <span className="font-medium text-[#141418]">
                          {formatDisplayDate(preview.startDateStr)} – {formatDisplayDate(preview.expiryDateStr)}
                        </span>
                      </div>
                      <div className="border-t border-[#E2E4E9] my-2 pt-2 space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-[#52525E]">Membership fee</span>
                          <span className="text-[#141418]">{formatCurrency(preview.membershipFee, currencySymbol)}</span>
                        </div>
                        {preview.discountAmount > 0 && (
                          <div className="flex justify-between text-emerald-700">
                            <span>Discount ({preview.discountType === 'PERCENTAGE' ? `${preview.discountValue}%` : 'Fixed'})</span>
                            <span>-{formatCurrency(preview.discountAmount, currencySymbol)}</span>
                          </div>
                        )}
                        {preview.taxAmount > 0 && (
                          <div className="flex justify-between">
                            <span className="text-[#52525E]">GST ({preview.taxRate}%)</span>
                            <span className="text-[#141418]">{formatCurrency(preview.taxAmount, currencySymbol)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-sm font-semibold text-[#141418] pt-1 border-t border-[#E2E4E9]">
                          <span>Total payable</span>
                          <span>{formatCurrency(preview.totalPayable, currencySymbol)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#52525E]">Amount received</span>
                          <span className="font-medium text-emerald-700">
                            {formatCurrency(preview.amountReceived, currencySymbol)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#52525E]">New renewal balance</span>
                          <span className="font-medium text-[#141418]">
                            {formatCurrency(preview.newOutstanding, currencySymbol)}
                          </span>
                        </div>
                      </div>

                      {preview.previousOutstandingBalance > 0 && (
                        <div className="pt-2 border-t border-[#E2E4E9] space-y-1">
                          <div className="flex justify-between text-amber-800">
                            <span>Previous unpaid invoices</span>
                            <span>{formatCurrency(preview.previousOutstandingBalance, currencySymbol)}</span>
                          </div>
                          <div className="flex justify-between font-semibold text-[#141418]">
                            <span>Total account outstanding</span>
                            <span>{formatCurrency(preview.totalAccountOutstanding, currencySymbol)}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-[#52525E]">Select a plan to view the billing summary.</p>
                  )}
                </section>

                {/* 6. Biometric Access Information */}
                <section className="bg-white border border-[#E2E4E9] rounded-md p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#141418]">Biometric access</h3>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded border border-[#E2E4E9] bg-[#FAFAFB] text-[#52525E]">
                      {context.biometricSummary.hasEnrollment
                        ? `PIN ${context.biometricSummary.biometricUserId || 'Mapped'}`
                        : 'Not enrolled'}
                    </span>
                  </div>
                  <p className="text-xs text-[#52525E]">
                    {context.biometricSummary.hasEnrollment
                      ? `Existing biometric enrollment and face/fingerprint templates are preserved. Branch devices: ${context.biometricSummary.devicesOnlineCount} online, ${context.biometricSummary.devicesOfflineCount} offline.`
                      : 'Member has no biometric enrollment yet. You can enroll them later without affecting this renewal.'}
                  </p>
                </section>

                {submitError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[13px] text-red-700" role="alert">
                    {submitError}
                  </div>
                )}
              </div>
            </form>
          ) : null}
        </div>

        {/* Fixed Save / Cancel Footer */}
        {context && !loadingContext && !contextError && !successResult && (
          <div className="shrink-0 flex items-center justify-end gap-2.5 px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-white">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[40px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[14px] font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="membership-renewal-form"
              disabled={submitting || previewLoading || Boolean(previewError) || !selectedPlanId}
              className="min-h-[40px] px-5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? 'Processing renewal...' : 'Confirm Renewal'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
