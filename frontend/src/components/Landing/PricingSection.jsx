import React from 'react';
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
      className="py-stitch-section border-y border-[#E4DDE0] bg-[#F9F7F4] lg:bg-white"
    >
      <div className="px-stitch-margin mx-auto flex max-w-7xl flex-col gap-6 lg:gap-10">
        {/* Heading + Billing Interval Selector */}
        <div className="flex flex-col gap-3 lg:mx-auto lg:max-w-2xl lg:items-center lg:gap-4 lg:text-center">
          <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
            Subscription plans
          </span>
          <h2 className="font-display text-display-lg-stitch text-[#19191F]">
            Powerful software. Straightforward pricing.
          </h2>
          <p className="font-body text-body-sm-stitch text-[#62626D] lg:text-body-md-stitch">
            Actual subscription plans, prices in INR, and feature limits are dynamically supplied
            by the GymOS platform.
          </p>

          <div
            role="tablist"
            aria-label="Billing interval"
            className="mt-2 grid grid-cols-2 gap-1.5 rounded-[8px] border border-[#E4DDE0] bg-white p-1.5 sm:inline-flex sm:items-center sm:gap-1 sm:bg-[#F9F7F4] sm:p-1"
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
                  className={`rounded-[4px] px-3 py-2 transition-colors duration-150 sm:px-4 ${
                    selected
                      ? 'bg-[#19191F] text-white'
                      : 'text-[#62626D] hover:text-[#19191F]'
                  }`}
                >
                  <span className="text-label-md-stitch sm:text-label-lg-stitch">{item.label}</span>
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
                className="h-[420px] animate-pulse rounded-[16px] border border-[#E4DDE0] bg-[#F9F7F4] p-8"
              >
                <div className="h-4 w-24 rounded bg-[#E4DDE0]" />
                <div className="mt-3 h-7 w-36 rounded bg-[#E4DDE0]" />
                <div className="mt-6 h-10 w-32 rounded bg-[#E4DDE0]" />
                <div className="mt-6 space-y-3">
                  <div className="h-4 w-full rounded bg-[#E4DDE0]" />
                  <div className="h-4 w-5/6 rounded bg-[#E4DDE0]" />
                  <div className="h-4 w-4/6 rounded bg-[#E4DDE0]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Error State */}
        {!loadingPlans && plansError && (
          <div className="mx-auto max-w-lg rounded-[16px] border border-[#C51D35]/30 bg-[#FBECEF] p-8 text-center">
            <p className="font-headline text-title-lg-stitch text-[#19191F]">
              Unable to load subscription plans
            </p>
            <p className="mt-2 font-body text-body-sm-stitch text-[#62626D]">{plansError}</p>
            <button
              type="button"
              onClick={onRetryPlans}
              className="mt-5 inline-flex items-center gap-2 rounded-[8px] bg-[#C51D35] px-5 py-2.5 text-label-lg-stitch text-white transition-colors hover:bg-[#A8102A]"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                refresh
              </span>
              Retry
            </button>
          </div>
        )}

        {/* Empty State */}
        {!loadingPlans && !plansError && plans.length === 0 && (
          <div className="mx-auto max-w-lg rounded-[16px] border border-[#E4DDE0] bg-[#F9F7F4] p-8 text-center">
            <p className="font-headline text-title-lg-stitch text-[#19191F]">
              No public plans available
            </p>
            <p className="mt-2 font-body text-body-sm-stitch text-[#62626D]">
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
                  className={`flex flex-col justify-between gap-6 rounded-[16px] p-6 lg:gap-8 lg:p-8 ${
                    isFeatured
                      ? 'border-2 border-[#C51D35] bg-[#FBECEF] shadow-lg'
                      : 'border border-[#E4DDE0] bg-white lg:bg-[#F9F7F4]'
                  }`}
                >
                  <div className="flex flex-col gap-5">
                    <header className="flex flex-col gap-1">
                      <span
                        className={`font-label text-label-md-stitch uppercase ${
                          isFeatured ? 'text-[#C51D35]' : 'text-[#62626D]'
                        }`}
                      >
                        {isFeatured ? 'Most popular' : 'GymOS Plan'}
                      </span>
                      <h3 className="font-headline text-headline-md-stitch text-[#19191F]">
                        {plan.name}
                      </h3>
                      {plan.description && (
                        <p className="font-body text-body-sm-stitch text-[#62626D]">
                          {plan.description}
                        </p>
                      )}
                    </header>

                    <div
                      className={`border-y py-4 lg:py-5 ${
                        isFeatured ? 'border-[#C51D35]/20' : 'border-[#E4DDE0]'
                      }`}
                    >
                      <div className="flex items-baseline gap-2">
                        <span className="font-display text-headline-lg-stitch text-[#19191F] tabular-nums">
                          ₹{net.toLocaleString('en-IN')}
                        </span>
                        <span className="font-body text-body-sm-stitch text-[#62626D]">
                          {activeIntervalMeta.suffix}
                        </span>
                      </div>
                      {discountPct > 0 && raw > net && (
                        <div className="mt-1.5 flex items-center gap-2">
                          <span className="font-body text-body-sm-stitch text-[#62626D] line-through tabular-nums">
                            ₹{raw.toLocaleString('en-IN')}
                          </span>
                          <span className="rounded bg-[#DCFCE7] px-2 py-0.5 font-label text-label-md-stitch text-[#14532D]">
                            Save {discountPct}%
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 3-Column Limits Box */}
                    <div
                      className={`grid grid-cols-3 gap-2 rounded-[8px] border bg-white p-3 text-center ${
                        isFeatured ? 'border-[#C51D35]/20' : 'border-[#E4DDE0]'
                      }`}
                    >
                      <div>
                        <p className="font-label text-label-md-stitch text-[#62626D]">Members</p>
                        <p className="font-title text-title-md-stitch text-[#19191F] tabular-nums">
                          {formatLimit(plan.limits?.maxMembers, 'Members')}
                        </p>
                      </div>
                      <div className="border-x border-[#E4DDE0]">
                        <p className="font-label text-label-md-stitch text-[#62626D]">Branches</p>
                        <p className="font-title text-title-md-stitch text-[#19191F] tabular-nums">
                          {formatLimit(plan.limits?.maxBranches, 'Branches')}
                        </p>
                      </div>
                      <div>
                        <p className="font-label text-label-md-stitch text-[#62626D]">Staff</p>
                        <p className="font-title text-title-md-stitch text-[#19191F] tabular-nums">
                          {formatLimit(plan.limits?.maxStaff, 'Staff')}
                        </p>
                      </div>
                    </div>

                    {/* Feature List */}
                    {enabledFeatures.length > 0 && (
                      <ul className="flex flex-col gap-3">
                        {enabledFeatures.map((feat) => (
                          <li
                            key={feat}
                            className="flex items-center gap-2.5 font-body text-body-sm-stitch text-[#19191F]"
                          >
                            <span
                              className="material-symbols-outlined shrink-0 text-[18px] text-[#C51D35]"
                              aria-hidden="true"
                            >
                              check_circle
                            </span>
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
                      className={`inline-flex w-full items-center justify-center gap-2 rounded-[8px] px-5 py-3 font-body transition-colors duration-150 ${
                        isFeatured
                          ? 'bg-[#C51D35] text-white hover:bg-[#A8102A]'
                          : 'border border-[#C8C5CE] bg-[#F9F7F4] text-[#19191F] hover:border-[#C51D35] hover:bg-[#FBECEF] lg:bg-white'
                      }`}
                    >
                      <span className="text-label-lg-stitch">Get started</span>
                      {isFeatured && (
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          arrow_forward
                        </span>
                      )}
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
