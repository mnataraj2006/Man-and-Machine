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

const sumSettledPayments = (payments = []) => {
  if (!Array.isArray(payments) || payments.length === 0) return 0;
  let total = 0;
  for (const payment of payments) {
    if (!payment || typeof payment !== 'object') continue;
    const status = String(payment.status || 'PAID').toUpperCase();
    if (status !== 'PAID') continue;
    const amount = toNonNegativeNumber(payment.amount) ?? 0;
    const refunded = toNonNegativeNumber(payment.refundedAmount) ?? 0;
    total += Math.max(0, amount - refunded);
  }
  return Math.round(total * 100) / 100;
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

module.exports = {
  resolveMembershipFinancials,
};
