/**
 * Explicit 6-state record decision classifier for GymOS Migration Center.
 * Every staging record maps deterministically to one clear action and a
 * plain-language explanation of WHY that decision was made.
 */

export const DECISIONS = {
  CREATE_NEW: {
    key: 'CREATE_NEW',
    label: 'Create new record',
    shortLabel: 'Create new',
    description: 'No matching record exists in GymOS; a new record will be created.',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
    dotClass: 'bg-emerald-500',
  },
  UPDATE_EXISTING: {
    key: 'UPDATE_EXISTING',
    label: 'Update existing record',
    shortLabel: 'Update existing',
    description: 'Matches an existing GymOS record; fields or links will be updated safely.',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60',
    dotClass: 'bg-blue-500',
  },
  KEEP_EXISTING: {
    key: 'KEEP_EXISTING',
    label: 'Keep existing record unchanged',
    shortLabel: 'Keep unchanged',
    description: 'Skipped or deferred; existing GymOS data remains untouched.',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700',
    dotClass: 'bg-slate-400',
  },
  SKIP_DUPLICATE: {
    key: 'SKIP_DUPLICATE',
    label: 'Skip duplicate',
    shortLabel: 'Skip duplicate',
    description: 'Duplicate row detected in uploaded files or already imported.',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
    dotClass: 'bg-amber-500',
  },
  REQUIRES_REVIEW: {
    key: 'REQUIRES_REVIEW',
    label: 'Requires review',
    shortLabel: 'Requires review',
    description: 'Potential conflict or ambiguous match needs administrator review.',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/60',
    dotClass: 'bg-orange-500',
  },
  INVALID_BLOCKED: {
    key: 'INVALID_BLOCKED',
    label: 'Invalid or blocked',
    shortLabel: 'Invalid / blocked',
    description: 'Missing required data or hard validation failure blocks import.',
    badgeClass: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/60',
    dotClass: 'bg-red-500',
  },
};

export const DECISION_ORDER = [
  'CREATE_NEW',
  'UPDATE_EXISTING',
  'KEEP_EXISTING',
  'SKIP_DUPLICATE',
  'REQUIRES_REVIEW',
  'INVALID_BLOCKED',
];

const REVIEW_MATCH_STATUSES = new Set([
  'EXISTING_CONFLICT',
  'PIN_CONFLICT',
  'DEVICE_CONFLICT',
  'DEVICE_PIN_INCOMPATIBLE',
  'DEVICE_PIN_ALREADY_EXISTS',
  'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
  'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
  'STALE_DEVICE_ASSOCIATION',
  'SHARED_CONTACT_MATCH',
  'PLAN_CONFLICT',
  'MANUAL_REVIEW',
  'UNMATCHED_BIOMETRIC',
  'ARCHIVED_MATCH',
  'SUGGESTED_MATCH',
]);

const UPDATE_ACTIONS = new Set([
  'UPDATE_EXISTING',
  'MERGE_EXISTING',
  'LINK_EXISTING',
  'CONFIRM_MATCH',
  'RESTORE_ARCHIVED',
  'ASSOCIATE_DEVICE_USER',
]);

export function classifyRecordDecision(record) {
  if (!record) return 'REQUIRES_REVIEW';
  const val = String(record.validationStatus || '').toUpperCase();
  const match = String(record.matchStatus || '').toUpperCase();
  const action = String(record.resolutionAction || 'PENDING').toUpperCase();

  if (val === 'INVALID') return 'INVALID_BLOCKED';
  if (val === 'DUPLICATE') return 'SKIP_DUPLICATE';
  if (action === 'SKIP' || action === 'DEFER') {
    // Only report "Keep existing record unchanged" when a verified existing target profile exists.
    if (record.matchedClientProfileId || record.matchedEmployeeId) {
      return 'KEEP_EXISTING';
    }
    return match === 'SHARED_CONTACT_MATCH' ? 'REQUIRES_REVIEW' : 'SKIP_DUPLICATE';
  }
  if (action === 'PENDING' && REVIEW_MATCH_STATUSES.has(match)) return 'REQUIRES_REVIEW';
  if (
    UPDATE_ACTIONS.has(action) ||
    (record.matchedClientProfileId && action !== 'CREATE_NEW') ||
    (record.matchedEmployeeId && action !== 'CREATE_NEW')
  ) {
    return 'UPDATE_EXISTING';
  }
  return 'CREATE_NEW';
}

export function getRecordDecisionReason(record) {
  if (!record) return 'Record data unavailable.';
  const errs = Array.isArray(record.validationErrors) ? record.validationErrors.filter(Boolean) : [];
  const ev = Array.isArray(record.matchEvidence) ? record.matchEvidence.filter(Boolean) : [];
  const execErr = record.executionError ? [String(record.executionError)] : [];

  if (record.resolutionNote && record.resolvedAt) {
    return `${record.resolutionNote}`;
  }
  if (errs.length > 0) return errs[0];
  if (execErr.length > 0) return execErr[0];
  if (ev.length > 0) return ev[0];

  const dec = classifyRecordDecision(record);
  if (dec === 'SKIP_DUPLICATE') {
    const ref = record.duplicateOfFileName
      ? `${record.duplicateOfFileName}${record.duplicateOfRowNumber ? ` (row ${record.duplicateOfRowNumber})` : ''}`
      : 'an earlier row';
    return `Duplicate of ${ref}; skipped to prevent double import.`;
  }
  if (dec === 'KEEP_EXISTING') {
    return 'Skipped by administrator; existing GymOS record will remain unchanged.';
  }
  if (dec === 'INVALID_BLOCKED') {
    return 'Required field is missing or invalid; edit or skip this row before importing.';
  }
  if (dec === 'UPDATE_EXISTING') {
    return 'Matched an existing GymOS record; safe updates and linked history will be applied.';
  }
  if (dec === 'REQUIRES_REVIEW') {
    return 'Potential match or identifier conflict requires administrator review.';
  }
  return 'No conflicting record found in GymOS; a new record will be created.';
}

