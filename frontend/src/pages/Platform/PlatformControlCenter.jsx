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
  const [dashboardError, setDashboardError] = useState('');
  const [tenantsData, setTenantsData] = useState({ items: [], pagination: {} });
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

  const loadSection = useCallback(async () => {
    setLoading(true);
    try {
      if (section === 'dashboard') {
        setDashboardError('');
        const res = await platformService.getDashboard({ days: dashboardPeriod });
        setDashboard(res);
      } else if (section === 'tenants') {
        setTenantsError('');
        const res = await platformService.listTenants({
          search: tenantSearch,
          status: tenantStatusFilter,
          planId: tenantPlanFilter,
          page: tenantPage,
          limit: tenantLimit,
        });
        setTenantsData(res);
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
          platformService.listSupportTickets({ limit: 30 }),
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
  }, [section, tenantSearch, tenantStatusFilter, tenantPage, tenantLimit, dashboardPeriod, revenueFilters, deviceFilters, announcementFilters, activePath, showNotice]);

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
            loading={loading}
            error={tenantsError}
            search={tenantSearch}
            statusFilter={tenantStatusFilter}
            page={tenantPage}
            limit={tenantLimit}
            selectedDetail={selectedTenantDetail}
            detailLoading={tenantDetailLoading}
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
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="mm-page-title">Internal Support Case Management</h1>
                <p className="text-xs text-[#9CA0A8] mt-0.5">
                  Log and track customer assistance cases from phone calls, WhatsApp, or email. Internal notes remain private from gyms.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewCase((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Log Support Case</span>
                </button>
                <button
                  type="button"
                  onClick={loadSection}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#C2C5CC] hover:text-white cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
              </div>
            </div>

            {showNewCase && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await platformService.createSupportTicket(caseForm);
                    setShowNewCase(false);
                    setCaseForm({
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
                    showNotice('success', 'Internal support case logged.');
                    await loadSection();
                  } catch (err) {
                    showNotice('error', err.message || 'Failed to log support case.');
                  }
                }}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-3 text-xs"
              >
                <div className="font-semibold text-sm text-[#F5F5F7]">Log New Support Case</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[#9CA0A8] mb-1">Gym / Tenant *</label>
                    <select
                      required
                      value={caseForm.tenantId}
                      onChange={(e) => setCaseForm((f) => ({ ...f, tenantId: e.target.value }))}
                      className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white"
                    >
                      <option value="">Select gym...</option>
                      {supportTenants.map((tn) => (
                        <option key={tn._id} value={tn._id}>
                          {tn.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#9CA0A8] mb-1">Contact Person</label>
                    <input
                      value={caseForm.contactPerson}
                      onChange={(e) => setCaseForm((f) => ({ ...f, contactPerson: e.target.value }))}
                      placeholder="Gym owner or admin name"
                      className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9CA0A8] mb-1">Contact Channel</label>
                    <select
                      value={caseForm.contactChannel}
                      onChange={(e) => setCaseForm((f) => ({ ...f, contactChannel: e.target.value }))}
                      className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white"
                    >
                      <option value="PHONE">Phone</option>
                      <option value="WHATSAPP">WhatsApp</option>
                      <option value="EMAIL">Email</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#9CA0A8] mb-1">Category</label>
                    <select
                      value={caseForm.category}
                      onChange={(e) => setCaseForm((f) => ({ ...f, category: e.target.value }))}
                      className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white"
                    >
                      <option value="BIOMETRIC">Biometric Devices &amp; Connect</option>
                      <option value="MIGRATION">Member &amp; Staff Migration</option>
                      <option value="ATTENDANCE">Attendance Issues</option>
                      <option value="BILLING">Subscription &amp; Billing</option>
                      <option value="ACCOUNT_ACCESS">Account Assistance</option>
                      <option value="TECHNICAL">Technical Problems</option>
                      <option value="FEATURE_REQUEST">Feature Suggestions</option>
                      <option value="GENERAL">General</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#9CA0A8] mb-1">Priority</label>
                    <select
                      value={caseForm.priority}
                      onChange={(e) => setCaseForm((f) => ({ ...f, priority: e.target.value }))}
                      className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white"
                    >
                      <option value="LOW">Low</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HIGH">High</option>
                      <option value="URGENT">Urgent</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#9CA0A8] mb-1">Assigned Support Personnel</label>
                    <select
                      value={caseForm.assignedToUserId}
                      onChange={(e) => setCaseForm((f) => ({ ...f, assignedToUserId: e.target.value }))}
                      className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white"
                    >
                      <option value="">Assign to me</option>
                      {platformUsers.map((pu) => (
                        <option key={pu._id} value={pu._id}>
                          {pu.name} ({pu.role})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[#9CA0A8] mb-1">Issue Description *</label>
                  <textarea
                    required
                    rows={2}
                    value={caseForm.description}
                    onChange={(e) => setCaseForm((f) => ({ ...f, description: e.target.value }))}
                    placeholder="Summary of the customer's issue..."
                    className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] p-2.5 text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#9CA0A8] mb-1">Internal Note (Private)</label>
                    <input
                      value={caseForm.internalNote}
                      onChange={(e) => setCaseForm((f) => ({ ...f, internalNote: e.target.value }))}
                      placeholder="Internal troubleshooting notes..."
                      className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9CA0A8] mb-1">Resolution Details</label>
                    <input
                      value={caseForm.resolutionDetails}
                      onChange={(e) => setCaseForm((f) => ({ ...f, resolutionDetails: e.target.value }))}
                      placeholder="Steps taken or final resolution..."
                      className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewCase(false)}
                    className="rounded-lg border border-[#2A2A32] px-3 py-1.5 text-[#C2C5CC] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#D62E1F] px-4 py-1.5 font-semibold text-white cursor-pointer"
                  >
                    Save Case
                  </button>
                </div>
              </form>
            )}

            {(ticketsData.items || []).length === 0 && (
              <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-8 text-center text-xs text-[#9CA0A8]">
                No support tickets found.
              </div>
            )}

            <div className="space-y-3">
              {(ticketsData.items || []).map((t) => (
                <div key={t._id} className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 sm:p-5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-sm text-[#F5F5F7]">
                        <span className="font-mono text-[#F24B3D] mr-1.5">[{t.ticketNumber}]</span>
                        {t.subject}
                      </div>
                      <div className="text-xs text-[#9CA0A8]">
                        Tenant: <strong className="text-[#C2C5CC]">{t.tenantId?.name || '—'}</strong> • Channel: {t.contactChannel || 'PORTAL'} {t.contactPerson ? `(${t.contactPerson})` : ''} • Priority: {t.priority} • Category: {t.category}
                      </div>
                      {t.resolutionDetails && (
                        <div className="text-xs text-emerald-300 mt-1">
                          Resolution: {t.resolutionDetails}
                        </div>
                      )}
                    </div>
                    <select
                      aria-label={`Status for ${t.ticketNumber}`}
                      value={t.status}
                      onChange={(e) => handleUpdateTicketStatus(t._id, e.target.value)}
                      className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-1.5 text-xs font-mono text-[#F24B3D] cursor-pointer"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="WAITING_FOR_CUSTOMER">WAITING_FOR_CUSTOMER</option>
                      <option value="RESOLVED">RESOLVED</option>
                      <option value="CLOSED">CLOSED</option>
                    </select>
                  </div>

                  {(t.messages || []).length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-[#202027] bg-[#111114] p-3 max-h-44 overflow-y-auto">
                      {t.messages.map((m, idx) => (
                        <div key={m._id || idx} className="text-xs leading-relaxed">
                          <span className="font-semibold text-[#F5F5F7]">{m.senderName || m.senderRole}: </span>
                          <span className="text-[#C2C5CC]">{m.body}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      placeholder="Write a platform support reply..."
                      value={replyDrafts[t._id] || ''}
                      onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t._id]: e.target.value }))}
                      className="mm-input flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => handleReplyTicket(t._id)}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-4 py-2 text-xs font-semibold text-white cursor-pointer shrink-0"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" /> Reply
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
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
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="mm-page-title">System Health &amp; Worker Telemetry</h1>
                <p className="text-xs text-[#9CA0A8] mt-0.5">
                  Live application, MongoDB replica set, outbox queue, bridge fleet, and webhook telemetry.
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

            {!health ? (
              <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-8 text-center text-xs text-[#9CA0A8]">
                Loading system health telemetry...
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-1">
                  <div className="text-xs text-[#9CA0A8]">API Service Status</div>
                  <div className="text-lg font-bold text-emerald-400">{health.apiStatus || 'UNKNOWN'}</div>
                  <div className="text-xs text-[#C2C5CC] font-mono">MongoDB: {health.databaseStatus || 'UNKNOWN'}</div>
                </div>
                <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-1">
                  <div className="text-xs text-[#9CA0A8]">Durable Outbox Worker</div>
                  <div className="text-lg font-bold text-[#F5F5F7]">
                    {health.schedulers?.outboxWorker || 'UNKNOWN'}
                  </div>
                  <div className="text-xs text-[#C2C5CC] mm-tabular">
                    Pending: {health.outbox?.pendingCount ?? 0} • Dead-letter:{' '}
                    <span className={(health.outbox?.deadLetterCount ?? 0) > 0 ? 'text-red-400 font-semibold' : ''}>
                      {health.outbox?.deadLetterCount ?? 0}
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-1">
                  <div className="text-xs text-[#9CA0A8]">Biometric Bridges &amp; Webhooks</div>
                  <div className="text-lg font-bold text-[#F5F5F7] mm-tabular">
                    {health.biometric?.activeBridges ?? 0} Active Bridges
                  </div>
                  <div className="text-xs text-[#C2C5CC] mm-tabular">
                    Failed Webhooks: {health.webhooks?.failedEvents ?? 0}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {section === 'settings' && (
          <PlatformSettingsView
            settings={settings}
            workspace={settingsWorkspace}
            loading={loading}
            error={settingsError}
            onRefresh={loadSection}
            onNotify={showNotice}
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
