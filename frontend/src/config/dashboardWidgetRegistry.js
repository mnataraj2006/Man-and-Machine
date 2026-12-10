export const DASHBOARD_KPI_CATEGORIES = [
  { id: 'membership', label: 'Membership', description: 'Enrollment, renewals, active/inactive members, and plan expiries' },
  { id: 'finance', label: 'Finance', description: 'Collections, pending balances, and payment counts' },
  { id: 'leads_staff', label: 'Leads / Staff', description: 'Enquiry pipeline, follow-ups, and staff attendance' },
];

export const DASHBOARD_WIDGET_DEFINITIONS = [
  // Membership (17)
  { key: 'todayMembershipCount', label: "Today's Membership Count", category: 'membership', description: 'Memberships created today', format: 'number', tone: 'neutral', route: '/admin/memberships' },
  { key: 'weekMembershipCount', label: "This Week's Membership Count", category: 'membership', description: 'Memberships created this week', format: 'number', tone: 'neutral', route: '/admin/memberships' },
  { key: 'monthMembershipCount', label: "This Month's Membership Count", category: 'membership', description: 'Memberships created this month', format: 'number', tone: 'neutral', route: '/admin/memberships' },
  { key: 'todayNewMembershipCount', label: "Today's New Membership Count", category: 'membership', description: 'First-time memberships purchased today', format: 'number', tone: 'emerald', route: '/admin/memberships' },
  { key: 'weekNewMembershipCount', label: "This Week's New Membership Count", category: 'membership', description: 'First-time memberships purchased this week', format: 'number', tone: 'emerald', route: '/admin/memberships' },
  { key: 'monthNewMembershipCount', label: "This Month's New Membership Count", category: 'membership', description: 'First-time memberships purchased this month', format: 'number', tone: 'emerald', route: '/admin/memberships' },
  { key: 'todayRenewalMembershipCount', label: "Today's Renewal Membership Count", category: 'membership', description: 'Membership renewals recorded today', format: 'number', tone: 'accent', route: '/admin/memberships' },
  { key: 'weekRenewalMembershipCount', label: "This Week's Renewal Membership Count", category: 'membership', description: 'Membership renewals recorded this week', format: 'number', tone: 'accent', route: '/admin/memberships' },
  { key: 'monthRenewalMembershipCount', label: "This Month's Renewal Membership Count", category: 'membership', description: 'Membership renewals recorded this month', format: 'number', tone: 'accent', route: '/admin/memberships' },
  { key: 'activeMemberCount', label: 'Active Member Count', category: 'membership', description: 'Members with valid active membership pass', format: 'number', tone: 'emerald', route: '/admin/clients?membershipStatus=ACTIVE' },
  { key: 'inactiveMemberCount', label: 'Inactive Member Count', category: 'membership', description: 'Registered clients without an active pass', format: 'number', tone: 'amber', route: '/admin/clients' },
  { key: 'presentMemberCount', label: 'Present Member Count', category: 'membership', description: 'Member check-ins recorded today', format: 'number', tone: 'accent', route: '/admin/attendance?datePreset=TODAY&eventType=CHECK_IN' },
  { key: 'totalMemberCount', label: 'Total Member Count', category: 'membership', description: 'Total registered gym clients', format: 'number', tone: 'neutral', route: '/admin/clients' },
  { key: 'membershipExpiryCount', label: 'Membership Expiry Count', category: 'membership', description: 'Expired members needing renewal', format: 'number', tone: 'amber', route: '/admin/memberships?status=EXPIRED' },
  { key: 'todayPlanExpiry', label: "Today's Plan Expiry", category: 'membership', description: 'Active plans expiring today', format: 'number', tone: 'amber', route: '/admin/memberships?status=EXPIRING_SOON' },
  { key: 'weekPlanExpiry', label: "This Week's Plan Expiry", category: 'membership', description: 'Active plans expiring this week', format: 'number', tone: 'amber', route: '/admin/memberships?status=EXPIRING_SOON' },
  { key: 'monthPlanExpiry', label: "This Month's Plan Expiry", category: 'membership', description: 'Active plans expiring this month', format: 'number', tone: 'amber', route: '/admin/memberships?status=EXPIRING_SOON' },

  // Finance (10)
  { key: 'todayCollection', label: "Today's Collection", category: 'finance', description: 'Confirmed paid collections today', format: 'currency', tone: 'emerald', route: '/admin/finance/collections/daily' },
  { key: 'weekCollection', label: "This Week's Collection", category: 'finance', description: 'Confirmed paid collections this week', format: 'currency', tone: 'emerald', route: '/admin/finance/collections/daily' },
  { key: 'monthCollection', label: "This Month's Collection", category: 'finance', description: 'Confirmed paid collections this month', format: 'currency', tone: 'emerald', route: '/admin/finance/collections/monthly' },
  { key: 'todayPendingCollection', label: "Today's Pending Collection", category: 'finance', description: 'Unpaid invoice balance created today', format: 'currency', tone: 'accent', route: '/admin/finance/invoices/today' },
  { key: 'weekPendingCollection', label: "This Week's Pending Collection", category: 'finance', description: 'Unpaid invoice balance created this week', format: 'currency', tone: 'accent', route: '/admin/finance/invoices' },
  { key: 'monthPendingCollection', label: "This Month's Pending Collection", category: 'finance', description: 'Unpaid invoice balance created this month', format: 'currency', tone: 'accent', route: '/admin/finance/invoices' },
  { key: 'pendingBalance', label: 'Pending Balance', category: 'finance', description: 'Total outstanding balance across invoices', format: 'currency', tone: 'accent', route: '/admin/finance/summary' },
  { key: 'todayCollectionCount', label: "Today's Collection Count", category: 'finance', description: 'Number of paid transactions today', format: 'number', tone: 'neutral', route: '/admin/payments' },
  { key: 'weekCollectionCount', label: "This Week's Collection Count", category: 'finance', description: 'Number of paid transactions this week', format: 'number', tone: 'neutral', route: '/admin/payments' },
  { key: 'monthCollectionCount', label: "This Month's Collection Count", category: 'finance', description: 'Number of paid transactions this month', format: 'number', tone: 'neutral', route: '/admin/payments' },

  // Leads / Staff (6)
  { key: 'todayLeadCount', label: "Today's Lead Count", category: 'leads_staff', description: 'New enquiries received today', format: 'number', tone: 'neutral', route: '/admin/clients' },
  { key: 'weekLeadCount', label: "This Week's Lead Count", category: 'leads_staff', description: 'New enquiries received this week', format: 'number', tone: 'neutral', route: '/admin/clients' },
  { key: 'monthLeadCount', label: "This Month's Lead Count", category: 'leads_staff', description: 'New enquiries received this month', format: 'number', tone: 'neutral', route: '/admin/clients' },
  { key: 'leadReminderCount', label: 'Lead Reminder Count', category: 'leads_staff', description: 'Open enquiries due for follow-up', format: 'number', tone: 'amber', route: '/admin/clients' },
  { key: 'presentStaffCount', label: 'Present Staff Count', category: 'leads_staff', description: 'Employees & trainers checked in today', format: 'number', tone: 'emerald', route: '/admin/employees' },
  { key: 'activeStaffCount', label: 'Active Staff Count', category: 'leads_staff', description: 'Total active employees & trainers', format: 'number', tone: 'neutral', route: '/admin/employees?status=ACTIVE' },
];

