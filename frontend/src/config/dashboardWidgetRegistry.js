export const DASHBOARD_KPI_CATEGORIES = [
  { id: 'members', label: 'Members', description: 'Member directory, active eligibility, and daily check-ins' },
  { id: 'memberships', label: 'Memberships', description: 'New plans, renewals, expirations, and membership counts' },
  { id: 'finance', label: 'Finance', description: 'Confirmed collections, outstanding balances, and transactions' },
  { id: 'staff_leads', label: 'Staff & Enquiries', description: 'Active staff, staff attendance, and enquiry follow-ups' },
];

export const DASHBOARD_WIDGET_DEFINITIONS = [
  // Members & Attendance
  { key: 'totalMemberCount', label: 'Total Members', category: 'members', description: 'Total registered gym member profiles', format: 'number', tone: 'neutral', route: '/admin/clients', recommended: true },
  { key: 'activeMemberCount', label: 'Active Members', category: 'members', description: 'Members with valid active membership pass', format: 'number', tone: 'emerald', route: '/admin/clients?membershipStatus=ACTIVE', recommended: true },
  { key: 'inactiveMemberCount', label: 'Inactive Members', category: 'members', description: 'Registered members without an active pass', format: 'number', tone: 'amber', route: '/admin/clients' },
  { key: 'presentMemberCount', label: "Today's Check-ins", category: 'members', description: 'Unique members checked in today', format: 'number', tone: 'accent', route: '/admin/attendance?datePreset=TODAY&eventType=CHECK_IN', recommended: true },

  // Memberships
  { key: 'membershipExpiryCount', label: 'Expired Memberships', category: 'memberships', description: 'Expired members needing renewal', format: 'number', tone: 'amber', route: '/admin/memberships?status=EXPIRED', recommended: true },
  { key: 'todayMembershipCount', label: "Today's Memberships", category: 'memberships', description: 'Memberships created today', format: 'number', tone: 'neutral', route: '/admin/memberships' },
  { key: 'weekMembershipCount', label: "This Week's Memberships", category: 'memberships', description: 'Memberships created this week', format: 'number', tone: 'neutral', route: '/admin/memberships' },
  { key: 'monthMembershipCount', label: "This Month's Memberships", category: 'memberships', description: 'Memberships created this month', format: 'number', tone: 'neutral', route: '/admin/memberships' },
  { key: 'todayNewMembershipCount', label: "Today's New Memberships", category: 'memberships', description: 'First-time memberships purchased today', format: 'number', tone: 'emerald', route: '/admin/memberships' },
  { key: 'weekNewMembershipCount', label: "This Week's New Memberships", category: 'memberships', description: 'First-time memberships purchased this week', format: 'number', tone: 'emerald', route: '/admin/memberships' },
  { key: 'monthNewMembershipCount', label: "This Month's New Memberships", category: 'memberships', description: 'First-time memberships purchased this month', format: 'number', tone: 'emerald', route: '/admin/memberships' },
  { key: 'todayRenewalMembershipCount', label: "Today's Renewals", category: 'memberships', description: 'Membership renewals recorded today', format: 'number', tone: 'accent', route: '/admin/memberships' },
  { key: 'weekRenewalMembershipCount', label: "This Week's Renewals", category: 'memberships', description: 'Membership renewals recorded this week', format: 'number', tone: 'accent', route: '/admin/memberships' },
  { key: 'monthRenewalMembershipCount', label: "This Month's Renewals", category: 'memberships', description: 'Membership renewals recorded this month', format: 'number', tone: 'accent', route: '/admin/memberships' },
  { key: 'todayPlanExpiry', label: 'Memberships Expiring Today', category: 'memberships', description: 'Active plans expiring today', format: 'number', tone: 'amber', route: '/admin/memberships?status=EXPIRING_SOON' },
  { key: 'weekPlanExpiry', label: 'Memberships Expiring This Week', category: 'memberships', description: 'Active plans expiring this week', format: 'number', tone: 'amber', route: '/admin/memberships?status=EXPIRING_SOON' },
  { key: 'monthPlanExpiry', label: 'Memberships Expiring This Month', category: 'memberships', description: 'Active plans expiring this month', format: 'number', tone: 'amber', route: '/admin/memberships?status=EXPIRING_SOON' },

  // Finance
  { key: 'todayCollection', label: "Today's Collections", category: 'finance', description: 'Confirmed paid collections today', format: 'currency', tone: 'emerald', route: '/admin/finance/collections/daily', requiredFeature: 'FINANCIAL_ANALYTICS' },
  { key: 'weekCollection', label: "This Week's Collections", category: 'finance', description: 'Confirmed paid collections this week', format: 'currency', tone: 'emerald', route: '/admin/finance/collections/daily', requiredFeature: 'FINANCIAL_ANALYTICS' },
  { key: 'monthCollection', label: "This Month's Collections", category: 'finance', description: 'Confirmed paid collections this month', format: 'currency', tone: 'emerald', route: '/admin/finance/collections/monthly', requiredFeature: 'FINANCIAL_ANALYTICS', recommended: true },
  { key: 'pendingBalance', label: 'Outstanding Payments', category: 'finance', description: 'Total unpaid balance across active invoices', format: 'currency', tone: 'accent', route: '/admin/finance/invoices', requiredFeature: 'FINANCIAL_ANALYTICS', recommended: true },
  { key: 'todayPendingCollection', label: "Today's Unpaid Invoices", category: 'finance', description: 'Unpaid invoice balance created today', format: 'currency', tone: 'accent', route: '/admin/finance/invoices/today', requiredFeature: 'FINANCIAL_ANALYTICS' },
  { key: 'weekPendingCollection', label: "This Week's Unpaid Invoices", category: 'finance', description: 'Unpaid invoice balance created this week', format: 'currency', tone: 'accent', route: '/admin/finance/invoices', requiredFeature: 'FINANCIAL_ANALYTICS' },
  { key: 'monthPendingCollection', label: "This Month's Unpaid Invoices", category: 'finance', description: 'Unpaid invoice balance created this month', format: 'currency', tone: 'accent', route: '/admin/finance/invoices', requiredFeature: 'FINANCIAL_ANALYTICS' },
  { key: 'todayCollectionCount', label: "Today's Payment Transactions", category: 'finance', description: 'Confirmed paid transactions today', format: 'number', tone: 'neutral', route: '/admin/payments', requiredFeature: 'FINANCIAL_ANALYTICS' },
  { key: 'weekCollectionCount', label: "This Week's Payment Transactions", category: 'finance', description: 'Confirmed paid transactions this week', format: 'number', tone: 'neutral', route: '/admin/payments', requiredFeature: 'FINANCIAL_ANALYTICS' },
  { key: 'monthCollectionCount', label: "This Month's Payment Transactions", category: 'finance', description: 'Confirmed paid transactions this month', format: 'number', tone: 'neutral', route: '/admin/payments', requiredFeature: 'FINANCIAL_ANALYTICS' },

  // Staff & Leads
  { key: 'activeStaffCount', label: 'Active Staff', category: 'staff_leads', description: 'Total active employees and trainers', format: 'number', tone: 'neutral', route: '/admin/employees?status=ACTIVE', recommended: true },
  { key: 'presentStaffCount', label: 'Staff Checked In Today', category: 'staff_leads', description: 'Employees and trainers checked in today', format: 'number', tone: 'emerald', route: '/admin/employees?status=ACTIVE' },
  { key: 'todayLeadCount', label: "Today's Enquiries", category: 'staff_leads', description: 'New enquiries received today', format: 'number', tone: 'neutral', route: '/admin/clients' },
  { key: 'weekLeadCount', label: "This Week's Enquiries", category: 'staff_leads', description: 'New enquiries received this week', format: 'number', tone: 'neutral', route: '/admin/clients' },
  { key: 'monthLeadCount', label: "This Month's Enquiries", category: 'staff_leads', description: 'New enquiries received this month', format: 'number', tone: 'neutral', route: '/admin/clients' },
  { key: 'leadReminderCount', label: 'Pending Lead Follow-ups', category: 'staff_leads', description: 'Open enquiries due for follow-up', format: 'number', tone: 'amber', route: '/admin/clients' },
];

