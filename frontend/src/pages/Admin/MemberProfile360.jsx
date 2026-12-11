import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  CalendarCheck,
  CreditCard,
  Edit3,
  Fingerprint,
  LayoutDashboard,
  MessageCircle,
  MoreVertical,
  Phone,
  Receipt,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import authService from '../../services/auth.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import TrainerAvatar, { resolveMediaUrl } from '../../components/UI/TrainerAvatar.jsx';
import MemberAttendanceTab from '../../components/Admin/MemberProfile/MemberAttendanceTab.jsx';
import {
  MemberActivityTab,
  MemberBiometricsTab,
  MemberMembershipsTab,
  MemberPaymentsTab,
} from '../../components/Admin/MemberProfile/MemberBillingAndBioTabs.jsx';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const authHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
});

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
  { id: 'memberships', label: 'Memberships', icon: CreditCard },
  { id: 'payments', label: 'Payments & Billing', icon: Receipt },
  { id: 'biometrics', label: 'Biometrics', icon: Fingerprint },
  { id: 'activity', label: 'Activity History', icon: Activity },
];

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not Provided';

const valOrMissing = (v) => (v !== null && v !== undefined && String(v).trim() !== '' ? String(v) : 'Not Provided');

export default function MemberProfile360({ onNavigate }) {
  const { memberId } = useParams();
  const { branches } = useAdmin();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab');
  const activeTab = TABS.some((t) => t.id === tabParam) ? tabParam : 'overview';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [feedback, setFeedback] = useState('');

  const loadProfile = useCallback(async () => {
    if (!memberId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/clients/${memberId}/profile-360`, {
        headers: authHeaders(),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Unable to load member profile.');
      setData(json);
    } catch (err) {
      setError(err.message || 'Failed to load member profile.');
    } finally {
      setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    const close = () => setMoreOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const selectTab = (tabId) => {
    setSearchParams({ tab: tabId }, { replace: false });
  };

  const handleBack = () => {
    if (onNavigate) onNavigate('/admin/clients');
  };

  const openEditModal = () => {
    if (!data?.member) return;
    const m = data.member;
    setEditForm({
      name: m.name || '',
      email: m.email || '',
      phone: m.phone || '',
      gender: m.gender || '',
      age: m.age ?? '',
      address: m.address || '',
      emergencyContact: m.emergencyContact || '',
      fitnessGoal: m.fitnessGoal || '',
      experienceLevel: m.experienceLevel || '',
      notes: m.notes || '',
    });
    setEditOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setSavingEdit(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/clients/${data.member.id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(editForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Failed to update member.');
      setEditOpen(false);
      setFeedback('Member profile updated.');
      loadProfile();
    } catch (err) {
      setError(err.message || 'Failed to update member.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteMember = async () => {
    if (!data?.member) return;
    if (!window.confirm(`Move ${data.member.name} to Deleted Members? Historical records will be preserved.`)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/admin/clients/${data.member.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
        body: JSON.stringify({ reason: 'Deleted from member profile' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Unable to delete member.');
      handleBack();
    } catch (err) {
      setError(err.message || 'Failed to delete member.');
    }
  };

  const handleToggleAccountAccess = async () => {
    if (!data?.member) return;
    const nextStatus = data.member.accountAccessStatus === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    try {
      const res = await fetch(`${API_BASE_URL}/admin/clients/${data.member.id}/status`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Failed to update member access status.');
      setFeedback(`Member status updated to ${nextStatus.toLowerCase()}.`);
      loadProfile();
    } catch (err) {
      setError(err.message || 'Failed to update member status.');
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
        <div className="h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Members</span>
        </button>
        <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-[var(--danger)]">{error}</div>
      </div>
    );
  }

  const m = data.member;
  const s = data.summary || {};
  const sym = data.currencySymbol || '₹';
  const cleanPhone = String(m.phone || '').replace(/[^\d+]/g, '');
  const waDigits = String(m.phone || '').replace(/\D/g, '');

  const msStatusBadge = {
    ACTIVE: 'bg-emerald-500/10 text-[var(--success)] border-emerald-500/30',
    FROZEN: 'bg-sky-500/10 text-[var(--info)] border-sky-500/30',
    EXPIRED: 'bg-amber-500/10 text-[var(--warning)] border-amber-500/30',
    CANCELLED: 'bg-red-500/10 text-[var(--danger)] border-red-500/30',
    NO_MEMBERSHIP: 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]',
  }[s.membershipStatus] || 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]';

  return (
    <div className="space-y-5 min-w-0">
      {/* Top Breadcrumb */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Members</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-[var(--danger)]">{error}</div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-[var(--success)]">{feedback}</div>
      )}

      {/* Profile Header */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4">
            <TrainerAvatar
              src={resolveMediaUrl(m.profilePhoto)}
              name={m.name}
              size="xl"
              rounded="rounded-lg"
            />
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                  {m.name}
                </h1>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${msStatusBadge}`}>
                  {s.membershipStatus?.replace('_', ' ') || 'No Membership'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
                  Access: {m.accountAccessStatus || 'ACTIVE'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                <span>ID: <strong className="text-[var(--text-primary)]">{m.clientId || '—'}</strong></span>
                <span>Biometric PIN: <strong className="text-[var(--text-primary)]">{m.biometricUserId || 'Not assigned'}</strong></span>
                <span>Branch: <strong className="text-[var(--text-primary)]">{m.branch?.name || m.branch?.city || '—'}</strong></span>
                <span>Joined: <strong className="text-[var(--text-primary)]">{fmtDate(m.joiningDate)}</strong></span>
              </div>
            </div>
          </div>

          {/* Primary Actions + More Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openEditModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Profile</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('memberships')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Renew Membership</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('payments')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Billing</span>
            </button>

            {waDigits && (
              <a
                href={`https://wa.me/${waDigits}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-medium text-white"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>
            )}

            {cleanPhone && (
              <a
                href={`tel:${cleanPhone}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)]"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Call</span>
              </a>
            )}

            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                aria-label="More actions"
                onClick={() => setMoreOpen((o) => !o)}
                className="p-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
              {moreOpen && (
                <div className="absolute right-0 top-10 z-30 w-52 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] shadow-lg py-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      selectTab('biometrics');
                    }}
                    className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    Manage Biometric Access
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      handleToggleAccountAccess();
                    }}
                    className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {m.accountAccessStatus === 'SUSPENDED' ? 'Reactivate Access' : 'Suspend Access'}
                  </button>
                  <div className="my-1 border-t border-[var(--border-secondary)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      handleDeleteMember();
                    }}
                    className="w-full px-3 py-2 text-left text-[var(--danger)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Member</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-4 border-t border-[var(--border-secondary)] text-xs">
          <div>
            <span className="text-[var(--text-muted)] block">Current plan</span>
            <span className="font-semibold text-[var(--text-primary)]">{s.planName || 'No Membership'}</span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] block">Start / Expiry</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {s.startDate ? `${fmtDate(s.startDate)} – ${fmtDate(s.expiryDate)}` : '—'}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] block">Remaining days</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {s.membershipStatus === 'ACTIVE' ? `${s.remainingDays} day(s)` : '—'}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] block">Visits this month</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {s.visitsThisMonth ?? 0} {s.lastCheckIn ? `(Last: ${fmtDate(s.lastCheckIn)})` : ''}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] block">Verified payments / Dues</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {sym}{Number(s.totalVerifiedPayments ?? 0).toLocaleString('en-IN')} / {sym}{Number(s.outstandingDues ?? 0).toLocaleString('en-IN')}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] block">Biometric sync</span>
            <span className="font-semibold text-[var(--text-primary)]">{s.biometricSyncStatus || 'NOT_CONFIGURED'}</span>
          </div>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex items-center gap-1 border-b border-[var(--border-primary)] overflow-x-auto">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-secondary)]">
              Personal Information
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div><span className="text-[var(--text-muted)] block">Full name</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.name)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Phone</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.phone)}</span></div>
              <div className="col-span-2"><span className="text-[var(--text-muted)] block">Email</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.email)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Gender</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.gender)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Date of birth / Age</span><span className="font-medium text-[var(--text-primary)]">{m.dateOfBirth ? fmtDate(m.dateOfBirth) : m.age ? `${m.age} yrs` : 'Not Provided'}</span></div>
              <div className="col-span-2"><span className="text-[var(--text-muted)] block">Address</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.address)}</span></div>
              <div className="col-span-2"><span className="text-[var(--text-muted)] block">Emergency contact</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.emergencyContact)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Fitness goal</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.fitnessGoal)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Fitness level</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.experienceLevel)}</span></div>
            </div>
          </div>

          <div className="lg:col-span-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-secondary)]">
              Gym Information
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div><span className="text-[var(--text-muted)] block">Member ID</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.clientId)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Imported ID</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.legacyMemberId)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Joining date</span><span className="font-medium text-[var(--text-primary)]">{fmtDate(m.joiningDate)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Registration source</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.registrationSource)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Home branch</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.branch?.name || m.branch?.city)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Assigned trainer</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.trainer?.name)}</span></div>
              <div><span className="text-[var(--text-muted)] block">Membership</span><span className="font-medium text-[var(--text-primary)]">{s.planName || 'No Membership'}</span></div>
              <div><span className="text-[var(--text-muted)] block">Portal account</span><span className="font-medium text-[var(--text-primary)]">{valOrMissing(m.portalStatus)}</span></div>
            </div>
          </div>

          <div className="lg:col-span-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-secondary)]">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent Activity</h2>
              <button type="button" onClick={() => selectTab('activity')} className="text-[var(--accent-primary)] hover:underline cursor-pointer">
                View all
              </button>
            </div>
            {!(data.recentActivity?.length) ? (
              <p className="text-[var(--text-muted)]">No recent events recorded.</p>
            ) : (
              <div className="divide-y divide-[var(--border-secondary)]">
                {data.recentActivity.map((ev, i) => (
                  <div key={i} className="py-2 first:pt-0 last:pb-0">
                    <div className="font-medium text-[var(--text-primary)]">{ev.title}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {ev.timestamp ? new Date(ev.timestamp).toLocaleString('en-IN') : '—'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'attendance' && <MemberAttendanceTab memberId={m.id} branches={branches} />}

      {activeTab === 'memberships' && (
        <MemberMembershipsTab
          currentMembership={data.currentMembership}
          memberships={data.memberships}
          derivedStatus={s.membershipStatus}
          remainingDays={s.remainingDays}
          currencySymbol={sym}
          onNavigate={onNavigate}
        />
      )}

      {activeTab === 'payments' && <MemberPaymentsTab memberId={m.id} onNavigate={onNavigate} />}

      {activeTab === 'biometrics' && <MemberBiometricsTab memberId={m.id} onNavigate={onNavigate} />}

      {activeTab === 'activity' && <MemberActivityTab memberId={m.id} />}

      {/* Edit Profile Modal */}
      {editOpen && editForm && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
            <div className="px-5 py-4 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">Edit Member Profile</h3>
              <button type="button" onClick={() => setEditOpen(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Full name *</label>
                  <input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]" />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Phone</label>
                  <input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]" />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Email</label>
                  <input type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]" />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Gender</label>
                  <select value={editForm.gender} onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })} className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]">
                    <option value="">Not specified</option>
                    <option value="MALE">Male</option>
                    <option value="FEMALE">Female</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[var(--text-secondary)] mb-1">Address</label>
                  <input value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]" />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Emergency contact</label>
                  <input value={editForm.emergencyContact} onChange={(e) => setEditForm({ ...editForm, emergencyContact: e.target.value })} className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]" />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Fitness goal</label>
                  <input value={editForm.fitnessGoal} onChange={(e) => setEditForm({ ...editForm, fitnessGoal: e.target.value })} className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditOpen(false)} className="px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={savingEdit} className="px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white font-semibold cursor-pointer disabled:opacity-50">
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
