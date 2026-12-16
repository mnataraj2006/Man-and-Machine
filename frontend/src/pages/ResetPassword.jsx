import React, { useState, useEffect } from 'react';
import { ArrowRight } from 'lucide-react';
import authService from '../services/auth.js';
import AuthLayout from '../components/Auth/AuthLayout.jsx';
import AuthHeader from '../components/Auth/AuthHeader.jsx';
import AuthForm from '../components/Auth/AuthForm.jsx';
import PasswordInput from '../components/Auth/PasswordInput.jsx';
import AuthButton from '../components/Auth/AuthButton.jsx';
import AuthAlert from '../components/Auth/AuthAlert.jsx';
import AuthLoadingState from '../components/Auth/AuthLoadingState.jsx';

export default function ResetPassword({ token, onNavigate }) {
  const [verifying, setVerifying] = useState(true);
  const [verifyError, setVerifyError] = useState(null);
  const [accountInfo, setAccountInfo] = useState(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitError, setSubmitError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  const tenantSlug = new URLSearchParams(window.location.search).get('tenantSlug') || '';
  const loginPath = tenantSlug ? `/login/${encodeURIComponent(tenantSlug)}` : '/login';
  const forgotPath = tenantSlug ? `/forgot-password?tenantSlug=${encodeURIComponent(tenantSlug)}` : '/forgot-password';

  useEffect(() => {
    let isMounted = true;
    const validate = async () => {
      try {
        setVerifying(true);
        const res = await authService.verifyResetToken(token);
        if (isMounted) setAccountInfo(res.account);
      } catch (err) {
        if (isMounted) setVerifyError(err.message || 'Invalid or expired reset link.');
      } finally {
        if (isMounted) setVerifying(false);
      }
    };

    if (token) validate();
    else {
      setVerifyError('Missing password reset token.');
      setVerifying(false);
    }
    return () => {
      isMounted = false;
    };
  }, [token]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setSubmitError(null);

    if (!password || password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      setSubmitError('Password must be at least 8 characters and include a letter and number.');
      return;
    }

    if (password !== confirmPassword) {
      setSubmitError('Passwords do not match.');
      return;
    }

    try {
      setIsSubmitting(true);
      await authService.resetPassword(token, { password, confirmPassword });
      setResetDone(true);
      setTimeout(() => {
        const target = `${loginPath}?reset=1`;
        if (onNavigate) onNavigate(target);
        else window.location.href = target;
      }, 1200);
    } catch (err) {
      setSubmitError(err.message || 'Password reset failed. Request a new link.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const goTo = (path, e) => {
    if (e) e.preventDefault();
    if (onNavigate) onNavigate(path);
    else window.location.href = path;
  };

  return (
    <AuthLayout onNavigate={onNavigate} mobileBackHref={loginPath} mobileBackLabel="Sign In">
      {verifying ? (
        <AuthLoadingState message="Validating password reset link…" />
      ) : verifyError ? (
        <div className="space-y-6">
          <AuthHeader
            title="Reset link invalid"
            subtitle="This password reset link is invalid or has expired."
            backLabel="Back to Sign In"
            backHref={loginPath}
            onBack={(e) => goTo(loginPath, e)}
          />
          <AuthAlert tone="error" message={verifyError} />
          <AuthButton variant="primary" onClick={(e) => goTo(forgotPath, e)}>
            <span>Request New Link</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </AuthButton>
        </div>
      ) : resetDone ? (
        <div className="space-y-6">
          <AuthHeader
            title="Password updated"
            subtitle="Your password has been updated. Redirecting you to sign in…"
          />
          <AuthAlert
            tone="success"
            message="All previous sessions have been signed out for your security."
          />
          <AuthButton variant="primary" onClick={(e) => goTo(`${loginPath}?reset=1`, e)}>
            <span>Continue to Sign In</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </AuthButton>
        </div>
      ) : (
        <div className="space-y-6">
          <AuthHeader
            title="Create new password"
            subtitle={
              accountInfo?.email
                ? `Set a new password for ${accountInfo.email}.`
                : 'Enter a strong password for your account.'
            }
            backLabel="Back to Sign In"
            backHref={loginPath}
            onBack={(e) => goTo(loginPath, e)}
          />

          <AuthAlert tone="error" message={submitError} />

          <AuthForm onSubmit={handleSubmit}>
            <PasswordInput
              id="reset-password"
              label="New password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters (letters & numbers)"
            />

            <PasswordInput
              id="reset-confirm"
              label="Confirm new password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
            />

            <AuthButton
              type="submit"
              variant="primary"
              loading={isSubmitting}
              loadingText="Updating password…"
            >
              <span>Reset Password</span>
              {!isSubmitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
            </AuthButton>
          </AuthForm>
        </div>
      )}
    </AuthLayout>
  );
}
