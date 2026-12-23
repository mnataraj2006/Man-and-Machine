import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Building2,
  CalendarCheck,
  Cpu,
  CreditCard,
  Edit3,
  Eye,
  IndianRupee,
  LifeBuoy,
  Mail,
  ShieldCheck,
  Users,
} from 'lucide-react';
import saasBillingService from '../../services/saasBillingService';
import platformService from '../../services/platformService';
import {
  OwnershipTransferPanel,
  CustomerOffboardingPanel,
  TenantDataExportPanel,
} from './PlatformPhase2Panels.jsx';
import { TenantStorageLifecyclePanel } from './PlatformPhase4Panels.jsx';

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;
const formatDate = (val) =>
  val ? new Date(val).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const LIFECYCLE_IMPACTS = {
  ACTIVE: 'Restores portal and API access for gym staff, trainers, and members.',
  SUSPENDED: 'Immediately blocks portal and API access (except billing settlement) while preserving all gym data.',
  INACTIVE: 'Deactivates tenant portal access while preserving historical records.',
  ARCHIVED: 'Archives the tenant and disables all branches. Historical audit and billing records remain preserved.',
};

function StatusBadge({ status }) {
  const s = String(status || 'ACTIVE').toUpperCase();
  const cls =
    s === 'ACTIVE' || s === 'TRIALING'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : s === 'SUSPENDED' || s === 'PAST_DUE' || s === 'EXPIRED'
      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
      : 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30';

  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${cls}`}>
      {s.replace(/_/g, ' ')}
    </span>
  );
}

export default function PlatformTenantDetail({
  selectedDetail,
  detailLoading,
  initialTab = 'OVERVIEW',
  plans = [],
  onCloseDetail,
  onRefreshDetail,
  onOpenEditModal,
  onUpdateStatus,
  onRestoreTenant,
  onCompleteOnboarding,
  onSelectSection,
  onNotify,
  onSupportSessionChanged,
}) {
  const [activeTab, setActiveTab] = useState(initialTab || 'OVERVIEW');
  const [auditSearch, setAuditSearch] = useState('');
  const [statusModal, setStatusModal] = useState(null);
  const [statusReason, setStatusReason] = useState('');
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  // Subscription action modals
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignForm, setAssignForm] = useState({
    planId: '',
    billingInterval: 'MONTHLY',
    status: 'ACTIVE',
    discountPercent: 0,
    reason: '',
  });
  const [trialModalOpen, setTrialModalOpen] = useState(false);
  const [trialForm, setTrialForm] = useState({ extraDays: 7, reason: '' });
  const [subStatusModal, setSubStatusModal] = useState(null); // { action: 'SUSPEND' | 'REACTIVATE' }
  const [subReason, setSubReason] = useState('');

  // Support access modal
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [supportForm, setSupportForm] = useState({ reason: '', ticketId: '', durationMinutes: 30 });

  const t = selectedDetail?.tenant;
  const owner = selectedDetail?.owner;
  const users = selectedDetail?.users || [];
  const branches = selectedDetail?.branches || [];
  const devices = selectedDetail?.devices || [];
  const bridges = selectedDetail?.bridges || [];
  const sub = selectedDetail?.subscription;
  const entitlements = selectedDetail?.entitlements || {};
  const usage = selectedDetail?.usage || {};
  const people = selectedDetail?.people || {};
  const membershipSummary = selectedDetail?.membershipSummary || {};
  const attendanceSummary = selectedDetail?.attendanceSummary || {};
  const financeSummary = selectedDetail?.financeSummary || {};
  const supportHistory = selectedDetail?.supportHistory || [];
  const auditHistory = selectedDetail?.auditHistory || [];
  const migrationHistory = selectedDetail?.migrationHistory || [];

  const proposedPlan = useMemo(
    () => plans.find((p) => p._id === assignForm.planId) || null,
    [plans, assignForm.planId]
  );

  const planDiff = useMemo(() => {
    if (!proposedPlan) return { gained: [], lost: [] };
    const currentSet = new Set(entitlements?.features || []);
    const nextSet = new Set(proposedPlan.enabledFeatures || []);
    return {
      gained: Array.from(nextSet).filter((f) => !currentSet.has(f)),
      lost: Array.from(currentSet).filter((f) => !nextSet.has(f)),
    };
  }, [proposedPlan, entitlements?.features]);

  const handleLifecycleConfirm = async (e) => {
    e.preventDefault();
    if (!statusModal || !statusReason.trim() || busy) return;
    setBusy(true);
    try {
      await onUpdateStatus(t._id, statusModal.nextStatus, statusReason.trim());
      setStatusModal(null);
      setStatusReason('');
      await onRefreshDetail?.(t._id);
    } catch (err) {
      onNotify?.('error', err.message || 'Failed to update tenant status.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendInvitation = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await platformService.resendTenantInvitation(t._id);
      onNotify?.(
        res.invitation?.invitationSent ? 'success' : 'info',
        res.invitation?.invitationSent
          ? 'Owner activation invitation resent.'
          : `Invitation token refreshed (SMTP not configured: ${res.invitation?.invitationError || 'check email settings'}).`
      );
      await onRefreshDetail?.(t._id);
    } catch (err) {
      onNotify?.('error', err.message || 'Failed to resend invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignPlan = async (e) => {
    e.preventDefault();
    if (!assignForm.planId || !assignForm.reason.trim() || busy) return;
    setBusy(true);
    try {
      await saasBillingService.assignPlan(t._id, {
        ...assignForm,
        discountPercent: Number(assignForm.discountPercent) || 0,
      });
      onNotify?.('success', 'Subscription plan assigned successfully.');
      setAssignModalOpen(false);
      await onRefreshDetail?.(t._id);
    } catch (err) {
      onNotify?.('error', err.message || 'Failed to assign plan.');
    } finally {
      setBusy(false);
    }
  };

  const handleExtendTrial = async (e) => {
    e.preventDefault();
    if (!sub?._id || !trialForm.reason.trim() || busy) return;
    setBusy(true);
    try {
      await saasBillingService.extendTrial(sub._id, {
        extraDays: Number(trialForm.extraDays) || 7,
        reason: trialForm.reason.trim(),
      });
      onNotify?.('success', `Trial extended by ${trialForm.extraDays} days.`);
      setTrialModalOpen(false);
      await onRefreshDetail?.(t._id);
    } catch (err) {
      onNotify?.('error', err.message || 'Failed to extend trial.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubStatusChange = async (e) => {
    e.preventDefault();
    if (!sub?._id || !subReason.trim() || busy) return;
    setBusy(true);
    try {
      if (subStatusModal.action === 'SUSPEND') {
        await saasBillingService.suspendSubscription(sub._id, { reason: subReason.trim() });
        onNotify?.('success', 'Subscription suspended.');
      } else {
        await saasBillingService.reactivateSubscription(sub._id, { reason: subReason.trim() });
        onNotify?.('success', 'Subscription reactivated.');
      }
      setSubStatusModal(null);
      setSubReason('');
      await onRefreshDetail?.(t._id);
    } catch (err) {
      onNotify?.('error', err.message || 'Failed to update subscription status.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartSupportAccess = async (e) => {
    e.preventDefault();
    if (!supportForm.reason.trim() || busy) return;
    setBusy(true);
    try {
      await platformService.startSupportAccess({
        tenantId: t._id,
        reason: supportForm.reason.trim(),
        ticketId: supportForm.ticketId || null,
        durationMinutes: Number(supportForm.durationMinutes) || 30,
      });
      onNotify?.('success', `Read-only support session started for ${t.name}.`);
      setSupportModalOpen(false);
      setSupportForm({ reason: '', ticketId: '', durationMinutes: 30 });
      await onSupportSessionChanged?.();
      await onRefreshDetail?.(t._id);
    } catch (err) {
      onNotify?.('error', err.message || 'Failed to start support session.');
    } finally {
      setBusy(false);
    }
  };

  if (detailLoading && !t) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-16 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-card)]" />
        <div className="h-64 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-card)]" />
      </div>
    );
  }

  if (!t) return null;

  const navGroups = [
    {
      label: 'Customer',
      items: [
        { id: 'OVERVIEW', label: 'Overview' },
        { id: 'OWNER', label: 'Owner & Access' },
        { id: 'SUBSCRIPTION', label: 'Subscription & Billing' },
        { id: 'BRANCHES', label: `Branches (${branches.length})` },
      ],
    },
    {
      label: 'Operations',
      items: [
        { id: 'DEVICES', label: `Biometric Devices (${devices.length})` },
        { id: 'CONNECT', label: `GymOS Connect (${bridges.length})` },
        { id: 'MIGRATIONS', label: `Migrations (${migrationHistory.length})` },
        { id: 'FEATURES', label: 'Features & Limits' },
        { id: 'SUPPORT', label: `Support (${supportHistory.length})` },
      ],
    },
    {
      label: 'Governance',
      items: [
        { id: 'DATA', label: 'Data & Storage' },
        { id: 'LIFECYCLE', label: 'Account Lifecycle' },
        { id: 'AUDIT', label: 'Activity & Audit' },
      ],
    },
  ];
  const allNavItems = navGroups.flatMap((g) => g.items);

  return (
    <div className="space-y-6 text-[13px]">
      {/* Organization Profile Header (clean: Support Access + Edit only; lifecycle actions moved to Account Lifecycle) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[var(--border-primary)]">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={onCloseDetail}
            className="h-8 mt-0.5 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back
          </button>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[var(--text-primary)] leading-tight truncate">
                {t.name}
              </h1>
              <StatusBadge status={t.status} />
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
                <span className={`h-1.5 w-1.5 rounded-full ${t.isTestTenant ? 'bg-amber-500' : 'bg-emerald-500'}`} aria-hidden="true" />
                {t.isTestTenant ? 'Sandbox' : 'Production'}
              </span>
            </div>
            <div className="text-[12px] text-[var(--text-muted)] tabular-nums truncate">
              {t.slug} · ID {String(t._id).slice(-8)} · Registered {formatDate(t.createdAt)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSupportModalOpen(true)}
            className="h-8 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
          >
            <Eye className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" /> Support access
          </button>
          <button
            type="button"
            onClick={() => onOpenEditModal(t)}
            className="h-8 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
          >
            <Edit3 className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" /> Edit
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('LIFECYCLE')}
            className="h-8 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          >
            Manage lifecycle
          </button>
        </div>
      </div>

      {/* Responsive Mobile/Tablet Horizontal Navigation */}
      <div className="lg:hidden flex items-center gap-4 overflow-x-auto border-b border-[var(--border-secondary)] text-[12px]" role="tablist" aria-label="Gym detail sections">
        {allNavItems.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`pb-2 -mb-px border-b-2 font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                active ? 'border-[#D62E1F] text-[var(--text-primary)]' : 'border-transparent text-[var(--text-muted)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Main Workspace Grid: Vertical Grouped Nav (Desktop) + Active Section Content */}
      <div className="flex flex-col lg:flex-row gap-6 lg:gap-8 items-start">
        <nav className="hidden lg:block w-[200px] shrink-0 sticky top-[68px] space-y-5" aria-label="Gym workspace sections">
          {navGroups.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-2 text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`relative w-full text-left px-2.5 py-1.5 rounded-md text-[13px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[#D62E1F]" aria-hidden="true" />
                      )}
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="flex-1 min-w-0 w-full space-y-6">
      {/* OVERVIEW TAB — open read-only customer summary */}
      {activeTab === 'OVERVIEW' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-6 border-b border-[var(--border-secondary)]">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Owner &amp; organization</h2>
                <button type="button" onClick={() => setActiveTab('OWNER')} className="text-[12px] text-[var(--accent-primary)] hover:underline cursor-pointer">
                  Manage access →
                </button>
              </div>
              <dl className="divide-y divide-[var(--border-secondary)] text-[13px]">
                <div className="py-1.5 flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Primary owner</dt><dd className="text-[var(--text-primary)] font-medium">{owner?.name || 'Not provisioned'}</dd></div>
                <div className="py-1.5 flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Email</dt><dd className="text-[var(--text-secondary)] truncate">{owner?.email || t.contactEmail || '—'}</dd></div>
                <div className="py-1.5 flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Phone</dt><dd className="text-[var(--text-secondary)] tabular-nums">{owner?.phone || t.contactPhone || '—'}</dd></div>
                <div className="py-1.5 flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Location</dt><dd className="text-[var(--text-secondary)]">{t.city || '—'}{t.state ? `, ${t.state}` : ''}</dd></div>
              </dl>
              {owner?.status === 'PENDING_ACTIVATION' && (
                <div className="pt-1 flex items-center gap-3">
                  <span className="text-[12px] text-amber-700 dark:text-amber-400">Activation pending</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleResendInvitation}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                  >
                    <Mail className="h-3 w-3" /> Resend invitation
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Subscription &amp; billing</h2>
                <button type="button" onClick={() => setActiveTab('SUBSCRIPTION')} className="text-[12px] text-[var(--accent-primary)] hover:underline cursor-pointer">
                  Manage plan →
                </button>
              </div>
              <dl className="divide-y divide-[var(--border-secondary)] text-[13px]">
                <div className="py-1.5 flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Current plan</dt><dd className="text-[var(--text-primary)] font-medium">{sub?.planId?.name || 'No plan assigned'}</dd></div>
                <div className="py-1.5 flex justify-between gap-3 items-center"><dt className="text-[var(--text-muted)]">Subscription status</dt><dd><StatusBadge status={sub?.status || entitlements?.status || 'NONE'} /></dd></div>
                <div className="py-1.5 flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Billing interval</dt><dd className="text-[var(--text-secondary)]">{sub?.billingInterval || '—'}</dd></div>
                <div className="py-1.5 flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Renewal / expiry</dt><dd className="text-[var(--text-secondary)] tabular-nums">{formatDate(sub?.currentPeriodEnd || sub?.trialEndDate)}</dd></div>
              </dl>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-4 pb-6 border-b border-[var(--border-secondary)]">
            {[
              { label: 'Total members', value: people.totalMembers ?? 0, sub: `${people.activeMembers ?? 0} active` },
              { label: 'Active memberships', value: membershipSummary.active ?? 0, sub: 'Valid plans' },
              { label: 'Employees / trainers', value: `${people.employees ?? 0} / ${people.trainers ?? 0}`, sub: 'Staff accounts' },
              { label: 'Branches', value: branches.length, sub: 'Registered' },
              { label: "Today's attendance", value: attendanceSummary.todayCheckIns ?? 0, sub: 'Check-ins' },
              { label: 'Gym collections (mo)', value: formatCurrency(financeSummary.currentMonthRevenue), sub: t.isTestTenant ? 'Simulated' : 'Member payments' },
            ].map((s) => (
              <div key={s.label}>
                <div className="text-[11px] text-[var(--text-muted)]">{s.label}</div>
                <div className="text-[20px] font-semibold text-[var(--text-primary)] tabular-nums mt-0.5 leading-tight">{s.value}</div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{s.sub}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Fleet &amp; connectivity</h2>
                <button type="button" onClick={() => setActiveTab('DEVICES')} className="text-[12px] text-[var(--accent-primary)] hover:underline cursor-pointer">
                  View devices →
                </button>
              </div>
              <p className="text-[13px] text-[var(--text-secondary)] tabular-nums">
                {devices.length} biometric device(s) registered · {bridges.length} GymOS Connect bridge(s) registered.
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Recent activity</h2>
                <button type="button" onClick={() => setActiveTab('AUDIT')} className="text-[12px] text-[var(--accent-primary)] hover:underline cursor-pointer">
                  View audit log →
                </button>
              </div>
              {auditHistory.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)]">No audit events recorded yet.</p>
              ) : (
                <div className="divide-y divide-[var(--border-secondary)] text-[12px]">
                  {auditHistory.slice(0, 3).map((log) => (
                    <div key={log._id} className="py-1.5 flex justify-between gap-2">
                      <span className="text-[var(--text-primary)] font-medium truncate">{log.action}</span>
                      <span className="text-[var(--text-muted)] tabular-nums shrink-0">{formatDate(log.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBSCRIPTION TAB */}
      {activeTab === 'SUBSCRIPTION' && (
        <div className="space-y-4">
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Current SaaS Subscription</div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-bold text-[var(--text-primary)]">{sub?.planId?.name || 'No Plan Assigned'}</span>
                {sub?.planVersion && <span className="font-mono text-[var(--text-muted)]">v{sub.planVersion}</span>}
                <StatusBadge status={sub?.status || entitlements?.status || 'UNASSIGNED'} />
              </div>
              <div className="text-[var(--text-secondary)]">
                Interval: <strong className="text-[var(--text-primary)]">{sub?.billingInterval || '—'}</strong> •
                Agreed Price: <strong className="text-[var(--text-primary)]">{formatCurrency(sub?.planSnapshot?.agreedPrice)}</strong> •
                Renewal: <strong className="text-[var(--text-primary)]">{formatDate(sub?.currentPeriodEnd)}</strong>
                {sub?.trialEndDate && <> • Trial Ends: <strong className="text-amber-300">{formatDate(sub.trialEndDate)}</strong></>}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setAssignForm({
                    planId: sub?.planId?._id || plans[0]?._id || '',
                    billingInterval: sub?.billingInterval || 'MONTHLY',
                    status: 'ACTIVE',
                    discountPercent: sub?.discountPercent || 0,
                    reason: '',
                  });
                  setAssignModalOpen(true);
                }}
                className="rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-3.5 py-2 font-semibold text-white cursor-pointer"
              >
                {sub ? 'Change / Assign Plan' : 'Assign Plan'}
              </button>
              {sub && (
                <>
                  <button
                    type="button"
                    onClick={() => { setTrialForm({ extraDays: 7, reason: '' }); setTrialModalOpen(true); }}
                    className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 font-semibold text-[var(--text-primary)] hover:border-[#F24B3D] cursor-pointer"
                  >
                    Extend Trial
                  </button>
                  {sub.status !== 'SUSPENDED' ? (
                    <button
                      type="button"
                      onClick={() => { setSubReason(''); setSubStatusModal({ action: 'SUSPEND' }); }}
                      className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 font-semibold text-rose-300 cursor-pointer"
                    >
                      Suspend Subscription
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setSubReason(''); setSubStatusModal({ action: 'REACTIVATE' }); }}
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 font-semibold text-emerald-300 cursor-pointer"
                    >
                      Reactivate Subscription
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Usage vs Limits */}
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Usage &amp; Plan Limits</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                ['Branches', usage.branches ?? 0, entitlements?.limits?.maxBranches],
                ['Active Members', usage.activeMembers ?? 0, entitlements?.limits?.maxActiveClients],
                ['Employees', usage.employees ?? 0, entitlements?.limits?.maxEmployees],
                ['Biometric Devices', usage.biometricDevices ?? 0, entitlements?.limits?.maxBiometricDevices],
              ].map(([lbl, cur, max]) => (
                <div key={lbl} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
                  <div className="text-[var(--text-muted)]">{lbl}</div>
                  <div className="font-mono font-bold text-[var(--text-primary)] mt-1">
                    {cur} / {max === undefined || max === null || Number(max) < 0 ? 'Unlimited' : max}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Subscription History */}
          {Array.isArray(sub?.auditLogs) && sub.auditLogs.length > 0 && (
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-2">
              <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Subscription History</h3>
              <div className="divide-y divide-[var(--border-secondary)] max-h-56 overflow-y-auto">
                {[...sub.auditLogs].reverse().map((log, i) => (
                  <div key={log._id || i} className="py-2 flex justify-between gap-2">
                    <div>
                      <span className="font-mono text-[#F24B3D]">{log.action}</span>
                      {log.reason && <span className="text-[var(--text-secondary)] ml-2">— {log.reason}</span>}
                    </div>
                    <span className="font-mono text-[var(--text-muted)]">{formatDate(log.createdAt || log.timestamp)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* FEATURES TAB */}
      {activeTab === 'FEATURES' && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">
              Effective Enabled Features ({(entitlements?.features || []).length})
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {(entitlements?.features || []).map((fk) => (
              <span key={fk} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 font-mono text-[11px] text-emerald-300">
                {fk}
              </span>
            ))}
          </div>
          {Array.isArray(sub?.tenantOverrides?.featureOverrides) && sub.tenantOverrides.featureOverrides.length > 0 && (
            <div className="pt-3 border-t border-[var(--border-secondary)] space-y-2">
              <div className="font-bold text-[var(--text-primary)] uppercase text-[11px]">Active Gym Overrides</div>
              {sub.tenantOverrides.featureOverrides.map((ov, i) => (
                <div key={i} className="flex justify-between border-b border-[var(--border-secondary)] py-1.5">
                  <span className="font-mono text-[var(--text-primary)]">{ov.featureKey} ({ov.mode})</span>
                  <span className="text-[var(--text-muted)]">{ov.reason || '—'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* USERS & BRANCHES TAB */}
      {activeTab === 'USERS' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Branches ({branches.length})</h3>
            {branches.map((b) => (
              <div key={b._id} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 flex justify-between items-center">
                <div>
                  <div className="font-semibold text-[var(--text-primary)]">{b.name} ({b.code})</div>
                  <div className="text-[var(--text-muted)]">{b.city} • {b._id}</div>
                </div>
                <StatusBadge status={b.isActive === false ? 'INACTIVE' : 'ACTIVE'} />
              </div>
            ))}
          </div>
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Staff &amp; Admin Users ({users.length})</h3>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {users.map((u) => (
                <div key={u._id} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 flex justify-between items-center">
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">{u.name} ({u.role})</div>
                    <div className="text-[var(--text-muted)]">{u.email}</div>
                  </div>
                  <StatusBadge status={u.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* DEVICES TAB */}
      {activeTab === 'DEVICES' && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#F24B3D]" /> Biometric Devices ({devices.length})
            </h3>
            {onSelectSection && (
              <button type="button" onClick={() => onSelectSection('devices')} className="text-xs font-semibold text-[#F24B3D] hover:underline cursor-pointer">
                Open Device Fleet →
              </button>
            )}
          </div>
          {devices.length === 0 ? <p className="text-[var(--text-muted)]">No biometric devices registered for this gym.</p> : devices.map((d) => (
            <div key={d._id} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 flex justify-between items-center">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">{d.deviceName} ({d.model})</div>
                <div className="font-mono text-[var(--text-muted)]">SN: {d.serialNumber} • Last seen: {formatDate(d.lastSeenAt)}</div>
              </div>
              <StatusBadge status={d.status} />
            </div>
          ))}
        </div>
      )}

      {/* GYM OS CONNECT TAB */}
      {activeTab === 'CONNECT' && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
          <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">GymOS Connect Bridges ({bridges.length})</h3>
          {bridges.length === 0 ? <p className="text-[var(--text-muted)]">No GymOS Connect bridges registered.</p> : bridges.map((b) => (
            <div key={b._id} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 flex justify-between items-center">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">{b.bridgeName} ({b.bridgeId})</div>
                <div className="font-mono text-[var(--text-muted)]">v{b.softwareVersion || '2.0.0'} • Pending: {b.queuePending || 0} • Heartbeat: {formatDate(b.lastHeartbeatAt)}</div>
              </div>
              <StatusBadge status={b.status} />
            </div>
          ))}
        </div>
      )}

      {/* OWNER & ACCESS TAB */}
      {activeTab === 'OWNER' && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Gym Owner &amp; Staff Accounts</h3>
            {owner && owner.status !== 'ACTIVE' && (
              <button
                type="button"
                disabled={busy}
                onClick={handleResendInvitation}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                <Mail className="h-3.5 w-3.5" /> Resend Activation Invitation
              </button>
            )}
          </div>
          {owner ? (
            <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">{owner.name} ({owner.role})</div>
                <div className="text-[var(--text-muted)]">{owner.email} • {owner.phone || '—'}</div>
              </div>
              <StatusBadge status={owner.status} />
            </div>
          ) : (
            <p className="text-[var(--text-muted)]">No primary owner account assigned.</p>
          )}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-[var(--text-muted)]">Gym Users ({users.length})</div>
            {users.map((u) => (
              <div key={u._id} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 flex justify-between items-center">
                <div>
                  <div className="font-semibold text-[var(--text-primary)]">{u.name}</div>
                  <div className="text-[var(--text-muted)]">{u.email} • {u.role}</div>
                </div>
                <StatusBadge status={u.status} />
              </div>
            ))}
          </div>
          {t?._id && (
            <div className="pt-4 border-t border-[var(--border-secondary)]">
              <OwnershipTransferPanel tenantId={t._id} />
            </div>
          )}
        </div>
      )}

      {/* BRANCHES TAB */}
      {activeTab === 'BRANCHES' && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
          <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Branches ({branches.length})</h3>
          {branches.length === 0 ? <p className="text-[var(--text-muted)]">No branches registered for this gym.</p> : branches.map((b) => (
            <div key={b._id} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 flex justify-between items-center">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">{b.name} ({b.code || 'MAIN'})</div>
                <div className="text-[var(--text-muted)]">{b.city || '—'} • {b.phone || '—'}</div>
              </div>
              <StatusBadge status={b.isActive === false ? 'INACTIVE' : 'ACTIVE'} />
            </div>
          ))}
        </div>
      )}

      {/* MIGRATIONS TAB */}
      {activeTab === 'MIGRATIONS' && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
          <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Migration History ({migrationHistory.length})</h3>
          {migrationHistory.length === 0 ? (
            <p className="text-[var(--text-muted)]">No data migration sessions recorded for this gym.</p>
          ) : migrationHistory.map((m) => (
            <div key={m._id} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 flex flex-wrap justify-between items-center gap-2">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">{m.name || 'Migration Session'} ({m.migrationType})</div>
                <div className="text-[var(--text-muted)]">
                  Total: {m.progress?.totalRecords ?? 0} • Success: {m.progress?.successCount ?? 0} • Failed: {m.progress?.failedCount ?? 0} • {formatDate(m.createdAt)}
                </div>
              </div>
              <StatusBadge status={m.status} />
            </div>
          ))}
        </div>
      )}

      {/* SUPPORT TAB */}
      {activeTab === 'SUPPORT' && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
          <h3 className="text-sm font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
            <LifeBuoy className="h-4 w-4 text-[#F24B3D]" /> Support Tickets ({supportHistory.length})
          </h3>
          {supportHistory.length === 0 ? <p className="text-[var(--text-muted)]">No support tickets for this gym.</p> : supportHistory.map((tk) => (
            <div key={tk._id} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 flex justify-between">
              <div>
                <div className="font-semibold text-[var(--text-primary)]"><span className="font-mono text-[#F24B3D] mr-1.5">[{tk.ticketNumber}]</span>{tk.subject}</div>
                <div className="text-[var(--text-muted)]">{tk.category} • {tk.priority} • {formatDate(tk.createdAt)}</div>
              </div>
              <StatusBadge status={tk.status} />
            </div>
          ))}
        </div>
      )}

      {/* ACTIVITY & AUDIT TAB */}
      {(activeTab === 'ACTIVITY' || activeTab === 'AUDIT') && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#F24B3D]" /> Administrative Audit History ({auditHistory.length})
            </h3>
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter audit events…"
              className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
            />
          </div>
          {auditHistory.length === 0 ? <p className="text-[var(--text-muted)]">No audit events recorded for this gym.</p> : (
            <div className="divide-y divide-[var(--border-secondary)]">
              {auditHistory
                .filter((log) => {
                  if (!auditSearch.trim()) return true;
                  const q = auditSearch.toLowerCase();
                  return (
                    String(log.action || '').toLowerCase().includes(q) ||
                    String(log.reason || '').toLowerCase().includes(q) ||
                    String(log.actorUserId?.name || log.actorRole || '').toLowerCase().includes(q)
                  );
                })
                .map((log) => (
                <div key={log._id} className="py-2.5 flex justify-between gap-3">
                  <div>
                    <span className="font-mono text-[#F24B3D]">{log.action}</span>
                    <span className="text-[var(--text-secondary)] ml-2">{log.reason || '—'}</span>
                    <div className="text-[11px] text-[var(--text-muted)]">By {log.actorUserId?.name || log.actorRole}</div>
                  </div>
                  <span className="font-mono text-[var(--text-muted)]">{formatDate(log.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* DATA & STORAGE TAB */}
      {activeTab === 'DATA' && (
        <div className="space-y-5">
          <TenantStorageLifecyclePanel tenantId={tenantId} />
          {t?._id && <TenantDataExportPanel tenantId={t._id} />}
        </div>
      )}

      {/* ACCOUNT LIFECYCLE TAB */}
      {activeTab === 'LIFECYCLE' && (
        <div className="space-y-5">
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-secondary)] pb-3">
              <div>
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">Account status controls</h2>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  Sensitive lifecycle changes require an operator reason, durable audit log, and step-up verification where enforced.
                </p>
              </div>
              <StatusBadge status={t.status} />
            </div>
            <div className="flex flex-wrap gap-2">
              {t.status !== 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() => { setStatusReason(''); setStatusModal({ nextStatus: 'ACTIVE' }); }}
                  className="h-8 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 text-[12px] font-medium text-emerald-700 dark:text-emerald-300 cursor-pointer"
                >
                  {t.status === 'SUSPENDED' ? 'Reactivate account' : 'Activate account'}
                </button>
              )}
              {t.status === 'ACTIVE' && (
                <>
                  <button
                    type="button"
                    onClick={() => { setStatusReason(''); setStatusModal({ nextStatus: 'SUSPENDED' }); }}
                    className="h-8 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 text-[12px] font-medium text-amber-700 dark:text-amber-300 cursor-pointer"
                  >
                    Suspend account
                  </button>
                  <button
                    type="button"
                    onClick={() => { setStatusReason(''); setStatusModal({ nextStatus: 'INACTIVE' }); }}
                    className="h-8 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 text-[12px] font-medium text-rose-700 dark:text-rose-300 cursor-pointer"
                  >
                    Deactivate account
                  </button>
                </>
              )}
              {t.status !== 'ARCHIVED' && (
                <button
                  type="button"
                  onClick={() => { setStatusReason(''); setStatusModal({ nextStatus: 'ARCHIVED' }); }}
                  className="h-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Archive gym
                </button>
              )}
            </div>
          </div>
          {t?._id && <CustomerOffboardingPanel tenantId={t._id} />}
        </div>
      )}

        </div>
      </div>

      {/* Tenant Lifecycle Confirmation Modal */}
      {statusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form onSubmit={handleLifecycleConfirm} className="w-full max-w-md rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4">
            <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Confirm Tenant Status: {statusModal.nextStatus}</h2>
            <p className="text-[var(--text-secondary)]">{LIFECYCLE_IMPACTS[statusModal.nextStatus]}</p>
            <input
              required
              placeholder="Reason for status change (required for audit log) *"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setStatusModal(null)} className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-[var(--text-primary)] cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50">
                {busy ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assign / Change Plan Modal */}
      {assignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <form onSubmit={handleAssignPlan} className="w-full max-w-lg rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4">
            <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Assign / Change Subscription Plan</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Plan *</label>
                <select required value={assignForm.planId} onChange={(e) => setAssignForm((f) => ({ ...f, planId: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                  <option value="">Select plan...</option>
                  {plans.map((p) => (
                    <option key={p._id} value={p._id}>{p.name} ({formatCurrency(p.pricing?.monthly)}/mo)</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Billing Interval</label>
                <select value={assignForm.billingInterval} onChange={(e) => setAssignForm((f) => ({ ...f, billingInterval: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                  <option value="MONTHLY">MONTHLY</option>
                  <option value="QUARTERLY">QUARTERLY</option>
                  <option value="HALF_YEARLY">HALF_YEARLY</option>
                  <option value="ANNUAL">ANNUAL</option>
                </select>
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Target Status</label>
                <select value={assignForm.status} onChange={(e) => setAssignForm((f) => ({ ...f, status: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="TRIALING">TRIALING</option>
                </select>
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Discount (%)</label>
                <input type="number" min={0} max={100} value={assignForm.discountPercent} onChange={(e) => setAssignForm((f) => ({ ...f, discountPercent: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
              </div>
            </div>

            {proposedPlan && (
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 space-y-1 text-[11px]">
                <div className="font-bold text-[var(--text-primary)]">Impact Preview</div>
                <div className="text-[var(--text-secondary)]">Proposed Plan: <strong className="text-[var(--text-primary)]">{proposedPlan.name}</strong> • Max Members: {proposedPlan.limits?.maxActiveClients ?? 'Unlimited'} • Max Branches: {proposedPlan.limits?.maxBranches ?? 'Unlimited'}</div>
                {planDiff.gained.length > 0 && <div className="text-emerald-300">Features Gained: {planDiff.gained.join(', ')}</div>}
                {planDiff.lost.length > 0 && <div className="text-rose-300">Features Lost: {planDiff.lost.join(', ')}</div>}
              </div>
            )}

            <input
              required
              placeholder="Reason for plan assignment (required) *"
              value={assignForm.reason}
              onChange={(e) => setAssignForm((f) => ({ ...f, reason: e.target.value }))}
              className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAssignModalOpen(false)} className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-[var(--text-primary)] cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50">
                {busy ? 'Assigning...' : 'Confirm Assignment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Extend Trial Modal */}
      {trialModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form onSubmit={handleExtendTrial} className="w-full max-w-md rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4">
            <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Extend Trial Period</h2>
            <input type="number" min={1} max={90} required value={trialForm.extraDays} onChange={(e) => setTrialForm((f) => ({ ...f, extraDays: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" placeholder="Extra days (1-90)" />
            <input required placeholder="Reason for trial extension *" value={trialForm.reason} onChange={(e) => setTrialForm((f) => ({ ...f, reason: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTrialModalOpen(false)} className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-[var(--text-primary)] cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50">Confirm</button>
            </div>
          </form>
        </div>
      )}

      {/* Subscription Suspend/Reactivate Modal */}
      {subStatusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form onSubmit={handleSubStatusChange} className="w-full max-w-md rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4">
            <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">
              {subStatusModal.action === 'SUSPEND' ? 'Suspend SaaS Subscription?' : 'Reactivate SaaS Subscription?'}
            </h2>
            <p className="text-[var(--text-secondary)]">
              {subStatusModal.action === 'SUSPEND'
                ? 'Suspending blocks entitled features for this gym while preserving all member, biometric, and billing data.'
                : 'Reactivating restores entitled plan features immediately.'}
            </p>
            <input required placeholder="Reason *" value={subReason} onChange={(e) => setSubReason(e.target.value)} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSubStatusModal(null)} className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-[var(--text-primary)] cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50">Confirm</button>
            </div>
          </form>
        </div>
      )}

      {/* Controlled Support Access Modal */}
      {supportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form onSubmit={handleStartSupportAccess} className="w-full max-w-md rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-6 space-y-4">
            <h2 className="text-base font-bold uppercase text-[var(--text-primary)]">Start Controlled Support Access</h2>
            <p className="text-[var(--text-secondary)]">
              Grants time-limited, <strong className="text-[var(--text-primary)]">read-only</strong> diagnostic access to <strong>{t.name}</strong>. Passwords, biometric templates, and payment credentials remain hidden. All sessions are audited.
            </p>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">Duration (Minutes)</label>
              <select value={supportForm.durationMinutes} onChange={(e) => setSupportForm((f) => ({ ...f, durationMinutes: Number(e.target.value) }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={60}>60 minutes</option>
              </select>
            </div>
            {supportHistory.length > 0 && (
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Related Support Ticket (Optional)</label>
                <select value={supportForm.ticketId} onChange={(e) => setSupportForm((f) => ({ ...f, ticketId: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                  <option value="">None</option>
                  {supportHistory.map((tk) => (
                    <option key={tk._id} value={tk._id}>[{tk.ticketNumber}] {tk.subject}</option>
                  ))}
                </select>
              </div>
            )}
            <input required placeholder="Support justification / reason *" value={supportForm.reason} onChange={(e) => setSupportForm((f) => ({ ...f, reason: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSupportModalOpen(false)} className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-[var(--text-primary)] cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50">
                {busy ? 'Starting...' : 'Start Read-Only Session'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
