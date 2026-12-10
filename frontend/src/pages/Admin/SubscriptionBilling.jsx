import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Download,
  Edit3,
  Eye,
  FileText,
  Info,
  Minus,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import saasBillingService from '../../services/saasBillingService';
import authService from '../../services/auth.js';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';

const INTERVAL_META = {
  MONTHLY: { label: 'Monthly', unit: 'month', months: 1, field: 'monthly' },
  QUARTERLY: { label: 'Quarterly', unit: 'quarter', months: 3, field: 'quarterly' },
  HALF_YEARLY: { label: 'Half-yearly', unit: '6 months', months: 6, field: 'halfYearly' },
  ANNUAL: { label: 'Annually', unit: 'year', months: 12, field: 'annual' },
};

const STATUS_BADGES = {
  ACTIVE: { label: 'Active', cls: 'bg-emerald-50 text-[var(--success)] border-emerald-200' },
  TRIALING: { label: 'Trial', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  PAST_DUE: { label: 'Payment Pending', cls: 'bg-amber-50 text-[var(--warning)] border-amber-200' },
  GRACE_PERIOD: { label: 'Grace Period', cls: 'bg-amber-50 text-[var(--warning)] border-amber-200' },
  SUSPENDED: { label: 'Suspended', cls: 'bg-red-50 text-[var(--danger)] border-red-200' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-red-50 text-[var(--danger)] border-red-200' },
  EXPIRED: { label: 'Expired', cls: 'bg-red-50 text-[var(--danger)] border-red-200' },
};

function formatCurrency(amount, currency = 'INR') {
  const num = Number(amount || 0);
  if (currency === 'INR') return `₹${num.toLocaleString('en-IN')}`;
  return `${currency} ${num.toLocaleString('en-IN')}`;
}

function formatReadableDate(dateInput) {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function getIntervalLabel(interval) {
  return INTERVAL_META[String(interval || 'MONTHLY').toUpperCase()]?.label || 'Monthly';
}

function getBarColor(pct) {
  if (pct >= 100) return 'bg-[var(--danger)]';
  if (pct >= 90) return 'bg-orange-500';
  if (pct >= 75) return 'bg-[var(--warning)]';
  return 'bg-[var(--success)]';
}

export default function SubscriptionBilling({ onNavigate }) {
  const currentUser = authService.getUser();
  const canManageSubscription =
    ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'].includes(currentUser?.role) ||
    (Array.isArray(currentUser?.effectivePermissions) &&
      currentUser.effectivePermissions.includes('subscription.manage')) ||
    (Array.isArray(currentUser?.customRole?.permissions) &&
      currentUser.customRole.permissions.includes('subscription.manage'));

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [overview, setOverview] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [selectedInterval, setSelectedInterval] = useState('MONTHLY');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  // Plan Comparison & Modals
  const [showComparison, setShowComparison] = useState(false);
  const [reviewModal, setReviewModal] = useState({ open: false, loading: false, preview: null, error: '' });
  const [sandboxOrder, setSandboxOrder] = useState(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [selectedTx, setSelectedTx] = useState(null);

  // Billing History Tabs & Filters
  const [historyTab, setHistoryTab] = useState('INVOICES');
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState('ALL');
  const [historyPage, setHistoryPage] = useState(1);
  const PAGE_SIZE = 8;

  // Billing Profile Edit State
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({
    name: '',
    contactEmail: '',
    contactPhone: '',
    address: '',
    city: '',
    state: '',
    gstin: '',
  });

  const plansSectionRef = useRef(null);
  const managementSectionRef = useRef(null);
  const abortRef = useRef(null);

  const showNotice = useCallback((type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 6000);
  }, []);

  const loadData = useCallback(
    async ({ isBackground = false } = {}) => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (isBackground) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);

      try {
        const data = await saasBillingService.getOverview({ signal: controller.signal });
        if (controller.signal.aborted) return;
        setOverview(data);
        if (data?.entitlements?.subscription?.billingInterval) {
          setSelectedInterval((prev) => prev || data.entitlements.subscription.billingInterval);
        }
        if (data?.billingProfile) {
          setProfileForm({
            name: data.billingProfile.name || '',
            contactEmail: data.billingProfile.contactEmail || '',
            contactPhone: data.billingProfile.contactPhone || '',
            address: data.billingProfile.address || '',
            city: data.billingProfile.city || '',
            state: data.billingProfile.state || '',
            gstin: data.billingProfile.gstin || '',
          });
        }
      } catch (err) {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        setLoadError(err.message || 'Failed to load subscription and billing details.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    loadData();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [loadData]);

  const openPlanReview = async (targetPlanId, intervalOverride = null) => {
    const interval = intervalOverride || selectedInterval;
    setReviewModal({ open: true, loading: true, preview: null, error: '' });
    try {
      const res = await saasBillingService.previewPlanChange({
        targetPlanId,
        billingInterval: interval,
      });
      setReviewModal({ open: true, loading: false, preview: res.preview, error: '' });
    } catch (err) {
      setReviewModal({ open: true, loading: false, preview: null, error: err.message || 'Failed to calculate plan preview' });
    }
  };

  const handleConfirmPlanAction = async () => {
    const preview = reviewModal.preview;
    if (!preview) return;
    setBusy(true);
    try {
      if (preview.isScheduledDowngrade) {
        await saasBillingService.requestPlanChange({
          targetPlanId: preview.targetPlan._id,
          billingInterval: preview.targetBillingInterval,
          mode: 'SCHEDULED',
        });
        setReviewModal({ open: false, loading: false, preview: null, error: '' });
        showNotice('success', `Downgrade to ${preview.targetPlan.name} scheduled for ${formatReadableDate(preview.effectiveDate)}.`);
        loadData({ isBackground: true });
        return;
      }

      const orderRes = await saasBillingService.createCheckoutOrder({
        planId: preview.targetPlan._id,
        billingInterval: preview.targetBillingInterval,
      });

      setReviewModal({ open: false, loading: false, preview: null, error: '' });

      if (orderRes.order?.provider === 'RAZORPAY' && window.Razorpay) {
        const rzp = new window.Razorpay({
          key: orderRes.order.publicKeyId,
          amount: orderRes.order.amountPaise,
          currency: orderRes.order.currency,
          name: `${DEFAULT_SAAS_BRAND.appName} SaaS`,
          description: `${orderRes.plan?.name || 'Subscription'} (${getIntervalLabel(preview.targetBillingInterval)})`,
          order_id: orderRes.order.orderId,
          handler: async (response) => {
            try {
              await saasBillingService.verifyCheckoutPayment({
                orderId: response.razorpay_order_id,
                paymentId: response.razorpay_payment_id,
                signature: response.razorpay_signature,
              });
              showNotice('success', 'Payment verified and subscription activated.');
              loadData({ isBackground: true });
            } catch (verifyErr) {
              showNotice('error', verifyErr.message || 'Payment verification failed.');
            }
          },
        });
        rzp.open();
      } else if (orderRes.order?.provider === 'SANDBOX' && overview?.paymentConfig?.sandboxTestingEnabled) {
        setSandboxOrder({
          orderId: orderRes.order.orderId,
          amount: orderRes.invoice?.totalAmount ?? preview.pricing.totalPayable,
          currency: orderRes.order.currency || 'INR',
          planName: preview.targetPlan.name,
          interval: preview.targetBillingInterval,
        });
      } else {
        showNotice(
          'success',
          `Payment order ${orderRes.order?.orderId} created. Complete payment to activate your subscription.`
        );
        loadData({ isBackground: true });
      }
    } catch (err) {
      showNotice('error', err.message || 'Failed to process subscription request.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSandboxPayment = async () => {
    if (!sandboxOrder) return;
    setBusy(true);
    try {
      await saasBillingService.completeSandboxPayment({ orderId: sandboxOrder.orderId });
      setSandboxOrder(null);
      showNotice('success', 'Sandbox test payment confirmed and subscription updated.');
      loadData({ isBackground: true });
    } catch (err) {
      showNotice('error', err.message || 'Sandbox payment confirmation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawScheduled = async () => {
    setBusy(true);
    try {
      await saasBillingService.withdrawScheduledChanges();
      showNotice('success', 'Scheduled subscription change withdrawn.');
      loadData({ isBackground: true });
    } catch (err) {
      showNotice('error', err.message || 'Failed to withdraw scheduled change.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelSubscription = async (immediate) => {
    setBusy(true);
    try {
      await saasBillingService.cancelSubscription({ immediate, reason: cancelReason });
      setShowCancelModal(false);
      setCancelReason('');
      showNotice(
        'success',
        immediate
          ? 'Subscription cancelled immediately. Your gym data remains safely preserved.'
          : 'Cancellation scheduled for the end of your current billing period.'
      );
      loadData({ isBackground: true });
    } catch (err) {
      showNotice('error', err.message || 'Failed to cancel subscription.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBillingProfile = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saasBillingService.updateBillingProfile(profileForm);
      setEditingProfile(false);
      showNotice('success', 'Billing details updated for future invoices.');
      loadData({ isBackground: true });
    } catch (err) {
      showNotice('error', err.message || 'Failed to update billing details.');
    } finally {
      setBusy(false);
    }
  };

  const ent = overview?.entitlements || {};
  const sub = ent.subscription || null;
  const currentPlan = overview?.currentPlan || ent.plan || null;
  const usage = ent.usage || {};
  const limits = ent.limits || {};
  const outstandingInvoices = overview?.outstandingInvoices || [];
  const availablePlans = overview?.availablePlans || [];
  const featureCatalog = overview?.featureCatalog || [];
  const isSandboxContext = Boolean(
    sub?.isTestSubscription ||
      overview?.billingProfile?.isTestTenant ||
      overview?.paymentConfig?.mode === 'sandbox'
  );

  const statusMeta = STATUS_BADGES[ent.status] || { label: ent.status || 'Unknown', cls: 'bg-slate-100 text-slate-700 border-slate-200' };

  const usageRows = useMemo(
    () => [
      { key: 'branches', label: 'Branches', current: usage.branches || 0, max: limits.maxBranches ?? -1, route: '/admin/branches' },
      { key: 'activeMembers', label: 'Registered Members', current: usage.activeMembers || 0, max: limits.maxActiveMembers ?? -1, route: '/admin/clients' },
      { key: 'trainers', label: 'Trainers', current: usage.trainers || 0, max: limits.maxTrainers ?? -1, route: '/admin/trainers' },
      { key: 'employees', label: 'Employees', current: usage.employees || 0, max: limits.maxEmployees ?? -1, route: '/admin/employees' },
      { key: 'biometricDevices', label: 'Biometric Devices', current: usage.biometricDevices || 0, max: limits.maxBiometricDevices ?? -1, route: '/admin/biometric' },
    ],
    [usage, limits]
  );

  const groupedFeatures = useMemo(() => {
    const groups = {};
    for (const f of featureCatalog) {
      const cat = f.category || 'Other Features';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(f);
    }
    return Object.entries(groups);
  }, [featureCatalog]);

  const featureNameMap = useMemo(() => {
    const m = {};
    for (const f of featureCatalog) m[f.key] = f.displayName;
    return m;
  }, [featureCatalog]);

  const filteredInvoices = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return (overview?.invoices || []).filter((inv) => {
      if (historyStatus !== 'ALL' && inv.status !== historyStatus) return false;
      if (!q) return true;
      return (
        String(inv.invoiceNumber || '').toLowerCase().includes(q) ||
        String(inv.planName || '').toLowerCase().includes(q)
      );
    });
  }, [overview?.invoices, historySearch, historyStatus]);

  const filteredPayments = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return (overview?.payments || []).filter((pay) => {
      if (historyStatus !== 'ALL' && pay.status !== historyStatus) return false;
      if (!q) return true;
      return (
        String(pay.providerOrderId || '').toLowerCase().includes(q) ||
        String(pay.providerPaymentId || '').toLowerCase().includes(q) ||
        String(pay.provider || '').toLowerCase().includes(q)
      );
    });
  }, [overview?.payments, historySearch, historyStatus]);

  const activeList = historyTab === 'INVOICES' ? filteredInvoices : filteredPayments;
  const totalPages = Math.max(1, Math.ceil(activeList.length / PAGE_SIZE));
  const pagedList = activeList.slice((historyPage - 1) * PAGE_SIZE, historyPage * PAGE_SIZE);

  const planGridCols =
    availablePlans.length <= 2
      ? 'grid-cols-1 md:grid-cols-2'
      : availablePlans.length === 3
        ? 'grid-cols-1 md:grid-cols-3'
        : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4';

  const latestInvoice = (overview?.invoices || [])[0] || null;
  const hasFailedPayment = (overview?.payments || [])[0]?.status === 'FAILED';

  if (loading && !overview) {
    return (
      <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading subscription and billing">
        <div className="h-20 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)]" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-56 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)]" />
          <div className="h-56 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)]" />
        </div>
        <div className="h-72 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── SECTION A: PAGE HEADER ── */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Subscription &amp; Billing
            </h2>
            {overview && (
              <span className={`px-2.5 py-0.5 rounded-md text-xs font-medium border ${statusMeta.cls}`}>
                {statusMeta.label}
              </span>
            )}
            {isSandboxContext && overview && (
              <span className="px-2.5 py-0.5 rounded-md text-xs font-medium bg-amber-50 text-[var(--warning)] border border-amber-200">
                Sandbox — Test subscription
              </span>
            )}
          </div>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            Manage your {DEFAULT_SAAS_BRAND.appName} subscription, plan usage and billing history.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadData({ isBackground: Boolean(overview) })}
          disabled={loading || refreshing}
          className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-primary)] disabled:opacity-60 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {toast && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            toast.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {loadError && !overview && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 flex items-center justify-between gap-4 text-red-800">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-[var(--danger)] shrink-0" />
            <div>
              <p className="text-sm font-semibold">Unable to load subscription billing details</p>
              <p className="text-xs text-red-700">{loadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadData()}
            className="px-3.5 py-1.5 rounded-md bg-white border border-red-200 text-xs font-semibold text-red-800 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {ent.status === 'SUSPENDED' && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 flex items-start gap-3 text-red-900">
          <ShieldAlert className="w-5 h-5 text-[var(--danger)] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold">Subscription Suspended — Account Recovery</h3>
            <p className="text-xs text-red-800 mt-0.5">
              Your subscription is currently suspended. All member, biometric, and financial records are preserved. Renew a plan below to restore full access immediately.
            </p>
          </div>
        </div>
      )}

      {/* ── SECTION B & C: CURRENT SUBSCRIPTION + PLAN USAGE ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Section B: Current Subscription */}
        <section
          aria-labelledby="current-sub-heading"
          className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[var(--text-muted)]">Current Subscription</div>
                <div className="flex flex-wrap items-center gap-2.5 mt-1">
                  <h3 id="current-sub-heading" className="text-xl font-semibold text-[var(--text-primary)]">
                    {currentPlan?.name || (ent.isLegacyUnassigned ? 'Legacy Arrangement' : 'No Active Plan')}
                  </h3>
                  <span className={`px-2 py-0.5 rounded text-xs font-medium border ${statusMeta.cls}`}>
                    {statusMeta.label}
                  </span>
                </div>
                {overview?.currentContractPrice && (
                  <p className="text-sm text-[var(--text-secondary)] mt-1 mm-tabular">
                    <strong className="text-[var(--text-primary)] font-semibold">
                      {formatCurrency(overview.currentContractPrice.amount, overview.currentContractPrice.currency)}
                    </strong>{' '}
                    / {INTERVAL_META[sub?.billingInterval || 'MONTHLY']?.unit || 'month'} ({getIntervalLabel(sub?.billingInterval)})
                  </p>
                )}
              </div>

              {typeof overview?.trialDaysRemaining === 'number' && (
                <div className="px-3 py-1.5 rounded-md border border-amber-200 bg-amber-50 text-xs font-semibold text-[var(--warning)] mm-tabular">
                  {overview.trialDaysRemaining} trial day{overview.trialDaysRemaining === 1 ? '' : 's'} remaining
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-secondary)]">
                <div className="text-xs text-[var(--text-muted)]">Current Billing Period</div>
                <div className="text-xs font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                  {sub?.currentPeriodStart
                    ? `${formatReadableDate(sub.currentPeriodStart)} – ${formatReadableDate(sub.currentPeriodEnd)}`
                    : '—'}
                </div>
              </div>

              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-secondary)]">
                <div className="text-xs text-[var(--text-muted)]">
                  {sub?.cancelAtPeriodEnd ? 'Access Ends' : 'Current Period Ends'}
                </div>
                <div className="text-xs font-semibold text-[var(--text-primary)] mt-1 mm-tabular">
                  {formatReadableDate(sub?.currentPeriodEnd || sub?.nextBillingDate)}
                </div>
              </div>

              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-secondary)]">
                <div className="text-xs text-[var(--text-muted)]">Payment Status</div>
                <div className="text-xs font-semibold text-[var(--text-primary)] mt-1">
                  {outstandingInvoices.length > 0
                    ? 'Payment Pending'
                    : hasFailedPayment && ent.status !== 'ACTIVE'
                      ? 'Last Payment Failed'
                      : ent.status === 'TRIALING'
                        ? 'Trial Active'
                        : 'Paid'}
                </div>
              </div>

              <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-secondary)]">
                <div className="text-xs text-[var(--text-muted)]">Outstanding Invoices</div>
                <div
                  className={`text-xs font-semibold mt-1 mm-tabular ${
                    outstandingInvoices.length > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {outstandingInvoices.length > 0
                    ? `${outstandingInvoices.length} unpaid (${formatCurrency(
                        outstandingInvoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0)
                      )})`
                    : 'No Outstanding Invoices'}
                </div>
              </div>
            </div>

            <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Renewal mode: Manual renewal (automatic recurring charges are not enabled).</span>
            </div>

            {(sub?.cancelAtPeriodEnd || overview?.scheduledPlan) && (
              <div className="p-3 rounded-md border border-amber-200 bg-amber-50 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
                <div>
                  {sub?.cancelAtPeriodEnd ? (
                    <span>
                      Scheduled to cancel on <strong>{formatReadableDate(sub.currentPeriodEnd)}</strong>. Access continues until then.
                    </span>
                  ) : (
                    <span>
                      Scheduled change to <strong>{overview.scheduledPlan?.name}</strong> ({getIntervalLabel(sub.scheduledBillingInterval)}) on{' '}
                      <strong>{formatReadableDate(sub.currentPeriodEnd)}</strong>.
                    </span>
                  )}
                </div>
                {canManageSubscription && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleWithdrawScheduled}
                    className="px-3 py-1 rounded-md bg-white border border-amber-300 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                  >
                    Withdraw Scheduled Change
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Contextual Subscription Actions */}
          {canManageSubscription && (
            <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[var(--border-secondary)]">
              {outstandingInvoices.length > 0 && currentPlan?._id && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openPlanReview(currentPlan._id, sub?.billingInterval)}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pay Outstanding Invoice</span>
                </button>
              )}

              {['EXPIRED', 'SUSPENDED', 'PAST_DUE', 'GRACE_PERIOD'].includes(ent.status) &&
                outstandingInvoices.length === 0 &&
                currentPlan?._id && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openPlanReview(currentPlan._id, sub?.billingInterval)}
                    className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
                  >
                    <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{hasFailedPayment ? 'Retry Payment' : 'Renew Subscription'}</span>
                  </button>
                )}

              {(sub?.status === 'CANCELLED' || sub?.cancelAtPeriodEnd) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleWithdrawScheduled}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
                >
                  <span>Resume Subscription</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => plansSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer"
              >
                <span>Change Plan</span>
              </button>

              {latestInvoice && (
                <button
                  type="button"
                  onClick={() =>
                    saasBillingService
                      .downloadInvoice(latestInvoice._id, `${latestInvoice.invoiceNumber || 'saas-invoice'}.html`)
                      .catch((e) => showNotice('error', e.message))
                  }
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-medium cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>View Invoice</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => managementSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium cursor-pointer"
              >
                <span>Manage Subscription</span>
              </button>
            </div>
          )}
        </section>

        {/* Section C: Plan Usage */}
        <section
          aria-labelledby="plan-usage-heading"
          className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 id="plan-usage-heading" className="text-base font-semibold text-[var(--text-primary)]">
              Plan Usage
            </h3>
            <span className="text-xs text-[var(--text-muted)]">Tenant-wide limits</span>
          </div>

          <div className="space-y-3.5">
            {usageRows.map((row) => {
              const isUnlimited = row.max < 0;
              const pct = !isUnlimited && row.max > 0 ? Math.min(100, Math.round((row.current / row.max) * 100)) : 0;
              const remaining = !isUnlimited ? Math.max(0, row.max - row.current) : null;
              return (
                <div key={row.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">{row.label}</span>
                    <span className="text-[var(--text-secondary)] mm-tabular">
                      {row.current.toLocaleString('en-IN')} / {isUnlimited ? 'Unlimited' : row.max.toLocaleString('en-IN')}
                      {!isUnlimited && (
                        <span className="text-[var(--text-muted)]"> ({pct}%)</span>
                      )}
                    </span>
                  </div>

                  {!isUnlimited && (
                    <div className="h-2 w-full rounded-full bg-[var(--bg-muted)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${getBarColor(pct)}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}

                  {!isUnlimited && pct >= 75 && (
                    <div className="flex items-center justify-between text-[11px]">
                      <span className={pct >= 100 ? 'text-[var(--danger)] font-medium' : 'text-[var(--warning)]'}>
                        {pct >= 100
                          ? 'Limit reached'
                          : `${remaining.toLocaleString('en-IN')} remaining`}
                      </span>
                      <div className="flex items-center gap-2">
                        {onNavigate && (
                          <button
                            type="button"
                            onClick={() => onNavigate(row.route)}
                            className="text-[var(--text-secondary)] hover:underline cursor-pointer"
                          >
                            Manage
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => plansSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
                          className="text-[var(--accent-primary)] font-medium hover:underline cursor-pointer"
                        >
                          Upgrade
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {(ent.warnings || []).length > 0 && (
            <div className="space-y-2 pt-2">
              {ent.warnings.map((w) => (
                <div key={w.resource} className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{w.message}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ── SECTION D & E: AVAILABLE PLANS & BILLING CYCLE SELECTOR ── */}
      <section
        ref={plansSectionRef}
        aria-labelledby="available-plans-heading"
        className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 id="available-plans-heading" className="text-base font-semibold text-[var(--text-primary)]">
              Available Plans
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Compare plans and select a billing cycle. Selecting an interval previews pricing without altering your current subscription.
            </p>
          </div>

          {/* Billing Cycle Selector */}
          <div
            className="inline-flex flex-wrap rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-1 gap-1"
            role="group"
            aria-label="Billing cycle selector"
          >
            {Object.entries(INTERVAL_META).map(([key, meta]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedInterval(key)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  selectedInterval === key
                    ? 'bg-[var(--accent-solid)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {meta.label}
              </button>
            ))}
          </div>
        </div>

        <div className={`grid gap-5 ${planGridCols}`}>
          {availablePlans.map((p) => {
            const meta = INTERVAL_META[selectedInterval] || INTERVAL_META.MONTHLY;
            const rawPrice = Number(p.pricing?.[meta.field] ?? 0);
            const discountPct = Number(p.pricing?.discounts?.[meta.field] ?? 0);
            const discountedTotal = Math.round(rawPrice * (1 - discountPct / 100));
            const monthlyBaseTotal = Number(p.pricing?.monthly || 0) * meta.months;
            const savingsPct =
              meta.months > 1 && monthlyBaseTotal > 0 && discountedTotal < monthlyBaseTotal
                ? Math.round(((monthlyBaseTotal - discountedTotal) / monthlyBaseTotal) * 100)
                : 0;
            const equivMonthly = meta.months > 1 ? Math.round(discountedTotal / meta.months) : discountedTotal;
            const isCurrent = currentPlan && String(currentPlan._id) === String(p._id);
            const actionInfo = overview?.planActions?.[String(p._id)]?.[selectedInterval] || {
              actionType: 'SUBSCRIBE',
              label: 'Subscribe',
            };
            const isCurrentCycle = actionInfo.actionType === 'CURRENT_PLAN';
            const planAvailableForInterval = rawPrice > 0 || p.isDefault;

            const topFeatures = (p.enabledFeatures || [])
              .slice(0, 6)
              .map((fk) => featureNameMap[fk] || fk.replace(/_/g, ' '));

            return (
              <div
                key={p._id}
                className={`rounded-lg border p-5 flex flex-col justify-between gap-5 ${
                  isCurrent
                    ? 'border-[var(--accent-solid)] bg-[var(--bg-card)] ring-1 ring-[var(--accent-solid)]/20'
                    : 'border-[var(--border-primary)] bg-[var(--bg-card)]'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-lg font-semibold text-[var(--text-primary)]">{p.name}</h4>
                      {p.displayLabel && (
                        <span className="text-xs text-[var(--text-muted)]">{p.displayLabel}</span>
                      )}
                    </div>
                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-[var(--success)] border border-emerald-200 shrink-0">
                        Current Plan
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[28px] sm:text-[30px] font-semibold leading-tight text-[var(--text-primary)] mm-tabular">
                        {formatCurrency(discountedTotal, p.pricing?.currency || 'INR')}
                      </span>
                      <span className="text-xs text-[var(--text-muted)]">/ {meta.unit}</span>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-1 flex flex-wrap items-center gap-2 mm-tabular">
                      {meta.months > 1 && (
                        <span>{formatCurrency(equivMonthly, p.pricing?.currency || 'INR')} / month equiv.</span>
                      )}
                      {savingsPct > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-[var(--success)] font-medium">
                          Save {savingsPct}%
                        </span>
                      )}
                      <span className="text-[var(--text-muted)]">
                        {overview?.taxConfig?.gstEnabled
                          ? `+ ${overview.taxConfig.gstRatePercent}% GST`
                          : 'No GST applied'}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{p.description}</p>

                  {/* Resource Limits */}
                  <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[var(--border-secondary)] text-xs">
                    <div>
                      <span className="text-[var(--text-muted)]">Branches: </span>
                      <strong className="text-[var(--text-primary)] mm-tabular">
                        {p.limits?.maxBranches < 0 ? 'Unlimited' : p.limits?.maxBranches}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Members: </span>
                      <strong className="text-[var(--text-primary)] mm-tabular">
                        {(p.limits?.maxActiveMembers ?? p.limits?.maxActiveClients) < 0
                          ? 'Unlimited'
                          : (p.limits?.maxActiveMembers ?? p.limits?.maxActiveClients)?.toLocaleString('en-IN')}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Employees: </span>
                      <strong className="text-[var(--text-primary)] mm-tabular">
                        {p.limits?.maxEmployees < 0 ? 'Unlimited' : p.limits?.maxEmployees}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Devices: </span>
                      <strong className="text-[var(--text-primary)] mm-tabular">
                        {p.limits?.maxBiometricDevices < 0 ? 'Unlimited' : p.limits?.maxBiometricDevices}
                      </strong>
                    </div>
                  </div>

                  {/* Feature Checklist */}
                  {topFeatures.length > 0 && (
                    <ul className="space-y-1.5 pt-3 border-t border-[var(--border-secondary)]">
                      {topFeatures.map((label) => (
                        <li key={label} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                          <Check className="w-3.5 h-3.5 text-[var(--success)] shrink-0" aria-hidden="true" />
                          <span className="truncate">{label}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {canManageSubscription && (
                  <button
                    type="button"
                    disabled={busy || isCurrentCycle || !planAvailableForInterval}
                    onClick={() => openPlanReview(p._id, selectedInterval)}
                    className={`w-full h-9 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                      isCurrentCycle
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-primary)] cursor-default'
                        : actionInfo.actionType === 'DOWNGRADE'
                          ? 'bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-primary)] cursor-pointer'
                          : 'bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white cursor-pointer'
                    } disabled:opacity-60`}
                  >
                    <span>{planAvailableForInterval ? actionInfo.label : 'Interval Unavailable'}</span>
                    {!isCurrentCycle && planAvailableForInterval && <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* ── SECTION F: EXPANDABLE FEATURE COMPARISON ── */}
        {groupedFeatures.length > 0 && availablePlans.length > 0 && (
          <div className="pt-3 border-t border-[var(--border-secondary)]">
            <button
              type="button"
              onClick={() => setShowComparison((prev) => !prev)}
              aria-expanded={showComparison}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              <span>{showComparison ? 'Hide Full Feature Comparison' : 'Compare All Features Across Plans'}</span>
              {showComparison ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showComparison && (
              <div className="mt-4 overflow-x-auto border border-[var(--border-primary)] rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)]">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold text-[var(--text-primary)]">Feature</th>
                      {availablePlans.map((p) => (
                        <th key={p._id} className="py-2.5 px-3 font-semibold text-[var(--text-primary)] text-center">
                          {p.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-secondary)]">
                    {groupedFeatures.map(([cat, items]) => (
                      <React.Fragment key={cat}>
                        <tr className="bg-[var(--bg-elevated)]/60">
                          <td colSpan={availablePlans.length + 1} className="py-2 px-3 font-semibold text-[var(--text-secondary)]">
                            {cat}
                          </td>
                        </tr>
                        {items.map((feat) => (
                          <tr key={feat.key}>
                            <td className="py-2 px-3 text-[var(--text-primary)]">
                              <div>{feat.displayName}</div>
                              {feat.configType === 'QUOTA' && (
                                <span className="text-[11px] text-[var(--text-muted)]">Usage-limited</span>
                              )}
                            </td>
                            {availablePlans.map((p) => {
                              const included = (p.enabledFeatures || []).includes(feat.key);
                              return (
                                <td key={p._id} className="py-2 px-3 text-center">
                                  {included ? (
                                    <Check className="w-4 h-4 text-[var(--success)] mx-auto" aria-label="Included" />
                                  ) : (
                                    <Minus className="w-4 h-4 text-[var(--text-muted)] mx-auto" aria-label="Not included" />
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ── SECTION G: BILLING HISTORY (TABBED) ── */}
      <section
        aria-labelledby="billing-history-heading"
        className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <h3 id="billing-history-heading" className="text-base font-semibold text-[var(--text-primary)]">
              Billing History
            </h3>
            <div className="inline-flex rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-0.5" role="tablist">
              {[
                { id: 'INVOICES', label: 'Invoices' },
                { id: 'PAYMENTS', label: 'Payment History' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={historyTab === t.id}
                  onClick={() => {
                    setHistoryTab(t.id);
                    setHistoryStatus('ALL');
                    setHistoryPage(1);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    historyTab === t.id
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => {
                  setHistorySearch(e.target.value);
                  setHistoryPage(1);
                }}
                placeholder={historyTab === 'INVOICES' ? 'Search invoice # or plan...' : 'Search reference or provider...'}
                className="h-8 pl-8 pr-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)]"
              />
            </div>

            <select
              aria-label="Filter billing history by status"
              value={historyStatus}
              onChange={(e) => {
                setHistoryStatus(e.target.value);
                setHistoryPage(1);
              }}
              className="h-8 px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All Statuses</option>
              {historyTab === 'INVOICES' ? (
                <>
                  <option value="PAID">Paid</option>
                  <option value="ISSUED">Issued</option>
                  <option value="OVERDUE">Overdue</option>
                  <option value="VOID">Void</option>
                </>
              ) : (
                <>
                  <option value="CAPTURED">Captured</option>
                  <option value="CREATED">Pending</option>
                  <option value="FAILED">Failed</option>
                  <option value="REFUNDED">Refunded</option>
                </>
              )}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          {historyTab === 'INVOICES' ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--border-primary)] text-left text-[var(--text-muted)]">
                  <th className="py-2.5 pr-3 font-medium">Invoice #</th>
                  <th className="py-2.5 pr-3 font-medium">Date</th>
                  <th className="py-2.5 pr-3 font-medium">Plan</th>
                  <th className="py-2.5 pr-3 font-medium">Billing Period</th>
                  <th className="py-2.5 pr-3 font-medium text-right">Tax</th>
                  <th className="py-2.5 pr-3 font-medium text-right">Total</th>
                  <th className="py-2.5 pr-3 font-medium">Status</th>
                  <th className="py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {pagedList.map((inv) => {
                  const taxSum =
                    (inv.taxConfig?.cgstAmount || 0) +
                    (inv.taxConfig?.sgstAmount || 0) +
                    (inv.taxConfig?.igstAmount || 0);
                  const isSandboxInv = Boolean(inv.isTestInvoice || inv.environment === 'SANDBOX');
                  return (
                    <tr key={inv._id} className="hover:bg-[var(--bg-hover)]/60">
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)] mm-tabular">
                        {inv.invoiceNumber}
                        {isSandboxInv && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] bg-amber-50 text-[var(--warning)] border border-amber-200">
                            Test
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">{formatReadableDate(inv.issuedAt)}</td>
                      <td className="py-2.5 pr-3 text-[var(--text-primary)]">
                        {inv.planName} ({getIntervalLabel(inv.billingInterval)})
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                        {inv.periodStart ? `${formatReadableDate(inv.periodStart)} – ${formatReadableDate(inv.periodEnd)}` : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-[var(--text-secondary)] mm-tabular">
                        {formatCurrency(taxSum, inv.currency)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-[var(--text-primary)] mm-tabular">
                        {formatCurrency(inv.totalAmount, inv.currency)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                            inv.status === 'PAID'
                              ? 'bg-emerald-50 text-[var(--success)]'
                              : inv.status === 'OVERDUE'
                                ? 'bg-red-50 text-[var(--danger)]'
                                : 'bg-amber-50 text-[var(--warning)]'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await saasBillingService.downloadInvoice(
                                inv._id,
                                `${inv.invoiceNumber || 'saas-invoice'}.html`
                              );
                            } catch (err) {
                              showNotice('error', err.message || 'Failed to download invoice');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[var(--accent-primary)] font-medium hover:underline cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Download</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {pagedList.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-xs text-[var(--text-muted)]">
                      No matching invoices found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--border-primary)] text-left text-[var(--text-muted)]">
                  <th className="py-2.5 pr-3 font-medium">Date</th>
                  <th className="py-2.5 pr-3 font-medium">Reference</th>
                  <th className="py-2.5 pr-3 font-medium">Provider</th>
                  <th className="py-2.5 pr-3 font-medium">Mode</th>
                  <th className="py-2.5 pr-3 font-medium text-right">Amount</th>
                  <th className="py-2.5 pr-3 font-medium">Status</th>
                  <th className="py-2.5 font-medium text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {pagedList.map((pay) => {
                  const isSandboxPay = Boolean(pay.isTestTransaction || pay.environment === 'SANDBOX' || pay.provider === 'SANDBOX');
                  return (
                    <tr key={pay._id} className="hover:bg-[var(--bg-hover)]/60">
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                        {formatReadableDate(pay.paidAt || pay.createdAt)}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                        {pay.providerPaymentId || pay.providerOrderId || String(pay._id).slice(-8)}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">{pay.provider}</td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                            isSandboxPay ? 'bg-amber-50 text-[var(--warning)]' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {isSandboxPay ? 'Test (Sandbox)' : 'Live'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-[var(--text-primary)] mm-tabular">
                        {formatCurrency(pay.amount, pay.currency)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                            pay.status === 'CAPTURED'
                              ? 'bg-emerald-50 text-[var(--success)]'
                              : pay.status === 'FAILED'
                                ? 'bg-red-50 text-[var(--danger)]'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {pay.status === 'CAPTURED' && <CheckCircle2 className="w-3 h-3" aria-hidden="true" />}
                          <span>{pay.status}</span>
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedTx(pay)}
                          className="inline-flex items-center gap-1 text-[var(--accent-primary)] font-medium hover:underline cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>View</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {pagedList.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-[var(--text-muted)]">
                      No matching payments found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-secondary)] text-xs text-[var(--text-secondary)]">
            <span className="mm-tabular">
              Page {historyPage} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={historyPage <= 1}
                onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-[var(--border-primary)] disabled:opacity-50 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={historyPage >= totalPages}
                onClick={() => setHistoryPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded border border-[var(--border-primary)] disabled:opacity-50 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ── SECTION H & I: BILLING INFORMATION & SUBSCRIPTION MANAGEMENT ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Section H: Billing Information */}
        <section
          aria-labelledby="billing-info-heading"
          className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 id="billing-info-heading" className="text-base font-semibold text-[var(--text-primary)]">
                Billing Information
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Used on future SaaS invoices. Historical invoices are preserved unchanged.
              </p>
            </div>
            {canManageSubscription && !editingProfile && (
              <button
                type="button"
                onClick={() => setEditingProfile(true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
          </div>

          {editingProfile ? (
            <form onSubmit={handleSaveBillingProfile} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[var(--text-secondary)] font-medium">Business / Gym Name</span>
                  <input
                    type="text"
                    required
                    value={profileForm.name}
                    onChange={(e) => setProfileForm((f) => ({ ...f, name: e.target.value }))}
                    className="mt-1 w-full h-9 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--text-secondary)] font-medium">GSTIN</span>
                  <input
                    type="text"
                    value={profileForm.gstin}
                    onChange={(e) => setProfileForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))}
                    placeholder="Optional"
                    className="mt-1 w-full h-9 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--text-secondary)] font-medium">Billing Email</span>
                  <input
                    type="email"
                    value={profileForm.contactEmail}
                    onChange={(e) => setProfileForm((f) => ({ ...f, contactEmail: e.target.value }))}
                    className="mt-1 w-full h-9 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--text-secondary)] font-medium">Billing Phone</span>
                  <input
                    type="text"
                    value={profileForm.contactPhone}
                    onChange={(e) => setProfileForm((f) => ({ ...f, contactPhone: e.target.value }))}
                    className="mt-1 w-full h-9 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[var(--text-secondary)] font-medium">Address</span>
                  <input
                    type="text"
                    value={profileForm.address}
                    onChange={(e) => setProfileForm((f) => ({ ...f, address: e.target.value }))}
                    className="mt-1 w-full h-9 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--text-secondary)] font-medium">City</span>
                  <input
                    type="text"
                    value={profileForm.city}
                    onChange={(e) => setProfileForm((f) => ({ ...f, city: e.target.value }))}
                    className="mt-1 w-full h-9 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--text-secondary)] font-medium">State</span>
                  <input
                    type="text"
                    value={profileForm.state}
                    onChange={(e) => setProfileForm((f) => ({ ...f, state: e.target.value }))}
                    className="mt-1 w-full h-9 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="h-8 px-3 rounded-md border border-[var(--border-primary)] text-[var(--text-secondary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-8 px-3.5 rounded-md bg-[var(--accent-solid)] text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  Save Details
                </button>
              </div>
            </form>
          ) : (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-[var(--text-muted)]">Registered Name</dt>
                <dd className="font-medium text-[var(--text-primary)] mt-0.5">{profileForm.name || '—'}</dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">GSTIN</dt>
                <dd className="font-medium text-[var(--text-primary)] mt-0.5">{profileForm.gstin || 'Not provided'}</dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Billing Email</dt>
                <dd className="font-medium text-[var(--text-primary)] mt-0.5">{profileForm.contactEmail || '—'}</dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Billing Phone</dt>
                <dd className="font-medium text-[var(--text-primary)] mt-0.5">{profileForm.contactPhone || '—'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[var(--text-muted)]">Address &amp; Place of Supply</dt>
                <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                  {[profileForm.address, profileForm.city, profileForm.state].filter(Boolean).join(', ') || '—'}
                </dd>
              </div>
            </dl>
          )}
        </section>

        {/* Section I: Subscription Management */}
        <section
          ref={managementSectionRef}
          aria-labelledby="sub-management-heading"
          className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)] flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <h3 id="sub-management-heading" className="text-base font-semibold text-[var(--text-primary)]">
              Subscription Management
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Manage plan changes, scheduled renewals, or cancellation. Cancelling retains all member, biometric, and financial records safely.
            </p>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={() => plansSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
                className="w-full p-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-left flex items-center justify-between text-xs cursor-pointer"
              >
                <div>
                  <div className="font-semibold text-[var(--text-primary)]">Change Plan or Billing Cycle</div>
                  <div className="text-[var(--text-muted)] mt-0.5">Upgrade immediately or schedule a downgrade for period end</div>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
              </button>

              {(sub?.cancelAtPeriodEnd || overview?.scheduledPlan) && canManageSubscription && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleWithdrawScheduled}
                  className="w-full p-3 rounded-md border border-amber-200 bg-amber-50 hover:bg-amber-100 text-left flex items-center justify-between text-xs cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-amber-900">Withdraw Scheduled Change</div>
                    <div className="text-amber-800 mt-0.5">Keep your current {currentPlan?.name} plan active</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-amber-800" />
                </button>
              )}

              {canManageSubscription && sub && !['CANCELLED', 'EXPIRED'].includes(sub.status) && !sub.cancelAtPeriodEnd && (
                <button
                  type="button"
                  onClick={() => setShowCancelModal(true)}
                  className="w-full p-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:border-red-300 hover:bg-red-50/40 text-left flex items-center justify-between text-xs cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-[var(--danger)]">Cancel Subscription</div>
                    <div className="text-[var(--text-muted)] mt-0.5">Review effective dates and data retention policy before cancelling</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[var(--danger)]" />
                </button>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* ── UPGRADE / DOWNGRADE / CHECKOUT REVIEW MODAL ── */}
      {reviewModal.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="plan-review-title"
          onClick={() => !busy && setReviewModal({ open: false, loading: false, preview: null, error: '' })}
        >
          <div
            className="w-full max-w-lg rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 id="plan-review-title" className="text-base font-semibold text-[var(--text-primary)]">
                {reviewModal.preview?.actionLabel || 'Review Plan Change'}
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => setReviewModal({ open: false, loading: false, preview: null, error: '' })}
                className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {reviewModal.loading ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">Calculating pricing and eligibility...</div>
            ) : reviewModal.error ? (
              <div className="p-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-800">{reviewModal.error}</div>
            ) : reviewModal.preview ? (
              <div className="space-y-4 text-xs">
                <div className="p-3.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Plan Change</span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {reviewModal.preview.currentPlan?.name || 'None'} &rarr; {reviewModal.preview.targetPlan?.name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Billing Cycle</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {getIntervalLabel(reviewModal.preview.targetBillingInterval)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Effective Date</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {formatReadableDate(reviewModal.preview.effectiveDate)}
                    </span>
                  </div>
                  {!reviewModal.preview.isScheduledDowngrade && (
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">New Renewal Date</span>
                      <span className="font-medium text-[var(--text-primary)]">
                        {formatReadableDate(reviewModal.preview.newPeriodEnd)}
                      </span>
                    </div>
                  )}
                </div>

                {!reviewModal.preview.eligible && (
                  <div className="p-3.5 rounded-md border border-red-200 bg-red-50 space-y-2 text-red-900">
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-[var(--danger)]" />
                      <span>Downgrade Blocked — Usage Exceeds Target Limits</span>
                    </div>
                    <p className="text-red-800">
                      Reduce usage below the target plan limits before downgrading. Existing data is never deleted automatically.
                    </p>
                    <ul className="space-y-1">
                      {reviewModal.preview.exceededLimits.map((lim) => (
                        <li key={lim.resource} className="flex items-center justify-between">
                          <span>
                            {lim.label}: <strong>{lim.current}</strong> used / <strong>{lim.limit}</strong> allowed
                          </span>
                          {onNavigate && (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewModal({ open: false, loading: false, preview: null, error: '' });
                                onNavigate(lim.route);
                              }}
                              className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                            >
                              Manage &rarr;
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {!reviewModal.preview.isScheduledDowngrade && (
                  <div className="p-3.5 rounded-md border border-[var(--border-primary)] space-y-1.5 mm-tabular">
                    <div className="flex justify-between text-[var(--text-secondary)]">
                      <span>Plan Price</span>
                      <span>{formatCurrency(reviewModal.preview.pricing.subtotal, reviewModal.preview.pricing.currency)}</span>
                    </div>
                    {reviewModal.preview.pricing.discountAmount > 0 && (
                      <div className="flex justify-between text-[var(--success)]">
                        <span>Discount</span>
                        <span>-{formatCurrency(reviewModal.preview.pricing.discountAmount, reviewModal.preview.pricing.currency)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-[var(--text-secondary)]">
                      <span>
                        GST ({reviewModal.preview.pricing.taxBreakdown?.gstEnabled ? `${reviewModal.preview.pricing.taxBreakdown.gstRatePercent}%` : 'Exempt'})
                      </span>
                      <span>{formatCurrency(reviewModal.preview.pricing.taxBreakdown?.totalTax || 0, reviewModal.preview.pricing.currency)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-[var(--border-secondary)] text-sm font-semibold text-[var(--text-primary)]">
                      <span>Total Payable</span>
                      <span>{formatCurrency(reviewModal.preview.pricing.totalPayable, reviewModal.preview.pricing.currency)}</span>
                    </div>
                  </div>
                )}

                {reviewModal.preview.newlyUnlockedFeatures?.length > 0 && (
                  <div>
                    <div className="font-semibold text-[var(--text-primary)] mb-1">Newly Unlocked Features</div>
                    <div className="flex flex-wrap gap-1.5">
                      {reviewModal.preview.newlyUnlockedFeatures.slice(0, 6).map((f) => (
                        <span key={f} className="px-2 py-0.5 rounded bg-emerald-50 text-[var(--success)] border border-emerald-200">
                          {featureNameMap[f] || f}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {reviewModal.preview.removedFeatures?.length > 0 && (
                  <div>
                    <div className="font-semibold text-[var(--warning)] mb-1">Features Becoming Unavailable</div>
                    <div className="flex flex-wrap gap-1.5">
                      {reviewModal.preview.removedFeatures.slice(0, 6).map((f) => (
                        <span key={f} className="px-2 py-0.5 rounded bg-amber-50 text-[var(--warning)] border border-amber-200">
                          {featureNameMap[f] || f}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-[var(--text-muted)]">{reviewModal.preview.pricing.prorationPolicy}</p>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setReviewModal({ open: false, loading: false, preview: null, error: '' })}
                    className="h-9 px-4 rounded-lg border border-[var(--border-primary)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy || !reviewModal.preview.eligible}
                    onClick={handleConfirmPlanAction}
                    className="h-9 px-4 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {busy
                      ? 'Processing...'
                      : reviewModal.preview.isScheduledDowngrade
                        ? 'Schedule Downgrade'
                        : 'Proceed to Payment'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ── SANDBOX TEST CONFIRMATION MODAL ── */}
      {sandboxOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">Sandbox Test Payment</h3>
              <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-[var(--warning)] border border-amber-200">
                Test Mode
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Test payment — No real money charged. Confirming will activate <strong>{sandboxOrder.planName}</strong> ({getIntervalLabel(sandboxOrder.interval)}) for{' '}
              <strong className="mm-tabular">{formatCurrency(sandboxOrder.amount, sandboxOrder.currency)}</strong> in sandbox mode.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setSandboxOrder(null)}
                className="h-9 px-3.5 rounded-lg border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmSandboxPayment}
                className="h-9 px-4 rounded-lg bg-[var(--accent-solid)] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Confirming...' : 'Confirm Test Payment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── STRUCTURED CANCELLATION MODAL ── */}
      {showCancelModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-sub-title"
        >
          <div className="w-full max-w-md rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 shadow-xl space-y-4">
            <h3 id="cancel-sub-title" className="text-base font-semibold text-[var(--text-primary)]">
              Cancel Subscription
            </h3>
            <div className="p-3 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Current Plan</span>
                <span className="font-semibold text-[var(--text-primary)]">{currentPlan?.name || 'Subscription'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Current Period Ends</span>
                <span className="font-semibold text-[var(--text-primary)]">{formatReadableDate(sub?.currentPeriodEnd)}</span>
              </div>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              If you cancel at period end, your access continues until <strong>{formatReadableDate(sub?.currentPeriodEnd)}</strong>. Your gym members, attendance, biometric mappings, and financial records are preserved and you can reactivate anytime.
            </p>
            <textarea
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancellation (optional)"
              className="w-full rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-3 text-xs text-[var(--text-primary)]"
            />
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="h-9 px-3.5 rounded-lg border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] cursor-pointer"
              >
                Keep Subscription
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCancelSubscription(false)}
                className="h-9 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-xs font-semibold text-white cursor-pointer"
              >
                Cancel at Period End
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCancelSubscription(true)}
                className="h-9 px-3.5 rounded-lg bg-[var(--danger)] hover:opacity-90 text-xs font-semibold text-white cursor-pointer"
              >
                Cancel Immediately
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── TRANSACTION DETAILS MODAL ── */}
      {selectedTx && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedTx(null)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 shadow-xl space-y-3 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">Transaction Details</h3>
              <button type="button" onClick={() => setSelectedTx(null)} className="text-[var(--text-muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="space-y-2 pt-2 border-t border-[var(--border-secondary)]">
              <div className="flex justify-between">
                <dt className="text-[var(--text-muted)]">Order ID</dt>
                <dd className="font-mono text-[var(--text-primary)]">{selectedTx.providerOrderId || '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--text-muted)]">Payment ID</dt>
                <dd className="font-mono text-[var(--text-primary)]">{selectedTx.providerPaymentId || '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--text-muted)]">Amount</dt>
                <dd className="font-semibold text-[var(--text-primary)] mm-tabular">
                  {formatCurrency(selectedTx.amount, selectedTx.currency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--text-muted)]">Provider / Mode</dt>
                <dd className="text-[var(--text-primary)]">
                  {selectedTx.provider} ({selectedTx.environment || 'LIVE'})
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--text-muted)]">Status</dt>
                <dd className="font-semibold text-[var(--text-primary)]">{selectedTx.status}</dd>
              </div>
              {selectedTx.failureReason && (
                <div className="flex justify-between">
                  <dt className="text-[var(--text-muted)]">Failure Reason</dt>
                  <dd className="text-[var(--danger)]">{selectedTx.failureReason}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
