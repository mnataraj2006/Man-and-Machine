import React, { useState } from 'react';
import { ArrowLeft, Check, CreditCard, Edit3, ShieldCheck, AlertCircle } from 'lucide-react';
import { BILLING_INTERVALS, FEATURE_LABELS, formatLimit, formatMoney } from './registrationConstants.js';

export default function ReviewPayStep({
  plan,
  billingInterval,
  quote,
  gym,
  owner,
  branch,
  pendingOrder,
  paymentStatus,
  busy,
  onEditStep,
  onBack,
  onInitiatePayment,
  onSandboxComplete,
  onSandboxFail,
  onCancelPayment,
  sandboxAccessKey = '',
  onChangeSandboxAccessKey,
  onNavigate,
}) {
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [legalError, setLegalError] = useState(false);

  const intervalMeta = BILLING_INTERVALS.find((i) => i.key === billingInterval) || BILLING_INTERVALS[0];
  const currency = quote?.pricing?.currency || plan?.currency || 'INR';
  const baseAmount = quote?.pricing?.baseAmount ?? 0;
  const discountAmount = quote?.pricing?.discountAmount ?? 0;
  const taxAmount = quote?.pricing?.taxAmount ?? 0;
  const taxRate = quote?.pricing?.taxRate ?? 0;
  const totalAmount = quote?.pricing?.totalAmount ?? baseAmount;
  const isFreeOrTrial = totalAmount === 0;

  const handlePayClick = () => {
    if (!acceptedLegal) {
      setLegalError(true);
      return;
    }
    setLegalError(false);
    onInitiatePayment({ marketingOptIn });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] sm:text-[32px] font-semibold tracking-tight text-[#101828]">
          Review your subscription
        </h1>
        <p className="mt-1.5 text-[15px] text-[#475467]">
          Confirm your gym information and subscription before completing your registration.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Registration summary */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-lg border border-[#E4E7EC] bg-white p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-[#101828]">Business information</h2>
              <button
                type="button"
                onClick={() => onEditStep(2)}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-[#D92D20] hover:underline"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit
              </button>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-[13px] pt-1">
              <div><dt className="text-[#667085]">Gym name</dt><dd className="font-medium text-[#101828]">{gym.name}</dd></div>
              {gym.legalName && <div><dt className="text-[#667085]">Legal entity</dt><dd className="font-medium text-[#101828]">{gym.legalName}</dd></div>}
              <div><dt className="text-[#667085]">Email</dt><dd className="text-[#101828]">{gym.email}</dd></div>
              <div><dt className="text-[#667085]">Phone</dt><dd className="text-[#101828]">{gym.phone}</dd></div>
              <div className="sm:col-span-2">
                <dt className="text-[#667085]">Address</dt>
                <dd className="text-[#101828]">{[gym.address, gym.city, gym.state, gym.postalCode, gym.country].filter(Boolean).join(', ')}</dd>
              </div>
              {gym.gstin && <div><dt className="text-[#667085]">GSTIN</dt><dd className="text-[#101828]">{gym.gstin}</dd></div>}
            </dl>
          </div>

          <div className="rounded-lg border border-[#E4E7EC] bg-white p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-[#101828]">Owner account</h2>
              <button
                type="button"
                onClick={() => onEditStep(3)}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-[#D92D20] hover:underline"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit
              </button>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-[13px] pt-1">
              <div><dt className="text-[#667085]">Name</dt><dd className="font-medium text-[#101828]">{owner.name}</dd></div>
              <div><dt className="text-[#667085]">Email</dt><dd className="text-[#101828]">{owner.email}</dd></div>
              <div><dt className="text-[#667085]">Phone</dt><dd className="text-[#101828]">{owner.phone}</dd></div>
            </dl>
          </div>

          <div className="rounded-lg border border-[#E4E7EC] bg-white p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-[#101828]">First branch</h2>
              <button
                type="button"
                onClick={() => onEditStep(3)}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-[#D92D20] hover:underline"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit
              </button>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-[13px] pt-1">
              <div><dt className="text-[#667085]">Branch name</dt><dd className="font-medium text-[#101828]">{branch.name}</dd></div>
              <div><dt className="text-[#667085]">Regional</dt><dd className="text-[#101828]">{branch.currency} · {branch.timezone}</dd></div>
              <div className="sm:col-span-2">
                <dt className="text-[#667085]">Address</dt>
                <dd className="text-[#101828]">{branch.useGymAddress !== false ? gym.address : branch.address}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-lg border border-[#E4E7EC] bg-white p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-[#101828]">Subscription</h2>
              <button
                type="button"
                onClick={() => onEditStep(1)}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-[#D92D20] hover:underline"
              >
                <Edit3 className="h-3.5 w-3.5" /> Change
              </button>
            </div>
            <div className="text-[13px] text-[#475467] space-y-1">
              <div className="font-medium text-[#101828]">{plan?.name} ({intervalMeta.label})</div>
              <div>
                {formatLimit(plan?.quotas?.maxBranches, 'branch', 'branches')} ·{' '}
                {formatLimit(plan?.quotas?.maxMembers, 'member', 'members')} ·{' '}
                {formatLimit(plan?.quotas?.maxBiometricDevices, 'device', 'devices')}
              </div>
              <div className="pt-1 text-[#667085]">
                {(plan?.enabledFeatures || []).map((f) => FEATURE_LABELS[f] || f).join(' • ') || 'Core GymOS features'}
              </div>
            </div>
          </div>
        </div>

        {/* Right column: Payment summary & action */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-lg border border-[#E4E7EC] bg-white p-6 space-y-4">
            <h2 className="text-[18px] font-semibold text-[#101828]">Payment summary</h2>

            <div className="space-y-2 text-[14px] text-[#475467]">
              <div className="flex justify-between">
                <span>{plan?.name} ({intervalMeta.label})</span>
                <span className="text-[#101828]">{formatMoney(baseAmount, currency)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-[#15803D]">
                  <span>Discount</span>
                  <span>-{formatMoney(discountAmount, currency)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>{taxAmount > 0 ? `GST (${taxRate}%)` : 'Taxes'}</span>
                <span>{taxAmount > 0 ? formatMoney(taxAmount, currency) : '₹0'}</span>
              </div>
            </div>

            <div className="border-t border-[#E4E7EC] pt-3 flex items-baseline justify-between">
              <span className="text-[15px] font-semibold text-[#101828]">Total payable</span>
              <span className="text-[28px] font-semibold text-[#101828]">
                {formatMoney(totalAmount, currency)}
              </span>
            </div>

            <div className="text-[12px] text-[#667085] space-y-1 border-t border-[#E4E7EC] pt-3">
              <div>Billing period: {intervalMeta.label} ({intervalMeta.months} {intervalMeta.months === 1 ? 'month' : 'months'})</div>
              <div>Renewal: Manual or gateway renewal prior to period end</div>
            </div>

            {!pendingOrder ? (
              <div className="space-y-4 pt-2">
                <div className="space-y-2.5 text-[13px] text-[#475467]">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acceptedLegal}
                      onChange={(e) => {
                        setAcceptedLegal(e.target.checked);
                        if (e.target.checked) setLegalError(false);
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-[#D0D5DD] text-[#D92D20] focus:ring-[#D92D20]"
                    />
                    <span>
                      I agree to the{' '}
                      <button type="button" onClick={() => onNavigate?.('/terms')} className="text-[#D92D20] underline">
                        Terms of Service
                      </button>{' '}
                      and{' '}
                      <button type="button" onClick={() => onNavigate?.('/privacy')} className="text-[#D92D20] underline">
                        Privacy Policy
                      </button>.
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={marketingOptIn}
                      onChange={(e) => setMarketingOptIn(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#D0D5DD] text-[#D92D20] focus:ring-[#D92D20]"
                    />
                    <span>Send me product updates and release notes (optional)</span>
                  </label>
                </div>

                {legalError && (
                  <div className="flex items-center gap-2 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-3 py-2 text-[12px] text-[#B42318]" role="alert">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>Please accept the Terms of Service and Privacy Policy to continue.</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePayClick}
                  style={{ backgroundColor: '#D92D20', color: '#FFFFFF' }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#D92D20] h-12 px-5 text-[15px] font-medium !text-white hover:bg-[#B42318] disabled:opacity-60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92D20] focus-visible:ring-offset-2"
                >
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {busy
                      ? 'Preparing checkout...'
                      : isFreeOrTrial
                        ? 'Activate gym workspace'
                        : `Pay ${formatMoney(totalAmount, currency)} securely`}
                  </span>
                </button>

                <div className="flex items-center justify-center gap-1.5 text-[12px] text-[#667085]">
                  <ShieldCheck className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                  <span>Workspace is activated only after server-side payment verification</span>
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-3">
                {pendingOrder.order?.provider === 'SANDBOX' ? (
                  pendingOrder.sandboxTestingEnabled ? (
                    pendingOrder.sandboxAuthorized ? (
                      <>
                        <div className="text-[13px] font-semibold text-[#B45309]">
                          Sandbox Testing Mode — No real payment will be charged.
                        </div>
                        <div className="text-[12px] text-[#475467]">
                          Reference: <span className="font-medium text-[#101828]">{pendingOrder.registrationRef}</span>
                        </div>
                        <div className="flex flex-col gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onSandboxComplete?.()}
                            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#15803D] h-11 px-4 text-[14px] font-medium text-white hover:bg-[#166534] disabled:opacity-60 cursor-pointer"
                          >
                            <Check className="h-4 w-4" />
                            <span>{busy ? 'Completing payment...' : 'Simulate Successful Payment'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onSandboxFail?.()}
                            className="w-full rounded-md border border-[#FECDCA] bg-white h-10 px-4 text-[13px] font-medium text-[#B42318] hover:bg-[#FEF3F2] disabled:opacity-60 cursor-pointer"
                          >
                            Simulate Failed Payment
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={onCancelPayment}
                            className="w-full rounded-md border border-[#D0D5DD] bg-white h-10 px-4 text-[13px] font-medium text-[#344054] hover:bg-[#F8F9FB] disabled:opacity-60 cursor-pointer"
                          >
                            Cancel Payment
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-[13px] font-semibold text-[#B45309]">
                          Tester Authorization Required
                        </div>
                        <p className="text-[12px] text-[#475467]">
                          Sandbox testing is restricted to authorized testers. Enter a sandbox test access code provided by the Platform Owner to continue.
                        </p>
                        <input
                          type="password"
                          value={sandboxAccessKey}
                          onChange={(e) => onChangeSandboxAccessKey?.(e.target.value)}
                          placeholder="Enter sandbox access code"
                          className="w-full px-3 py-2 rounded-md border border-[#D0D5DD] bg-white text-[13px] text-[#101828]"
                        />
                        <div className="flex flex-col gap-2">
                          <button
                            type="button"
                            disabled={busy || !sandboxAccessKey.trim()}
                            onClick={() => onSandboxComplete?.(sandboxAccessKey)}
                            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#15803D] h-11 px-4 text-[14px] font-medium text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="h-4 w-4" />
                            <span>{busy ? 'Verifying...' : 'Authorize & Simulate Payment'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={onCancelPayment}
                            className="w-full rounded-md border border-[#D0D5DD] bg-white h-10 px-4 text-[13px] font-medium text-[#344054] hover:bg-[#F8F9FB] cursor-pointer"
                          >
                            Cancel Payment
                          </button>
                        </div>
                      </>
                    )
                  ) : (
                    <>
                      <div className="text-[13px] font-semibold text-[#B42318]">
                        Sandbox payment completion is disabled in this environment.
                      </div>
                      <p className="text-[12px] text-[#475467]">
                        Reference: <span className="font-medium text-[#101828]">{pendingOrder.registrationRef}</span>
                      </p>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={onCancelPayment}
                        className="w-full rounded-md border border-[#D0D5DD] bg-white h-10 px-4 text-[13px] font-medium text-[#344054] hover:bg-[#F8F9FB] cursor-pointer"
                      >
                        Cancel Payment
                      </button>
                    </>
                  )
                ) : (
                  <>
                    <div className="text-[13px] font-semibold text-[#B45309]">
                      {paymentStatus || `${pendingOrder.order?.provider || 'Payment'} checkout pending`}
                    </div>
                    <div className="text-[12px] text-[#475467]">
                      Reference: <span className="font-medium text-[#101828]">{pendingOrder.registrationRef}</span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onCancelPayment}
                      className="w-full rounded-md border border-[#D0D5DD] bg-white h-10 px-4 text-[13px] font-medium text-[#344054] hover:bg-[#F8F9FB] cursor-pointer"
                    >
                      Cancel Payment
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onBack}
            disabled={busy}
            className="inline-flex items-center gap-2 text-[14px] font-medium text-[#475467] hover:text-[#101828]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to owner account
          </button>
        </div>
      </div>
    </div>
  );
}
