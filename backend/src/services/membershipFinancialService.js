/**
 * Shared financial resolution helper for Membership records.
 *
 * Distinguishes accurately between:
 * - Intentionally free memberships (`FREE`)
 * - Fully discounted ₹0 memberships (`DISCOUNTED_ZERO`)
 * - Missing / unrecorded historical fees (`NOT_RECORDED`) — never converted to ₹0
 * - Recorded fees (`RECORDED`) with `PAID`, `PARTIAL`, or `UNPAID` payment status
 */

const toFiniteNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

const toNonNegativeNumber = (value) => {
  const num = toFiniteNumber(value);
  if (num === null) return null;
  return Math.max(0, num);
};

const VERIFIED_PAYMENT_STATUSES = new Set(['PAID', 'COMPLETED', 'SUCCESS']);
const PENDING_PAYMENT_STATUSES = new Set(['PENDING', 'PENDING_APPROVAL']);

const isVerifiedPayment = (payment) =>
  Boolean(payment && VERIFIED_PAYMENT_STATUSES.has(String(payment.status || '').toUpperCase()));

const isPendingPayment = (payment) =>
  Boolean(payment && PENDING_PAYMENT_STATUSES.has(String(payment.status || '').toUpperCase()));

const roundCurrency = (value) => Math.round((Number(value) || 0) * 100) / 100;

const getNetPaymentAmount = (payment) => {
  if (!payment || typeof payment !== 'object') return 0;
  const amount = toNonNegativeNumber(payment.amount) ?? 0;
  const refunded = toNonNegativeNumber(payment.refundedAmount) ?? 0;
  const status = String(payment.status || '').toUpperCase();
  if (status === 'REFUNDED') {
    const effectiveRefund = refunded > 0 ? refunded : amount;
    return Math.max(0, roundCurrency(amount - effectiveRefund));
  }
  if (!VERIFIED_PAYMENT_STATUSES.has(status)) return 0;
  return Math.max(0, roundCurrency(amount - refunded));
};

const sumSettledPayments = (payments = []) => {
  if (!Array.isArray(payments) || payments.length === 0) return 0;
  let total = 0;
  for (const payment of payments) {
    if (!isVerifiedPayment(payment)) continue;
    total += getNetPaymentAmount(payment);
  }
  return roundCurrency(total);
};

/**
 * Resolve canonical financial summary for a membership and its associated payments.
 * Does NOT invent historical prices or replace historical agreed fees with current plan prices.
 *
 * @param {Object|null} membership
 * @param {Array<Object>} [payments=[]]
 * @returns {{
 *   originalFee: number|null,
 *   discountAmount: number,
 *   finalAgreedFee: number|null,
 *   amountPaid: number,
 *   outstandingAmount: number|null,
 *   feeStatus: 'RECORDED'|'FREE'|'DISCOUNTED_ZERO'|'NOT_RECORDED',
 *   paymentStatus: 'PAID'|'PARTIAL'|'UNPAID'|'FREE'|'NOT_RECORDED'
 * }}
 */
