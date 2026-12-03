import React, { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Send } from 'lucide-react';
import PlatformLayout from '../../components/Platform/PlatformLayout';
import PlatformDashboardView from '../../components/Platform/PlatformDashboardView';
import PlatformTenantsView from '../../components/Platform/PlatformTenantsView';
import PlatformFeaturesView from '../../components/Platform/PlatformFeaturesView';
import PlatformRevenueView from '../../components/Platform/PlatformRevenueView';
import PlatformDevicesView from '../../components/Platform/PlatformDevicesView';
import PlatformAnnouncementsView from '../../components/Platform/PlatformAnnouncementsView';
import PlatformSettingsView from '../../components/Platform/PlatformSettingsView';
import platformService from '../../services/platformService';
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

export default function PlatformControlCenter({ currentPath, onNavigate }) {
  const [section, setSection] = useState(() => resolveSectionFromPath(currentPath || window.location.pathname));

  useEffect(() => {
    const next = resolveSectionFromPath(currentPath || window.location.pathname);
    setSection(next);
  }, [currentPath]);

  const handleSelectSection = (nextSection) => {
    setSection(nextSection);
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
          page: tenantPage,
          limit: tenantLimit,
        });
        setTenantsData(res);
        const deepTenantId = resolveTenantIdFromPath(currentPath || window.location.pathname);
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
        const res = await platformService.listSupportTickets({ limit: 30 });
        setTicketsData(res);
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
  }, [section, tenantSearch, tenantStatusFilter, tenantPage, tenantLimit, dashboardPeriod, revenueFilters, deviceFilters, announcementFilters, currentPath, showNotice]);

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
          <NotFound compact path={currentPath || window.location.pathname} onNavigate={onNavigate} />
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

        {section === 'plans' && <PlatformBillingAdmin />}

        {section === 'features' && (
          <PlatformFeaturesView
            features={featuresCatalog}
            summary={featuresSummary}
            loading={loading}
            error={featuresError}
            onRefresh={loadSection}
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
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3">
            <h1 className="text-xl font-bold uppercase">Customer Support Tickets</h1>
            {(ticketsData.items || []).length === 0 && (
              <div className="text-xs text-[#888]">No support tickets found.</div>
            )}
            {(ticketsData.items || []).map((t) => (
              <div key={t._id} className="rounded-xl border border-[#2A2A2A] bg-[#181818] p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-white">
                    [{t.ticketNumber}] {t.subject}
                  </span>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Status for ${t.ticketNumber}`}
                      value={t.status}
                      onChange={(e) => handleUpdateTicketStatus(t._id, e.target.value)}
                      className="rounded-lg border border-[#333] bg-[#141414] px-2 py-1 text-[11px] font-mono text-[#EB3E2E]"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="WAITING_FOR_CUSTOMER">WAITING_FOR_CUSTOMER</option>
                      <option value="RESOLVED">RESOLVED</option>
                      <option value="CLOSED">CLOSED</option>
                    </select>
                  </div>
                </div>
                <div className="text-[#888]">
                  Tenant: {t.tenantId?.name || '—'} • Priority: {t.priority} • Category: {t.category}
                </div>
                {(t.messages || []).length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-[#242424] bg-[#121212] p-2.5 max-h-40 overflow-y-auto">
                    {t.messages.map((m, idx) => (
                      <div key={m._id || idx} className="text-[11px]">
                        <span className="font-semibold text-white">{m.senderName || m.senderRole}: </span>
                        <span className="text-[#CFCFCF]">{m.body}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Write a platform support reply..."
                    value={replyDrafts[t._id] || ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t._id]: e.target.value }))}
                    className="flex-1 rounded-lg border border-[#303030] bg-[#141414] px-3 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleReplyTicket(t._id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#EB3E2E] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    <Send className="h-3 w-3" /> Reply
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {section === 'users' && (
          <div className="space-y-4">
            <form onSubmit={handleCreatePlatformUser} className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3">
              <h2 className="text-sm font-bold uppercase">Add Platform Staff User</h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <input
                  required
                  placeholder="Full Name"
                  value={userForm.name}
                  onChange={(e) => setUserForm((f) => ({ ...f, name: e.target.value }))}
                  className="rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
                />
                <input
                  required
                  type="email"
                  placeholder="Email"
                  value={userForm.email}
                  onChange={(e) => setUserForm((f) => ({ ...f, email: e.target.value }))}
                  className="rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
                />
                <input
                  required
                  type="password"
                  placeholder="Password (8+ chars)"
                  value={userForm.password}
                  onChange={(e) => setUserForm((f) => ({ ...f, password: e.target.value }))}
                  className="rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
                />
                <select
                  value={userForm.role}
                  onChange={(e) => setUserForm((f) => ({ ...f, role: e.target.value }))}
                  className="rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
                >
                  <option value="PLATFORM_SUPPORT">PLATFORM_SUPPORT</option>
                  <option value="PLATFORM_FINANCE">PLATFORM_FINANCE</option>
                  <option value="PLATFORM_TECHNICAL_SUPPORT">PLATFORM_TECHNICAL_SUPPORT</option>
                  <option value="PLATFORM_ADMIN">PLATFORM_ADMIN</option>
                  <option value="PLATFORM_OWNER">PLATFORM_OWNER</option>
                </select>
              </div>
              <button type="submit" className="rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white">
                Create Platform User
              </button>
            </form>

            <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-2 text-xs">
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
                  <div key={u._id} className="flex items-center justify-between border-b border-[#222] py-2 gap-3">
                    <div>
                      <span className="font-semibold text-white">{u.name}</span> ({u.email})
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="font-mono text-[#EB3E2E]">{u.role} • {u.status}</div>
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => handleTogglePlatformUserStatus(u)}
                          className="rounded-lg border border-[#333] bg-[#1A1A1A] px-2.5 py-1 text-[11px] font-semibold text-[#D0D0D0] hover:border-[#EB3E2E] cursor-pointer"
                        >
                          {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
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
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-2 text-xs">
            <h1 className="text-xl font-bold uppercase mb-3">Platform Audit Logs (Immutable)</h1>
            {(auditLogs.items || []).map((log) => (
              <div key={log._id} className="flex flex-wrap justify-between border-b border-[#202020] py-2">
                <div>
                  <span className="font-mono text-[#EB3E2E]">{log.action}</span> • {log.targetEntity}{' '}
                  {log.reason ? `— ${log.reason}` : ''}
                </div>
                <div className="text-[#888] font-mono">
                  {log.actorRole} • {new Date(log.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}

        {section === 'health' && health && (
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3 text-xs">
            <h1 className="text-xl font-bold uppercase">System Health</h1>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#1A1A1A] p-3">API: <strong className="text-emerald-400">{health.apiStatus}</strong></div>
              <div className="rounded-xl bg-[#1A1A1A] p-3">MongoDB: <strong className="text-emerald-400">{health.databaseStatus}</strong></div>
              <div className="rounded-xl bg-[#1A1A1A] p-3">Active Bridges: <strong>{health.biometric?.activeBridges}</strong></div>
              <div className="rounded-xl bg-[#1A1A1A] p-3">Failed Webhooks: <strong>{health.webhooks?.failedEvents}</strong></div>
            </div>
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
