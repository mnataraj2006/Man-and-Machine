import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import PlatformLayout from '../../components/Platform/PlatformLayout';
import platformService from '../../services/platformService';
import saasBillingService from '../../services/saasBillingService';
import NotFound from '../../components/UI/NotFound';

const PlatformDashboardView = lazy(() => import('../../components/Platform/PlatformDashboardView'));
const PlatformTenantsView = lazy(() => import('../../components/Platform/PlatformTenantsView'));
const PlatformFeaturesView = lazy(() => import('../../components/Platform/PlatformFeaturesView'));
const PlatformRevenueView = lazy(() => import('../../components/Platform/PlatformRevenueView'));
const PlatformDevicesView = lazy(() => import('../../components/Platform/PlatformDevicesView'));
const PlatformAnnouncementsView = lazy(() => import('../../components/Platform/PlatformAnnouncementsView'));
const PlatformSettingsView = lazy(() => import('../../components/Platform/PlatformSettingsView'));
const PlatformHealthView = lazy(() => import('../../components/Platform/PlatformHealthView'));
const PlatformOperationsPanel = lazy(() => import('../../components/Platform/PlatformOperationsPanel'));
const PlatformBackupsView = lazy(() => import('../../components/Platform/PlatformBackupsView'));
const PlatformSupportView = lazy(() => import('../../components/Platform/PlatformSupportView'));
const PlatformUsersView = lazy(() => import('../../components/Platform/PlatformUsersView'));
const PlatformAuditSecurityView = lazy(() => import('../../components/Platform/PlatformAuditSecurityView'));
const PlatformBillingAdmin = lazy(() => import('../Admin/PlatformBillingAdmin'));

const VALID_SECTIONS = new Set([
  'dashboard',
  'tenants',
  'plans',
  'features',
  'revenue',
  'devices',
  'support',
  'users',
  'announcements',
  'audit',
  'health',
  'operations',
  'incidents',
  'backups',
  'settings',
]);

const resolveSectionFromPath = (path) => {
  if (!path || path === '/platform' || path === '/platform/') return 'dashboard';
  const sub = path.replace(/^\/platform\/?/, '').split('/')[0];
  if (!sub) return 'dashboard';
  if (sub === 'billing' || sub === 'subscriptions') return 'plans';
  if (sub === 'system-health') return 'health';
  return VALID_SECTIONS.has(sub) ? sub : 'not_found';
};

const resolveTenantIdFromPath = (path) => {
  const m = String(path || '').match(/^\/platform\/tenants\/([a-f0-9]{24})/i);
  return m ? m[1] : null;
};

