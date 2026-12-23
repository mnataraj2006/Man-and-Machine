import React, { useMemo, useState } from 'react';
import {
  Archive,
  Bell,
  Calendar,
  Copy,
  Edit3,
  Eye,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';

const TEMPLATES = [
  {
    label: 'Scheduled Maintenance',
    category: 'MAINTENANCE',
    priority: 'HIGH',
    title: 'Scheduled Platform Maintenance Window',
    summary: 'Brief maintenance window for database & ADMS performance upgrades.',
    message:
      'We will perform scheduled platform maintenance on Sunday from 02:00 AM to 03:00 AM IST. Biometric devices will buffer attendance locally and sync automatically once complete.',
  },
  {
    label: 'New Feature Release',
    category: 'FEATURE',
    priority: 'NORMAL',
    title: 'New Platform Capabilities Released',
    summary: 'Enhanced dashboard analytics and tenant reporting are now live.',
    message:
      'We have rolled out new reporting, dashboard trend analytics, and biometric fleet health monitoring tools across your GymOS workspace.',
  },
  {
    label: 'Security Alert',
    category: 'SECURITY',
    priority: 'CRITICAL',
    title: 'Important Security & Access Advisory',
    summary: 'Review staff permissions and active biometric bridge credentials.',
    message:
      'As part of our ongoing security posture, please review your active staff accounts and ensure unused bridge or API credentials are rotated.',
  },
  {
    label: 'Billing Reminder',
    category: 'BILLING',
    priority: 'NORMAL',
    title: 'Subscription Billing & GST Invoice Notice',
    summary: 'Ensure billing details and GSTIN are up to date.',
    message:
      'Please verify your organization billing email and GSTIN under Admin > SaaS Billing to ensure uninterrupted subscription renewals and GST invoices.',
  },
  {
    label: 'Platform Update',
    category: 'UPDATE',
    priority: 'NORMAL',
    title: 'GymOS Platform Update',
    summary: 'Stability, speed, and reliability improvements.',
    message:
      'We have deployed performance optimizations across member check-ins, invoice generation, and multi-branch dashboards.',
  },
];

const formatDateTime = (val) =>
  val ? new Date(val).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

function StatusBadge({ status }) {
  const s = String(status || 'PUBLISHED').toUpperCase();
  const label = s === 'SENT' ? 'PUBLISHED' : s;
  const cls =
    label === 'PUBLISHED'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : label === 'SCHEDULED'
      ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
      : label === 'DRAFT'
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      : 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30';
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase ${cls}`}>
      {label}
    </span>
  );
}

function PriorityBadge({ priority }) {
  const p = String(priority || 'NORMAL').toUpperCase();
  const cls =
    p === 'CRITICAL'
      ? 'text-rose-400'
      : p === 'HIGH'
      ? 'text-amber-400'
      : p === 'LOW'
      ? 'text-[var(--text-muted)]'
      : 'text-emerald-400';
  return <span className={`font-mono text-[11px] font-bold uppercase ${cls}`}>{p}</span>;
}

function AnnouncementsSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-20 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-card)]" />
        ))}
      </div>
      <div className="h-64 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-card)]" />
    </div>
  );
}

export default function PlatformAnnouncementsView({
  data,
  loading,
  error,
  filters,
  onChangeFilter,
  onResetFilters,
  onRefresh,
  onSaveAnnouncement,
  onUpdateAnnouncement,
  onPublishAnnouncement,
  onCancelAnnouncement,
  onDuplicateAnnouncement,
  onArchiveAnnouncement,
  onRestoreAnnouncement,
  onDeleteAnnouncement,
}) {
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [detailItem, setDetailItem] = useState(null);
  const [targetSearch, setTargetSearch] = useState('');
  const [confirmCritical, setConfirmCritical] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const [form, setForm] = useState({
    title: '',
    summary: '',
    message: '',
    category: 'ANNOUNCEMENT',
    priority: 'NORMAL',
    targetScope: 'ALL_ACTIVE',
    targetAudience: 'BRANCH_ADMINS',
    targetIds: [],
    channels: ['IN_APP'],
    action: 'PUBLISH',
    scheduledAt: '',
    expiresAt: '',
  });

  const announcements = data?.announcements || [];
  const summary = data?.summary || { total: 0, published: 0, scheduled: 0, drafts: 0, expiredOrArchived: 0 };
  const channelAvailability = data?.channelAvailability || {
    IN_APP: { enabled: true, reason: 'Active' },
    EMAIL: { enabled: false, reason: 'SMTP not configured' },
    WHATSAPP: { enabled: false, reason: 'WhatsApp not configured' },
  };
  const filterOptions = data?.filterOptions || { tenants: [], plans: [], branches: [] };
  const pagination = data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 };

  const targetPool = useMemo(() => {
    const q = targetSearch.trim().toLowerCase();
    const raw =
      form.targetScope === 'SPECIFIC_TENANTS'
        ? filterOptions.tenants || []
        : form.targetScope === 'SPECIFIC_PLANS'
        ? filterOptions.plans || []
        : form.targetScope === 'SPECIFIC_BRANCHES'
        ? filterOptions.branches || []
        : [];
    if (!q) return raw;
    return raw.filter(
      (x) =>
        String(x.name || '').toLowerCase().includes(q) ||
        String(x.city || '').toLowerCase().includes(q) ||
        String(x.code || '').toLowerCase().includes(q)
    );
  }, [form.targetScope, filterOptions, targetSearch]);

  const openCreateModal = () => {
    setEditingId(null);
    setFormError('');
    setConfirmCritical(false);
    setTargetSearch('');
    setForm({
      title: '',
      summary: '',
      message: '',
      category: 'ANNOUNCEMENT',
      priority: 'NORMAL',
      targetScope: 'ALL_ACTIVE',
      targetAudience: 'BRANCH_ADMINS',
      targetIds: [],
      channels: ['IN_APP'],
      action: 'PUBLISH',
      scheduledAt: '',
      expiresAt: '',
    });
    setShowModal(true);
  };

  const openEditModal = (a) => {
    setEditingId(a._id);
    setFormError('');
    setConfirmCritical(false);
    setTargetSearch('');
    setForm({
      title: a.title || '',
      summary: a.summary || '',
      message: a.message || '',
      category: a.category || 'ANNOUNCEMENT',
      priority: a.priority || 'NORMAL',
      targetScope: a.targetScope || 'ALL_ACTIVE',
      targetAudience: a.targetAudience || 'BRANCH_ADMINS',
      targetIds: Array.isArray(a.targetIds) ? a.targetIds.map(String) : [],
      channels: Array.isArray(a.channels) && a.channels.length > 0 ? a.channels : ['IN_APP'],
      action: a.status === 'SCHEDULED' ? 'SCHEDULE' : 'DRAFT',
      scheduledAt: a.scheduledAt ? new Date(a.scheduledAt).toISOString().slice(0, 16) : '',
      expiresAt: a.expiresAt ? new Date(a.expiresAt).toISOString().slice(0, 16) : '',
    });
    setShowModal(true);
  };

  const toggleTargetId = (id) => {
    const str = String(id);
    setForm((f) => ({
      ...f,
      targetIds: f.targetIds.includes(str) ? f.targetIds.filter((x) => x !== str) : [...f.targetIds, str],
    }));
  };

  const toggleChannel = (ch) => {
    if (!channelAvailability[ch]?.enabled) return;
    setForm((f) => {
      const exists = f.channels.includes(ch);
      const next = exists ? f.channels.filter((x) => x !== ch) : [...f.channels, ch];
      return { ...f, channels: next.length > 0 ? next : ['IN_APP'] };
    });
  };

  const submitForm = async (chosenAction) => {
    setFormError('');
    if (!form.title.trim() || !form.message.trim()) {
      setFormError('Announcement title and message are required.');
      return;
    }
    if (
      ['SPECIFIC_TENANTS', 'SPECIFIC_PLANS', 'SPECIFIC_BRANCHES'].includes(form.targetScope) &&
      form.targetIds.length === 0
    ) {
      setFormError('Please select at least one target.');
      return;
    }
    if (chosenAction === 'SCHEDULE' && (!form.scheduledAt || new Date(form.scheduledAt) <= new Date())) {
      setFormError('Scheduled publication time must be in the future.');
      return;
    }
    if (
      chosenAction === 'PUBLISH' &&
      ['HIGH', 'CRITICAL'].includes(form.priority) &&
      !confirmCritical
    ) {
      setConfirmCritical(true);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...form,
        action: chosenAction,
        scheduledAt: form.scheduledAt || null,
        expiresAt: form.expiresAt || null,
      };
      if (editingId) {
        await onUpdateAnnouncement(editingId, payload);
        if (chosenAction === 'PUBLISH') {
          await onPublishAnnouncement(editingId);
        }
      } else {
        await onSaveAnnouncement(payload);
      }
      setShowModal(false);
      setConfirmCritical(false);
    } catch (err) {
      setFormError(err.message || 'Failed to save announcement.');
    } finally {
      setSubmitting(false);
    }
  };

  const audienceSummary = (() => {
    const aud = form.targetAudience === 'PLATFORM_ADMINS' ? 'platform admins' : 'branch admins';
    if (form.targetScope === 'ALL_ACTIVE') return `Target audience: All active tenants, ${aud}.`;
    if (form.targetScope === 'PLATFORM_ADMINS') return 'Target audience: Platform administrators only.';
    if (form.targetScope === 'SPECIFIC_TENANTS')
      return `Target audience: ${form.targetIds.length} selected tenant(s), ${aud}.`;
    if (form.targetScope === 'SPECIFIC_PLANS')
      return `Target audience: Tenants on ${form.targetIds.length} selected plan(s), ${aud}.`;
    return `Target audience: ${form.targetIds.length} selected branch(es), ${aud}.`;
  })();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold uppercase tracking-wider text-[var(--text-primary)]">Announcements</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Manage platform communications, publish important updates, and track announcement activity across tenants.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Create Announcement
          </button>
        </div>
      </div>

      {/* Loading / Error */}
      {loading && announcements.length === 0 && !error && <AnnouncementsSkeleton />}

      {!loading && error && announcements.length === 0 && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-6 flex items-center justify-between gap-4 text-xs">
          <div>
            <h2 className="text-sm font-bold uppercase text-rose-300">Unable to load announcements</h2>
            <p className="text-rose-200/80 mt-0.5">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="rounded-md bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {(!loading || announcements.length > 0) && !error && (
        <>
          {/* Summary Cards (Clickable Filters) */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Total Announcements', val: summary.total, filter: 'ALL', cls: 'text-[var(--text-primary)]' },
              { label: 'Published', val: summary.published, filter: 'PUBLISHED', cls: 'text-emerald-400' },
              { label: 'Scheduled', val: summary.scheduled, filter: 'SCHEDULED', cls: 'text-sky-300' },
              { label: 'Drafts', val: summary.drafts, filter: 'DRAFT', cls: 'text-amber-300' },
              { label: 'Expired / Archived', val: summary.expiredOrArchived, filter: 'ARCHIVED', cls: 'text-[var(--text-secondary)]' },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => onChangeFilter({ status: card.filter, page: 1 })}
                className={`text-left rounded-lg border p-4 transition-colors cursor-pointer ${
                  filters.status === card.filter
                    ? 'border-[#F24B3D] bg-[var(--bg-elevated)]'
                    : 'border-[var(--border-primary)] bg-[var(--bg-card)] hover:border-[#F24B3D]/50'
                }`}
              >
                <div className="text-[11px] uppercase text-[var(--text-muted)]">{card.label}</div>
                <div className={`mt-1 text-2xl font-bold font-mono ${card.cls}`}>{card.val ?? 0}</div>
              </button>
            ))}
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-3.5 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={filters.search}
                onChange={(e) => onChangeFilter({ search: e.target.value, page: 1 })}
                placeholder="Search announcement title or message..."
                className="w-full rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] pl-8 pr-8 py-2 text-[var(--text-primary)]"
              />
              {filters.search && (
                <button
                  type="button"
                  aria-label="Clear announcement search"
                  onClick={() => onChangeFilter({ search: '', page: 1 })}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter announcements by status"
              value={filters.status}
              onChange={(e) => onChangeFilter({ status: e.target.value, page: 1 })}
              className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
            >
              <option value="ALL">All Statuses</option>
              <option value="PUBLISHED">Published</option>
              <option value="SCHEDULED">Scheduled</option>
              <option value="DRAFT">Draft</option>
              <option value="EXPIRED">Expired</option>
              <option value="ARCHIVED">Archived</option>
            </select>

            <select
              aria-label="Filter announcements by category"
              value={filters.category}
              onChange={(e) => onChangeFilter({ category: e.target.value, page: 1 })}
              className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
            >
              <option value="ALL">All Types</option>
              <option value="ANNOUNCEMENT">General</option>
              <option value="MAINTENANCE">Maintenance</option>
              <option value="UPDATE">Update</option>
              <option value="SECURITY">Security</option>
              <option value="BILLING">Billing</option>
              <option value="FEATURE">Feature</option>
              <option value="POLICY">Policy</option>
              <option value="NOTICE">Notice</option>
            </select>

            <select
              aria-label="Filter announcements by priority"
              value={filters.priority}
              onChange={(e) => onChangeFilter({ priority: e.target.value, page: 1 })}
              className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
            >
              <option value="ALL">All Priorities</option>
              <option value="LOW">Low</option>
              <option value="NORMAL">Normal</option>
              <option value="HIGH">High</option>
              <option value="CRITICAL">Critical</option>
            </select>

            <select
              aria-label="Sort announcements"
              value={filters.sort}
              onChange={(e) => onChangeFilter({ sort: e.target.value, page: 1 })}
              className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="priority">Sort: Priority</option>
              <option value="publishDate">Sort: Publish Date</option>
            </select>
          </div>

          {/* Empty State */}
          {announcements.length === 0 ? (
            <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-8 text-center space-y-3 text-xs">
              <p className="text-sm font-bold text-[var(--text-primary)]">No announcements found</p>
              <p className="text-[var(--text-muted)]">Create an announcement or adjust your filters.</p>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-2 font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  Reset filters
                </button>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="rounded-md bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer"
                >
                  Create Announcement
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 overflow-x-auto text-xs">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-[var(--border-primary)] text-left text-[var(--text-muted)] uppercase text-[11px]">
                      <th className="py-2.5 pr-3">Title</th>
                      <th className="py-2.5 pr-3">Type</th>
                      <th className="py-2.5 pr-3">Audience</th>
                      <th className="py-2.5 pr-3">Priority</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 pr-3">Publish / Schedule</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {announcements.map((a) => (
                      <tr key={a._id} className="border-b border-[var(--border-secondary)] hover:bg-[var(--bg-elevated)] transition-colors">
                        <td className="py-3 pr-3">
                          <button
                            type="button"
                            onClick={() => setDetailItem(a)}
                            className="text-left font-bold text-[var(--text-primary)] hover:text-[#F24B3D] cursor-pointer"
                          >
                            {a.title}
                          </button>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {(a.channels || ['IN_APP']).join(', ')} • {a.recipientCount || 0} recipients
                          </div>
                        </td>
                        <td className="py-3 pr-3 font-mono text-[11px] text-[var(--text-secondary)]">{a.category}</td>
                        <td className="py-3 pr-3 text-[var(--text-secondary)]">{a.targetScope}</td>
                        <td className="py-3 pr-3">
                          <PriorityBadge priority={a.priority} />
                        </td>
                        <td className="py-3 pr-3">
                          <StatusBadge status={a.status} />
                        </td>
                        <td className="py-3 pr-3 text-[var(--text-muted)]">
                          {formatDateTime(a.publishedAt || a.scheduledAt || a.createdAt)}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => setDetailItem(a)}
                            className="rounded-lg border border-[#343434] px-2 py-1 text-[11px] text-[var(--text-primary)] cursor-pointer"
                            title="View"
                          >
                            <Eye className="h-3 w-3 inline" />
                          </button>
                          {['DRAFT', 'SCHEDULED'].includes(a.status) && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(a)}
                                className="rounded-lg border border-[#343434] px-2 py-1 text-[11px] text-[#D0D0D0] cursor-pointer"
                                title="Edit"
                              >
                                <Edit3 className="h-3 w-3 inline" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onPublishAnnouncement(a._id)}
                                className="rounded-lg border border-emerald-500/30 px-2 py-1 text-[11px] text-emerald-400 cursor-pointer"
                              >
                                Publish
                              </button>
                            </>
                          )}
                          {a.status === 'SCHEDULED' && (
                            <button
                              type="button"
                              onClick={() => onCancelAnnouncement(a._id)}
                              className="rounded-lg border border-amber-500/30 px-2 py-1 text-[11px] text-amber-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDuplicateAnnouncement(a._id)}
                            className="rounded-lg border border-[#343434] px-2 py-1 text-[11px] text-[#D0D0D0] cursor-pointer"
                            title="Duplicate"
                          >
                            <Copy className="h-3 w-3 inline" />
                          </button>
                          {a.status !== 'ARCHIVED' ? (
                            <button
                              type="button"
                              onClick={() => onArchiveAnnouncement(a._id)}
                              className="rounded-lg border border-[#343434] px-2 py-1 text-[11px] text-[var(--text-muted)] cursor-pointer"
                              title="Archive"
                            >
                              <Archive className="h-3 w-3 inline" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onRestoreAnnouncement(a._id)}
                              className="rounded-lg border border-emerald-500/30 px-2 py-1 text-[11px] text-emerald-400 cursor-pointer"
                              title="Restore"
                            >
                              <RotateCcw className="h-3 w-3 inline" />
                            </button>
                          )}
                          {['DRAFT', 'ARCHIVED'].includes(a.status) && (a.deliveredCount || 0) === 0 && (
                            <button
                              type="button"
                              aria-label={`Delete ${a.title}`}
                              onClick={() => setDeleteTarget(a)}
                              className="rounded-lg border border-rose-500/30 px-2 py-1 text-[11px] text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3 inline" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="grid grid-cols-1 gap-3 lg:hidden text-xs">
                {announcements.map((a) => (
                  <div key={a._id} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-[var(--text-primary)]">{a.title}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {a.category} • <PriorityBadge priority={a.priority} />
                        </div>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {a.targetScope} • {a.recipientCount || 0} recipients • {formatDateTime(a.publishedAt || a.scheduledAt || a.createdAt)}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setDetailItem(a)}
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[var(--text-primary)] cursor-pointer"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateAnnouncement(a._id)}
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[#D0D0D0] cursor-pointer"
                      >
                        Duplicate
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>
                  Page {pagination.page} of {pagination.totalPages || 1} ({pagination.total ?? announcements.length} total)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={filters.page <= 1}
                    onClick={() => onChangeFilter({ page: filters.page - 1 })}
                    className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={filters.page >= (pagination.totalPages || 1)}
                    onClick={() => onChangeFilter({ page: filters.page + 1 })}
                    className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* Create / Edit Announcement Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-lg border border-[#2B2B2B] bg-[var(--bg-card)] p-6 space-y-5 text-xs my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#F24B3D]" />
                {editingId ? 'Edit Announcement' : 'Create Platform Announcement'}
              </h2>
              <button type="button" onClick={() => setShowModal(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="rounded-md border border-rose-500/40 bg-rose-500/10 p-3 text-rose-300">
                {formError}
              </div>
            )}

            {/* Quick Templates */}
            {!editingId && (
              <div className="space-y-1.5">
                <div className="text-[11px] uppercase text-[var(--text-muted)]">Quick Templates (Editable)</div>
                <div className="flex flex-wrap gap-1.5">
                  {TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          title: tpl.title,
                          summary: tpl.summary,
                          message: tpl.message,
                          category: tpl.category,
                          priority: tpl.priority,
                        }))
                      }
                      className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Section A — Content */}
            <div className="space-y-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
              <div className="font-bold uppercase text-[#F24B3D] text-[11px]">1. Announcement Content</div>
              <input
                required
                placeholder="Announcement Title *"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                className="w-full rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
              />
              <input
                placeholder="Short Summary (optional)"
                value={form.summary}
                onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
                className="w-full rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
              />
              <textarea
                required
                rows={4}
                placeholder="Full announcement message *"
                value={form.message}
                onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                className="w-full rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-3 text-[var(--text-primary)]"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                >
                  <option value="ANNOUNCEMENT">General Announcement</option>
                  <option value="UPDATE">Platform Update</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="SECURITY">Security Alert</option>
                  <option value="BILLING">Billing &amp; Subscription</option>
                  <option value="FEATURE">Feature Release</option>
                  <option value="POLICY">Policy Update</option>
                  <option value="NOTICE">Important Notice</option>
                </select>
                <select
                  value={form.priority}
                  onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
                  className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                >
                  <option value="LOW">Low Priority</option>
                  <option value="NORMAL">Normal Priority</option>
                  <option value="HIGH">High Priority</option>
                  <option value="CRITICAL">Critical Priority</option>
                </select>
              </div>
            </div>

            {/* Section B — Audience Targeting */}
            <div className="space-y-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
              <div className="font-bold uppercase text-[#F24B3D] text-[11px]">2. Audience Targeting</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={form.targetScope}
                  onChange={(e) => setForm((f) => ({ ...f, targetScope: e.target.value, targetIds: [] }))}
                  className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                >
                  <option value="ALL_ACTIVE">All Active Tenants</option>
                  <option value="SPECIFIC_TENANTS">Selected Tenants</option>
                  <option value="SPECIFIC_PLANS">Selected SaaS Plans</option>
                  <option value="SPECIFIC_BRANCHES">Selected Branches</option>
                  <option value="PLATFORM_ADMINS">Platform Administrators Only</option>
                </select>

                <select
                  value={form.targetAudience}
                  onChange={(e) => setForm((f) => ({ ...f, targetAudience: e.target.value }))}
                  className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)]"
                >
                  <option value="BRANCH_ADMINS">Branch Administrators</option>
                  <option value="PLATFORM_ADMINS">Platform Administrators</option>
                  <option value="ALL_STAFF">All Tenant Staff</option>
                </select>
              </div>

              {['SPECIFIC_TENANTS', 'SPECIFIC_PLANS', 'SPECIFIC_BRANCHES'].includes(form.targetScope) && (
                <div className="space-y-2">
                  <input
                    value={targetSearch}
                    onChange={(e) => setTargetSearch(e.target.value)}
                    placeholder="Filter targets..."
                    className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 text-[var(--text-primary)]"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-32 overflow-y-auto">
                    {targetPool.map((item) => {
                      const checked = form.targetIds.includes(String(item._id));
                      return (
                        <label
                          key={item._id}
                          className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 cursor-pointer ${
                            checked ? 'border-[#F24B3D] bg-[#D62E1F]/10 text-white' : 'border-[#2C2C2C] text-[var(--text-muted)]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTargetId(item._id)}
                          />
                          <span className="truncate">{item.name} {item.city ? `(${item.city})` : ''}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="text-[11px] text-emerald-300 font-semibold">{audienceSummary}</div>
            </div>

            {/* Section C — Delivery Channels & Section D — Schedule */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
                <div className="font-bold uppercase text-[#F24B3D] text-[11px]">3. Delivery Channels</div>
                {['IN_APP', 'EMAIL', 'WHATSAPP'].map((ch) => {
                  const cfg = channelAvailability[ch] || { enabled: false, reason: 'Not configured' };
                  const checked = form.channels.includes(ch);
                  return (
                    <label
                      key={ch}
                      className={`flex items-start justify-between gap-2 rounded-lg border p-2 ${
                        cfg.enabled ? 'border-[var(--border-primary)] cursor-pointer' : 'border-[var(--border-secondary)] opacity-55 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          disabled={!cfg.enabled}
                          checked={checked}
                          onChange={() => toggleChannel(ch)}
                        />
                        <span className="font-semibold text-[var(--text-primary)]">{ch}</span>
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)]">{cfg.reason}</span>
                    </label>
                  );
                })}
              </div>

              <div className="space-y-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
                <div className="font-bold uppercase text-[#F24B3D] text-[11px] flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" /> 4. Schedule &amp; Expiry
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-muted)] mb-1">Schedule Time (for scheduled publish)</label>
                  <input
                    type="datetime-local"
                    value={form.scheduledAt}
                    onChange={(e) => setForm((f) => ({ ...f, scheduledAt: e.target.value }))}
                    className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-muted)] mb-1">Optional Expiry Time</label>
                  <input
                    type="datetime-local"
                    value={form.expiresAt}
                    onChange={(e) => setForm((f) => ({ ...f, expiresAt: e.target.value }))}
                    className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </div>

            {confirmCritical && (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">
                High/Critical priority selected. Click <strong>Publish Now</strong> again to confirm immediate broadcast.
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-md border border-[var(--border-primary)] px-4 py-2 text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitForm('DRAFT')}
                className="rounded-md border border-[#343434] bg-[var(--bg-card)] px-4 py-2 font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                Save as Draft
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitForm('SCHEDULE')}
                className="rounded-md border border-sky-500/40 bg-sky-500/10 px-4 py-2 font-semibold text-sky-300 cursor-pointer"
              >
                Schedule Announcement
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitForm('PUBLISH')}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" /> {confirmCritical ? 'Confirm Publish Now' : 'Publish Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-lg border border-[#2B2B2B] bg-[var(--bg-card)] p-6 space-y-4 text-xs my-8">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold uppercase text-[var(--text-primary)]">{detailItem.title}</h3>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {detailItem.category} • <PriorityBadge priority={detailItem.priority} /> •{' '}
                  <StatusBadge status={detailItem.status} />
                </div>
              </div>
              <button type="button" onClick={() => setDetailItem(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailItem.summary && <p className="text-[#D0D0D0] font-semibold">{detailItem.summary}</p>}
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 text-[var(--text-secondary)] whitespace-pre-wrap">
              {detailItem.message}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                <div className="text-[11px] uppercase text-[var(--text-muted)]">Recipients</div>
                <div className="font-mono text-lg font-bold text-[var(--text-primary)]">{detailItem.recipientCount || 0}</div>
              </div>
              <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                <div className="text-[11px] uppercase text-[var(--text-muted)]">Delivered</div>
                <div className="font-mono text-lg font-bold text-emerald-400">{detailItem.deliveredCount || 0}</div>
              </div>
              <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                <div className="text-[11px] uppercase text-[var(--text-muted)]">Failed</div>
                <div className="font-mono text-lg font-bold text-rose-400">{detailItem.failedCount || 0}</div>
              </div>
              <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-3">
                <div className="text-[11px] uppercase text-[var(--text-muted)]">Channels</div>
                <div className="font-mono text-[var(--text-primary)] mt-1">{(detailItem.channels || ['IN_APP']).join(', ')}</div>
              </div>
            </div>

            <div className="text-[11px] text-[var(--text-muted)] space-y-1">
              <div>Created by: {detailItem.sentByUserId?.name || 'Platform Admin'} on {formatDateTime(detailItem.createdAt)}</div>
              {detailItem.scheduledAt && <div>Scheduled for: {formatDateTime(detailItem.scheduledAt)}</div>}
              {detailItem.publishedAt && <div>Published: {formatDateTime(detailItem.publishedAt)}</div>}
              {detailItem.expiresAt && <div>Expires: {formatDateTime(detailItem.expiresAt)}</div>}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold uppercase text-[var(--text-primary)]">Delete {deleteTarget.title}?</h3>
            <p className="text-[var(--text-muted)]">
              This draft/archived announcement has no delivery history and will be permanently removed.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-md border border-[var(--border-primary)] px-4 py-2 text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteAnnouncement(deleteTarget._id);
                  setDeleteTarget(null);
                }}
                className="rounded-md bg-rose-600 px-4 py-2 font-bold uppercase text-white cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
