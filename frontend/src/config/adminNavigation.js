import {
  LayoutDashboard,
  Building2,
  Users,
  Dumbbell,
  CreditCard,
  ClipboardList,
  CalendarCheck,
  Receipt,
  Megaphone,
  MessageCircle,
  Settings,
  Wallet,
  FileText,
  Calendar,
  TrendingUp,
  BarChart3,
  ArrowDownRight,
  PieChart,
  SlidersHorizontal,
  Fingerprint,
  Briefcase,
  MessageSquare,
} from 'lucide-react';

export const FINANCE_SUB_ITEMS = [
  { label: 'Cash Approvals', path: '/admin/finance/cash-approvals', icon: Wallet },
  { label: 'All Invoices', path: '/admin/finance/invoices', icon: FileText },
  { label: "Today's Invoices", path: '/admin/finance/invoices/today', icon: Calendar },
  { label: 'Day-wise Collections', path: '/admin/finance/collections/daily', icon: TrendingUp },
  { label: 'Month-wise Collections', path: '/admin/finance/collections/monthly', icon: BarChart3 },
  { label: 'Expenses', path: '/admin/finance/expenses', icon: ArrowDownRight },
  { label: 'Summary', path: '/admin/finance/summary', icon: PieChart },
  { label: 'Finance Config', path: '/admin/finance/config', icon: SlidersHorizontal },
];

export const DEFAULT_ADMIN_NAV_GROUPS = [
  {
    id: 'operations',
    group: 'Operations',
    items: [
      { id: 'dashboard', label: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
      { id: 'members', label: 'Members', path: '/admin/clients', icon: Users },
      { id: 'membership_plans', label: 'Membership Plans', path: '/admin/membership-plans', icon: ClipboardList },
      { id: 'memberships', label: 'Memberships', path: '/admin/memberships', icon: CreditCard },
      { id: 'attendance', label: 'Attendance', path: '/admin/attendance', icon: CalendarCheck },
      {
        id: 'biometric_devices',
        label: 'Biometric Devices',
        path: '/admin/biometric',
        icon: Fingerprint,
        featureKey: 'BIOMETRIC_INTEGRATION',
      },
    ],
  },
  {
    id: 'finance_reporting',
    group: 'Finance & Reporting',
    items: [
      { id: 'payments', label: 'Payments', path: '/admin/payments', icon: Receipt },
      {
        id: 'finance',
        label: 'Finance',
        path: '/admin/finance',
        icon: Wallet,
        featureKey: 'FINANCIAL_ANALYTICS',
        children: FINANCE_SUB_ITEMS,
      },
      {
        id: 'reports',
        label: 'Reports',
        path: '/admin/reports',
        icon: BarChart3,
        featureKey: 'ADVANCED_REPORTS',
      },
      {
        id: 'subscription_billing',
        label: 'Subscription & Billing',
        path: '/admin/settings/billing',
        icon: CreditCard,
        requiresSubscriptionManage: true,
      },
    ],
  },
  {
    id: 'team_locations',
    group: 'Team & Locations',
    items: [
      { id: 'branches', label: 'Branches', path: '/admin/branches', icon: Building2 },
      {
        id: 'trainers',
        label: 'Trainers',
        path: '/admin/trainers',
        icon: Dumbbell,
        featureKey: 'TRAINER_MANAGEMENT',
      },
      {
        id: 'employees',
        label: 'Employees',
        path: '/admin/employees',
        icon: Briefcase,
        featureKey: 'EMPLOYEE_MANAGEMENT',
      },
    ],
  },
  {
    id: 'engagement_setup',
    group: 'Engagement & Setup',
    items: [
      { id: 'announcements', label: 'Announcements', path: '/admin/notifications', icon: Megaphone },
      {
        id: 'whatsapp',
        label: 'WhatsApp',
        path: '/admin/settings/whatsapp',
        icon: MessageCircle,
        featureKey: 'WHATSAPP_NOTIFICATIONS',
      },
      {
        id: 'communication_settings',
        label: 'Communication Settings',
        path: '/admin/settings/sms',
        icon: MessageSquare,
      },
      { id: 'setup_onboarding', label: 'Setup & Onboarding', path: '/admin/onboarding', icon: SlidersHorizontal },
      { id: 'migration_center', label: 'Migration Center', path: '/admin/migration', icon: ClipboardList },
      {
        id: 'dashboard_customization',
        label: 'Dashboard Customization',
        path: '/admin/settings/value-configuration',
        icon: SlidersHorizontal,
      },
      { id: 'platform_support', label: 'Help & Support', path: '/admin/support', icon: MessageSquare },
      { id: 'settings', label: 'Settings', path: '/admin/settings', icon: Settings, essential: true },
    ],
  },
];

export function hasAdminFeature(user, featureKey) {
  if (!featureKey) return true;
  const entitlements = user?.entitlements || null;
  if (!entitlements || entitlements.isLegacyUnassigned) return true;
  return Array.isArray(entitlements.features) && entitlements.features.includes(featureKey);
}

export function canUserAccessNavItem(user, item) {
  if (!hasAdminFeature(user, item.featureKey)) return false;
  if (item.requiresSubscriptionManage) {
    const canManage =
      ['GYM_OWNER', 'ADMIN'].includes(user?.role) ||
      (Array.isArray(user?.effectivePermissions) && user.effectivePermissions.includes('subscription.manage')) ||
      (Array.isArray(user?.customRole?.permissions) && user.customRole.permissions.includes('subscription.manage'));
    if (!canManage) return false;
  }
  return true;
}

export function getAuthorizedAdminNavGroups(user) {
  return DEFAULT_ADMIN_NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((item) => canUserAccessNavItem(user, item)),
  })).filter((g) => g.items.length > 0);
}

