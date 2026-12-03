/**
 * Authoritative integer-paise monetary arithmetic utility.
 * Prevents IEEE-754 floating-point drift across invoices, payments, refunds, and reports.
 */

const toPaise = (amount) => {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
};

const fromPaise = (paise) => {
  const num = Number(paise || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num) / 100;
};

const roundMoney = (amount) => fromPaise(toPaise(amount));

const addMoney = (a, b) => fromPaise(toPaise(a) + toPaise(b));

const subMoney = (a, b) => fromPaise(toPaise(a) - toPaise(b));

const sumMoney = (values = []) =>
  fromPaise(values.reduce((acc, v) => acc + toPaise(v), 0));

const calculateMembershipTotals = ({
  basePrice = 0,
  joiningFee = 0,
  discountType = 'NONE',
  discountValue = 0,
  taxRatePercent = 0,
  taxInclusive = false,
} = {}) => {
  const baseP = Math.max(0, toPaise(basePrice));
  const joinP = Math.max(0, toPaise(joiningFee));
  const subtotalP = baseP + joinP;

  let discountP = 0;
  const dVal = Math.max(0, Number(discountValue || 0));
  if (discountType === 'PERCENTAGE' || discountType === 'PERCENT') {
    const clampedPct = Math.min(100, dVal);
    discountP = Math.round((subtotalP * clampedPct) / 100);
  } else if (discountType === 'FIXED' || discountType === 'FLAT') {
    discountP = Math.min(subtotalP, toPaise(dVal));
  }

  const afterDiscountP = Math.max(0, subtotalP - discountP);
  const taxPct = Math.max(0, Number(taxRatePercent || 0));

  let taxableP = afterDiscountP;
  let taxP = 0;
  let finalP = afterDiscountP;

  if (taxPct > 0) {
    if (taxInclusive) {
      taxableP = Math.round((afterDiscountP * 100) / (100 + taxPct));
      taxP = afterDiscountP - taxableP;
      finalP = afterDiscountP;
    } else {
      taxP = Math.round((afterDiscountP * taxPct) / 100);
      finalP = afterDiscountP + taxP;
    }
  }

  return {
    basePrice: fromPaise(baseP),
    joiningFee: fromPaise(joinP),
    subtotal: fromPaise(subtotalP),
    discountAmount: fromPaise(discountP),
    taxableAmount: fromPaise(taxableP),
    taxAmount: fromPaise(taxP),
    finalAmount: fromPaise(finalP),
    amountPaise: finalP,
  };
};

module.exports = {
  toPaise,
  fromPaise,
  roundMoney,
  addMoney,
  subMoney,
  sumMoney,
  calculateMembershipTotals,
};