/**
 * Consolidates all 33 KPI keys into 16 clean business metric groups.
 * Multi-period metrics expose Today / This Week / This Month toggles so gym owners
 * can enable one or multiple time periods without scrolling through repetitive cards.
 */
export const METRIC_GROUPS = [
  { id: 'totalMembers', category: 'members', label: 'Total Members', description: 'Total registered gym member profiles', recommended: true, key: 'totalMemberCount' },
  { id: 'activeMembers', category: 'members', label: 'Active Members', description: 'Members holding a valid active membership pass', recommended: true, key: 'activeMemberCount' },
  { id: 'inactiveMembers', category: 'members', label: 'Inactive Members', description: 'Registered members without an active membership', key: 'inactiveMemberCount' },
  { id: 'presentMembers', category: 'members', label: "Today's Check-ins", description: 'Unique members checked in today', recommended: true, key: 'presentMemberCount' },

  { id: 'expiredMemberships', category: 'memberships', label: 'Expired Memberships', description: 'Expired members needing renewal', recommended: true, key: 'membershipExpiryCount' },
  {
    id: 'membershipsCreated',
    category: 'memberships',
    label: 'Total Memberships Created',
    description: 'All membership assignments created in the chosen period',
    periods: [
      { period: 'today', label: 'Today', key: 'todayMembershipCount' },
      { period: 'week', label: 'This Week', key: 'weekMembershipCount' },
      { period: 'month', label: 'This Month', key: 'monthMembershipCount' },
    ],
  },
  {
    id: 'newMemberships',
    category: 'memberships',
    label: 'New Memberships',
    description: 'First-time memberships purchased in the chosen period',
    periods: [
      { period: 'today', label: 'Today', key: 'todayNewMembershipCount' },
      { period: 'week', label: 'This Week', key: 'weekNewMembershipCount' },
      { period: 'month', label: 'This Month', key: 'monthNewMembershipCount' },
    ],
  },
  {
    id: 'renewalMemberships',
    category: 'memberships',
    label: 'Membership Renewals',
    description: 'Renewals recorded in the chosen period',
    periods: [
      { period: 'today', label: 'Today', key: 'todayRenewalMembershipCount' },
      { period: 'week', label: 'This Week', key: 'weekRenewalMembershipCount' },
      { period: 'month', label: 'This Month', key: 'monthRenewalMembershipCount' },
    ],
  },
  {
    id: 'expiringPlans',
    category: 'memberships',
    label: 'Expiring Plans',
    description: 'Active plans scheduled to expire in the chosen period',
    periods: [
      { period: 'today', label: 'Today', key: 'todayPlanExpiry' },
      { period: 'week', label: 'This Week', key: 'weekPlanExpiry' },
      { period: 'month', label: 'This Month', key: 'monthPlanExpiry' },
    ],
  },

  {
    id: 'collections',
    category: 'finance',
    label: 'Confirmed Collections',
    description: 'Confirmed paid receipts in the chosen period',
    recommended: true,
    requiredFeature: 'FINANCIAL_ANALYTICS',
    periods: [
      { period: 'today', label: 'Today', key: 'todayCollection' },
      { period: 'week', label: 'This Week', key: 'weekCollection' },
      { period: 'month', label: 'This Month', key: 'monthCollection' },
    ],
  },
  { id: 'pendingBalance', category: 'finance', label: 'Outstanding Payments', description: 'Total unpaid balance across all active invoices', recommended: true, requiredFeature: 'FINANCIAL_ANALYTICS', key: 'pendingBalance' },
  {
    id: 'pendingInvoices',
    category: 'finance',
    label: 'Unpaid Invoices Created',
    description: 'Unpaid invoice balances generated in the chosen period',
    requiredFeature: 'FINANCIAL_ANALYTICS',
    periods: [
      { period: 'today', label: 'Today', key: 'todayPendingCollection' },
      { period: 'week', label: 'This Week', key: 'weekPendingCollection' },
      { period: 'month', label: 'This Month', key: 'monthPendingCollection' },
    ],
  },
  {
    id: 'paymentTransactions',
    category: 'finance',
    label: 'Payment Transactions',
    description: 'Number of confirmed paid transactions',
    requiredFeature: 'FINANCIAL_ANALYTICS',
    periods: [
      { period: 'today', label: 'Today', key: 'todayCollectionCount' },
      { period: 'week', label: 'This Week', key: 'weekCollectionCount' },
      { period: 'month', label: 'This Month', key: 'monthCollectionCount' },
    ],
  },

  { id: 'activeStaff', category: 'staff_leads', label: 'Active Staff', description: 'Total active employees and trainers', recommended: true, key: 'activeStaffCount' },
  { id: 'presentStaff', category: 'staff_leads', label: 'Staff Checked In Today', description: 'Employees and trainers checked in today', key: 'presentStaffCount' },
  {
    id: 'enquiries',
    category: 'staff_leads',
    label: 'New Enquiries',
    description: 'Walk-in and online enquiries received in the chosen period',
    periods: [
      { period: 'today', label: 'Today', key: 'todayLeadCount' },
      { period: 'week', label: 'This Week', key: 'weekLeadCount' },
      { period: 'month', label: 'This Month', key: 'monthLeadCount' },
    ],
  },
  { id: 'leadFollowUps', category: 'staff_leads', label: 'Pending Lead Follow-ups', description: 'Open enquiries due for follow-up', key: 'leadReminderCount' },
];

