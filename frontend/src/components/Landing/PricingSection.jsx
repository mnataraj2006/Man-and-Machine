import React from 'react';
import { ArrowRight, Check, RefreshCw } from 'lucide-react';
import { BILLING_INTERVALS, FEATURE_LABELS, formatLimit } from './LandingData.js';

export default function PricingSection({
  plans,
  loadingPlans,
  plansError,
  interval,
  setInterval,
  onRetryPlans,
  go,
}) {
  const activeIntervalMeta =
    BILLING_INTERVALS.find((item) => item.id === interval) || BILLING_INTERVALS[0];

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
    <section id="pricing" className="border-b border-[#E4DDE0] bg-[#F9F7F4] py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-[#C51D35]">
            Transparent pricing
          </p>
          <h2 className="mt-3 text-3xl font-bold text-[#19191F] sm:text-4xl">
            Plans built for every stage of your gym.
          </h2>
          <p className="mt-4 text-base text-[#62626D]">
            Select a billing cycle to compare live subscription plans, member limits, and included modules.
          </p>

          {/* Interval switcher */}
          <div
            className="mt-8 inline-flex flex-wrap justify-center gap-1 rounded-xl border border-[#E4DDE0] bg-white p-1.5 shadow-xs"
            role="group"
            aria-label="Billing interval"
          >
            {BILLING_INTERVALS.map((item) => {
              const selected = interval === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setInterval(item.id)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                    selected
                      ? 'bg-[#C51D35] text-white shadow-xs'
                      : 'text-[#62626D] hover:bg-[#F3EFEB] hover:text-[#19191F]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading state */}
        {loadingPlans && (
          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-[420px] animate-pulse rounded-2xl border border-[#E4DDE0] bg-white p-8"
              >
                <div className="h-5 w-28 rounded bg-[#F3EFEB]" />
                <div className="mt-4 h-10 w-40 rounded bg-[#F3EFEB]" />
                <div className="mt-6 space-y-3">
                  <div className="h-4 w-full rounded bg-[#F3EFEB]" />
                  <div className="h-4 w-5/6 rounded bg-[#F3EFEB]" />
                  <div className="h-4 w-4/6 rounded bg-[#F3EFEB]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Error state */}
        {!loadingPlans && plansError && (
          <div className="mx-auto mt-12 max-w-lg rounded-2xl border border-[#F3C5CE] bg-white p-8 text-center">
            <p className="text-base font-bold text-[#19191F]">Unable to load subscription plans</p>
            <p className="mt-2 text-sm text-[#62626D]">{plansError}</p>
            <button
              type="button"
              onClick={onRetryPlans}
              className="gl-btn-primary mt-5 inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold"
            >
              <RefreshCw className="h-4 w-4" />
              Retry loading plans
            </button>
          </div>
        )}

        {/* Empty state */}
        {!loadingPlans && !plansError && plans.length === 0 && (
          <div className="mx-auto mt-12 max-w-lg rounded-2xl border border-[#E4DDE0] bg-white p-8 text-center">
            <p className="text-base font-bold text-[#19191F]">No public plans available</p>
            <p className="mt-2 text-sm text-[#62626D]">
              Subscription plans are not currently published. Please check back shortly or contact support.
            </p>
          </div>
        )}

        {/* Plan cards */}
        {!loadingPlans && !plansError && plans.length > 0 && (
          <div
            className={`mt-12 grid gap-6 ${
              plans.length === 1
                ? 'mx-auto max-w-md'
                : plans.length === 2
                  ? 'mx-auto max-w-4xl md:grid-cols-2'
                  : 'md:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {plans.map((plan) => {
              const { raw, discountPct, net } = getPriceForInterval(plan);
              const isHighlighted = Boolean(plan.isPopular || plan.code === 'PREMIUM');
              const enabledFeatures = Array.isArray(plan.features)
                ? plan.features
                : Object.entries(plan.features || {})
                    .filter(([, enabled]) => Boolean(enabled))
                    .map(([key]) => key);

              return (
                <div
                  key={plan._id || plan.code}
                  className={`gl-shadow-card relative flex flex-col justify-between rounded-2xl bg-white p-7 sm:p-8 ${
                    isHighlighted
                      ? 'border-2 border-[#C51D35]'
                      : 'border border-[#E4DDE0]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-xl font-bold text-[#19191F]">{plan.name}</h3>
                        {plan.description && (
                          <p className="mt-1.5 text-sm text-[#62626D]">{plan.description}</p>
                        )}
                      </div>
                      {isHighlighted && (
                        <span className="shrink-0 rounded-full bg-[#FBECEF] px-3 py-1 text-[11px] font-bold text-[#C51D35]">
                          Recommended
                        </span>
                      )}
                    </div>

                    <div className="mt-6 border-b border-[#E4DDE0] pb-6">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-4xl font-bold tracking-tight text-[#19191F]">
                          ₹{net.toLocaleString('en-IN')}
                        </span>
                        <span className="text-sm font-medium text-[#62626D]">
                          {activeIntervalMeta.suffix}
                        </span>
                      </div>

                      {discountPct > 0 && raw > net && (
                        <div className="mt-2 flex items-center gap-2">
                          <span className="text-xs text-[#62626D] line-through">
                            ₹{raw.toLocaleString('en-IN')}
                          </span>
                          <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-semibold text-[#166534]">
                            Save {discountPct}%
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Limits */}
                    <div className="mt-6 space-y-2.5 text-sm text-[#19191F]">
                      <div className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#C51D35]" />
                        <span>{formatLimit(plan.limits?.maxBranches, 'branches')}</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#C51D35]" />
                        <span>{formatLimit(plan.limits?.maxMembers, 'members')}</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#C51D35]" />
                        <span>{formatLimit(plan.limits?.maxTrainers, 'trainers')}</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <Check className="h-4 w-4 shrink-0 text-[#C51D35]" />
                        <span>{formatLimit(plan.limits?.maxStaff, 'staff')}</span>
                      </div>
                    </div>

                    {/* Feature entitlements */}
                    {enabledFeatures.length > 0 && (
                      <div className="mt-5 border-t border-[#E4DDE0] pt-5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#62626D]">
                          Included modules
                        </p>
                        <ul className="mt-3 space-y-2 text-sm text-[#62626D]">
                          {enabledFeatures.map((feat) => (
                            <li key={feat} className="flex items-start gap-2.5">
                              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                              <span>{FEATURE_LABELS[feat] || feat.replace(/_/g, ' ')}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      go(`/register-gym?plan=${encodeURIComponent(plan.code)}&interval=${interval}`)
                    }
                    className={`mt-8 inline-flex w-full items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold ${
                      isHighlighted ? 'gl-btn-primary' : 'gl-btn-secondary'
                    }`}
                  >
                    Choose {plan.name}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
