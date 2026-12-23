import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { BILLING_INTERVALS, formatLimit, formatMoney } from './registrationConstants.js';

export default function SubscriptionSummary({
  plan,
  billingInterval,
  quote,
  quoteLoading,
  couponCode = '',
  appliedCouponCode = '',
  couponError = '',
  onCouponCodeChange,
  onApplyCoupon,
  onRemoveCoupon,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const intervalMeta = BILLING_INTERVALS.find((i) => i.key === billingInterval) || BILLING_INTERVALS[0];
  const currency = quote?.pricing?.currency || plan?.currency || 'INR';
  const originalBase = quote?.pricing?.baseAmountBeforeCoupon ?? quote?.pricing?.baseAmount ?? plan?.pricing?.[intervalMeta.priceField] ?? 0;
  const baseAmount = quote?.pricing?.baseAmount ?? plan?.pricing?.[intervalMeta.priceField] ?? 0;
  const planDiscountAmount = quote?.pricing?.discountAmount ?? 0;
  const couponDiscountAmount = quote?.pricing?.couponDiscountAmount ?? 0;
  const taxAmount = quote?.pricing?.taxAmount ?? 0;
  const taxRate = quote?.pricing?.taxRate ?? 0;
  const totalAmount = quote?.pricing?.totalAmount ?? baseAmount;

  const summaryBody = !plan ? (
    <div className="text-[13px] text-[#667085]">
      Select a subscription plan to view pricing, limits, and tax breakdown.
    </div>
  ) : (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[15px] font-semibold text-[#101828]">{plan.name}</div>
          <div className="text-[13px] text-[#475467]">{intervalMeta.label} billing</div>
        </div>
        <div className="text-right">
          <div className="text-[16px] font-semibold text-[#101828]">
            {formatMoney(baseAmount, currency)}
          </div>
          <div className="text-[12px] text-[#667085]">per {intervalMeta.unit}</div>
        </div>
      </div>

      <div className="border-t border-[#E4E7EC] pt-3 space-y-1.5 text-[13px] text-[#475467]">
        <div className="flex justify-between">
          <span>Branches</span>
          <span className="font-medium text-[#101828]">
            {formatLimit(plan.quotas?.maxBranches, 'branch', 'branches')}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Members</span>
          <span className="font-medium text-[#101828]">
            {formatLimit(plan.quotas?.maxMembers, 'member', 'members')}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Biometric devices</span>
          <span className="font-medium text-[#101828]">
            {formatLimit(plan.quotas?.maxBiometricDevices, 'device', 'devices')}
          </span>
        </div>
      </div>

      <div className="border-t border-[#E4E7EC] pt-3 space-y-2 text-[13px]">
        <div className="flex justify-between text-[#475467]">
          <span>Subscription fee</span>
          <span>{formatMoney(originalBase, currency)}</span>
        </div>
        {planDiscountAmount > 0 && (
          <div className="flex justify-between text-[#15803D]">
            <span>Plan discount</span>
            <span>-{formatMoney(planDiscountAmount, currency)}</span>
          </div>
        )}
        {couponDiscountAmount > 0 && (
          <div className="flex justify-between text-[#15803D]">
            <span>Coupon ({appliedCouponCode || quote?.pricing?.couponCode})</span>
            <span>-{formatMoney(couponDiscountAmount, currency)}</span>
          </div>
        )}
        <div className="flex justify-between text-[#475467]">
          <span>{taxAmount > 0 ? `GST (${taxRate}%)` : 'Taxes'}</span>
          <span>{taxAmount > 0 ? formatMoney(taxAmount, currency) : 'Included / ₹0'}</span>
        </div>
        {onApplyCoupon && (
          <div className="pt-2 space-y-1.5">
            {appliedCouponCode ? (
              <div className="flex items-center justify-between rounded border border-[#ABEFC6] bg-[#ECFDF3] px-2.5 py-1.5 text-[12px] text-[#067647]">
                <span className="font-mono font-semibold">{appliedCouponCode} applied</span>
                <button type="button" onClick={onRemoveCoupon} className="underline font-medium cursor-pointer">
                  Remove
                </button>
              </div>
            ) : (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={couponCode}
                  onChange={(e) => onCouponCodeChange?.(e.target.value.toUpperCase())}
                  placeholder="Coupon code"
                  aria-label="Coupon code"
                  className="flex-1 min-w-0 rounded border border-[#D0D5DD] px-2.5 py-1.5 text-[12px] font-mono text-[#101828]"
                />
                <button
                  type="button"
                  disabled={quoteLoading || !couponCode.trim()}
                  onClick={onApplyCoupon}
                  className="rounded border border-[#D0D5DD] bg-[#F9FAFB] px-3 py-1.5 text-[12px] font-semibold text-[#344054] cursor-pointer disabled:opacity-50"
                >
                  Apply
                </button>
              </div>
            )}
            {couponError && <div className="text-[11px] text-[#B42318]">{couponError}</div>}
          </div>
        )}
        <div className="border-t border-[#E4E7EC] pt-2.5 flex items-baseline justify-between">
          <span className="text-[14px] font-semibold text-[#101828]">Subscription total</span>
          <span className="text-[20px] font-semibold text-[#101828]">
            {quoteLoading ? 'Updating...' : formatMoney(totalAmount, currency)}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="rounded-lg border border-[#E4E7EC] bg-white">
      {/* Mobile collapsible header */}
      <button
        type="button"
        onClick={() => setMobileOpen((v) => !v)}
        aria-expanded={mobileOpen}
        className="flex lg:hidden w-full items-center justify-between px-4 py-3.5 text-left"
      >
        <div>
          <div className="text-[13px] font-semibold text-[#101828]">
            {plan ? `${plan.name} · ${intervalMeta.label}` : 'Subscription summary'}
          </div>
          <div className="text-[12px] text-[#667085]">
            {plan ? `Total: ${formatMoney(totalAmount, currency)}` : 'No plan selected'}
          </div>
        </div>
        {mobileOpen ? <ChevronUp className="h-4 w-4 text-[#475467]" /> : <ChevronDown className="h-4 w-4 text-[#475467]" />}
      </button>

      <div className={`${mobileOpen ? 'block border-t border-[#E4E7EC]' : 'hidden'} lg:block p-5 sm:p-6`}>
        <h2 className="hidden lg:block text-[15px] font-semibold text-[#101828] mb-4">
          Subscription summary
        </h2>
        {summaryBody}
      </div>
    </div>
  );
}
