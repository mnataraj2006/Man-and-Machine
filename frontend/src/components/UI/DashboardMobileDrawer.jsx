import React, { useState, useEffect, useRef } from 'react';
import { X, LogOut, ChevronDown } from 'lucide-react';
import useMobileDrawer from '../../hooks/useMobileDrawer.js';
import { useTheme } from '../../context/ThemeContext.jsx';
import BrandLogo from '../Brand/BrandLogo.jsx';

/**
 * Unified slide-out mobile sidebar drawer for Admin, Trainer, and Client portals.
 * Must be rendered OUTSIDE sticky/transform/headers so `position: fixed`
 * reliably covers the entire viewport.
 */
export default function DashboardMobileDrawer({
  id = 'dashboard-mobile-drawer',
  isOpen,
  onClose,
  portalLabel,
  tenantBrand = null,
  navLabel = 'Mobile navigation',
  navItems = [],
  isItemActive,
  onNavigate,
  onLogout,
  logoutLabel = 'Log Out',
  currentPath,
  topSlot = null,
  footerTopSlot = null,
  userSummary = null,
}) {
  const { resolvedTheme } = useTheme();
  const [expandedGroups, setExpandedGroups] = useState({});
  const drawerRef = useRef(null);
  const closeBtnRef = useRef(null);
  const triggerRef = useRef(null);
  const wasOpenRef = useRef(false);
  useMobileDrawer({ isOpen, onClose, currentPath });

  // Accessible focus management & inert state so hidden drawers never retain focus under aria-hidden
  useEffect(() => {
    const el = drawerRef.current;
    if (!el) return;
    el.inert = !isOpen;

    if (isOpen && !wasOpenRef.current) {
      triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      requestAnimationFrame(() => {
        closeBtnRef.current?.focus();
      });
    } else if (!isOpen && wasOpenRef.current) {
      if (el.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      if (triggerRef.current && document.contains(triggerRef.current)) {
        triggerRef.current.focus();
      }
      triggerRef.current = null;
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  // Focus trap inside drawer while open
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleTab = (e) => {
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusables = drawerRef.current.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleTab);
    return () => window.removeEventListener('keydown', handleTab);
  }, [isOpen]);

  useEffect(() => {
    const next = {};
    navItems.forEach((item) => {
      if (item.children && currentPath?.startsWith(item.path)) {
        next[item.path] = true;
      }
    });
    if (Object.keys(next).length > 0) {
      setExpandedGroups((prev) => ({ ...prev, ...next }));
    }
  }, [currentPath, navItems]);

  return (
    <div
      ref={drawerRef}
      id={id}
      role="dialog"
      aria-modal="true"
      aria-label={`${portalLabel} navigation menu`}
      aria-hidden={!isOpen}
      className={`mm-dashboard-theme lg:hidden fixed inset-0 z-50 flex ${
        isOpen
          ? 'visible pointer-events-auto transition-[visibility] duration-0'
          : 'invisible pointer-events-none transition-[visibility] delay-300 duration-0'
      }`}
    >
      {/* Backdrop Overlay */}
      <div
        data-testid="drawer-backdrop"
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 ${resolvedTheme === 'light' ? 'bg-slate-900/50' : 'bg-black/80'} transition-opacity duration-200 ease-out ${
          isOpen ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Slide-out Sidebar Panel */}
      <aside
        className={`relative z-10 w-[min(300px,84vw)] max-w-full h-full bg-[#111114] border-r border-[#2A2A32] shadow-lg flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] transition-transform duration-200 ease-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Drawer Brand Header & Close Button */}
        <div className="px-4 py-3.5 border-b border-[#202027] flex items-center justify-between gap-2 shrink-0">
          <BrandLogo
            variant="compact"
            theme="auto"
            size="sm"
            tenantBrand={tenantBrand}
            subtitle={portalLabel}
          />

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-[#16161A] hover:bg-[#1E1E24] text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Optional Top Profile / Member Chip */}
        {topSlot}

        {/* Scrollable Navigation Links */}
        <nav
          aria-label={navLabel}
          className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-1 custom-scrollbar"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item);
            const hasChildren = Array.isArray(item.children) && item.children.length > 0;
            const isExpanded = Boolean(expandedGroups[item.path]);

            if (hasChildren) {
              return (
                <div key={item.path} className="space-y-1">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpandedGroups((prev) => ({
                        ...prev,
                        [item.path]: !prev[item.path],
                      }))
                    }
                    className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F03B2E] ${
                      active
                        ? 'bg-[#F03B2E]/15 text-[#F03B2E] border border-[#F03B2E]/35 font-bold'
                        : 'text-[#B8B8B8] hover:text-[#F5F5F5] hover:bg-[#181818]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F03B2E]' : 'text-[#858585]'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                  </button>

                  {isExpanded && (
                    <div className="pl-3 ml-4 border-l border-[#303030] space-y-0.5">
                      {item.children.map((sub) => {
                        const SubIcon = sub.icon;
                        const subActive =
                          currentPath === sub.path ||
                          (sub.path === '/admin/finance/summary' && currentPath === '/admin/finance');
                        return (
                          <button
                            key={sub.path}
                            type="button"
                            onClick={() => onNavigate(sub.path)}
                            aria-current={subActive ? 'page' : undefined}
                            className={`w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-[11px] font-semibold tracking-wide transition-all cursor-pointer ${
                              subActive
                                ? 'bg-[#F03B2E] text-white font-bold shadow-sm'
                                : 'text-[#B8B8B8] hover:text-[#F5F5F5] hover:bg-[#181818]'
                            }`}
                          >
                            <SubIcon className={`w-3.5 h-3.5 shrink-0 ${subActive ? 'text-white' : 'text-[#858585]'}`} />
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
                onClick={() => onNavigate(item.path)}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F03B2E] ${
                  active
                    ? 'bg-[#F03B2E] text-white font-bold shadow-sm'
                    : item.highlight
                    ? 'border border-[#F03B2E]/40 bg-[#F03B2E]/10 text-[#F03B2E] hover:bg-[#F03B2E]/20 font-bold'
                    : 'text-[#B8B8B8] hover:text-[#F5F5F5] hover:bg-[#181818]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-white' : item.highlight ? 'text-[#F03B2E]' : 'text-[#858585]'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </div>

                {item.badge !== null && item.badge !== undefined && item.badge !== 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      active ? 'bg-white text-[#F03B2E]' : 'bg-[#F03B2E] text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Drawer Footer */}
        <div className="p-4 border-t border-[#252525] bg-[#111111] flex flex-col gap-2.5 shrink-0">
          {userSummary}
          {footerTopSlot}
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-bold uppercase tracking-wider bg-[#181818] hover:bg-[#F03B2E]/15 text-[#B8B8B8] hover:text-[#FF493B] border border-[#303030] hover:border-[#F03B2E]/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F03B2E] transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{logoutLabel}</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
