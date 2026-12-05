export const SUPPORT_EMAIL = 'support@manandmachine.in';

export const COUNTRIES = [
  { name: 'India', code: 'IN', dialCode: '+91', currency: 'INR', timezone: 'Asia/Kolkata', postalLabel: 'PIN code', postalRegex: /^[1-9][0-9]{5}$/, phoneRegex: /^[6-9][0-9]{9}$/ },
  { name: 'United Arab Emirates', code: 'AE', dialCode: '+971', currency: 'USD', timezone: 'Asia/Dubai', postalLabel: 'Postal code', postalRegex: /^[A-Za-z0-9\s-]{3,10}$/, phoneRegex: /^[0-9]{7,12}$/ },
  { name: 'Singapore', code: 'SG', dialCode: '+65', currency: 'USD', timezone: 'Asia/Singapore', postalLabel: 'Postal code', postalRegex: /^[0-9]{6}$/, phoneRegex: /^[0-9]{8}$/ },
  { name: 'United Kingdom', code: 'GB', dialCode: '+44', currency: 'USD', timezone: 'Europe/London', postalLabel: 'Postcode', postalRegex: /^[A-Za-z0-9\s-]{4,10}$/, phoneRegex: /^[0-9]{9,11}$/ },
  { name: 'United States', code: 'US', dialCode: '+1', currency: 'USD', timezone: 'America/New_York', postalLabel: 'ZIP code', postalRegex: /^[0-9]{5}(-[0-9]{4})?$/, phoneRegex: /^[0-9]{10}$/ },
  { name: 'Australia', code: 'AU', dialCode: '+61', currency: 'USD', timezone: 'Australia/Sydney', postalLabel: 'Postcode', postalRegex: /^[0-9]{4}$/, phoneRegex: /^[0-9]{9,10}$/ },
  { name: 'Canada', code: 'CA', dialCode: '+1', currency: 'USD', timezone: 'America/Toronto', postalLabel: 'Postal code', postalRegex: /^[A-Za-z0-9\s-]{5,8}$/, phoneRegex: /^[0-9]{10}$/ },
];

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan',
  'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

export const GYM_CATEGORIES = [
  'Fitness & Strength',
  'CrossFit & Functional Training',
  'Bodybuilding & Powerlifting',
  'Yoga, Pilates & Wellness',
  'Martial Arts & Boxing',
  'Multi-Sport Fitness Club',
];

export const BILLING_INTERVALS = [
  { key: 'MONTHLY', label: 'Monthly', unit: 'month', months: 1, priceField: 'monthly' },
  { key: 'QUARTERLY', label: 'Quarterly', unit: 'quarter', months: 3, priceField: 'quarterly' },
  { key: 'HALF_YEARLY', label: 'Half-yearly', unit: '6 months', months: 6, priceField: 'halfYearly' },
  { key: 'ANNUAL', label: 'Annual', unit: 'year', months: 12, priceField: 'annual' },
];

export const FEATURE_LABELS = {
  GYM_ADMINISTRATION: 'Gym administration & portal',
  CLIENT_MANAGEMENT: 'Member directory & CRM',
  MEMBERSHIP_MANAGEMENT: 'Membership plans & renewals',
  ATTENDANCE_TRACKING: 'Daily attendance tracking',
  BIOMETRIC_INTEGRATION: 'Biometric ADMS & access control',
  FINANCIAL_ANALYTICS: 'Finance, GST invoices & expenses',
  EMPLOYEE_MANAGEMENT: 'Staff directory & roles',
  TRAINER_MANAGEMENT: 'Trainers & workout coaching',
  CLIENT_LOGIN: 'Member login credentials',
  CLIENT_PORTAL: 'Member web portal',
  CLIENT_SELF_REGISTRATION: 'Public member self-registration',
  WORKOUT_MANAGEMENT: 'Workout programs & sessions',
  FITNESS_PROGRESS: 'Body measurements & progress',
  SMS_NOTIFICATIONS: 'SMS notifications & alerts',
  WHATSAPP_NOTIFICATIONS: 'WhatsApp business alerts',
  EMAIL_NOTIFICATIONS: 'Email notifications',
  ADVANCED_REPORTS: 'Cross-branch analytics & reports',
  MULTI_BRANCH: 'Multi-branch management',
  API_ACCESS: 'API & hardware integrations',
  DATA_EXPORTS: 'CSV, Excel & PDF exports',
  CUSTOM_BRANDING: 'White-label gym branding',
};

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getCountryMeta(countryName = 'India') {
  return COUNTRIES.find((c) => c.name === countryName) || COUNTRIES[0];
}

