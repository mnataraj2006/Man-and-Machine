import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, Plus, RefreshCw, Send } from 'lucide-react';
import PlatformLayout from '../../components/Platform/PlatformLayout';
import PlatformDashboardView from '../../components/Platform/PlatformDashboardView';
import PlatformTenantsView from '../../components/Platform/PlatformTenantsView';
import PlatformFeaturesView from '../../components/Platform/PlatformFeaturesView';
import PlatformRevenueView from '../../components/Platform/PlatformRevenueView';
import PlatformDevicesView from '../../components/Platform/PlatformDevicesView';
import PlatformAnnouncementsView from '../../components/Platform/PlatformAnnouncementsView';
import PlatformSettingsView from '../../components/Platform/PlatformSettingsView';
import PlatformHealthView from '../../components/Platform/PlatformHealthView';
import PlatformSupportView from '../../components/Platform/PlatformSupportView';
import platformService from '../../services/platformService';
import saasBillingService from '../../services/saasBillingService';
import PlatformBillingAdmin from '../Admin/PlatformBillingAdmin';
import NotFound from '../../components/UI/NotFound';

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
  const [dashboardEnvironment, setDashboardEnvironment] = useState('LIVE');
  const [dashboardError, setDashboardError] = useState('');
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
  const [tenantPage, setTenantPage] = useState(1);
  const [tenantLimit, setTenantLimit] = useState(25);
  const [tenantsError, setTenantsError] = useState('');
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

  const showNotice = useCallback((type, msg) => {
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
        setDashboardError('');
        const res = await platformService.getDashboard({ days: dashboardPeriod, environment: dashboardEnvironment });
        setDashboard(res);
      } else if (section === 'tenants') {
        setTenantsError('');
        const [res, obRes, pRes] = await Promise.all([
          platformService.listTenants({
            search: tenantSearch,
            status: tenantStatusFilter,
            planId: tenantPlanFilter,
            page: tenantPage,
            limit: tenantLimit,
          }),
          platformService.getOnboardingOverview().catch(() => null),
          saasBillingService.listAllPlans().catch(() => ({ plans: [] })),
        ]);
        setTenantsData(res);
        if (obRes) setOnboardingData(obRes);
        setTenantPlans(pRes.plans || []);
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
        setRevenueError('');
        const [rep, pay, inv] = await Promise.all([
          platformService.getRevenueReport({
            preset: revenueFilters.preset,
            from: revenueFilters.from,
            to: revenueFilters.to,
            granularity: revenueFilters.granularity,
            tenantId: revenueFilters.tenantId,
            planId: revenueFilters.planId,
            status: revenueFilters.status,
            provider: revenueFilters.provider,
          }),
          platformService.listPayments(revenueFilters),
          platformService.listInvoices({ limit: 25 }),
        ]);
        setRevenueData({
          report: rep,
          paymentsData: pay,
          invoices: inv.items || [],
        });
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
  }, [section, tenantSearch, tenantStatusFilter, tenantPage, tenantLimit, dashboardPeriod, dashboardEnvironment, revenueFilters, deviceFilters, announcementFilters, supportFilters, activePath, showNotice]);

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

        {section === 'not_found' && (
          <NotFound compact path={activePath} onNavigate={onNavigate} />
        )}

        {section === 'dashboard' && (
          <PlatformDashboardView
            dashboard={dashboard}
            loading={loading}
            error={dashboardError}
            periodDays={dashboardPeriod}
            onChangePeriod={setDashboardPeriod}
            environment={dashboardEnvironment}
            onChangeEnvironment={setDashboardEnvironment}
            onRefresh={loadSection}
            onExportCsv={async () => {
              try {
                await platformService.exportRevenueCsv();
              } catch (err) {
                showNotice('error', err.message || 'Failed to export SaaS CSV');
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
            page={tenantPage}
            limit={tenantLimit}
            selectedDetail={selectedTenantDetail}
            detailLoading={tenantDetailLoading}
            onNotify={showNotice}
            onSupportSessionChanged={loadActiveSupportSessions}
            onSearchChange={(val) => {
              setTenantSearch(val);
              setTenantPage(1);
            }}
            onSearchSubmit={loadSection}
            onClearSearch={() => {
              setTenantSearch('');
              setTenantStatusFilter('ALL');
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
            onOpenDetail={async (tenantId) => {
              if (onNavigate) onNavigate(`/platform/tenants/${tenantId}`);
              setTenantDetailLoading(true);
              try {
                const detail = await platformService.getTenantDetails(tenantId);
                setSelectedTenantDetail(detail);
              } catch (err) {
                showNotice('error', err.message || 'Failed to load tenant details');
              } finally {
                setTenantDetailLoading(false);
              }
            }}
            onCloseDetail={() => {
              setSelectedTenantDetail(null);
              if (onNavigate) onNavigate('/platform/tenants');
            }}
            onCreateTenant={async (payload) => {
              await platformService.createTenant(payload);
              showNotice('success', 'Tenant created successfully.');
              await loadSection();
            }}
            onUpdateTenant={async (tenantId, payload) => {
              await platformService.updateTenant(tenantId, payload);
              showNotice('success', 'Tenant updated successfully.');
              await loadSection();
            }}
            onUpdateStatus={async (tenantId, status, reason) => {
              await platformService.updateTenantStatus(tenantId, { status, reason });
              showNotice('success', `Tenant status updated to ${status}.`);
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
          <div className="space-y-5">
            <div>
              <h1 className="mm-page-title">Platform Staff &amp; Access Control</h1>
              <p className="text-xs text-[#9CA0A8] mt-0.5">
                Manage platform administrators, finance, support, and technical staff separately from gym tenant users.
              </p>
            </div>

            <form onSubmit={handleCreatePlatformUser} className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-4">
              <h2 className="text-sm font-bold text-[#F5F5F7]">Add Platform Staff User</h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <input
                  required
                  placeholder="Full Name"
                  value={userForm.name}
                  onChange={(e) => setUserForm((f) => ({ ...f, name: e.target.value }))}
                  className="mm-input"
                />
                <input
                  required
                  type="email"
                  placeholder="Email"
                  value={userForm.email}
                  onChange={(e) => setUserForm((f) => ({ ...f, email: e.target.value }))}
                  className="mm-input"
                />
                <input
                  required
                  type="password"
                  placeholder="Password (8+ chars)"
                  value={userForm.password}
                  onChange={(e) => setUserForm((f) => ({ ...f, password: e.target.value }))}
                  className="mm-input"
                />
                <select
                  value={userForm.role}
                  onChange={(e) => setUserForm((f) => ({ ...f, role: e.target.value }))}
                  className="mm-select"
                >
                  <option value="PLATFORM_SUPPORT">PLATFORM_SUPPORT</option>
                  <option value="PLATFORM_FINANCE">PLATFORM_FINANCE</option>
                  <option value="PLATFORM_TECHNICAL_SUPPORT">PLATFORM_TECHNICAL_SUPPORT</option>
                  <option value="PLATFORM_ADMIN">PLATFORM_ADMIN</option>
                  <option value="PLATFORM_OWNER">PLATFORM_OWNER</option>
                </select>
              </div>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Create Platform User
              </button>
            </form>

            <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] overflow-hidden">
              <div className="mm-table-wrap">
                <table className="mm-table">
                  <thead>
                    <tr>
                      <th>Staff Member</th>
                      <th>Role</th>
                      <th>MFA</th>
                      <th>Status</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {platformUsers.map((u) => {
                      const currentUser = (() => {
                        try {
                          return JSON.parse(localStorage.getItem('mm_auth_user') || 'null');
                        } catch {
                          return null;
                        }
                      })();
                      const isSelf =
                        (currentUser?._id && String(u._id) === String(currentUser._id)) ||
                        (currentUser?.id && String(u._id) === String(currentUser.id)) ||
                        (currentUser?.email && u.email === currentUser.email);

                      return (
                        <tr key={u._id}>
                          <td>
                            <div className="font-semibold text-[#F5F5F7]">{u.name}</div>
                            <div className="text-xs text-[#9CA0A8]">{u.email}</div>
                          </td>
                          <td className="font-mono text-xs text-[#C2C5CC]">{u.role}</td>
                          <td className="text-xs">
                            <span className={u.mfaEnabled ? 'text-emerald-400 font-medium' : 'text-[#9CA0A8]'}>
                              {u.mfaEnabled ? 'Enabled' : 'Not enrolled'}
                            </span>
                          </td>
                          <td>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                u.status === 'ACTIVE'
                                  ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35'
                                  : 'bg-red-500/12 text-red-300 border-red-500/35'
                              }`}
                            >
                              {u.status}
                            </span>
                          </td>
                          <td className="text-right">
                            {!isSelf ? (
                              <button
                                type="button"
                                onClick={() => handleTogglePlatformUserStatus(u)}
                                className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-1.5 text-xs font-semibold text-[#C2C5CC] hover:border-[#F24B3D] hover:text-white cursor-pointer"
                              >
                                {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                              </button>
                            ) : (
                              <span className="text-xs text-[#9CA0A8]">Current user</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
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
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="mm-page-title">Platform Audit Logs (Immutable)</h1>
                <p className="text-xs text-[#9CA0A8] mt-0.5">
                  Sanitized security, billing, and governance ledger recorded chronologically.
                </p>
              </div>
              <button
                type="button"
                onClick={loadSection}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#C2C5CC] hover:text-white cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
            </div>
            <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] overflow-hidden">
              <div className="mm-table-wrap">
                <table className="mm-table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Action</th>
                      <th>Target</th>
                      <th>Actor Role</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(auditLogs.items || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="text-center text-xs text-[#9CA0A8] py-8">
                          No audit log events recorded yet.
                        </td>
                      </tr>
                    ) : (
                      (auditLogs.items || []).map((log) => (
                        <tr key={log._id}>
                          <td className="font-mono text-xs text-[#9CA0A8] whitespace-nowrap mm-tabular">
                            {new Date(log.createdAt).toLocaleString('en-IN')}
                          </td>
                          <td className="font-mono text-xs font-semibold text-[#F24B3D]">{log.action}</td>
                          <td className="text-xs text-[#F5F5F7]">{log.targetEntity || '—'}</td>
                          <td className="font-mono text-xs text-[#C2C5CC]">{log.actorRole || '—'}</td>
                          <td className="text-xs text-[#C2C5CC] max-w-md truncate">{log.reason || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {section === 'health' && (
          <PlatformHealthView onNotify={showNotice} />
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
      </div>
    </PlatformLayout>
  );
}