export const REMINDER_LIST_DEFINITIONS = [
  {
    key: 'membershipExpiry',
    category: 'membership',
    label: 'Upcoming Membership Expiry',
    description: 'Show members whose memberships expire within the configured window.',
    windowField: 'daysBefore',
    windowSentence: 'Show reminders for the next',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'amber',
    route: '/admin/memberships?status=EXPIRING_SOON',
  },
  {
    key: 'membershipExpiry7',
    category: 'membership',
    label: 'Urgent Membership Expiry',
    description: 'Shorter urgent expiry window for immediate renewal follow-ups.',
    windowField: 'daysBefore',
    windowSentence: 'Show reminders for the next',
    defaultDays: 7,
    defaultLimit: 10,
    tone: 'amber',
    route: '/admin/memberships?status=EXPIRING_SOON',
  },
  {
    key: 'pendingBalanceReminder',
    category: 'payment',
    label: 'Upcoming Outstanding Payments',
    description: 'Members with upcoming pending invoice balances.',
    windowField: 'daysBefore',
    windowSentence: 'Show reminders for the next',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'accent',
    route: '/admin/finance/invoices',
    requiredFeature: 'FINANCIAL_ANALYTICS',
  },
  {
    key: 'pendingBalanceOverdue',
    category: 'payment',
    label: 'Overdue Payments',
    description: 'Members with overdue pending invoice balances.',
    windowField: 'daysAfter',
    windowSentence: 'Show overdue records from the past',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'red',
    route: '/admin/finance/invoices',
    requiredFeature: 'FINANCIAL_ANALYTICS',
  },
  {
    key: 'storePendingBalanceUpcomingReminder',
    category: 'payment',
    label: 'Upcoming Store / Service Payments',
    description: 'Upcoming pending balances on store or other service invoices.',
    windowField: 'daysBefore',
    windowSentence: 'Show reminders for the next',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'accent',
    route: '/admin/finance/invoices',
    requiredFeature: 'FINANCIAL_ANALYTICS',
  },
  {
    key: 'storePendingBalanceOverdueReminder',
    category: 'payment',
    label: 'Overdue Store / Service Payments',
    description: 'Overdue pending balances on store or other service invoices.',
    windowField: 'daysAfter',
    windowSentence: 'Show overdue records from the past',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'red',
    route: '/admin/finance/invoices',
    requiredFeature: 'FINANCIAL_ANALYTICS',
  },
  {
    key: 'memberBirthday',
    category: 'engagement',
    label: 'Upcoming Birthdays',
    description: 'Active members with upcoming birthdays.',
    windowField: 'daysBefore',
    windowSentence: 'Show reminders for the next',
    defaultDays: 1,
    defaultLimit: 10,
    tone: 'emerald',
    route: '/admin/clients',
  },
  {
    key: 'memberAnniversary',
    category: 'engagement',
    label: 'Joining Anniversaries',
    description: 'Active members celebrating their gym joining anniversary.',
    windowField: 'daysBefore',
    windowSentence: 'Show reminders for the next',
    defaultDays: 1,
    defaultLimit: 10,
    tone: 'emerald',
    route: '/admin/clients',
  },
  {
    key: 'memberReminder',
    category: 'engagement',
    label: 'Member Notifications',
    description: 'Recent membership, payment, and trainer alerts.',
    windowField: 'daysBefore',
    windowSentence: 'Look back over the previous',
    defaultDays: 1,
    defaultLimit: 10,
    tone: 'neutral',
    route: '/admin/notifications',
  },
  {
    key: 'generalReminder',
    category: 'operational',
    label: 'General Announcements',
    description: 'General announcements and system notifications.',
    windowField: 'daysBefore',
    windowSentence: 'Look back over the previous',
    defaultDays: 1,
    defaultLimit: 10,
    tone: 'neutral',
    route: '/admin/notifications',
  },
  {
    key: 'leadReminder',
    category: 'operational',
    label: 'Lead Follow-ups',
    description: 'Open enquiries with upcoming or due follow-ups.',
    windowField: 'daysBefore',
    windowSentence: 'Show reminders for the next',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'amber',
    route: '/admin/clients',
  },
];

