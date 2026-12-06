export const FEATURE_LABELS = {
  GYM_ADMINISTRATION: 'Gym workspace & administration',
  CLIENT_MANAGEMENT: 'Member management',
  MEMBER_MANAGEMENT: 'Member management',
  MEMBERSHIP_MANAGEMENT: 'Memberships and renewals',
  BILLING_INVOICING: 'Payments and invoicing',
  FINANCIAL_ANALYTICS: 'Payments, invoices and expenses',
  ATTENDANCE_TRACKING: 'Attendance tracking',
  BIOMETRIC_INTEGRATION: 'Biometric attendance',
  BIOMETRIC_ACCESS: 'Biometric attendance',
  TRAINER_MANAGEMENT: 'Staff and trainer management',
  TRAINER_PORTAL: 'Trainer portal',
  EMPLOYEE_MANAGEMENT: 'Employee role management',
  CLIENT_PORTAL: 'Member self-service portal',
  CLIENT_LOGIN: 'Member account access',
  CLIENT_SELF_REGISTRATION: 'Online member registration',
  MULTI_BRANCH: 'Multi-branch management',
  ANALYTICS_REPORTS: 'Financial & operational reports',
  ADVANCED_REPORTS: 'Advanced reports',
  WHATSAPP_NOTIFICATIONS: 'WhatsApp automation',
  CUSTOM_BRANDING: 'White-label branding',
  API_ACCESS: 'API & webhook integrations',
};

export const formatLimit = (value, unit) => {
  if (value === null || value === undefined) return 'Unlimited';
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 'Unlimited';
  if (unit === 'Branches' && num === 1) return '1 Branch';
  if (unit === 'Branches') return `Up to ${num.toLocaleString('en-IN')} branches`;
  return `Up to ${num.toLocaleString('en-IN')}`;
};

export const BILLING_INTERVALS = [
  { id: 'MONTHLY', label: 'Monthly', suffix: '/ month' },
  { id: 'QUARTERLY', label: 'Quarterly', suffix: '/ quarter' },
  { id: 'HALF_YEARLY', label: 'Half-yearly', suffix: '/ 6 months' },
  { id: 'ANNUAL', label: 'Annually', suffix: '/ year' },
];

export const LANDING_FAQS = [
  {
    q: 'Can I use GymOS for a single gym?',
    a: 'Yes. GymOS supports independent gyms and eligible multi-branch businesses.',
  },
  {
    q: 'Can I connect my existing biometric machine?',
    a: 'GymOS supports compatible biometric terminals through GymOS Connect. Compatibility depends on the device and configuration.',
  },
  {
    q: 'Can members access their own accounts?',
    a: 'Yes, member self-service features are available with eligible subscription plans.',
  },
  {
    q: 'Can I upgrade my subscription later?',
    a: 'Yes. You can upgrade your subscription anytime from your billing settings, with the new plan taking effect after checkout verification.',
  },
  {
    q: 'How do I get started?',
    a: 'Choose a subscription, register your gym and complete the initial setup.',
  },
];
