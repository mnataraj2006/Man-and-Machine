import React from 'react';
import { ArrowRight, Lock, Sparkles } from 'lucide-react';

export default function FeatureUpgradeGate({
  featureLabel,
  featureCode,
  entitlements,
  onNavigate,
}) {
  const currentPlanName = entitlements?.plan?.name || 'Starter';

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-[#EB3E2E]/40 bg-[#141414] p-8 text-center space-y-5">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EB3E2E]/15 text-[#EB3E2E]">
        <Lock className="h-7 w-7" />
      </div>

      <div className="space-y-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EB3E2E]/30 bg-[#EB3E2E]/10 px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#EB3E2E]">
          <Sparkles className="h-3 w-3" /> Plan Upgrade Required
        </span>
        <h2 className="text-xl sm:text-2xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
          {featureLabel} Is Not Included in Your Current Plan
        </h2>
        <p className="text-xs sm:text-sm text-[#A5A5A5]">
          Your gym is currently on the <strong className="text-white">{currentPlanName}</strong> plan, which does not include{' '}
          <span className="text-[#D4D4D4]">{featureLabel}</span> (<code className="font-mono text-[11px] text-[#EB3E2E]">{featureCode}</code>).
          Upgrade your SaaS subscription to unlock this module immediately without losing any existing data.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={() => onNavigate && onNavigate('/admin/settings/billing')}
          className="inline-flex items-center gap-2 rounded-xl bg-[#EB3E2E] px-6 py-3 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#d63425] cursor-pointer"
        >
          <span>Upgrade Plan</span>
          <ArrowRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate && onNavigate('/admin/dashboard')}
          className="rounded-xl border border-[#303030] bg-[#1A1A1A] px-5 py-3 text-xs font-semibold text-[#C8C8C8] hover:text-white cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>
    </div>
  );
}
