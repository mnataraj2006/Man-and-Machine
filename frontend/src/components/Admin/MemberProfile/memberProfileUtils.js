export const ENUM_LABELS = {
  NOT_CREATED: 'Not created',
  NOT_CONFIGURED: 'Not configured',
  PENDING_SYNC: 'Sync pending',
  DEVICE_USER_MAPPED: 'User mapped',
  PENDING_VERIFICATION: 'Awaiting enrollment',
  LINKED: 'User registered',
  VERIFIED: 'Enrolled',
  SYNCHRONIZED: 'Synchronized',
  IN_PROGRESS: 'Syncing',
  QUEUED: 'Queued',
  AWAITING_DEVICE: 'Awaiting device',
  MAPPING_ONLY: 'Mapped only',
  NOT_SYNCED: 'Not synced',
  ERROR: 'Sync failed',
  FAILED: 'Failed',
  ADMIN_REGISTERED: 'Admin registered',
  WALK_IN: 'Walk-in',
  PORTAL: 'Portal registration',
  MIGRATION: 'Migrated',
  IMPORTED: 'Imported',
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  SUSPENDED: 'Suspended',
  EXPIRED: 'Expired',
  FROZEN: 'Frozen',
  CANCELLED: 'Cancelled',
  UPCOMING: 'Upcoming',
  UPGRADED: 'Upgraded',
  NO_MEMBERSHIP: 'No membership',
  PENDING_ACTIVATION: 'Pending activation',
  PAID: 'Paid',
  PARTIAL: 'Partially paid',
  PARTIALLY_PAID: 'Partially paid',
  UNPAID: 'Unpaid',
  PENDING: 'Pending',
  PENDING_APPROVAL: 'Pending approval',
  REFUNDED: 'Refunded',
  REJECTED: 'Rejected',
  FREE: 'Free',
  NOT_RECORDED: 'Not recorded',
  COMPLETED: 'Completed',
  GRANTED: 'Granted',
  DENIED: 'Denied',
  ONLINE: 'Online',
  OFFLINE: 'Offline',
  UNKNOWN: 'Unknown',
};

const EVENT_TITLE_MAP = {
  DEVICE_USER_SYNC_QUEUED: 'Device synchronization requested',
  DEVICE_USER_SYNC_COMPLETED: 'Device synchronization completed',
  DEVICE_USER_SYNC_FAILED: 'Device synchronization failed',
  DEVICE_USER_CREATED: 'Biometric user created on device',
  DEVICE_USER_UPDATED: 'Biometric user updated on device',
  DEVICE_USER_DELETED: 'Biometric user removed from device',
  AUTO_BIOMETRIC_ENROLLMENT_INITIATED: 'Biometric enrollment initiated',
  BIOMETRIC_ENROLLMENT_COMPLETED: 'Biometric enrollment completed',
  BIOMETRIC_ENROLLMENT_VERIFIED: 'Biometric enrollment verified',
  BIOMETRIC_ACCESS_GRANTED: 'Biometric access enabled',
  BIOMETRIC_ACCESS_REVOKED: 'Biometric access disabled',
  BIOMETRIC_ACCESS_SYNCED: 'Biometric access synchronized',
  MANUAL_MEMBER_PROFILE_SYNC: 'Manual biometric sync requested',
  MEMBERSHIP_RENEWED: 'Membership renewed',
  MEMBERSHIP_CREATED: 'Membership assigned',
  MEMBERSHIP_ACTIVE: 'Membership activated',
  MEMBERSHIP_EXPIRED: 'Membership expired',
  MEMBERSHIP_FROZEN: 'Membership frozen',
  MEMBERSHIP_RESUMED: 'Membership resumed',
  MEMBERSHIP_CANCELLED: 'Membership cancelled',
  MEMBERSHIP_UPGRADED: 'Membership upgraded',
  PAYMENT_RECEIVED: 'Payment received',
  PAYMENT_PAID: 'Payment verified',
  PAYMENT_PENDING: 'Payment pending',
  PAYMENT_PENDING_APPROVAL: 'Payment awaiting approval',
  PAYMENT_FAILED: 'Payment failed',
  PAYMENT_REFUNDED: 'Payment refunded',
  REFUND: 'Refund processed',
  MEMBER_REGISTERED: 'Member registered',
  CHECK_IN: 'Checked in',
  CHECK_OUT: 'Checked out',
  MIGRATION: 'Imported via migration',
};

