import React, { useEffect } from 'react';
import { ArrowRight, Building2, CheckCircle2, UserPlus } from 'lucide-react';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';
import authService from '../services/auth.js';
import AuthLayout from '../components/Auth/AuthLayout.jsx';
import AuthHeader from '../components/Auth/AuthHeader.jsx';
import AuthButton from '../components/Auth/AuthButton.jsx';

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
    <AuthLayout
      onNavigate={onNavigate}
      mobileBackHref="/login"
      mobileBackLabel="Sign In"
      maxWidthClass="max-w-[520px]"
    >
      <AuthHeader
        title={`Get started with ${DEFAULT_SAAS_BRAND.appName}`}
        subtitle="Choose whether you are setting up a gym business or joining an existing gym as a member."
        backLabel="Back to Sign In"
        backHref="/login"
        onBack={(e) => go('/login', e)}
      />

      <div className="space-y-4">
        <div
          className="rounded-lg border p-5 space-y-4"
          style={{ backgroundColor: '#FFFFFF', borderColor: '#E2E8F0' }}
        >
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'rgba(214, 46, 31, 0.1)', color: '#D62E1F' }}
            >
              <Building2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-[16px] font-semibold" style={{ color: '#0F172A' }}>
                Register Your Gym
              </h3>
              <p className="text-[13px] mt-1 leading-relaxed" style={{ color: '#64748B' }}>
                Launch your gym workspace, select a subscription plan, and manage members, staff, and billing.
              </p>
            </div>
          </div>
          <ul className="space-y-1.5 text-[12px]" style={{ color: '#64748B' }}>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>Flexible subscription plans and guided onboarding</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>Owner &amp; branch admin portals</span>
            </li>
          </ul>
          <AuthButton variant="primary" onClick={(e) => go('/register-gym', e)}>
            <span>Register Your Gym</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </AuthButton>
        </div>

        <div
          className="rounded-lg border p-5 space-y-4"
          style={{ backgroundColor: '#F8FAFC', borderColor: '#E2E8F0' }}
        >
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-lg border flex items-center justify-center shrink-0"
              style={{ backgroundColor: '#FFFFFF', borderColor: '#E2E8F0', color: '#0F2942' }}
            >
              <UserPlus className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-[16px] font-semibold" style={{ color: '#0F172A' }}>
                Join Your Gym
              </h3>
              <p className="text-[13px] mt-1 leading-relaxed" style={{ color: '#64748B' }}>
                Search for your gym, select your branch, and create or activate your member account.
              </p>
            </div>
          </div>
          <AuthButton variant="secondary" onClick={(e) => go('/register-member', e)}>
            <span>Join Your Gym</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </AuthButton>
        </div>
      </div>

      <p className="text-[13px] text-center" style={{ color: '#64748B' }}>
        Already have an account?{' '}
        <a
          href="/login"
          onClick={(e) => go('/login', e)}
          className="font-semibold hover:underline"
          style={{ color: '#D62E1F' }}
        >
          Sign in
        </a>
      </p>
    </AuthLayout>
  );
}
