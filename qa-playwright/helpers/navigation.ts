/**
 * Centralized navigation contracts and responsive viewport definitions
 * shared across the GymOS Playwright QA suite.
 */

export const BIOMETRIC_PRIMARY_TABS = [
  { key: 'devices', labelPattern: /^Devices\s*\(\d+\)$/i },
  { key: 'command-center', labelPattern: /^Command Center$/i },
  { key: 'users-enrollment', labelPattern: /^Users & Enrollment$/i },
  { key: 'diagnostics', labelPattern: /^Diagnostics(\s*\(\d+\))?$/i },
] as const;

export const RESPONSIVE_VIEWPORTS = [
  { name: 'MobileSmall', width: 360, height: 800 },
  { name: 'Mobile', width: 390, height: 844 },
  { name: 'Tablet', width: 768, height: 1024 },
  { name: 'Laptop', width: 1024, height: 768 },
  { name: 'DesktopSmall', width: 1366, height: 768 },
  { name: 'Desktop', width: 1440, height: 900 },
  { name: 'LargeDesktop', width: 1920, height: 1080 },
] as const;

export const ADMIN_PRIMARY_ROUTES = [
  '/admin/dashboard',
  '/admin/branches',
  '/admin/clients',
  '/admin/trainers',
  '/admin/employees',
  '/admin/membership-plans',
  '/admin/memberships',
  '/admin/attendance',
  '/admin/biometric',
  '/admin/payments',
  '/admin/finance/summary',
  '/admin/finance/cash-approvals',
  '/admin/finance/invoices/today',
  '/admin/finance/invoices',
  '/admin/finance/collections/daily',
  '/admin/finance/collections/monthly',
  '/admin/finance/expenses',
  '/admin/finance/config',
  '/admin/reports',
  '/admin/notifications',
  '/admin/settings',
  '/admin/settings/sms',
  '/admin/settings/whatsapp',
  '/admin/settings/whatsapp/templates',
  '/admin/settings/whatsapp/automation',
  '/admin/settings/whatsapp/logs',
] as const;
