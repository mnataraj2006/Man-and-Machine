import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Building2,
  CalendarCheck,
  Cpu,
  CreditCard,
  Edit3,
  IndianRupee,
  Plus,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';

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
}) {
  const [showAddModal, setShowAddModal] = useState(false);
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
    setSubmitting(true);
    setFormError('');
    try {
      await onCreateTenant(addForm);
      setShowAddModal(false);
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
    const t = selectedDetail?.tenant;
    const people = selectedDetail?.people || {};
    const membershipSummary = selectedDetail?.membershipSummary || {};
    const attendanceSummary = selectedDetail?.attendanceSummary || {};
    const financeSummary = selectedDetail?.financeSummary || {};
    const branches = selectedDetail?.branches || [];
    const devices = selectedDetail?.devices || [];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCloseDetail}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Tenants
            </button>
            <div>
              <h1 className="text-xl font-bold uppercase text-white">
                {t?.name || 'Tenant Details'}
              </h1>
              <div className="text-[11px] font-mono text-[#9CA0A8]">
                ID: {t?._id || '—'} {branches[0]?._id ? `• Primary Branch: ${branches[0]._id}` : ''}
              </div>
            </div>
          </div>

          {t && (
            <div className="flex items-center gap-2">
              <StatusBadge status={t.status} />
              <button
                type="button"
                onClick={() => openEditModal(t)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-xs font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit
              </button>
              {t.status === 'ACTIVE' ? (
                <button
                  type="button"
                  onClick={() => {
                    setFormError('');
                    setStatusReason('');
                    setStatusConfirm({ tenant: t, nextStatus: 'INACTIVE' });
                  }}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 cursor-pointer"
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
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 cursor-pointer"
                >
                  Activate
                </button>
              )}
            </div>
          )}
        </div>

        {detailLoading && !t ? (
          <TenantsSkeleton />
        ) : (
          <>
            {/* Overview & People & Membership & Attendance & Finance */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[#9CA0A8] uppercase text-[11px]">
                  <span>Overview</span>
                  <Building2 className="h-4 w-4 text-[#F24B3D]" />
                </div>
                <div className="font-semibold text-white">{t?.city || '—'}{t?.state ? `, ${t.state}` : ''}</div>
                <div className="text-[#9CA0A8]">{t?.contactEmail || selectedDetail?.owner?.email || 'No email'}</div>
                <div className="text-[#9CA0A8]">{t?.contactPhone || selectedDetail?.owner?.phone || 'No phone'}</div>
                <div className="text-[11px] text-[#9CA0A8]">Created: {formatDate(t?.createdAt)}</div>
              </div>

              <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[#9CA0A8] uppercase text-[11px]">
                  <span>People</span>
                  <Users className="h-4 w-4 text-[#F24B3D]" />
                </div>
                <div className="text-lg font-bold font-mono text-white">
                  {people.totalMembers ?? 0} Members
                </div>
                <div className="text-[#9CA0A8]">{people.activeMembers ?? 0} Active Members</div>
                <div className="text-[#9CA0A8]">
                  {people.employees ?? 0} Employees • {people.trainers ?? 0} Trainers
                </div>
              </div>

              <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[#9CA0A8] uppercase text-[11px]">
                  <span>Memberships &amp; Finance</span>
                  <CreditCard className="h-4 w-4 text-emerald-400" />
                </div>
                <div className="text-lg font-bold font-mono text-emerald-400">
                  {membershipSummary.active ?? 0} Active
                </div>
                <div className="text-amber-400">{membershipSummary.expiringSoon ?? 0} Expiring (7d)</div>
                <div className="text-[#9CA0A8] flex items-center gap-1">
                  <IndianRupee className="h-3 w-3" /> Month Revenue: {formatCurrency(financeSummary.currentMonthRevenue)}
                </div>
              </div>

              <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[#9CA0A8] uppercase text-[11px]">
                  <span>Attendance &amp; Devices</span>
                  <CalendarCheck className="h-4 w-4 text-[#F24B3D]" />
                </div>
                <div className="text-lg font-bold font-mono text-white">
                  {attendanceSummary.todayCheckIns ?? 0} Today
                </div>
                <div className="text-[#9CA0A8]">Branches: {branches.length}</div>
                <div className="text-[#9CA0A8]">Biometric Devices: {devices.length}</div>
              </div>
            </div>

            {/* Branches & Devices */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                <h2 className="text-sm font-bold uppercase text-white">Connected Branches ({branches.length})</h2>
                {branches.length === 0 ? (
                  <p className="text-[#9CA0A8]">No branches configured for this tenant.</p>
                ) : (
                  <div className="space-y-2">
                    {branches.map((b) => (
                      <div key={b._id} className="rounded-xl border border-[#202027] bg-[#16161A] p-3 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-white">{b.name} ({b.code})</div>
                          <div className="text-[11px] text-[#9CA0A8]">{b.city} • ID: {b._id}</div>
                        </div>
                        <StatusBadge status={b.isActive === false ? 'INACTIVE' : 'ACTIVE'} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                <h2 className="text-sm font-bold uppercase text-white flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-[#F24B3D]" /> Biometric Devices ({devices.length})
                </h2>
                {devices.length === 0 ? (
                  <p className="text-[#9CA0A8]">No biometric devices linked to this tenant.</p>
                ) : (
                  <div className="space-y-2">
                    {devices.map((d) => (
                      <div key={d._id} className="rounded-xl border border-[#202027] bg-[#16161A] p-3 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-white">{d.deviceName} ({d.model})</div>
                          <div className="text-[11px] font-mono text-[#9CA0A8]">SN: {d.serialNumber}</div>
                        </div>
                        <span className="font-mono text-[11px] text-[#F24B3D]">{d.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Recent Renewals & Attendance */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                <h2 className="text-sm font-bold uppercase text-white">Recent Memberships / Renewals</h2>
                {(membershipSummary.recentRenewals || []).length === 0 ? (
                  <p className="text-[#9CA0A8]">No memberships recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {membershipSummary.recentRenewals.map((m) => (
                      <div key={m._id} className="rounded-xl border border-[#202027] bg-[#16161A] p-2.5 flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-white">{m.userId?.name || 'Member'}</span>
                          <span className="text-[#9CA0A8]"> • {m.planName}</span>
                        </div>
                        <span className="font-mono text-[11px] text-emerald-400">{m.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
                <h2 className="text-sm font-bold uppercase text-white flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#F24B3D]" /> Recent Attendance
                </h2>
                {(attendanceSummary.recentAttendance || []).length === 0 ? (
                  <p className="text-[#9CA0A8]">No recent attendance logs.</p>
                ) : (
                  <div className="space-y-2">
                    {attendanceSummary.recentAttendance.map((a) => (
                      <div key={a._id} className="rounded-xl border border-[#202027] bg-[#16161A] p-2.5 flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-white">{a.userId?.name || a.subjectType}</span>
                          <span className="text-[#9CA0A8]"> • {a.method}</span>
                        </div>
                        <span className="font-mono text-[11px] text-[#9CA0A8]">{formatDate(a.checkInTime)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  // ── LIST VIEW (/platform/tenants) ─────────────────────────────────────────
  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold uppercase tracking-wider text-white">Tenants</h1>
          <p className="text-xs text-[#9CA0A8] mt-0.5">
            Manage and monitor all branches and tenant organizations across the platform.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              setShowAddModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Add Tenant
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSearchSubmit();
        }}
        className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 rounded-2xl border border-[#2A2A32] bg-[#16161A] p-3.5"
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
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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

      {/* Empty Search vs Genuinely Zero Tenants */}
      {!loading && !error && items.length === 0 && (
        <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-8 text-center space-y-3">
          {hasFilters ? (
            <>
              <p className="text-sm font-bold text-white">No tenants found</p>
              <p className="text-xs text-[#9CA0A8]">Try adjusting your search query or status filter.</p>
              <button
                type="button"
                onClick={onClearSearch}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-4 py-2 text-xs font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
              >
                Clear search
              </button>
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
          <div className="hidden md:block rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 overflow-x-auto">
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
              <div key={t._id} className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 space-y-3 text-xs">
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

      {/* Add Tenant Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handleAddSubmit}
            className="w-full max-w-lg rounded-2xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold uppercase text-white">Add Tenant</h2>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-[#9CA0A8] hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">{formError}</div>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="Tenant / Gym Name *"
                value={addForm.name}
                onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="Primary Branch Name"
                value={addForm.branchName}
                onChange={(e) => setAddForm((f) => ({ ...f, branchName: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="City / Location"
                value={addForm.city}
                onChange={(e) => setAddForm((f) => ({ ...f, city: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="State"
                value={addForm.state}
                onChange={(e) => setAddForm((f) => ({ ...f, state: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="Contact Phone"
                value={addForm.contactPhone}
                onChange={(e) => setAddForm((f) => ({ ...f, contactPhone: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                type="email"
                placeholder="Contact Email"
                value={addForm.contactEmail}
                onChange={(e) => setAddForm((f) => ({ ...f, contactEmail: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="Address"
                value={addForm.address}
                onChange={(e) => setAddForm((f) => ({ ...f, address: e.target.value }))}
                className="sm:col-span-2 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <input
                placeholder="Opening Hours"
                value={addForm.openingHours}
                onChange={(e) => setAddForm((f) => ({ ...f, openingHours: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              />
              <select
                value={addForm.status}
                onChange={(e) => setAddForm((f) => ({ ...f, status: e.target.value }))}
                className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-xl border border-[#2A2A32] px-4 py-2 text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Creating...' : 'Create Tenant'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Tenant Modal */}
      {editingTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handleEditSubmit}
            className="w-full max-w-lg rounded-2xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs"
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
            className="w-full max-w-md rounded-2xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs"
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
