import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext.jsx';
import {
  LayoutDashboard,
  Dumbbell,
  CalendarCheck,
  TrendingUp,
  CreditCard,
  Receipt,
  UserCheck,
  Bell,
  User,
  Settings,
  LogOut,
  Menu,
  X,
  MapPin,
  ExternalLink,
  Fingerprint,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import authService from '../../services/auth.js';
import { getTenantBrand, applyTenantTheme } from '../../config/branding.js';
import clientService from '../../services/clientService.js';
import DashboardMobileDrawer from '../UI/DashboardMobileDrawer.jsx';
import BrandLogo from '../Brand/BrandLogo.jsx';
import { SidebarTooltip, useActiveNavScroll } from '../UI/SidebarPrimitives.jsx';
import { NavigationProgress } from '../UI/LoadingSystem.jsx';

export default function ClientLayout({ children, currentPath, onNavigate, onLogout }) {
  const { resolvedTheme } = useTheme();
  const [user, setUser] = useState(authService.getUser());
  const collapseStorageKey = user?._id ? `mm_client_sidebar_collapsed_${user._id}` : 'mm_client_sidebar_collapsed_anon';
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const isEmployee = user?.role === 'EMPLOYEE';

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  useEffect(() => {
    let isMounted = true;
    const fetchUserData = async () => {
      try {
        const [fullUser, notifData] = await Promise.all([
          authService.getMe().catch(() => null),
          !isEmployee ? clientService.getNotifications().catch(() => null) : Promise.resolve(null),
        ]);
        if (isMounted && fullUser) {
          setUser(fullUser);
        }
        if (isMounted && notifData) {
          setUnreadCount(notifData.unreadCount || 0);
        }
      } catch (err) {
        console.warn('Layout sync notice:', err.message);
      }
    };
    fetchUserData();
    return () => {
      isMounted = false;
    };
  }, [currentPath === '/client/notifications', isEmployee]);

  const isTrainerAssigned = Boolean(
    user?.trainerAssigned === true ||
    user?.clientProfile?.trainerAssigned === true
  );

  const hasActiveMembership = Boolean(user?.hasActiveMembership);
  const ent = user?.entitlements || null;
  const hasFeature = (key) => {
    if (!key) return true;
    if (!ent || ent.isLegacyUnassigned) return true;
    return Array.isArray(ent.features) && ent.features.includes(key);
  };

  const navItems = isEmployee
    ? [
        { label: 'Dashboard', path: '/client/dashboard', icon: LayoutDashboard },
        { label: 'Settings', path: '/client/settings', icon: Settings },
      ]
    : [
        { label: 'Dashboard', path: '/client/dashboard', icon: LayoutDashboard },
        ...(hasFeature('ATTENDANCE_TRACKING') ? [{ label: 'Attendance', path: '/client/attendance', icon: CalendarCheck }] : []),
        ...(hasFeature('BIOMETRIC_INTEGRATION') ? [{ label: 'Biometric Access', path: '/client/biometric', icon: Fingerprint }] : []),
        ...(hasFeature('MEMBERSHIP_MANAGEMENT')
          ? [
              {
                label: hasActiveMembership ? 'Membership' : 'Get Membership',
                path: '/client/membership',
                icon: CreditCard,
                highlight: !hasActiveMembership,
                badge: !hasActiveMembership ? 'Subscribe' : null,
              },
            ]
          : []),
        ...(hasFeature('FINANCIAL_ANALYTICS') ? [{ label: 'Payments', path: '/client/payments', icon: Receipt }] : []),
        ...(hasFeature('TRAINER_MANAGEMENT') ? [{ label: 'My Trainer', path: '/client/my-trainer', icon: UserCheck }] : []),
        ...(isTrainerAssigned && hasFeature('WORKOUT_MANAGEMENT') ? [{ label: 'My Workouts', path: '/client/workouts', icon: Dumbbell }] : []),
        ...(hasFeature('FITNESS_PROGRESS') ? [{ label: 'Progress', path: '/client/progress', icon: TrendingUp }] : []),
        {
          label: 'Notifications',
          path: '/client/notifications',
          icon: Bell,
          badge: unreadCount > 0 ? unreadCount : null,
        },
        { label: 'Profile', path: '/client/profile', icon: User },
        { label: 'Settings', path: '/client/settings', icon: Settings },
      ];

  const isItemActive = (item) =>
    currentPath === item.path ||
    (item.path === '/client/workouts' && currentPath.startsWith('/client/workouts/')) ||
    (item.path === '/client/my-trainer' && (currentPath === '/client/trainer' || currentPath.startsWith('/client/my-trainer')));

  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  const location = useLocation();
  const rrNavigate = useNavigate();
  const activePath = location?.pathname || currentPath || '/client/dashboard';
  useActiveNavScroll(navRef, activePath, sidebarCollapsed);

  const handleNav = (path) => {
    setMobileMenuOpen(false);
    if (onNavigate) {
      onNavigate(path);
    } else {
      rrNavigate(path);
    }
  };

  const handleLogoutClick = async () => {
    setMobileMenuOpen(false);
    if (onLogout) {
      await onLogout();
    } else {
      await authService.logout();
      rrNavigate('/login', { replace: true });
    }
  };

  const tenantBrand = getTenantBrand(user);
  const branchCity =
    user?.branch?.city ||
    (user?.branchId?.city ? user.branchId.city : null) ||
    tenantBrand.branchLabel;

  const portalBadge = isEmployee ? 'Staff Portal' : 'Member Portal';
  const activeClientNav = navItems.find((item) => isItemActive(item));

  useEffect(() => {
    applyTenantTheme(tenantBrand);
    if (typeof document !== 'undefined') {
      document.title = `${activeClientNav?.label || portalBadge} | ${tenantBrand.appName}`;
    }
  }, [tenantBrand.appName, tenantBrand.faviconUrl, activeClientNav?.label, portalBadge, activePath]);

  return (
    <div className="mm-dashboard-theme min-h-screen bg-[#09090B] text-[#F5F5F7] flex selection:bg-[#D62E1F] selection:text-white antialiased">
      {/* Desktop Persistent Sidebar */}
      <aside
        className={`hidden lg:flex ${
          sidebarCollapsed ? 'w-[60px]' : 'w-64'
        } transition-[width] duration-200 ease-out motion-reduce:transition-none bg-[#111114] border-r border-[#2A2A32] flex-col shrink-0 sticky top-0 h-[100dvh] max-h-[100dvh] overflow-hidden z-40`}
      >
        {/* Fixed Sidebar Header */}
        <div className={`${sidebarCollapsed ? 'px-2 justify-center' : 'px-4'} h-16 border-b border-[#202027] flex items-center shrink-0`}>
          {sidebarCollapsed ? (
            <SidebarTooltip label={tenantBrand?.appName || 'Member Portal'} enabled>
              <button
                type="button"
                onClick={() => handleNav('/client/dashboard')}
                aria-label="Go to dashboard"
                className="w-9 h-9 rounded-md bg-[#D62E1F] text-white font-bold text-sm flex items-center justify-center shrink-0 cursor-pointer"
              >
                {(tenantBrand?.appName || 'M')[0].toUpperCase()}
              </button>
            </SidebarTooltip>
          ) : (
            <a
              href="/client/dashboard"
              onClick={(e) => {
                e.preventDefault();
                handleNav('/client/dashboard');
              }}
              className="flex items-center group"
            >
              <BrandLogo
                variant="horizontal"
                theme="auto"
                size="md"
                tenantBrand={tenantBrand}
                subtitle={portalBadge}
              />
            </a>
          )}
        </div>

        {/* Fixed Member Summary (expanded only) */}
        {!sidebarCollapsed && (
          <div className="p-2.5 mx-2.5 mt-2.5 mb-1 rounded-lg bg-[#16161A] border border-[#2A2A32] flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-md bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-center text-[#F24B3D] font-bold text-xs shrink-0">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'M'}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-[#F5F5F7] truncate leading-tight">
                {user?.name || (isEmployee ? 'Staff Member' : 'Member')}
              </span>
              <span className="text-[11px] text-[#9CA0A8] truncate">{branchCity} Branch</span>
            </div>
          </div>
        )}

        {/* Independently Scrollable Navigation */}
        <nav
          ref={navRef}
          className={`flex-1 min-h-0 mm-sidebar-scroll ${
            sidebarCollapsed ? 'px-1.5 py-2' : 'px-2.5 py-2'
          } flex flex-col gap-0.5`}
          aria-label="Client navigation"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = isItemActive(item);

            return (
              <SidebarTooltip
                key={item.path}
                label={item.badge ? `${item.label} (${item.badge})` : item.label}
                enabled={sidebarCollapsed}
                className={sidebarCollapsed ? 'flex justify-center' : ''}
              >
                <button
                  type="button"
                  onClick={() => handleNav(item.path)}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative flex items-center ${
                    sidebarCollapsed
                      ? 'w-9 h-9 justify-center rounded-md'
                      : 'w-full justify-between px-2.5 py-1.5 rounded-md'
                  } text-[13px] font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#D62E1F] text-white font-semibold shadow-sm'
                      : item.highlight
                      ? 'border border-[#F24B3D]/40 bg-[#D62E1F]/12 text-[#F24B3D] hover:bg-[#D62E1F]/20 font-semibold'
                      : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                  }`}
                >
                  <div className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'gap-2.5 min-w-0'}`}>
                    <Icon className={`w-[17px] h-[17px] shrink-0 ${isActive ? 'text-white' : 'text-[#9CA0A8]'}`} strokeWidth={1.75} aria-hidden="true" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </div>

                  {item.badge && !sidebarCollapsed && (
                    <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${isActive ? 'bg-white text-[#D62E1F]' : 'bg-[#D62E1F] text-white'}`}>
                      {item.badge}
                    </span>
                  )}
                  {item.badge && sidebarCollapsed && (
                    <span
                      aria-hidden="true"
                      className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${
                        isActive ? 'bg-white' : 'bg-[#F24B3D]'
                      }`}
                    />
                  )}
                </button>
              </SidebarTooltip>
            );
          })}
        </nav>

        {/* Fixed Sidebar Footer */}
        <div className={`${sidebarCollapsed ? 'px-1.5 py-2 items-center gap-1.5' : 'p-2.5 gap-2'} border-t border-[#202027] bg-[#111114] flex flex-col shrink-0`}>
          {sidebarCollapsed && (
            <SidebarTooltip
              label={`${user?.name || (isEmployee ? 'Staff Member' : 'Member')} · ${branchCity}`}
              enabled
              className="flex justify-center"
            >
              <div className="w-8 h-8 rounded-md bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-center text-[#F24B3D] font-bold text-xs shrink-0">
                {user?.name ? user.name.charAt(0).toUpperCase() : 'M'}
              </div>
            </SidebarTooltip>
          )}
          <SidebarTooltip
            label="Log Out"
            enabled={sidebarCollapsed}
            className={sidebarCollapsed ? 'flex justify-center w-full' : 'w-full'}
          >
            <button
              type="button"
              onClick={handleLogoutClick}
              aria-label="Log Out"
              className={`flex items-center justify-center ${
                sidebarCollapsed ? 'w-9 h-9 rounded-md' : 'w-full h-9 gap-2 px-3 rounded-md'
              } bg-[#16161A] border border-[#2A2A32] hover:border-[#F24B3D]/45 text-xs font-semibold text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#D62E1F]/15 transition-colors cursor-pointer`}
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && <span>Log Out</span>}
            </button>
          </SidebarTooltip>
        </div>
      </aside>

      {/* Main Viewport */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <header className="h-16 px-3 sm:px-6 lg:px-8 bg-[#09090B] border-b border-[#202027] flex items-center justify-between gap-2 sticky top-0 z-30">
          <NavigationProgress />
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              className="hidden lg:flex w-9 h-9 items-center justify-center rounded-md bg-[#16161A] text-[#C2C5CC] hover:text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D] cursor-pointer shrink-0 transition-colors"
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!sidebarCollapsed}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#16161A] text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D] cursor-pointer shrink-0"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="client-mobile-drawer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <div className="lg:hidden flex items-center min-w-0">
              <BrandLogo
                variant="compact"
                theme="auto"
                size="sm"
                tenantBrand={tenantBrand}
                subtitle={portalBadge}
              />
            </div>

            <div className="hidden lg:flex flex-col">
              <span className="text-base font-bold text-[#F5F5F7] leading-tight">
                {getGreeting()},{' '}
                <span className="text-[#F24B3D]">{user?.name ? user.name.split(' ')[0] : 'Member'}</span>
              </span>
              <span className="text-xs text-[#9CA0A8]">
                {isEmployee ? 'Staff workspace & account access' : 'Training schedule, attendance & membership status'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16161A] border border-[#2A2A32] text-xs font-medium text-[#C2C5CC]">
              <MapPin className="w-3.5 h-3.5 text-[#F24B3D]" aria-hidden="true" />
              <span>{branchCity} Branch</span>
            </div>

            {!isEmployee && (
              <>
                <button
                  type="button"
                  onClick={() => handleNav('/client/notifications')}
                  className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#16161A] hover:bg-[#1E1E24] border border-[#2A2A32] text-[#C2C5CC] hover:text-[#F5F5F7] transition-colors cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-4 h-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[#F24B3D]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleNav('/client/profile')}
                  aria-label="Profile"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center gap-2 px-2 sm:px-3 rounded-lg bg-[#16161A] hover:bg-[#1E1E24] border border-[#2A2A32] text-xs font-semibold text-[#F5F5F7] transition-colors cursor-pointer"
                >
                  <div className="w-7 h-7 rounded bg-[#D62E1F]/15 border border-[#F24B3D]/35 flex items-center justify-center text-[#F24B3D] font-bold text-xs">
                    {user?.name ? user.name.charAt(0).toUpperCase() : 'M'}
                  </div>
                  <span className="hidden md:inline text-xs">Profile</span>
                </button>
              </>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 pb-24 lg:pb-12 overflow-x-hidden">
          {children}
        </main>

        {/* Mobile Bottom Navigation (< 1024px) */}
        {!isEmployee && (
          <nav
            aria-label="Mobile quick navigation"
            className="lg:hidden fixed bottom-0 left-0 right-0 min-h-16 bg-[#111114] border-t border-[#202027] z-30 flex items-center justify-between px-1 pb-[env(safe-area-inset-bottom)]"
          >
            <button
              type="button"
              onClick={() => handleNav('/client/dashboard')}
              className={`flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1.5 cursor-pointer ${
                currentPath === '/client/dashboard' ? 'text-[#F24B3D]' : 'text-[#9CA0A8] hover:text-[#F5F5F7]'
              }`}
            >
              <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-medium truncate max-w-full px-0.5">Home</span>
            </button>

            <button
              type="button"
              onClick={() => handleNav('/client/my-trainer')}
              className={`flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1.5 cursor-pointer ${
                currentPath === '/client/my-trainer' || currentPath === '/client/trainer' ? 'text-[#F24B3D]' : 'text-[#9CA0A8] hover:text-[#F5F5F7]'
              }`}
            >
              <UserCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-medium truncate max-w-full px-0.5">Trainer</span>
            </button>

            {isTrainerAssigned ? (
              <button
                type="button"
                onClick={() => handleNav('/client/workouts')}
                className={`flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1.5 cursor-pointer ${
                  currentPath.startsWith('/client/workouts') ? 'text-[#F24B3D]' : 'text-[#9CA0A8] hover:text-[#F5F5F7]'
                }`}
              >
                <Dumbbell className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="text-[11px] font-medium truncate max-w-full px-0.5">Workouts</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleNav('/client/attendance')}
                className={`flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1.5 cursor-pointer ${
                  currentPath === '/client/attendance' ? 'text-[#F24B3D]' : 'text-[#9CA0A8] hover:text-[#F5F5F7]'
                }`}
              >
                <CalendarCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="text-[11px] font-medium truncate max-w-full px-0.5">Visits</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleNav('/client/membership')}
              className={`flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1.5 cursor-pointer ${
                currentPath === '/client/membership' ? 'text-[#F24B3D]' : 'text-[#9CA0A8] hover:text-[#F5F5F7]'
              }`}
            >
              <CreditCard className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-medium truncate max-w-full px-0.5">Pass</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="client-mobile-drawer"
              aria-label="Open full navigation menu"
              className={`flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center gap-1 py-1.5 cursor-pointer ${
                mobileMenuOpen ? 'text-[#F24B3D]' : 'text-[#9CA0A8] hover:text-[#F5F5F7]'
              }`}
            >
              <Menu className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-medium truncate max-w-full px-0.5">More</span>
            </button>
          </nav>
        )}
      </div>

      <DashboardMobileDrawer
        id="client-mobile-drawer"
        isOpen={mobileMenuOpen}
        onClose={closeMobileMenu}
        portalLabel={portalBadge.toUpperCase()}
        tenantBrand={tenantBrand}
        navLabel="Client mobile navigation"
        navItems={navItems}
        isItemActive={isItemActive}
        onNavigate={handleNav}
        onLogout={handleLogoutClick}
        logoutLabel="Log Out"
        currentPath={currentPath}
        topSlot={
          <div className="p-3.5 mx-3 mt-3 rounded-xl bg-[#16161A] border border-[#2A2A32] flex items-center gap-3 shrink-0">
            <div className="w-9 h-9 rounded-lg bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-center text-[#F24B3D] font-bold text-sm shrink-0">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'M'}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-semibold text-[#F5F5F7] truncate leading-tight">
                {user?.name || 'Member'}
              </span>
              <span className="text-[11px] text-[#9CA0A8] truncate">{branchCity} Branch</span>
            </div>
          </div>
        }
        footerTopSlot={
          <button
            type="button"
            onClick={() => handleNav('/')}
            className="w-full min-h-[44px] py-2.5 px-3 rounded-lg bg-[#16161A] hover:bg-[#1E1E24] border border-[#2A2A32] text-center text-xs font-semibold text-[#C2C5CC] hover:text-[#F5F5F7] flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Visit Homepage</span>
          </button>
        }
      />
    </div>
  );
}
