import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  Cpu,
  CreditCard,
  FileText,
  HardDrive,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import authService from '../../services/auth';
import { useTheme } from '../../context/ThemeContext';
import DashboardMobileDrawer from '../UI/DashboardMobileDrawer.jsx';
import BrandLogo from '../Brand/BrandLogo.jsx';
import { SidebarTooltip, useActiveNavScroll } from '../UI/SidebarPrimitives.jsx';
import { DEFAULT_SAAS_BRAND, applyTenantTheme } from '../../config/branding.js';
import StepUpAuthModal from './StepUpAuthModal.jsx';
import { registerStepUpHandler } from '../../utils/platformStepUp.js';
import { scheduleRoutePrefetch, cancelRoutePrefetch } from '../../utils/routePrefetch.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const ROLE_ALLOWED_SECTIONS = {
  PLATFORM_OWNER: null, // all
  PLATFORM_ADMIN: new Set(['dashboard', 'tenants', 'plans', 'features', 'revenue', 'health', 'operations', 'devices', 'incidents', 'support', 'announcements', 'audit', 'backups', 'settings']),
  PLATFORM_SUPPORT: new Set(['dashboard', 'tenants', 'devices', 'support']),
  PLATFORM_FINANCE: new Set(['dashboard', 'plans', 'revenue']),
  PLATFORM_TECHNICAL_SUPPORT: new Set(['dashboard', 'health', 'operations', 'devices', 'incidents', 'support']),
};

