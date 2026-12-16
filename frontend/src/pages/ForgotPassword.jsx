import React, { useEffect, useState } from 'react';
import { Mail, ArrowRight } from 'lucide-react';
import authService from '../services/auth.js';
import AuthLayout from '../components/Auth/AuthLayout.jsx';
import AuthHeader from '../components/Auth/AuthHeader.jsx';
import AuthForm from '../components/Auth/AuthForm.jsx';
import AuthInput from '../components/Auth/AuthInput.jsx';
import AuthButton from '../components/Auth/AuthButton.jsx';
import AuthAlert from '../components/Auth/AuthAlert.jsx';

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
    if (submitting) return;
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

  const loginPath = tenantSlug ? `/login/${encodeURIComponent(tenantSlug)}` : '/login';

  const goToLogin = (e) => {
    if (e) e.preventDefault();
    if (onNavigate) onNavigate(loginPath);
    else window.location.href = loginPath;
  };

  return (
    <AuthLayout
      tenantBrand={tenantBrand}
      onNavigate={onNavigate}
      mobileBackHref={loginPath}
      mobileBackLabel="Back to Sign In"
    >
      {submittedMessage ? (
        <div className="space-y-6">
          <AuthHeader
            title="Check your email"
            subtitle={submittedMessage}
            backLabel="Back to Sign In"
            backHref={loginPath}
            onBack={goToLogin}
          />

          <AuthAlert
            tone="info"
            message="Reset links expire in 30 minutes. If you do not receive an email, please check your spam folder or contact your administrator."
          />

          <AuthButton variant="primary" onClick={goToLogin}>
            <span>Return to Sign In</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </AuthButton>
        </div>
      ) : (
        <div className="space-y-6">
          <AuthHeader
            title="Forgot password"
            subtitle="Enter your email address and we will send you a link to reset your password."
            backLabel="Back to Sign In"
            backHref={loginPath}
            onBack={goToLogin}
          />

          <AuthAlert tone="error" message={error} />

          <AuthForm onSubmit={handleSubmit}>
            <AuthInput
              id="recovery-email"
              label="Email address"
              type="email"
              required
              autoComplete="email"
              icon={Mail}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="you@yourgym.com"
            />

            <AuthButton
              type="submit"
              variant="primary"
              loading={submitting}
              loadingText="Sending reset link…"
            >
              <span>Send Reset Link</span>
              {!submitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
            </AuthButton>
          </AuthForm>
        </div>
      )}
    </AuthLayout>
  );
}
