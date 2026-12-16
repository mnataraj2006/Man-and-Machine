import React, { useState, useEffect } from 'react';
import { ArrowRight, KeyRound, Mail } from 'lucide-react';
import authService from '../services/auth.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';
import AuthLayout from '../components/Auth/AuthLayout.jsx';
import AuthHeader from '../components/Auth/AuthHeader.jsx';
import AuthForm from '../components/Auth/AuthForm.jsx';
import AuthInput from '../components/Auth/AuthInput.jsx';
import PasswordInput from '../components/Auth/PasswordInput.jsx';
import AuthButton from '../components/Auth/AuthButton.jsx';
import AuthAlert from '../components/Auth/AuthAlert.jsx';

export default function Login({ onNavigate }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverNotice, setServerNotice] = useState(null);
  const [statusBanner, setStatusBanner] = useState(null);
  const [tenantBrand, setTenantBrand] = useState(null);

  const resolvedTenantSlug = (() => {
    const querySlug = new URLSearchParams(window.location.search).get('tenantSlug');
    if (querySlug && querySlug.trim()) return querySlug.trim().toLowerCase();
    const pathMatch = window.location.pathname.match(/^\/login\/([a-z0-9-]+)\/?$/i);
    return pathMatch ? pathMatch[1].toLowerCase() : '';
  })();

  const redirectParam = new URLSearchParams(window.location.search).get('redirect') || '';

  useEffect(() => {
    if (authService.isAuthenticated()) {
      const target = authService.getSafeRedirectRoute(redirectParam, authService.getUser());
      if (onNavigate) {
        onNavigate(target);
      } else {
        window.history.replaceState({}, '', target);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    }
  }, [onNavigate, redirectParam]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('activated') === '1') {
      setStatusBanner({
        tone: 'success',
        message: 'Your account is now active. Sign in using your new password.',
      });
    } else if (params.get('reset') === '1') {
      setStatusBanner({
        tone: 'success',
        message: 'Password updated successfully. Sign in with your new password.',
      });
    } else if (params.get('expired') === '1' || params.get('reason') === 'session_expired') {
      setStatusBanner({
        tone: 'warning',
        message: 'Your session has expired. Please sign in again to continue.',
      });
    }
  }, []);

  useEffect(() => {
    if (!resolvedTenantSlug) return;
    authService.getTenantBySlug(resolvedTenantSlug).then((t) => {
      if (t) setTenantBrand(t);
    });
  }, [resolvedTenantSlug]);

  const validate = () => {
    const errs = {};
    if (!email.trim()) {
      errs.email = 'Please enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Please enter a valid email address.';
    }
    if (!password) {
      errs.password = 'Please enter your password.';
    } else if (password.length < 6) {
      errs.password = 'Password must be at least 6 characters.';
    }
    return errs;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setServerNotice(null);

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      const result = await authService.login({
        email: email.trim(),
        password,
        ...(resolvedTenantSlug ? { tenantSlug: resolvedTenantSlug } : {}),
        ...(mfaRequired && !useRecovery && mfaCode ? { mfaCode: mfaCode.trim() } : {}),
        ...(mfaRequired && useRecovery && recoveryCode ? { recoveryCode: recoveryCode.trim() } : {}),
      });
      let targetRoute = authService.getSafeRedirectRoute(redirectParam, result.user);
      const pendingPlanId = sessionStorage.getItem('mm_selected_plan_id');
      if (result.user?.role === 'CLIENT' && pendingPlanId && !redirectParam) {
        targetRoute = `/client/membership?planId=${pendingPlanId}`;
      }
      if (onNavigate) {
        onNavigate(targetRoute);
      } else {
        window.history.pushState({}, '', targetRoute);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    } catch (err) {
      if (err.code === 'MFA_REQUIRED') {
        setMfaRequired(true);
      }
      setServerNotice({
        type: 'error',
        message: err.message || 'Invalid email or password.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const go = (target, e) => {
    if (e) e.preventDefault();
    if (onNavigate) {
      onNavigate(target);
    } else {
      window.history.pushState({}, '', target);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <AuthLayout tenantBrand={tenantBrand} onNavigate={onNavigate} mobileBackHref="/" mobileBackLabel="Website">
      <AuthHeader
        title="Welcome back"
        subtitle={
          tenantBrand
            ? `Sign in to ${tenantBrand.name}.`
            : 'Sign in to your GymOS workspace.'
        }
        backLabel="Back to Website"
        backHref="/"
        onBack={(e) => go('/', e)}
      />

      {statusBanner && <AuthAlert tone={statusBanner.tone} message={statusBanner.message} />}
      {serverNotice && <AuthAlert tone="error" message={serverNotice.message} />}

      <AuthForm onSubmit={handleSubmit}>
        <AuthInput
          id="email"
          label="Email address"
          type="email"
          name="email"
          autoComplete="email"
          icon={Mail}
          value={email}
          error={errors.email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (mfaRequired) {
              setMfaRequired(false);
              setUseRecovery(false);
              setMfaCode('');
              setRecoveryCode('');
            }
            if (errors.email) setErrors((prev) => ({ ...prev, email: null }));
          }}
          placeholder="you@yourgym.com"
        />

        <PasswordInput
          id="password"
          label="Password"
          name="password"
          autoComplete="current-password"
          value={password}
          error={errors.password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
          }}
          placeholder="Enter your password"
          labelRight={
            <button
              type="button"
              onClick={(e) =>
                go(
                  resolvedTenantSlug
                    ? `/forgot-password?tenantSlug=${encodeURIComponent(resolvedTenantSlug)}`
                    : '/forgot-password',
                  e
                )
              }
              className="text-[13px] font-medium hover:underline cursor-pointer"
              style={{ color: '#D62E1F' }}
            >
              Forgot password?
            </button>
          }
        />

        {mfaRequired && (
          <div
            className="rounded-lg border p-4 space-y-3"
            style={{ backgroundColor: '#F8FAFC', borderColor: '#E2E8F0' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 text-[13px] font-semibold"
                style={{ color: '#0F172A' }}
              >
                <KeyRound className="w-4 h-4" style={{ color: '#D62E1F' }} aria-hidden="true" />
                Two-Factor Authentication Required
              </span>
              <button
                type="button"
                onClick={() => setUseRecovery((r) => !r)}
                className="text-[12px] font-medium hover:underline cursor-pointer"
                style={{ color: '#D62E1F' }}
              >
                {useRecovery ? 'Use verification code' : 'Use recovery code'}
              </button>
            </div>

            {!useRecovery ? (
              <AuthInput
                id="mfa-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="Enter 6-digit code"
                aria-label="6-digit authenticator code"
                inputClassName="font-mono tracking-widest"
              />
            ) : (
              <AuthInput
                id="recovery-code"
                type="text"
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value)}
                placeholder="Enter recovery code"
                aria-label="Recovery code"
                inputClassName="font-mono"
              />
            )}
          </div>
        )}

        <AuthButton
          type="submit"
          variant="primary"
          loading={isSubmitting}
          loadingText="Signing in…"
          className="mt-1"
        >
          <span>Sign In</span>
          {!isSubmitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
        </AuthButton>
      </AuthForm>

      <div
        className="pt-5 border-t flex flex-col gap-3"
        style={{ borderColor: '#E2E8F0' }}
      >
        <p className="text-[13px] text-center" style={{ color: '#64748B' }}>
          New to {DEFAULT_SAAS_BRAND.appName}?
        </p>

        {resolvedTenantSlug ? (
          <AuthButton
            variant="secondary"
            onClick={(e) => go(`/register-member/${resolvedTenantSlug}`, e)}
          >
            <span>Join {tenantBrand?.name || 'This Gym'}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </AuthButton>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <AuthButton
              variant="secondary"
              onClick={(e) => go('/register-gym', e)}
              className="text-[13px] px-4"
            >
              <span>Register Your Gym</span>
            </AuthButton>
            <AuthButton
              variant="secondary"
              onClick={(e) => go('/register-member', e)}
              className="text-[13px] px-4"
            >
              <span>Join Your Gym</span>
            </AuthButton>
          </div>
        )}
      </div>
    </AuthLayout>
  );
}
