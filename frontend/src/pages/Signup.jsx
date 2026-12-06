import React, { useEffect } from 'react';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, UserPlus } from 'lucide-react';
import BrandLogo from '../components/Brand/BrandLogo.jsx';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';
import authService from '../services/auth.js';

export default function Signup({ onNavigate }) {
  useEffect(() => {
    if (authService.isAuthenticated()) {
      const target = authService.getDashboardRoute(authService.getUser());
      if (onNavigate) onNavigate(target);
      else window.location.replace(target);
    }
  }, [onNavigate]);

  const go = (path, e) => {
    if (e) e.preventDefault();
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F8] text-[#111114] flex flex-col justify-between">
      {/* Top Navigation */}
      <header className="border-b border-[#DCE1E8] bg-white">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a href="/" onClick={(e) => go('/', e)} className="inline-flex items-center">
            <BrandLogo variant="horizontal" theme="light" size="md" />
          </a>

          <div className="flex items-center gap-3">
            <a
              href="/"
              onClick={(e) => go('/', e)}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] hover:text-[#111114] px-3 py-2 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to Website
            </a>
            <a
              href="/login"
              onClick={(e) => go('/login', e)}
              className="inline-flex items-center justify-center rounded-lg border border-[#DCE1E8] bg-white px-4 py-2 text-xs font-semibold text-[#111114] hover:border-[#D62E1F] transition-colors"
            >
              Sign In
            </a>
          </div>
        </div>
      </header>

      {/* Main Selection Content */}
      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:py-16">
        <div className="w-full max-w-4xl space-y-8">
          <div className="text-center max-w-xl mx-auto space-y-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111114]">
              Join or register with {DEFAULT_SAAS_BRAND.appName}
            </h1>
            <p className="text-sm text-[#475569]">
              Choose whether you are setting up a gym business or joining an existing gym as a member.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Option 1: Register Your Gym */}
            <div className="rounded-xl border border-[#DCE1E8] bg-white p-6 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="w-11 h-11 rounded-lg bg-[#D62E1F]/10 border border-[#D62E1F]/25 flex items-center justify-center text-[#D62E1F]">
                  <Building2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-[#111114]">Register Your Gym</h2>
                  <p className="text-sm text-[#475569] leading-relaxed">
                    Launch your gym workspace, select a subscription plan, configure branches, and manage members and billing.
                  </p>
                </div>
                <ul className="space-y-2 pt-2 text-xs text-[#475569]">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />
                    <span>Live subscription plans and flexible billing intervals</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />
                    <span>Guided gym onboarding and owner admin dashboard</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={(e) => go('/register-gym', e)}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#D62E1F] hover:bg-[#B52115] px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                <span>Register Your Gym</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Option 2: Join Your Gym */}
            <div className="rounded-xl border border-[#DCE1E8] bg-white p-6 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="w-11 h-11 rounded-lg bg-[#111114]/5 border border-[#DCE1E8] flex items-center justify-center text-[#111114]">
                  <UserPlus className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-[#111114]">Join Your Gym</h2>
                  <p className="text-sm text-[#475569] leading-relaxed">
                    Search for your gym, verify online registration availability, choose your branch, and create or activate your member account.
                  </p>
                </div>
                <ul className="space-y-2 pt-2 text-xs text-[#475569]">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />
                    <span>Search participating gyms by name or city</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />
                    <span>New member signup or existing member web activation</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={(e) => go('/register-member', e)}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#111114] bg-white hover:bg-[#F8FAFC] px-5 py-3 text-sm font-semibold text-[#111114] transition-colors cursor-pointer"
              >
                <span>Join Your Gym</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="text-center text-xs text-[#475569]">
            Already have an account?{' '}
            <a
              href="/login"
              onClick={(e) => go('/login', e)}
              className="font-semibold text-[#D62E1F] hover:underline"
            >
              Sign in to {DEFAULT_SAAS_BRAND.appName}
            </a>
          </div>
        </div>
      </main>

      <footer className="border-t border-[#DCE1E8] bg-white py-4 px-4 text-center text-xs text-[#596270]">
        © {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.legalEntityName}. All rights reserved.
      </footer>
    </div>
  );
}
