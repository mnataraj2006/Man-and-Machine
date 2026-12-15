import React, { useState } from 'react';
import { Clock, RefreshCw, Wrench } from 'lucide-react';
import BrandLogo from '../Brand/BrandLogo.jsx';

export default function MaintenanceScreen({ maintenance, onRetry }) {
  const [checking, setChecking] = useState(false);

  const handleRetry = async () => {
    if (!onRetry || checking) return;
    setChecking(true);
    try {
      await onRetry();
    } finally {
      setChecking(false);
    }
  };

  const formattedEnd = maintenance?.scheduledEnd
    ? new Date(maintenance.scheduledEnd).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F5F5F7] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-2xl border border-[#2A2A32] bg-[#111114] p-6 sm:p-8 space-y-6 shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-[#202027] pb-4">
          <BrandLogo variant="horizontal" theme="dark" size="md" subtitle="GymOS Platform" />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-[11px] font-bold uppercase text-amber-300">
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            Maintenance
          </span>
        </div>

        <div className="space-y-3">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            Scheduled Maintenance in Progress
          </h1>
          <p className="text-sm text-[#C2C5CC] leading-relaxed">
            {maintenance?.message ||
              'GymOS is temporarily undergoing scheduled maintenance to improve reliability and performance.'}
          </p>
          <p className="text-xs text-[#9CA0A8] leading-relaxed">
            Your gym data, member records, and biometric attendance events remain safe. Access will resume automatically once maintenance is complete.
          </p>
        </div>

        {formattedEnd && (
          <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-4 py-3 flex items-center gap-3 text-xs">
            <Clock className="h-4 w-4 text-[#F24B3D] shrink-0" aria-hidden="true" />
            <div>
              <div className="text-[#9CA0A8]">Expected Completion</div>
              <div className="font-semibold text-white">{formattedEnd}</div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={handleRetry}
            disabled={checking}
            className="inline-flex items-center gap-2 rounded-xl bg-[#D62E1F] hover:bg-[#BD2417] px-5 py-2.5 text-xs font-bold uppercase text-white cursor-pointer disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            {checking ? 'Checking Status...' : 'Refresh & Retry'}
          </button>
          <a
            href="/platform/login"
            className="text-[11px] text-[#9CA0A8] hover:text-white underline"
          >
            Platform Administrator Access
          </a>
        </div>
      </div>
    </div>
  );
}
