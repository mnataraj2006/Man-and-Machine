import React from 'react';
import { AlertTriangle, ArrowLeft, Home } from 'lucide-react';
import authService from '../../services/auth.js';

export default function NotFound({ path = '', onNavigate, compact = false }) {
  const isAuthed = authService.isAuthenticated();
  const role = authService.getRole();
  const homeTarget = isAuthed ? authService.getDashboardRoute(role) : '/';
  const homeLabel = isAuthed ? 'Return to Dashboard' : 'Return Home';

  const handleGo = (target) => {
    if (onNavigate) {
      onNavigate(target);
    } else {
      window.history.pushState({}, '', target);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div
      className={
        compact
          ? 'mx-auto max-w-xl rounded-2xl border border-[#2B2B2B] bg-[#141414] p-8 text-center space-y-5 my-8'
          : 'min-h-screen bg-[#090909] text-[#F5F5F5] flex items-center justify-center p-4'
      }
    >
      <div className={compact ? 'space-y-5' : 'w-full max-w-lg rounded-2xl border border-[#2B2B2B] bg-[#141414] p-8 text-center space-y-5'}>
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EB3E2E]/15 text-[#EB3E2E]">
          <AlertTriangle className="h-7 w-7" />
        </div>

        <div className="space-y-2">
          <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#EB3E2E]">
            404 — Page Not Found
          </div>
          <h1
            className="text-2xl sm:text-3xl font-bold uppercase text-white"
            style={{ fontFamily: "'Oswald', sans-serif" }}
          >
            Route Does Not Exist
          </h1>
          <p className="text-xs sm:text-sm text-[#A5A5A5]">
            The requested page{path ? ` (${path})` : ''} could not be found or is no longer available.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => handleGo(homeTarget)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#EB3E2E] px-6 py-3 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#d63425] cursor-pointer"
          >
            <Home className="h-4 w-4" />
            <span>{homeLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="inline-flex items-center gap-2 rounded-xl border border-[#303030] bg-[#1A1A1A] px-5 py-3 text-xs font-semibold text-[#C8C8C8] hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Go Back</span>
          </button>
        </div>
      </div>
    </div>
  );
}
