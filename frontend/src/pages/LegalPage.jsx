import React from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';

export default function LegalPage({ type = 'terms', onNavigate }) {
  const isPrivacy = type === 'privacy';
  const go = (path) => {
    if (onNavigate) onNavigate(path);
    else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div className="min-h-screen bg-[#090909] text-[#F5F5F5] px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-3xl rounded-2xl border border-[#262626] bg-[#121212] p-6 sm:p-10 space-y-6">
        <button
          type="button"
          onClick={() => go('/')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B8B8B8] hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Home
        </button>

        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-6 w-6 text-[#EB3E2E]" />
          <h1 className="text-2xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
            {isPrivacy ? 'Privacy Policy' : 'Terms of Service'} — {DEFAULT_SAAS_BRAND.name}
          </h1>
        </div>

        <div className="space-y-4 text-xs sm:text-sm text-[#B8B8B8] leading-relaxed">
          {isPrivacy ? (
            <>
              <p>
                Man &amp; Machine operates as a multi-tenant gym management SaaS platform. Each gym organization&apos;s
                member, attendance, financial, and biometric records are logically isolated by tenant ID.
              </p>
              <p>
                Biometric templates and device mappings are processed only with explicit member consent and are never
                shared across gym tenants or exposed to unauthorized third parties.
              </p>
              <p>
                SaaS subscription payments are processed via verified server-side payment orders. Payment card and
                webhook secrets are never stored in browser storage.
              </p>
            </>
          ) : (
            <>
              <p>
                By registering a gym workspace on Man &amp; Machine, you agree to maintain accurate business and owner
                contact details and to use the platform in accordance with your active subscription plan limits.
              </p>
              <p>
                Feature availability and resource quotas (members, branches, employees, and biometric devices) are
                governed by your active SaaS subscription. Plan upgrades take effect upon verified payment; downgrades
                preserve existing records while enforcing the new plan&apos;s creation limits.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
