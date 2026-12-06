import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, ArrowLeft, ArrowRight, Lock, Mail, AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';
import authService from '../services/auth.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';
import BrandLogo from '../components/Brand/BrandLogo.jsx';

export default function Login({ onNavigate }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
      setStatusBanner('Your account is now active. Sign in using your new password.');
    } else if (params.get('reset') === '1') {
      setStatusBanner('Password updated successfully. Sign in with your new password.');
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

  const brandName = tenantBrand?.name || DEFAULT_SAAS_BRAND.appName;

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F5F5F7] flex flex-col justify-between selection:bg-[#D62E1F] selection:text-white">
      {/* Mobile Compact Header (< 1024px) */}
      <header className="lg:hidden h-16 px-4 sm:px-6 bg-[#09090B]/95 backdrop-blur-md border-b border-[#202027] flex items-center justify-between sticky top-0 z-30">
        <BrandLogo
          variant="compact"
          theme="dark"
          size="sm"
          tenantBrand={tenantBrand}
          subtitle={tenantBrand ? 'Workspace Sign In' : DEFAULT_SAAS_BRAND.subtitle}
        />
        <button
          type="button"
          onClick={(e) => go('/', e)}
          className="text-xs font-medium text-[#C2C5CC] hover:text-white cursor-pointer"
        >
          Website
        </button>
      </header>

      {/* Main Split View */}
      <main className="flex-1 w-full flex flex-col lg:flex-row">
        {/* Left Brand Panel */}
        <section className="hidden lg:flex w-[44%] bg-[#111114] border-r border-[#202027] p-12 xl:p-16 flex-col justify-between">
          <BrandLogo
            variant="horizontal"
            theme="dark"
            size="lg"
            tenantBrand={tenantBrand}
            subtitle={tenantBrand ? 'Member & Staff Portal' : DEFAULT_SAAS_BRAND.subtitle}
          />

          <div className="my-auto py-10 space-y-5 max-w-md">
            <h1 className="font-display text-4xl xl:text-5xl font-bold uppercase tracking-tight text-white" style={{ lineHeight: 1.05 }}>
              Unified Gym Access, Billing &amp; Coaching.
            </h1>
            <p className="text-sm text-[#C2C5CC] leading-relaxed">
              Sign in with your assigned account credentials to enter your authorized workspace.
              Accounts with TOTP two-factor authentication enabled are prompted after password verification.
            </p>
            <div className="pt-4 border-t border-[#202027] grid grid-cols-2 gap-4 text-xs text-[#9CA0A8]">
              <div>
                <div className="font-semibold text-[#F5F5F7]">Role-Isolated</div>
                <div>Permissions enforced per branch</div>
              </div>
              <div>
                <div className="font-semibold text-[#F5F5F7]">MFA Ready</div>
                <div>Authenticator &amp; recovery codes</div>
              </div>
            </div>
          </div>

          <div className="text-xs font-mono text-[#9CA0A8] border-t border-[#202027] pt-4 flex items-center justify-between">
            <span>{brandName.toUpperCase()} WORKSPACE</span>
            <span>MULTI-TENANT SAAS</span>
          </div>
        </section>

        {/* Right Form Panel */}
        <section className="flex-1 bg-[#09090B] p-6 sm:p-10 lg:p-14 xl:p-16 flex flex-col justify-center items-center">
          <div className="w-full max-w-md flex flex-col gap-6">
            <div className="hidden lg:flex items-center justify-between w-full">
              <a
                href="/"
                onClick={(e) => go('/', e)}
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#C2C5CC] hover:text-white transition-colors py-1"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Back to Website</span>
              </a>
              <span className="text-xs font-mono text-[#9CA0A8]">Secure Sign In</span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-2xl sm:text-3xl font-bold uppercase tracking-tight text-white">
                Sign In to Your Account
              </h2>
              <p className="text-sm text-[#9CA0A8]">
                {tenantBrand ? `Signing into ${tenantBrand.name}.` : 'Enter your email and password to continue.'}
              </p>
            </div>

            {statusBanner && (
              <div
                role="status"
                className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-xs text-emerald-200 flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">{statusBanner}</p>
              </div>
            )}

            {serverNotice && (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/40 text-xs text-red-200 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">{serverNotice.message}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full" noValidate>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="email" className="text-xs font-semibold text-[#C2C5CC] flex items-center justify-between">
                  <span>Email Address</span>
                  {errors.email && <span className="text-xs text-[#F87171] font-normal">{errors.email}</span>}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#9CA0A8]">
                    <Mail className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <input
                    id="email"
                    type="email"
                    name="email"
                    autoComplete="email"
                    value={email}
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
                    className={`mm-input pl-10 ${errors.email ? 'border-[#F87171]' : ''}`}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className="text-xs font-semibold text-[#C2C5CC]">
                    Password
                  </label>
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
                    className="text-xs text-[#C2C5CC] hover:text-[#F24B3D] font-medium transition-colors cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#9CA0A8]">
                    <Lock className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
                    }}
                    placeholder="Enter your password"
                    className={`mm-input pl-10 pr-12 ${errors.password ? 'border-[#F87171]' : ''}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#9CA0A8] hover:text-[#F5F5F7] transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.password && <span className="text-xs text-[#F87171]">{errors.password}</span>}
              </div>

              {mfaRequired && (
                <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5F5F7]">
                      <KeyRound className="w-3.5 h-3.5 text-[#F24B3D]" aria-hidden="true" />
                      Two-Factor Authentication Required
                    </span>
                    <button
                      type="button"
                      onClick={() => setUseRecovery((r) => !r)}
                      className="text-xs font-medium text-[#F24B3D] hover:underline cursor-pointer"
                    >
                      {useRecovery ? 'Use authenticator code' : 'Use recovery code'}
                    </button>
                  </div>
                  {!useRecovery ? (
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="Enter 6-digit code"
                      aria-label="6-digit authenticator code"
                      className="mm-input font-mono tracking-widest"
                    />
                  ) : (
                    <input
                      type="text"
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      placeholder="Enter single-use recovery code"
                      aria-label="Recovery code"
                      className="mm-input font-mono"
                    />
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full mt-1 min-h-[46px] inline-flex items-center justify-center gap-2 bg-[#D62E1F] hover:bg-[#BD2417] text-white font-semibold text-sm py-3 px-6 rounded-lg transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <span>Signing in...</span>
                ) : (
                  <>
                    <span>Sign In</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            <div className="pt-5 border-t border-[#202027] flex flex-col gap-3 text-center">
              <span className="text-xs text-[#9CA0A8]">New to {DEFAULT_SAAS_BRAND.appName}?</span>
              {resolvedTenantSlug ? (
                <button
                  type="button"
                  onClick={(e) => go(`/register-member/${resolvedTenantSlug}`, e)}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 bg-[#16161A] hover:bg-[#1E1E24] hover:border-[#F24B3D] text-[#F5F5F7] border border-[#2A2A32] font-semibold text-sm py-2.5 px-6 rounded-lg transition-colors cursor-pointer"
                >
                  <span>Join {tenantBrand?.name || 'This Gym'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={(e) => go('/register-gym', e)}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 bg-[#16161A] hover:bg-[#1E1E24] hover:border-[#F24B3D] text-[#F5F5F7] border border-[#2A2A32] font-semibold text-xs py-2.5 px-4 rounded-lg transition-colors cursor-pointer"
                  >
                    <span>Register Your Gym</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => go('/register-member', e)}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 bg-[#16161A] hover:bg-[#1E1E24] hover:border-[#F24B3D] text-[#F5F5F7] border border-[#2A2A32] font-semibold text-xs py-2.5 px-4 rounded-lg transition-colors cursor-pointer"
                  >
                    <span>Join Your Gym</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="w-full bg-[#09090B] border-t border-[#202027] py-4 px-6 text-center text-xs text-[#9CA0A8]">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>© {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.appName}. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <a href="/terms" onClick={(e) => go('/terms', e)} className="hover:text-white">Terms</a>
            <a href="/privacy" onClick={(e) => go('/privacy', e)} className="hover:text-white">Privacy</a>
            <a href="/register-gym" onClick={(e) => go('/register-gym', e)} className="hover:text-white">Register Your Gym</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
