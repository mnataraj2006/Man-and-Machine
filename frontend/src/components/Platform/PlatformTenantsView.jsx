import React, { useEffect, useMemo, useState } from 'react';
import { PlatformMetricStrip } from './PlatformUI';
import {
  Activity,
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns,
  Cpu,
  CreditCard,
  Download,
  Edit3,
  Filter,
  FlaskConical,
  KeyRound,
  LifeBuoy,
  Mail,
  MoreVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import PlatformTenantDetail from './PlatformTenantDetail';
import platformService from '../../services/platformService';

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;
const formatDate = (val) =>
  val ? new Date(val).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const formatDateTime = (val) =>
  val ? new Date(val).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

const ACCOUNT_STATUS_STYLE = {
  ACTIVE: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  SUSPENDED: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  INACTIVE: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
  ARCHIVED: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
};

const SUB_STATUS_STYLE = {
  ACTIVE: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  TRIALING: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  PAST_DUE: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  GRACE_PERIOD: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  EXPIRED: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  CANCELLED: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
  NONE: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/25',
};

const ONBOARDING_STYLE = {
  COMPLETED: 'bg-emerald-500/15 text-emerald-300',
  IN_PROGRESS: 'bg-sky-500/15 text-sky-300',
  PENDING: 'bg-amber-500/15 text-amber-300',
  BLOCKED: 'bg-rose-500/15 text-rose-300',
  NOT_STARTED: 'bg-zinc-500/15 text-zinc-300',
};

const CONNECTIVITY_STYLE = {
  ONLINE: 'text-emerald-400',
  PARTIALLY_ONLINE: 'text-amber-300',
  OFFLINE: 'text-rose-400',
  NOT_CONFIGURED: 'text-[var(--text-muted)]',
};

const OPTIONAL_COLUMNS = [
  { key: 'location', label: 'Location' },
  { key: 'activeMemberships', label: 'Active Memberships' },
  { key: 'employees', label: 'Employees' },
  { key: 'trainers', label: 'Trainers' },
  { key: 'createdAt', label: 'Registered Date' },
  { key: 'lastActiveAt', label: 'Last Active Date' },
  { key: 'onboardingStatus', label: 'Onboarding Status' },
  { key: 'paymentStatus', label: 'Payment Status' },
  { key: 'outstandingInvoices', label: 'Outstanding Invoices' },
];

function Badge({ label, className }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase whitespace-nowrap ${className}`}>
      {label}
    </span>
  );
}

function TenantsSkeleton() {
  return (
    <div className="space-y-3 motion-safe:animate-pulse">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-20 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-card)]" />
        ))}
      </div>
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="h-14 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-card)]" />
      ))}
    </div>
  );
}

export default function PlatformTenantsView({
  tenantsData,
  onboardingData,
  plans = [],
  loading,
  error,
  search = '',
  statusFilter = 'ALL',
  environment = 'LIVE',
  activeTab = 'directory',
  filters = {},
  page = 1,
  limit = 25,
  lastRefreshedAt,
  exporting = false,
  selectedDetail,
  detailLoading,
  onTabChange,
  onEnvironmentChange,
  onFiltersChange,
  onSearchChange,
  onClearSearch,
  onStatusChange,
  onPageChange,
  onLimitChange,
  onRefresh,
  onExportCsv,
  onOpenDetail,
  onCloseDetail,
  onCreateTenant,
  onUpdateTenant,
  onUpdateStatus,
  onRestoreTenant,
  onCompleteOnboarding,
  onSelectSection,
  onNotify,
  onSupportSessionChanged,
}) {
  const [searchDraft, setSearchDraft] = useState(search);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [showColumnsMenu, setShowColumnsMenu] = useState(false);
  const [visibleCols, setVisibleCols] = useState({
    location: false,
    activeMemberships: false,
    employees: false,
    trainers: false,
    createdAt: false,
    lastActiveAt: false,
    onboardingStatus: false,
    paymentStatus: false,
    outstandingInvoices: false,
  });
  const [openMenuId, setOpenMenuId] = useState(null);
  const [detailInitialTab, setDetailInitialTab] = useState('OVERVIEW');

  // 6-step Onboard Gym Wizard
  const [showAddModal, setShowAddModal] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [createdProvisionResult, setCreatedProvisionResult] = useState(null);
  const [addForm, setAddForm] = useState({
    name: '',
    environment: 'LIVE',
    branchName: '',
    city: '',
    state: '',
    address: '',
    contactPhone: '',
    contactEmail: '',
    openingHours: '05:30 AM - 10:00 PM',
    status: 'ACTIVE',
    saveAsDraft: false,
    ownerName: '',
    ownerEmail: '',
    ownerPhone: '',
    planId: '',
    billingInterval: 'MONTHLY',
    trialDays: 14,
  });

  const [editingTenant, setEditingTenant] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    city: '',
    state: '',
    address: '',
    contactPhone: '',
    contactEmail: '',
    website: '',
  });
  const [statusConfirm, setStatusConfirm] = useState(null); // { tenant, nextStatus, isRestore }
  const [statusReason, setStatusReason] = useState('');
  const [archiveConfirmName, setArchiveConfirmName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Debounced server-side search
  useEffect(() => {
    setSearchDraft(search);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchDraft !== search) {
        onSearchChange?.(searchDraft);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchDraft, search, onSearchChange]);

  const items = tenantsData?.items || [];
  const summary = tenantsData?.summary || {};
  const pagination = tenantsData?.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 };
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (statusFilter && statusFilter !== 'ALL') count += 1;
    if (filters.subscriptionStatus && filters.subscriptionStatus !== 'ALL') count += 1;
    if (filters.planId) count += 1;
    if (filters.onboardingStatus && filters.onboardingStatus !== 'ALL') count += 1;
    if (filters.paymentStatus && filters.paymentStatus !== 'ALL') count += 1;
    if (filters.deviceConnectivity && filters.deviceConnectivity !== 'ALL') count += 1;
    if (filters.bridgeConnectivity && filters.bridgeConnectivity !== 'ALL') count += 1;
    if (filters.from || filters.to) count += 1;
    if (filters.upcomingRenewals) count += 1;
    return count;
  }, [statusFilter, filters]);
  const hasFilters = Boolean(String(search || '').trim()) || activeFilterCount > 0;

  const handleSort = (col) => {
    const nextDir = filters.sortBy === col && filters.sortDir === 'desc' ? 'asc' : 'desc';
    onFiltersChange?.({ ...filters, sortBy: col, sortDir: nextDir });
  };

  const renderSortIcon = (col) => {
    if (filters.sortBy !== col) return <ArrowUpDown className="h-3 w-3 opacity-45" aria-hidden="true" />;
    return filters.sortDir === 'asc'
      ? <ArrowUp className="h-3 w-3 text-[#F24B3D]" aria-hidden="true" />
      : <ArrowDown className="h-3 w-3 text-[#F24B3D]" aria-hidden="true" />;
  };

  const openEditModal = (t) => {
    setFormError('');
    setEditingTenant(t);
    setEditForm({
      name: t.name || '',
      city: t.city || '',
      state: t.state || '',
      address: t.address || '',
      contactPhone: t.contactPhone || '',
      contactEmail: t.contactEmail || '',
      website: t.website || '',
    });
  };

  const handleCreateSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setFormError('');
    try {
      const res = await onCreateTenant({
        ...addForm,
        isTestTenant: addForm.environment === 'SANDBOX',
      });
      setCreatedProvisionResult(res || { tenant: { name: addForm.name } });
      setWizardStep(6);
    } catch (err) {
      setFormError(err.message || 'Failed to provision gym');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editForm.name.trim()) {
      setFormError('Gym name cannot be empty.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      await onUpdateTenant(editingTenant._id, editForm);
      setEditingTenant(null);
    } catch (err) {
      setFormError(err.message || 'Failed to update gym');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusConfirm = async (e) => {
    e.preventDefault();
    if (!statusConfirm || !statusReason.trim() || submitting) return;
    if (statusConfirm.nextStatus === 'ARCHIVED' && archiveConfirmName.trim() !== statusConfirm.tenant.name) {
      setFormError(`Please type "${statusConfirm.tenant.name}" to confirm archival.`);
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      if (statusConfirm.isRestore) {
        await onRestoreTenant(statusConfirm.tenant._id, statusReason.trim());
      } else {
        await onUpdateStatus(statusConfirm.tenant._id, statusConfirm.nextStatus, statusReason.trim());
      }
      setStatusConfirm(null);
      setStatusReason('');
      setArchiveConfirmName('');
    } catch (err) {
      setFormError(err.message || 'Failed to update gym status');
    } finally {
      setSubmitting(false);
    }
  };

  const openGymDetailWithTab = (gymId, tab = 'OVERVIEW') => {
    setDetailInitialTab(tab);
    setOpenMenuId(null);
    onOpenDetail(gymId);
  };

  // Dedicated Gym Details view
  if (selectedDetail || detailLoading) {
    return (
      <>
        <PlatformTenantDetail
          selectedDetail={selectedDetail}
          detailLoading={detailLoading}
          initialTab={detailInitialTab}
          plans={plans}
          onCloseDetail={onCloseDetail}
          onRefreshDetail={onOpenDetail}
          onOpenEditModal={openEditModal}
          onUpdateStatus={onUpdateStatus}
          onRestoreTenant={onRestoreTenant}
          onCompleteOnboarding={onCompleteOnboarding}
          onSelectSection={onSelectSection}
          onNotify={onNotify}
          onSupportSessionChanged={onSupportSessionChanged}
        />
        {editingTenant && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Edit Gym — {editingTenant.name}</h3>
                <button type="button" onClick={() => setEditingTenant(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
              {formError && <p className="text-xs text-rose-400">{formError}</p>}
              <form onSubmit={handleEditSubmit} className="space-y-3 text-xs">
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  placeholder="Gym Name"
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input type="text" value={editForm.city} onChange={(e) => setEditForm({ ...editForm, city: e.target.value })} placeholder="City" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                  <input type="text" value={editForm.state} onChange={(e) => setEditForm({ ...editForm, state: e.target.value })} placeholder="State" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input type="email" value={editForm.contactEmail} onChange={(e) => setEditForm({ ...editForm, contactEmail: e.target.value })} placeholder="Contact Email" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                  <input type="text" value={editForm.contactPhone} onChange={(e) => setEditForm({ ...editForm, contactPhone: e.target.value })} placeholder="Contact Phone" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setEditingTenant(null)} className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-xs text-[var(--text-secondary)] cursor-pointer">Cancel</button>
                  <button type="submit" disabled={submitting} className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50">
                    {submitting ? 'Saving…' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </>
    );
  }

  const startIdx = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endIdx = Math.min(pagination.total, pagination.page * pagination.limit);
  const onboardingSummary = onboardingData?.summary || { pending: 0, inProgress: 0, blocked: 0, completed: 0 };
  const onboardingTenants = onboardingData?.tenants || [];
  const pendingRegistrations = onboardingData?.pendingRegistrations || [];

  return (
    <div className="space-y-5">
      {/* 1. Open Executive Header */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 pb-4 border-b border-[var(--border-primary)]">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-tight text-[var(--text-primary)] leading-tight">
              Gym Management
            </h1>
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
              <span
                className={`h-2 w-2 rounded-full ${
                  environment === 'SANDBOX' ? 'bg-amber-500' : environment === 'ALL' ? 'bg-sky-500' : 'bg-emerald-500'
                }`}
                aria-hidden="true"
              />
              {environment === 'LIVE' ? 'Production' : environment === 'SANDBOX' ? 'Sandbox' : 'All gyms'}
            </span>
          </div>
          <p className="text-[13px] text-[var(--text-muted)]">
            Manage registered gyms, subscriptions, onboarding, and account lifecycles.
            {lastRefreshedAt && (
              <span className="ml-2 tabular-nums">· Updated {formatDateTime(lastRefreshedAt)}</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Gym management environment"
            value={environment}
            onChange={(e) => onEnvironmentChange?.(e.target.value)}
            className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-primary)]"
          >
            <option value="LIVE">Production gyms</option>
            <option value="SANDBOX">Sandbox test gyms</option>
            <option value="ALL">All gyms</option>
          </select>

          <button
            type="button"
            onClick={onRefresh}
            className="h-8 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" /> Refresh
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={onExportCsv}
            className="h-8 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer transition-colors"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export'}
          </button>

          <button
            type="button"
            onClick={() => {
              setFormError('');
              setCreatedProvisionResult(null);
              setWizardStep(1);
              setAddForm((prev) => ({
                ...prev,
                environment: environment === 'SANDBOX' ? 'SANDBOX' : 'LIVE',
              }));
              setShowAddModal(true);
            }}
            className="h-8 inline-flex items-center gap-1.5 rounded-md bg-[#D62E1F] hover:bg-[#BE2618] px-3 text-[12px] font-medium text-white cursor-pointer transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Onboard gym
          </button>
        </div>
      </div>

      {/* Primary 3 Underline Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-secondary)]">
        <div className="flex items-center gap-6 text-[13px]" role="tablist" aria-label="Gym management views">
          {[
            { id: 'directory', label: 'Gym directory', count: summary.totalGyms ?? pagination.total ?? 0 },
            { id: 'onboarding', label: 'Onboarding', count: summary.pendingOnboarding ?? 0 },
            { id: 'archived', label: 'Archived gyms', count: summary.archivedGyms ?? 0 },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange?.(tab.id)}
                className={`pb-2.5 -mb-px border-b-2 font-medium cursor-pointer transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                  active
                    ? 'border-[#D62E1F] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-[11px] tabular-nums text-[var(--text-muted)]">{tab.count}</span>
              </button>
            );
          })}
        </div>

        {(summary.expiredSubscriptions > 0 || summary.upcomingRenewals > 0) && (
          <div className="flex items-center gap-4 text-[12px] pb-2">
            {summary.upcomingRenewals > 0 && (
              <button
                type="button"
                onClick={() => {
                  onTabChange?.('directory');
                  onFiltersChange?.({ ...filters, upcomingRenewals: '7d' });
                }}
                className="text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
              >
                {summary.upcomingRenewals} renewal(s) in 7d
              </button>
            )}
            {summary.expiredSubscriptions > 0 && (
              <button
                type="button"
                onClick={() => {
                  onTabChange?.('directory');
                  onFiltersChange?.({ ...filters, subscriptionStatus: 'EXPIRED' });
                }}
                className="text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
              >
                {summary.expiredSubscriptions} expired subscription(s)
              </button>
            )}
          </div>
        )}
      </div>

      {/* Directory & Archived Tabs */}
      {(activeTab === 'directory' || activeTab === 'archived') && (
        <>
          {/* Compact Open Customer Summary Row (replaces 6 repetitive boxed cards) */}
          {activeTab === 'directory' && (
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3 py-1">
              {[
                { label: 'Registered', value: summary.totalGyms ?? '—', onClick: () => { onStatusChange('ALL'); onFiltersChange?.({ ...filters, subscriptionStatus: 'ALL', onboardingStatus: 'ALL' }); } },
                { label: 'Active accounts', value: summary.activeGyms ?? '—', onClick: () => onStatusChange('ACTIVE') },
                { label: environment === 'SANDBOX' ? 'Simulated paid' : 'Paying gyms', value: summary.payingGyms ?? '—', onClick: () => onFiltersChange?.({ ...filters, subscriptionStatus: 'ACTIVE' }) },
                { label: 'Trial', value: summary.trialGyms ?? '—', onClick: () => onFiltersChange?.({ ...filters, subscriptionStatus: 'TRIALING' }) },
                { label: 'Pending onboarding', value: summary.pendingOnboarding ?? '—', onClick: () => onTabChange?.('onboarding') },
                { label: 'Suspended', value: summary.suspendedGyms ?? '—', onClick: () => onStatusChange('SUSPENDED'), alert: (summary.suspendedGyms || 0) > 0 },
              ].map((stat) => (
                <button
                  key={stat.label}
                  type="button"
                  onClick={stat.onClick}
                  className="text-left group cursor-pointer"
                >
                  <div className="text-[11px] font-medium text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]">{stat.label}</div>
                  <div className={`text-[20px] leading-tight font-semibold tabular-nums mt-0.5 ${stat.alert ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'}`}>
                    {stat.value}
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Integrated Table Toolbar (no bulky standalone filter card) */}
          <div className="space-y-2.5 pt-1">
            <div className="flex flex-col lg:flex-row gap-2">
              <div className="relative flex-1 max-w-md">
                <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Search gym, owner, email, phone, location…"
                  aria-label="Search gyms"
                  className="w-full h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] pl-8 pr-7 text-[12px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                />
                {searchDraft && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchDraft('');
                      onSearchChange?.('');
                    }}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
                {activeTab === 'directory' && (
                  <select
                    aria-label="Filter gym account status"
                    value={statusFilter}
                    onChange={(e) => onStatusChange?.(e.target.value)}
                    className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] text-[var(--text-primary)]"
                  >
                    <option value="ALL">All account statuses</option>
                    <option value="ACTIVE">Active</option>
                    <option value="SUSPENDED">Suspended</option>
                    <option value="INACTIVE">Inactive</option>
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setShowFiltersPanel((v) => !v)}
                  className={`h-8 inline-flex items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium cursor-pointer transition-colors ${
                    showFiltersPanel || activeFilterCount > 0
                      ? 'border-[#D62E1F]/50 bg-[#D62E1F]/10 text-[#D62E1F] dark:text-[#F87171]'
                      : 'border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  Filters {activeFilterCount > 0 ? `(${activeFilterCount})` : ''}
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowColumnsMenu((v) => !v)}
                    className="h-8 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                  >
                    <Columns className="h-3.5 w-3.5" aria-hidden="true" /> Columns
                  </button>
                  {showColumnsMenu && (
                    <div className="absolute right-0 mt-1.5 w-52 z-30 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-2 shadow-lg space-y-1">
                      <div className="text-[11px] font-medium text-[var(--text-muted)] px-1.5 pb-1 border-b border-[var(--border-secondary)]">Optional columns</div>
                      {OPTIONAL_COLUMNS.map((col) => (
                        <label key={col.key} className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-[var(--bg-hover)] text-[12px] text-[var(--text-primary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(visibleCols[col.key])}
                            onChange={(e) => setVisibleCols((prev) => ({ ...prev, [col.key]: e.target.checked }))}
                          />
                          <span>{col.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {hasFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchDraft('');
                      onClearSearch?.();
                    }}
                    className="h-8 inline-flex items-center gap-1 px-2 text-[12px] font-medium text-[var(--warning)] hover:underline cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" /> Clear
                  </button>
                )}
              </div>
            </div>

            {showFiltersPanel && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2.5 border-t border-[var(--border-secondary)] text-xs">
                <select
                  aria-label="Filter subscription status"
                  value={filters.subscriptionStatus || 'ALL'}
                  onChange={(e) => onFiltersChange?.({ ...filters, subscriptionStatus: e.target.value })}
                  className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-2 text-[var(--text-primary)]"
                >
                  <option value="ALL">All Subscription Statuses</option>
                  <option value="TRIALING">Trial</option>
                  <option value="ACTIVE">Active</option>
                  <option value="PAST_DUE">Past Due</option>
                  <option value="EXPIRED">Expired</option>
                  <option value="CANCELLED">Cancelled</option>
                  <option value="NONE">No Subscription</option>
                </select>

                <select
                  aria-label="Filter subscription plan"
                  value={filters.planId || ''}
                  onChange={(e) => onFiltersChange?.({ ...filters, planId: e.target.value })}
                  className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-2 text-[var(--text-primary)]"
                >
                  <option value="">All Plans</option>
                  {plans.map((p) => (
                    <option key={p._id} value={p._id}>{p.name}</option>
                  ))}
                </select>

                <select
                  aria-label="Filter onboarding status"
                  value={filters.onboardingStatus || 'ALL'}
                  onChange={(e) => onFiltersChange?.({ ...filters, onboardingStatus: e.target.value })}
                  className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-2 text-[var(--text-primary)]"
                >
                  <option value="ALL">All Onboarding Statuses</option>
                  <option value="NOT_STARTED">Not Started</option>
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="BLOCKED">Blocked</option>
                  <option value="COMPLETED">Completed</option>
                </select>

                <select
                  aria-label="Filter device connectivity"
                  value={filters.deviceConnectivity || 'ALL'}
                  onChange={(e) => onFiltersChange?.({ ...filters, deviceConnectivity: e.target.value })}
                  className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-2 text-[var(--text-primary)]"
                >
                  <option value="ALL">All Device Connectivity</option>
                  <option value="ONLINE">Devices Online</option>
                  <option value="OFFLINE">Devices Offline</option>
                  <option value="NOT_CONFIGURED">No Devices</option>
                </select>
              </div>
            )}
          </div>

          {loading && items.length === 0 ? (
            <TenantsSkeleton />
          ) : error && items.length === 0 ? (
            <div className="rounded-md border border-rose-500/40 bg-rose-500/10 p-6 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-rose-300">Unable to load gyms</h3>
                <p className="text-xs text-rose-200/80 mt-0.5">{error}</p>
              </div>
              <button type="button" onClick={onRefresh} className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-bold text-white cursor-pointer">
                Retry
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-8 text-center space-y-2">
              <Building2 className="h-8 w-8 text-[var(--text-muted)] mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {activeTab === 'archived'
                  ? 'No archived gyms'
                  : hasFilters
                  ? 'No gyms match your search or filters'
                  : (tenantsData?.countsByEnvironment?.total || 0) > 0
                  ? 'No gyms in this environment scope'
                  : 'No registered gyms yet'}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {hasFilters
                  ? 'Try adjusting or clearing your filters.'
                  : activeTab === 'archived'
                  ? 'Archived gyms remain recoverable here.'
                  : (tenantsData?.countsByEnvironment?.total || 0) > 0
                  ? `${tenantsData.countsByEnvironment.live} Production gym(s) and ${tenantsData.countsByEnvironment.sandbox} Sandbox gym(s) exist.`
                  : 'Click Onboard Gym to provision a new gym organization.'}
              </p>
              {!hasFilters && activeTab !== 'archived' && (tenantsData?.countsByEnvironment?.total || 0) > 0 && (
                <div className="mt-2 flex flex-wrap justify-center gap-2">
                  {tenantsData.countsByEnvironment.sandbox > 0 && environment !== 'SANDBOX' && (
                    <button
                      type="button"
                      onClick={() => onEnvironmentChange?.('SANDBOX')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 cursor-pointer"
                    >
                      View Sandbox Gyms ({tenantsData.countsByEnvironment.sandbox})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onEnvironmentChange?.('ALL')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    View All Gyms
                  </button>
                </div>
              )}
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchDraft('');
                    onClearSearch?.();
                  }}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Clear All Filters
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-hidden border-y border-[var(--border-primary)]">
              {/* Desktop Table */}
              <div className="hidden xl:block overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="sticky top-0 bg-[var(--bg-primary)] z-10">
                    <tr className="border-b border-[var(--border-primary)] text-left text-[var(--text-muted)] text-[12px]">
                      <th className="py-3 pl-4 pr-3">
                        <button type="button" onClick={() => handleSort('name')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                          Gym {renderSortIcon('name')}
                        </button>
                      </th>
                      <th className="py-3 px-2.5">Env</th>
                      <th className="py-3 px-2.5">Owner &amp; Contact</th>
                      <th className="py-3 px-2.5">
                        <button type="button" onClick={() => handleSort('planName')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                          Plan {renderSortIcon('planName')}
                        </button>
                      </th>
                      <th className="py-3 px-2.5">Subscription</th>
                      <th className="py-3 px-2.5 text-right">
                        <button type="button" onClick={() => handleSort('branchCount')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                          Branches {renderSortIcon('branchCount')}
                        </button>
                      </th>
                      <th className="py-3 px-2.5 text-right">
                        <button type="button" onClick={() => handleSort('memberCount')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                          Members {renderSortIcon('memberCount')}
                        </button>
                      </th>
                      <th className="py-3 px-2.5">Connectivity</th>
                      <th className="py-3 px-2.5">
                        <button type="button" onClick={() => handleSort('renewalDate')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                          Renewal {renderSortIcon('renewalDate')}
                        </button>
                      </th>
                      {visibleCols.location && <th className="py-3 px-2.5">Location</th>}
                      {visibleCols.activeMemberships && <th className="py-3 px-2.5 text-right">Active Mbrships</th>}
                      {visibleCols.employees && <th className="py-3 px-2.5 text-right">Staff</th>}
                      {visibleCols.trainers && <th className="py-3 px-2.5 text-right">Trainers</th>}
                      {visibleCols.createdAt && (
                        <th className="py-3 px-2.5">
                          <button type="button" onClick={() => handleSort('createdAt')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Registered {renderSortIcon('createdAt')}
                          </button>
                        </th>
                      )}
                      {visibleCols.lastActiveAt && (
                        <th className="py-3 px-2.5">
                          <button type="button" onClick={() => handleSort('lastActivity')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]">
                            Last Active {renderSortIcon('lastActivity')}
                          </button>
                        </th>
                      )}
                      {visibleCols.onboardingStatus && <th className="py-3 px-2.5">Onboarding</th>}
                      {visibleCols.paymentStatus && <th className="py-3 px-2.5">Payment</th>}
                      {visibleCols.outstandingInvoices && <th className="py-3 px-2.5 text-right">Open Invoices</th>}
                      <th className="py-3 px-2.5">Account</th>
                      <th className="py-3 pl-2.5 pr-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((g) => (
                      <tr key={g._id} className="border-b border-[var(--border-secondary)] hover:bg-[var(--bg-elevated)]/80 transition-colors">
                        <td className="py-3 pl-4 pr-3 max-w-[220px]">
                          <button
                            type="button"
                            onClick={() => openGymDetailWithTab(g._id, 'OVERVIEW')}
                            className="text-left group cursor-pointer"
                          >
                            <div className="font-medium text-[var(--text-primary)] group-hover:text-[#D62E1F] truncate">{g.name}</div>
                            {g.location && (
                              <div className="text-[11px] text-[var(--text-muted)] truncate">{g.location}</div>
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-2.5">
                          <Badge
                            label={g.environment || (g.isTestTenant ? 'SANDBOX' : 'LIVE')}
                            className={g.isTestTenant ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'}
                          />
                        </td>
                        <td className="py-3 px-2.5 max-w-[200px]">
                          <div className="text-[var(--text-primary)] truncate">{g.owner?.name || 'No Owner'}</div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">{g.owner?.email || g.contactEmail || '—'}</div>
                        </td>
                        <td className="py-3 px-2.5 text-[var(--text-primary)] whitespace-nowrap">{g.subscription?.planId?.name || 'Unassigned'}</td>
                        <td className="py-3 px-2.5">
                          <Badge
                            label={(g.subscription?.status || 'NONE').replace(/_/g, ' ')}
                            className={SUB_STATUS_STYLE[g.subscription?.status || 'NONE'] || SUB_STATUS_STYLE.NONE}
                          />
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono text-[var(--text-primary)]">{g.counts?.branches ?? 0}</td>
                        <td className="py-3 px-2.5 text-right font-mono text-[var(--text-primary)]">{g.counts?.totalMembers ?? 0}</td>
                        <td className="py-3 px-2.5 whitespace-nowrap">
                          <div className={`text-[11px] font-semibold ${CONNECTIVITY_STYLE[g.connectivityStatus] || 'text-[var(--text-muted)]'}`}>
                            {g.counts?.devicesOnline ?? 0}/{g.counts?.devices ?? 0} dev • {g.counts?.bridgesOnline ?? 0}/{g.counts?.bridges ?? 0} brg
                          </div>
                        </td>
                        <td className="py-3 px-2.5 text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                          {formatDate(g.subscription?.currentPeriodEnd || g.subscription?.trialEndDate)}
                        </td>
                        {visibleCols.location && <td className="py-3 px-2.5 text-[var(--text-secondary)]">{g.city || g.primaryBranch?.city || '—'}</td>}
                        {visibleCols.activeMemberships && <td className="py-3 px-2.5 text-right font-mono">{g.counts?.activeMemberships ?? 0}</td>}
                        {visibleCols.employees && <td className="py-3 px-2.5 text-right font-mono">{g.counts?.employees ?? 0}</td>}
                        {visibleCols.trainers && <td className="py-3 px-2.5 text-right font-mono">{g.counts?.trainers ?? 0}</td>}
                        {visibleCols.createdAt && <td className="py-3 px-2.5 text-[11px] text-[var(--text-muted)]">{formatDate(g.createdAt)}</td>}
                        {visibleCols.lastActiveAt && <td className="py-3 px-2.5 text-[11px] text-[var(--text-muted)]">{formatDateTime(g.lastActiveAt)}</td>}
                        {visibleCols.onboardingStatus && (
                          <td className="py-3 px-2.5">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${ONBOARDING_STYLE[g.onboardingStatus] || ONBOARDING_STYLE.IN_PROGRESS}`}>
                              {(g.onboardingStatus || 'IN_PROGRESS').replace(/_/g, ' ')}
                            </span>
                          </td>
                        )}
                        {visibleCols.paymentStatus && <td className="py-3 px-2.5 text-[11px]">{g.paymentStatus || 'NONE'}</td>}
                        {visibleCols.outstandingInvoices && <td className="py-3 px-2.5 text-right font-mono">{g.outstandingInvoicesCount ?? 0}</td>}
                        <td className="py-3 px-2.5">
                          <Badge label={g.status || 'ACTIVE'} className={ACCOUNT_STATUS_STYLE[g.status] || ACCOUNT_STATUS_STYLE.INACTIVE} />
                        </td>
                        <td className="py-3 pl-2.5 pr-4 text-right">
                          <div className="inline-flex items-center gap-1.5 relative">
                            <button
                              type="button"
                              onClick={() => openGymDetailWithTab(g._id, 'OVERVIEW')}
                              className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[#F24B3D] cursor-pointer"
                            >
                              View
                            </button>
                            <button
                              type="button"
                              aria-label={`More actions for ${g.name}`}
                              onClick={() => setOpenMenuId(openMenuId === g._id ? null : g._id)}
                              className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </button>
                            {openMenuId === g._id && (
                              <div className="absolute right-0 top-full mt-1 w-52 z-30 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-1.5 shadow-2xl text-left text-xs space-y-0.5">
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'OVERVIEW')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">View Gym Details</button>
                                <button type="button" onClick={() => { setOpenMenuId(null); openEditModal(g); }} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">Edit Gym Information</button>
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'OWNER')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">Manage Owner Account</button>
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'SUBSCRIPTION')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">Manage Subscription</button>
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'BRANCHES')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">View Branches</button>
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'DEVICES')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">View Biometric Devices</button>
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'CONNECT')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">View GymOS Connect</button>
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'FEATURES')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">Manage Feature Entitlements</button>
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'MIGRATIONS')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">View Migration History</button>
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'SUPPORT')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">View Support Tickets</button>
                                <button type="button" onClick={() => openGymDetailWithTab(g._id, 'AUDIT')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">View Activity History</button>
                                <div className="border-t border-[var(--border-primary)] my-1" />
                                {g.status === 'ARCHIVED' ? (
                                  <button
                                    type="button"
                                    onClick={() => { setOpenMenuId(null); setFormError(''); setStatusReason(''); setStatusConfirm({ tenant: g, nextStatus: 'RESTORE', isRestore: true }); }}
                                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-500/15 text-emerald-300 cursor-pointer"
                                  >
                                    Restore Archived Gym
                                  </button>
                                ) : (
                                  <>
                                    {g.status === 'ACTIVE' ? (
                                      <button
                                        type="button"
                                        onClick={() => { setOpenMenuId(null); setFormError(''); setStatusReason(''); setStatusConfirm({ tenant: g, nextStatus: 'SUSPENDED', isRestore: false }); }}
                                        className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-rose-500/15 text-rose-300 cursor-pointer"
                                      >
                                        Suspend Gym
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => { setOpenMenuId(null); setFormError(''); setStatusReason(''); setStatusConfirm({ tenant: g, nextStatus: 'ACTIVE', isRestore: false }); }}
                                        className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-500/15 text-emerald-300 cursor-pointer"
                                      >
                                        Reactivate Gym
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => { setOpenMenuId(null); setFormError(''); setStatusReason(''); setArchiveConfirmName(''); setStatusConfirm({ tenant: g, nextStatus: 'ARCHIVED', isRestore: false }); }}
                                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-amber-500/15 text-amber-300 cursor-pointer"
                                    >
                                      Archive Gym
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile & Tablet Adaptive Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 xl:hidden">
                {items.map((g) => (
                  <div key={g._id} className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" onClick={() => openGymDetailWithTab(g._id, 'OVERVIEW')} className="text-left min-w-0 cursor-pointer">
                        <div className="text-sm font-bold text-[var(--text-primary)] truncate">{g.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate">{g.owner?.email || g.contactEmail || g.slug}</div>
                      </button>
                      <Badge label={g.status || 'ACTIVE'} className={ACCOUNT_STATUS_STYLE[g.status] || ACCOUNT_STATUS_STYLE.INACTIVE} />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        label={g.environment || (g.isTestTenant ? 'SANDBOX' : 'LIVE')}
                        className={g.isTestTenant ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'}
                      />
                      <Badge
                        label={g.subscription?.planId?.name || 'No Plan'}
                        className="bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-primary)]"
                      />
                      <Badge
                        label={(g.subscription?.status || 'NONE').replace(/_/g, ' ')}
                        className={SUB_STATUS_STYLE[g.subscription?.status || 'NONE'] || SUB_STATUS_STYLE.NONE}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[11px] pt-2 border-t border-[var(--border-secondary)]">
                      <div><span className="text-[var(--text-muted)] block">Branches</span><span className="font-mono text-[var(--text-primary)]">{g.counts?.branches ?? 0}</span></div>
                      <div><span className="text-[var(--text-muted)] block">Members</span><span className="font-mono text-[var(--text-primary)]">{g.counts?.totalMembers ?? 0}</span></div>
                      <div><span className="text-[var(--text-muted)] block">Devices</span><span className="font-mono text-[var(--text-primary)]">{g.counts?.devicesOnline ?? 0}/{g.counts?.devices ?? 0}</span></div>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <button type="button" onClick={() => openGymDetailWithTab(g._id, 'OVERVIEW')} className="text-xs font-semibold text-[#F24B3D] cursor-pointer">
                        View Details →
                      </button>
                      <button type="button" onClick={() => openEditModal(g)} className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
                        Edit
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination Footer */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-t border-[var(--border-secondary)] text-xs text-[var(--text-muted)]">
                <div className="flex items-center gap-3">
                  <span>
                    Showing <strong className="text-[var(--text-primary)]">{startIdx}–{endIdx}</strong> of{' '}
                    <strong className="text-[var(--text-primary)]">{pagination.total}</strong> gyms
                  </span>
                  <select
                    aria-label="Gyms per page"
                    value={limit}
                    onChange={(e) => onLimitChange?.(Number(e.target.value))}
                    className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2 py-1 text-xs text-[var(--text-primary)]"
                  >
                    {[10, 25, 50, 100].map((sz) => (
                      <option key={sz} value={sz}>{sz} / page</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={pagination.page <= 1}
                    onClick={() => onPageChange?.(1)}
                    className="rounded-lg border border-[var(--border-primary)] px-2.5 py-1 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                  >
                    First
                  </button>
                  <button
                    type="button"
                    disabled={pagination.page <= 1}
                    onClick={() => onPageChange?.(Math.max(1, pagination.page - 1))}
                    className="rounded-lg border border-[var(--border-primary)] px-2 py-1 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="px-2 font-mono text-[var(--text-primary)]">
                    {pagination.page} / {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={pagination.page >= pagination.totalPages}
                    onClick={() => onPageChange?.(pagination.page + 1)}
                    className="rounded-lg border border-[var(--border-primary)] px-2 py-1 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={pagination.page >= pagination.totalPages}
                    onClick={() => onPageChange?.(pagination.totalPages)}
                    className="rounded-lg border border-[var(--border-primary)] px-2.5 py-1 disabled:opacity-40 cursor-pointer hover:text-[var(--text-primary)]"
                  >
                    Last
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Onboarding Tab */}
      {activeTab === 'onboarding' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Pending Onboarding', value: onboardingSummary.pending, cls: 'text-amber-300' },
              { label: 'In Progress', value: onboardingSummary.inProgress, cls: 'text-sky-400' },
              { label: 'Blocked', value: onboardingSummary.blocked, cls: 'text-rose-400' },
              { label: 'Completed', value: onboardingSummary.completed, cls: 'text-emerald-400' },
            ].map((s) => (
              <div key={s.label} className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-4 py-3">
                <div className="text-[11px] text-[var(--text-muted)]">{s.label}</div>
                <div className={`text-2xl font-bold mm-tabular mt-0.5 ${s.cls}`}>{s.value}</div>
              </div>
            ))}
          </div>

          {pendingRegistrations.length > 0 && (
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Self-Registration Provisioning Queue</h3>
              <div className="space-y-2">
                {pendingRegistrations.map((reg) => {
                  const provStatus = reg.provisioningStatus || reg.status || 'PENDING';
                  const failMsg = reg.failureReason || reg.payment?.failureReason || reg.provisioningError || '';
                  const targetGymId = reg.activatedTenantId || reg.provisionedTenantId || null;
                  return (
                    <div key={reg._id} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {reg.gym?.name || reg.gymName || '—'}{' '}
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">({reg.registrationRef})</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {reg.owner?.email} • {reg.planId?.name || 'Plan'} ({reg.environment || 'SANDBOX'}) • Payment: {reg.payment?.status || 'PENDING'} • Provisioning: <strong className="text-[var(--text-primary)]">{provStatus}</strong>
                        </div>
                        {failMsg && (
                          <div className="text-[11px] text-rose-400 truncate max-w-xl" title={failMsg}>{failMsg}</div>
                        )}
                        {(reg.lastAttemptAt || reg.updatedAt) && (
                          <div className="text-[10px] text-[#6B7280]">Last attempt: {formatDate(reg.lastAttemptAt || reg.updatedAt)}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {reg.payment?.status === 'CAPTURED' && provStatus !== 'COMPLETED' && provStatus !== 'PROVISIONED' && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await platformService.retryOnboardingProvisioning(reg._id);
                                onNotify?.('success', `Provisioned ${reg.gym?.name || reg.registrationRef}.`);
                                onRefresh?.();
                              } catch (err) {
                                onNotify?.('error', err.message || 'Retry failed');
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#D62E1F] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" /> Retry Provisioning
                          </button>
                        )}
                        {targetGymId && (
                          <button
                            type="button"
                            onClick={() => openGymDetailWithTab(targetGymId, 'OVERVIEW')}
                            className="rounded-lg border border-[var(--border-primary)] px-3 py-1.5 text-xs text-[var(--text-primary)] hover:border-[#F24B3D] cursor-pointer"
                          >
                            Open Gym
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
            {onboardingTenants.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">No gyms in onboarding for this environment.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] text-left text-[var(--text-muted)] uppercase text-[11px]">
                      <th className="py-3 pl-4 pr-3">Gym</th>
                      <th className="py-3 px-2.5">Owner</th>
                      <th className="py-3 px-2.5">Env</th>
                      <th className="py-3 px-2.5">Progress</th>
                      <th className="py-3 px-2.5">Pending Requirements</th>
                      <th className="py-3 px-2.5">Status</th>
                      <th className="py-3 pl-2.5 pr-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {onboardingTenants.map((ob) => (
                      <tr key={ob.tenantId} className="border-b border-[var(--border-secondary)] hover:bg-[var(--bg-elevated)]/70">
                        <td className="py-3 pl-4 pr-3">
                          <button type="button" onClick={() => openGymDetailWithTab(ob.tenantId, 'OVERVIEW')} className="text-left font-semibold text-[var(--text-primary)] hover:text-[#F24B3D] cursor-pointer">
                            {ob.name}
                          </button>
                          <div className="text-[11px] text-[var(--text-muted)]">{ob.registrationSource} • {formatDate(ob.createdAt)}</div>
                        </td>
                        <td className="py-3 px-2.5">
                          <div className="text-[var(--text-primary)]">{ob.ownerName || '—'}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{ob.ownerEmail} ({ob.ownerStatus})</div>
                        </td>
                        <td className="py-3 px-2.5">
                          <Badge label={ob.environment} className={ob.isTestTenant ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'} />
                        </td>
                        <td className="py-3 px-2.5 w-36">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-[#24242C] overflow-hidden">
                              <div className="h-full bg-[#D62E1F]" style={{ width: `${ob.completionPercent}%` }} />
                            </div>
                            <span className="font-mono text-[11px] text-[var(--text-primary)]">{ob.completionPercent}%</span>
                          </div>
                        </td>
                        <td className="py-3 px-2.5 text-[11px] text-[var(--text-secondary)]">
                          {(ob.pendingRequirements || []).length > 0 ? ob.pendingRequirements.join(', ') : 'All mandatory complete'}
                        </td>
                        <td className="py-3 px-2.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${ONBOARDING_STYLE[ob.onboardingStatus] || ONBOARDING_STYLE.IN_PROGRESS}`}>
                            {(ob.onboardingStatus || 'IN_PROGRESS').replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="py-3 pl-2.5 pr-4 text-right space-x-1.5 whitespace-nowrap">
                          {ob.ownerStatus === 'PENDING_ACTIVATION' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await platformService.resendTenantInvitation(ob.tenantId);
                                  onNotify?.('success', 'Activation invitation resent.');
                                } catch (err) {
                                  onNotify?.('error', err.message || 'Failed to resend invitation');
                                }
                              }}
                              className="rounded-lg border border-[var(--border-primary)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              Resend Invite
                            </button>
                          )}
                          {ob.canComplete && (
                            <button
                              type="button"
                              onClick={() => onCompleteOnboarding?.(ob.tenantId)}
                              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              Complete
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openGymDetailWithTab(ob.tenantId, 'OVERVIEW')}
                            className="rounded-lg border border-[var(--border-primary)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:border-[#F24B3D] cursor-pointer"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6-Step Onboard Gym Wizard Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">Onboard New Gym</h2>
                <p className="text-xs text-[var(--text-muted)]">Step {wizardStep} of 6</p>
              </div>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-6 gap-1.5 text-[10px] font-semibold">
              {['1. Gym Info', '2. Owner', '3. Plan', '4. Branch', '5. Review', '6. Checklist'].map((label, idx) => (
                <div
                  key={label}
                  className={`rounded-lg px-2 py-1.5 text-center truncate ${
                    wizardStep === idx + 1
                      ? 'bg-[#D62E1F] text-white'
                      : wizardStep > idx + 1
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                  }`}
                >
                  {label}
                </div>
              ))}
            </div>

            {formError && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">{formError}</div>}

            {wizardStep === 1 && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input type="text" value={addForm.name} onChange={(e) => setAddForm({ ...addForm, name: e.target.value })} placeholder="Gym Organization Name *" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                  <select value={addForm.environment} onChange={(e) => setAddForm({ ...addForm, environment: e.target.value })} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                    <option value="LIVE">Production Gym</option>
                    <option value="SANDBOX">Sandbox Test Gym</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input type="email" value={addForm.contactEmail} onChange={(e) => setAddForm({ ...addForm, contactEmail: e.target.value })} placeholder="Gym Contact Email" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                  <input type="text" value={addForm.contactPhone} onChange={(e) => setAddForm({ ...addForm, contactPhone: e.target.value })} placeholder="Gym Contact Phone" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input type="text" value={addForm.city} onChange={(e) => setAddForm({ ...addForm, city: e.target.value })} placeholder="City / Location" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                  <input type="text" value={addForm.state} onChange={(e) => setAddForm({ ...addForm, state: e.target.value })} placeholder="State" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                </div>
                <input type="text" value={addForm.address} onChange={(e) => setAddForm({ ...addForm, address: e.target.value })} placeholder="Street Address" className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
              </div>
            )}

            {wizardStep === 2 && (
              <div className="space-y-3 text-xs">
                <label className="flex items-center gap-2 text-[var(--text-secondary)]">
                  <input type="checkbox" checked={addForm.saveAsDraft} onChange={(e) => setAddForm({ ...addForm, saveAsDraft: e.target.checked })} />
                  <span>Save as onboarding draft (defer owner activation invitation)</span>
                </label>
                <input type="text" value={addForm.ownerName} onChange={(e) => setAddForm({ ...addForm, ownerName: e.target.value })} placeholder="Owner Full Name" className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input type="email" value={addForm.ownerEmail} onChange={(e) => setAddForm({ ...addForm, ownerEmail: e.target.value })} placeholder="Owner Email (for activation link)" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                  <input type="text" value={addForm.ownerPhone} onChange={(e) => setAddForm({ ...addForm, ownerPhone: e.target.value })} placeholder="Owner Phone" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                </div>
              </div>
            )}

            {wizardStep === 3 && (
              <div className="space-y-3 text-xs">
                <select value={addForm.planId} onChange={(e) => setAddForm({ ...addForm, planId: e.target.value })} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                  <option value="">Select SaaS Plan (Optional during draft)</option>
                  {plans.map((p) => (
                    <option key={p._id} value={p._id}>{p.name} ({p.code})</option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-3">
                  <select value={addForm.billingInterval} onChange={(e) => setAddForm({ ...addForm, billingInterval: e.target.value })} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                    <option value="MONTHLY">Monthly</option>
                    <option value="QUARTERLY">Quarterly</option>
                    <option value="ANNUAL">Annual</option>
                  </select>
                  <input type="number" min={0} max={90} value={addForm.trialDays} onChange={(e) => setAddForm({ ...addForm, trialDays: Number(e.target.value) })} placeholder="Trial Days (0 = Active)" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                </div>
              </div>
            )}

            {wizardStep === 4 && (
              <div className="space-y-3 text-xs">
                <input type="text" value={addForm.branchName} onChange={(e) => setAddForm({ ...addForm, branchName: e.target.value })} placeholder={`Initial Branch Name (defaults to "${addForm.name || 'Gym'} Main")`} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                <input type="text" value={addForm.openingHours} onChange={(e) => setAddForm({ ...addForm, openingHours: e.target.value })} placeholder="Operating Hours" className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
              </div>
            )}

            {wizardStep === 5 && (
              <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 space-y-2 text-xs">
                <div><span className="text-[var(--text-muted)]">Gym:</span> <strong className="text-[var(--text-primary)]">{addForm.name}</strong> ({addForm.environment})</div>
                <div><span className="text-[var(--text-muted)]">Location:</span> <span className="text-[var(--text-primary)]">{addForm.city || '—'}, {addForm.state || '—'}</span></div>
                <div><span className="text-[var(--text-muted)]">Owner:</span> <span className="text-[var(--text-primary)]">{addForm.saveAsDraft ? 'Deferred (Draft)' : `${addForm.ownerName} (${addForm.ownerEmail})`}</span></div>
                <div><span className="text-[var(--text-muted)]">Plan:</span> <span className="text-[var(--text-primary)]">{plans.find((p) => p._id === addForm.planId)?.name || 'None selected'} • {addForm.billingInterval} • {addForm.trialDays}d trial</span></div>
                <div><span className="text-[var(--text-muted)]">Initial Branch:</span> <span className="text-[var(--text-primary)]">{addForm.branchName || `${addForm.name} Main`}</span></div>
              </div>
            )}

            {wizardStep === 6 && (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2 text-xs text-emerald-200">
                <div className="font-bold text-emerald-300">Gym Provisioned Successfully</div>
                <p>Recommended post-provisioning setup checklist:</p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Owner account activation link sent ({createdProvisionResult?.owner?.email || 'pending'})</li>
                  <li>Initial branch configured ({createdProvisionResult?.branch?.name || 'Main'})</li>
                  <li>Data migration (optional — if migrating from legacy system)</li>
                  <li>GymOS Connect &amp; biometric device registration (optional)</li>
                </ul>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-secondary)]">
              {wizardStep < 6 ? (
                <>
                  <button
                    type="button"
                    disabled={wizardStep === 1}
                    onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
                    className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-xs text-[var(--text-secondary)] disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  {wizardStep < 5 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setFormError('');
                        if (wizardStep === 1 && !addForm.name.trim()) {
                          setFormError('Gym name is required.');
                          return;
                        }
                        if (wizardStep === 2 && !addForm.saveAsDraft && (!addForm.ownerName.trim() || !addForm.ownerEmail.trim() || !addForm.ownerPhone.trim())) {
                          setFormError('Owner name, email, and phone are required unless saving as draft.');
                          return;
                        }
                        setWizardStep((s) => s + 1);
                      }}
                      className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      Next
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleCreateSubmit}
                      className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? 'Provisioning…' : 'Confirm & Create Gym'}
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="ml-auto rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Gym Modal */}
      {editingTenant && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Edit Gym — {editingTenant.name}</h3>
              <button type="button" onClick={() => setEditingTenant(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            {formError && <p className="text-xs text-rose-400">{formError}</p>}
            <form onSubmit={handleEditSubmit} className="space-y-3 text-xs">
              <input type="text" required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} placeholder="Gym Name" className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
              <div className="grid grid-cols-2 gap-3">
                <input type="text" value={editForm.city} onChange={(e) => setEditForm({ ...editForm, city: e.target.value })} placeholder="City" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                <input type="text" value={editForm.state} onChange={(e) => setEditForm({ ...editForm, state: e.target.value })} placeholder="State" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="email" value={editForm.contactEmail} onChange={(e) => setEditForm({ ...editForm, contactEmail: e.target.value })} placeholder="Contact Email" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
                <input type="text" value={editForm.contactPhone} onChange={(e) => setEditForm({ ...editForm, contactPhone: e.target.value })} placeholder="Contact Phone" className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingTenant(null)} className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-xs text-[var(--text-secondary)] cursor-pointer">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50">{submitting ? 'Saving…' : 'Save Changes'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lifecycle Confirmation Modal */}
      {statusConfirm && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4">
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">
              {statusConfirm.isRestore
                ? `Restore Archived Gym — ${statusConfirm.tenant.name}`
                : `${statusConfirm.nextStatus} Gym — ${statusConfirm.tenant.name}`}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {statusConfirm.nextStatus === 'ARCHIVED'
                ? 'Archiving disables all branches and portal access while preserving financial records, audit history, and gym data.'
                : statusConfirm.isRestore
                ? 'Restoring returns the gym to its pre-archive account status and re-enables active branches.'
                : 'This lifecycle change is recorded in the platform audit log.'}
            </p>
            {formError && <p className="text-xs text-rose-400">{formError}</p>}
            <form onSubmit={handleStatusConfirm} className="space-y-3 text-xs">
              <textarea
                required
                rows={3}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="Administrative reason (required for audit log)…"
                className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]"
              />
              {statusConfirm.nextStatus === 'ARCHIVED' && (
                <input
                  type="text"
                  required
                  value={archiveConfirmName}
                  onChange={(e) => setArchiveConfirmName(e.target.value)}
                  placeholder={`Type "${statusConfirm.tenant.name}" to confirm archival`}
                  className="w-full rounded-lg border border-amber-500/40 bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]"
                />
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setStatusConfirm(null)} className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-xs text-[var(--text-secondary)] cursor-pointer">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50">
                  {submitting ? 'Applying…' : 'Confirm'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
