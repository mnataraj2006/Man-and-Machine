export const FEATURE_LABELS = {
  MEMBER_MANAGEMENT: 'Member directory & profiles',
  BILLING_INVOICING: 'Billing, invoices & GST receipts',
  ATTENDANCE_TRACKING: 'Attendance & check-in tracking',
  TRAINER_PORTAL: 'Trainer portal & client assignments',
  CLIENT_PORTAL: 'Member self-service portal',
  BIOMETRIC_ACCESS: 'ADMS biometric access control',
  MULTI_BRANCH: 'Multi-branch operations',
  ANALYTICS_REPORTS: 'Revenue & analytics reports',
  CUSTOM_BRANDING: 'Custom gym branding',
  API_ACCESS: 'API & webhook integrations',
};

export const formatLimit = (value, unit) => {
  if (value === null || value === undefined) return `Unlimited ${unit}`;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return `Unlimited ${unit}`;
  return `Up to ${num.toLocaleString('en-IN')} ${unit}`;
};

export const BILLING_INTERVALS = [
  { id: 'MONTHLY', label: 'Monthly', suffix: '/mo' },
  { id: 'QUARTERLY', label: 'Quarterly', suffix: '/quarter' },
  { id: 'HALF_YEARLY', label: 'Half-Yearly', suffix: '/6 mo' },
  { id: 'ANNUAL', label: 'Annual', suffix: '/yr' },
];

export const CORE_CAPABILITIES = [
  {
    id: 'members',
    title: 'Member management',
    description: 'Centralized profiles, documents, emergency contacts, and status history.',
  },
  {
    id: 'memberships',
    title: 'Membership automation',
    description: 'Plan assignments, renewals, freezes, and automated expiry status tracking.',
  },
  {
    id: 'biometric',
    title: 'Biometric attendance',
    description: 'ADMS-supported device sync with live check-in logs and access enforcement.',
  },
  {
    id: 'finance',
    title: 'Finance and billing',
    description: 'Collections, GST-ready invoices, expense ledgers, and outstanding dues.',
  },
  {
    id: 'branches',
    title: 'Multi-branch operations',
    description: 'Branch-scoped staff, revenue separation, and consolidated owner visibility.',
  },
];

export const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Register a member',
    detail: 'Capture profile, branch assignment, and contact details in seconds.',
  },
  {
    step: '02',
    title: 'Assign a membership',
    detail: 'Select plan duration, start date, and applicable trainer allocation.',
  },
  {
    step: '03',
    title: 'Record payment',
    detail: 'Log payment mode, generate an invoice, and settle ledger balances.',
  },
  {
    step: '04',
    title: 'Configure biometric enrollment',
    detail: 'Sync user ID to ADMS-supported biometric hardware when applicable.',
  },
  {
    step: '05',
    title: 'Track attendance',
    detail: 'Monitor real-time check-ins, expired access blocks, and peak hours.',
  },
  {
    step: '06',
    title: 'View business reports',
    detail: 'Inspect branch collections, active renewals, and monthly cashflow.',
  },
];

export const ONBOARDING_STEPS = [
  {
    number: '01',
    title: 'Create your gym workspace',
    description: 'Register your organization, configure branches, and select the subscription plan that matches your scale.',
    caption: 'Isolated tenant workspace provisioned automatically',
  },
  {
    number: '02',
    title: 'Configure plans & staff roles',
    description: 'Set up membership packages, pricing tiers, and invite trainers or front-desk managers with scoped permissions.',
    caption: 'Role-based access across Owner, Trainer & Staff',
  },
  {
    number: '03',
    title: 'Onboard members & devices',
    description: 'Add members, issue invoices, and connect ADMS-supported biometric terminals per branch when enabled.',
    caption: 'Direct member portal access + ADMS device sync',
  },
  {
    number: '04',
    title: 'Run daily operations with clarity',
    description: 'Track attendance, overdue renewals, trainer schedules, and branch revenue from one unified system.',
    caption: 'Real-time operational & financial visibility',
  },
];

export const SECURITY_ITEMS = [
  {
    title: 'Strict tenant isolation',
    description: 'Every gym organization operates in an isolated tenant boundary. Queries, member records, and financial ledgers are scoped strictly to your tenant.',
  },
  {
    title: 'Role-based access control',
    description: 'Separate portals and permission guards for Gym Owners, Branch Staff, Trainers, and Members prevent unauthorized actions.',
  },
  {
    title: 'Branch-scoped operations',
    description: 'Assign managers and trainers to specific branches so staff only see and act on members within their authorized location.',
  },
  {
    title: 'Subscription entitlement enforcement',
    description: 'Feature access, member limits, and branch quotas are enforced consistently at both the API and workspace UI layers.',
  },
  {
    title: 'Biometric integration architecture',
    description: 'ADMS-supported hardware communicates with branch-linked device records, logging access events and respecting active membership status.',
  },
];

export const LANDING_FAQS = [
  {
    q: 'How does multi-tenant workspace isolation work?',
    a: 'Each gym registers its own isolated tenant workspace with separate members, invoices, branches, staff roles, and attendance logs.',
  },
  {
    q: 'Can we manage multiple branches under one account?',
    a: 'Yes, when multi-branch support is included in your subscription plan, you can create and switch between branches while keeping branch-level data scoped.',
  },
  {
    q: 'Which biometric devices are supported?',
    a: 'Plans with biometric access support compatible eSSL / ZKTeco ADMS-protocol attendance and access-control devices.',
  },
  {
    q: 'Do trainers and members get their own portals?',
    a: 'Yes. Trainers have a dedicated portal for assigned members, workouts, and attendance, while members get self-service access to plans, invoices, and progress.',
  },
  {
    q: 'How are subscription plans and billing intervals handled?',
    a: 'Plans are configured dynamically with Monthly, Quarterly, Half-Yearly, and Annual billing options. You can compare exact pricing and limits directly in the Pricing section.',
  },
  {
    q: 'How quickly can a gym get started?',
    a: 'Choose a plan, complete gym registration, and your owner workspace is provisioned immediately so you can configure branches, plans, and members.',
  },
];
