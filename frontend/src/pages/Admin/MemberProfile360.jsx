import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  ShieldAlert,
  Trash2,
  TrendingDown,
  TrendingUp,
  UserPlus,
  X,
} from 'lucide-react';
import authService from '../../services/auth.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import TrainerAvatar, { resolveMediaUrl } from '../../components/UI/TrainerAvatar.jsx';
import MembershipRenewalModal from '../../components/Admin/MembershipRenewalModal.jsx';
import MemberAttendanceTab from '../../components/Admin/MemberProfile/MemberAttendanceTab.jsx';
import {
  MemberActivityTab,
  MemberBiometricsTab,
  MemberMembershipsTab,
  MemberPaymentsTab,
} from '../../components/Admin/MemberProfile/MemberBillingAndBioTabs.jsx';
import {
  computeValidityProgress,
  fmtDate,
  fmtDateTime,
  fmtDays,
  fmtMoney,
  humanizeEnum,
  humanizeEventTitle,
  sanitizeApiError,
  statusBadgeClass,
  valOrDash,
} from '../../components/Admin/MemberProfile/memberProfileUtils.js';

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

function getActivityIcon(type) {
  const key = String(type || '').toUpperCase();
  if (key.includes('ATTENDANCE') || key.includes('CHECK_IN')) return CalendarCheck;
  if (key.includes('PAYMENT') || key.includes('REFUND')) return Receipt;
  if (key.includes('MEMBERSHIP')) return CreditCard;
  if (key.includes('BIOMETRIC') || key.includes('DEVICE')) return Fingerprint;
  return UserPlus;
}

function StatusPill({ status, label, className = '' }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${statusBadgeClass(
        status
      )} ${className}`}
    >
      {label || humanizeEnum(status, 'Unknown')}
    </span>
  );
}

function DetailRow({ label, value, mono = false, full = false }) {
  return (
    <div className={full ? 'col-span-2' : 'min-w-0'}>
      <dt className="text-[11px] font-medium text-[var(--text-muted)]">{label}</dt>
      <dd
        className={`mt-0.5 text-xs font-medium text-[var(--text-primary)] break-words ${
          mono ? 'font-mono' : ''
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading member profile">
      <div className="h-4 w-28 rounded bg-[var(--bg-card)] animate-pulse" />
      <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] overflow-hidden">
        <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-lg bg-[var(--bg-elevated)] animate-pulse shrink-0" />
            <div className="space-y-2">
              <div className="h-5 w-44 rounded bg-[var(--bg-elevated)] animate-pulse" />
              <div className="h-3.5 w-64 max-w-full rounded bg-[var(--bg-elevated)] animate-pulse" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-36 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
            <div className="h-8 w-24 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
            <div className="h-8 w-20 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] border-t border-[var(--border-secondary)]">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="p-3.5 space-y-2">
              <div className="h-3 w-24 rounded bg-[var(--bg-elevated)] animate-pulse" />
              <div className="h-4 w-32 rounded bg-[var(--bg-elevated)] animate-pulse" />
              <div className="h-3 w-40 rounded bg-[var(--bg-elevated)] animate-pulse" />
            </div>
          ))}
        </div>
      </div>
      <div className="h-10 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
        <div className="lg:col-span-4 h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
        <div className="lg:col-span-4 h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
      </div>
    </div>
  );
}

