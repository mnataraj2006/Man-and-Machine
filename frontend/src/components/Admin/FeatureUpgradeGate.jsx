import React from 'react';
import { ArrowRight, Lock, Sparkles } from 'lucide-react';

export default function FeatureUpgradeGate({
  featureLabel,
  featureCode,
  entitlements,
  onNavigate,
  portalType = 'admin',
  dashboardPath = '/admin/dashboard',
}) {
  const currentPlanName = entitlements?.plan?.name || 'Starter';
  const isAdmin = portalType === 'admin';

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-[#F24B3D]/40 bg-[#141414] p-8 text-center space-y-5">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#D62E1F]/15 text-[#F24B3D]">
        <Lock className="h-7 w-7" />
      </div>

      <div className="space-y-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F24B3D]/30 bg-[#D62E1F]/10 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#F24B3D]">
          <Sparkles className="h-3 w-3" /> {isAdmin ? 'Plan Upgrade Required' : 'Module Not Enabled'}
        </span>
        <h2 className="text-xl sm:text-2xl font-bold uppercase text-white" style={{ fontFamily: "'Barlow', sans-serif" }}>
          {featureLabel} Is Not Included in {isAdmin ? 'Your Current Plan' : "Your Gym's Plan"}
        </h2>
        <p className="text-xs sm:text-sm text-[#A5A5A5]">
          {isAdmin ? (
            <>
              Your gym is currently on the <strong className="text-white">{currentPlanName}</strong> plan, which does not include{' '}
              <span className="text-[#D4D4D4]">{featureLabel}</span> (<code className="font-mono text-[11px] text-[#F24B3D]">{featureCode}</code>).
              Upgrade your SaaS subscription to unlock this module immediately without losing any existing data.
            </>
          ) : (
            <>
              This gym is currently on the <strong className="text-white">{currentPlanName}</strong> plan, which does not include{' '}
              <span className="text-[#D4D4D4]">{featureLabel}</span> (<code className="font-mono text-[11px] text-[#F24B3D]">{featureCode}</code>).
              Please contact your gym administrator to enable this module.
            </>
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        {isAdmin && (
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('/admin/settings/billing')}
            className="inline-flex items-center gap-2 rounded-xl bg-[#D62E1F] px-6 py-3 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#d63425] cursor-pointer"
          >
            <span>Upgrade Plan</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onNavigate && onNavigate(dashboardPath)}
          className="rounded-xl border border-[#2A2A32] bg-[#1A1A1A] px-5 py-3 text-xs font-semibold text-[#C8C8C8] hover:text-white cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>
    </div>
  );
}
