const DEFAULT_TIMEZONE = 'Asia/Kolkata';
const EXPIRING_SOON_DAYS = 7;

function resolveTimezone(branchOrTz = null, financeConfig = null) {
  if (typeof branchOrTz === 'string' && branchOrTz.trim()) {
    return branchOrTz.trim();
  }
  if (branchOrTz && typeof branchOrTz === 'object' && branchOrTz.timezone) {
    return String(branchOrTz.timezone).trim() || DEFAULT_TIMEZONE;
  }
  if (financeConfig?.defaults?.timezone) {
    return String(financeConfig.defaults.timezone).trim() || DEFAULT_TIMEZONE;
  }
  return DEFAULT_TIMEZONE;
}

function getDatePartsInTz(input = new Date(), tz = DEFAULT_TIMEZONE) {
  const date = input instanceof Date ? input : new Date(input);
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(safe);
  const [year, month, day] = dateStr.split('-').map(Number);
  return { year, month, day, dateStr };
}

function getTzOffsetMinutes(date, tz = DEFAULT_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    timeZoneName: 'shortOffset',
  }).formatToParts(date);
  const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT+05:30';
  const match = tzPart.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return 330; // +05:30 fallback
  const sign = match[1] === '-' ? -1 : 1;
  const hrs = Number(match[2] || 0);
  const mins = Number(match[3] || 0);
  return sign * (hrs * 60 + mins);
}

function startOfDayInTz(dateStr, tz = DEFAULT_TIMEZONE) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcGuess = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
  const offsetMins = getTzOffsetMinutes(utcGuess, tz);
  return new Date(utcGuess.getTime() - offsetMins * 60 * 1000);
}

function endOfDayInTz(dateStr, tz = DEFAULT_TIMEZONE) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcGuess = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
  const offsetMins = getTzOffsetMinutes(utcGuess, tz);
  return new Date(utcGuess.getTime() - offsetMins * 60 * 1000);
}

function addDaysToDateStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function daysBetweenDateStrs(fromStr, toStr) {
  const [y1, m1, d1] = fromStr.split('-').map(Number);
  const [y2, m2, d2] = toStr.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000));
}

function addCalendarMonthsToDateStr(dateStr, monthsToAdd) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + Number(monthsToAdd || 1);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  const dt = new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function calculateExpiryDateStr({ startDateStr, plan }) {
  const calendarTypes = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY'];
  const months = Number(plan?.durationMonths || 0);
  const days = Math.max(1, Number(plan?.durationDays || 30));

  if (calendarTypes.includes(plan?.planType) && months > 0) {
    const exclusiveEnd = addCalendarMonthsToDateStr(startDateStr, months);
    return addDaysToDateStr(exclusiveEnd, -1);
  }
  return addDaysToDateStr(startDateStr, days - 1);
}

function getEffectiveExpiryEnd(expiryDate, tz = DEFAULT_TIMEZONE) {
  if (!expiryDate) return null;
  const d = expiryDate instanceof Date ? expiryDate : new Date(expiryDate);
  if (Number.isNaN(d.getTime())) return null;
  const { dateStr } = getDatePartsInTz(d, tz);
  return endOfDayInTz(dateStr, tz);
}

function getEffectiveStart(startDate, tz = DEFAULT_TIMEZONE) {
  if (!startDate) return null;
  const d = startDate instanceof Date ? startDate : new Date(startDate);
  if (Number.isNaN(d.getTime())) return null;
  const { dateStr } = getDatePartsInTz(d, tz);
  return startOfDayInTz(dateStr, tz);
}

function formatExpiryLabel(daysDiff) {
  if (daysDiff === 0) return 'Expires today';
  if (daysDiff === 1) return '1 day remaining';
  if (daysDiff > 1) return `${daysDiff} days remaining`;
  const past = Math.abs(daysDiff);
  if (past === 1) return 'Expired 1 day ago';
  return `Expired ${past} days ago`;
}

/**
 * Single source of truth for timezone-aware membership validity.
 * Membership access remains valid THROUGH the entire expiry date (23:59:59.999 local gym time)
 * unless explicitly cancelled, frozen, paused, or pending payment.
 */
