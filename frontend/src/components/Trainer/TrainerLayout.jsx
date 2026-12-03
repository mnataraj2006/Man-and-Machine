import React, { useState, useEffect, useCallback } from 'react';
import { useTheme } from '../../context/ThemeContext.jsx';
import {
  LayoutDashboard,
  Users,
  Dumbbell,
  Calendar,
  Activity,
  TrendingUp,
  CalendarCheck,
  Bell,
  UserCheck,
  Settings,
  LogOut,
  Menu,
  X,
  ShieldCheck,
} from 'lucide-react';
import authService from '../../services/auth.js';
import { getTenantBrand } from '../../config/branding.js';
import trainerService from '../../services/trainerService.js';
import DashboardMobileDrawer from '../UI/DashboardMobileDrawer.jsx';
import TrainerAvatar from '../UI/TrainerAvatar.jsx';

export default function TrainerLayout({ children, currentPath, onNavigate, onLogout }) {
  const { resolvedTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [user, setUser] = useState(authService.getUser());
  const [trainerPhoto, setTrainerPhoto] = useState('');
  const [unreadNotifs, setUnreadNotifs] = useState(0);

  const navItems = [
    { label: 'Dashboard', path: '/trainer/dashboard', icon: LayoutDashboard },
    { label: 'My Clients', path: '/trainer/clients', icon: Users },
    { label: 'Workouts', path: '/trainer/workouts', icon: Dumbbell },
    { label: 'Schedule', path: '/trainer/schedule', icon: Calendar },
    { label: 'Sessions', path: '/trainer/sessions', icon: Activity },
    { label: 'Progress', path: '/trainer/progress', icon: TrendingUp },
    { label: 'Attendance', path: '/trainer/attendance', icon: CalendarCheck },
    { label: 'Notifications', path: '/trainer/notifications', icon: Bell, badge: unreadNotifs },
    { label: 'Profile', path: '/trainer/profile', icon: UserCheck },
    { label: 'Settings', path: '/trainer/settings', icon: Settings },
  ];

  useEffect(() => {
    let isMounted = true;
    const fetchUnread = async () => {
      try {
        const res = await trainerService.getNotifications();
        if (isMounted && res.notifications) {
          const unread = res.notifications.filter((n) => !n.isRead).length;
          setUnreadNotifs(unread);
        }
      } catch {
        // Silent fail on badge load
      }
    };
    fetchUnread();
    trainerService
      .getProfile()
      .then((res) => {
        if (isMounted) {
          const url = res?.profilePhoto?.url || res?.profileImage || res?.profile?.profilePhoto?.url || res?.profile?.profileImage || '';
          if (url) setTrainerPhoto(url);
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [currentPath === '/trainer/notifications']);

  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  const handleNav = (path) => {
    setMobileMenuOpen(false);
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const handleLogout = async () => {
    if (onLogout) {
      await onLogout();
    } else {
      await authService.logout();
      window.location.href = '/login';
    }
  };

  const isActive = (itemPath) => {
    if (itemPath === '/trainer/dashboard') {
      return currentPath === '/trainer/dashboard' || currentPath === '/trainer';
    }
    return currentPath?.startsWith(itemPath);
  };

  const tenantBrand = getTenantBrand(user);

  return (
    <div data-theme={resolvedTheme} className="mm-dashboard-theme min-h-screen bg-[#09090B] text-[#F5F5F7] flex flex-col lg:flex-row antialiased selection:bg-[#D62E1F] selection:text-white">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 bg-[#111114] border-r border-[#2A2A32] shrink-0 sticky top-0 h-screen z-30 select-none">
        <div className="px-5 py-4 border-b border-[#202027] flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#D62E1F]/15 border border-[#F24B3D]/40 flex items-center justify-center shrink-0 text-[#F24B3D]">
            <Dumbbell className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-display text-base font-bold tracking-tight text-[#F5F5F7] uppercase truncate">
              {tenantBrand.appName}
            </span>
            <span className="text-[11px] font-semibold text-[#F24B3D] flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-[#F24B3D]" aria-hidden="true" />
              Trainer Portal
            </span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 flex flex-col gap-1" aria-label="Trainer navigation">
          {navItems.map((item) => {
            const active = isActive(item.path);
            const Icon = item.icon;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => handleNav(item.path)}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#D62E1F] text-white font-semibold shadow-sm'
                    : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon
                    className={`w-4 h-4 ${active ? 'text-white' : 'text-[#9CA0A8]'}`}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </div>
                {item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold ${
                      active ? 'bg-white text-[#D62E1F]' : 'bg-[#D62E1F] text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#202027] bg-[#111114] flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <TrainerAvatar src={trainerPhoto} name={user?.name || 'Coach'} size="sm" rounded="rounded-lg" />
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-[#F5F5F7] truncate">{user?.name || 'Coach'}</span>
              <span className="text-[11px] text-[#9CA0A8] truncate">{user?.email}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center justify-center gap-2 w-full min-h-[38px] py-2 rounded-lg bg-[#16161A] hover:bg-[#D62E1F]/15 hover:text-[#F5F5F7] border border-[#2A2A32] text-xs font-semibold text-[#C2C5CC] transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile & Tablet Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 bg-[#111114]/95 backdrop-blur-md border-b border-[#202027] px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#16161A] border border-[#2A2A32] text-[#F5F5F7] hover:border-[#F24B3D] cursor-pointer shrink-0"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="trainer-mobile-drawer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <div className="w-8 h-8 rounded-lg bg-[#D62E1F]/15 border border-[#F24B3D]/40 flex items-center justify-center shrink-0 text-[#F24B3D]">
            <Dumbbell className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-display text-sm font-bold uppercase text-[#F5F5F7] tracking-tight leading-tight truncate">
              {tenantBrand.appName}
            </span>
            <span className="text-[11px] font-semibold text-[#F24B3D] truncate">Trainer Portal</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleNav('/trainer/notifications')}
            aria-label="Notifications"
            className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#16161A] border border-[#2A2A32] text-[#C2C5CC] hover:text-[#F5F5F7] cursor-pointer"
          >
            <Bell className="w-4 h-4" aria-hidden="true" />
            {unreadNotifs > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#D62E1F] text-white text-[11px] font-bold flex items-center justify-center">
                {unreadNotifs}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleNav('/trainer/profile')}
            aria-label="Coach Profile"
            className="min-w-[44px] min-h-[44px] rounded-lg bg-[#1E1E24] border border-[#2A2A32] hover:border-[#F24B3D] flex items-center justify-center cursor-pointer p-0.5"
          >
            <TrainerAvatar src={trainerPhoto} name={user?.name || 'Coach'} size="sm" rounded="rounded-md" />
          </button>
        </div>
      </header>

      <DashboardMobileDrawer
        id="trainer-mobile-drawer"
        isOpen={mobileMenuOpen}
        onClose={closeMobileMenu}
        portalLabel="TRAINER PORTAL"
        navLabel="Trainer mobile navigation"
        navItems={navItems}
        isItemActive={(item) => isActive(item.path)}
        onNavigate={handleNav}
        onLogout={handleLogout}
        logoutLabel="Sign Out"
        currentPath={currentPath}
        userSummary={
          <div className="flex items-center gap-3 pb-1 overflow-hidden">
            <div className="w-9 h-9 rounded-lg bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-center text-[#F24B3D] font-bold text-sm shrink-0">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'T'}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-[#F5F5F7] truncate">{user?.name || 'Coach'}</span>
              <span className="text-[11px] text-[#9CA0A8] truncate">{user?.email || 'Trainer Account'}</span>
            </div>
          </div>
        }
      />

      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto overflow-x-hidden">
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</div>
      </main>
    </div>
  );
}
