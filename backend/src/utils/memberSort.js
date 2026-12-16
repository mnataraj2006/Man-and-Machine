/**
 * Shared sorting helpers for Members and Deleted Members directories.
 * Supports natural alphanumeric Member ID comparison without mutating original IDs,
 * case-insensitive string comparison, and nulls-last date/ID ordering.
 */

const MEMBERSHIP_STATUS_RANK = {
  ACTIVE: 1,
  EXPIRING_SOON: 2,
  PENDING: 3,
  PENDING_PAYMENT: 3,
  FROZEN: 4,
  EXPIRED: 5,
  CANCELLED: 6,
  NO_MEMBERSHIP: 7,
};

const BIOMETRIC_STATUS_RANK = {
  ENROLLED: 1,
  VERIFIED: 1,
  ENROLLMENT_REQUIRED: 2,
  PENDING_VERIFICATION: 2,
  LINKED: 3,
  SYNC_PENDING: 3,
  SYNC_FAILED: 4,
  ERROR: 4,
  NOT_CONFIGURED: 5,
  NOT_LINKED: 5,
};

const EMPLOYEE_STATUS_RANK = {
  ACTIVE: 1,
  ON_LEAVE: 2,
  SUSPENDED: 3,
  INACTIVE: 4,
  RESIGNED: 5,
  TERMINATED: 6,
};

const naturalCollator = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base',
});

/**
 * Compare two Member IDs naturally (e.g., "2" < "10", "MEM-2" < "MEM-10").
 * Missing/empty IDs always sort after non-empty IDs regardless of direction.
 */
function compareMemberIds(a, b, sortOrder = 1) {
  const sa = a == null ? '' : String(a).trim();
  const sb = b == null ? '' : String(b).trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  return naturalCollator.compare(sa, sb) * sortOrder;
}

/**
 * Compare two nullable timestamps/dates with nulls always placed last.
 */
function compareNullableDates(a, b, sortOrder = 1) {
  const ta = a ? new Date(a).getTime() : NaN;
  const tb = b ? new Date(b).getTime() : NaN;
  const aValid = !Number.isNaN(ta);
  const bValid = !Number.isNaN(tb);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  if (ta === tb) return 0;
  return (ta < tb ? -1 : 1) * sortOrder;
}

/**
 * Case-insensitive string comparator with empty values placed last.
 */
function compareStrings(a, b, sortOrder = 1) {
  const sa = a == null ? '' : String(a).trim();
  const sb = b == null ? '' : String(b).trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  return naturalCollator.compare(sa, sb) * sortOrder;
}

function getMembershipStatusRank(status) {
  const key = String(status || 'NO_MEMBERSHIP').toUpperCase();
  return MEMBERSHIP_STATUS_RANK[key] ?? 99;
}

function getBiometricStatusRank(status) {
  const key = String(status || 'NOT_CONFIGURED').toUpperCase();
  return BIOMETRIC_STATUS_RANK[key] ?? 99;
}

function getEmployeeStatusRank(status) {
  const key = String(status || 'INACTIVE').toUpperCase();
  return EMPLOYEE_STATUS_RANK[key] ?? 99;
}

module.exports = {
  MEMBERSHIP_STATUS_RANK,
  BIOMETRIC_STATUS_RANK,
  EMPLOYEE_STATUS_RANK,
  compareMemberIds,
  compareNullableDates,
  compareStrings,
  getMembershipStatusRank,
  getBiometricStatusRank,
  getEmployeeStatusRank,
};