function evaluateMembershipValidity(
  membership,
  { timezone = DEFAULT_TIMEZONE, now = new Date(), expiringSoonDays = EXPIRING_SOON_DAYS } = {}
) {
  const tz = resolveTimezone(timezone);
  const nowDate = now instanceof Date ? now : new Date(now);
  const todayStr = getDatePartsInTz(nowDate, tz).dateStr;

  if (!membership) {
    return {
      effectiveStatus: 'EXPIRED',
      isValidToday: false,
      daysRemaining: 0,
      daysUntilExpiry: 0,
      expiryLabel: 'No membership',
      timezone: tz,
      todayDateStr: todayStr,
      startDateStr: null,
      expiryDateStr: null,
      effectiveStart: null,
      effectiveExpiryEnd: null,
    };
  }

  const rawStatus = String(membership.status || 'ACTIVE').toUpperCase();
  const isReversed = Boolean(membership.reversal?.isReversed);

  const startDateObj = membership.startDate ? new Date(membership.startDate) : null;
  const expiryDateObj = membership.expiryDate ? new Date(membership.expiryDate) : null;

  const startDateStr =
    startDateObj && !Number.isNaN(startDateObj.getTime())
      ? getDatePartsInTz(startDateObj, tz).dateStr
      : null;
  const expiryDateStr =
    expiryDateObj && !Number.isNaN(expiryDateObj.getTime())
      ? getDatePartsInTz(expiryDateObj, tz).dateStr
      : null;

  const effectiveStart = startDateStr ? startOfDayInTz(startDateStr, tz) : null;
  const effectiveExpiryEnd = expiryDateStr ? endOfDayInTz(expiryDateStr, tz) : null;

  const daysDiff = expiryDateStr ? daysBetweenDateStrs(todayStr, expiryDateStr) : -1;
  const daysRemaining = Math.max(0, daysDiff);

  if (isReversed || rawStatus === 'CANCELLED') {
    return {
      effectiveStatus: 'CANCELLED',
      isValidToday: false,
      daysRemaining: 0,
      daysUntilExpiry: daysDiff,
      expiryLabel: 'Cancelled',
      timezone: tz,
      todayDateStr: todayStr,
      startDateStr,
      expiryDateStr,
      effectiveStart,
      effectiveExpiryEnd,
    };
  }

  if (rawStatus === 'SUSPENDED') {
    return {
      effectiveStatus: 'SUSPENDED',
      isValidToday: false,
      daysRemaining: 0,
      daysUntilExpiry: daysDiff,
      expiryLabel: 'Suspended',
      timezone: tz,
      todayDateStr: todayStr,
      startDateStr,
      expiryDateStr,
      effectiveStart,
      effectiveExpiryEnd,
    };
  }

  if (rawStatus === 'FROZEN' || rawStatus === 'PAUSED') {
    return {
      effectiveStatus: 'FROZEN',
      isValidToday: false,
      daysRemaining,
      daysUntilExpiry: daysDiff,
      expiryLabel: rawStatus === 'PAUSED' ? 'Paused' : 'Frozen',
      timezone: tz,
      todayDateStr: todayStr,
      startDateStr,
      expiryDateStr,
      effectiveStart,
      effectiveExpiryEnd,
    };
  }

  if (rawStatus === 'PENDING' || rawStatus === 'PENDING_PAYMENT') {
    const isFuture = Boolean(effectiveStart && nowDate < effectiveStart);
    return {
      effectiveStatus: isFuture ? 'UPCOMING' : 'PENDING_PAYMENT',
      isValidToday: false,
      daysRemaining,
      daysUntilExpiry: daysDiff,
      expiryLabel: isFuture
        ? `Starts in ${daysBetweenDateStrs(todayStr, startDateStr)} day(s)`
        : 'Payment pending',
      timezone: tz,
      todayDateStr: todayStr,
      startDateStr,
      expiryDateStr,
      effectiveStart,
      effectiveExpiryEnd,
    };
  }

  if (!effectiveExpiryEnd || nowDate > effectiveExpiryEnd) {
    return {
      effectiveStatus: 'EXPIRED',
      isValidToday: false,
      daysRemaining: 0,
      daysUntilExpiry: daysDiff,
      expiryLabel: expiryDateStr ? formatExpiryLabel(daysDiff) : 'Expired',
      timezone: tz,
      todayDateStr: todayStr,
      startDateStr,
      expiryDateStr,
      effectiveStart,
      effectiveExpiryEnd,
    };
  }

  if (effectiveStart && nowDate < effectiveStart) {
    const startsInDays = Math.max(1, daysBetweenDateStrs(todayStr, startDateStr));
    return {
      effectiveStatus: 'UPCOMING',
      isValidToday: false,
      daysRemaining,
      daysUntilExpiry: daysDiff,
      expiryLabel: startsInDays === 1 ? 'Starts tomorrow' : `Starts in ${startsInDays} days`,
      timezone: tz,
      todayDateStr: todayStr,
      startDateStr,
      expiryDateStr,
      effectiveStart,
      effectiveExpiryEnd,
    };
  }

  const effectiveStatus = daysDiff <= expiringSoonDays ? 'EXPIRING_SOON' : 'ACTIVE';
  return {
    effectiveStatus,
    isValidToday: true,
    daysRemaining,
    daysUntilExpiry: daysDiff,
    expiryLabel: formatExpiryLabel(daysDiff),
    timezone: tz,
    todayDateStr: todayStr,
    startDateStr,
    expiryDateStr,
    effectiveStart,
    effectiveExpiryEnd,
  };
}

function getTodayBoundariesInTz(tz = DEFAULT_TIMEZONE, now = new Date()) {
  const resolvedTz = resolveTimezone(tz);
  const todayStr = getDatePartsInTz(now, resolvedTz).dateStr;
  return {
    timezone: resolvedTz,
    todayDateStr: todayStr,
    startOfToday: startOfDayInTz(todayStr, resolvedTz),
    endOfToday: endOfDayInTz(todayStr, resolvedTz),
    endOfExpiringSoonWindow: endOfDayInTz(addDaysToDateStr(todayStr, EXPIRING_SOON_DAYS), resolvedTz),
  };
}

module.exports = {
  DEFAULT_TIMEZONE,
  EXPIRING_SOON_DAYS,
  resolveTimezone,
  getDatePartsInTz,
  getTzOffsetMinutes,
  startOfDayInTz,
  endOfDayInTz,
  addDaysToDateStr,
  daysBetweenDateStrs,
  addCalendarMonthsToDateStr,
  calculateExpiryDateStr,
  getEffectiveExpiryEnd,
  getEffectiveStart,
  formatExpiryLabel,
  evaluateMembershipValidity,
  getTodayBoundariesInTz,
};
