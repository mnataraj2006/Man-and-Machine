import React from 'react';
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
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import authService from '../../services/auth';
import { useTheme } from '../../context/ThemeContext';

const NAV_ITEMS = [
  { key: 'dashboard', label: 'Overview & Revenue', icon: LayoutDashboard },
  { key: 'tenants', label: 'Tenants & Onboarding', icon: Building2 },
  { key: 'plans', label: 'Plans & Subscriptions', icon: CreditCard },
  { key: 'features', label: 'Feature Catalog', icon: ShieldCheck },
  { key: 'revenue', label: 'Revenue & Invoices', icon: CreditCard },
  { key: 'devices', label: 'Biometric Fleet', icon: Cpu },
  { key: 'support', label: 'Support Tickets', icon: LifeBuoy },
  { key: 'users', label: 'Platform Users', icon: Users },
  { key: 'announcements', label: 'Announcements', icon: Bell },
  { key: 'audit', label: 'Audit Logs', icon: FileText },
  { key: 'health', label: 'System Health', icon: Activity },
  { key: 'settings', label: 'Platform Settings', icon: Settings },
];

export default function PlatformLayout({ activeSection, onSelectSection, onNavigate, children }) {
  const user = authService.getUser();
  const { resolvedTheme } = useTheme();

  const handleLogout = () => {
    if (onNavigate) onNavigate('/');
    authService.logout();
    if (!onNavigate) window.location.href = '/';
  };

  return (
    <div
      data-theme={resolvedTheme}
      className="mm-dashboard-theme min-h-screen bg-[#0D0D0D] text-[#F5F5F5] flex flex-col md:flex-row"
    >
      {/* Sidebar */}
      <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-[#242424] bg-[#121212] p-4 flex flex-col justify-between">
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-2">
            <div className="rounded-lg bg-[#EB3E2E]/15 p-2 text-[#EB3E2E]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider">Man &amp; Machine</div>
              <div className="text-[10px] text-[#888] font-mono">SAAS CONTROL CENTER</div>
            </div>
          </div>

          <nav className="flex md:flex-col gap-1 overflow-x-auto pb-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectSection(item.key)}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold whitespace-nowrap transition ${
                    active
                      ? 'bg-[#EB3E2E] text-white'
                      : 'text-[#B8B8B8] hover:bg-[#1C1C1C] hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-[#242424] hidden md:block space-y-3">
          <div className="px-2">
            <div className="text-xs font-semibold text-white truncate">{user?.name || 'Platform Staff'}</div>
            <div className="text-[10px] font-mono text-[#EB3E2E]">{user?.role}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 rounded-xl border border-[#2E2E2E] px-3 py-2 text-xs text-[#B8B8B8] hover:border-rose-500/40 hover:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">{children}</main>
    </div>
  );
}
