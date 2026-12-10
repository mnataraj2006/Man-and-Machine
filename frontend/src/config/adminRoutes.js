/**
 * Canonical GymOS Admin Portal route paths and query-parameter URL builder.
 * Keep all Admin navigation targets synchronized with `frontend/src/App.jsx`.
 *
 * Supported deep-link query parameter contracts:
 * - `/admin/clients`: `?search=<term>`, `?add=1`, `?membershipStatus=ACTIVE|EXPIRED|...`, `?planName=<name>`
 * - `/admin/memberships`: `?status=ACTIVE|EXPIRED|PENDING|FROZEN|PAUSED|CANCELLED|PENDING_PAYMENT`, `?expiryWindow=7d|today`, `?search=<term>`
 * - `/admin/attendance`: `?datePreset=TODAY|YESTERDAY|LAST_7|THIS_MONTH`, `?eventType=CHECK_IN|CHECK_OUT`, `?search=<term>`
 * - `/admin/biometric`: `?tab=devices|enrollments|access-control|attendance|diagnostics|bridge|sync`, `?status=ONLINE|OFFLINE|SYNCING`
 * - `/admin/employees`: `?status=ACTIVE|INACTIVE|SUSPENDED`
 * - `/admin/trainers`: `?status=ACTIVE|INACTIVE|PENDING`
 */
export const ADMIN_ROUTES = {
  DASHBOARD: '/admin/dashboard',
  CLIENTS: '/admin/clients',
  MEMBERSHIP_PLANS: '/admin/membership-plans',
  MEMBERSHIPS: '/admin/memberships',
  ATTENDANCE: '/admin/attendance',
  BIOMETRIC: '/admin/biometric',
  MIGRATION: '/admin/migration',
  PAYMENTS: '/admin/payments',
  FINANCE: '/admin/finance',
  FINANCE_SUMMARY: '/admin/finance/summary',
  FINANCE_CASH_APPROVALS: '/admin/finance/cash-approvals',
  FINANCE_INVOICES: '/admin/finance/invoices',
  FINANCE_INVOICES_TODAY: '/admin/finance/invoices/today',
  FINANCE_COLLECTIONS_DAILY: '/admin/finance/collections/daily',
  FINANCE_COLLECTIONS_MONTHLY: '/admin/finance/collections/monthly',
  FINANCE_EXPENSES: '/admin/finance/expenses',
  FINANCE_CONFIG: '/admin/finance/config',
  REPORTS: '/admin/reports',
  BRANCHES: '/admin/branches',
  TRAINERS: '/admin/trainers',
  EMPLOYEES: '/admin/employees',
  NOTIFICATIONS: '/admin/notifications',
  WHATSAPP: '/admin/settings/whatsapp',
  WHATSAPP_LOGS: '/admin/settings/whatsapp/logs',
  COMMUNICATIONS_SMS: '/admin/settings/sms',
  ONBOARDING: '/admin/onboarding',
  TENANT_SETTINGS: '/admin/settings/tenant',
  VALUE_CONFIGURATION: '/admin/settings/value-configuration',
  SUBSCRIPTION_BILLING: '/admin/settings/billing',
  SUPPORT: '/admin/support',
  SETTINGS: '/admin/settings',
};

export function buildAdminUrl(basePath, params = {}) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '' || value === 'ALL') continue;
    sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