const resolveMembershipFinancials = (membership, payments = []) => {
  if (!membership || typeof membership !== 'object') {
    return {
      originalFee: null,
      discountAmount: 0,
      finalAgreedFee: null,
      amountPaid: 0,
      outstandingAmount: null,
      feeStatus: 'NOT_RECORDED',
      paymentStatus: 'NOT_RECORDED',
    };
  }

  const planObj =
    membership.planId && typeof membership.planId === 'object' && !membership.planId._bsontype
      ? membership.planId
      : membership.plan && typeof membership.plan === 'object'
        ? membership.plan
        : null;

  const snapshot =
    membership.pricingSnapshot && typeof membership.pricingSnapshot === 'object'
      ? membership.pricingSnapshot
      : null;

  const hasExplicitPayments = Array.isArray(payments) && payments.length > 0;
  const amountPaid = hasExplicitPayments
    ? sumSettledPayments(payments)
    : toNonNegativeNumber(membership.paidAmount) ?? 0;

  const explicitFeeStatus = membership.feeStatus ? String(membership.feeStatus).toUpperCase() : null;
  const isMarkedFree =
    membership.isFree === true ||
    planObj?.isFree === true ||
    explicitFeeStatus === 'FREE';

  const basePrice = toNonNegativeNumber(membership.basePrice ?? snapshot?.basePrice);
  const joiningFee = toNonNegativeNumber(membership.joiningFee ?? snapshot?.joiningFee) ?? 0;
  const discountAmount = toNonNegativeNumber(membership.discountAmount ?? snapshot?.discountAmount) ?? 0;
  const rawFinalAmount = toNonNegativeNumber(
    membership.finalAmount ?? membership.amount ?? snapshot?.finalAmount
  );
  const recordedOutstanding = toNonNegativeNumber(membership.outstandingAmount);

  // 1. Intentionally free membership
  if (isMarkedFree) {
    return {
      originalFee: basePrice !== null && basePrice > 0 ? basePrice + joiningFee : 0,
      discountAmount,
      finalAgreedFee: 0,
      amountPaid,
      outstandingAmount: 0,
      feeStatus: 'FREE',
      paymentStatus: 'FREE',
    };
  }

  // 2. Explicitly marked NOT_RECORDED
  if (explicitFeeStatus === 'NOT_RECORDED' || membership.feeNotRecorded === true) {
    return {
      originalFee: null,
      discountAmount: 0,
      finalAgreedFee: null,
      amountPaid,
      outstandingAmount: null,
      feeStatus: 'NOT_RECORDED',
      paymentStatus: 'NOT_RECORDED',
    };
  }

  // Compute historical originalFee from recorded snapshot/fields (never from current plan price)
  let originalFee = null;
  if (basePrice !== null && basePrice > 0) {
    originalFee = Math.round((basePrice + joiningFee) * 100) / 100;
  } else if (rawFinalAmount !== null && rawFinalAmount > 0) {
    originalFee = Math.round((rawFinalAmount + discountAmount) * 100) / 100;
  } else if (explicitFeeStatus === 'DISCOUNTED_ZERO' && discountAmount > 0) {
    originalFee = discountAmount;
  }

  // Compute historical finalAgreedFee
  let finalAgreedFee = null;
  if (rawFinalAmount !== null && rawFinalAmount > 0) {
    finalAgreedFee = rawFinalAmount;
  } else if (originalFee !== null && originalFee > 0) {
    finalAgreedFee = Math.max(0, Math.round((originalFee - discountAmount) * 100) / 100);
  } else if (explicitFeeStatus === 'RECORDED' && rawFinalAmount !== null) {
    finalAgreedFee = rawFinalAmount;
  }

  // 3. Fully discounted to ₹0
  if (
    (originalFee !== null && originalFee > 0 && finalAgreedFee === 0) ||
    explicitFeeStatus === 'DISCOUNTED_ZERO'
  ) {
    const resolvedOriginal = originalFee !== null && originalFee > 0 ? originalFee : discountAmount;
    return {
      originalFee: resolvedOriginal,
      discountAmount: Math.min(resolvedOriginal, discountAmount || resolvedOriginal),
      finalAgreedFee: 0,
      amountPaid,
      outstandingAmount: 0,
      feeStatus: 'DISCOUNTED_ZERO',
      paymentStatus: 'PAID',
    };
  }

  // 4. Missing / unrecorded historical fee (e.g. null/undefined, or legacy 0-filled migration with no payments/fee)
  const hasAnyPositiveFinancialSignal =
    (finalAgreedFee !== null && finalAgreedFee > 0) ||
    (originalFee !== null && originalFee > 0) ||
    amountPaid > 0 ||
    (recordedOutstanding !== null && recordedOutstanding > 0);

  if (finalAgreedFee === null || (!hasAnyPositiveFinancialSignal && explicitFeeStatus !== 'RECORDED')) {
    return {
      originalFee: null,
      discountAmount: 0,
      finalAgreedFee: null,
      amountPaid,
      outstandingAmount: null,
      feeStatus: 'NOT_RECORDED',
      paymentStatus: 'NOT_RECORDED',
    };
  }

  // 5. Recorded fee
  const outstandingAmount = Math.max(0, Math.round((finalAgreedFee - amountPaid) * 100) / 100);
  let paymentStatus = 'UNPAID';
  if (outstandingAmount <= 0 || amountPaid >= finalAgreedFee) {
    paymentStatus = 'PAID';
  } else if (amountPaid > 0) {
    paymentStatus = 'PARTIAL';
  }

  return {
    originalFee: originalFee ?? finalAgreedFee,
    discountAmount,
    finalAgreedFee,
    amountPaid,
    outstandingAmount,
    feeStatus: 'RECORDED',
    paymentStatus,
  };
};

