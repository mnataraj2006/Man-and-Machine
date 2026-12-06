import React, { useMemo } from 'react';
import { ArrowRight, Check, RefreshCw } from 'lucide-react';
import { BILLING_INTERVALS, FEATURE_LABELS, formatLimit } from './LandingData.js';

export default function PricingSection({
  plans,
  featureCatalog = [],
  loadingPlans,
  plansError,
  interval,
  setInterval,
  onRetryPlans,
  go,
}) {
  const activeIntervalMeta =
    BILLING_INTERVALS.find((item) => item.id === interval) || BILLING_INTERVALS[0];

  const featureNameMap = useMemo(() => {
    const map = { ...FEATURE_LABELS };
    for (const item of featureCatalog) {
      if (item?.key && item?.displayName) {
        map[item.key] = item.displayName;
      }
    }
    return map;
  }, [featureCatalog]);

  const getPriceForInterval = (plan) => {
    const field =
      interval === 'ANNUAL'
        ? 'annual'
        : interval === 'HALF_YEARLY'
          ? 'halfYearly'
          : interval === 'QUARTERLY'
            ? 'quarterly'
            : 'monthly';
    const raw = Number(plan?.pricing?.[field] ?? 0);
    const discountPct = Math.min(100, Math.max(0, Number(plan?.pricing?.discounts?.[field] ?? 0)));
    const net = Math.max(0, Math.round(raw * (1 - discountPct / 100)));
    return { raw, discountPct, net };
  };

  return (
    <section id="pricing" className="gl-section border-y border-[#E4E4E7] bg-[#F4F3EF]">
      <div className="gl-container flex flex-col gap-10">
        <div className="flex flex-col gap-3 lg:mx-auto lg:max-w-xl lg:items-center lg:text-center">
          <p className="gl-kicker">Pricing</p>
          <h2 className="gl-h2 text-[#19191D]">Simple pricing. Powerful features.</h2>
          <p className="gl-lead text-[#71717A]">Choose the right plan for your gym.</p>

          <div
            role="tablist"
            aria-label="Billing interval"
            className="mt-2 grid grid-cols-2 gap-1 rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-1 sm:inline-flex sm:items-center"
          >
            {BILLING_INTERVALS.map((item) => {
              const selected = interval === item.id;
              return (
                <button
                  key={item.id}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  onClick={() => setInterval(item.id)}
                  className={`rounded-[4px] px-3.5 py-2 text-[13px] font-medium transition-colors duration-150 cursor-pointer ${
                    selected
                      ? 'bg-[#19191D] text-white'
                      : 'text-[#71717A] hover:text-[#19191D]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {loadingPlans && (
          <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-6 md:grid-cols-2">
            {[0, 1].map((idx) => (
              <div key={idx} className="gl-card h-[380px] animate-pulse bg-[#FFFFFF] p-7">
                <div className="h-5 w-28 rounded-[4px] bg-[#E4E4E7]" />
                <div className="mt-3 h-4 w-56 rounded-[4px] bg-[#E4E4E7]" />
                <div className="mt-6 h-10 w-36 rounded-[4px] bg-[#E4E4E7]" />
                <div className="mt-6 space-y-3">
                  <div className="h-4 w-full rounded-[4px] bg-[#E4E4E7]" />
                  <div className="h-4 w-5/6 rounded-[4px] bg-[#E4E4E7]" />
                  <div className="h-4 w-4/6 rounded-[4px] bg-[#E4E4E7]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loadingPlans && plansError && (
          <div className="gl-card mx-auto max-w-lg border-[#C51D35]/30 bg-[#FFFFFF] p-7 text-center">
            <p className="text-[15px] font-semibold text-[#19191D]">
              Unable to load subscription plans
            </p>
            <p className="gl-body-sm mt-2 text-[#71717A]">{plansError}</p>
            <button
              type="button"
              onClick={onRetryPlans}
              className="gl-btn-primary mt-5 h-10 px-4"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
              <span>Retry</span>
            </button>
          </div>
        )}

        {!loadingPlans && !plansError && plans.length === 0 && (
          <div className="gl-card mx-auto max-w-lg bg-[#FFFFFF] p-7 text-center">
            <p className="text-[15px] font-semibold text-[#19191D]">No public plans available</p>
            <p className="gl-body-sm mt-2 text-[#71717A]">
              Subscription plans are not currently published. Please check back shortly.
            </p>
          </div>
        )}

        {!loadingPlans && !plansError && plans.length > 0 && (
          <div
            className={`grid grid-cols-1 items-stretch gap-6 ${
              plans.length === 1
                ? 'mx-auto w-full max-w-md'
                : plans.length === 2
                  ? 'mx-auto w-full max-w-4xl md:grid-cols-2'
                  : 'md:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {plans.map((plan) => {
              const { raw, discountPct, net } = getPriceForInterval(plan);
              const isPremiumTier =
                String(plan.code || '').toUpperCase().includes('PREMIUM') ||
                String(plan.code || '').toUpperCase().includes('PRO');
              const rawFeatures = Array.isArray(plan.enabledFeatures)
                ? plan.enabledFeatures
                : Array.isArray(plan.features)
                  ? plan.features
                  : Object.entries(plan.features || {})
                      .filter(([, enabled]) => Boolean(enabled))
                      .map(([key]) => key);
              const features = rawFeatures.slice(0, 7);
              const limits = plan.limits || plan.quotas || {};
              const taxInclusive = Boolean(plan.pricing?.taxSettings?.taxInclusive);
              const taxExempt = plan.pricing?.taxSettings?.taxMode === 'EXEMPT';

              return (
                <article
                  key={plan._id || plan.code}
                  className={`flex flex-col justify-between gap-6 rounded-[8px] border bg-[#FFFFFF] p-6 lg:p-7 ${
                    isPremiumTier
                      ? 'gl-device-shadow border-[#19191D] ring-1 ring-[#19191D]/10'
                      : 'gl-card border-[#E4E4E7]'
                  }`}
                >
                  <div className="flex flex-col gap-5">
                    <header className="space-y-1.5">
                      <h3 className="text-[20px] font-semibold tracking-tight text-[#19191D]">
                        {plan.name}
                      </h3>
                      <p className="gl-body-sm text-[#71717A]">
                        {plan.description ||
                          (isPremiumTier
                            ? 'More control. More automation. More room to grow.'
                            : 'Everything you need to manage your gym.')}
                      </p>
                    </header>

                    <div className="border-y border-[#E4E4E7] py-4">
                      <div className="flex items-baseline gap-2">
                        <span className="text-[32px] font-semibold tracking-tight text-[#19191D] tabular-nums">
                          ₹{net.toLocaleString('en-IN')}
                        </span>
                        <span className="gl-body-sm text-[#71717A]">
                          {activeIntervalMeta.suffix}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-[#71717A]">
                        {discountPct > 0 && raw > net && (
                          <>
                            <span className="line-through tabular-nums">
                              ₹{raw.toLocaleString('en-IN')}
                            </span>
                            <span className="rounded-[4px] bg-[#DCFCE7] px-1.5 py-0.5 font-medium text-[#14532D]">
                              Save {discountPct}%
                            </span>
                          </>
                        )}
                        <span>
                          {taxExempt
                            ? 'Tax exempt'
                            : taxInclusive
                              ? 'Incl. applicable taxes'
                              : 'Excl. applicable taxes'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-[6px] border border-[#E4E4E7] bg-[#F4F3EF]/60 p-3 text-center">
                      <div>
                        <p className="text-[11px] font-medium text-[#71717A]">Members</p>
                        <p className="mt-0.5 text-[12px] font-semibold text-[#19191D] tabular-nums">
                          {formatLimit(limits.maxMembers, 'Members')}
                        </p>
                      </div>
                      <div className="border-x border-[#E4E4E7]">
                        <p className="text-[11px] font-medium text-[#71717A]">Branches</p>
                        <p className="mt-0.5 text-[12px] font-semibold text-[#19191D] tabular-nums">
                          {formatLimit(limits.maxBranches, 'Branches')}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-medium text-[#71717A]">Staff</p>
                        <p className="mt-0.5 text-[12px] font-semibold text-[#19191D] tabular-nums">
                          {formatLimit(limits.maxStaff, 'Staff')}
                        </p>
                      </div>
                    </div>

                    {features.length > 0 && (
                      <ul className="flex flex-col gap-2.5">
                        {features.map((feat) => (
                          <li
                            key={feat}
                            className="flex items-center gap-2.5 text-[13px] text-[#19191D]"
                          >
                            <Check
                              className="h-4 w-4 shrink-0 text-[#C51D35]"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                            <span>{featureNameMap[feat] || feat.replace(/_/g, ' ')}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <footer>
                    <button
                      type="button"
                      onClick={() =>
                        go(
                          `/register-gym?plan=${encodeURIComponent(plan.code)}&interval=${interval}`
                        )
                      }
                      className={
                        isPremiumTier
                          ? 'gl-btn-primary h-11 w-full px-5'
                          : 'gl-btn-secondary h-11 w-full px-5'
                      }
                    >
                      <span>Choose {plan.name}</span>
                      {isPremiumTier && <ArrowRight className="h-4 w-4" strokeWidth={1.75} />}
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
