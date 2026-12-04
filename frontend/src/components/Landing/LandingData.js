export const FEATURE_LABELS = {
  MEMBER_MANAGEMENT: 'Member & membership management',
  BILLING_INVOICING: 'INR billing & invoice history',
  ATTENDANCE_TRACKING: 'Attendance & check-in tracking',
  TRAINER_PORTAL: 'Trainer portal & client rosters',
  CLIENT_PORTAL: 'Member self-service portal',
  BIOMETRIC_ACCESS: 'Biometric terminal attendance sync',
  MULTI_BRANCH: 'Multi-branch analytics & role access',
  ANALYTICS_REPORTS: 'Centralized finance & expense reports',
  CUSTOM_BRANDING: 'Custom gym branding',
  API_ACCESS: 'API & webhook integrations',
};

export const formatLimit = (value, unit) => {
  if (value === null || value === undefined) return 'Unlimited';
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 'Unlimited';
  if (unit === 'Branches' && num === 1) return '1 Branch';
  return `Up to ${num.toLocaleString('en-IN')}`;
};

export const BILLING_INTERVALS = [
  { id: 'MONTHLY', label: 'Monthly', suffix: '/ month' },
  { id: 'QUARTERLY', label: 'Quarterly', suffix: '/ quarter' },
  { id: 'HALF_YEARLY', label: 'Half-yearly', suffix: '/ 6 months' },
  { id: 'ANNUAL', label: 'Annually', suffix: '/ year' },
];

export const CORE_CAPABILITIES = [
  { icon: 'badge', title: 'Member management' },
  { icon: 'event_repeat', title: 'Membership automation' },
  { icon: 'sensor_occupied', title: 'Biometric attendance' },
  { icon: 'account_balance_wallet', title: 'Finance and billing' },
  { icon: 'hub', title: 'Multi-branch operations' },
];

export const WORKFLOW_STAGES = [
  {
    stage: 'Stage 01',
    shortNum: '01',
    icon: 'person_add',
    title: 'Register member',
    detail: 'Capture member details and branch assignment once.',
    highlight: 'start',
  },
  {
    stage: 'Stage 02',
    shortNum: '02',
    icon: 'assignment_turned_in',
    title: 'Assign membership',
    detail: 'Attach plan duration, access rules, and trainer.',
  },
  {
    stage: 'Stage 03',
    shortNum: '03',
    icon: 'payments',
    title: 'Collect payment',
    detail: 'Record INR payment and generate instant invoice.',
  },
  {
    stage: 'Stage 04',
    shortNum: '04',
    icon: 'face_retouching_natural',
    title: 'Biometric enrollment',
    detail: 'Sync member profile to branch facial terminal.',
  },
  {
    stage: 'Stage 05',
    shortNum: '05',
    icon: 'fact_check',
    title: 'Track attendance',
    detail: 'Verify eligibility and log real-time check-ins.',
  },
  {
    stage: 'Stage 06',
    shortNum: '06',
    icon: 'analytics',
    title: 'View reports',
    detail: 'Monitor renewals, revenue, and branch growth.',
    highlight: 'end',
  },
];

export const ONBOARDING_STEPS = [
  {
    num: '01',
    title: 'Choose your subscription.',
    detail: 'Pick the plan and billing interval that fits your member count and branch footprint.',
    mobileDetail: 'Select your plan and billing cycle.',
    accent: 'primary',
  },
  {
    num: '02',
    title: 'Register your gym.',
    detail: 'Create your dedicated multi-tenant workspace with your business name and GST details.',
    mobileDetail: 'Set up your isolated tenant workspace.',
    accent: 'graphite',
  },
  {
    num: '03',
    title: 'Configure your branches, staff and devices.',
    detail: 'Add locations, invite trainers with role permissions, and pair biometric terminals.',
    mobileDetail: 'Add locations, roles, and terminals.',
    accent: 'graphite',
  },
  {
    num: '04',
    title: 'Start managing your business.',
    detail: 'Onboard members, collect INR payments, and track attendance in real time.',
    mobileDetail: 'Run daily operations from one system.',
    accent: 'rose',
  },
];

export const SECURITY_CARDS = [
  {
    icon: 'workspaces',
    title: 'Tenant-level data isolation',
    detail: 'Each gym business operates in its own isolated tenant workspace.',
  },
  {
    icon: 'admin_panel_settings',
    title: 'Role-based permissions',
    detail: 'Control what owners, branch managers, trainers, and desk staff can view or edit.',
  },
  {
    icon: 'location_city',
    title: 'Branch-level access control',
    detail: 'Scope staff and biometric devices strictly to their assigned gym branches.',
  },
  {
    icon: 'tune',
    title: 'Subscription-based feature access',
    detail: 'Modules and capacity limits unlock cleanly with your active subscription plan.',
  },
];

export const LANDING_FAQS = [
  {
    q: 'What is GymOS?',
    a: 'GymOS is an all-in-one, multi-tenant gym management operating system built for independent gym owners, fitness businesses, and multi-branch gym chains to manage members, memberships, INR billing, biometric attendance, and staff.',
  },
  {
    q: 'How do I register my gym?',
    a: 'Click Register your gym, choose a subscription plan and billing interval, enter your gym details, and set up your branches, staff roles, and devices in minutes.',
  },
  {
    q: 'Can I manage multiple branches?',
    a: 'Yes. GymOS lets you compare branch performance, track branch-specific revenue and attendance, and assign staff access per location from a single owner account.',
  },
  {
    q: 'Does GymOS support biometric attendance?',
    a: 'Yes. Supported wall-mounted facial recognition terminals connect directly to GymOS to record check-ins and check-outs and verify active membership eligibility.',
  },
  {
    q: 'Can my members access their own accounts?',
    a: 'Yes. Members can sign in via the Join your gym link to view their active membership details, attendance logs, workout information, and renewal options.',
  },
  {
    q: 'Can I upgrade my subscription?',
    a: 'Yes. You can upgrade your GymOS subscription anytime as your member base or branch count grows.',
  },
];
