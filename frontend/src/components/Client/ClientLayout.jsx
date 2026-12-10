import React, { useState, useEffect, useCallback } from 'react';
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
} from 'lucide-react';
import authService from '../../services/auth.js';
import { getTenantBrand, applyTenantTheme } from '../../config/branding.js';
import clientService from '../../services/clientService.js';
import DashboardMobileDrawer from '../UI/DashboardMobileDrawer.jsx';
import BrandLogo from '../Brand/BrandLogo.jsx';
import { NavigationProgress } from '../UI/LoadingSystem.jsx';

export default function ClientLayout({ children, currentPath, onNavigate, onLogout }) {
  const { resolvedTheme } = useTheme();
  const [user, setUser] = useState(authService.getUser());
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
    <div data-theme={resolvedTheme} className="mm-dashboard-theme min-h-screen bg-[#09090B] text-[#F5F5F7] flex selection:bg-[#D62E1F] selection:text-white antialiased">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:flex w-64 bg-[#111114] border-r border-[#2A2A32] flex-col justify-between shrink-0 sticky top-0 h-screen z-40 overflow-y-auto">
        <div className="flex flex-col">
          <div className="px-5 py-4 border-b border-[#202027] flex items-center justify-between">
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
          </div>

          <div className="p-3.5 mx-3 my-3 rounded-xl bg-[#16161A] border border-[#2A2A32] flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-center text-[#F24B3D] font-bold text-sm shrink-0">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'M'}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-semibold text-[#F5F5F7] truncate leading-tight">
                {user?.name || (isEmployee ? 'Staff Member' : 'Member')}
              </span>
              <span className="text-[11px] text-[#9CA0A8] truncate">{branchCity} Branch</span>
            </div>
          </div>

          <nav className="px-3 flex flex-col gap-1 pb-4" aria-label="Client navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = isItemActive(item);

              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => handleNav(item.path)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#D62E1F] text-white font-semibold shadow-sm'
                      : item.highlight
                      ? 'border border-[#F24B3D]/40 bg-[#D62E1F]/12 text-[#F24B3D] hover:bg-[#D62E1F]/20 font-semibold'
                      : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#9CA0A8]'}`} strokeWidth={1.75} aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </div>

                  {item.badge && (
                    <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold ${isActive ? 'bg-white text-[#D62E1F]' : 'bg-[#D62E1F] text-white'}`}>
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-[#202027] flex flex-col gap-1">
          <button
            type="button"
            onClick={handleLogoutClick}
            className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#D62E1F]/15 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Log Out</span>
          </button>
        </div>
      </aside>

      {/* Main Viewport */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <header className="h-16 px-3 sm:px-6 lg:px-8 bg-[#09090B]/95 backdrop-blur-md border-b border-[#202027] flex items-center justify-between gap-2 sticky top-0 z-30">
          <NavigationProgress />
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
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
            className="lg:hidden fixed bottom-0 left-0 right-0 min-h-16 bg-[#111114]/95 backdrop-blur-md border-t border-[#202027] z-30 flex items-center justify-between px-1 pb-[env(safe-area-inset-bottom)]"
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
