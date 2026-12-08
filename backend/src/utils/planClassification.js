const VALID_PLAN_TYPES = [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'YEARLY',
  'CUSTOM',
  'SESSION',
];

/**
 * Derive accurate planType from durationDays unless explicitly SESSION or CUSTOM.
 * Fixes legacy default-MONTHLY bug for 92/182/367-day or short-pass plans.
 */
function classifyPlanType(durationDays, explicitPlanType = null) {
  const days = Number(durationDays) || 0;
  const exp = explicitPlanType ? String(explicitPlanType).trim().toUpperCase() : '';
  if (exp === 'SESSION') return 'SESSION';
  if (days === 1) return 'DAILY';
  if (days === 7) return 'WEEKLY';
  if (days >= 28 && days <= 31) return 'MONTHLY';
  if (days >= 84 && days <= 95) return 'QUARTERLY';
  if (days >= 175 && days <= 186) return 'HALF_YEARLY';
  if (days >= 360 && days <= 370) return 'YEARLY';
  return 'CUSTOM';
}

function formatPlanDurationLabel(durationDays, planType = '', sessionCount = null) {
  if (planType === 'SESSION' && Number(sessionCount) > 0) {
    return `${Number(sessionCount)} Session${Number(sessionCount) === 1 ? '' : 's'}`;
  }
  const days = Number(durationDays) || 0;
  if (days <= 0) return '—';
  if (days === 1) return '1 Day';
  if (days === 7) return '1 Week';
  if (days >= 28 && days <= 31) return '1 Month';
  if (days >= 89 && days <= 92) return '3 Months';
  if (days >= 180 && days <= 183) return '6 Months';
  if (days >= 365 && days <= 366) return '1 Year';
  return `${days} Days`;
}

function resolvePlanPricingState(plan, selectedBranchId = null) {
  if (!plan) {
    return {
      pricingStatus: 'NEEDS_CONFIGURATION',
      minPrice: null,
      maxPrice: null,
      branchPrice: null,
      configuredBranchesCount: 0,
      missingPricingBranchesCount: 0,
      availableBranchesCount: 0,
    };
  }

  if (plan.isFree === true) {
    return {
      pricingStatus: 'FREE',
      minPrice: 0,
      maxPrice: 0,
      branchPrice: 0,
      configuredBranchesCount: (plan.branchPricing || []).filter((bp) => bp.isAvailable).length,
      missingPricingBranchesCount: 0,
      availableBranchesCount: (plan.branchPricing || []).filter((bp) => bp.isAvailable).length,
    };
  }

  const branchRows = Array.isArray(plan.branchPricing) ? plan.branchPricing : [];
  const availableRows = branchRows.filter((bp) => bp.isAvailable);
  const pricedRows = availableRows.filter((bp) => Number(bp.finalPrice) > 0);
  const missingPricingBranchesCount = availableRows.filter((bp) => !(Number(bp.finalPrice) > 0)).length;

  let branchPrice = null;
  if (selectedBranchId && selectedBranchId !== 'ALL') {
    const match = availableRows.find((bp) => {
      const bId = bp.branchId?._id ? String(bp.branchId._id) : String(bp.branchId || '');
      return bId === String(selectedBranchId);
    });
    if (match) {
      branchPrice = Number(match.finalPrice) > 0 ? Number(match.finalPrice) : null;
    } else if (Number(plan.price) > 0 && (!plan.branchId || String(plan.branchId) === String(selectedBranchId))) {
      branchPrice = Number(plan.price);
    }
  }

  if (pricedRows.length > 0) {
    const prices = pricedRows.map((r) => Number(r.finalPrice));
    return {
      pricingStatus: 'CONFIGURED',
      minPrice: Math.min(...prices),
      maxPrice: Math.max(...prices),
      branchPrice,
      configuredBranchesCount: pricedRows.length,
      missingPricingBranchesCount,
      availableBranchesCount: availableRows.length,
    };
  }

  if (Number(plan.price) > 0) {
    const p = Number(plan.price);
    return {
      pricingStatus: 'CONFIGURED',
      minPrice: p,
      maxPrice: p,
      branchPrice: branchPrice ?? p,
      configuredBranchesCount: availableRows.length || 1,
      missingPricingBranchesCount: 0,
      availableBranchesCount: availableRows.length,
    };
  }

  return {
    pricingStatus: 'NEEDS_CONFIGURATION',
    minPrice: null,
    maxPrice: null,
    branchPrice: null,
    configuredBranchesCount: 0,
    missingPricingBranchesCount: availableRows.length || 1,
    availableBranchesCount: availableRows.length,
  };
}

module.exports = {
  VALID_PLAN_TYPES,
  classifyPlanType,
  formatPlanDurationLabel,
  resolvePlanPricingState,
};