export const REMINDER_CATEGORIES = [
  { id: 'membership', label: 'Membership Reminders' },
  { id: 'payment', label: 'Payment Reminders' },
  { id: 'engagement', label: 'Member Engagement' },
  { id: 'operational', label: 'Operational Reminders' },
];

export const CHART_DEFINITIONS = [
  { key: 'revenueTrend', label: 'Collections Trend', description: 'Confirmed paid collections over the past 6 months', requiredFeature: 'FINANCIAL_ANALYTICS' },
  { key: 'membershipStatus', label: 'Membership Status', description: 'Donut breakdown of active, expired, frozen, paused, and pending memberships' },
  { key: 'attendanceTrend', label: 'Daily Attendance Trend', description: 'Daily unique member check-ins and scan volume' },
  { key: 'branchComparison', label: 'Branch Comparison', description: 'Cross-branch active members, check-ins, and collections (or single-branch overview)', multiBranchOnly: false },
];

export const SECTION_DEFINITIONS = [
  { key: 'financialOverview', label: 'Financial Overview Strip', description: 'Period collections, expenses, outstanding payments, and net operating income', requiredFeature: 'FINANCIAL_ANALYTICS' },
  { key: 'actionRequired', label: 'Action Required & Renewal List', description: 'Urgent expiries, overdue invoices, and offline device alerts' },
  { key: 'biometricHealth', label: 'Biometric & GymOS Connect Health', description: 'Device online/offline counts, bridge heartbeat, and sync queue', requiredFeature: 'BIOMETRIC_INTEGRATION' },
  { key: 'recentActivity', label: 'Recent Activity Feed', description: 'Chronological feed of registrations, payments, and check-ins' },
  { key: 'staffSummary', label: 'Staff & Operational Summary', description: 'Active trainers, active employees, registrations, and open enquiries' },
];

