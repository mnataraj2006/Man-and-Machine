import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import platformService from '../../services/platformService';

export default function PlatformLogin({ onNavigate }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await platformService.login(email, password);
      if (onNavigate) onNavigate('/platform/dashboard');
      else window.location.href = '/platform/dashboard';
    } catch (err) {
      setError(err.message || 'Platform login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0D0D0D] text-[#F5F5F5] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#2B2B2B] bg-[#141414] p-7 space-y-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#EB3E2E]/15 p-3 text-[#EB3E2E]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold uppercase tracking-wider">Man &amp; Machine</h1>
            <p className="text-xs text-[#9A9A9A]">SaaS Platform Control Center Login</p>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Platform Staff Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@manandmachine.in"
              className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs uppercase text-[#9A9A9A] mb-1">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-[#303030] bg-[#1C1C1C] px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#EB3E2E] py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#d63425] disabled:opacity-50"
          >
            <Lock className="h-4 w-4" />
            {loading ? 'Authenticating...' : 'Sign In to Control Center'}
          </button>
        </form>
      </div>
    </div>
  );
}
