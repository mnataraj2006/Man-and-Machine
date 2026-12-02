import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Building2, Plus, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import saasBillingService from '../../services/saasBillingService';

export default function PlatformBillingAdmin() {
  const [analytics, setAnalytics] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [showNewPlan, setShowNewPlan] = useState(false);
  const [planForm, setPlanForm] = useState({
    code: '',
    name: '',
    description: '',
    monthly: 2999,
    quarterly: 7999,
    annual: 29999,
    trialDays: 14,
    maxBranches: 2,
    maxActiveMembers: 500,
    maxBiometricDevices: 4,
  });

  const showNotice = useCallback((type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, tRes, pRes] = await Promise.all([
        saasBillingService.getPlatformAnalytics(),
        saasBillingService.listPlatformTenants(),
        saasBillingService.listAllPlans(),
      ]);
      setAnalytics(aRes);
      setTenants(tRes.tenants || []);
      setPlans(pRes.plans || []);
    } catch (err) {
      showNotice('error', err.message || 'Failed to load platform SaaS admin');
    } finally {
      setLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreatePlan = async (e) => {
    e.preventDefault();
    try {
      await saasBillingService.createPlan({
        code: planForm.code,
        name: planForm.name,
        description: planForm.description,
        pricing: {
          monthly: Number(planForm.monthly),
          quarterly: Number(planForm.quarterly),
          annual: Number(planForm.annual),
          currency: 'INR',
        },
        trialDays: Number(planForm.trialDays),
        limits: {
          maxBranches: Number(planForm.maxBranches),
          maxActiveMembers: Number(planForm.maxActiveMembers),
          maxEmployees: 25,
          maxBiometricDevices: Number(planForm.maxBiometricDevices),
          maxStorageMb: 5120,
        },
        status: 'PUBLISHED',
        isPublic: true,
      });
      setShowNewPlan(false);
      showNotice('success', 'SaaS plan created and published.');
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Failed to create plan');
    }
  };

  const handleSuspend = async (subId) => {
    try {
      await saasBillingService.suspendSubscription(subId, { reason: 'Suspended via Platform Admin' });
      showNotice('success', 'Tenant subscription suspended.');
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Failed to suspend');
    }
  };

  const handleReactivate = async (subId) => {
    try {
      await saasBillingService.reactivateSubscription(subId, { reason: 'Reactivated via Platform Admin' });
      showNotice('success', 'Tenant subscription reactivated.');
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Failed to reactivate');
    }
  };

  const handleExtendTrial = async (subId) => {
    try {
      await saasBillingService.extendTrial(subId, { extraDays: 7, reason: 'Platform admin 7-day extension' });
      showNotice('success', 'Trial extended by 7 days.');
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Failed to extend trial');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="mm-page-title text-2xl sm:text-3xl">PLATFORM SAAS ADMINISTRATION</h2>
          <p className="text-xs sm:text-sm text-[#B8B8B8] mt-1">
            Platform-owner console for SaaS revenue analytics, dynamic plans, and tenant lifecycle control.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#181818] px-3.5 py-2 text-xs font-bold uppercase text-[#D0D0D0]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowNewPlan((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white"
          >
            <Plus className="h-4 w-4" /> Create Plan
          </button>
        </div>
      </div>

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

      {analytics && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-4">
            <span className="text-[11px] uppercase text-[#888] flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-[#EB3E2E]" /> Total Gyms
            </span>
            <div className="mt-1 text-2xl font-bold font-mono text-white">{analytics.totalGyms}</div>
            <div className="text-[11px] text-[#9A9A9A]">
              Active: {analytics.statusCounts?.ACTIVE || 0} • Trial: {analytics.statusCounts?.TRIALING || 0}
            </div>
          </div>
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-4">
            <span className="text-[11px] uppercase text-[#888] flex items-center gap-1.5">
              <BarChart3 className="h-3.5 w-3.5 text-emerald-400" /> MRR / ARR
            </span>
            <div className="mt-1 text-2xl font-bold font-mono text-emerald-400">₹{analytics.mrr}</div>
            <div className="text-[11px] text-[#9A9A9A]">ARR: ₹{analytics.arr}</div>
          </div>
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-4">
            <span className="text-[11px] uppercase text-[#888] flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-400" /> Collected Revenue
            </span>
            <div className="mt-1 text-2xl font-bold font-mono text-white">₹{analytics.collectedRevenue}</div>
            <div className="text-[11px] text-[#9A9A9A]">Refunded: ₹{analytics.refundedTotal}</div>
          </div>
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-4">
            <span className="text-[11px] uppercase text-[#888] flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-amber-400" /> Past Due / Suspended
            </span>
            <div className="mt-1 text-2xl font-bold font-mono text-amber-400">
              {(analytics.statusCounts?.PAST_DUE || 0) + (analytics.statusCounts?.GRACE_PERIOD || 0)} /{' '}
              {analytics.statusCounts?.SUSPENDED || 0}
            </div>
            <div className="text-[11px] text-[#9A9A9A]">
              Outstanding: ₹{analytics.outstandingInvoicesAmount}
            </div>
          </div>
        </div>
      )}

      {showNewPlan && (
        <form onSubmit={handleCreatePlan} className="rounded-2xl border border-[#2B2B2B] bg-[#141414] p-5 space-y-4">
          <h3 className="text-sm font-bold uppercase text-white">Create SaaS Plan</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <input
              required
              placeholder="Code (e.g. GROWTH)"
              value={planForm.code}
              onChange={(e) => setPlanForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
              className="rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
            />
            <input
              required
              placeholder="Plan Name"
              value={planForm.name}
              onChange={(e) => setPlanForm((f) => ({ ...f, name: e.target.value }))}
              className="rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
            />
            <input
              type="number"
              placeholder="Monthly Price (INR)"
              value={planForm.monthly}
              onChange={(e) => setPlanForm((f) => ({ ...f, monthly: e.target.value }))}
              className="rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewPlan(false)} className="rounded-xl border border-[#303030] px-4 py-2 text-xs text-[#B8B8B8]">
              Cancel
            </button>
            <button type="submit" className="rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white">
              Publish Plan
            </button>
          </div>
        </form>
      )}

      {/* Tenants Table */}
      <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3">
        <h3 className="text-sm font-bold uppercase text-white">Gym Tenants &amp; Subscriptions ({plans.length} Plans)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#262626] text-left text-[#888]">
                <th className="py-2">Gym Name</th>
                <th className="py-2">Plan</th>
                <th className="py-2">Status</th>
                <th className="py-2">Usage (Members/Branches)</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {tenants.map((t) => (
                <tr key={t._id} className="border-b border-[#202020]">
                  <td className="py-2.5">
                    <div className="font-semibold text-white">{t.name}</div>
                    <div className="text-[11px] font-mono text-[#777]">{t.slug}</div>
                  </td>
                  <td className="py-2.5">{t.subscription?.planId?.name || 'Legacy / Unassigned'}</td>
                  <td className="py-2.5 font-mono">{t.subscription?.status || t.status}</td>
                  <td className="py-2.5 font-mono">
                    {t.usage?.activeMembers || 0} / {t.usage?.branches || 0}
                  </td>
                  <td className="py-2.5 text-right space-x-2">
                    {t.subscription?._id && t.subscription?.status === 'TRIALING' && (
                      <button
                        type="button"
                        onClick={() => handleExtendTrial(t.subscription._id)}
                        className="rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-amber-300"
                      >
                        +7d Trial
                      </button>
                    )}
                    {t.subscription?._id && t.subscription?.status !== 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => handleSuspend(t.subscription._id)}
                        className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-400"
                      >
                        Suspend
                      </button>
                    )}
                    {t.subscription?._id && t.subscription?.status === 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => handleReactivate(t.subscription._id)}
                        className="rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[11px] text-emerald-400"
                      >
                        Reactivate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