export const DEFAULT_DASHBOARD_VALUES_CLIENT = Object.freeze(
  DASHBOARD_WIDGET_DEFINITIONS.reduce((acc, item) => {
    acc[item.key] = ['activeMemberCount', 'presentMemberCount', 'totalMemberCount', 'membershipExpiryCount', 'monthCollection', 'pendingBalance', 'activeStaffCount'].includes(item.key);
    return acc;
  }, {})
);

export const DEFAULT_REMINDER_LISTS_CLIENT = Object.freeze(
  REMINDER_LIST_DEFINITIONS.reduce((acc, item) => {
    acc[item.key] = {
      enabled: item.key === 'membershipExpiry7' || item.key === 'pendingBalanceReminder',
      [item.windowField]: item.defaultDays,
      limit: item.defaultLimit,
    };
    return acc;
  }, {})
);

export const DEFAULT_CHARTS_CLIENT = Object.freeze({
  revenueTrend: true,
  membershipStatus: true,
  attendanceTrend: true,
  branchComparison: true,
  order: ['revenueTrend', 'membershipStatus', 'attendanceTrend', 'branchComparison'],
});

export const DEFAULT_SECTIONS_CLIENT = Object.freeze({
  financialOverview: true,
  actionRequired: true,
  biometricHealth: true,
  recentActivity: true,
  staffSummary: true,
});

