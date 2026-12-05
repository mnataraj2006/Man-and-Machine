import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronUp, AlertCircle } from 'lucide-react';
import {
  BILLING_INTERVALS,
  FEATURE_LABELS,
  formatLimit,
  formatMoney,
} from './registrationConstants.js';

export default function PlanSelectionStep({
  plans,
  featureCatalog,
  loadingPlans,
  plansError,
  onRetryPlans,
  selectedPlanId,
  onSelectPlan,
  billingInterval,
  onSelectInterval,
  onContinue,
}) {
  const [showCompare, setShowCompare] = useState(false);

  const intervalMeta = BILLING_INTERVALS.find((i) => i.key === billingInterval) || BILLING_INTERVALS[0];

  const intervalSavings = useMemo(() => {
    const map = {};
    for (const iv of BILLING_INTERVALS) {
      if (iv.key === 'MONTHLY' || !plans.length) {
        map[iv.key] = 0;
        continue;
      }
      let maxPct = 0;
      for (const p of plans) {
        const m = Number(p.pricing?.monthly || 0);
        const target = Number(p.pricing?.[iv.priceField] || 0);
        if (m > 0 && target > 0) {
          const full = m * iv.months;
          if (target < full) {
            const pct = Math.round(((full - target) / full) * 100);
            if (pct > maxPct) maxPct = pct;
          }
        }
      }
      map[iv.key] = maxPct;
    }
    return map;
  }, [plans]);

  const allFeatureKeys = useMemo(() => {
    const set = new Set();
    for (const p of plans) {
      for (const f of p.enabledFeatures || []) set.add(f);
    }
    return Array.from(set);
  }, [plans]);

  const featureNameMap = useMemo(() => {
    const m = { ...FEATURE_LABELS };
    for (const item of featureCatalog || []) {
      if (item.key && item.displayName) m[item.key] = item.displayName;
    }
    return m;
  }, [featureCatalog]);

  const gridColsClass =
    plans.length === 1
      ? 'grid-cols-1 max-w-md'
      : plans.length === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] sm:text-[32px] font-semibold tracking-tight text-[#101828]">
          Choose the right plan for your gym
        </h1>
        <p className="mt-1.5 text-[15px] text-[#475467]">
          Select a subscription that matches your gym&apos;s size and operational needs.
        </p>
      </div>

      {/* Billing cycle segmented control */}
      <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[#E4E7EC] bg-white p-1" role="group" aria-label="Billing cycle">
        {BILLING_INTERVALS.map((iv) => {
          const active = billingInterval === iv.key;
          const pct = intervalSavings[iv.key] || 0;
          return (
            <button
              key={iv.key}
              type="button"
              onClick={() => onSelectInterval(iv.key)}
              aria-pressed={active}
              style={active ? { backgroundColor: '#101828', color: '#FFFFFF' } : undefined}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92D20] ${
                active
                  ? '!bg-[#101828] !text-white'
                  : 'text-[#475467] hover:bg-[#F8F9FB] hover:text-[#101828]'
              }`}
            >
              <span>{iv.label}</span>
              {pct > 0 && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                    active ? 'bg-white/15 text-white' : 'bg-[#ECFDF3] text-[#15803D]'
                  }`}
                >
                  Save {pct}%
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Loading, Error, Empty, or Plans Grid */}
      {loadingPlans ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-72 rounded-lg border border-[#E4E7EC] bg-white p-6 animate-pulse space-y-4">
              <div className="h-5 w-1/3 rounded bg-[#E4E7EC]" />
              <div className="h-8 w-1/2 rounded bg-[#E4E7EC]" />
              <div className="h-4 w-full rounded bg-[#F2F4F7]" />
              <div className="h-4 w-5/6 rounded bg-[#F2F4F7]" />
            </div>
          ))}
        </div>
      ) : plansError ? (
        <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] p-6 space-y-3" role="alert">
          <div className="flex items-center gap-2 text-[#B42318] font-semibold text-[15px]">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
            <span>Unable to load subscription plans</span>
          </div>
          <p className="text-[14px] text-[#475467]">{plansError}</p>
          <button
            type="button"
            onClick={onRetryPlans}
            className="rounded-md border border-[#D0D5DD] bg-white px-4 py-2 text-[13px] font-medium text-[#101828] hover:bg-[#F8F9FB]"
          >
            Try again
          </button>
        </div>
      ) : plans.length === 0 ? (
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-8 text-center space-y-2">
          <h2 className="text-[18px] font-semibold text-[#101828]">No subscription plans published yet</h2>
          <p className="text-[14px] text-[#475467] max-w-md mx-auto">
            GymOS subscription plans are being configured by the platform administrator. Please check back shortly or contact support.
          </p>
        </div>
      ) : (
        <div className={`grid gap-5 ${gridColsClass}`}>
          {plans.map((plan) => {
            const isSelected = selectedPlanId === plan._id;
            const rawPrice = plan.pricing?.[intervalMeta.priceField];
            const isAvailable = rawPrice !== undefined && rawPrice !== null;
            const price = Number(rawPrice || 0);
            const currency = plan.currency || 'INR';

            return (
              <div
                key={plan._id}
                className={`flex flex-col rounded-lg border p-6 transition-colors ${
                  isSelected
                    ? 'border-[#D92D20] bg-[#FEF3F2]/45 ring-1 ring-[#D92D20]'
                    : 'border-[#E4E7EC] bg-white hover:border-[#D0D5DD]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[18px] font-semibold text-[#101828]">{plan.name}</h2>
                    {plan.description && (
                      <p className="mt-1 text-[13px] text-[#475467]">{plan.description}</p>
                    )}
                  </div>
                  {plan.isRecommended && (
                    <span className="shrink-0 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-2 py-0.5 text-[11px] font-medium text-[#B42318]">
                      Popular
                    </span>
                  )}
                </div>

                <div className="mt-5 pb-5 border-b border-[#E4E7EC]">
                  {isAvailable ? (
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[32px] font-semibold tracking-tight text-[#101828]">
                        {price === 0 ? 'Free' : formatMoney(price, currency)}
                      </span>
                      {price > 0 && (
                        <span className="text-[14px] text-[#667085]">/ {intervalMeta.unit}</span>
                      )}
                    </div>
                  ) : (
                    <div className="text-[14px] font-medium text-[#667085]">
                      Unavailable for {intervalMeta.label.toLowerCase()} billing
                    </div>
                  )}
                  {plan.trialDays > 0 && (
                    <div className="mt-1 text-[12px] font-medium text-[#15803D]">
                      Includes {plan.trialDays}-day free trial
                    </div>
                  )}
                </div>

                <div className="py-4 border-b border-[#E4E7EC] space-y-1.5 text-[13px] text-[#475467]">
                  <div>{formatLimit(plan.quotas?.maxBranches, 'branch', 'branches')}</div>
                  <div>{formatLimit(plan.quotas?.maxMembers, 'member', 'members')}</div>
                  <div>{formatLimit(plan.quotas?.maxBiometricDevices, 'biometric device', 'biometric devices')}</div>
                </div>

                <ul className="py-4 flex-1 space-y-2 text-[13px] text-[#475467]">
                  {(plan.enabledFeatures || []).slice(0, 6).map((key) => (
                    <li key={key} className="flex items-start gap-2">
                      <Check className="h-4 w-4 shrink-0 text-[#15803D] mt-0.5" aria-hidden="true" />
                      <span>{featureNameMap[key] || key}</span>
                    </li>
                  ))}
                  {(plan.enabledFeatures || []).length > 6 && (
                    <li className="text-[12px] text-[#667085] pl-6">
                      +{(plan.enabledFeatures || []).length - 6} more features
                    </li>
                  )}
                </ul>

                <button
                  type="button"
                  disabled={!isAvailable}
                  onClick={() => onSelectPlan(plan._id)}
                  style={isSelected && isAvailable ? { backgroundColor: '#D92D20', color: '#FFFFFF' } : undefined}
                  className={`mt-2 w-full rounded-md h-11 px-4 text-[14px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92D20] ${
                    !isAvailable
                      ? 'bg-[#F2F4F7] text-[#98A2B3] cursor-not-allowed'
                      : isSelected
                        ? '!bg-[#D92D20] !text-white hover:!bg-[#B42318]'
                        : 'border border-[#D0D5DD] bg-white text-[#101828] hover:bg-[#F8F9FB]'
                  }`}
                >
                  {!isAvailable ? 'Unavailable' : isSelected ? 'Selected plan' : 'Select plan'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional Expandable Feature Comparison */}
      {plans.length > 1 && allFeatureKeys.length > 0 && (
        <div className="rounded-lg border border-[#E4E7EC] bg-white">
          <button
            type="button"
            onClick={() => setShowCompare((v) => !v)}
            aria-expanded={showCompare}
            className="flex w-full items-center justify-between px-5 py-3.5 text-[14px] font-medium text-[#101828] hover:bg-[#F8F9FB]"
          >
            <span>Compare plan features</span>
            {showCompare ? <ChevronUp className="h-4 w-4 text-[#667085]" /> : <ChevronDown className="h-4 w-4 text-[#667085]" />}
          </button>
          {showCompare && (
            <div className="border-t border-[#E4E7EC] overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[#F8F9FB] text-[#475467]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Feature</th>
                    {plans.map((p) => (
                      <th key={p._id} className="py-2.5 px-4 font-medium text-center">{p.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC]">
                  {allFeatureKeys.map((key) => (
                    <tr key={key}>
                      <td className="py-2.5 px-4 text-[#101828]">{featureNameMap[key] || key}</td>
                      {plans.map((p) => {
                        const has = (p.enabledFeatures || []).includes(key);
                        return (
                          <td key={p._id} className="py-2.5 px-4 text-center">
                            {has ? (
                              <Check className="h-4 w-4 text-[#15803D] mx-auto" aria-label="Included" />
                            ) : (
                              <span className="text-[#98A2B3]" aria-label="Not included">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end pt-2">
        <button
          type="button"
          disabled={!selectedPlanId || loadingPlans}
          onClick={onContinue}
          style={selectedPlanId && !loadingPlans ? { backgroundColor: '#D92D20', color: '#FFFFFF' } : undefined}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D92D20] px-6 h-11 text-[14px] font-medium !text-white hover:bg-[#B42318] disabled:bg-[#F2F4F7] disabled:!text-[#98A2B3] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92D20] focus-visible:ring-offset-2"
        >
          <span>Continue to gym details</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
