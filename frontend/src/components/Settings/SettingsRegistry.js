import {
  User,
  ShieldCheck,
  Palette,
  LayoutGrid,
  Bell,
  Building2,
  Sparkles,
  Globe,
  CreditCard,
  Receipt,
  Printer,
  CalendarCheck,
  Users,
  MessageSquare,
  Fingerprint,
  Database,
  Crown,
  HelpCircle,
  Info,
} from 'lucide-react';
import { hasAdminFeature } from '../../config/adminNavigation.js';

const hasPerm = (user, perm) => {
  if (!user) return false;
  if (['GYM_OWNER', 'ADMIN'].includes(user.role)) return true;
  if (Array.isArray(user.effectivePermissions) && user.effectivePermissions.includes(perm)) return true;
  if (Array.isArray(user.permissions) && user.permissions.includes(perm)) return true;
  return false;
};

const isGymAdminOrOwner = (user) => ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'].includes(user?.role);

export const SETTINGS_CATEGORIES = [
  {
    id: 'account',
    label: 'Account & Preferences',
    items: [
      {
        id: 'my-account',
        title: 'My Account',
        description: 'Manage your name, photo, contact details, language, and personal timezone.',
        icon: User,
        keywords: ['profile', 'name', 'email', 'phone', 'photo', 'avatar', 'language', 'timezone', 'account'],
        canAccess: () => true,
      },
      {
        id: 'security',
        title: 'Security',
        description: 'Password management, two-factor authentication, active sessions, and security activity.',
        icon: ShieldCheck,
        keywords: ['password', '2fa', 'mfa', 'totp', 'sessions', 'devices', 'login', 'logout', 'recovery'],
        canAccess: () => true,
      },
      {
        id: 'appearance',
        title: 'Appearance',
        description: 'Theme mode, display density, text size, sidebar default, and motion preferences.',
        icon: Palette,
        keywords: ['theme', 'dark', 'light', 'system', 'density', 'compact', 'font', 'motion', 'animation'],
        canAccess: () => true,
      },
      {
        id: 'workspace',
        title: 'Workspace',
        description: 'Customize sidebar navigation order, pinned pages, and dashboard KPI cards.',
        icon: LayoutGrid,
        keywords: ['sidebar', 'navigation', 'pin', 'hide', 'dashboard', 'kpi', 'widgets', 'cards', 'filters'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage'),
      },
      {
        id: 'notifications',
        title: 'Notifications',
        description: 'Desktop attendance alerts, expiry reminders, device alerts, and browser permissions.',
        icon: Bell,
        keywords: ['alerts', 'desktop', 'browser', 'permission', 'attendance', 'expiry', 'payment', 'biometric'],
        canAccess: () => true,
      },
    ],
  },
  {
    id: 'gym',
    label: 'Gym Management',
    items: [
      {
        id: 'gym-profile',
        title: 'Gym Profile',
        description: 'Business name, official contact details, address, GSTIN, and registration info.',
        icon: Building2,
        keywords: ['gym', 'business', 'name', 'address', 'gstin', 'phone', 'email', 'website', 'tenant'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage'),
      },
      {
        id: 'branding',
        title: 'Branding',
        description: 'Gym logo, accent colors, invoice headers, footers, and document branding.',
        icon: Sparkles,
        keywords: ['logo', 'favicon', 'color', 'white label', 'invoice', 'receipt', 'header', 'footer'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage'),
      },
      {
        id: 'regional',
        title: 'Regional Preferences',
        description: 'Gym timezone, currency, date/time formats, financial year, and week start day.',
        icon: Globe,
        keywords: ['timezone', 'currency', 'inr', 'date', 'time', 'format', 'financial year', 'localization'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage'),
      },
      {
        id: 'membership',
        title: 'Membership Settings',
        description: 'Renewal reminders, grace periods, freeze rules, expired access, and self-registration.',
        icon: CreditCard,
        keywords: ['membership', 'renewal', 'grace', 'freeze', 'pause', 'cancel', 'expired', 'registration'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage'),
      },
      {
        id: 'finance',
        title: 'Finance Settings',
        description: 'Tax & GST settings, invoice/receipt numbering, payment methods, and preview.',
        icon: Receipt,
        keywords: ['finance', 'gst', 'tax', 'invoice', 'receipt', 'prefix', 'payment methods', 'upi', 'cash'],
        canAccess: (u) => (isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage')) && hasAdminFeature(u, 'FINANCIAL_ANALYTICS'),
      },
      {
        id: 'invoice-print',
        title: 'Invoice & Print Settings',
        description: 'Custom paper sizes (150×180 mm, A4, thermal), typography, template designer, and printer profiles.',
        icon: Printer,
        keywords: ['print', 'invoice', 'thermal', 'custom paper', 'template designer', 'printer profile', 'pdf', 'calibration', '150x180'],
        canAccess: (u) => (isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage')) && hasAdminFeature(u, 'FINANCIAL_ANALYTICS'),
      },
      {
        id: 'attendance',
        title: 'Attendance Settings',
        description: 'Member check-in rules, duplicate punch window, staff shifts, and grace minutes.',
        icon: CalendarCheck,
        keywords: ['attendance', 'check-in', 'punch', 'duplicate', 'shift', 'late', 'early', 'hours'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage'),
      },
      {
        id: 'staff-access',
        title: 'Staff & Access',
        description: 'Portal user accounts, roles, permissions, branch assignments, and account status.',
        icon: Users,
        keywords: ['staff', 'users', 'roles', 'permissions', 'branch', 'access', 'activate', 'deactivate'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'employees.read') || hasPerm(u, 'roles.manage'),
      },
      {
        id: 'communication',
        title: 'Communication',
        description: 'WhatsApp, SMS, email notifications, reminder preferences, and message templates.',
        icon: MessageSquare,
        keywords: ['whatsapp', 'sms', 'email', 'templates', 'reminders', 'sender', 'communication'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage'),
      },
    ],
  },
  {
    id: 'system',
    label: 'System & Support',
    items: [
      {
        id: 'biometric',
        title: 'Biometric Preferences',
        description: 'Default enrollment devices, sync retry preferences, and GymOS Connect setup.',
        icon: Fingerprint,
        keywords: ['biometric', 'device', 'fingerprint', 'face', 'sync', 'retry', 'gymos connect', 'offline'],
        canAccess: (u) => (isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage')) && hasAdminFeature(u, 'BIOMETRIC_INTEGRATION'),
      },
      {
        id: 'data-privacy',
        title: 'Data & Privacy',
        description: 'Export members, staff, memberships, attendance, and payment records securely.',
        icon: Database,
        keywords: ['export', 'csv', 'download', 'data', 'privacy', 'retention', 'backup'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'settings.manage'),
      },
      {
        id: 'subscription',
        title: 'Subscription & Billing',
        description: 'Current GymOS plan, renewal date, usage limits, and included features.',
        icon: Crown,
        keywords: ['plan', 'subscription', 'billing', 'renewal', 'limits', 'quota', 'upgrade'],
        canAccess: (u) => isGymAdminOrOwner(u) || hasPerm(u, 'subscription.manage'),
      },
      {
        id: 'help-support',
        title: 'Help & Support',
        description: 'Direct phone, WhatsApp, and email assistance from the GymOS support team.',
        icon: HelpCircle,
        keywords: ['help', 'support', 'phone', 'whatsapp', 'email', 'contact', 'hours'],
        canAccess: () => true,
      },
      {
        id: 'about',
        title: 'About GymOS',
        description: 'Application version, release notes, privacy policy, and terms of service.',
        icon: Info,
        keywords: ['about', 'version', 'release', 'privacy', 'terms', 'legal'],
        canAccess: () => true,
      },
    ],
  },
];

export function getAuthorizedSettingsCategories(user) {
  return SETTINGS_CATEGORIES.map((cat) => ({
    ...cat,
    items: cat.items.filter((item) => item.canAccess(user)),
  })).filter((cat) => cat.items.length > 0);
}