export default function MemberProfile360({ onNavigate }) {
  const { memberId } = useParams();
  const { branches, setMemberBreadcrumbName } = useAdmin();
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
  const [editError, setEditError] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [renewalOpen, setRenewalOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [billingRefreshKey, setBillingRefreshKey] = useState(0);
  const [togglingAccess, setTogglingAccess] = useState(false);

  const tabRefs = useRef([]);

  const loadProfile = useCallback(
    async (signal) => {
      if (!memberId) return;
      setLoading((prev) => (data ? prev : true));
      setError('');
      try {
        const res = await fetch(`${API_BASE_URL}/admin/clients/${memberId}/profile-360`, {
          headers: authHeaders(),
          signal,
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(sanitizeApiError(json.message, 'Unable to load member profile. Please try again.'));
        }
        if (!signal?.aborted) {
          setData(json);
          if (setMemberBreadcrumbName) {
            setMemberBreadcrumbName(json.member?.name || 'Member Profile');
          }
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setError(sanitizeApiError(err?.message, 'Unable to load member profile. Please try again.'));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [memberId, setMemberBreadcrumbName]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadProfile(controller.signal);
    return () => {
      controller.abort();
      if (setMemberBreadcrumbName) setMemberBreadcrumbName('');
    };
  }, [memberId, setMemberBreadcrumbName]);

  useEffect(() => {
    const close = () => setMoreOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (moreOpen) setMoreOpen(false);
        if (editOpen && !savingEdit) setEditOpen(false);
        if (deleteOpen && !deleting) setDeleteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen, editOpen, savingEdit, deleteOpen, deleting]);

  const selectTab = (tabId) => {
    setSearchParams({ tab: tabId }, { replace: false });
  };

  const handleTabKeyDown = (e, idx) => {
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      selectTab(TABS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const handleBack = () => {
    if (onNavigate) onNavigate('/admin/clients');
  };

  const openEditModal = () => {
    if (!data?.member) return;
    const m = data.member;
    setEditError('');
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
    if (savingEdit || !data?.member) return;
    if (!String(editForm.name || '').trim()) {
      setEditError('Full name is required.');
      return;
    }
    setSavingEdit(true);
    setEditError('');
    setFeedback('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/clients/${data.member.id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(editForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(sanitizeApiError(json.message, 'Failed to update member profile.'));
      }
      setEditOpen(false);
      setFeedback('Member profile updated successfully.');
      loadProfile();
    } catch (err) {
      setEditError(sanitizeApiError(err?.message, 'Failed to update member profile.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!data?.member || deleting) return;
    setDeleting(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/clients/${data.member.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
        body: JSON.stringify({ reason: 'Deleted from member profile' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(sanitizeApiError(json.message, 'Unable to delete member.'));
      }
      setDeleteOpen(false);
      handleBack();
    } catch (err) {
      setDeleteOpen(false);
      setError(sanitizeApiError(err?.message, 'Failed to delete member.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleAccountAccess = async () => {
    if (!data?.member || togglingAccess) return;
    const nextStatus = data.member.accountAccessStatus === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    setTogglingAccess(true);
    setError('');
    setFeedback('');
    try {
      const res = await fetch(`${API_BASE_URL}/admin/clients/${data.member.id}/status`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(sanitizeApiError(json.message, 'Failed to update member access status.'));
      }
      setFeedback(`Biometric/account access updated to ${humanizeEnum(nextStatus)}.`);
      loadProfile();
    } catch (err) {
      setError(sanitizeApiError(err?.message, 'Failed to update member access status.'));
    } finally {
      setTogglingAccess(false);
    }
  };

  if (loading && !data) {
    return <ProfileSkeleton />;
  }

  if (error && !data) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Members</span>
        </button>
        <div
          role="alert"
          className="p-4 rounded-lg bg-red-500/10 border border-red-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="text-sm text-[var(--danger)]">{error}</div>
          <button
            type="button"
            onClick={() => loadProfile()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  const m = data.member;
  const s = data.summary || {};
  const sym = data.currencySymbol || '₹';
  const cleanPhone = String(m.phone || '').replace(/[^\d+]/g, '');
  const waDigits = String(m.phone || '').replace(/\D/g, '');

  const isExpiringSoon = s.membershipStatus === 'ACTIVE' && Number(s.remainingDays ?? 99) <= 7;
  const membershipDisplayStatus = isExpiringSoon ? 'EXPIRING_SOON' : s.membershipStatus;
  const validityProgress = computeValidityProgress(s.startDate, s.expiryDate, s.membershipStatus);

  const monthDiff =
    typeof s.visitsThisMonth === 'number' && typeof s.visitsLastMonth === 'number'
      ? s.visitsThisMonth - s.visitsLastMonth
      : null;

  const paymentSummaryLabel = () => {
    if (s.paymentHistoryState === 'VERIFIED_PAYMENTS') {
      return fmtMoney(s.totalVerifiedPayments, sym);
    }
    if (s.paymentHistoryState === 'IMPORTED_ONLY') {
      return `${fmtMoney(s.importedPaymentsTotal, sym)} (Imported)`;
    }
    if (s.paymentHistoryState === 'UNAVAILABLE') {
      return 'Not recorded';
    }
    return 'No payments';
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Compact Breadcrumb */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Members</span>
        </button>
      </div>

      {/* Inline Feedback Banners */}
      {error && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 flex items-center justify-between gap-3 text-xs text-[var(--danger)]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            aria-label="Dismiss error"
            className="text-[var(--danger)] hover:opacity-80 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {feedback && (
        <div
          role="status"
          className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs text-[var(--success)]"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            aria-label="Dismiss message"
            className="text-[var(--success)] hover:opacity-80 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact CRM Identity Header + Integrated 4-Column Summary Strip */}
      <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          {/* Identity Block */}
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <TrainerAvatar
              src={resolveMediaUrl(m.profilePhoto)}
              name={m.name}
              size="lg"
              rounded="rounded-lg"
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight leading-tight truncate">
                  {m.name}
                </h1>
                <StatusPill
                  status={membershipDisplayStatus}
                  label={
                    isExpiringSoon
                      ? `Expiring (${fmtDays(s.remainingDays)})`
                      : humanizeEnum(s.membershipStatus, 'No membership')
                  }
                />
                <StatusPill
                  status={m.accountAccessStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE'}
                  label={`Access: ${humanizeEnum(m.accountAccessStatus, 'Active')}`}
                />
                <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-secondary)] whitespace-nowrap">
                  Portal: {humanizeEnum(m.portalStatus, 'Not created')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] sm:text-xs text-[var(--text-muted)]">
                <span>
                  ID{' '}
                  <strong className="font-mono font-semibold text-[var(--text-primary)]">
                    {m.clientId || '—'}
                  </strong>
                </span>
                <span className="text-[var(--border-primary)]" aria-hidden="true">·</span>
                <span>
                  PIN{' '}
                  <strong className="font-mono font-semibold text-[var(--text-primary)]">
                    {m.biometricUserId || 'Unassigned'}
                  </strong>
                </span>
                <span className="text-[var(--border-primary)]" aria-hidden="true">·</span>
                <span>
                  Branch{' '}
                  <strong className="font-medium text-[var(--text-primary)]">
                    {m.branch?.name || m.branch?.city || '—'}
                  </strong>
                </span>
                <span className="text-[var(--border-primary)]" aria-hidden="true">·</span>
                <span>
                  Joined{' '}
                  <strong className="font-medium text-[var(--text-primary)] tabular-nums">
                    {fmtDate(m.joiningDate)}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* Non-wrapping Single-Line Action Toolbar */}
          <div className="flex items-center gap-2 shrink-0 flex-nowrap">
            <button
              type="button"
              onClick={() => setRenewalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-card)]"
              style={{
                backgroundColor: 'var(--accent-solid)',
                color: 'var(--accent-foreground, #FFFFFF)',
              }}
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xs:inline">Renew Membership</span>
              <span className="xs:hidden">Renew</span>
            </button>

            <button
              type="button"
              onClick={openEditModal}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] whitespace-nowrap cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
            >
              <Edit3 className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Edit Profile</span>
              <span className="sm:hidden">Edit</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('payments')}
              className="hidden sm:inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] whitespace-nowrap cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>Billing</span>
            </button>

            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                aria-label="More actions"
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((o) => !o)}
                className="inline-flex items-center justify-center p-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
              {moreOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-9 z-40 w-52 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] shadow-lg py-1 text-xs"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      selectTab('payments');
                    }}
                    className="sm:hidden w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>Payments &amp; Billing</span>
                  </button>
                  {waDigits && (
                    <a
                      role="menuitem"
                      href={`https://wa.me/${waDigits}`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => setMoreOpen(false)}
                      className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-[var(--success)]" />
                      <span>Message on WhatsApp</span>
                    </a>
                  )}
                  {cleanPhone && (
                    <a
                      role="menuitem"
                      href={`tel:${cleanPhone}`}
                      onClick={() => setMoreOpen(false)}
                      className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2"
                    >
                      <Phone className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      <span>Call {m.phone}</span>
                    </a>
                  )}
                  {(waDigits || cleanPhone) && (
                    <div className="my-1 border-t border-[var(--border-secondary)]" />
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      selectTab('biometrics');
                    }}
                    className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                  >
                    <Fingerprint className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>Manage Biometric Access</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={togglingAccess}
                    onClick={() => {
                      setMoreOpen(false);
                      handleToggleAccountAccess();
                    }}
                    className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <ShieldAlert className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>
                      {m.accountAccessStatus === 'SUSPENDED' ? 'Reactivate Access' : 'Suspend Access'}
                    </span>
                  </button>
                  <div className="my-1 border-t border-[var(--border-secondary)]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      setDeleteOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left text-[var(--danger)] hover:bg-red-500/10 flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Member</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Hairline-Divided 4-Column Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-[var(--border-secondary)] border-t border-[var(--border-secondary)] bg-[var(--bg-elevated)]/40">
          {/* Current Membership */}
          <div className="px-4 py-3 min-w-0 space-y-1.5 sm:border-r lg:border-r-0 border-[var(--border-secondary)] sm:border-b lg:border-b-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                Membership
              </span>
              {s.membershipStatus === 'ACTIVE' && (
                <span
                  className={`text-[11px] font-medium tabular-nums ${
                    isExpiringSoon ? 'text-[var(--warning)]' : 'text-[var(--success)]'
                  }`}
                >
                  {fmtDays(s.remainingDays)} left
                </span>
              )}
            </div>
            <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {s.planName || 'No membership'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] tabular-nums truncate">
              {s.startDate ? `${fmtDate(s.startDate)} – ${fmtDate(s.expiryDate)}` : 'No validity period'}
            </div>
            {s.startDate && s.expiryDate && (
              <div
                className="h-1 w-full rounded-full bg-[var(--border-primary)] overflow-hidden"
                role="progressbar"
                aria-valuenow={validityProgress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Membership period elapsed"
              >
                <div
                  className={`h-full rounded-full transition-all ${
                    s.membershipStatus === 'EXPIRED' || s.membershipStatus === 'CANCELLED'
                      ? 'bg-[var(--danger)]'
                      : isExpiringSoon
                      ? 'bg-[var(--warning)]'
                      : s.membershipStatus === 'FROZEN'
                      ? 'bg-[var(--info)]'
                      : 'bg-[var(--success)]'
                  }`}
                  style={{ width: `${validityProgress}%` }}
                />
              </div>
            )}
          </div>

          {/* Attendance */}
          <div className="px-4 py-3 min-w-0 space-y-1 sm:border-b lg:border-b-0 border-[var(--border-secondary)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                Attendance
              </span>
              {monthDiff !== null && (s.visitsThisMonth > 0 || s.visitsLastMonth > 0) && (
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums ${
                    monthDiff >= 0 ? 'text-[var(--success)]' : 'text-[var(--warning)]'
                  }`}
                >
                  {monthDiff >= 0 ? (
                    <TrendingUp className="w-3 h-3" />
                  ) : (
                    <TrendingDown className="w-3 h-3" />
                  )}
                  {monthDiff >= 0 ? `+${monthDiff}` : monthDiff}
                </span>
              )}
            </div>
            <div className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
              {s.visitsThisMonth ?? 0} visits this month
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] tabular-nums truncate">
              Last month: {s.visitsLastMonth ?? 0} ·{' '}
              {s.lastCheckIn
                ? `Last: ${fmtDate(s.lastCheckIn)}`
                : 'No visits yet'}
            </div>
          </div>

          {/* Payments & Dues */}
          <div className="px-4 py-3 min-w-0 space-y-1 sm:border-r lg:border-r-0 border-[var(--border-secondary)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                Payments &amp; Dues
              </span>
              {Number(s.outstandingDues || 0) > 0 ? (
                <span className="text-[11px] font-semibold text-[var(--danger)] tabular-nums">
                  Due {fmtMoney(s.outstandingDues, sym)}
                </span>
              ) : Number(s.advanceCredit || 0) > 0 ? (
                <span className="text-[11px] font-semibold text-[var(--success)] tabular-nums">
                  Credit {fmtMoney(s.advanceCredit, sym)}
                </span>
              ) : (
                <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                  Due {fmtMoney(0, sym)}
                </span>
              )}
            </div>
            <div className="text-sm font-semibold text-[var(--text-primary)] tabular-nums truncate">
              Paid: {paymentSummaryLabel()}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] tabular-nums truncate">
              {s.lastPaymentDate
                ? `Last: ${fmtMoney(s.lastPaymentAmount, sym)} on ${fmtDate(s.lastPaymentDate)}`
                : s.paymentHistoryState === 'IMPORTED_ONLY'
                ? 'Imported payment on membership'
                : Number(s.pendingPaymentsTotal || 0) > 0
                ? `${fmtMoney(s.pendingPaymentsTotal, sym)} pending verification`
                : 'No verified payments'}
            </div>
          </div>

          {/* Biometric Status */}
          <div className="px-4 py-3 min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                Biometrics
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                PIN {m.biometricUserId || '—'}
              </span>
            </div>
            <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {humanizeEnum(s.biometricSyncStatus, 'Not configured')}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] truncate">
              Access: {humanizeEnum(m.accountAccessStatus, 'Active')} · Portal:{' '}
              {humanizeEnum(m.portalStatus, 'Not created')}
            </div>
          </div>
        </div>
      </section>

      {/* Accessible Tab Bar */}
      <div
        role="tablist"
        aria-label="Member profile sections"
        className="flex items-center gap-0.5 border-b border-[var(--border-primary)] overflow-x-auto"
      >
        {TABS.map((t, idx) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => selectTab(t.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2.5 text-xs border-b-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent-primary)] ${
                active
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                  : 'border-transparent text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      <div role="tabpanel" aria-label={TABS.find((t) => t.id === activeTab)?.label}>
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Personal Information */}
            <section className="lg:col-span-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Personal Information
                </h2>
                <button
                  type="button"
                  onClick={openEditModal}
                  className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <dl className="p-4 grid grid-cols-2 gap-x-4 gap-y-3">
                <DetailRow label="Full name" value={valOrDash(m.name)} />
                <DetailRow label="Phone" value={valOrDash(m.phone)} mono />
                <DetailRow label="Email" value={valOrDash(m.email)} full />
                <DetailRow label="Gender" value={humanizeEnum(m.gender, '—')} />
                <DetailRow
                  label="Date of birth / Age"
                  value={m.dateOfBirth ? fmtDate(m.dateOfBirth) : m.age ? `${m.age} yrs` : '—'}
                />
                <DetailRow label="Address" value={valOrDash(m.address)} full />
                <DetailRow label="Emergency contact" value={valOrDash(m.emergencyContact)} full />
                <DetailRow label="Fitness goal" value={valOrDash(m.fitnessGoal)} />
                <DetailRow label="Experience level" value={humanizeEnum(m.experienceLevel, '—')} />
                {m.notes && <DetailRow label="Notes" value={m.notes} full />}
              </dl>
            </section>

            {/* Gym Information */}
            <section className="lg:col-span-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--border-secondary)]">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Gym Information
                </h2>
              </div>
              <dl className="p-4 grid grid-cols-2 gap-x-4 gap-y-3">
                <DetailRow label="Member ID" value={valOrDash(m.clientId)} mono />
                <DetailRow label="Imported ID" value={valOrDash(m.legacyMemberId)} mono />
                <DetailRow label="Biometric PIN" value={valOrDash(m.biometricUserId)} mono />
                <DetailRow label="Assigned branch" value={valOrDash(m.branch?.name || m.branch?.city)} />
                <DetailRow label="Joining date" value={fmtDate(m.joiningDate)} />
                <DetailRow label="Registration source" value={humanizeEnum(m.registrationSource, '—')} />
                <DetailRow label="Assigned trainer" value={valOrDash(m.trainer?.name)} />
                <DetailRow label="Portal account" value={humanizeEnum(m.portalStatus, 'Not created')} />
                <DetailRow
                  label="Membership status"
                  value={<StatusPill status={membershipDisplayStatus} label={humanizeEnum(s.membershipStatus, 'No membership')} />}
                />
                <DetailRow
                  label="Access status"
                  value={<StatusPill status={m.accountAccessStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE'} label={humanizeEnum(m.accountAccessStatus, 'Active')} />}
                />
              </dl>
            </section>

            {/* Recent Activity Timeline */}
            <section className="lg:col-span-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Recent Activity
                </h2>
                <button
                  type="button"
                  onClick={() => selectTab('activity')}
                  className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer whitespace-nowrap"
                >
                  View all activity
                </button>
              </div>
              {!(data.recentActivity?.length) ? (
                <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                  No recent activity recorded for this member.
                </div>
              ) : (
                <ol className="divide-y divide-[var(--border-secondary)]">
                  {data.recentActivity.map((ev, i) => {
                    const EvIcon = getActivityIcon(ev.type);
                    return (
                      <li key={i} className="px-4 py-2.5 flex items-start gap-2.5 text-xs">
                        <div className="w-6 h-6 rounded bg-[var(--bg-elevated)] border border-[var(--border-secondary)] flex items-center justify-center text-[var(--text-muted)] shrink-0 mt-0.5">
                          <EvIcon className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[var(--text-primary)] leading-snug">
                            {humanizeEventTitle(ev.title, ev.type)}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                            {ev.timestamp ? fmtDateTime(ev.timestamp, data.timezone) : '—'}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        )}

        {activeTab === 'attendance' && (
          <MemberAttendanceTab memberId={m.id} branches={branches} />
        )}

        {activeTab === 'memberships' && (
          <MemberMembershipsTab
            currentMembership={data.currentMembership}
            memberships={data.memberships}
            derivedStatus={s.membershipStatus}
            remainingDays={s.remainingDays}
            currencySymbol={sym}
            onRenew={() => setRenewalOpen(true)}
            onNavigate={onNavigate}
          />
        )}

        {activeTab === 'payments' && (
          <MemberPaymentsTab
            memberId={m.id}
            onNavigate={onNavigate}
            refreshKey={billingRefreshKey}
          />
        )}

        {activeTab === 'biometrics' && (
          <MemberBiometricsTab
            memberId={m.id}
            onNavigate={onNavigate}
            onRefreshProfile={() => loadProfile()}
          />
        )}

        {activeTab === 'activity' && <MemberActivityTab memberId={m.id} />}
      </div>

      {/* Membership Renewal Modal */}
      <MembershipRenewalModal
        isOpen={renewalOpen}
        onClose={() => setRenewalOpen(false)}
        clientProfileId={m.profileId}
        userId={m.userId}
        membershipId={data.currentMembership?._id || null}
        onNavigate={onNavigate}
        onSuccess={() => {
          setFeedback('Membership updated successfully.');
          setBillingRefreshKey((k) => k + 1);
          loadProfile();
        }}
      />

      {/* Edit Profile Modal */}
      {editOpen && editForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-member-title"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !savingEdit && setEditOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] flex items-center justify-between shrink-0">
              <h3 id="edit-member-title" className="text-sm font-semibold text-[var(--text-primary)]">
                Edit Member Profile
              </h3>
              <button
                type="button"
                aria-label="Close dialog"
                disabled={savingEdit}
                onClick={() => setEditOpen(false)}
                className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-4 space-y-3 text-xs overflow-y-auto">
              {editError && (
                <div role="alert" className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[var(--danger)]">
                  {editError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-name" className="block font-medium text-[var(--text-secondary)] mb-1">
                    Full name *
                  </label>
                  <input
                    id="edit-name"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-phone" className="block font-medium text-[var(--text-secondary)] mb-1">
                    Phone
                  </label>
                  <input
                    id="edit-phone"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-email" className="block font-medium text-[var(--text-secondary)] mb-1">
                    Email
                  </label>
                  <input
                    id="edit-email"
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-gender" className="block font-medium text-[var(--text-secondary)] mb-1">
                    Gender
                  </label>
                  <select
                    id="edit-gender"
                    value={editForm.gender}
                    onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                  >
                    <option value="">Not specified</option>
                    <option value="MALE">Male</option>
                    <option value="FEMALE">Female</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="edit-address" className="block font-medium text-[var(--text-secondary)] mb-1">
                    Address
                  </label>
                  <input
                    id="edit-address"
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-emergency" className="block font-medium text-[var(--text-secondary)] mb-1">
                    Emergency contact
                  </label>
                  <input
                    id="edit-emergency"
                    value={editForm.emergencyContact}
                    onChange={(e) => setEditForm({ ...editForm, emergencyContact: e.target.value })}
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-goal" className="block font-medium text-[var(--text-secondary)] mb-1">
                    Fitness goal
                  </label>
                  <input
                    id="edit-goal"
                    value={editForm.fitnessGoal}
                    onChange={(e) => setEditForm({ ...editForm, fitnessGoal: e.target.value })}
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="edit-notes" className="block font-medium text-[var(--text-secondary)] mb-1">
                    Admin notes
                  </label>
                  <textarea
                    id="edit-notes"
                    rows={2}
                    value={editForm.notes}
                    onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-secondary)]">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditOpen(false)}
                  className="px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] font-medium cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--accent-solid)',
                    color: 'var(--accent-foreground, #FFFFFF)',
                  }}
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Member Confirmation Dialog */}
      {deleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-member-title"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !deleting && setDeleteOpen(false)}
        >
          <div
            className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--border-secondary)] flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-[var(--danger)]" />
              <h3 id="delete-member-title" className="text-sm font-semibold text-[var(--text-primary)]">
                Move Member to Deleted Members?
              </h3>
            </div>
            <div className="p-4 text-xs text-[var(--text-secondary)] space-y-2">
              <p>
                <strong className="text-[var(--text-primary)]">{m.name}</strong> will be moved to
                Deleted Members and lose active access.
              </p>
              <p className="text-[var(--text-muted)]">
                All historical payments, invoices, memberships, and attendance records will be preserved.
              </p>
            </div>
            <div className="px-4 py-3 bg-[var(--bg-elevated)] border-t border-[var(--border-secondary)] flex justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] font-medium cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete Member'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
