import React, { useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Building2,
  Cpu,
  CreditCard,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import authService from '../../services/auth';
import { useTheme } from '../../context/ThemeContext';
import DashboardMobileDrawer from '../UI/DashboardMobileDrawer.jsx';
import BrandLogo from '../Brand/BrandLogo.jsx';
import { DEFAULT_SAAS_BRAND, applyTenantTheme } from '../../config/branding.js';

const NAV_GROUPS = [
  {
    group: 'Overview',
    items: [
      { key: 'dashboard', path: '/platform/dashboard', label: 'Overview & Revenue', icon: LayoutDashboard },
      { key: 'health', path: '/platform/health', label: 'System Health', icon: Activity },
    ],
  },
  {
    group: 'Tenants & Billing',
    items: [
      { key: 'tenants', path: '/platform/tenants', label: 'Tenants & Onboarding', icon: Building2 },
      { key: 'plans', path: '/platform/plans', label: 'Plans & Subscriptions', icon: CreditCard },
      { key: 'features', path: '/platform/features', label: 'Features', icon: ShieldCheck },
      { key: 'revenue', path: '/platform/revenue', label: 'Revenue & Invoices', icon: CreditCard },
    ],
  },
  {
    group: 'Operations & Fleet',
    items: [
      { key: 'devices', path: '/platform/devices', label: 'Biometric Fleet', icon: Cpu },
      { key: 'support', path: '/platform/support', label: 'Support Tickets', icon: LifeBuoy },
      { key: 'announcements', path: '/platform/announcements', label: 'Announcements', icon: Bell },
    ],
  },
  {
    group: 'Governance',
    items: [
      { key: 'users', path: '/platform/users', label: 'Platform Users', icon: Users },
      { key: 'audit', path: '/platform/audit', label: 'Audit Logs', icon: FileText },
      { key: 'settings', path: '/platform/settings', label: 'Platform Settings', icon: Settings },
    ],
  },
];

const FLAT_NAV = NAV_GROUPS.flatMap((g) => g.items);

const formatPlatformRoleLabel = (role) => {
  const normalized = String(role || '').toUpperCase();
  if (normalized === 'PLATFORM_OWNER' || normalized === 'PLATFORM_ADMIN') return 'Platform Admin';
  if (normalized === 'PLATFORM_SUPPORT') return 'Platform Support';
  if (normalized === 'PLATFORM_FINANCE') return 'Platform Finance';
  return 'Platform Admin';
};

export default function PlatformLayout({ activeSection, onSelectSection, onNavigate, children }) {
  const rrNavigate = useNavigate();
  const user = authService.getUser();
  const { resolvedTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const closeDrawer = useCallback(() => setMobileMenuOpen(false), []);
  const activeItem = FLAT_NAV.find((i) => i.key === activeSection) || FLAT_NAV[0];

  useEffect(() => {
    applyTenantTheme({
      appName: `${DEFAULT_SAAS_BRAND.appName} Control Center`,
      faviconUrl: DEFAULT_SAAS_BRAND.faviconSvgPath,
    });
    if (typeof document !== 'undefined') {
      document.title = `${activeItem?.label || 'Control Center'} | ${DEFAULT_SAAS_BRAND.appName}`;
    }
  }, [activeItem?.label]);

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    await authService.logout();
    if (onNavigate) onNavigate('/login');
    else rrNavigate('/login', { replace: true });
  };

  return (
    <div
      data-theme={resolvedTheme}
      className="mm-dashboard-theme min-h-screen bg-[#09090B] text-[#F5F5F7] flex flex-col lg:flex-row antialiased selection:bg-[#D62E1F] selection:text-white"
    >
      {/* Desktop Persistent Sidebar (>= 1024px) */}
      <aside className="hidden lg:flex w-64 shrink-0 border-r border-[#2A2A32] bg-[#111114] flex-col justify-between sticky top-0 h-screen z-30">
        <div className="flex flex-col min-h-0 flex-1">
          <div className="px-5 py-4 border-b border-[#202027] flex items-center shrink-0">
            <BrandLogo variant="horizontal" theme="auto" size="md" subtitle="SaaS Control Center" />
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Platform control navigation">
            {NAV_GROUPS.map((group) => (
              <div key={group.group} className="space-y-1">
                <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[#9CA0A8]">
                  {group.group}
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onSelectSection(item.key)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#D62E1F] text-white font-semibold shadow-sm'
                          : 'text-[#C2C5CC] hover:bg-[#1E1E24] hover:text-[#F5F5F7]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        <div className="p-4 border-t border-[#202027] space-y-3 shrink-0 bg-[#111114]">
          <div className="px-1">
            <div className="text-xs font-semibold text-[#F5F5F7] truncate">{user?.name || 'Platform Admin'}</div>
            <div className="text-[11px] font-medium text-[#9CA0A8] truncate">{formatPlatformRoleLabel(user?.role)}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[40px] flex items-center justify-center gap-2 rounded-lg border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs font-semibold text-[#C2C5CC] hover:border-[#F24B3D]/50 hover:text-[#F5F5F7] transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Top Bar (Responsive Header on Mobile/Tablet + Section Context on Desktop) */}
        <header className="h-16 px-3 sm:px-6 lg:px-8 bg-[#09090B]/95 backdrop-blur-md border-b border-[#202027] flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#16161A] text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D] cursor-pointer shrink-0"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="platform-mobile-drawer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#9CA0A8] hidden sm:block">
                Platform / {activeItem?.label}
              </div>
              <div className="text-sm font-semibold text-[#F5F5F7] sm:hidden truncate">
                {activeItem?.label || 'Platform'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16161A] border border-[#2A2A32] text-[11px] font-medium text-[#C2C5CC]">
              {formatPlatformRoleLabel(user?.role)}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 text-xs font-semibold text-[#C2C5CC] hover:text-[#F5F5F7] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto overflow-x-hidden">
          <div className="mm-shell-container">{children}</div>
        </main>
      </div>

      {/* Mobile Drawer (< 1024px) */}
      <DashboardMobileDrawer
        id="platform-mobile-drawer"
        isOpen={mobileMenuOpen}
        onClose={closeDrawer}
        portalLabel="SAAS CONTROL CENTER"
        navLabel="Platform mobile navigation"
        navItems={FLAT_NAV}
        isItemActive={(item) => activeSection === item.key}
        onNavigate={(path) => {
          const match = FLAT_NAV.find((n) => n.path === path);
          if (match) onSelectSection(match.key);
        }}
        onLogout={handleLogout}
        logoutLabel="Sign Out"
        currentPath={activeItem?.path || '/platform/dashboard'}
        userSummary={
          <div className="px-1">
            <div className="text-xs font-semibold text-[#F5F5F7] truncate">{user?.name || 'Platform Admin'}</div>
            <div className="text-[11px] font-medium text-[#9CA0A8] truncate">{formatPlatformRoleLabel(user?.role)}</div>
          </div>
        }
      />
    </div>
  );
}
