import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Building2, Check, Edit3, Plus, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import saasBillingService from '../../services/saasBillingService';
import platformService from '../../services/platformService';

const EMPTY_PLAN_FORM = {
  _id: null,
  code: '',
  name: '',
  description: '',
  monthly: 2999,
  quarterly: 7999,
  annual: 29999,
  trialDays: 14,
  maxBranches: 2,
  maxActiveMembers: 500,
  maxEmployees: 25,
  maxBiometricDevices: 4,
  maxStorageMb: 5120,
  status: 'PUBLISHED',
  isPublic: true,
  enabledFeatures: ['EMAIL_NOTIFICATIONS', 'EMPLOYEE_MANAGEMENT', 'TRAINER_MANAGEMENT'],
};

export default function PlatformBillingAdmin() {
  const [analytics, setAnalytics] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [plans, setPlans] = useState([]);
  const [featureCatalog, setFeatureCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planForm, setPlanForm] = useState(EMPTY_PLAN_FORM);

  const showNotice = useCallback((type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, tRes, pRes, fRes] = await Promise.all([
        saasBillingService.getPlatformAnalytics(),
        saasBillingService.listPlatformTenants(),
        saasBillingService.listAllPlans(),
        platformService.getFeatureCatalog().catch(() => ({ features: [] })),
      ]);
      setAnalytics(aRes);
      setTenants(tRes.tenants || []);
      setPlans(pRes.plans || []);
      setFeatureCatalog(fRes.features || []);
    } catch (err) {
      showNotice('error', err.message || 'Failed to load platform SaaS admin');
    } finally {
      setLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openCreatePlan = () => {
    setPlanForm({ ...EMPTY_PLAN_FORM });
    setShowPlanModal(true);
  };

  const openEditPlan = (p) => {
    setPlanForm({
      _id: p._id,
      code: p.code || '',
      name: p.name || '',
      description: p.description || '',
      monthly: p.pricing?.monthly ?? 0,
      quarterly: p.pricing?.quarterly ?? 0,
      annual: p.pricing?.annual ?? 0,
      trialDays: p.trialDays ?? 14,
      maxBranches: p.limits?.maxBranches ?? 1,
      maxActiveMembers: p.limits?.maxActiveMembers ?? 250,
      maxEmployees: p.limits?.maxEmployees ?? 10,
      maxBiometricDevices: p.limits?.maxBiometricDevices ?? 2,
      maxStorageMb: p.limits?.maxStorageMb ?? 1024,
      status: p.status || 'PUBLISHED',
      isPublic: p.isPublic !== false,
      enabledFeatures: Array.isArray(p.enabledFeatures) ? [...p.enabledFeatures] : [],
    });
    setShowPlanModal(true);
  };

  const toggleFeature = (key) => {
    setPlanForm((f) => {
      const exists = f.enabledFeatures.includes(key);
      return {
        ...f,
        enabledFeatures: exists
          ? f.enabledFeatures.filter((k) => k !== key)
          : [...f.enabledFeatures, key],
      };
    });
  };

  const handleSavePlan = async (e) => {
    e.preventDefault();
    try {
      const payload = {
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
          maxEmployees: Number(planForm.maxEmployees),
          maxBiometricDevices: Number(planForm.maxBiometricDevices),
          maxStorageMb: Number(planForm.maxStorageMb),
        },
        enabledFeatures: planForm.enabledFeatures,
        status: planForm.status,
        isPublic: Boolean(planForm.isPublic),
      };

      if (planForm._id) {
        await saasBillingService.updatePlan(planForm._id, payload);
        showNotice('success', `Plan "${planForm.name}" updated.`);
      } else {
        await saasBillingService.createPlan(payload);
        showNotice('success', `Plan "${planForm.name}" created.`);
      }
      setShowPlanModal(false);
      loadAll();
    } catch (err) {
      showNotice('error', err.message || 'Failed to save plan');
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
          <h2 className="mm-page-title text-2xl sm:text-3xl">PLANS, FEATURES &amp; SUBSCRIPTIONS</h2>
          <p className="text-xs sm:text-sm text-[#B8B8B8] mt-1">
            Configure SaaS plans, pricing, feature entitlements, and tenant subscription lifecycles.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#181818] px-3.5 py-2 text-xs font-bold uppercase text-[#D0D0D0] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={openCreatePlan}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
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

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {plans.map((p) => (
          <div key={p._id} className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-white">{p.name}</div>
                <div className="font-mono text-[10px] text-[#888]">
                  {p.code} • {p.status} {p.isPublic ? '• PUBLIC' : '• HIDDEN'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => openEditPlan(p)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-white hover:border-[#EB3E2E] cursor-pointer"
              >
                <Edit3 className="h-3 w-3" /> Edit
              </button>
            </div>
            <div className="font-mono text-base font-bold text-emerald-400">
              ₹{p.pricing?.monthly}/mo <span className="text-[11px] text-[#888]">• ₹{p.pricing?.annual}/yr</span>
            </div>
            <div className="text-[#A5A5A5]">
              Limits: {p.limits?.maxBranches < 0 ? '∞' : p.limits?.maxBranches} branches •{' '}
              {p.limits?.maxActiveMembers < 0 ? '∞' : p.limits?.maxActiveMembers} members •{' '}
              {p.limits?.maxBiometricDevices < 0 ? '∞' : p.limits?.maxBiometricDevices} devices
            </div>
            <div className="text-[11px] text-[#888]">
              Features ({p.enabledFeatures?.length || 0}): {(p.enabledFeatures || []).join(', ') || 'Core only'}
            </div>
          </div>
        ))}
      </div>

      {/* Create / Edit Plan Modal */}
      {showPlanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <form
            onSubmit={handleSavePlan}
            className="w-full max-w-3xl rounded-2xl border border-[#2B2B2B] bg-[#141414] p-6 space-y-5 text-xs my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold uppercase text-white">
                {planForm._id ? `Edit Plan: ${planForm.name}` : 'Create SaaS Plan'}
              </h3>
              <button type="button" onClick={() => setShowPlanModal(false)} className="text-[#9A9A9A] hover:text-white">
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#888] uppercase text-[10px] mb-1">Code</label>
                <input
                  required
                  disabled={Boolean(planForm._id)}
                  placeholder="GROWTH"
                  value={planForm.code}
                  onChange={(e) => setPlanForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                  className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[#888] uppercase text-[10px] mb-1">Plan Name</label>
                <input
                  required
                  value={planForm.name}
                  onChange={(e) => setPlanForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-[#888] uppercase text-[10px] mb-1">Status</label>
                <select
                  value={planForm.status}
                  onChange={(e) => setPlanForm((f) => ({ ...f, status: e.target.value }))}
                  className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
                >
                  <option value="PUBLISHED">PUBLISHED</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="INACTIVE">INACTIVE</option>
                  <option value="ARCHIVED">ARCHIVED</option>
                </select>
              </div>
            </div>

            <input
              placeholder="Description"
              value={planForm.description}
              onChange={(e) => setPlanForm((f) => ({ ...f, description: e.target.value }))}
              className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
            />

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                ['monthly', 'Monthly (INR)'],
                ['quarterly', 'Quarterly (INR)'],
                ['annual', 'Annual (INR)'],
                ['trialDays', 'Trial Days'],
              ].map(([k, lbl]) => (
                <div key={k}>
                  <label className="block text-[#888] uppercase text-[10px] mb-1">{lbl}</label>
                  <input
                    type="number"
                    min="0"
                    value={planForm[k]}
                    onChange={(e) => setPlanForm((f) => ({ ...f, [k]: e.target.value }))}
                    className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              {[
                ['maxBranches', 'Max Branches (-1=∞)'],
                ['maxActiveMembers', 'Max Members (-1=∞)'],
                ['maxEmployees', 'Max Staff (-1=∞)'],
                ['maxBiometricDevices', 'Max Devices (-1=∞)'],
                ['maxStorageMb', 'Storage MB (-1=∞)'],
              ].map(([k, lbl]) => (
                <div key={k}>
                  <label className="block text-[#888] uppercase text-[10px] mb-1">{lbl}</label>
                  <input
                    type="number"
                    min="-1"
                    value={planForm[k]}
                    onChange={(e) => setPlanForm((f) => ({ ...f, [k]: e.target.value }))}
                    className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3 py-2 text-white"
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="block text-[#888] uppercase text-[10px] mb-2">Feature Entitlement Matrix</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {featureCatalog.map((feat) => {
                  const checked = planForm.enabledFeatures.includes(feat.key);
                  return (
                    <button
                      key={feat.key}
                      type="button"
                      onClick={() => toggleFeature(feat.key)}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left cursor-pointer ${
                        checked
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-white'
                          : 'border-[#2E2E2E] bg-[#191919] text-[#888]'
                      }`}
                    >
                      <span>{feat.displayName}</span>
                      {checked && <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-[#D0D0D0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={planForm.isPublic}
                  onChange={(e) => setPlanForm((f) => ({ ...f, isPublic: e.target.checked }))}
                />
                <span>Show on Public Landing Page</span>
              </label>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowPlanModal(false)}
                  className="rounded-xl border border-[#303030] px-4 py-2 text-xs text-[#B8B8B8]"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-xl bg-[#EB3E2E] px-5 py-2 text-xs font-bold uppercase text-white cursor-pointer">
                  Save Plan
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Tenants & Subscriptions Table */}
      <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-3">
        <h3 className="text-sm font-bold uppercase text-white">Gym Tenants &amp; Subscriptions</h3>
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
                        className="rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-amber-300 cursor-pointer"
                      >
                        +7d Trial
                      </button>
                    )}
                    {t.subscription?._id && t.subscription?.status !== 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => handleSuspend(t.subscription._id)}
                        className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-400 cursor-pointer"
                      >
                        Suspend
                      </button>
                    )}
                    {t.subscription?._id && t.subscription?.status === 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => handleReactivate(t.subscription._id)}
                        className="rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[11px] text-emerald-400 cursor-pointer"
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
