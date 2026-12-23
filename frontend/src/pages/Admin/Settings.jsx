import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronRight, Search, X } from 'lucide-react';
import authService from '../../services/auth.js';
import { getAuthorizedSettingsCategories } from '../../components/Settings/SettingsRegistry.js';
import AppearanceSection from '../../components/Settings/sections/AppearanceSection.jsx';
import {
  MyAccountSection,
  NotificationsSection,
  SecuritySection,
  WorkspaceSection,
} from '../../components/Settings/sections/AccountAndSecuritySections.jsx';
import {
  AttendanceSettingsSection,
  BrandingSection,
  CommunicationSection,
  FinanceSettingsSection,
  GymProfileSection,
  MembershipSettingsSection,
  RegionalSection,
  StaffAccessSection,
} from '../../components/Settings/sections/GymManagementSections.jsx';
import {
  AboutGymOSSection,
  BiometricPreferencesSection,
  DataPrivacySection,
  HelpSupportSection,
  SubscriptionBillingSection,
} from '../../components/Settings/sections/SystemSupportSections.jsx';
import { MyPendingOwnershipTransfersWidget } from '../../components/Platform/PlatformPhase2Panels.jsx';
const InvoicePrintSettings = React.lazy(() => import('../../components/Settings/sections/InvoicePrintSettings.jsx'));

export default function Settings({ onNavigate }) {
  const user = authService.getUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const categories = useMemo(() => getAuthorizedSettingsCategories(user), [user]);
  const allItems = useMemo(() => categories.flatMap((c) => c.items.map((i) => ({ ...i, categoryLabel: c.label }))), [categories]);

  const rawSection = searchParams.get('section');
  const legacyTab = searchParams.get('tab');
  const resolvedInitialId = useMemo(() => {
    if (rawSection && allItems.some((i) => i.id === rawSection)) return rawSection;
    if (legacyTab === 'gym-config' && allItems.some((i) => i.id === 'gym-profile')) return 'gym-profile';
    return allItems[0]?.id || 'my-account';
  }, [rawSection, legacyTab, allItems]);

  const [activeSectionId, setActiveSectionId] = useState(resolvedInitialId);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSectionDirty, setIsSectionDirty] = useState(false);

  useEffect(() => {
    setActiveSectionId(resolvedInitialId);
  }, [resolvedInitialId]);

  useEffect(() => {
    if (!isSectionDirty) return;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isSectionDirty]);

  const selectSection = useCallback(
    (nextId) => {
      if (nextId === activeSectionId) return;
      if (isSectionDirty && !window.confirm('You have unsaved changes in this section. Leave without saving?')) {
        return;
      }
      setIsSectionDirty(false);
      setActiveSectionId(nextId);
      setSearchParams({ section: nextId });
      setSearchQuery('');
    },
    [activeSectionId, isSectionDirty, setSearchParams]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q) ||
        (item.keywords || []).some((kw) => kw.toLowerCase().includes(q))
    );
  }, [searchQuery, allItems]);

  const renderSection = () => {
    switch (activeSectionId) {
      case 'my-account':
        return <MyAccountSection onDirtyChange={setIsSectionDirty} />;
      case 'security':
        return <SecuritySection />;
      case 'appearance':
        return <AppearanceSection />;
      case 'workspace':
        return <WorkspaceSection onNavigate={onNavigate} />;
      case 'notifications':
        return <NotificationsSection onDirtyChange={setIsSectionDirty} />;
      case 'gym-profile':
        return <GymProfileSection onDirtyChange={setIsSectionDirty} />;
      case 'branding':
        return <BrandingSection onDirtyChange={setIsSectionDirty} />;
      case 'regional':
        return <RegionalSection onDirtyChange={setIsSectionDirty} />;
      case 'membership':
        return <MembershipSettingsSection onDirtyChange={setIsSectionDirty} />;
      case 'finance':
        return <FinanceSettingsSection onDirtyChange={setIsSectionDirty} onNavigate={onNavigate} />;
      case 'invoice-print':
        return (
          <React.Suspense fallback={<div className="py-12 text-center text-xs text-[#9CA0A8]">Loading Invoice &amp; Print Settings…</div>}>
            <InvoicePrintSettings onDirtyChange={setIsSectionDirty} />
          </React.Suspense>
        );
      case 'attendance':
        return <AttendanceSettingsSection onDirtyChange={setIsSectionDirty} />;
      case 'staff-access':
        return <StaffAccessSection onNavigate={onNavigate} />;
      case 'communication':
        return <CommunicationSection onDirtyChange={setIsSectionDirty} onNavigate={onNavigate} />;
      case 'biometric':
        return <BiometricPreferencesSection onDirtyChange={setIsSectionDirty} onNavigate={onNavigate} />;
      case 'data-privacy':
        return <DataPrivacySection />;
      case 'subscription':
        return <SubscriptionBillingSection onNavigate={onNavigate} />;
      case 'help-support':
        return <HelpSupportSection onNavigate={onNavigate} />;
      case 'about':
        return <AboutGymOSSection />;
      default:
        return <MyAccountSection onDirtyChange={setIsSectionDirty} />;
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* ── HEADER & SEARCH ── */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">Settings</h1>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">
            Manage your gym, account and workspace preferences.
          </p>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search settings..."
            aria-label="Search settings"
            className="w-full bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg pl-9 pr-8 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] focus-visible:ring-1 focus-visible:ring-[var(--accent-primary)]"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {searchQuery.trim() && (
            <div className="absolute right-0 left-0 mt-1.5 z-30 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] shadow-lg max-h-80 overflow-y-auto divide-y divide-[var(--border-secondary)]">
              {searchResults.length === 0 ? (
                <div className="p-3 text-xs text-[var(--text-muted)]">No matching settings found.</div>
              ) : (
                searchResults.map((res) => {
                  const Icon = res.icon;
                  return (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => selectSection(res.id)}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text-primary)]">{res.title}</div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {res.categoryLabel} · {res.description}
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── MOBILE / TABLET SECTION SELECTOR ── */}
      <div className="lg:hidden">
        <label htmlFor="settings-mobile-nav" className="sr-only">
          Settings section
        </label>
        <select
          id="settings-mobile-nav"
          value={activeSectionId}
          onChange={(e) => selectSection(e.target.value)}
          className="w-full bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)]"
        >
          {categories.map((cat) => (
            <optgroup key={cat.id} label={cat.label}>
              {cat.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      {/* ── DESKTOP TWO-COLUMN LAYOUT ── */}
      <MyPendingOwnershipTransfersWidget currentUser={user} />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:block lg:col-span-3 sticky top-4 space-y-5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
          {categories.map((cat) => (
            <div key={cat.id} className="space-y-1">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-muted)] tracking-wide">
                {cat.label}
              </div>
              <nav aria-label={cat.label} className="space-y-0.5">
                {cat.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeSectionId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectSection(item.id)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-colors cursor-pointer text-left ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] font-medium'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                        }`}
                        strokeWidth={1.75}
                      />
                      <span className="truncate">{item.title}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          ))}
        </aside>

        <section className="lg:col-span-9 min-w-0">{renderSection()}</section>
      </div>
    </div>
  );
}