export function buildDefaultLayoutObject(authorizedGroups) {
  const groups = {};
  for (const g of authorizedGroups) {
    groups[g.id] = g.items.map((i) => i.id);
  }
  return {
    version: 1,
    pinnedIds: [],
    hiddenIds: [],
    collapsedGroupIds: [],
    expandedMenuIds: [],
    groupOrder: authorizedGroups.map((g) => g.id),
    groups,
  };
}

/**
 * Merges a saved layout against currently authorized groups/items.
 * - Ignores unknown/unauthorized/removed item IDs.
 * - Automatically appends newly introduced authorized items into their default group.
 * - Never allows essential items (like Settings) to be lost.
 */
export function normalizeLayoutAgainstAuthorized({ layout, authorizedGroups }) {
  const defaultLayout = buildDefaultLayoutObject(authorizedGroups);
  if (!layout || typeof layout !== 'object') return defaultLayout;

  const itemById = new Map();
  const defaultGroupByItemId = new Map();
  for (const g of authorizedGroups) {
    for (const item of g.items) {
      itemById.set(item.id, item);
      defaultGroupByItemId.set(item.id, g.id);
    }
  }

  const validGroupIds = authorizedGroups.map((g) => g.id);
  const groupOrder = [];
  if (Array.isArray(layout.groupOrder)) {
    for (const gId of layout.groupOrder) {
      if (validGroupIds.includes(gId) && !groupOrder.includes(gId)) {
        groupOrder.push(gId);
      }
    }
  }
  for (const gId of validGroupIds) {
    if (!groupOrder.includes(gId)) groupOrder.push(gId);
  }

  const groups = {};
  for (const gId of groupOrder) groups[gId] = [];

  const placedItemIds = new Set();
  if (layout.groups && typeof layout.groups === 'object') {
    for (const gId of groupOrder) {
      const savedIds = Array.isArray(layout.groups[gId]) ? layout.groups[gId] : [];
      for (const itemId of savedIds) {
        if (itemById.has(itemId) && !placedItemIds.has(itemId)) {
          groups[gId].push(itemId);
          placedItemIds.add(itemId);
        }
      }
    }
  }

  // Merge newly introduced authorized items into their default group
  for (const [itemId, defGroupId] of defaultGroupByItemId.entries()) {
    if (!placedItemIds.has(itemId)) {
      if (!groups[defGroupId]) groups[defGroupId] = [];
      groups[defGroupId].push(itemId);
      placedItemIds.add(itemId);
    }
  }

  const pinnedIds = Array.isArray(layout.pinnedIds)
    ? Array.from(new Set(layout.pinnedIds.filter((id) => itemById.has(id))))
    : [];

  // Hidden items cannot also be pinned; essential items remain accessible
  const hiddenIds = Array.isArray(layout.hiddenIds)
    ? Array.from(
        new Set(
          layout.hiddenIds.filter(
            (id) => itemById.has(id) && !pinnedIds.includes(id) && !itemById.get(id)?.essential
          )
        )
      )
    : [];

  const collapsedGroupIds = Array.isArray(layout.collapsedGroupIds)
    ? Array.from(new Set(layout.collapsedGroupIds.filter((gId) => validGroupIds.includes(gId))))
    : [];

  const expandedMenuIds = Array.isArray(layout.expandedMenuIds)
    ? Array.from(
        new Set(
          layout.expandedMenuIds
            .map((id) => String(id || '').trim())
            .filter((id) => itemById.has(id) || id === 'more')
        )
      )
    : [];

  return {
    version: 1,
    pinnedIds,
    hiddenIds,
    collapsedGroupIds,
    expandedMenuIds,
    groupOrder,
    groups,
  };
}

export function resolveAdminSidebar({ user, personalPrefs = null, gymDefaultPrefs = null }) {
  const authorizedGroups = getAuthorizedAdminNavGroups(user);
  const itemById = new Map();
  const groupMetaById = new Map();
  for (const g of authorizedGroups) {
    groupMetaById.set(g.id, { id: g.id, group: g.group });
    for (const item of g.items) {
      itemById.set(item.id, item);
    }
  }

  const activeSource = personalPrefs ? 'PERSONAL' : gymDefaultPrefs ? 'GYM_DEFAULT' : 'STANDARD';
  const rawLayout = personalPrefs || gymDefaultPrefs || null;
  const normalized = normalizeLayoutAgainstAuthorized({ layout: rawLayout, authorizedGroups });

  const pinnedSet = new Set(normalized.pinnedIds);
  const hiddenSet = new Set(normalized.hiddenIds);
  const collapsedSet = new Set(normalized.collapsedGroupIds);

  const pinnedItems = normalized.pinnedIds.map((id) => itemById.get(id)).filter(Boolean);
  const hiddenItems = normalized.hiddenIds.map((id) => itemById.get(id)).filter(Boolean);

  const visibleGroups = normalized.groupOrder
    .map((gId) => {
      const meta = groupMetaById.get(gId);
      if (!meta) return null;
      const items = (normalized.groups[gId] || [])
        .filter((id) => !pinnedSet.has(id) && !hiddenSet.has(id))
        .map((id) => itemById.get(id))
        .filter(Boolean);
      return {
        id: gId,
        group: meta.group,
        collapsed: collapsedSet.has(gId),
        items,
      };
    })
    .filter((g) => g && g.items.length > 0);

  const allAuthorizedItems = authorizedGroups.flatMap((g) => g.items);

  return {
    activeSource,
    normalizedLayout: normalized,
    authorizedGroups,
    allAuthorizedItems,
    pinnedItems,
    hiddenItems,
    visibleGroups,
  };
}