export function getDecisionMeta(decisionKey) {
  return DECISIONS[decisionKey] || DECISIONS.REQUIRES_REVIEW;
}

export const ISSUE_GROUP_META = {
  INVALID_FIELDS: {
    title: 'Invalid or Missing Required Fields',
    recommendation: 'Edit the missing/invalid field values directly or skip unusable rows.',
  },
  DUPLICATE_ROW: {
    title: 'Duplicate Rows',
    recommendation: 'Keep skipped to prevent duplicate members, memberships, or payments.',
  },
  BIOMETRIC_CONFLICT: {
    title: 'Biometric PIN & Device Conflicts',
    recommendation: 'Verify device ownership or assign a unique biometric PIN before importing.',
  },
  ID_CONFLICT: {
    title: 'Member / Record ID Conflicts',
    recommendation: 'Confirm whether this is the same person to link/merge, or assign a unique ID.',
  },
  ARCHIVED_MATCH: {
    title: 'Deleted Member Matches',
    recommendation: 'Restore the deleted profile to keep historical records, or skip.',
  },
  SHARED_PHONE: {
    title: 'Shared Phone Numbers (Needs Verification)',
    recommendation: 'Confirm identity — shared family phones with distinct IDs can be created separately.',
  },
  UNMATCHED_REF: {
    title: 'Unmatched Member References',
    recommendation: 'Link to the correct member by MEMBER ID or import the missing master member file.',
  },
  POSSIBLE_MATCH: {
    title: 'Possible Existing Matches',
    recommendation: 'Compare incoming vs existing fields and link, update, or create a new record.',
  },
  OTHER: {
    title: 'Other Issues Requiring Review',
    recommendation: 'Inspect record details and choose the safest resolution action.',
  },
};

export function groupKeyForIssue(record) {
  if (!record) return 'OTHER';
  const val = String(record.validationStatus || '').toUpperCase();
  const match = String(record.matchStatus || '').toUpperCase();

  if (val === 'INVALID') return 'INVALID_FIELDS';
  if (val === 'DUPLICATE') return 'DUPLICATE_ROW';
  if (
    [
      'PIN_CONFLICT',
      'DEVICE_CONFLICT',
      'DEVICE_PIN_INCOMPATIBLE',
      'DEVICE_PIN_ALREADY_EXISTS',
      'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
      'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
      'STALE_DEVICE_ASSOCIATION',
      'UNMATCHED_BIOMETRIC',
      'EXISTING_DEVICE_USER_MATCH',
    ].includes(match)
  ) {
    return 'BIOMETRIC_CONFLICT';
  }
  if (match === 'ARCHIVED_MATCH') return 'ARCHIVED_MATCH';
  if (match === 'SHARED_CONTACT_MATCH') return 'SHARED_PHONE';
  if (match === 'UNMATCHED_MEMBER') return 'UNMATCHED_REF';
  if (match === 'EXISTING_CONFLICT' || match === 'PLAN_CONFLICT') return 'ID_CONFLICT';
  if (match === 'SUGGESTED_MATCH' || match === 'MANUAL_REVIEW') return 'POSSIBLE_MATCH';
  return 'OTHER';
}

export const CATEGORY_LABELS = {
  MEMBERS: 'Members',
  ACTIVE_MEMBERS: 'Active Members',
  ALL_MEMBERS: 'All Members',
  MEMBERSHIPS: 'Memberships',
  MEMBERSHIP_PLANS: 'Membership Plans',
  EMPLOYEES: 'Employees',
  TRAINERS: 'Trainers',
  PAYMENTS: 'Payments',
  INVOICES: 'Invoices',
  REFUNDS: 'Refunds',
  FINANCIAL_COMBINED: 'Financial (Combined)',
  ATTENDANCE: 'Attendance',
  BIOMETRIC_MAPPINGS: 'Biometric Mappings',
};

export function formatCategoryLabel(cat) {
  const key = String(cat || 'MEMBERS').toUpperCase();
  return CATEGORY_LABELS[key] || key.replace(/_/g, ' ');
}

export function formatCurrency(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
}

export function formatShortDate(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * Maps the 6 explicit decision keys to backend listStagingRecords classification query params.
 */
export function decisionToBackendClassification(decisionKey) {
  switch (decisionKey) {
    case 'CREATE_NEW':
      return 'NEW_MEMBER';
    case 'UPDATE_EXISTING':
      return 'EXISTING_MATCH';
    case 'KEEP_EXISTING':
      return 'SKIPPED';
    case 'SKIP_DUPLICATE':
      return 'DUPLICATE';
    case 'REQUIRES_REVIEW':
      return 'NEEDS_REVIEW';
    case 'INVALID_BLOCKED':
      return 'INVALID';
    default:
      return '';
  }
}