const NAV_GROUPS = [
  {
    group: 'Workspace',
    items: [
      { key: 'dashboard', path: '/platform/dashboard', label: 'Overview', icon: LayoutDashboard },
      { key: 'tenants', path: '/platform/tenants', label: 'Gyms', icon: Building2 },
      { key: 'plans', path: '/platform/plans', label: 'Plans', icon: CreditCard },
      { key: 'features', path: '/platform/features', label: 'Features', icon: ShieldCheck },
      { key: 'revenue', path: '/platform/revenue', label: 'Revenue', icon: CreditCard },
    ],
  },
  {
    group: 'Operations',
    items: [
      { key: 'health', path: '/platform/health', label: 'System Health', icon: Activity },
      { key: 'operations', path: '/platform/operations', label: 'Operations', icon: Layers },
      { key: 'devices', path: '/platform/devices', label: 'Device Fleet', icon: Cpu },
      { key: 'incidents', path: '/platform/incidents', label: 'Incidents & Alerts', icon: AlertTriangle },
      { key: 'support', path: '/platform/support', label: 'Support', icon: LifeBuoy },
      { key: 'announcements', path: '/platform/announcements', label: 'Announcements', icon: Bell },
    ],
  },
  {
    group: 'Governance',
    items: [
      { key: 'users', path: '/platform/users', label: 'Platform Users', icon: Users },
      { key: 'audit', path: '/platform/audit', label: 'Audit & Security', icon: FileText },
      { key: 'backups', path: '/platform/backups', label: 'Backups & Recovery', icon: HardDrive },
      { key: 'settings', path: '/platform/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const FLAT_NAV = NAV_GROUPS.flatMap((g) => g.items);

const formatPlatformRoleLabel = (role) => {
  const normalized = String(role || '').toUpperCase();
  if (normalized === 'PLATFORM_OWNER') return 'Platform Owner';
  if (normalized === 'PLATFORM_ADMIN') return 'Platform Admin';
  if (normalized === 'PLATFORM_SUPPORT') return 'Platform Support';
  if (normalized === 'PLATFORM_FINANCE') return 'Platform Finance';
  if (normalized === 'PLATFORM_TECHNICAL_SUPPORT') return 'Tech Support';
  return 'Platform Staff';
};

export default function PlatformLayout({ activeSection, onSelectSection, onNavigate, children }) {
  const rrNavigate = useNavigate();
  const user = authService.getUser();
  useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const collapseStorageKey = user?._id ? `mm_platform_sidebar_collapsed_${user._id}` : 'mm_platform_sidebar_collapsed_anon';
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(collapseStorageKey) === 'true';
    } catch {
      return false;
    }
  });
  const navRef = useRef(null);
  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(collapseStorageKey, String(next));
      } catch {}
      return next;
    });
  }, [collapseStorageKey]);
  const [collapsedGroups, setCollapsedGroups] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('mm_platform_nav_collapsed') || '{}');
    } catch {
      return {};
    }
  });
  const [brandSubtitle, setBrandSubtitle] = useState('SaaS Control Center');
  const [stepUpState, setStepUpState] = useState(null);

  useEffect(() => {
    return registerStepUpHandler(({ meta, resolve }) => {
      setStepUpState({ meta, resolve });
    });
  }, []);

  const allowedSet = ROLE_ALLOWED_SECTIONS[String(user?.role || '').toUpperCase()] || null;
  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: allowedSet ? g.items.filter((i) => allowedSet.has(i.key)) : g.items,
  })).filter((g) => g.items.length > 0);
  const visibleFlatNav = visibleGroups.flatMap((g) => g.items);

  const toggleGroup = (groupName) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [groupName]: !prev[groupName] };
      try {
        localStorage.setItem('mm_platform_nav_collapsed', JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  };

  const closeDrawer = useCallback(() => setMobileMenuOpen(false), []);
  const activeItem = visibleFlatNav.find((i) => i.key === activeSection) || FLAT_NAV.find((i) => i.key === activeSection) || FLAT_NAV[0];
  useActiveNavScroll(navRef, activeSection, sidebarCollapsed);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/platform/branding/public`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const appName = data.businessName || `${DEFAULT_SAAS_BRAND.appName} Control Center`;
        const faviconUrl = data.platformBranding?.faviconUrl || DEFAULT_SAAS_BRAND.faviconSvgPath;
        if (data.platformBranding?.loginSubtitle) {
          setBrandSubtitle(data.platformBranding.loginSubtitle);
        }
        applyTenantTheme({ appName, faviconUrl });
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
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
      className="mm-dashboard-theme mm-platform-ui min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col lg:flex-row antialiased selection:bg-[#D62E1F] selection:text-white"
    >
      {/* Desktop Persistent Sidebar (>= 1024px) */}
      <aside
        className={`hidden lg:flex ${
          sidebarCollapsed ? 'w-[58px]' : 'w-[232px]'
        } transition-[width] duration-200 ease-out motion-reduce:transition-none shrink-0 border-r border-[var(--border-primary)] bg-[var(--bg-secondary)] flex-col sticky top-0 h-[100dvh] max-h-[100dvh] overflow-hidden z-30`}
      >
        {/* Fixed Sidebar Header */}
        <div className={`${sidebarCollapsed ? 'px-2 justify-center' : 'px-3.5'} h-13 min-h-[52px] border-b border-[var(--border-secondary)] flex items-center shrink-0`}>
          {sidebarCollapsed ? (
            <SidebarTooltip label={DEFAULT_SAAS_BRAND.appName} enabled>
              <button
                type="button"
                onClick={() => onSelectSection('dashboard')}
                aria-label="Go to Platform Overview"
                className="w-9 h-9 rounded-md bg-[#D62E1F] text-white font-bold text-sm flex items-center justify-center shrink-0 cursor-pointer"
              >
                {(DEFAULT_SAAS_BRAND.appName || 'G')[0].toUpperCase()}
              </button>
            </SidebarTooltip>
          ) : (
            <BrandLogo variant="horizontal" theme="auto" size="md" subtitle={brandSubtitle} />
          )}
        </div>

        {/* Independently Scrollable Navigation */}
        <nav
          ref={navRef}
          className={`flex-1 min-h-0 mm-sidebar-scroll ${
            sidebarCollapsed ? 'px-1.5 py-2 space-y-0.5' : 'px-2.5 py-2.5 space-y-3'
          }`}
          aria-label="Platform control navigation"
        >
          {visibleGroups.map((group, groupIdx) => {
            const containsActive = group.items.some((i) => activeSection === i.key);
            const isCollapsed = !sidebarCollapsed && Boolean(collapsedGroups[group.group]) && !containsActive;
            return (
              <div key={group.group} className="space-y-0.5">
                {sidebarCollapsed ? (
                  groupIdx > 0 && (
                    <div className="h-px bg-[var(--border-secondary)] mx-2 my-1.5" aria-hidden="true" />
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.group)}
                    aria-expanded={!isCollapsed}
                    className="w-full px-2.5 py-0.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer rounded"
                  >
                    <span>{group.group}</span>
                    {isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                )}
                {!isCollapsed &&
                  group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.key;
                    return (
                      <SidebarTooltip
                        key={item.key}
                        label={item.label}
                        enabled={sidebarCollapsed}
                        className={sidebarCollapsed ? 'flex justify-center' : ''}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectSection(item.key)}
                          onMouseEnter={() => scheduleRoutePrefetch(item.path)}
                          onFocus={() => scheduleRoutePrefetch(item.path)}
                          onMouseLeave={() => cancelRoutePrefetch(item.path)}
                          onBlur={() => cancelRoutePrefetch(item.path)}
                          aria-label={item.label}
                          aria-current={active ? 'page' : undefined}
                          className={`relative flex items-center ${
                            sidebarCollapsed
                              ? 'w-9 h-8 justify-center rounded-md'
                              : 'w-full h-8 gap-2.5 rounded-md px-2.5'
                          } text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D62E1F]/40 ${
                            active
                              ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-semibold'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {active && !sidebarCollapsed && (
                            <span className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r bg-[#D62E1F]" aria-hidden="true" />
                          )}
                          <Icon
                            className={`h-4 w-4 shrink-0 ${active ? 'text-[#D62E1F]' : 'text-[var(--text-muted)]'}`}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                        </button>
                      </SidebarTooltip>
                    );
                  })}
              </div>
            );
          })}
        </nav>

        {/* Fixed Sidebar Footer */}
        <div className={`${sidebarCollapsed ? 'px-1.5 py-2 items-center gap-1.5' : 'p-3 gap-2.5'} border-t border-[var(--border-secondary)] flex flex-col shrink-0 bg-[var(--bg-secondary)]`}>
          <SidebarTooltip
            label={`${user?.name || 'Platform Admin'} · ${formatPlatformRoleLabel(user?.role)}`}
            enabled={sidebarCollapsed}
            className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'gap-2.5 px-0.5'} w-full overflow-hidden`}
          >
            <div className="w-8 h-8 rounded-md bg-[#D62E1F]/15 border border-[#F24B3D]/40 flex items-center justify-center text-[#F24B3D] font-bold text-xs shrink-0">
              {user?.name ? user.name[0].toUpperCase() : 'P'}
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{user?.name || 'Platform Admin'}</div>
                <div className="text-[11px] font-medium text-[var(--text-muted)] truncate">{formatPlatformRoleLabel(user?.role)}</div>
              </div>
            )}
          </SidebarTooltip>
          <SidebarTooltip
            label="Sign Out"
            enabled={sidebarCollapsed}
            className={sidebarCollapsed ? 'flex justify-center w-full' : 'w-full'}
          >
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign Out"
              className={`flex items-center justify-center ${
                sidebarCollapsed ? 'w-9 h-9 rounded-md' : 'w-full h-9 gap-2 rounded-md px-3'
              } border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer`}
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && <span>Sign Out</span>}
            </button>
          </SidebarTooltip>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Top Bar (Responsive Header on Mobile/Tablet + Section Context on Desktop) */}
        <header className="h-[52px] px-4 sm:px-5 lg:px-6 bg-[var(--bg-primary)] border-b border-[var(--border-primary)] flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              className="hidden lg:flex w-9 h-9 items-center justify-center rounded-md bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)] hover:border-[#F24B3D] cursor-pointer shrink-0 transition-colors"
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!sidebarCollapsed}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="platform-mobile-drawer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-muted)] hidden sm:block">
                Platform <span className="mx-1">/</span> <span className="text-[var(--text-primary)]">{activeItem?.label}</span>
              </div>
              <div className="text-sm font-semibold text-[var(--text-primary)] sm:hidden truncate">
                {activeItem?.label || 'Platform'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-secondary)]">
              {formatPlatformRoleLabel(user?.role)}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-5 lg:p-6 overflow-y-auto overflow-x-hidden">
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
        navItems={visibleFlatNav}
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
            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{user?.name || 'Platform Admin'}</div>
            <div className="text-[11px] font-medium text-[var(--text-muted)] truncate">{formatPlatformRoleLabel(user?.role)}</div>
          </div>
        }
      />
      <StepUpAuthModal
        isOpen={Boolean(stepUpState)}
        action={stepUpState?.meta?.action}
        actionLabel={stepUpState?.meta?.label}
        targetId={stepUpState?.meta?.targetId || ''}
        risk={stepUpState?.meta?.risk || 'HIGH'}
        requireMfa={Boolean(stepUpState?.meta?.requireMfa)}
        onVerified={(token) => {
          const resolver = stepUpState?.resolve;
          setStepUpState(null);
          resolver?.(token);
        }}
        onCancel={() => {
          const resolver = stepUpState?.resolve;
          setStepUpState(null);
          resolver?.(null);
        }}
      />
    </div>
  );
}
