import React, { useEffect, useState } from 'react';
import { Mail, ArrowLeft, ArrowRight, CheckCircle2, AlertCircle } from 'lucide-react';
import authService from '../services/auth.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';

export default function ForgotPassword({ onNavigate }) {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState(null);
  const [error, setError] = useState(null);
  const [tenantBrand, setTenantBrand] = useState(null);

  const tenantSlug = new URLSearchParams(window.location.search).get('tenantSlug') || '';

  useEffect(() => {
    if (!tenantSlug) return;
    authService.getTenantBySlug(tenantSlug).then((t) => {
      if (t) setTenantBrand(t);
    });
  }, [tenantSlug]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await authService.forgotPassword(email.trim());
      setSubmittedMessage(
        res.message ||
          'If an active account exists for this email address, a password reset link has been sent.'
      );
    } catch (err) {
      setError(err.message || 'Unable to process request right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const goToLogin = (e) => {
    if (e) e.preventDefault();
    if (onNavigate) onNavigate('/login');
    else window.location.href = '/login';
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F5F5F5] flex flex-col justify-between selection:bg-[#D62E1F] selection:text-white">
      <header className="h-16 px-6 sm:px-10 border-b border-[#252525] bg-[#111111] flex items-center justify-between">
        <a href="/login" onClick={goToLogin} className="flex items-center gap-3">
          {tenantBrand?.logoUrl ? (
            <img src={tenantBrand.logoUrl} alt={tenantBrand.name} className="w-8 h-8 rounded object-cover" />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-[#D62E1F]/15 border border-[#F24B3D]/40 flex items-center justify-center text-[#F24B3D] font-bold text-xs">
              {(tenantBrand?.name || DEFAULT_SAAS_BRAND.appName).charAt(0).toUpperCase()}
            </div>
          )}
          <span className="font-display font-bold text-sm uppercase tracking-tight text-[#F5F5F7]">
            {tenantBrand?.name || DEFAULT_SAAS_BRAND.appName}
          </span>
        </a>

        <a
          href="/login"
          onClick={goToLogin}
          className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#C2C5CC] hover:text-[#F24B3D] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Sign In</span>
        </a>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#16161A] border border-[#2A2A32] rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
          {submittedMessage ? (
            <div className="space-y-5 text-center py-4">
              <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h1 className="mm-page-title text-2xl">CHECK YOUR EMAIL</h1>
                <p className="text-sm text-[#C2C5CC] leading-relaxed">{submittedMessage}</p>
                <p className="text-xs text-[#9CA0A8] pt-1">
                  Reset links expire in 30 minutes. If email is not configured on this server, ask an HQ Administrator for a manual reset link.
                </p>
              </div>
              <button
                type="button"
                onClick={goToLogin}
                className="mm-btn-primary w-full rounded-xl"
              >
                <span>Return to Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-2 border-b border-[#252525] pb-4">
                <span className="font-label text-[#F24B3D]">ACCOUNT RECOVERY</span>
                <h1 className="mm-page-title text-2xl sm:text-3xl">FORGOT PASSWORD</h1>
                <p className="text-xs text-[#C2C5CC]">
                  Enter your registered email address to receive a single-use password reset link.
                </p>
              </div>

              {error && (
                <div className="p-3.5 rounded-xl bg-[#111111] border border-[#EB3E2E] text-xs text-[#F5F5F5] flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-[#F24B3D] shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-1.5">
                  <label htmlFor="recovery-email" className="block text-xs font-bold uppercase tracking-wider text-[#F5F5F5]">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#9CA0A8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="recovery-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@domain.com"
                      className="mm-input pl-10"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="mm-btn-primary w-full rounded-xl min-h-[48px]"
                >
                  <span>{submitting ? 'SENDING...' : 'SEND RESET LINK'}</span>
                  {!submitting && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
