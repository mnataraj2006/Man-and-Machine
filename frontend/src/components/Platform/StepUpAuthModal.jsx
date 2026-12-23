import React, { useEffect, useState } from 'react';
import { AlertTriangle, Lock, ShieldCheck, X } from 'lucide-react';
import authService from '../../services/auth.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const RISK_STYLES = {
  CRITICAL: 'bg-red-500/10 text-[var(--danger)] border-red-500/30',
  HIGH: 'bg-amber-500/10 text-[var(--warning)] border-amber-500/30',
  MEDIUM: 'bg-sky-500/10 text-[var(--info)] border-sky-500/30',
};

/**
 * Reusable Step-Up Authentication dialog for sensitive Platform Owner actions.
 * Verifies TOTP MFA (or password when MFA is not enrolled) against POST /api/platform/auth/step-up
 * and returns a single-use, 5-minute scoped step-up token to the caller.
 */
export default function StepUpAuthModal({
  isOpen,
  action,
  actionLabel,
  targetId = '',
  targetLabel = '',
  risk = 'HIGH',
  impact = '',
  requireMfa = false,
  onVerified,
  onCancel,
}) {
  const [mfaCode, setMfaCode] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setMfaCode('');
      setPassword('');
      setError('');
      setSubmitting(false);
    }
  }, [isOpen, action, targetId]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) onCancel?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onCancel]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    if (requireMfa && !mfaCode.trim()) {
      setError('Enter your 6-digit authenticator code to continue.');
      return;
    }
    if (!requireMfa && !password) {
      setError('Enter your account password to confirm this action.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/platform/auth/step-up`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
        },
        body: JSON.stringify({
          action,
          targetId,
          ...(requireMfa ? { mfaCode: mfaCode.trim() } : { password }),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.stepUpToken) {
        throw new Error(json.message || 'Verification failed. Please check your input and try again.');
      }
      onVerified?.(json.stepUpToken, json);
    } catch (err) {
      setError(err?.message || 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="step-up-title"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={() => !submitting && onCancel?.()}
    >
      <div
        className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
            <h3 id="step-up-title" className="text-sm font-semibold text-[var(--text-primary)] truncate">
              Additional Verification Required
            </h3>
          </div>
          <button
            type="button"
            aria-label="Cancel verification"
            disabled={submitting}
            onClick={onCancel}
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
          <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-secondary)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)]">{actionLabel || action}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${RISK_STYLES[risk] || RISK_STYLES.HIGH}`}>
                {risk}
              </span>
            </div>
            {targetLabel && (
              <div className="text-[var(--text-secondary)]">
                Target: <strong className="text-[var(--text-primary)]">{targetLabel}</strong>
              </div>
            )}
            {impact && (
              <div className="flex items-start gap-1.5 text-[11px] text-[var(--text-muted)] pt-1">
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--warning)] shrink-0 mt-0.5" />
                <span>{impact}</span>
              </div>
            )}
          </div>

          {error && (
            <div role="alert" className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[var(--danger)]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="step-up-input" className="block font-medium text-[var(--text-secondary)] mb-1 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>{requireMfa ? 'Authenticator Code (6 digits)' : 'Confirm Account Password'}</span>
            </label>
            {requireMfa ? (
              <input
                id="step-up-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                required
                maxLength={8}
                placeholder="000000"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] font-mono tracking-widest text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              />
            ) : (
              <input
                id="step-up-input"
                type="password"
                autoComplete="current-password"
                autoFocus
                required
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              />
            )}
            <p className="text-[10px] text-[var(--text-muted)] mt-1">
              Single-use verification valid for 5 minutes and scoped strictly to this action.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-secondary)]">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] font-medium cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-solid)',
                color: 'var(--accent-foreground, #FFFFFF)',
              }}
            >
              {submitting ? 'Verifying...' : 'Verify & Continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
