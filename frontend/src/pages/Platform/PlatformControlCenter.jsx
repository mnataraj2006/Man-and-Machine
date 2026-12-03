import React, { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Send } from 'lucide-react';
import PlatformLayout from '../../components/Platform/PlatformLayout';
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
  const [tenantsData, setTenantsData] = useState({ items: [], pagination: {} });
  const [tenantSearch, setTenantSearch] = useState('');
  const [selectedTenantDetail, setSelectedTenantDetail] = useState(null);
  const [devicesData, setDevicesData] = useState({ items: [] });
  const [ticketsData, setTicketsData] = useState({ items: [] });
  const [platformUsers, setPlatformUsers] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [auditLogs, setAuditLogs] = useState({ items: [] });
  const [health, setHealth] = useState(null);
  const [settings, setSettings] = useState(null);
  const [featuresCatalog, setFeaturesCatalog] = useState([]);
  const [revenueData, setRevenueData] = useState({ report: null, payments: [], invoices: [] });
  const [annForm, setAnnForm] = useState({ title: '', message: '', targetScope: 'ALL_ACTIVE' });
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
        const res = await platformService.getDashboard();
        setDashboard(res);
      } else if (section === 'tenants') {
        const res = await platformService.listTenants({ search: tenantSearch, limit: 25 });
        setTenantsData(res);
        const deepTenantId = resolveTenantIdFromPath(currentPath || window.location.pathname);
        if (deepTenantId) {
          const detail = await platformService.getTenantDetails(deepTenantId).catch(() => null);
          if (detail) setSelectedTenantDetail(detail);
        }
      } else if (section === 'features') {
        const res = await platformService.getFeatureCatalog();
        setFeaturesCatalog(res.features || []);
      } else if (section === 'revenue') {
        const [rep, pay, inv] = await Promise.all([
          platformService.getRevenueReport(),
          platformService.listPayments({ limit: 25 }),
          platformService.listInvoices({ limit: 25 }),
        ]);
        setRevenueData({
          report: rep,
          payments: pay.items || [],
          invoices: inv.items || [],
        });
      } else if (section === 'devices') {
        const res = await platformService.listDeviceFleet({ limit: 30 });
        setDevicesData(res);
      } else if (section === 'support') {
        const res = await platformService.listSupportTickets({ limit: 30 });
        setTicketsData(res);
      } else if (section === 'users') {
        const res = await platformService.listPlatformUsers();
        setPlatformUsers(res.users || []);
      } else if (section === 'announcements') {
        const res = await platformService.listAnnouncements();
        setAnnouncements(res.announcements || []);
      } else if (section === 'audit') {
        const res = await platformService.listAuditLogs({ limit: 40 });
        setAuditLogs(res);
      } else if (section === 'health') {
        const res = await platformService.getSystemHealth();
        setHealth(res.health);
      } else if (section === 'settings') {
        const res = await platformService.getSettings();
        setSettings(res.settings);
      }
    } catch (err) {
      showNotice('error', err.message || 'Failed to load section');
    } finally {
      setLoading(false);
    }
  }, [section, tenantSearch, showNotice]);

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

  const handleSendAnnouncement = async (e) => {
    e.preventDefault();
    try {
      await platformService.sendAnnouncement(annForm);
      setAnnForm({ title: '', message: '', targetScope: 'ALL_ACTIVE' });
      showNotice('success', 'Platform announcement sent.');
      loadSection();
    } catch (err) {
      showNotice('error', err.message || 'Failed to send announcement');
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

        {section === 'dashboard' && dashboard && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <h1 className="text-2xl font-bold uppercase tracking-wider">Platform Overview</h1>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await platformService.exportRevenueCsv();
                    } catch (err) {
                      showNotice('error', err.message || 'Failed to export SaaS CSV');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#181818] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] cursor-pointer hover:border-[#EB3E2E]"
                >
                  <Download className="h-3.5 w-3.5" /> Export SaaS CSV
                </button>
                <button
                  type="button"
                  onClick={loadSection}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#EB3E2E] px-3.5 py-2 text-xs font-bold uppercase text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <button
                type="button"
                onClick={() => handleSelectSection('tenants')}
                className="text-left rounded-2xl border border-[#282828] bg-[#141414] p-4 hover:border-[#EB3E2E]/60 transition-colors cursor-pointer"
              >
                <div className="text-[11px] uppercase text-[#888]">Total Gyms / Active</div>
                <div className="mt-1 text-2xl font-bold font-mono">
                  {dashboard.businessOverview.totalTenants} / {dashboard.businessOverview.tenantStatusCounts.ACTIVE}
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleSelectSection('revenue')}
                className="text-left rounded-2xl border border-[#282828] bg-[#141414] p-4 hover:border-[#EB3E2E]/60 transition-colors cursor-pointer"
              >
                <div className="text-[11px] uppercase text-[#888]">SaaS MRR / ARR</div>
                <div className="mt-1 text-2xl font-bold font-mono text-emerald-400">
                  ₹{dashboard.revenueOverview.mrr}
                </div>
                <div className="text-[11px] text-[#888]">ARR: ₹{dashboard.revenueOverview.arr}</div>
              </button>
              <button
                type="button"
                onClick={() => handleSelectSection('devices')}
                className="text-left rounded-2xl border border-[#282828] bg-[#141414] p-4 hover:border-[#EB3E2E]/60 transition-colors cursor-pointer"
              >
                <div className="text-[11px] uppercase text-[#888]">Biometric Devices (Online/Total)</div>
                <div className="mt-1 text-2xl font-bold font-mono">
                  {dashboard.businessOverview.onlineDevices} / {dashboard.businessOverview.totalBiometricDevices}
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleSelectSection('support')}
                className="text-left rounded-2xl border border-[#282828] bg-[#141414] p-4 hover:border-[#EB3E2E]/60 transition-colors cursor-pointer"
              >
                <div className="text-[11px] uppercase text-[#888]">Open Support Tickets</div>
                <div className="mt-1 text-2xl font-bold font-mono text-amber-400">
                  {dashboard.businessOverview.openSupportTickets}
                </div>
              </button>
            </div>
          </div>
        )}

        {section === 'tenants' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-xl font-bold uppercase">Registered Gym Tenants</h1>
              <div className="flex gap-2">
                <input
                  value={tenantSearch}
                  onChange={(e) => setTenantSearch(e.target.value)}
                  placeholder="Search gym, slug, email..."
                  className="rounded-xl border border-[#303030] bg-[#181818] px-3 py-2 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={loadSection}
                  className="rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white"
                >
                  Search
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#282828] bg-[#141414] p-4 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#262626] text-left text-[#888]">
                    <th className="py-2">Gym / Slug</th>
                    <th className="py-2">Owner</th>
                    <th className="py-2">Plan / Status</th>
                    <th className="py-2">Branches / Members / Devices</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(tenantsData.items || []).map((t) => (
                    <tr key={t._id} className="border-b border-[#202020]">
                      <td className="py-2.5">
                        <div className="font-semibold text-white">{t.name}</div>
                        <div className="font-mono text-[11px] text-[#777]">{t.slug}</div>
                      </td>
                      <td className="py-2.5">
                        <div>{t.owner?.name || '—'}</div>
                        <div className="text-[11px] text-[#888]">{t.owner?.email || t.contactEmail}</div>
                      </td>
                      <td className="py-2.5">
                        <div>{t.subscription?.planId?.name || 'Legacy'}</div>
                        <div className="font-mono text-[11px] text-[#EB3E2E]">{t.status}</div>
                      </td>
                      <td className="py-2.5 font-mono">
                        {t.counts?.branches || 0} / {t.counts?.activeMembers || 0} / {t.counts?.devices || 0}
                      </td>
                      <td className="py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              if (onNavigate) onNavigate(`/platform/tenants/${t._id}`);
                              const detail = await platformService.getTenantDetails(t._id);
                              setSelectedTenantDetail(detail);
                            } catch (err) {
                              showNotice('error', err.message || 'Failed to load tenant details');
                            }
                          }}
                          className="rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] cursor-pointer"
                        >
                          Details
                        </button>
                        {t.status !== 'SUSPENDED' ? (
                          <button
                            type="button"
                            onClick={() => handleToggleTenantStatus(t._id, 'SUSPENDED')}
                            className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-400"
                          >
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleToggleTenantStatus(t._id, 'ACTIVE')}
                            className="rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[11px] text-emerald-400"
                          >
                            Activate
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedTenantDetail && (
              <div className="rounded-2xl border border-[#333] bg-[#181818] p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold uppercase text-white">
                    Tenant Overview: {selectedTenantDetail.tenant?.name}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTenantDetail(null);
                      if (onNavigate) onNavigate('/platform/tenants');
                    }}
                    className="text-[#9A9A9A] hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div>Branches: {selectedTenantDetail.branches?.length || 0}</div>
                  <div>Active Members: {selectedTenantDetail.usage?.activeMembers || 0}</div>
                  <div>Devices: {selectedTenantDetail.devices?.length || 0}</div>
                  <div>Support Tickets: {selectedTenantDetail.supportHistory?.length || 0}</div>
                </div>
              </div>
            )}
          </div>
        )}

        {section === 'plans' && <PlatformBillingAdmin />}

        {section === 'features' && (
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-4">
            <h1 className="text-xl font-bold uppercase">Platform Feature Catalog</h1>
            <p className="text-xs text-[#9A9A9A]">
              Centralized capability keys enforced by the backend entitlement service across all plans.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {featuresCatalog.map((f) => (
                <div key={f.key} className="rounded-xl border border-[#2A2A2A] bg-[#181818] p-4 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">{f.displayName}</span>
                    <span className="font-mono text-[10px] text-[#EB3E2E]">{f.category}</span>
                  </div>
                  <div className="font-mono text-[11px] text-[#888]">{f.key}</div>
                  <p className="text-[#A5A5A5]">{f.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'revenue' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h1 className="text-xl font-bold uppercase">SaaS Revenue, Payments &amp; Invoices</h1>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await platformService.exportRevenueCsv();
                  } catch (err) {
                    showNotice('error', err.message || 'Failed to export CSV');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#EB3E2E] px-3.5 py-2 text-xs font-bold uppercase text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-2">
                <h2 className="font-bold uppercase text-[#B8B8B8]">Recent SaaS Payments ({revenueData.payments.length})</h2>
                {revenueData.payments.map((p) => (
                  <div key={p._id} className="flex justify-between border-b border-[#222] py-2">
                    <span>{p.tenantId?.name || 'Tenant'} • {p.provider}</span>
                    <span className="font-mono text-white">{p.currency} {p.amount} ({p.status})</span>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-2">
                <h2 className="font-bold uppercase text-[#B8B8B8]">Recent SaaS Invoices ({revenueData.invoices.length})</h2>
                {revenueData.invoices.map((inv) => (
                  <div key={inv._id} className="flex justify-between border-b border-[#222] py-2">
                    <span className="font-mono">{inv.invoiceNumber} • {inv.planName}</span>
                    <span className="font-mono text-white">{inv.currency} {inv.totalAmount} ({inv.status})</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {section === 'devices' && (
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3">
            <h1 className="text-xl font-bold uppercase">Global Biometric Device Fleet</h1>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#262626] text-left text-[#888]">
                    <th className="py-2">Tenant / Branch</th>
                    <th className="py-2">Device / Model</th>
                    <th className="py-2">Serial</th>
                    <th className="py-2">Status</th>
                    <th className="py-2">Pending / Failed</th>
                  </tr>
                </thead>
                <tbody>
                  {(devicesData.items || []).map((d) => (
                    <tr key={d._id} className="border-b border-[#202020]">
                      <td className="py-2">
                        {d.tenantId?.name || 'Legacy'} • {d.branchId?.name || '—'}
                      </td>
                      <td className="py-2">
                        {d.deviceName} ({d.manufacturer} {d.model})
                      </td>
                      <td className="py-2 font-mono">{d.serialNumber}</td>
                      <td className="py-2 font-mono">{d.status}</td>
                      <td className="py-2 font-mono">
                        {d.pendingCommands || 0} / {d.failedCommands || 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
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
          <div className="space-y-4">
            <form onSubmit={handleSendAnnouncement} className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3">
              <h2 className="text-sm font-bold uppercase">Broadcast Platform Announcement</h2>
              <input
                required
                placeholder="Announcement Title"
                value={annForm.title}
                onChange={(e) => setAnnForm((f) => ({ ...f, title: e.target.value }))}
                className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-xs text-white"
              />
              <textarea
                required
                rows={3}
                placeholder="Message to gym owners..."
                value={annForm.message}
                onChange={(e) => setAnnForm((f) => ({ ...f, message: e.target.value }))}
                className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] p-3 text-xs text-white"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white"
              >
                <Send className="h-3.5 w-3.5" /> Send Announcement
              </button>
            </form>
            <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-2 text-xs">
              {announcements.map((a) => (
                <div key={a._id} className="border-b border-[#222] py-2">
                  <div className="font-bold text-white">{a.title}</div>
                  <div className="text-[#888]">Recipients: {a.recipientCount} • {new Date(a.createdAt).toLocaleString()}</div>
                </div>
              ))}
            </div>
          </div>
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

        {section === 'settings' && settings && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await platformService.updateSettings({
                  businessName: settings.businessName,
                  supportEmail: settings.supportEmail,
                  defaultCurrency: settings.defaultCurrency,
                });
                setSettings(res.settings);
                showNotice('success', 'Platform settings updated.');
              } catch (err) {
                showNotice('error', err.message || 'Failed to update settings');
              }
            }}
            className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-4 text-xs max-w-xl"
          >
            <h1 className="text-xl font-bold uppercase">Platform Settings</h1>
            <div>
              <label className="block text-[#888] uppercase text-[10px] mb-1">Platform Business Name</label>
              <input
                value={settings.businessName || ''}
                onChange={(e) => setSettings((s) => ({ ...s, businessName: e.target.value }))}
                className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#888] uppercase text-[10px] mb-1">Support Email</label>
              <input
                value={settings.supportEmail || ''}
                onChange={(e) => setSettings((s) => ({ ...s, supportEmail: e.target.value }))}
                className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#888] uppercase text-[10px] mb-1">Default Currency</label>
              <input
                value={settings.defaultCurrency || 'INR'}
                onChange={(e) => setSettings((s) => ({ ...s, defaultCurrency: e.target.value }))}
                className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
              />
            </div>
            <div>Maintenance Mode: <strong>{settings.maintenanceMode?.enabled ? 'ENABLED' : 'OFF'}</strong></div>
            <button type="submit" className="rounded-xl bg-[#EB3E2E] px-5 py-2.5 text-xs font-bold uppercase text-white cursor-pointer">
              Save Platform Settings
            </button>
          </form>
        )}
      </div>
    </PlatformLayout>
  );
}