export const DEFAULT_KPI_ORDER_CLIENT = Object.freeze([
  'totalMemberCount',
  'activeMemberCount',
  'presentMemberCount',
  'membershipExpiryCount',
  'monthCollection',
  'pendingBalance',
  'activeStaffCount',
]);

export const DEFAULT_REMINDER_ORDER_CLIENT = Object.freeze(
  REMINDER_LIST_DEFINITIONS.map((r) => r.key)
);

export const DASHBOARD_PRESETS = [
  {
    id: 'recommended',
    label: 'Recommended',
    description: 'Balanced daily overview of members, attendance, renewals, and collections.',
    enabledKpis: ['totalMemberCount', 'activeMemberCount', 'presentMemberCount', 'membershipExpiryCount', 'monthCollection', 'pendingBalance', 'activeStaffCount'],
    charts: { revenueTrend: true, membershipStatus: true, attendanceTrend: true, branchComparison: true },
    sections: { financialOverview: true, actionRequired: true, biometricHealth: true, recentActivity: true, staffSummary: true },
    enabledReminders: ['membershipExpiry7', 'pendingBalanceReminder'],
  },
  {
    id: 'operations',
    label: 'Operations',
    description: 'Focus on members, daily check-ins, renewals, expiries, and biometric devices.',
    enabledKpis: ['totalMemberCount', 'activeMemberCount', 'presentMemberCount', 'membershipExpiryCount', 'todayPlanExpiry', 'todayRenewalMembershipCount', 'activeStaffCount', 'presentStaffCount'],
    charts: { revenueTrend: false, membershipStatus: true, attendanceTrend: true, branchComparison: true },
    sections: { financialOverview: false, actionRequired: true, biometricHealth: true, recentActivity: true, staffSummary: true },
    enabledReminders: ['membershipExpiry7', 'membershipExpiry', 'leadReminder'],
  },
  {
    id: 'finance',
    label: 'Finance',
    description: 'Focus on collections, outstanding balances, transactions, and payment reminders.',
    enabledKpis: ['todayCollection', 'monthCollection', 'pendingBalance', 'monthCollectionCount', 'monthNewMembershipCount', 'monthRenewalMembershipCount'],
    charts: { revenueTrend: true, membershipStatus: true, attendanceTrend: false, branchComparison: true },
    sections: { financialOverview: true, actionRequired: true, biometricHealth: false, recentActivity: true, staffSummary: false },
    enabledReminders: ['pendingBalanceReminder', 'pendingBalanceOverdue'],
  },
  {
    id: 'minimal',
    label: 'Minimal',
    description: 'Essential business indicators only for a distraction-free workspace.',
    enabledKpis: ['totalMemberCount', 'activeMemberCount', 'presentMemberCount', 'membershipExpiryCount'],
    charts: { revenueTrend: true, membershipStatus: false, attendanceTrend: true, branchComparison: false },
    sections: { financialOverview: true, actionRequired: true, biometricHealth: false, recentActivity: false, staffSummary: false },
    enabledReminders: ['membershipExpiry7'],
  },
];
