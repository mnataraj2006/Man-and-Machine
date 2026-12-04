import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import saasBillingService from '../../services/saasBillingService';
import authService from '../../services/auth.js';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';

export default function SubscriptionBilling() {
  const currentUser = authService.getUser();
  const canManageSubscription =
    ['GYM_OWNER', 'ADMIN'].includes(currentUser?.role) ||
    (Array.isArray(currentUser?.effectivePermissions) &&
      currentUser.effectivePermissions.includes('subscription.manage')) ||
    (Array.isArray(currentUser?.customRole?.permissions) &&
      currentUser.customRole.permissions.includes('subscription.manage'));
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState(null);
  const [interval, setInterval] = useState('MONTHLY');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelModal, setShowCancelModal] = useState(false);

  const showNotice = useCallback((type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 5000);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await saasBillingService.getOverview();
      setOverview(data);
    } catch (err) {
      showNotice('error', err.message || 'Failed to load SaaS billing overview');
    } finally {
      setLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCheckout = async (planId) => {
    setBusy(true);
    try {
      const orderRes = await saasBillingService.createCheckoutOrder({
        planId,
        billingInterval: interval,
      });

      if (orderRes.order?.provider === 'RAZORPAY' && window.Razorpay) {
        const rzp = new window.Razorpay({
          key: orderRes.order.publicKeyId,
          amount: orderRes.order.amountPaise,
          currency: orderRes.order.currency,
          name: `${DEFAULT_SAAS_BRAND.appName} SaaS`,
          description: `${orderRes.plan?.name || 'SaaS'} (${interval})`,
          order_id: orderRes.order.orderId,
          handler: async (response) => {
            await saasBillingService.verifyCheckoutPayment({
              orderId: response.razorpay_order_id,
              paymentId: response.razorpay_payment_id,
              signature: response.razorpay_signature,
            });
            showNotice('success', 'Subscription payment verified and activated!');
            loadData();
          },
        });
        rzp.open();
      } else {
        showNotice(
          'success',
          `Checkout order ${orderRes.order?.orderId} created (${orderRes.order?.provider}). Complete payment via gateway or webhook.`
        );
        loadData();
      }
    } catch (err) {
      showNotice('error', err.message || 'Failed to start checkout');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (immediate) => {
    setBusy(true);
    try {
      await saasBillingService.cancelSubscription({ immediate, reason: cancelReason });
      setShowCancelModal(false);
      setCancelReason('');
      showNotice('success', 'Subscription cancellation processed.');
      loadData();
    } catch (err) {
      showNotice('error', err.message || 'Failed to cancel subscription');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="p-6 text-sm text-[#9CA0A8]">Loading SaaS subscription &amp; billing...</div>
    );
  }

  const ent = overview?.entitlements || {};
  const sub = ent.subscription || null;
  const plan = ent.plan || null;
  const usage = ent.usage || {};
  const limits = ent.limits || {};
  const isSuspended = ent.status === 'SUSPENDED';

  const usageRows = [
    { label: 'Branches', current: usage.branches || 0, max: limits.maxBranches ?? -1 },
    { label: 'Active Members', current: usage.activeMembers || 0, max: limits.maxActiveMembers ?? -1 },
    { label: 'Employees', current: usage.employees || 0, max: limits.maxEmployees ?? -1 },
    { label: 'Biometric Devices', current: usage.biometricDevices || 0, max: limits.maxBiometricDevices ?? -1 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="mm-page-title text-2xl sm:text-3xl">SUBSCRIPTION &amp; SAAS BILLING</h2>
          <p className="text-xs sm:text-sm text-[#9CA0A8] mt-1">
            Manage your {DEFAULT_SAAS_BRAND.appName} platform plan, usage limits, invoices, and renewals.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-2 rounded-xl border border-[#2A2A32] bg-[#16161A] px-4 py-2 text-xs font-bold uppercase text-[#D0D0D0] hover:border-[#F24B3D]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {toast && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
            toast.type === 'error'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          {toast.message}
        </div>
      )}

      {isSuspended && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-6 w-6 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold uppercase text-rose-300">Subscription Suspended — Account Recovery</h3>
              <p className="text-xs text-rose-200/80 mt-1">
                Your SaaS subscription is currently suspended. All member, biometric, and financial data is safely preserved. Renew a plan below to restore full access immediately.
              </p>
            </div>
          </div>
        </div>
      )}

      {!loading && !overview && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-rose-200">Unable to load subscription billing details</h3>
            <p className="text-xs text-rose-200/80 mt-1">
              {canManageSubscription
                ? 'Please retry loading your SaaS subscription overview.'
                : 'Only gym owners or administrators can manage SaaS subscription billing.'}
            </p>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Current Subscription Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[11px] uppercase tracking-wider text-[#8C8C8C]">Current Plan</span>
              <h3 className="text-xl font-bold text-white flex items-center gap-2 mt-0.5">
                {plan?.name || (ent.isLegacyUnassigned ? 'Legacy Gym Arrangement' : 'No Plan Assigned')}
                <span className="rounded-full border border-[#343434] bg-[#1E1E24] px-2.5 py-0.5 text-[11px] font-mono uppercase text-[#F24B3D]">
                  {ent.status}
                </span>
              </h3>
            </div>
            {typeof overview?.trialDaysRemaining === 'number' && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300 font-semibold">
                {overview.trialDaysRemaining} trial day(s) remaining
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#1A1A1A] p-3">
              <span className="text-[#888] block uppercase text-[11px]">Interval</span>
              <span className="font-mono text-white">{sub?.billingInterval || '—'}</span>
            </div>
            <div className="rounded-xl bg-[#1A1A1A] p-3">
              <span className="text-[#888] block uppercase text-[11px]">Period Start</span>
              <span className="font-mono text-white">
                {sub?.currentPeriodStart ? new Date(sub.currentPeriodStart).toLocaleDateString() : '—'}
              </span>
            </div>
            <div className="rounded-xl bg-[#1A1A1A] p-3">
              <span className="text-[#888] block uppercase text-[11px]">Next Billing / End</span>
              <span className="font-mono text-white">
                {sub?.nextBillingDate ? new Date(sub.nextBillingDate).toLocaleDateString() : '—'}
              </span>
            </div>
            <div className="rounded-xl bg-[#1A1A1A] p-3">
              <span className="text-[#888] block uppercase text-[11px]">Outstanding</span>
              <span className="font-mono text-white">{overview?.outstandingInvoices?.length || 0} invoice(s)</span>
            </div>
          </div>

          {canManageSubscription && sub && !['CANCELLED', 'EXPIRED'].includes(sub.status) && (
            <div className="flex flex-wrap gap-2 pt-2">
              {plan?._id && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleCheckout(plan._id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#d63425]"
                >
                  <CreditCard className="h-3.5 w-3.5" /> Renew / Pay Now
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCancelModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#343434] bg-[#1D1D1D] px-4 py-2 text-xs font-semibold text-[#9CA0A8] hover:border-rose-500/40 hover:text-rose-300"
              >
                <XCircle className="h-3.5 w-3.5" /> Cancel Subscription
              </button>
            </div>
          )}
        </div>

        {/* Usage vs Limits */}
        <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#9CA0A8]">Usage &amp; Plan Limits</h4>
          {usageRows.map((row) => {
            const pct = row.max > 0 ? Math.min(100, Math.round((row.current / row.max) * 100)) : 0;
            return (
              <div key={row.label} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#CFCFCF]">{row.label}</span>
                  <span className="font-mono text-[#9A9A9A]">
                    {row.current} / {row.max < 0 ? 'Unlimited' : row.max}
                  </span>
                </div>
                {row.max > 0 && (
                  <div className="h-1.5 w-full rounded-full bg-[#242424] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        pct >= 100 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-400' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
          {(ent.warnings || []).map((w) => (
            <div key={w.resource} className="flex items-start gap-2 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" /> {w.message}
            </div>
          ))}
        </div>
      </div>

      {/* Available Plans */}
      <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#F24B3D]" /> Available SaaS Plans
          </h3>
          <div className="inline-flex flex-wrap rounded-xl border border-[#2A2A32] bg-[#1B1B1B] p-1 text-xs">
            {['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'].map((intv) => (
              <button
                key={intv}
                type="button"
                onClick={() => setInterval(intv)}
                className={`rounded-lg px-3 py-1 font-bold uppercase ${
                  interval === intv ? 'bg-[#D62E1F] text-white' : 'text-[#9A9A9A]'
                }`}
              >
                {intv}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {(overview?.availablePlans || []).map((p) => {
            const price =
              interval === 'ANNUAL'
                ? p.pricing?.annual
                : interval === 'HALF_YEARLY'
                  ? p.pricing?.halfYearly
                  : interval === 'QUARTERLY'
                    ? p.pricing?.quarterly
                    : p.pricing?.monthly;
            const isCurrent = plan?._id === p._id;
            return (
              <div
                key={p._id}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-4 ${
                  isCurrent ? 'border-[#F24B3D] bg-[#D62E1F]/5' : 'border-[#2B2B2B] bg-[#16161A]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-white">{p.name}</span>
                    {isCurrent && (
                      <span className="text-[11px] font-bold uppercase text-[#F24B3D]">Current</span>
                    )}
                  </div>
                  <div className="text-2xl font-bold font-mono text-white">
                    {p.pricing?.currency || 'INR'} {price}
                    <span className="text-xs font-normal text-[#888]"> / {interval.toLowerCase()}</span>
                  </div>
                  <p className="text-xs text-[#9A9A9A]">{p.description}</p>
                  <div className="text-[11px] text-[#CFCFCF] space-y-1 pt-2 border-t border-[#2A2A32]">
                    <div>Branches: {p.limits?.maxBranches < 0 ? 'Unlimited' : p.limits?.maxBranches}</div>
                    <div>Members: {p.limits?.maxActiveMembers < 0 ? 'Unlimited' : p.limits?.maxActiveMembers}</div>
                    <div>Devices: {p.limits?.maxBiometricDevices < 0 ? 'Unlimited' : p.limits?.maxBiometricDevices}</div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleCheckout(p._id)}
                  className="w-full rounded-xl bg-[#D62E1F] py-2 text-xs font-bold uppercase text-white hover:bg-[#d63425] disabled:opacity-50"
                >
                  {isCurrent ? 'Renew Plan' : 'Select / Upgrade'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Invoices & Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#9CA0A8]">SaaS Invoices</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#2A2A32] text-left text-[#888]">
                  <th className="py-2">Invoice #</th>
                  <th className="py-2">Plan</th>
                  <th className="py-2">Amount</th>
                  <th className="py-2">Status</th>
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody>
                {(overview?.invoices || []).map((inv) => (
                  <tr key={inv._id} className="border-b border-[#1E1E24]">
                    <td className="py-2 font-mono">{inv.invoiceNumber}</td>
                    <td className="py-2">{inv.planName}</td>
                    <td className="py-2 font-mono">{inv.currency} {inv.totalAmount}</td>
                    <td className="py-2">{inv.status}</td>
                    <td className="py-2 text-right">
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
                        className="inline-flex items-center gap-1 text-[#F24B3D] hover:underline cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" /> Download
                      </button>
                    </td>
                  </tr>
                ))}
                {(overview?.invoices || []).length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-[#777]">No SaaS invoices yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#9CA0A8]">SaaS Payment History</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#2A2A32] text-left text-[#888]">
                  <th className="py-2">Order ID</th>
                  <th className="py-2">Amount</th>
                  <th className="py-2">Provider</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.payments || []).map((pay) => (
                  <tr key={pay._id} className="border-b border-[#1E1E24]">
                    <td className="py-2 font-mono">{pay.providerOrderId || pay._id}</td>
                    <td className="py-2 font-mono">{pay.currency} {pay.amount}</td>
                    <td className="py-2">{pay.provider}</td>
                    <td className="py-2">
                      <span className="inline-flex items-center gap-1">
                        {pay.status === 'CAPTURED' && <CheckCircle2 className="h-3 w-3 text-emerald-400" />}
                        {pay.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {(overview?.payments || []).length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-[#777]">No SaaS payments recorded yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#2B2B2B] bg-[#141414] p-6 space-y-4">
            <h3 className="text-sm font-bold uppercase text-white">Cancel SaaS Subscription</h3>
            <p className="text-xs text-[#9A9A9A]">
              Your gym data, members, attendance, and biometric mappings will be preserved during the retention window.
            </p>
            <textarea
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancellation (optional)"
              className="w-full rounded-xl border border-[#2A2A32] bg-[#1C1C1C] p-3 text-xs text-white"
            />
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="rounded-xl border border-[#343434] px-3.5 py-2 text-xs text-[#9CA0A8]"
              >
                Keep Plan
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCancel(false)}
                className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold uppercase text-white"
              >
                Cancel at Period End
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCancel(true)}
                className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold uppercase text-white"
              >
                Cancel Immediately
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