export const REMINDER_LIST_DEFINITIONS = [
  {
    key: 'membershipExpiry',
    label: 'Membership Expiry',
    description: 'Members whose membership is approaching expiry.',
    windowField: 'daysBefore',
    windowLabel: 'Days before',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'amber',
    route: '/admin/memberships',
  },
  {
    key: 'membershipExpiry7',
    label: 'Membership Expiry 7',
    description: 'Shorter urgent expiry window for immediate follow-ups.',
    windowField: 'daysBefore',
    windowLabel: 'Days before',
    defaultDays: 7,
    defaultLimit: 10,
    tone: 'amber',
    route: '/admin/memberships',
  },
  {
    key: 'pendingBalanceReminder',
    label: 'Pending Balance Reminder',
    description: 'Members with upcoming pending invoice balances.',
    windowField: 'daysBefore',
    windowLabel: 'Days before',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'accent',
    route: '/admin/finance/invoices',
  },
  {
    key: 'pendingBalanceOverdue',
    label: 'Pending Balance Overdue',
    description: 'Members with overdue pending invoice balances.',
    windowField: 'daysAfter',
    windowLabel: 'Days after',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'red',
    route: '/admin/finance/invoices',
  },
  {
    key: 'storePendingBalanceUpcomingReminder',
    label: 'Store Pending Balance Upcoming Reminder',
    description: 'Upcoming pending balances on store / other service invoices.',
    windowField: 'daysBefore',
    windowLabel: 'Days before',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'accent',
    route: '/admin/finance/invoices',
  },
  {
    key: 'storePendingBalanceOverdueReminder',
    label: 'Store Pending Balance Overdue Reminder',
    description: 'Overdue pending balances on store / other service invoices.',
    windowField: 'daysAfter',
    windowLabel: 'Days after',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'red',
    route: '/admin/finance/invoices',
  },
  {
    key: 'memberBirthday',
    label: 'Member Birthday',
    description: 'Active members with upcoming birthdays.',
    windowField: 'daysBefore',
    windowLabel: 'Days before',
    defaultDays: 1,
    defaultLimit: 10,
    tone: 'emerald',
    route: '/admin/clients',
  },
  {
    key: 'memberAnniversary',
    label: 'Member Anniversary',
    description: 'Active members celebrating their joining anniversary.',
    windowField: 'daysBefore',
    windowLabel: 'Days before',
    defaultDays: 1,
    defaultLimit: 10,
    tone: 'emerald',
    route: '/admin/clients',
  },
  {
    key: 'memberReminder',
    label: 'Member Reminder',
    description: 'Recent member-level reminders and alerts.',
    windowField: 'daysBefore',
    windowLabel: 'Days window',
    defaultDays: 1,
    defaultLimit: 10,
    tone: 'neutral',
    route: '/admin/notifications',
  },
  {
    key: 'generalReminder',
    label: 'General Reminder',
    description: 'General announcements and system reminders.',
    windowField: 'daysBefore',
    windowLabel: 'Days window',
    defaultDays: 1,
    defaultLimit: 10,
    tone: 'neutral',
    route: '/admin/notifications',
  },
  {
    key: 'leadReminder',
    label: 'Lead Reminder',
    description: 'Open enquiries with upcoming or due follow-ups.',
    windowField: 'daysBefore',
    windowLabel: 'Days before',
    defaultDays: 10,
    defaultLimit: 10,
    tone: 'amber',
    route: '/admin/clients',
  },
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
