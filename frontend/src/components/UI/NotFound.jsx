import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Home } from 'lucide-react';
import authService from '../../services/auth.js';

export default function NotFound({ path = '', onNavigate, compact = false }) {
  const rrNavigate = useNavigate();
  const isAuthed = authService.isAuthenticated();
  const user = authService.getUser();
  const homeTarget = isAuthed ? authService.getDashboardRoute(user) : '/';
  const homeLabel = isAuthed ? 'Return to Dashboard' : 'Return Home';

  const handleGo = (target) => {
    if (onNavigate) {
      onNavigate(target);
    } else {
      rrNavigate(target);
    }
  };

  return (
    <div
      className={
        compact
          ? 'mx-auto max-w-xl rounded-xl border border-[#2A2A32] bg-[#16161A] p-8 text-center space-y-5 my-8'
          : 'min-h-screen bg-[#09090B] text-[#F5F5F7] flex items-center justify-center p-4'
      }
    >
      <div className={compact ? 'space-y-5' : 'w-full max-w-lg rounded-xl border border-[#2A2A32] bg-[#16161A] p-8 text-center space-y-5'}>
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#D62E1F]/15 border border-[#F24B3D]/35 text-[#F24B3D]">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <div className="font-mono text-xs font-semibold uppercase tracking-widest text-[#F24B3D]">
            404 — Page Not Found
          </div>
          <h1 className="mm-page-title">Route Does Not Exist</h1>
          <p className="text-sm text-[#C2C5CC]">
            The requested page{path ? ` (${path})` : ''} could not be found or is no longer available.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => handleGo(homeTarget)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>{homeLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#2A2A32] bg-[#1E1E24] px-4 py-2.5 text-sm font-semibold text-[#C2C5CC] hover:text-[#F5F5F7] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Go Back</span>
          </button>
        </div>
      </div>
    </div>
  );
}
