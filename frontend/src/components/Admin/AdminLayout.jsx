import React, { useState, useEffect, useCallback, useMemo, createContext, useContext } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext.jsx';
import {
  LayoutDashboard,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  Building,
  ShieldAlert,
  SlidersHorizontal,
  Pin,
  PinOff,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import authService from '../../services/auth.js';
import adminService from '../../services/adminService.js';
import { getTenantBrand, applyTenantTheme, DEFAULT_SAAS_BRAND } from '../../config/branding.js';
import {
  FINANCE_SUB_ITEMS,
  hasAdminFeature,
  resolveAdminSidebar,
} from '../../config/adminNavigation.js';
import CustomizeSidebarDrawer from './CustomizeSidebarDrawer.jsx';
import DashboardMobileDrawer from '../UI/DashboardMobileDrawer.jsx';
import BrandLogo from '../Brand/BrandLogo.jsx';
import { NavigationProgress } from '../UI/LoadingSystem.jsx';
import { AttendanceNotificationProvider } from '../../context/AttendanceNotificationContext.jsx';
import NotificationBell from './NotificationBell.jsx';

export const AdminContext = createContext({
  selectedBranch: 'ALL',
  setSelectedBranch: () => {},
  branches: [],
  refreshBranches: () => {},
  hasFeature: () => true,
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
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [memberBreadcrumbName, setMemberBreadcrumbName] = useState('');

  const collapseStorageKey = user?._id ? `mm_sidebar_collapsed_${user._id}` : 'mm_sidebar_collapsed_anon';
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(collapseStorageKey) === 'true';
    } catch {
      return false;
    }
  });
  const [flyoutMenuId, setFlyoutMenuId] = useState(null);

  const toggleSidebarCollapsed = useCallback(() => {
    setFlyoutMenuId(null);
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(collapseStorageKey, String(next));
      } catch {}
      return next;
    });
  }, [collapseStorageKey]);

  useEffect(() => {
    if (!flyoutMenuId) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setFlyoutMenuId(null);
    };
    const onClickOutside = () => setFlyoutMenuId(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('click', onClickOutside);
    };
  }, [flyoutMenuId]);

  const cacheKey = user?._id ? `mm_sidebar_prefs_${user._id}` : null;
  const [sidebarPrefsState, setSidebarPrefsState] = useState(() => {
    try {
      if (cacheKey) {
        const raw = localStorage.getItem(cacheKey);
        if (raw) return JSON.parse(raw);
      }
    } catch {}
    return {
      personal: user?.preferences?.sidebarPreferences || null,
      gymDefault: null,
      canManageGymDefault: ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'SUPER_ADMIN'].includes(
        String(user?.role || '').toUpperCase()
      ),
    };
  });

  useEffect(() => {
    let cancelled = false;
    adminService
      .getSidebarPreferences()
      .then((res) => {
        if (cancelled || !res) return;
        const next = {
          personal: res.personal || null,
          gymDefault: res.gymDefault || null,
          canManageGymDefault: Boolean(res.canManageGymDefault),
        };
        setSidebarPrefsState(next);
        try {
          if (cacheKey) localStorage.setItem(cacheKey, JSON.stringify(next));
        } catch {}
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cacheKey]);

  const financeSubItems = FINANCE_SUB_ITEMS;
  const hasFeature = (featureKey) => hasAdminFeature(user, featureKey);

  const resolvedSidebar = useMemo(
    () =>
      resolveAdminSidebar({
        user,
        personalPrefs: sidebarPrefsState.personal,
        gymDefaultPrefs: sidebarPrefsState.gymDefault,
      }),
    [user, sidebarPrefsState.personal, sidebarPrefsState.gymDefault]
  );

  const persistPersonalLayout = useCallback(
    (updater) => {
      setSidebarPrefsState((prev) => {
        const base = resolveAdminSidebar({
          user,
          personalPrefs: prev.personal,
          gymDefaultPrefs: prev.gymDefault,
        }).normalizedLayout;
        const nextPersonal = updater(base);
        const nextState = { ...prev, personal: nextPersonal };
        try {
          if (cacheKey) localStorage.setItem(cacheKey, JSON.stringify(nextState));
        } catch {}
        adminService.updatePersonalSidebarPreferences(nextPersonal).catch(() => {});
        return nextState;
      });
    },
    [user, cacheKey]
  );

  const toggleGroupCollapse = useCallback(
    (groupId) => {
      persistPersonalLayout((base) => {
        const current = Array.isArray(base.collapsedGroupIds) ? base.collapsedGroupIds : [];
        const isCollapsed = current.includes(groupId);
        const collapsedGroupIds = isCollapsed
          ? current.filter((id) => id !== groupId)
          : [...current, groupId];
        return { ...base, collapsedGroupIds };
      });
    },
    [persistPersonalLayout]
  );

  const toggleMenuExpanded = useCallback(
    (menuId) => {
      persistPersonalLayout((base) => {
        const current = Array.isArray(base.expandedMenuIds) ? base.expandedMenuIds : [];
        const isExpanded = current.includes(menuId);
        const expandedMenuIds = isExpanded
          ? current.filter((id) => id !== menuId)
          : [...current, menuId];
        return { ...base, expandedMenuIds };
      });
    },
    [persistPersonalLayout]
  );

  const allNavItems = resolvedSidebar.allAuthorizedItems;
  const navItems = [...resolvedSidebar.pinnedItems, ...resolvedSidebar.visibleGroups.flatMap((g) => g.items)];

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
    if (item.path === '/admin/clients') {
      return (
        currentPath === '/admin/clients' ||
        currentPath.startsWith('/admin/clients/') ||
        currentPath.startsWith('/admin/members/')
      );
    }
    if (item.path === '/admin/settings/sms') {
      return currentPath === '/admin/settings/sms' || currentPath === '/admin/settings/communications';
    }
    return currentPath === item.path || currentPath.startsWith(`${item.path}/`);
  };

  const savedExpandedMenus = resolvedSidebar.normalizedLayout.expandedMenuIds || [];
  const financeOpen =
    savedExpandedMenus.includes('finance') || currentPath.startsWith('/admin/finance');
  const moreOpen =
    savedExpandedMenus.includes('more') ||
    resolvedSidebar.hiddenItems.some((item) => isNavItemActive(item));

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

  const isMemberProfileRoute =
    currentPath.startsWith('/admin/members/') || /^\/admin\/clients\/[^/]+/.test(currentPath);

  const getPageTitle = () => {
    if (isMemberProfileRoute) return 'Member Profile';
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
        openCustomizeSidebar: () => setCustomizeOpen(true),
        setMemberBreadcrumbName,
        branches,
        refreshBranches: fetchBranches,
        hasFeature,
      }}
    >
      <AttendanceNotificationProvider selectedBranch={selectedBranch} onNavigate={handleNav}>
        <div
          className="mm-dashboard-theme min-h-screen bg-[#09090B] text-[#F5F5F7] flex selection:bg-[#D62E1F] selection:text-white antialiased"
        >
          {/* Desktop Persistent Sidebar */}
          <aside
            className={`hidden lg:flex flex-col ${
              sidebarCollapsed ? 'w-[68px]' : 'w-64'
            } transition-[width] duration-200 ease-out motion-reduce:transition-none bg-[#111114] border-r border-[#2A2A32] shrink-0 sticky top-0 h-screen z-30`}
          >
            <div className={`${sidebarCollapsed ? 'px-2 justify-center' : 'px-5'} py-4 border-b border-[#202027] flex items-center shrink-0 min-h-[64px]`}>
              {sidebarCollapsed ? (
                <button
                  type="button"
                  onClick={() => handleNav('/admin/dashboard')}
                  title={tenantBrand?.appName || DEFAULT_SAAS_BRAND.appName}
                  aria-label="Go to dashboard"
                  className="w-9 h-9 rounded-lg bg-[#D62E1F] text-white font-bold text-sm flex items-center justify-center shrink-0 cursor-pointer"
                >
                  {(tenantBrand?.appName || DEFAULT_SAAS_BRAND.appName || 'G')[0].toUpperCase()}
                </button>
              ) : (
                <BrandLogo
                  variant="horizontal"
                  theme="auto"
                  size="md"
                  tenantBrand={tenantBrand}
                  subtitle="Gym Admin Portal"
                />
              )}
            </div>

            <nav className={`flex-1 ${sidebarCollapsed ? 'overflow-visible px-2' : 'overflow-y-auto px-3'} py-4 space-y-4`} aria-label="Admin navigation">
              {/* Pinned Favorites Section (only rendered when user has pinned items) */}
              {resolvedSidebar.pinnedItems.length > 0 && (
                <div className="space-y-1 pb-2 border-b border-[#202027]">
                  {!sidebarCollapsed && (
                    <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[#9CA0A8] flex items-center justify-between">
                      <span>Favorites</span>
                      <Pin className="w-3 h-3 text-[#F24B3D]" />
                    </div>
                  )}
                  {resolvedSidebar.pinnedItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = isNavItemActive(item);
                    return (
                      <div key={item.id} className="group relative flex items-center">
                        <button
                          type="button"
                          onClick={() => handleNav(item.path)}
                          title={sidebarCollapsed ? item.label : undefined}
                          aria-label={item.label}
                          aria-current={isActive ? 'page' : undefined}
                          className={`w-full flex items-center ${
                            sidebarCollapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-3 py-2 pr-8'
                          } rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#D62E1F] text-white font-semibold shadow-sm'
                              : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                          }`}
                        >
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#9CA0A8]'}`} strokeWidth={1.75} aria-hidden="true" />
                          {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                        </button>
                        {!sidebarCollapsed && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const nextLayout = {
                                ...resolvedSidebar.normalizedLayout,
                                pinnedIds: resolvedSidebar.normalizedLayout.pinnedIds.filter((id) => id !== item.id),
                              };
                              setSidebarPrefsState((prev) => ({ ...prev, personal: nextLayout }));
                              adminService.updatePersonalSidebarPreferences(nextLayout).catch(() => {});
                            }}
                            title="Unpin"
                            aria-label={`Unpin ${item.label}`}
                            className="absolute right-1.5 opacity-0 group-hover:opacity-100 p-1 rounded text-[#9CA0A8] hover:text-white cursor-pointer"
                          >
                            <PinOff className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {resolvedSidebar.visibleGroups.map((group) => {
                const containsActiveRoute = group.items.some((item) => isNavItemActive(item));
                const isGroupCollapsed = !sidebarCollapsed && group.collapsed && !containsActiveRoute;
                return (
                <div key={group.id} className="space-y-1">
                  {sidebarCollapsed ? (
                    <div className="h-px bg-[#202027] mx-2 my-2" aria-hidden="true" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse(group.id)}
                      aria-expanded={!isGroupCollapsed}
                      className="w-full px-3 py-0.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#9CA0A8] hover:text-[#F5F5F7] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] rounded"
                    >
                      <span>{group.group}</span>
                      {isGroupCollapsed ? (
                        <ChevronRight className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                  )}
                  {!isGroupCollapsed && group.items.map((item) => {
                    const Icon = item.icon;
                    const hasChildren = Array.isArray(item.children) && item.children.length > 0;
                    const isActive = isNavItemActive(item);

                    if (hasChildren) {
                      if (sidebarCollapsed) {
                        const isFlyoutOpen = flyoutMenuId === item.path;
                        return (
                          <div key={item.path} className="relative" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setFlyoutMenuId((prev) => (prev === item.path ? null : item.path))}
                              title={item.label}
                              aria-label={item.label}
                              aria-expanded={isFlyoutOpen}
                              className={`w-full flex items-center justify-center py-2.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-[#D62E1F]/15 text-[#F24B3D] border border-[#F24B3D]/35 font-semibold'
                                  : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                              }`}
                            >
                              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F24B3D]' : 'text-[#9CA0A8]'}`} strokeWidth={1.75} aria-hidden="true" />
                            </button>
                            {isFlyoutOpen && (
                              <div
                                role="menu"
                                aria-label={`${item.label} submenu`}
                                className="absolute left-full top-0 ml-2 w-52 rounded-lg bg-white border border-slate-200 shadow-xl py-1.5 z-50"
                              >
                                <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100 mb-1">
                                  {item.label}
                                </div>
                                {item.children.map((sub) => {
                                  const SubIcon = sub.icon;
                                  const subActive =
                                    currentPath === sub.path ||
                                    (sub.path === '/admin/finance/summary' && currentPath === '/admin/finance');
                                  return (
                                    <button
                                      key={sub.path}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setFlyoutMenuId(null);
                                        handleNav(sub.path);
                                      }}
                                      aria-current={subActive ? 'page' : undefined}
                                      className={`w-full px-3 py-2 flex items-center gap-2.5 text-xs font-medium transition-colors cursor-pointer ${
                                        subActive
                                          ? 'bg-[#D62E1F] text-white font-semibold'
                                          : 'text-slate-700 hover:bg-slate-100'
                                      }`}
                                    >
                                      <SubIcon className={`w-3.5 h-3.5 shrink-0 ${subActive ? 'text-white' : 'text-slate-500'}`} strokeWidth={1.75} aria-hidden="true" />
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
                        <div key={item.path} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => toggleMenuExpanded('finance')}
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
                        title={sidebarCollapsed ? item.label : undefined}
                        aria-label={item.label}
                        aria-current={isActive ? 'page' : undefined}
                        className={`w-full flex items-center ${
                          sidebarCollapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-3 py-2'
                        } rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#D62E1F] text-white font-semibold shadow-sm'
                            : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                        }`}
                      >
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#9CA0A8]'}`} strokeWidth={1.75} aria-hidden="true" />
                        {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                      </button>
                    );
                  })}
                </div>
                );
              })}

              {/* Hidden Items ("More" section) */}
              {resolvedSidebar.hiddenItems.length > 0 && (
                <div className="pt-2 border-t border-[#202027] space-y-1 relative" onClick={(e) => e.stopPropagation()}>
                  {sidebarCollapsed ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setFlyoutMenuId((prev) => (prev === 'more' ? null : 'more'))}
                        title={`More (${resolvedSidebar.hiddenItems.length})`}
                        aria-label={`More (${resolvedSidebar.hiddenItems.length})`}
                        aria-expanded={flyoutMenuId === 'more'}
                        className="w-full py-2 flex items-center justify-center text-[#9CA0A8] hover:text-[#F5F5F7] rounded-lg hover:bg-[#1E1E24] cursor-pointer"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                      {flyoutMenuId === 'more' && (
                        <div
                          role="menu"
                          aria-label="More navigation items"
                          className="absolute left-full bottom-0 ml-2 w-52 rounded-lg bg-white border border-slate-200 shadow-xl py-1.5 z-50"
                        >
                          <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100 mb-1">
                            More ({resolvedSidebar.hiddenItems.length})
                          </div>
                          {resolvedSidebar.hiddenItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = isNavItemActive(item);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setFlyoutMenuId(null);
                                  handleNav(item.path);
                                }}
                                className={`w-full px-3 py-2 flex items-center gap-2.5 text-xs font-medium cursor-pointer ${
                                  isActive
                                    ? 'bg-[#D62E1F] text-white font-semibold'
                                    : 'text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{item.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleMenuExpanded('more')}
                        aria-expanded={moreOpen}
                        className="w-full px-3 py-1.5 flex items-center justify-between text-xs font-medium text-[#9CA0A8] hover:text-[#F5F5F7] rounded-lg hover:bg-[#1E1E24] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]"
                      >
                        <span className="flex items-center gap-2">
                          <MoreHorizontal className="w-4 h-4" />
                          <span>More ({resolvedSidebar.hiddenItems.length})</span>
                        </span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {moreOpen &&
                        resolvedSidebar.hiddenItems.map((item) => {
                          const Icon = item.icon;
                          const isActive = isNavItemActive(item);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleNav(item.path)}
                              className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-[#D62E1F] text-white font-semibold'
                                  : 'text-[#9CA0A8] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{item.label}</span>
                            </button>
                          );
                        })}
                    </>
                  )}
                </div>
              )}
            </nav>

            {/* Permanent Customize Sidebar + User Profile & Logout */}
            <div className={`${sidebarCollapsed ? 'p-2 items-center' : 'p-3'} border-t border-[#202027] bg-[#111114] flex flex-col gap-2.5 shrink-0`}>
              <button
                type="button"
                onClick={() => setCustomizeOpen(true)}
                title={sidebarCollapsed ? 'Customize Sidebar' : undefined}
                aria-label="Customize Sidebar"
                className={`w-full flex items-center ${
                  sidebarCollapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-3 py-2'
                } rounded-lg text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] ${
                  customizeOpen
                    ? 'bg-[#D62E1F] text-white font-semibold shadow-sm'
                    : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
                }`}
              >
                <SlidersHorizontal
                  className={`w-4 h-4 shrink-0 ${customizeOpen ? 'text-white' : 'text-[#9CA0A8]'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                {!sidebarCollapsed && <span className="truncate">Customize Sidebar</span>}
              </button>
              <div
                className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'gap-2.5'} overflow-hidden w-full`}
                title={sidebarCollapsed ? `${user?.name || 'Administrator'} (${user?.email || ''})` : undefined}
              >
                <div className="w-8 h-8 rounded-full bg-[#D62E1F]/15 border border-[#F24B3D]/40 flex items-center justify-center text-[#F24B3D] font-bold text-xs shrink-0">
                  {user?.name ? user.name[0].toUpperCase() : 'A'}
                </div>
                {!sidebarCollapsed && (
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-semibold text-[#F5F5F7] truncate">{user?.name || 'Administrator'}</span>
                    <span className="text-[11px] text-[#9CA0A8] truncate">{user?.email || `admin@${DEFAULT_SAAS_BRAND.appName.toLowerCase()}.in`}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleLogout}
                title={sidebarCollapsed ? 'Log Out' : undefined}
                aria-label="Log Out"
                className={`w-full min-h-[38px] flex items-center justify-center ${
                  sidebarCollapsed ? 'px-0' : 'gap-2 px-3'
                } py-2 rounded-lg text-xs font-semibold bg-[#16161A] hover:bg-[#D62E1F]/15 text-[#C2C5CC] hover:text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D]/45 transition-colors cursor-pointer`}
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                {!sidebarCollapsed && <span>Log Out</span>}
              </button>
            </div>
          </aside>

          {/* Main Content Area */}
          <div className="flex-1 flex flex-col min-w-0 min-h-screen">
            <header className="min-h-16 px-3 sm:px-6 lg:px-8 bg-[#09090B] border-b border-[#202027] flex items-center justify-between gap-2 sticky top-0 z-20">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={toggleSidebarCollapsed}
                  className="hidden lg:flex w-9 h-9 items-center justify-center rounded-lg bg-[#16161A] text-[#C2C5CC] hover:text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D] cursor-pointer shrink-0 transition-colors"
                  title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                  aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                  aria-expanded={!sidebarCollapsed}
                >
                  {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
                </button>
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
                  <span className="hidden sm:inline text-xs font-mono text-[#9CA0A8] shrink-0">
                    {isMemberProfileRoute ? 'Admin / Members /' : 'Admin /'}
                  </span>
                  <h1 className="mm-page-title truncate">
                    {isMemberProfileRoute && memberBreadcrumbName ? memberBreadcrumbName : getPageTitle()}
                  </h1>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                {currentPath !== '/admin/settings/billing' && (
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
                )}

                <NotificationBell onNavigate={handleNav} />
              </div>
              <NavigationProgress />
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

          <CustomizeSidebarDrawer
            open={customizeOpen}
            user={user}
            personalPrefs={sidebarPrefsState.personal}
            gymDefaultPrefs={sidebarPrefsState.gymDefault}
            canManageGymDefault={sidebarPrefsState.canManageGymDefault}
            onClose={() => setCustomizeOpen(false)}
            onSaved={({ scope, layout }) => {
              setSidebarPrefsState((prev) => {
                const next =
                  scope === 'GYM_DEFAULT'
                    ? { ...prev, gymDefault: layout }
                    : { ...prev, personal: layout };
                try {
                  if (cacheKey) localStorage.setItem(cacheKey, JSON.stringify(next));
                } catch {}
                return next;
              });
            }}
          />
        </div>
      </AttendanceNotificationProvider>
    </AdminContext.Provider>
  );
}