export function formatMoney(amount, currency = 'INR') {
  const num = Number(amount || 0);
  const symbol = currency === 'USD' ? '$' : '₹';
  return `${symbol}${num.toLocaleString('en-IN')}`;
}

export function formatLimit(val, singular, plural) {
  if (val === -1 || val === null || val === undefined) return `Unlimited ${plural}`;
  const n = Number(val);
  return `${n.toLocaleString('en-IN')} ${n === 1 ? singular : plural}`;
}

export function suggestIndianStateFromPin(pin = '') {
  const clean = String(pin).replace(/\D/g, '');
  if (clean.length < 2) return '';
  const p2 = Number(clean.slice(0, 2));
  if (p2 === 11) return 'Delhi';
  if (p2 >= 12 && p2 <= 13) return 'Haryana';
  if (p2 >= 14 && p2 <= 16) return 'Punjab';
  if (p2 === 17) return 'Himachal Pradesh';
  if (p2 >= 18 && p2 <= 19) return 'Jammu and Kashmir';
  if (p2 >= 20 && p2 <= 28) return 'Uttar Pradesh';
  if (p2 >= 30 && p2 <= 34) return 'Rajasthan';
  if (p2 >= 36 && p2 <= 39) return 'Gujarat';
  if (p2 >= 40 && p2 <= 44) return 'Maharashtra';
  if (p2 >= 45 && p2 <= 48) return 'Madhya Pradesh';
  if (p2 === 49) return 'Chhattisgarh';
  if (p2 >= 50 && p2 <= 50) return 'Telangana';
  if (p2 >= 51 && p2 <= 53) return 'Andhra Pradesh';
  if (p2 >= 56 && p2 <= 59) return 'Karnataka';
  if (p2 >= 60 && p2 <= 64) return 'Tamil Nadu';
  if (p2 >= 67 && p2 <= 69) return 'Kerala';
  if (p2 >= 70 && p2 <= 74) return 'West Bengal';
  if (p2 >= 75 && p2 <= 77) return 'Odisha';
  if (p2 === 78) return 'Assam';
  if (p2 >= 80 && p2 <= 85) return 'Bihar';
  return '';
}

export function evaluatePassword(pwd = '') {
  const value = String(pwd || '');
  const checks = {
    minLength: value.length >= 8,
    hasLetter: /[a-zA-Z]/.test(value),
    hasNumber: /[0-9]/.test(value),
    hasSpecialOrUpper: /[A-Z]/.test(value) && /[^A-Za-z0-9]/.test(value),
  };
  const valid = checks.minLength && checks.hasLetter && checks.hasNumber;
  let score = 0;
  if (checks.minLength) score += 1;
  if (checks.hasLetter && checks.hasNumber) score += 1;
  if (value.length >= 12) score += 1;
  if (checks.hasSpecialOrUpper) score += 1;

  const label = !value
    ? ''
    : !valid
      ? 'Does not meet requirements'
      : score >= 4
        ? 'Strong password'
        : score >= 3
          ? 'Good password'
          : 'Acceptable password';

  return { valid, checks, score, label };
}

export const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function createDefaultOperatingSchedule() {
  return DAYS_OF_WEEK.map((day) => ({
    day,
    closed: false,
    is24Hours: false,
    periods:
      day === 'Sunday'
        ? [{ open: '06:00', close: '12:00' }]
        : [{ open: '05:30', close: '21:30' }],
  }));
}

export function formatScheduleSummary(schedule) {
  if (!Array.isArray(schedule) || schedule.length === 0) {
    return 'Mon-Sat: 5:30 AM - 9:30 PM | Sun: 6:00 AM - 12:00 PM';
  }
  return schedule
    .map((d) => {
      const short = d.day.slice(0, 3);
      if (d.closed) return `${short}: Closed`;
      if (d.is24Hours) return `${short}: 24 hours`;
      const pStr = (d.periods || []).map((p) => `${p.open}-${p.close}`).join(', ');
      return `${short}: ${pStr || 'Closed'}`;
    })
    .join(' | ');
}
