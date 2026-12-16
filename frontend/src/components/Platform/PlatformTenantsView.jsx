import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Edit3,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import PlatformTenantDetail from './PlatformTenantDetail';
import platformService from '../../services/platformService';

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;
const formatDate = (val) =>
  val ? new Date(val).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

function StatusBadge({ status }) {
  const s = String(status || 'ACTIVE').toUpperCase();
  const cls =
    s === 'ACTIVE'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : s === 'SUSPENDED'
      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
      : 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30';
  const label = s === 'ACTIVE' ? 'Active' : s === 'SUSPENDED' ? 'Suspended' : 'Inactive';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${cls}`}>
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          s === 'ACTIVE' ? 'bg-emerald-400' : s === 'SUSPENDED' ? 'bg-rose-400' : 'bg-zinc-400'
        }`}
      />
      {label}
    </span>
  );
}

function TenantsSkeleton() {
  return (
    <div className="space-y-3 animate-pulse">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="h-16 rounded-xl border border-[#202027] bg-[#16161A]" />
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
  search,
  statusFilter,
  page,
  limit,
  selectedDetail,
  detailLoading,
  onSearchChange,
  onSearchSubmit,
  onClearSearch,
  onStatusChange,
  onPageChange,
  onLimitChange,
  onRefresh,
  onOpenDetail,
  onCloseDetail,
  onCreateTenant,
  onUpdateTenant,
  onUpdateStatus,
  onNotify,
  onSupportSessionChanged,
}) {
  const [viewMode, setViewMode] = useState('DIRECTORY'); // 'DIRECTORY' | 'ONBOARDING'
  const [showAddModal, setShowAddModal] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [editingTenant, setEditingTenant] = useState(null);
  const [statusConfirm, setStatusConfirm] = useState(null);
  const [statusReason, setStatusReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const [addForm, setAddForm] = useState({
    name: '',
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

  const [editForm, setEditForm] = useState({
    name: '',
    city: '',
    state: '',
    address: '',
    contactPhone: '',
    contactEmail: '',
    website: '',
  });

  const items = tenantsData?.items || [];
  const pagination = tenantsData?.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 };
  const hasFilters = Boolean(String(search || '').trim()) || (statusFilter && statusFilter !== 'ALL');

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

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    if (!addForm.name.trim()) {
      setFormError('Tenant / gym name is required.');
      return;
    }
    if (!addForm.saveAsDraft && (!addForm.ownerName.trim() || !addForm.ownerEmail.trim() || !addForm.ownerPhone.trim())) {
      setFormError('Owner name, email, and phone are required unless saving as onboarding draft.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      await onCreateTenant(addForm);
      setShowAddModal(false);
      setWizardStep(1);
      setAddForm({
        name: '',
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
    } catch (err) {
      setFormError(err.message || 'Failed to create tenant');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editForm.name.trim()) {
      setFormError('Tenant name cannot be empty.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      await onUpdateTenant(editingTenant._id, editForm);
      setEditingTenant(null);
    } catch (err) {
      setFormError(err.message || 'Failed to update tenant');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusConfirmSubmit = async (e) => {
    e.preventDefault();
    if (!statusReason.trim()) {
      setFormError('Please provide a reason for this status change.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      await onUpdateStatus(statusConfirm.tenant._id, statusConfirm.nextStatus, statusReason.trim());
      setStatusConfirm(null);
      setStatusReason('');
    } catch (err) {
      setFormError(err.message || 'Failed to update tenant status');
    } finally {
      setSubmitting(false);
    }
  };

  // ── DETAIL VIEW (/platform/tenants/:tenantId) ─────────────────────────────
  if (selectedDetail || detailLoading) {
    return (
      <>
        <PlatformTenantDetail
          selectedDetail={selectedDetail}
          detailLoading={detailLoading}
          plans={plans}
          onCloseDetail={onCloseDetail}
          onRefreshDetail={onOpenDetail}
          onOpenEditModal={openEditModal}
          onUpdateStatus={onUpdateStatus}
          onNotify={onNotify}
          onSupportSessionChanged={onSupportSessionChanged}
        />
        {editingTenant && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
            <form onSubmit={handleEditSubmit} className="w-full max-w-lg rounded-lg border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold uppercase text-white">Edit Tenant</h2>
                <button type="button" onClick={() => setEditingTenant(null)} className="text-[#9CA0A8] hover:text-white cursor-pointer"><X className="h-4 w-4" /></button>
              </div>
              {formError && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">{formError}</div>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input required placeholder="Tenant Name *" value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} className="sm:col-span-2 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white" />
                <input placeholder="City" value={editForm.city} onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))} className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white" />
                <input placeholder="State" value={editForm.state} onChange={(e) => setEditForm((f) => ({ ...f, state: e.target.value }))} className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white" />
                <input placeholder="Contact Phone" value={editForm.contactPhone} onChange={(e) => setEditForm((f) => ({ ...f, contactPhone: e.target.value }))} className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white" />
                <input type="email" placeholder="Contact Email" value={editForm.contactEmail} onChange={(e) => setEditForm((f) => ({ ...f, contactEmail: e.target.value }))} className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white" />
                <input placeholder="Address" value={editForm.address} onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))} className="sm:col-span-2 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingTenant(null)} className="rounded-xl border border-[#2A2A32] px-4 py-2 text-white cursor-pointer">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50">{submitting ? 'Saving...' : 'Save Changes'}</button>
              </div>
            </form>
          </div>
        )}
      </>
    );
  }

  // ── LIST & ONBOARDING VIEW (/platform/tenants) ────────────────────────────
  const onboardingTenants = onboardingData?.tenants || [];
  const pendingRegs = onboardingData?.pendingRegistrations || [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold uppercase tracking-wider text-white">Tenants &amp; Onboarding</h1>
          <p className="text-xs text-[#9CA0A8] mt-0.5">
            Manage gym organizations, owner provisioning, subscriptions, and onboarding pipeline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#2A2A32] bg-[#16161A] p-1 text-xs">
            <button type="button" onClick={() => setViewMode('DIRECTORY')} className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${viewMode === 'DIRECTORY' ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8] hover:text-white'}`}>
              Directory
            </button>
            <button type="button" onClick={() => setViewMode('ONBOARDING')} className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${viewMode === 'ONBOARDING' ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8] hover:text-white'}`}>
              Onboarding ({pendingRegs.filter((r) => r.provisioningStatus !== 'PROVISIONED').length})
            </button>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError('');
              setWizardStep(1);
              setShowAddModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Onboard Gym
          </button>
        </div>
      </div>

      {viewMode === 'ONBOARDING' ? (
        <div className="space-y-5 text-xs">
          {/* Self-Serve Pending / Failed Registrations */}
          <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase text-white">Self-Serve Registrations &amp; Provisioning ({pendingRegs.length})</h2>
            {pendingRegs.length === 0 ? (
              <p className="text-[#9CA0A8]">No pending or historical self-serve registrations.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                      <th className="py-2 pr-3">Ref / Gym</th>
                      <th className="py-2 pr-3">Owner</th>
                      <th className="py-2 pr-3">Plan / Env</th>
                      <th className="py-2 pr-3">Payment</th>
                      <th className="py-2 pr-3">Provisioning</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingRegs.map((reg) => (
                      <tr key={reg._id} className="border-b border-[#1E1E24]">
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-white">{reg.gym?.name || '—'}</div>
                          <div className="font-mono text-[11px] text-[#9CA0A8]">{reg.registrationRef}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="text-white">{reg.owner?.name}</div>
                          <div className="text-[#9CA0A8]">{reg.owner?.email}</div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono">{reg.planId?.name || '—'} ({reg.environment})</td>
                        <td className="py-2.5 pr-3 font-mono text-amber-300">{reg.payment?.status || 'PENDING'}</td>
                        <td className="py-2.5 pr-3">
                          <div className="font-mono text-white">{reg.provisioningStatus || reg.status || 'PENDING'}</div>
                          {(reg.failureReason || reg.payment?.failureReason || reg.provisioningError) && (
                            <div className="text-rose-400 text-[11px] max-w-xs truncate" title={reg.failureReason || reg.payment?.failureReason || reg.provisioningError}>
                              {reg.failureReason || reg.payment?.failureReason || reg.provisioningError}
                            </div>
                          )}
                          {(reg.lastAttemptAt || reg.updatedAt) && (
                            <div className="text-[10px] text-[#9CA0A8] font-mono">
                              Updated: {formatDate(reg.lastAttemptAt || reg.updatedAt)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 text-right space-x-1.5">
                          {reg.payment?.status === 'CAPTURED' &&
                            (reg.provisioningStatus || reg.status) !== 'COMPLETED' &&
                            (reg.provisioningStatus || reg.status) !== 'PROVISIONED' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await platformService.retryOnboardingProvisioning(reg._id);
                                  onNotify?.('success', `Provisioned ${reg.gym?.name || reg.registrationRef}.`);
                                  await onRefresh();
                                } catch (err) {
                                  onNotify?.('error', err.message || 'Retry failed');
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#D62E1F] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" /> Retry Provisioning
                            </button>
                          )}
                          {(reg.activatedTenantId || reg.provisionedTenantId) && (
                            <button
                              type="button"
                              onClick={() => onOpenDetail(reg.activatedTenantId || reg.provisionedTenantId)}
                              className="rounded-lg border border-[#2A2A32] px-2.5 py-1 text-[11px] text-white hover:border-[#F24B3D] cursor-pointer"
                            >
                              Open Gym
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Tenant Onboarding Progress */}
          <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase text-white">Tenant Setup &amp; Owner Activation ({onboardingTenants.length})</h2>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                    <th className="py-2 pr-3">Gym</th>
                    <th className="py-2 pr-3">Owner Status</th>
                    <th className="py-2 pr-3">Completion</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {onboardingTenants.map((ot) => (
                    <tr key={ot.tenantId} className="border-b border-[#1E1E24]">
                      <td className="py-2.5 pr-3">
                        <button type="button" onClick={() => onOpenDetail(ot.tenantId)} className="font-semibold text-white hover:text-[#F24B3D] cursor-pointer">
                          {ot.name}
                        </button>
                        <div className="text-[11px] text-[#9CA0A8]">{ot.ownerEmail}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{ot.ownerStatus}</td>
                      <td className="py-2.5 pr-3 font-mono">{ot.completionPercent}% {ot.stuck ? <span className="text-amber-300">(Stalled)</span> : <span className="text-emerald-400">(Ready)</span>}</td>
                      <td className="py-2.5 text-right space-x-2">
                        {ot.ownerStatus === 'PENDING_ACTIVATION' && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await platformService.resendTenantInvitation(ot.tenantId);
                                onNotify?.('success', 'Owner activation invitation resent.');
                              } catch (err) {
                                onNotify?.('error', err.message || 'Failed to resend invitation');
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-2.5 py-1 text-[11px] text-amber-300 cursor-pointer"
                          >
                            <Mail className="h-3 w-3" /> Resend Invite
                          </button>
                        )}
                        <button type="button" onClick={() => onOpenDetail(ot.tenantId)} className="rounded-lg border border-[#2A2A32] px-2.5 py-1 text-[11px] text-white cursor-pointer">
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>

      {/* Search & Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSearchSubmit();
        }}
        className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 rounded-lg border border-[#2A2A32] bg-[#16161A] p-3.5"
      >
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-3.5 w-3.5 text-[#9CA0A8] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search by tenant name, ID, location, phone, email..."
            className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] pl-8 pr-8 py-2 text-xs text-white"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={onClearSearch}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA0A8] hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => onStatusChange(e.target.value)}
          className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs text-white"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="SUSPENDED">Suspended</option>
        </select>

        <select
          aria-label="Rows per page"
          value={limit}
          onChange={(e) => onLimitChange(Number(e.target.value))}
          className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs text-white"
        >
          <option value={10}>10 / page</option>
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
        </select>

        <button
          type="submit"
          className="rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
        >
          Search
        </button>
      </form>

      {/* Loading State */}
      {loading && items.length === 0 && <TenantsSkeleton />}

      {/* Error State */}
      {!loading && error && items.length === 0 && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold uppercase text-rose-300">Unable to load tenants</h2>
            <p className="text-xs text-rose-200/80">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Empty Search vs Environment-Scoped vs Genuinely Zero Tenants */}
      {!loading && !error && items.length === 0 && (
        <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-8 text-center space-y-3">
          {hasFilters ? (
            <>
              <p className="text-sm font-bold text-white">No gyms found</p>
              <p className="text-xs text-[#9CA0A8]">Try adjusting your search query or status filter.</p>
              <button
                type="button"
                onClick={onClearSearch}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-4 py-2 text-xs font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
              >
                Clear search
              </button>
            </>
          ) : (tenantsData?.countsByEnvironment?.total || 0) > 0 ? (
            <>
              <p className="text-sm font-bold text-white">No gyms in this environment scope</p>
              <p className="text-xs text-[#9CA0A8]">
                {tenantsData.countsByEnvironment.live} Production gym(s) and {tenantsData.countsByEnvironment.sandbox} Sandbox gym(s) exist.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-bold text-white">No tenants have been created yet.</p>
              <p className="text-xs text-[#9CA0A8]">Create your first tenant organization to get started.</p>
              <button
                type="button"
                onClick={() => {
                  setFormError('');
                  setShowAddModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Create your first tenant
              </button>
            </>
          )}
        </div>
      )}

      {/* Tenant Table (Desktop) & Cards (Mobile) */}
      {items.length > 0 && (
        <>
          <div className="hidden md:block rounded-lg border border-[#2A2A32] bg-[#16161A] p-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                  <th className="py-2.5 pr-3">Tenant</th>
                  <th className="py-2.5 pr-3">Location &amp; Contact</th>
                  <th className="py-2.5 pr-3 text-right">Members</th>
                  <th className="py-2.5 pr-3 text-right">Memberships</th>
                  <th className="py-2.5 pr-3 text-right">Staff</th>
                  <th className="py-2.5 pr-3">Created</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((t) => (
                  <tr key={t._id} className="border-b border-[#1E1E24] hover:bg-[#1E1E24] transition-colors">
                    <td className="py-3 pr-3">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(t._id)}
                        className="text-left font-semibold text-white hover:text-[#F24B3D] cursor-pointer"
                      >
                        {t.name}
                      </button>
                      <div className="font-mono text-[11px] text-[#9CA0A8]">
                        {t.slug} {t.primaryBranch?._id ? `• ${t.primaryBranch._id.slice(-6)}` : ''}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="text-[#D0D0D0]">{t.city || t.primaryBranch?.city || '—'}</div>
                      <div className="text-[11px] text-[#9CA0A8]">
                        {t.contactEmail || t.owner?.email || t.contactPhone || '—'}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-right font-mono">{t.counts?.totalMembers ?? 0}</td>
                    <td className="py-3 pr-3 text-right font-mono">{t.counts?.activeMemberships ?? 0}</td>
                    <td className="py-3 pr-3 text-right font-mono">
                      {(t.counts?.employees ?? 0) + (t.counts?.trainers ?? 0)}
                    </td>
                    <td className="py-3 pr-3 text-[#9CA0A8]">{formatDate(t.createdAt)}</td>
                    <td className="py-3 pr-3">
                      <StatusBadge status={t.status} />
                    </td>
                    <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(t._id)}
                        className="rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-white hover:border-[#F24B3D] cursor-pointer"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(t)}
                        className="rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
                      >
                        Edit
                      </button>
                      {t.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setFormError('');
                            setStatusReason('');
                            setStatusConfirm({ tenant: t, nextStatus: 'INACTIVE' });
                          }}
                          className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-400 cursor-pointer"
                        >
                          Deactivate
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setFormError('');
                            setStatusReason('');
                            setStatusConfirm({ tenant: t, nextStatus: 'ACTIVE' });
                          }}
                          className="rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[11px] text-emerald-400 cursor-pointer"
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

          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {items.map((t) => (
              <div key={t._id} className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-white">{t.name}</div>
                    <div className="text-[11px] text-[#9CA0A8]">{t.city || t.primaryBranch?.city || '—'}</div>
                  </div>
                  <StatusBadge status={t.status} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] border-y border-[#202027] py-2">
                  <div>
                    <span className="text-[#9CA0A8] block">Members</span>
                    <span className="font-mono text-white">{t.counts?.totalMembers ?? 0}</span>
                  </div>
                  <div>
                    <span className="text-[#9CA0A8] block">Memberships</span>
                    <span className="font-mono text-white">{t.counts?.activeMemberships ?? 0}</span>
                  </div>
                  <div>
                    <span className="text-[#9CA0A8] block">Staff</span>
                    <span className="font-mono text-white">
                      {(t.counts?.employees ?? 0) + (t.counts?.trainers ?? 0)}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(t._id)}
                    className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(t)}
                    className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[11px] font-semibold text-[#D0D0D0] cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFormError('');
                      setStatusReason('');
                      setStatusConfirm({
                        tenant: t,
                        nextStatus: t.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                      });
                    }}
                    className="flex-1 rounded-lg border border-[#343434] py-1.5 text-[11px] font-semibold text-[#F24B3D] cursor-pointer"
                  >
                    {t.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#9CA0A8]">
            <div>
              Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => onPageChange(page + 1)}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
        </>
      )}

      {/* Multi-Step Gym Onboarding Wizard Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <form
            onSubmit={handleAddSubmit}
            className="w-full max-w-xl rounded-xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold uppercase text-white">Onboard New Gym ({wizardStep}/4)</h2>
                <p className="text-[11px] text-[#9CA0A8]">
                  {wizardStep === 1 && 'Step 1: Gym & Initial Branch Details'}
                  {wizardStep === 2 && 'Step 2: Gym Owner Account & Invitation'}
                  {wizardStep === 3 && 'Step 3: Subscription Plan & Trial'}
                  {wizardStep === 4 && 'Step 4: Review & Confirm Provisioning'}
                </p>
              </div>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-[#9CA0A8] hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">{formError}</div>}

            {wizardStep === 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input required placeholder="Tenant / Gym Name *" value={addForm.name} onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))} className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                <input placeholder="Primary Branch Name" value={addForm.branchName} onChange={(e) => setAddForm((f) => ({ ...f, branchName: e.target.value }))} className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                <input placeholder="City / Location" value={addForm.city} onChange={(e) => setAddForm((f) => ({ ...f, city: e.target.value }))} className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                <input placeholder="State" value={addForm.state} onChange={(e) => setAddForm((f) => ({ ...f, state: e.target.value }))} className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                <input placeholder="Gym Contact Phone" value={addForm.contactPhone} onChange={(e) => setAddForm((f) => ({ ...f, contactPhone: e.target.value }))} className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                <input type="email" placeholder="Gym Contact Email" value={addForm.contactEmail} onChange={(e) => setAddForm((f) => ({ ...f, contactEmail: e.target.value }))} className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                <input placeholder="Address" value={addForm.address} onChange={(e) => setAddForm((f) => ({ ...f, address: e.target.value }))} className="sm:col-span-2 rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
              </div>
            )}

            {wizardStep === 2 && (
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-[#C2C5CC] cursor-pointer">
                  <input type="checkbox" checked={addForm.saveAsDraft} onChange={(e) => setAddForm((f) => ({ ...f, saveAsDraft: e.target.checked }))} />
                  Save as onboarding draft without provisioning owner yet
                </label>
                {!addForm.saveAsDraft && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input required placeholder="Owner Full Name *" value={addForm.ownerName} onChange={(e) => setAddForm((f) => ({ ...f, ownerName: e.target.value }))} className="sm:col-span-2 rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                    <input required type="email" placeholder="Owner Email (Activation Link) *" value={addForm.ownerEmail} onChange={(e) => setAddForm((f) => ({ ...f, ownerEmail: e.target.value }))} className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                    <input required placeholder="Owner Phone *" value={addForm.ownerPhone} onChange={(e) => setAddForm((f) => ({ ...f, ownerPhone: e.target.value }))} className="rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                    <div className="sm:col-span-2 text-[11px] text-[#9CA0A8]">
                      A secure, single-use 72-hour activation link will be sent to the owner&apos;s email. No plaintext passwords are generated or logged.
                    </div>
                  </div>
                )}
              </div>
            )}

            {wizardStep === 3 && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[#9CA0A8] mb-1">Subscription Plan</label>
                    <select value={addForm.planId} onChange={(e) => setAddForm((f) => ({ ...f, planId: e.target.value }))} className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white">
                      <option value="">No plan assigned yet</option>
                      {plans.map((p) => (
                        <option key={p._id} value={p._id}>{p.name} (₹{p.pricing?.monthly ?? 0}/mo)</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#9CA0A8] mb-1">Trial Days</label>
                    <input type="number" min={0} max={90} value={addForm.trialDays} onChange={(e) => setAddForm((f) => ({ ...f, trialDays: Number(e.target.value) }))} className="w-full rounded-lg border border-[#2A2A32] bg-[#111114] px-3 py-2 text-white" />
                  </div>
                </div>
                {addForm.planId && (
                  <div className="rounded-lg border border-[#202027] bg-[#111114] p-3">
                    <div className="font-semibold text-white mb-1">Included Features</div>
                    <div className="flex flex-wrap gap-1.5">
                      {(plans.find((p) => p._id === addForm.planId)?.enabledFeatures || []).map((fk) => (
                        <span key={fk} className="rounded border border-[#2A2A32] px-2 py-0.5 font-mono text-[10px] text-emerald-300">{fk}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {wizardStep === 4 && (
              <div className="rounded-lg border border-[#202027] bg-[#111114] p-4 space-y-1.5 text-[#C2C5CC]">
                <div>Gym: <strong className="text-white">{addForm.name}</strong> ({addForm.branchName || `${addForm.name} Main`})</div>
                <div>Location: <strong className="text-white">{addForm.city || '—'}{addForm.state ? `, ${addForm.state}` : ''}</strong></div>
                <div>Owner: <strong className="text-white">{addForm.saveAsDraft ? 'Draft (No Owner Yet)' : `${addForm.ownerName} (${addForm.ownerEmail})`}</strong></div>
                <div>Plan: <strong className="text-white">{plans.find((p) => p._id === addForm.planId)?.name || 'Unassigned'}</strong> {addForm.planId && addForm.trialDays > 0 ? `(${addForm.trialDays}-day trial)` : ''}</div>
              </div>
            )}

            <div className="flex justify-between gap-2 pt-2">
              <button type="button" onClick={() => (wizardStep > 1 ? setWizardStep((s) => s - 1) : setShowAddModal(false))} className="rounded-lg border border-[#2A2A32] px-4 py-2 text-white cursor-pointer">
                {wizardStep > 1 ? 'Previous' : 'Cancel'}
              </button>
              {wizardStep < 4 ? (
                <button
                  type="button"
                  onClick={() => {
                    setFormError('');
                    if (wizardStep === 1 && !addForm.name.trim()) {
                      setFormError('Tenant / gym name is required.');
                      return;
                    }
                    if (wizardStep === 2 && !addForm.saveAsDraft && (!addForm.ownerName.trim() || !addForm.ownerEmail.trim() || !addForm.ownerPhone.trim())) {
                      setFormError('Owner name, email, and phone are required.');
                      return;
                    }
                    setWizardStep((s) => s + 1);
                  }}
                  className="rounded-lg bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer"
                >
                  Next
                </button>
              ) : (
                <button type="submit" disabled={submitting} className="rounded-lg bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50">
                  {submitting ? 'Provisioning...' : addForm.saveAsDraft ? 'Save Draft' : 'Create & Send Invite'}
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Edit Tenant Modal */}
      {editingTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handleEditSubmit}
            className="w-full max-w-lg rounded-lg border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold uppercase text-white">Edit Tenant</h2>
              <button type="button" onClick={() => setEditingTenant(null)} className="text-[#9CA0A8] hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">{formError}</div>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="Tenant Name *"
                value={editForm.name}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                className="sm:col-span-2 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="City"
                value={editForm.city}
                onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="State"
                value={editForm.state}
                onChange={(e) => setEditForm((f) => ({ ...f, state: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="Contact Phone"
                value={editForm.contactPhone}
                onChange={(e) => setEditForm((f) => ({ ...f, contactPhone: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                type="email"
                placeholder="Contact Email"
                value={editForm.contactEmail}
                onChange={(e) => setEditForm((f) => ({ ...f, contactEmail: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="Address"
                value={editForm.address}
                onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
                className="sm:col-span-2 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTenant(null)}
                className="rounded-xl border border-[#2A2A32] px-4 py-2 text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Status Confirmation Dialog */}
      {statusConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handleStatusConfirmSubmit}
            className="w-full max-w-md rounded-lg border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs"
          >
            <h2 className="text-base font-bold uppercase text-white">
              {statusConfirm.nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate'} {statusConfirm.tenant.name} tenant?
            </h2>
            <p className="text-[#9CA0A8]">
              {statusConfirm.nextStatus === 'ACTIVE'
                ? 'Reactivating this tenant restores portal and API access for its staff and members.'
                : 'Deactivating this tenant blocks portal access while preserving all historical members, memberships, payments, and attendance records.'}
            </p>
            {formError && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">{formError}</div>}

            <input
              required
              placeholder="Reason for status change *"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setStatusConfirm(null)}
                className="rounded-xl border border-[#2A2A32] px-4 py-2 text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