export const humanizeEnum = (val, fallback = 'Not provided') => {
  if (!val) return fallback;
  const key = String(val).trim().toUpperCase();
  if (ENUM_LABELS[key]) return ENUM_LABELS[key];
  return String(val)
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
};

export const humanizeEventTitle = (rawTitle, type) => {
  if (type) {
    const typeKey = String(type).trim().toUpperCase();
    if (EVENT_TITLE_MAP[typeKey]) return EVENT_TITLE_MAP[typeKey];
  }
  const text = String(rawTitle || '').trim();
  if (!text) return 'Activity recorded';
  const normalizedKey = text.toUpperCase().replace(/\s+/g, '_');
  if (EVENT_TITLE_MAP[normalizedKey]) return EVENT_TITLE_MAP[normalizedKey];
  // If it looks like an ALL_CAPS_CODE, humanize it cleanly
  if (/^[A-Z0-9_]+$/.test(text) && text.includes('_')) {
    return text
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return text;
};

export const sanitizeApiError = (rawMessage, fallback = 'Unable to load information. Please try again.') => {
  const msg = String(rawMessage || '').trim();
  if (!msg) return fallback;
  if (/strictpopulate|cannot populate path|mongoose|mongodb|mongoserver|cast to objectid|e11000|stack trace/i.test(msg)) {
    return fallback;
  }
  return msg;
};

export const fmtDate = (d, tz) => {
  if (!d) return '—';
  try {
    return new Date(d).toLocaleDateString('en-IN', {
      ...(tz ? { timeZone: tz } : {}),
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
};

export const fmtTime = (d, tz) => {
  if (!d) return '—';
  try {
    return new Date(d).toLocaleTimeString('en-IN', {
      ...(tz ? { timeZone: tz } : {}),
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
};

export const fmtDateTime = (d, tz) => {
  if (!d) return 'Not recorded';
  try {
    return new Date(d).toLocaleString('en-IN', {
      ...(tz ? { timeZone: tz } : {}),
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Not recorded';
  }
};

export const fmtMoney = (amount, sym = '₹') =>
  `${sym}${Number(amount ?? 0).toLocaleString('en-IN')}`;

export const fmtDays = (n) => {
  const count = Number(n || 0);
  return `${count} ${count === 1 ? 'day' : 'days'}`;
};

export const valOrDash = (v) =>
  v !== null && v !== undefined && String(v).trim() !== '' ? String(v) : '—';

export const statusBadgeClass = (status) => {
  const key = String(status || '').trim().toUpperCase();
  switch (key) {
    case 'ACTIVE':
    case 'PAID':
    case 'COMPLETED':
    case 'SYNCHRONIZED':
    case 'VERIFIED':
    case 'ENROLLED':
    case 'GRANTED':
    case 'ONLINE':
      return 'bg-emerald-500/10 text-[var(--success)] border-emerald-500/25';
    case 'EXPIRING_SOON':
    case 'EXPIRED':
    case 'PARTIAL':
    case 'PARTIALLY_PAID':
    case 'PENDING':
    case 'PENDING_APPROVAL':
    case 'PENDING_SYNC':
    case 'QUEUED':
    case 'IN_PROGRESS':
    case 'AWAITING_DEVICE':
    case 'DEVICE_USER_MAPPED':
      return 'bg-amber-500/10 text-[var(--warning)] border-amber-500/25';
    case 'FROZEN':
    case 'UPCOMING':
    case 'UPGRADED':
    case 'MIGRATION':
    case 'IMPORTED':
    case 'LINKED':
      return 'bg-sky-500/10 text-[var(--info)] border-sky-500/25';
    case 'CANCELLED':
    case 'FAILED':
    case 'ERROR':
    case 'REJECTED':
    case 'REFUNDED':
    case 'SUSPENDED':
    case 'DENIED':
    case 'OFFLINE':
      return 'bg-red-500/10 text-[var(--danger)] border-red-500/25';
    default:
      return 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]';
  }
};

export const computeValidityProgress = (startDate, expiryDate, status) => {
  if (!startDate || !expiryDate) return 0;
  const key = String(status || '').toUpperCase();
  if (key === 'EXPIRED' || key === 'CANCELLED') return 100;
  const start = new Date(startDate).getTime();
  const end = new Date(expiryDate).getTime();
  const now = Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  const pct = ((now - start) / (end - start)) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
};
