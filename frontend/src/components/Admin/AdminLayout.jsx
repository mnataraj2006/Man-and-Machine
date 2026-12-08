import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext.jsx';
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
  LogOut,
  Menu,
  X,
  ChevronDown,
  Building,
  ShieldAlert,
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
import authService from '../../services/auth.js';
import adminService from '../../services/adminService.js';
import { getTenantBrand, applyTenantTheme, DEFAULT_SAAS_BRAND } from '../../config/branding.js';
import DashboardMobileDrawer from '../UI/DashboardMobileDrawer.jsx';
import BrandLogo from '../Brand/BrandLogo.jsx';
import { AttendanceNotificationProvider } from '../../context/AttendanceNotificationContext.jsx';
import NotificationBell from './NotificationBell.jsx';

export const AdminContext = createContext({
  selectedBranch: 'ALL',
  setSelectedBranch: () => {},
  branches: [],
  refreshBranches: () => {},
});

export const useAdmin = () => useContext(AdminContext);

export default function AdminLayout({ children, currentPath: propCurrentPath, onNavigate, onLogout }) {
  const location = useLocation();
  const rrNavigate = useNavigate();
  const currentPath = location?.pathname || propCurrentPath || '/admin/dashboard';
  const { resolvedTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState('ALL');
  const [branches, setBranches] = useState([]);
  const [user, setUser] = useState(authService.getUser());
  const [financeOpen, setFinanceOpen] = useState(() => currentPath.startsWith('/admin/finance'));

  useEffect(() => {
    if (currentPath.startsWith('/admin/finance')) {
      setFinanceOpen(true);
    }
  }, [currentPath]);

  const financeSubItems = [
    { label: 'Cash Approvals', path: '/admin/finance/cash-approvals', icon: Wallet },
    { label: 'All Invoices', path: '/admin/finance/invoices', icon: FileText },
    { label: "Today's Invoices", path: '/admin/finance/invoices/today', icon: Calendar },
    { label: 'Day-wise Collections', path: '/admin/finance/collections/daily', icon: TrendingUp },
    { label: 'Month-wise Collections', path: '/admin/finance/collections/monthly', icon: BarChart3 },
    { label: 'Expenses', path: '/admin/finance/expenses', icon: ArrowDownRight },
    { label: 'Summary', path: '/admin/finance/summary', icon: PieChart },
    { label: 'Finance Config', path: '/admin/finance/config', icon: SlidersHorizontal },
  ];

  const entitlements = user?.entitlements || null;
  const hasFeature = (featureKey) => {
    if (!featureKey) return true;
    if (!entitlements || entitlements.isLegacyUnassigned) return true;
    return Array.isArray(entitlements.features) && entitlements.features.includes(featureKey);
  };

  const navGroups = [
    {
      group: 'Operations',
      items: [
        { label: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
        { label: 'Members', path: '/admin/clients', icon: Users },
        { label: 'Membership Plans', path: '/admin/membership-plans', icon: ClipboardList },
        { label: 'Memberships', path: '/admin/memberships', icon: CreditCard },
        { label: 'Attendance', path: '/admin/attendance', icon: CalendarCheck },
        { label: 'Biometric Devices', path: '/admin/biometric', icon: Fingerprint, featureKey: 'BIOMETRIC_INTEGRATION' },
      ],
    },
    {
      group: 'Finance & Reporting',
      items: [
        { label: 'Payments', path: '/admin/payments', icon: Receipt },
        { label: 'Finance', path: '/admin/finance', icon: Wallet, featureKey: 'FINANCIAL_ANALYTICS', children: financeSubItems },
        { label: 'Reports', path: '/admin/reports', icon: BarChart3, featureKey: 'ADVANCED_REPORTS' },
        ...((['GYM_OWNER', 'ADMIN'].includes(user?.role) ||
          (Array.isArray(user?.effectivePermissions) && user.effectivePermissions.includes('subscription.manage')) ||
          (Array.isArray(user?.customRole?.permissions) && user.customRole.permissions.includes('subscription.manage')))
          ? [{ label: 'Subscription & Billing', path: '/admin/settings/billing', icon: CreditCard }]
          : []),
      ],
    },
    {
      group: 'Team & Locations',
      items: [
        { label: 'Branches', path: '/admin/branches', icon: Building2 },
        { label: 'Trainers', path: '/admin/trainers', icon: Dumbbell, featureKey: 'TRAINER_MANAGEMENT' },
        { label: 'Employees', path: '/admin/employees', icon: Briefcase, featureKey: 'EMPLOYEE_MANAGEMENT' },
      ],
    },
    {
      group: 'Engagement & Setup',
      items: [
        { label: 'Announcements', path: '/admin/notifications', icon: Megaphone },
        { label: 'WhatsApp', path: '/admin/settings/whatsapp', icon: MessageCircle, featureKey: 'WHATSAPP_NOTIFICATIONS' },
        { label: 'Communication Settings', path: '/admin/settings/sms', icon: MessageSquare },
        { label: 'Setup & Onboarding', path: '/admin/onboarding', icon: SlidersHorizontal },
        { label: 'Migration Center', path: '/admin/migration', icon: ClipboardList },
        { label: 'Gym Configuration', path: '/admin/settings/tenant', icon: SlidersHorizontal },
        { label: 'Value Configuration', path: '/admin/settings/value-configuration', icon: SlidersHorizontal },
        { label: 'Platform Support', path: '/admin/support', icon: MessageSquare },
        { label: 'Settings', path: '/admin/settings', icon: Settings },
      ],
    },
  ];

  const filteredGroups = navGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => hasFeature(i.featureKey)) }))
    .filter((g) => g.items.length > 0);
  const allNavItems = navGroups.flatMap((g) => g.items);
  const navItems = filteredGroups.flatMap((g) => g.items);

  const fetchBranches = async () => {
    try {
      const res = await adminService.getBranches();
      if (res.branches) {
        setBranches(res.branches);
      }
    } catch (err) {
      console.error('Failed to load branches in AdminLayout:', err);
    }
  };

  useEffect(() => {
    fetchBranches();
    authService.getMe().catch(() => null);
    const handleAuthChanged = (e) => {
      setUser(e?.detail?.user || authService.getUser());
    };
    window.addEventListener('mm-auth-changed', handleAuthChanged);
    return () => window.removeEventListener('mm-auth-changed', handleAuthChanged);
  }, []);

  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  const isNavItemActive = (item) => {
    if (item.children) {
      return currentPath === item.path || currentPath.startsWith(`${item.path}/`);
    }
    if (item.path === '/admin/dashboard') {
      return currentPath === '/admin/dashboard' || currentPath === '/admin';
    }
    if (item.path === '/admin/settings') {
      return currentPath === '/admin/settings';
    }
    if (item.path === '/admin/settings/sms') {
      return currentPath === '/admin/settings/sms' || currentPath === '/admin/settings/communications';
    }
    return currentPath === item.path || currentPath.startsWith(`${item.path}/`);
  };

  const handleNav = (path) => {
    setMobileMenuOpen(false);
    if (onNavigate) {
      onNavigate(path);
    } else {
      rrNavigate(path);
    }
  };

  const handleLogout = async () => {
    if (onLogout) {
      await onLogout();
    } else {
      await authService.logout();
      rrNavigate('/login', { replace: true });
    }
  };

  const getPageTitle = () => {
    const subMatch = financeSubItems.find((s) => currentPath === s.path);
    if (subMatch) return `Finance / ${subMatch.label}`;
    if (currentPath === '/admin/finance') return 'Finance / Summary';
    if (currentPath === '/admin/dashboard' || currentPath === '/admin') return 'Dashboard';
    if (currentPath === '/admin/notifications') return 'Notifications';
    const exact = allNavItems.find((n) => currentPath === n.path);
    if (exact) return exact.label;
    const sortedByLen = [...allNavItems].sort((a, b) => b.path.length - a.path.length);
    const prefixMatch = sortedByLen.find(
      (n) => n.path !== '/admin/dashboard' && n.path !== '/admin/settings' && currentPath.startsWith(`${n.path}/`)
    );
    return prefixMatch ? prefixMatch.label : 'Admin Console';
  };

  const activeBranchName =
    selectedBranch === 'ALL'
      ? 'All Branches'
      : branches.find((b) => b._id === selectedBranch)?.city || 'Selected Branch';

  const tenantBrand = getTenantBrand(user);
  const pageTitle = getPageTitle();

  useEffect(() => {
    applyTenantTheme(tenantBrand);
    if (typeof document !== 'undefined') {
      document.title = `${pageTitle} | ${tenantBrand.appName}`;
    }
  }, [tenantBrand.appName, tenantBrand.faviconUrl, pageTitle]);

  return (
    <AdminContext.Provider
      value={{
        selectedBranch,
        setSelectedBranch,
        branches,
        refreshBranches: fetchBranches,
      }}
    >
      <AttendanceNotificationProvider selectedBranch={selectedBranch} onNavigate={handleNav}>
        <div
          data-theme={resolvedTheme}
          className="mm-dashboard-theme min-h-screen bg-[#09090B] text-[#F5F5F7] flex selection:bg-[#D62E1F] selection:text-white antialiased"
        >
          {/* Desktop Persistent Sidebar */}
          <aside className="hidden lg:flex flex-col w-64 bg-[#111114] border-r border-[#2A2A32] shrink-0 sticky top-0 h-screen z-30">
            <div className="px-5 py-4 border-b border-[#202027] flex items-center shrink-0">
              <BrandLogo
                variant="horizontal"
                theme="auto"
                size="md"
                tenantBrand={tenantBrand}
                subtitle="Gym Admin Portal"
              />
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Admin navigation">
              {filteredGroups.map((group) => (
                <div key={group.group} className="space-y-1">
                  <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[#9CA0A8]">
                    {group.group}
                  </div>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const hasChildren = Array.isArray(item.children) && item.children.length > 0;
                    const isActive = isNavItemActive(item);

                    if (hasChildren) {
                      return (
                        <div key={item.path} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => setFinanceOpen((prev) => !prev)}
                            aria-expanded={financeOpen}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-[#D62E1F]/15 text-[#F24B3D] border border-[#F24B3D]/35 font-semibold'
                                : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F24B3D]' : 'text-[#9CA0A8]'}`} strokeWidth={1.75} aria-hidden="true" />
                              <span className="truncate">{item.label}</span>
                            </span>
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${financeOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                          </button>

                          {financeOpen && (
                            <div className="pl-3 space-y-0.5 border-l border-[#2A2A32] ml-4">
                              {item.children.map((sub) => {
                                const SubIcon = sub.icon;
                                const subActive =
                                  currentPath === sub.path ||
                                  (sub.path === '/admin/finance/summary' && currentPath === '/admin/finance');
                                return (
                                  <button
                                    key={sub.path}
                                    type="button"
                                    onClick={() => handleNav(sub.path)}
                                    aria-current={subActive ? 'page' : undefined}
                                    className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                                      subActive
                                        ? 'bg-[#D62E1F] text-white font-semibold shadow-sm'
                                        : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                                    }`}
                                  >
                                    <SubIcon className={`w-3.5 h-3.5 shrink-0 ${subActive ? 'text-white' : 'text-[#9CA0A8]'}`} strokeWidth={1.75} aria-hidden="true" />
                                    <span className="truncate">{sub.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    }

                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => handleNav(item.path)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#D62E1F] text-white font-semibold shadow-sm'
                            : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                        }`}
                      >
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#9CA0A8]'}`} strokeWidth={1.75} aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>

            {/* User Profile & Logout */}
            <div className="p-4 border-t border-[#202027] bg-[#111114] flex flex-col gap-3 shrink-0">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <div className="w-8 h-8 rounded-full bg-[#D62E1F]/15 border border-[#F24B3D]/40 flex items-center justify-center text-[#F24B3D] font-bold text-xs shrink-0">
                  {user?.name ? user.name[0].toUpperCase() : 'A'}
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-semibold text-[#F5F5F7] truncate">{user?.name || 'Administrator'}</span>
                  <span className="text-[11px] text-[#9CA0A8] truncate">{user?.email || `admin@${DEFAULT_SAAS_BRAND.appName.toLowerCase()}.in`}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="w-full min-h-[38px] flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold bg-[#16161A] hover:bg-[#D62E1F]/15 text-[#C2C5CC] hover:text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D]/45 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Log Out</span>
              </button>
            </div>
          </aside>

          {/* Main Content Area */}
          <div className="flex-1 flex flex-col min-w-0 min-h-screen">
            <header className="min-h-16 px-3 sm:px-6 lg:px-8 bg-[#09090B]/95 backdrop-blur-md border-b border-[#202027] flex items-center justify-between gap-2 sticky top-0 z-20">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#16161A] text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D] cursor-pointer shrink-0 transition-colors"
                  aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  aria-expanded={mobileMenuOpen}
                  aria-controls="admin-mobile-drawer"
                >
                  {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                </button>

                <div className="flex items-center gap-2 min-w-0">
                  <span className="hidden sm:inline text-xs font-mono text-[#9CA0A8] shrink-0">Admin /</span>
                  <h1 className="mm-page-title truncate">{getPageTitle()}</h1>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <div className="relative flex items-center">
                  <Building className="w-3.5 h-3.5 text-[#F24B3D] absolute left-2.5 sm:left-3 pointer-events-none" aria-hidden="true" />
                  <select
                    aria-label="Filter by branch"
                    value={selectedBranch}
                    onChange={(e) => setSelectedBranch(e.target.value)}
                    className="max-w-[120px] sm:max-w-[220px] pl-7 sm:pl-8 pr-7 py-2 min-h-[40px] bg-[#16161A] text-[#F5F5F7] text-xs font-medium rounded-lg border border-[#2A2A32] hover:border-[#F24B3D] focus:border-[#F24B3D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] appearance-none cursor-pointer transition-colors truncate"
                  >
                    <option value="ALL">All Branches (HQ &amp; Outlets)</option>
                    {branches.map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.city} Branch ({b.name})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-[#9CA0A8] absolute right-2 pointer-events-none" aria-hidden="true" />
                </div>

                <NotificationBell onNavigate={handleNav} />

                <div className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16161A] border border-[#2A2A32] text-[#C2C5CC] text-xs font-medium">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#F24B3D]" aria-hidden="true" />
                  <span>Scope: {activeBranchName}</span>
                </div>
              </div>
            </header>

            <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-y-auto overflow-x-hidden">
              <div className="mm-shell-container">{children}</div>
            </main>
          </div>

          <DashboardMobileDrawer
            id="admin-mobile-drawer"
            isOpen={mobileMenuOpen}
            onClose={closeMobileMenu}
            portalLabel="ADMIN PORTAL"
            tenantBrand={tenantBrand}
            navLabel="Admin mobile navigation"
            navItems={navItems}
            isItemActive={isNavItemActive}
            onNavigate={handleNav}
            onLogout={handleLogout}
            logoutLabel="Log Out"
            currentPath={currentPath}
            userSummary={
              <div className="flex items-center gap-2.5 pb-1 overflow-hidden">
                <div className="w-8 h-8 rounded-full bg-[#D62E1F]/15 border border-[#F24B3D]/40 flex items-center justify-center text-[#F24B3D] font-bold text-xs shrink-0">
                  {user?.name ? user.name[0].toUpperCase() : 'A'}
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-semibold text-[#F5F5F7] truncate">{user?.name || 'Administrator'}</span>
                  <span className="text-[11px] text-[#9CA0A8] truncate">{user?.email || `admin@${DEFAULT_SAAS_BRAND.appName.toLowerCase()}.in`}</span>
                </div>
              </div>
            }
          />
        </div>
      </AttendanceNotificationProvider>
    </AdminContext.Provider>
  );
}
