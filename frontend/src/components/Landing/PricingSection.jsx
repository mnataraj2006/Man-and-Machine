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
    <section
      id="pricing"
      className="gl-section border-y border-[#E4DDE0] bg-[#F9F7F4] lg:bg-white"
    >
      <div className="gl-container flex flex-col gap-8 lg:gap-10">
        <div className="flex flex-col gap-2.5 lg:mx-auto lg:max-w-2xl lg:items-center lg:gap-3 lg:text-center">
          <span className="gl-kicker">Subscription plans</span>
          <h2 className="gl-h2 text-[#19191F]">Powerful software. Straightforward pricing.</h2>
          <p className="gl-body text-[#62626D]">
            Actual subscription plans, prices in INR, and feature limits are dynamically supplied
            by the GymOS platform.
          </p>

          <div
            role="tablist"
            aria-label="Billing interval"
            className="mt-2 grid grid-cols-2 gap-1 rounded-[6px] border border-[#E4DDE0] bg-white p-1 sm:inline-flex sm:items-center sm:bg-[#F9F7F4]"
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
                  className={`rounded-[4px] px-3.5 py-2 text-[13px] font-medium transition-colors duration-150 ${
                    selected
                      ? 'bg-[#19191F] text-white'
                      : 'text-[#62626D] hover:text-[#19191F]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading State */}
        {loadingPlans && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="gl-card h-[400px] animate-pulse bg-[#F9F7F4] p-7"
              >
                <div className="h-4 w-24 rounded-[4px] bg-[#E4DDE0]" />
                <div className="mt-3 h-7 w-36 rounded-[4px] bg-[#E4DDE0]" />
                <div className="mt-6 h-10 w-32 rounded-[4px] bg-[#E4DDE0]" />
                <div className="mt-6 space-y-3">
                  <div className="h-4 w-full rounded-[4px] bg-[#E4DDE0]" />
                  <div className="h-4 w-5/6 rounded-[4px] bg-[#E4DDE0]" />
                  <div className="h-4 w-4/6 rounded-[4px] bg-[#E4DDE0]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Error State */}
        {!loadingPlans && plansError && (
          <div className="gl-card mx-auto max-w-lg border-[#C51D35]/30 bg-[#FBECEF] p-7 text-center">
            <p className="text-[16px] font-semibold text-[#19191F]">
              Unable to load subscription plans
            </p>
            <p className="gl-body-sm mt-2 text-[#62626D]">{plansError}</p>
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

        {/* Empty State */}
        {!loadingPlans && !plansError && plans.length === 0 && (
          <div className="gl-card mx-auto max-w-lg bg-[#F9F7F4] p-7 text-center">
            <p className="text-[16px] font-semibold text-[#19191F]">No public plans available</p>
            <p className="gl-body-sm mt-2 text-[#62626D]">
              Subscription plans are not currently published. Please check back shortly or contact
              support.
            </p>
          </div>
        )}

        {/* Dynamic Plan Cards */}
        {!loadingPlans && !plansError && plans.length > 0 && (
          <div
            className={`grid grid-cols-1 items-stretch gap-5 lg:gap-6 ${
              plans.length === 1
                ? 'mx-auto w-full max-w-md'
                : plans.length === 2
                  ? 'mx-auto w-full max-w-4xl md:grid-cols-2'
                  : 'md:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {plans.map((plan) => {
              const { raw, discountPct, net } = getPriceForInterval(plan);
              const isFeatured = Boolean(plan.isPopular || plan.code === 'PREMIUM');
              const enabledFeatures = Array.isArray(plan.features)
                ? plan.features
                : Object.entries(plan.features || {})
                    .filter(([, enabled]) => Boolean(enabled))
                    .map(([key]) => key);

              return (
                <article
                  key={plan._id || plan.code}
                  className={`flex flex-col justify-between gap-6 rounded-[8px] p-6 lg:p-7 ${
                    isFeatured
                      ? 'border border-[#C51D35] bg-[#FBECEF]'
                      : 'border border-[#E4DDE0] bg-white lg:bg-[#F9F7F4]'
                  }`}
                >
                  <div className="flex flex-col gap-5">
                    <header className="flex flex-col gap-1">
                      <span
                        className={`text-[12px] font-medium ${
                          isFeatured ? 'text-[#C51D35]' : 'text-[#62626D]'
                        }`}
                      >
                        {isFeatured ? 'Most popular' : 'GymOS plan'}
                      </span>
                      <h3 className="text-[22px] font-semibold tracking-tight text-[#19191F]">
                        {plan.name}
                      </h3>
                      {plan.description && (
                        <p className="gl-body-sm text-[#62626D]">{plan.description}</p>
                      )}
                    </header>

                    <div
                      className={`border-y py-4 ${
                        isFeatured ? 'border-[#C51D35]/20' : 'border-[#E4DDE0]'
                      }`}
                    >
                      <div className="flex items-baseline gap-2">
                        <span className="text-[32px] font-semibold tracking-tight text-[#19191F] tabular-nums">
                          ₹{net.toLocaleString('en-IN')}
                        </span>
                        <span className="gl-body-sm text-[#62626D]">
                          {activeIntervalMeta.suffix}
                        </span>
                      </div>
                      {discountPct > 0 && raw > net && (
                        <div className="mt-1.5 flex items-center gap-2">
                          <span className="gl-body-sm text-[#62626D] line-through tabular-nums">
                            ₹{raw.toLocaleString('en-IN')}
                          </span>
                          <span className="rounded-[4px] bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-medium text-[#14532D]">
                            Save {discountPct}%
                          </span>
                        </div>
                      )}
                    </div>

                    <div
                      className={`grid grid-cols-3 gap-2 rounded-[6px] border bg-white p-3 text-center ${
                        isFeatured ? 'border-[#C51D35]/20' : 'border-[#E4DDE0]'
                      }`}
                    >
                      <div>
                        <p className="text-[11px] font-medium text-[#62626D]">Members</p>
                        <p className="mt-0.5 text-[13px] font-semibold text-[#19191F] tabular-nums">
                          {formatLimit(plan.limits?.maxMembers, 'Members')}
                        </p>
                      </div>
                      <div className="border-x border-[#E4DDE0]">
                        <p className="text-[11px] font-medium text-[#62626D]">Branches</p>
                        <p className="mt-0.5 text-[13px] font-semibold text-[#19191F] tabular-nums">
                          {formatLimit(plan.limits?.maxBranches, 'Branches')}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-medium text-[#62626D]">Staff</p>
                        <p className="mt-0.5 text-[13px] font-semibold text-[#19191F] tabular-nums">
                          {formatLimit(plan.limits?.maxStaff, 'Staff')}
                        </p>
                      </div>
                    </div>

                    {enabledFeatures.length > 0 && (
                      <ul className="flex flex-col gap-2.5">
                        {enabledFeatures.map((feat) => (
                          <li
                            key={feat}
                            className="flex items-center gap-2.5 text-[13px] text-[#19191F]"
                          >
                            <Check
                              className="h-4 w-4 shrink-0 text-[#C51D35]"
                              strokeWidth={2}
                            />
                            <span>{FEATURE_LABELS[feat] || feat.replace(/_/g, ' ')}</span>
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
                        isFeatured
                          ? 'gl-btn-primary h-11 w-full px-5'
                          : 'gl-btn-secondary h-11 w-full px-5'
                      }
                    >
                      <span>Register Your Gym</span>
                      {isFeatured && <ArrowRight className="h-4 w-4" strokeWidth={1.75} />}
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