/**
 * Authoritative billing summary for a member across memberships, invoices, payments, and refunds.
 * Used identically by Member Profile Overview and Payments & Billing so figures never contradict.
 */
const computeMemberBillingSummary = ({
  memberships = [],
  invoices = [],
  payments = [],
  refunds = [],
} = {}) => {
  const safeMemberships = Array.isArray(memberships) ? memberships : [];
  const safeInvoices = Array.isArray(invoices) ? invoices : [];
  const safePayments = Array.isArray(payments) ? payments : [];
  const safeRefunds = Array.isArray(refunds) ? refunds : [];

  // Sort payments newest-first without mutating caller array
  const sortedPayments = [...safePayments].sort((a, b) => {
    const tA = new Date(a?.date || a?.createdAt || 0).getTime();
    const tB = new Date(b?.date || b?.createdAt || 0).getTime();
    return tB - tA;
  });

  const verifiedPayments = sortedPayments.filter(isVerifiedPayment);
  const pendingPayments = sortedPayments.filter(isPendingPayment);
  const migratedVerifiedPayments = verifiedPayments.filter(
    (p) => String(p.sourceOrigin || '').toUpperCase() === 'MIGRATED' || p.isImported === true
  );

  // Gross verified payments vs refunds
  const grossVerifiedPayments = roundCurrency(
    verifiedPayments.reduce((sum, p) => sum + (toNonNegativeNumber(p.amount) ?? 0), 0)
  );
  const paymentRefundsTotal = roundCurrency(
    safePayments.reduce((sum, p) => {
      const status = String(p?.status || '').toUpperCase();
      const amt = toNonNegativeNumber(p?.amount) ?? 0;
      const ref = toNonNegativeNumber(p?.refundedAmount) ?? 0;
      if (status === 'REFUNDED') return sum + (ref > 0 ? ref : amt);
      return sum + ref;
    }, 0)
  );
  const refundRecordsTotal = roundCurrency(
    safeRefunds
      .filter((r) => String(r?.status || 'COMPLETED').toUpperCase() === 'COMPLETED')
      .reduce((sum, r) => sum + (toNonNegativeNumber(r.settledAmount ?? r.requestedAmount ?? r.amount) ?? 0), 0)
  );
  const refundsTotal = Math.max(paymentRefundsTotal, refundRecordsTotal);
  const totalVerifiedPayments = roundCurrency(sumSettledPayments(safePayments));
  const pendingPaymentsTotal = roundCurrency(
    pendingPayments.reduce((sum, p) => sum + (toNonNegativeNumber(p.amount) ?? 0), 0)
  );

  const lastPayment = verifiedPayments[0] || null;
  const verifiedPaymentsCount = verifiedPayments.length;
  const paidMembershipIds = new Set(
    verifiedPayments.map((p) => String(p.membershipId?._id || p.membershipId || '')).filter(Boolean)
  );

  // Group payments by invoiceId (and fallback membershipId for payments with no invoiceId)
  const paymentsByInvoiceId = new Map();
  const unlinkedPaymentsByMembershipId = new Map();
  let unlinkedVerifiedCredit = 0;

  for (const p of safePayments) {
    const invId = String(p.invoiceId?._id || p.invoiceId || '');
    const msId = String(p.membershipId?._id || p.membershipId || '');
    if (invId) {
      if (!paymentsByInvoiceId.has(invId)) paymentsByInvoiceId.set(invId, []);
      paymentsByInvoiceId.get(invId).push(p);
    } else if (msId) {
      if (!unlinkedPaymentsByMembershipId.has(msId)) unlinkedPaymentsByMembershipId.set(msId, []);
      unlinkedPaymentsByMembershipId.get(msId).push(p);
    } else if (isVerifiedPayment(p)) {
      unlinkedVerifiedCredit += getNetPaymentAmount(p);
    }
  }

  let totalBilled = 0;
  let totalDiscount = 0;
  let outstandingDues = 0;
  let advanceCredit = 0;
  const invoiceMembershipIds = new Set();

  for (const inv of safeInvoices) {
    const invStatus = String(inv.status || '').toUpperCase();
    if (invStatus === 'CANCELLED' || invStatus === 'VOID') continue;

    const invId = String(inv._id || '');
    const msId = String(inv.membershipId?._id || inv.membershipId || '');
    if (msId) invoiceMembershipIds.add(msId);

    const invTotal = toNonNegativeNumber(inv.totalAmount) ?? 0;
    const invDiscount = toNonNegativeNumber(inv.discount ?? inv.discountAmount) ?? 0;
    totalBilled += invTotal;
    totalDiscount += invDiscount;

    // Collect payments linked directly to this invoice (or to the same membership with no invoiceId)
    const directPayments = paymentsByInvoiceId.get(invId) || [];
    const fallbackMsPayments =
      directPayments.length === 0 && msId ? unlinkedPaymentsByMembershipId.get(msId) || [] : [];
    const linkedPayments = directPayments.length > 0 ? directPayments : fallbackMsPayments;
    const hasVerifiedLinked = linkedPayments.some(isVerifiedPayment);
    const hasRefundedLinked = linkedPayments.some(
      (p) => String(p.status || '').toUpperCase() === 'REFUNDED' || (toNonNegativeNumber(p.refundedAmount) ?? 0) > 0
    );

    let effectivePaid = 0;
    if (hasVerifiedLinked || hasRefundedLinked) {
      effectivePaid = sumSettledPayments(linkedPayments);
    } else if (inv.paidAmount !== undefined && inv.paidAmount !== null) {
      effectivePaid = toNonNegativeNumber(inv.paidAmount) ?? 0;
    } else if (inv.amountPaid !== undefined && inv.amountPaid !== null) {
      effectivePaid = toNonNegativeNumber(inv.amountPaid) ?? 0;
    }

    if (invStatus === 'REFUNDED' && effectivePaid === 0) {
      // Fully refunded invoice does not create active due unless explicitly re-billed
      continue;
    }

    if (effectivePaid > invTotal) {
      advanceCredit += effectivePaid - invTotal;
    } else {
      const dueFromCalc = Math.max(0, roundCurrency(invTotal - effectivePaid));
      // If no linked Payment docs exist and balanceAmount is explicitly lower (e.g. adjustment), respect it
      if (!hasVerifiedLinked && !hasRefundedLinked && inv.balanceAmount !== undefined && inv.balanceAmount !== null) {
        const storedBal = toNonNegativeNumber(inv.balanceAmount) ?? dueFromCalc;
        outstandingDues += invStatus === 'PAID' ? 0 : Math.min(dueFromCalc, storedBal);
      } else {
        outstandingDues += dueFromCalc;
      }
    }
  }

  let importedPaymentsTotal = 0;
  let hasNotRecordedFees = false;

  for (const ms of safeMemberships) {
    const msId = String(ms._id || '');
    const msStatus = String(ms.status || '').toUpperCase();
    if (msStatus === 'CANCELLED') continue;

    if (ms.feeStatus === 'NOT_RECORDED' || ms.feeNotRecorded === true) {
      hasNotRecordedFees = true;
      continue;
    }

    const msPayments = unlinkedPaymentsByMembershipId.get(msId) || [];
    const msPaidFromPayments = sumSettledPayments(msPayments);
    const msRecordedPaid = toNonNegativeNumber(ms.paidAmount ?? ms.amountPaid) ?? 0;

    if (
      !paidMembershipIds.has(msId) &&
      msRecordedPaid > 0 &&
      (ms.isImported || ms.feeStatus === 'RECORDED' || ms.sourceOrigin === 'MIGRATED')
    ) {
      importedPaymentsTotal += msRecordedPaid;
    }

    if (invoiceMembershipIds.has(msId)) continue;

    const fin = resolveMembershipFinancials(ms, msPayments);
    if (fin.feeStatus === 'NOT_RECORDED') {
      hasNotRecordedFees = true;
      continue;
    }
    if (fin.feeStatus === 'FREE' || fin.feeStatus === 'DISCOUNTED_ZERO') {
      totalDiscount += fin.discountAmount || 0;
      continue;
    }

    const agreedFee = fin.finalAgreedFee ?? 0;
    const paidForMs = msPayments.length > 0 ? msPaidFromPayments : msRecordedPaid;
    totalBilled += agreedFee;
    totalDiscount += fin.discountAmount || 0;

    if (paidForMs > agreedFee) {
      advanceCredit += paidForMs - agreedFee;
    } else {
      outstandingDues += Math.max(0, roundCurrency(agreedFee - paidForMs));
    }
  }

  // Apply unlinked verified credits against any remaining dues
  if (unlinkedVerifiedCredit > 0) {
    if (unlinkedVerifiedCredit >= outstandingDues) {
      advanceCredit += unlinkedVerifiedCredit - outstandingDues;
      outstandingDues = 0;
    } else {
      outstandingDues = roundCurrency(outstandingDues - unlinkedVerifiedCredit);
    }
  }

  outstandingDues = roundCurrency(outstandingDues);
  advanceCredit = roundCurrency(advanceCredit);
  totalBilled = roundCurrency(totalBilled);
  totalDiscount = roundCurrency(totalDiscount);
  importedPaymentsTotal = roundCurrency(importedPaymentsTotal);

  const migratedPaidTotal = roundCurrency(sumSettledPayments(migratedVerifiedPayments));
  const paymentHistoryState =
    verifiedPaymentsCount > 0
      ? 'VERIFIED_PAYMENTS'
      : importedPaymentsTotal > 0
      ? 'IMPORTED_ONLY'
      : hasNotRecordedFees
      ? 'UNAVAILABLE'
      : 'NO_PAYMENTS';

  return {
    totalBilled,
    totalDiscount,
    totalVerifiedPayments,
    grossVerifiedPayments,
    verifiedPaymentsCount,
    pendingPaymentsTotal,
    pendingPaymentsCount: pendingPayments.length,
    importedPaymentsTotal,
    migratedPaidTotal,
    outstandingDues,
    advanceCredit,
    refundsTotal,
    lastPaymentDate: lastPayment?.date || lastPayment?.createdAt || null,
    lastPaymentAmount: lastPayment ? getNetPaymentAmount(lastPayment) : null,
    lastPaymentGrossAmount: lastPayment ? toNonNegativeNumber(lastPayment.amount) ?? 0 : null,
    lastPaymentMethod: lastPayment?.paymentMethod || null,
    hasNotRecordedFees,
    paymentHistoryState,
  };
};

module.exports = {
  VERIFIED_PAYMENT_STATUSES: Array.from(VERIFIED_PAYMENT_STATUSES),
  PENDING_PAYMENT_STATUSES: Array.from(PENDING_PAYMENT_STATUSES),
  isVerifiedPayment,
  isPendingPayment,
  getNetPaymentAmount,
  sumSettledPayments,
  resolveMembershipFinancials,
  computeMemberBillingSummary,
};