export default function PlatformControlCenter({ currentPath: propCurrentPath, onNavigate }) {
  const location = useLocation();
  const activePath = location?.pathname || propCurrentPath || '/platform/dashboard';
  const section = resolveSectionFromPath(activePath);
  const tenantPlanFilter = React.useMemo(() => {
    try {
      return new URLSearchParams(location?.search || '').get('planId') || '';
    } catch {
      return '';
    }
  }, [location?.search]);

  const handleSelectSection = (nextSection) => {
    if (onNavigate) {
      onNavigate(`/platform/${nextSection}`);
    }
  };
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  const [dashboard, setDashboard] = useState(null);
  const [dashboardPeriod, setDashboardPeriod] = useState(30);
  const [dashboardCustomRange, setDashboardCustomRange] = useState({ from: '', to: '' });
  const [dashboardEnvironment, setDashboardEnvironment] = useState('LIVE');
  const [dashboardGymQuery, setDashboardGymQuery] = useState({
    gymSearch: '',
    gymStatus: 'ALL',
    gymSortBy: 'lastActivity',
    gymSortDir: 'desc',
    gymPage: 1,
    gymLimit: 8,
  });
  const [dashboardExporting, setDashboardExporting] = useState(false);
  const [dashboardLastRefreshed, setDashboardLastRefreshed] = useState(null);
  const [dashboardError, setDashboardError] = useState('');
  const dashboardAbortRef = React.useRef(null);
  const [tenantsData, setTenantsData] = useState({ items: [], pagination: {} });
  const [onboardingData, setOnboardingData] = useState(null);
  const [tenantPlans, setTenantPlans] = useState([]);
  const [activeSupportSessions, setActiveSupportSessions] = useState([]);
  const [, setSupportTick] = useState(0);
  const [supportFilters, setSupportFilters] = useState({
    search: '',
    status: 'ALL',
    priority: 'ALL',
    tenantId: '',
    assignedToUserId: '',
    page: 1,
    limit: 25,
  });
  const [tenantSearch, setTenantSearch] = useState('');
  const [tenantStatusFilter, setTenantStatusFilter] = useState('ALL');
  const [tenantEnvironment, setTenantEnvironment] = useState('LIVE');
  const [tenantTab, setTenantTab] = useState('directory');
  const [tenantFilters, setTenantFilters] = useState({
    subscriptionStatus: 'ALL',
    planId: '',
    onboardingStatus: 'ALL',
    paymentStatus: 'ALL',
    deviceConnectivity: 'ALL',
    bridgeConnectivity: 'ALL',
    from: '',
    to: '',
    upcomingRenewals: '',
    sortBy: 'createdAt',
    sortDir: 'desc',
  });
  const [tenantPage, setTenantPage] = useState(1);
  const [tenantLimit, setTenantLimit] = useState(25);
  const [tenantsLastRefreshed, setTenantsLastRefreshed] = useState(null);
  const [tenantsExporting, setTenantsExporting] = useState(false);
  const [tenantsError, setTenantsError] = useState('');
  const tenantsAbortRef = React.useRef(null);
  const [selectedTenantDetail, setSelectedTenantDetail] = useState(null);
  const [tenantDetailLoading, setTenantDetailLoading] = useState(false);
  const [devicesData, setDevicesData] = useState({ items: [] });
  const [devicesError, setDevicesError] = useState('');
  const [devicesRefreshedAt, setDevicesRefreshedAt] = useState(null);
  const [deviceDetail, setDeviceDetail] = useState(null);
  const [deviceDetailLoading, setDeviceDetailLoading] = useState(false);
  const [deviceFilters, setDeviceFilters] = useState({
    search: '',
    status: 'ALL',
    tenantId: '',
    branchId: '',
    model: 'ALL',
    protocol: 'ALL',
    syncStatus: 'ALL',
    page: 1,
    limit: 25,
  });
  const [ticketsData, setTicketsData] = useState({ items: [] });
  const [showNewCase, setShowNewCase] = useState(false);
  const [supportTenants, setSupportTenants] = useState([]);
  const [caseForm, setCaseForm] = useState({
    tenantId: '',
    contactPerson: '',
    contactChannel: 'PHONE',
    category: 'GENERAL',
    priority: 'MEDIUM',
    status: 'OPEN',
    assignedToUserId: '',
    description: '',
    internalNote: '',
    resolutionDetails: '',
  });
  const [platformUsers, setPlatformUsers] = useState([]);
  const [announcementsData, setAnnouncementsData] = useState(null);
  const [announcementsError, setAnnouncementsError] = useState('');
  const [announcementFilters, setAnnouncementFilters] = useState({
    search: '',
    status: 'ALL',
    category: 'ALL',
    priority: 'ALL',
    targetScope: 'ALL',
    sort: 'newest',
    page: 1,
    limit: 20,
  });
  const [auditLogs, setAuditLogs] = useState({ items: [] });
  const [health, setHealth] = useState(null);
  const [settings, setSettings] = useState(null);
  const [settingsWorkspace, setSettingsWorkspace] = useState(null);
  const [settingsError, setSettingsError] = useState('');
  const [featuresCatalog, setFeaturesCatalog] = useState([]);
  const [featuresPlans, setFeaturesPlans] = useState([]);
  const [featuresSummary, setFeaturesSummary] = useState(null);
  const [featuresError, setFeaturesError] = useState('');
  const [revenueData, setRevenueData] = useState({ report: null, paymentsData: { items: [], pagination: {} }, invoices: [] });
  const [revenueError, setRevenueError] = useState('');
  const revenueAbortRef = React.useRef(null);
  const [revenueFilters, setRevenueFilters] = useState({
    preset: '30d',
    from: '',
    to: '',
    granularity: 'daily',
    tenantId: '',
    planId: '',
    status: 'ALL',
    provider: 'ALL',
    environment: 'LIVE',
    search: '',
    page: 1,
    limit: 25,
  });
  const [userForm, setUserForm] = useState({ name: '', email: '', password: '', role: 'PLATFORM_SUPPORT' });
  const [replyDrafts, setReplyDrafts] = useState({});

  const showNotice = useCallback((arg1, arg2) => {
    const isFirstType = ['success', 'error', 'info', 'warning'].includes(arg1);
    const type = isFirstType ? arg1 : (['success', 'error', 'info', 'warning'].includes(arg2) ? arg2 : 'info');
    const msg = isFirstType ? arg2 : arg1;
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadActiveSupportSessions = useCallback(async () => {
    try {
      const res = await platformService.listActiveSupportAccess();
      setActiveSupportSessions(res.sessions || []);
    } catch {
      // ignore if user lacks SUPPORT_ACCESS permission
    }
  }, []);

  useEffect(() => {
    loadActiveSupportSessions();
  }, [loadActiveSupportSessions]);

  useEffect(() => {
    if (activeSupportSessions.length === 0) return undefined;
    const timer = setInterval(() => setSupportTick((t) => t + 1), 15000);
    return () => clearInterval(timer);
  }, [activeSupportSessions.length]);

  const loadSection = useCallback(async () => {
    setLoading(true);
    try {
      if (section === 'dashboard') {
        if (dashboardAbortRef.current) dashboardAbortRef.current.abort();
        const controller = new AbortController();
        dashboardAbortRef.current = controller;
        setDashboardError('');
        const params = {
          days: dashboardPeriod,
          environment: dashboardEnvironment,
          ...dashboardGymQuery,
        };
        if (dashboardPeriod === 'custom' && dashboardCustomRange.from && dashboardCustomRange.to) {
          params.from = dashboardCustomRange.from;
          params.to = dashboardCustomRange.to;
        }
        const res = await platformService.getDashboard(params, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setDashboard(res);
          setDashboardLastRefreshed(res.refreshedAt || new Date().toISOString());
        }
      } else if (section === 'tenants') {
        if (tenantsAbortRef.current) tenantsAbortRef.current.abort();
        const controller = new AbortController();
        tenantsAbortRef.current = controller;
        setTenantsError('');
        const [res, obRes, pRes] = await Promise.all([
          platformService.listTenants(
            {
              search: tenantSearch,
              status: tenantStatusFilter,
              environment: tenantEnvironment,
              tab: tenantTab === 'archived' ? 'archived' : 'directory',
              planId: tenantFilters.planId || tenantPlanFilter,
              subscriptionStatus: tenantFilters.subscriptionStatus,
              onboardingStatus: tenantFilters.onboardingStatus,
              paymentStatus: tenantFilters.paymentStatus,
              deviceConnectivity: tenantFilters.deviceConnectivity,
              bridgeConnectivity: tenantFilters.bridgeConnectivity,
              from: tenantFilters.from,
              to: tenantFilters.to,
              upcomingRenewals: tenantFilters.upcomingRenewals,
              sortBy: tenantFilters.sortBy,
              sortDir: tenantFilters.sortDir,
              page: tenantPage,
              limit: tenantLimit,
            },
            { signal: controller.signal }
          ),
          platformService.getOnboardingOverview({ environment: tenantEnvironment }).catch(() => null),
          saasBillingService.listAllPlans().catch(() => ({ plans: [] })),
        ]);
        if (!controller.signal.aborted) {
          setTenantsData(res);
          setTenantsLastRefreshed(new Date().toISOString());
          if (obRes) setOnboardingData(obRes);
          setTenantPlans(pRes.plans || []);
        }
        const deepTenantId = resolveTenantIdFromPath(activePath);
        if (deepTenantId) {
          setTenantDetailLoading(true);
          const detail = await platformService.getTenantDetails(deepTenantId).catch(() => null);
          setSelectedTenantDetail(detail);
          setTenantDetailLoading(false);
        } else {
          setSelectedTenantDetail(null);
        }
      } else if (section === 'features') {
        setFeaturesError('');
        const res = await platformService.getFeatureCatalog();
        setFeaturesCatalog(res.features || []);
        setFeaturesPlans(res.plans || []);
        setFeaturesSummary(res.summary || null);
      } else if (section === 'revenue') {
        if (revenueAbortRef.current) revenueAbortRef.current.abort();
        const controller = new AbortController();
        revenueAbortRef.current = controller;
        setRevenueError('');
        const [repRes, payRes, invRes] = await Promise.allSettled([
          platformService.getRevenueReport(
            {
              preset: revenueFilters.preset,
              from: revenueFilters.from,
              to: revenueFilters.to,
              granularity: revenueFilters.granularity,
              tenantId: revenueFilters.tenantId,
              planId: revenueFilters.planId,
              status: revenueFilters.status,
              provider: revenueFilters.provider,
              environment: revenueFilters.environment,
            },
            { signal: controller.signal }
          ),
          platformService.listPayments(revenueFilters, { signal: controller.signal }),
          platformService.listInvoices({ limit: 25 }, { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return;

        const aborted = [repRes, payRes, invRes].some((r) => r.status === 'rejected' && r.reason?.name === 'AbortError');
        if (aborted) return;

        const failedPrimary = repRes.status === 'rejected' || payRes.status === 'rejected';
        if (failedPrimary) {
          const rawMsg = repRes.reason?.message || payRes.reason?.message || '';
          const safeMsg = /ReferenceError|TypeError|is not defined/i.test(rawMsg) || !rawMsg
            ? 'Revenue information is temporarily unavailable. Please try again.'
            : rawMsg;
          setRevenueError(safeMsg);
          showNotice('error', safeMsg);
        }
        setRevenueData((prev) => ({
          report: repRes.status === 'fulfilled' ? repRes.value : prev.report,
          paymentsData: payRes.status === 'fulfilled' ? payRes.value : prev.paymentsData,
          invoices: invRes.status === 'fulfilled' ? (invRes.value.items || []) : prev.invoices,
        }));
      } else if (section === 'devices') {
        setDevicesError('');
        const res = await platformService.listDeviceFleet(deviceFilters);
        setDevicesData(res);
        setDevicesRefreshedAt(new Date());
      } else if (section === 'support') {
        const [res, tRes, uRes] = await Promise.all([
          platformService.listSupportTickets(supportFilters),
          platformService.listTenants({ limit: 100 }).catch(() => ({ items: [] })),
          platformService.listPlatformUsers().catch(() => ({ users: [] })),
        ]);
        setTicketsData(res);
        setSupportTenants(tRes.items || []);
        setPlatformUsers(uRes.users || []);
      } else if (section === 'users') {
        const res = await platformService.listPlatformUsers();
        setPlatformUsers(res.users || []);
      } else if (section === 'announcements') {
        setAnnouncementsError('');
        const res = await platformService.listAnnouncements(announcementFilters);
        setAnnouncementsData(res);
      } else if (section === 'audit') {
        const res = await platformService.listAuditLogs({ limit: 40 });
        setAuditLogs(res);
      } else if (section === 'health') {
        const res = await platformService.getSystemHealth();
        setHealth(res.health);
      } else if (section === 'settings') {
        setSettingsError('');
        const res = await platformService.getSettings();
        setSettings(res.settings);
        setSettingsWorkspace(res.workspace || null);
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (section === 'dashboard') {
        setDashboardError(err.message || 'Unable to load platform dashboard');
      } else if (section === 'tenants') {
        setTenantsError(err.message || 'Unable to load tenants');
      } else if (section === 'features') {
        setFeaturesError(err.message || 'Unable to load platform features');
      } else if (section === 'revenue') {
        setRevenueError(err.message || 'Unable to load revenue data');
      } else if (section === 'devices') {
        setDevicesError(err.message || 'Unable to load device information');
      } else if (section === 'announcements') {
        setAnnouncementsError(err.message || 'Unable to load announcements');
      } else if (section === 'settings') {
        setSettingsError(err.message || 'Unable to load platform settings');
      }
      showNotice('error', err.message || 'Failed to load section');
    } finally {
      setLoading(false);
    }
  }, [section, tenantSearch, tenantStatusFilter, tenantEnvironment, tenantTab, tenantFilters, tenantPage, tenantLimit, dashboardPeriod, dashboardCustomRange, dashboardEnvironment, dashboardGymQuery, revenueFilters, deviceFilters, announcementFilters, supportFilters, activePath, showNotice]);

  useEffect(() => {
    if (section !== 'plans' && section !== 'not_found') {
      loadSection();
    }
  }, [section, loadSection]);

  const handleToggleTenantStatus = async (tenantId, status) => {
    try {
      await platformService.updateTenantStatus(tenantId, {
        status,
        reason: `Updated to ${status} from Platform Control Center`,
      });
      showNotice('success', `Tenant status updated to ${status}.`);
      loadSection();
    } catch (err) {
      showNotice('error', err.message || 'Failed to update tenant');
    }
  };

  const handleSaveAnnouncement = async (payload) => {
    try {
      const res = await platformService.sendAnnouncement(payload);
      const statusLabel = res.announcement?.status === 'DRAFT'
        ? 'Announcement saved as draft.'
        : res.announcement?.status === 'SCHEDULED'
        ? 'Announcement scheduled.'
        : 'Platform announcement published.';
      showNotice('success', statusLabel);
      loadSection();
      return res;
    } catch (err) {
      showNotice('error', err.message || 'Failed to save announcement');
      throw err;
    }
  };

  const handleUpdateAnnouncement = async (id, payload) => {
    try {
      const res = await platformService.updateAnnouncement(id, payload);
      showNotice('success', 'Announcement updated.');
      loadSection();
      return res;
    } catch (err) {
      showNotice('error', err.message || 'Failed to update announcement');
      throw err;
    }
  };

  const handlePublishAnnouncement = async (id) => {
    try {
      const res = await platformService.publishAnnouncement(id);
      showNotice('success', 'Announcement published.');
      loadSection();
      return res;
    } catch (err) {
      showNotice('error', err.message || 'Failed to publish announcement');
      throw err;
    }
  };

  const handleCancelAnnouncement = async (id) => {
    try {
      const res = await platformService.cancelAnnouncement(id);
      showNotice('success', 'Scheduled announcement cancelled and reverted to draft.');
      loadSection();
      return res;
    } catch (err) {
      showNotice('error', err.message || 'Failed to cancel scheduled announcement');
      throw err;
    }
  };

  const handleDuplicateAnnouncement = async (id) => {
    try {
      const res = await platformService.duplicateAnnouncement(id);
      showNotice('success', 'Announcement duplicated as draft.');
      loadSection();
      return res;
    } catch (err) {
      showNotice('error', err.message || 'Failed to duplicate announcement');
      throw err;
    }
  };

  const handleArchiveAnnouncement = async (id) => {
    try {
      const res = await platformService.archiveAnnouncement(id);
      showNotice('success', 'Announcement archived.');
      loadSection();
      return res;
    } catch (err) {
      showNotice('error', err.message || 'Failed to archive announcement');
      throw err;
    }
  };

  const handleRestoreAnnouncement = async (id) => {
    try {
      const res = await platformService.restoreAnnouncement(id);
      showNotice('success', 'Announcement restored to draft.');
      loadSection();
      return res;
    } catch (err) {
      showNotice('error', err.message || 'Failed to restore announcement');
      throw err;
    }
  };

  const handleDeleteAnnouncement = async (id) => {
    try {
      const res = await platformService.deleteAnnouncement(id);
      showNotice('success', 'Announcement deleted.');
      loadSection();
      return res;
    } catch (err) {
      showNotice('error', err.message || 'Failed to delete announcement');
      throw err;
    }
  };

  const handleCreatePlatformUser = async (e) => {
    e.preventDefault();
    try {
      await platformService.createPlatformUser(userForm);
      setUserForm({ name: '', email: '', password: '', role: 'PLATFORM_SUPPORT' });
      showNotice('success', 'Platform staff user created.');
      loadSection();
    } catch (err) {
      showNotice('error', err.message || 'Failed to create platform user');
    }
  };

  const handleTogglePlatformUserStatus = async (userItem) => {
    const nextStatus = userItem.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await platformService.updatePlatformUser(userItem._id, { status: nextStatus });
      showNotice('success', `User ${userItem.name} marked ${nextStatus}.`);
      loadSection();
    } catch (err) {
      showNotice('error', err.message || 'Failed to update platform user');
    }
  };

  const handleReplyTicket = async (ticketId) => {
    const body = (replyDrafts[ticketId] || '').trim();
    if (!body) return;
    try {
      await platformService.replySupportTicket(ticketId, { body });
      setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
      showNotice('success', 'Support reply sent.');
      loadSection();
    } catch (err) {
      showNotice('error', err.message || 'Failed to send reply');
    }
  };

  const handleUpdateTicketStatus = async (ticketId, status) => {
    try {
      await platformService.updateSupportTicket(ticketId, { status });
      showNotice('success', `Ticket updated to ${status}.`);
      loadSection();
    } catch (err) {
      showNotice('error', err.message || 'Failed to update ticket status');
    }
  };

  return (
    <PlatformLayout activeSection={section} onSelectSection={handleSelectSection} onNavigate={onNavigate}>
      <div className="space-y-6">
        {activeSupportSessions.map((sess) => {
          const minsLeft = Math.max(0, Math.ceil((new Date(sess.expiresAt).getTime() - Date.now()) / 60000));
          return (
            <div
              key={sess._id}
              className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-sky-200"
            >
              <div>
                <strong className="text-white">ACTIVE READ-ONLY SUPPORT SESSION:</strong>{' '}
                {sess.tenantId?.name || 'Tenant'} • Session <code className="font-mono">{String(sess._id).slice(-6)}</code> • Scope: <strong className="text-emerald-300">READ-ONLY</strong> • Remaining: <strong className="text-white">{minsLeft}m</strong>
              </div>
              <div className="flex items-center gap-2">
                {sess.tenantId?._id && (
                  <button
                    type="button"
                    onClick={() => onNavigate && onNavigate(`/platform/tenants/${sess.tenantId._id}`)}
                    className="rounded-lg border border-sky-400/40 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Open Tenant
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await platformService.revokeSupportAccess(sess._id);
                      showNotice('success', 'Support access session exited and revoked.');
                      await loadActiveSupportSessions();
                    } catch (err) {
                      showNotice('error', err.message || 'Failed to revoke support session');
                    }
                  }}
                  className="rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  Exit Support Session
                </button>
              </div>
            </div>
          );
        })}

        {toast && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
              toast.type === 'error'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {toast.msg}
          </div>
        )}

        <Suspense fallback={<div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-6 text-xs text-[#9CA0A8] flex items-center gap-2"><RefreshCw className="h-4 w-4 animate-spin" /> Loading workspace...</div>}>
        {section === 'not_found' && (
          <NotFound compact path={activePath} onNavigate={onNavigate} />
        )}

        {section === 'dashboard' && (
          <PlatformDashboardView
            dashboard={dashboard}
            loading={loading}
            error={dashboardError}
            periodDays={dashboardPeriod}
            customRange={dashboardCustomRange}
            onChangePeriod={(nextPeriod) => {
              setDashboardPeriod(nextPeriod);
              setDashboardGymQuery((q) => ({ ...q, gymPage: 1 }));
            }}
            onChangeCustomRange={(nextRange) => {
              setDashboardCustomRange(nextRange);
              if (nextRange.from && nextRange.to) setDashboardPeriod('custom');
            }}
            environment={dashboardEnvironment}
            onChangeEnvironment={(nextEnv) => {
              setDashboardEnvironment(nextEnv);
              setDashboardGymQuery((q) => ({ ...q, gymPage: 1 }));
            }}
            gymQuery={dashboardGymQuery}
            onChangeGymQuery={setDashboardGymQuery}
            lastRefreshedAt={dashboardLastRefreshed}
            exporting={dashboardExporting}
            onRefresh={async () => {
              if (dashboardAbortRef.current) dashboardAbortRef.current.abort();
              const controller = new AbortController();
              dashboardAbortRef.current = controller;
              setLoading(true);
              setDashboardError('');
              try {
                const params = {
                  days: dashboardPeriod,
                  environment: dashboardEnvironment,
                  refresh: '1',
                  ...dashboardGymQuery,
                };
                if (dashboardPeriod === 'custom' && dashboardCustomRange.from && dashboardCustomRange.to) {
                  params.from = dashboardCustomRange.from;
                  params.to = dashboardCustomRange.to;
                }
                const res = await platformService.getDashboard(params, { signal: controller.signal });
                if (!controller.signal.aborted) {
                  setDashboard(res);
                  setDashboardLastRefreshed(res.refreshedAt || new Date().toISOString());
                }
              } catch (err) {
                if (err?.name !== 'AbortError') {
                  setDashboardError(err.message || 'Unable to refresh platform dashboard');
                  showNotice('error', err.message || 'Failed to refresh dashboard');
                }
              } finally {
                setLoading(false);
              }
            }}
            onExportCsv={async () => {
              setDashboardExporting(true);
              try {
                const params = {
                  days: dashboardPeriod,
                  environment: dashboardEnvironment,
                };
                if (dashboardPeriod === 'custom' && dashboardCustomRange.from && dashboardCustomRange.to) {
                  params.from = dashboardCustomRange.from;
                  params.to = dashboardCustomRange.to;
                }
                await platformService.exportDashboardCsv(params, `gymos-platform-overview-${dashboardEnvironment.toLowerCase()}.csv`);
                showNotice('success', 'Platform overview report exported');
              } catch (err) {
                showNotice('error', err.message || 'Failed to export platform report');
              } finally {
                setDashboardExporting(false);
              }
            }}
            onSelectSection={handleSelectSection}
            onOpenTenant={(tenantId) => {
              if (onNavigate && tenantId) onNavigate(`/platform/tenants/${tenantId}`);
              else handleSelectSection('tenants');
            }}
          />
        )}

        {section === 'tenants' && (
          <PlatformTenantsView
            tenantsData={tenantsData}
            onboardingData={onboardingData}
            plans={tenantPlans}
            loading={loading}
            error={tenantsError}
            search={tenantSearch}
            statusFilter={tenantStatusFilter}
            environment={tenantEnvironment}
            activeTab={tenantTab}
            filters={tenantFilters}
            page={tenantPage}
            limit={tenantLimit}
            lastRefreshedAt={tenantsLastRefreshed}
            exporting={tenantsExporting}
            selectedDetail={selectedTenantDetail}
            detailLoading={tenantDetailLoading}
            onNotify={showNotice}
            onSelectSection={handleSelectSection}
            onSupportSessionChanged={loadActiveSupportSessions}
            onTabChange={(nextTab) => {
              setTenantTab(nextTab);
              setTenantPage(1);
            }}
            onEnvironmentChange={(nextEnv) => {
              setTenantEnvironment(nextEnv);
              setTenantPage(1);
            }}
            onFiltersChange={(nextFilters) => {
              setTenantFilters(nextFilters);
              setTenantPage(1);
            }}
            onSearchChange={(val) => {
              setTenantSearch(val);
              setTenantPage(1);
            }}
            onSearchSubmit={loadSection}
            onClearSearch={() => {
              setTenantSearch('');
              setTenantStatusFilter('ALL');
              setTenantFilters({
                subscriptionStatus: 'ALL',
                planId: '',
                onboardingStatus: 'ALL',
                paymentStatus: 'ALL',
                deviceConnectivity: 'ALL',
                bridgeConnectivity: 'ALL',
                from: '',
                to: '',
                upcomingRenewals: '',
                sortBy: 'createdAt',
                sortDir: 'desc',
              });
              setTenantPage(1);
            }}
            onStatusChange={(val) => {
              setTenantStatusFilter(val);
              setTenantPage(1);
            }}
            onPageChange={(nextPage) => setTenantPage(nextPage)}
            onLimitChange={(nextLimit) => {
              setTenantLimit(nextLimit);
              setTenantPage(1);
            }}
            onRefresh={loadSection}
            onExportCsv={async () => {
              setTenantsExporting(true);
              try {
                await platformService.exportTenantsCsv(
                  {
                    search: tenantSearch,
                    status: tenantStatusFilter,
                    environment: tenantEnvironment,
                    tab: tenantTab === 'archived' ? 'archived' : 'directory',
                    ...tenantFilters,
                  },
                  `gymos-gyms-${tenantEnvironment.toLowerCase()}.csv`
                );
                showNotice('success', 'Gym directory exported');
              } catch (err) {
                showNotice('error', err.message || 'Failed to export gym directory');
              } finally {
                setTenantsExporting(false);
              }
            }}
            onOpenDetail={async (tenantId) => {
              if (onNavigate) onNavigate(`/platform/tenants/${tenantId}`);
              setTenantDetailLoading(true);
              try {
                const detail = await platformService.getTenantDetails(tenantId);
                setSelectedTenantDetail(detail);
              } catch (err) {
                showNotice('error', err.message || 'Failed to load gym details');
              } finally {
                setTenantDetailLoading(false);
              }
            }}
            onCloseDetail={() => {
              setSelectedTenantDetail(null);
              if (onNavigate) onNavigate('/platform/tenants');
            }}
            onCreateTenant={async (payload) => {
              const created = await platformService.createTenant(payload);
              showNotice('success', 'Gym provisioned successfully.');
              await loadSection();
              return created;
            }}
            onUpdateTenant={async (tenantId, payload) => {
              await platformService.updateTenant(tenantId, payload);
              showNotice('success', 'Gym updated successfully.');
              await loadSection();
            }}
            onUpdateStatus={async (tenantId, status, reason) => {
              await platformService.updateTenantStatus(tenantId, { status, reason });
              showNotice('success', `Gym status updated to ${status}.`);
              await loadSection();
            }}
            onRestoreTenant={async (tenantId, reason) => {
              await platformService.restoreTenant(tenantId, { reason });
              showNotice('success', 'Archived gym restored.');
              await loadSection();
            }}
            onCompleteOnboarding={async (tenantId) => {
              await platformService.completeTenantOnboarding(tenantId);
              showNotice('success', 'Gym onboarding marked as completed.');
              await loadSection();
            }}
          />
        )}

        {section === 'plans' && <PlatformBillingAdmin activePath={activePath} onNavigate={onNavigate} />}

        {section === 'features' && (
          <PlatformFeaturesView
            features={featuresCatalog}
            plans={featuresPlans}
            summary={featuresSummary}
            loading={loading}
            error={featuresError}
            onRefresh={loadSection}
            onSavePlanFeatures={async (planId, enabledFeatures, changeSummary = '') => {
              await saasBillingService.updatePlan(planId, { enabledFeatures, changeSummary });
              showNotice('success', 'Plan feature matrix updated.');
              await loadSection();
            }}
            onBulkSavePlanMatrix={async (updates, changeSummary = '') => {
              const res = await platformService.bulkUpdatePlanMatrix({ updates, changeSummary });
              if (Array.isArray(res.features)) setFeaturesCatalog(res.features);
              if (Array.isArray(res.plans)) setFeaturesPlans(res.plans);
              if (res.summary) setFeaturesSummary(res.summary);
              showNotice('success', 'Plan feature assignments saved.');
              return res;
            }}
            onPreviewPlanChanges={async (planId, enabledFeatures) => {
              const res = await saasBillingService.previewPlanChanges(planId, { enabledFeatures });
              return res.preview;
            }}
            onNotify={showNotice}
            onUpdateFeature={async (key, payload) => {
              await platformService.updateFeature(key, payload);
              showNotice('success', `Feature ${key} updated.`);
              await loadSection();
            }}
            onToggleStatus={async (key, nextActive) => {
              await platformService.updateFeatureStatus(key, { isActive: nextActive });
              showNotice('success', `Feature ${key} ${nextActive ? 'activated' : 'deactivated'}.`);
              await loadSection();
            }}
            onNavigateSection={(sec) => handleSelectSection(sec)}
            onOpenTenant={(tenantId) => {
              if (onNavigate && tenantId) onNavigate(`/platform/tenants/${tenantId}`);
              else handleSelectSection('tenants');
            }}
          />
        )}

        {section === 'revenue' && (
          <PlatformRevenueView
            report={revenueData.report}
            paymentsData={revenueData.paymentsData}
            invoices={revenueData.invoices}
            loading={loading}
            error={revenueError}
            filters={revenueFilters}
            onChangeFilter={(patch) => setRevenueFilters((prev) => ({ ...prev, ...patch }))}
            onResetFilters={() =>
              setRevenueFilters({
                preset: '30d',
                from: '',
                to: '',
                granularity: 'daily',
                tenantId: '',
                planId: '',
                status: 'ALL',
                provider: 'ALL',
                environment: 'LIVE',
                search: '',
                page: 1,
                limit: 25,
              })
            }
            onRefresh={loadSection}
            onExportCsv={async () => {
              try {
                await platformService.exportRevenueCsv(revenueFilters);
              } catch (err) {
                showNotice('error', err.message || 'Failed to export CSV');
              }
            }}
            onRefundPayment={async (paymentId, payload) => {
              await saasBillingService.refundPayment(paymentId, payload);
              showNotice('success', 'SaaS payment refund processed.');
              await loadSection();
            }}
            onDownloadInvoice={async (invoiceId, filename) => {
              try {
                await platformService.downloadPlatformInvoice(invoiceId, filename);
              } catch (err) {
                showNotice('error', err.message || 'Failed to download invoice');
              }
            }}
            onOpenTenant={(tenantId) => {
              if (onNavigate && tenantId) onNavigate(`/platform/tenants/${tenantId}`);
              else handleSelectSection('tenants');
            }}
          />
        )}

        {section === 'devices' && (
          <PlatformDevicesView
            devicesData={devicesData}
            loading={loading}
            error={devicesError}
            lastRefreshedAt={devicesRefreshedAt}
            filters={deviceFilters}
            onChangeFilter={(patch) => setDeviceFilters((prev) => ({ ...prev, ...patch }))}
            onResetFilters={() =>
              setDeviceFilters({
                search: '',
                status: 'ALL',
                tenantId: '',
                branchId: '',
                model: 'ALL',
                protocol: 'ALL',
                syncStatus: 'ALL',
                page: 1,
                limit: 25,
              })
            }
            onRefresh={loadSection}
            deviceDetail={deviceDetail}
            detailLoading={deviceDetailLoading}
            onOpenDeviceDetail={async (deviceId) => {
              setDeviceDetailLoading(true);
              try {
                const detail = await platformService.getDeviceDetail(deviceId);
                setDeviceDetail(detail);
              } catch (err) {
                showNotice('error', err.message || 'Failed to load device details');
              } finally {
                setDeviceDetailLoading(false);
              }
            }}
            onCloseDeviceDetail={() => setDeviceDetail(null)}
            onQueueCommand={async (deviceId, commandType) => {
              try {
                await platformService.queueDeviceCommand(deviceId, commandType);
                showNotice('success', `Queued ${commandType} command.`);
                const detail = await platformService.getDeviceDetail(deviceId);
                setDeviceDetail(detail);
                await loadSection();
              } catch (err) {
                showNotice('error', err.message || 'Failed to queue command');
              }
            }}
            onRetryCommand={async (commandId) => {
              try {
                await platformService.retryDeviceCommand(commandId);
                showNotice('success', 'Failed command re-queued.');
                await loadSection();
              } catch (err) {
                showNotice('error', err.message || 'Failed to retry command');
              }
            }}
            onDisableDevice={async (deviceId, reason) => {
              try {
                await platformService.disableDevice(deviceId, reason);
                showNotice('success', 'Device disabled.');
                await loadSection();
              } catch (err) {
                showNotice('error', err.message || 'Failed to disable device');
              }
            }}
            onEnableDevice={async (deviceId, reason) => {
              try {
                await platformService.enableDevice(deviceId, reason);
                showNotice('success', 'Device enabled.');
                await loadSection();
              } catch (err) {
                showNotice('error', err.message || 'Failed to enable device');
              }
            }}
            onRevokeBridge={async (bridgeId) => {
              try {
                await platformService.revokeBridge(bridgeId, 'Revoked from Platform Device Management');
                showNotice('success', 'Bridge revoked.');
                await loadSection();
              } catch (err) {
                showNotice('error', err.message || 'Failed to revoke bridge');
              }
            }}
            onOpenTenant={(tenantId) => {
              if (onNavigate && tenantId) onNavigate(`/platform/tenants/${tenantId}`);
              else handleSelectSection('tenants');
            }}
          />
        )}

        {section === 'support' && (
          <PlatformSupportView
            ticketsData={ticketsData}
            supportTenants={supportTenants}
            platformUsers={platformUsers}
            loading={loading}
            filters={supportFilters}
            onChangeFilter={(patch) => setSupportFilters((prev) => ({ ...prev, ...patch }))}
            onResetFilters={() =>
              setSupportFilters({
                search: '',
                status: 'ALL',
                priority: 'ALL',
                tenantId: '',
                assignedToUserId: '',
                page: 1,
                limit: 25,
              })
            }
            onRefresh={loadSection}
            onCreateCase={async (payload) => {
              await platformService.createSupportTicket(payload);
              showNotice('success', 'Internal support case logged.');
              await loadSection();
            }}
            onReplyTicket={async (ticketId, payload) => {
              await platformService.replySupportTicket(ticketId, payload);
              showNotice('success', payload.isInternalNote ? 'Internal note added.' : 'Support reply sent.');
              await loadSection();
            }}
            onUpdateTicket={async (ticketId, payload) => {
              await platformService.updateSupportTicket(ticketId, payload);
              showNotice('success', 'Support ticket updated.');
              await loadSection();
            }}
            onOpenTenant={(tenantId) => {
              if (onNavigate && tenantId) onNavigate(`/platform/tenants/${tenantId}`);
              else handleSelectSection('tenants');
            }}
          />
        )}

        {section === 'users' && (
          <PlatformUsersView
            users={platformUsers}
            onRefresh={loadSection}
            onNotify={showNotice}
          />
        )}

        {section === 'announcements' && (
          <PlatformAnnouncementsView
            data={announcementsData}
            loading={loading}
            error={announcementsError}
            filters={announcementFilters}
            onChangeFilter={(patch) =>
              setAnnouncementFilters((prev) => ({
                ...prev,
                ...patch,
                page: Object.prototype.hasOwnProperty.call(patch, 'page') ? patch.page : 1,
              }))
            }
            onResetFilters={() =>
              setAnnouncementFilters({
                search: '',
                status: 'ALL',
                category: 'ALL',
                priority: 'ALL',
                targetScope: 'ALL',
                sort: 'newest',
                page: 1,
                limit: 20,
              })
            }
            onRefresh={loadSection}
            onSaveAnnouncement={handleSaveAnnouncement}
            onUpdateAnnouncement={handleUpdateAnnouncement}
            onPublishAnnouncement={handlePublishAnnouncement}
            onCancelAnnouncement={handleCancelAnnouncement}
            onDuplicateAnnouncement={handleDuplicateAnnouncement}
            onArchiveAnnouncement={handleArchiveAnnouncement}
            onRestoreAnnouncement={handleRestoreAnnouncement}
            onDeleteAnnouncement={handleDeleteAnnouncement}
          />
        )}

        {section === 'audit' && (
          <PlatformAuditSecurityView onNotify={showNotice} />
        )}

        {section === 'health' && (
          <PlatformHealthView onNotify={showNotice} onNavigateSection={handleSelectSection} />
        )}

        {section === 'operations' && (
          <PlatformOperationsPanel mode="operations" onNotify={showNotice} />
        )}

        {section === 'incidents' && (
          <PlatformOperationsPanel mode="incidents" onNotify={showNotice} />
        )}

        {section === 'backups' && (
          <PlatformBackupsView onNotify={showNotice} />
        )}

        {section === 'settings' && (
          <PlatformSettingsView
            settings={settings}
            workspace={settingsWorkspace}
            loading={loading}
            error={settingsError}
            onRefresh={loadSection}
            onNotify={showNotice}
            onNavigateSection={handleSelectSection}
            onSaveSettings={async (payload) => {
              const res = await platformService.updateSettings(payload);
              setSettings(res.settings);
              if (res.workspace) setSettingsWorkspace(res.workspace);
              showNotice('success', 'Platform settings updated.');
              return res;
            }}
          />
        )}
        </Suspense>
      </div>
    </PlatformLayout>
  );
}
