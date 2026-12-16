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

export default function ActivateAccount({ token, onNavigate }) {
  const [verifying, setVerifying] = useState(true);
  const [accountInfo, setAccountInfo] = useState(null);
  const [verifyError, setVerifyError] = useState(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitError, setSubmitError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activatedSuccess, setActivatedSuccess] = useState(false);

  const tenantSlug = new URLSearchParams(window.location.search).get('tenantSlug') || '';
  const loginPath = tenantSlug ? `/login/${encodeURIComponent(tenantSlug)}` : '/login';

  useEffect(() => {
    let isMounted = true;
    const checkToken = async () => {
      try {
        setVerifying(true);
        setVerifyError(null);
        const res = await authService.verifyActivationToken(token);
        if (isMounted) setAccountInfo(res.account);
      } catch (err) {
        if (isMounted) {
          setVerifyError(err.message || 'This activation link is invalid or expired.');
        }
      } finally {
        if (isMounted) setVerifying(false);
      }
    };

    if (token) checkToken();
    else {
      setVerifyError('Missing activation token.');
      setVerifying(false);
    }

    return () => {
      isMounted = false;
    };
  }, [token]);

  const getPasswordStrength = (pass) => {
    if (!pass) return { score: 0, label: '', color: '#E2E8F0' };
    let score = 0;
    if (pass.length >= 8) score += 1;
    if (/[A-Z]/.test(pass)) score += 1;
    if (/[0-9]/.test(pass)) score += 1;
    if (/[^A-Za-z0-9]/.test(pass)) score += 1;

    if (score <= 1) return { score: 1, label: 'Weak — use 8+ characters with letters & numbers', color: '#DC2626' };
    if (score === 2) return { score: 2, label: 'Fair — add uppercase or symbols to strengthen', color: '#D97706' };
    if (score === 3) return { score: 3, label: 'Good password', color: '#059669' };
    return { score: 4, label: 'Strong password', color: '#059669' };
  };

  const strength = getPasswordStrength(password);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setSubmitError(null);

    if (!password || password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      setSubmitError('Password must be at least 8 characters and include both a letter and a number.');
      return;
    }

    if (password !== confirmPassword) {
      setSubmitError('Passwords do not match.');
      return;
    }

    try {
      setIsSubmitting(true);
      await authService.activateAccount(token, { password, confirmPassword });
      setActivatedSuccess(true);
      setTimeout(() => {
        const target = `${loginPath}?activated=1`;
        if (onNavigate) onNavigate(target);
        else window.location.href = target;
      }, 1200);
    } catch (err) {
      setSubmitError(err.message || 'Activation failed. Please request a fresh invitation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const goToLogin = (e) => {
    if (e) e.preventDefault();
    if (onNavigate) onNavigate(loginPath);
    else window.location.href = loginPath;
  };

  return (
    <AuthLayout onNavigate={onNavigate} mobileBackHref={loginPath} mobileBackLabel="Sign In">
      {verifying ? (
        <AuthLoadingState message="Verifying invitation link…" />
      ) : verifyError ? (
        <div className="space-y-6">
          <AuthHeader
            title="Invitation link invalid"
            subtitle="This invitation link is invalid or has already been used."
            backLabel="Back to Sign In"
            backHref={loginPath}
            onBack={goToLogin}
          />
          <AuthAlert tone="error" message={verifyError} />
          <AuthButton variant="primary" onClick={goToLogin}>
            <span>Go to Sign In</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </AuthButton>
        </div>
      ) : activatedSuccess ? (
        <div className="space-y-6">
          <AuthHeader
            title="Account activated"
            subtitle="Your password has been saved. Redirecting you to sign in…"
          />
          <AuthAlert tone="success" message="Your account is ready to use." />
          <AuthButton variant="primary" onClick={goToLogin}>
            <span>Continue to Sign In</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </AuthButton>
        </div>
      ) : (
        <div className="space-y-6">
          <AuthHeader
            title="Set your password"
            subtitle={
              accountInfo?.name
                ? `Welcome, ${accountInfo.name} (${accountInfo.email})${accountInfo?.branch?.city ? ` · ${accountInfo.branch.city}` : ''}.`
                : 'Create a password to activate your account.'
            }
            backLabel="Back to Sign In"
            backHref={loginPath}
            onBack={goToLogin}
          />

          <AuthAlert tone="error" message={submitError} />

          <AuthForm onSubmit={handleSubmit}>
            <div className="space-y-1.5">
              <PasswordInput
                id="new-password"
                label="New password"
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters (letters & numbers)"
              />

              {password && (
                <div className="space-y-1.5 pt-1">
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((lvl) => (
                      <div
                        key={lvl}
                        className="h-1 rounded-full transition-colors"
                        style={{
                          backgroundColor: strength.score >= lvl ? strength.color : '#E2E8F0',
                        }}
                      />
                    ))}
                  </div>
                  <span className="text-[12px] block" style={{ color: '#64748B' }}>
                    {strength.label}
                  </span>
                </div>
              )}
            </div>

            <PasswordInput
              id="confirm-password"
              label="Confirm password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
            />

            <AuthButton
              type="submit"
              variant="primary"
              loading={isSubmitting}
              loadingText="Activating account…"
              className="mt-1"
            >
              <span>Activate Account</span>
              {!isSubmitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
            </AuthButton>
          </AuthForm>
        </div>
      )}
    </AuthLayout>
  );
}
