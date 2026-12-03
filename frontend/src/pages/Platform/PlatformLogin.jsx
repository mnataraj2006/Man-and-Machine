import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import platformService from '../../services/platformService';

export default function PlatformLogin({ onNavigate }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await platformService.login(
        email,
        password,
        mfaRequired && !useRecovery ? mfaCode : '',
        mfaRequired && useRecovery ? recoveryCode : ''
      );
      if (onNavigate) onNavigate('/platform/dashboard');
      else window.location.href = '/platform/dashboard';
    } catch (err) {
      if (err.code === 'MFA_REQUIRED') {
        setMfaRequired(true);
      }
      setError(err.message || 'Platform login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F5F5F7] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-[#2A2A32] bg-[#16161A] p-7 space-y-6 shadow-2xl">
        <div className="flex items-center gap-3 pb-4 border-b border-[#202027]">
          <div className="rounded-lg bg-[#D62E1F]/15 border border-[#F24B3D]/40 p-2.5 text-[#F24B3D]">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold uppercase tracking-tight text-[#F5F5F7]">
              Man &amp; Machine
            </h1>
            <p className="text-xs text-[#9CA0A8]">Platform Owner Control Center</p>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="platform-email" className="block text-xs font-semibold text-[#C2C5CC]">
              Platform Staff Email
            </label>
            <input
              id="platform-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@manandmachine.in"
              className="mm-input"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="platform-password" className="block text-xs font-semibold text-[#C2C5CC]">
              Password
            </label>
            <div className="relative">
              <input
                id="platform-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="mm-input pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded text-[#9CA0A8] hover:text-[#F5F5F7] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mfaRequired && (
            <div className="rounded-lg border border-[#2A2A32] bg-[#111114] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5F5F7]">
                  <KeyRound className="w-3.5 h-3.5 text-[#F24B3D]" aria-hidden="true" />
                  Two-Factor Verification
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
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="6-digit authenticator code"
                  aria-label="6-digit authenticator code"
                  className="mm-input font-mono tracking-widest"
                />
              ) : (
                <input
                  type="text"
                  required
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value)}
                  placeholder="Single-use recovery code"
                  aria-label="Recovery code"
                  className="mm-input font-mono"
                />
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] text-sm font-semibold text-white disabled:opacity-50 cursor-pointer transition-colors"
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            <span>{loading ? 'Authenticating...' : 'Sign In to Control Center'}</span>
          </button>
        </form>

        <div className="pt-2 border-t border-[#202027] flex items-center justify-between text-xs text-[#9CA0A8]">
          <button
            type="button"
            onClick={() => (onNavigate ? onNavigate('/login') : (window.location.href = '/login'))}
            className="hover:text-[#F5F5F7] cursor-pointer"
          >
            Gym Portal Login
          </button>
          <button
            type="button"
            onClick={() => (onNavigate ? onNavigate('/') : (window.location.href = '/'))}
            className="hover:text-[#F5F5F7] cursor-pointer"
          >
            Public Website
          </button>
        </div>
      </div>
    </div>
  );
}
