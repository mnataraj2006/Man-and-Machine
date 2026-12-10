import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import BrandLogo from '../Brand/BrandLogo.jsx';

export function Skeleton({ className = '', style }) {
  return (
    <div
      aria-hidden="true"
      className={`mm-shimmer rounded-md ${className}`}
      style={style}
    />
  );
}

export function SkeletonText({ lines = 3, className = '' }) {
  return (
    <div aria-hidden="true" className={`space-y-2 ${className}`}>
      {Array.from({ length: lines }).map((_, idx) => (
        <Skeleton
          key={idx}
          className={`h-3.5 ${idx === lines - 1 ? 'w-3/5' : 'w-full'}`}
        />
      ))}
    </div>
  );
}

export function SkeletonCard({ className = '' }) {
  return (
    <div
      aria-hidden="true"
      className={`bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-3 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-4 w-4 rounded" />
      </div>
      <Skeleton className="h-7 w-24" />
      <Skeleton className="h-3 w-36" />
    </div>
  );
}

export function SkeletonChart({ className = '', heightClass = 'h-44' }) {
  return (
    <div
      aria-hidden="true"
      className={`bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4 ${className}`}
    >
      <div className="space-y-1.5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-56" />
      </div>
      <div className={`${heightClass} flex items-end justify-between gap-3 pt-4 border-b border-[var(--border-secondary)] pb-2`}>
        {[42, 68, 54, 84, 62, 76].map((pct, i) => (
          <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
            <Skeleton className="w-full max-w-[36px] rounded-t" style={{ height: `${pct}%` }} />
            <Skeleton className="h-2.5 w-8" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonTable({ rows = 6, columns = 5, headers = null, className = '' }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading table data"
      className={`bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden ${className}`}
    >
      <span className="sr-only">Loading table data...</span>
      {Array.isArray(headers) && headers.length > 0 && (
        <div
          className="grid gap-3 px-4 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-secondary)]"
          style={{ gridTemplateColumns: `repeat(${headers.length}, minmax(0, 1fr))` }}
        >
          {headers.map((h) => (
            <div key={h} className="truncate">{h}</div>
          ))}
        </div>
      )}
      <div className="divide-y divide-[var(--border-secondary)]">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            aria-hidden="true"
            className="grid gap-3 px-4 py-3.5 items-center"
            style={{ gridTemplateColumns: `repeat(${headers?.length || columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: headers?.length || columns }).map((__, cIdx) => (
              <Skeleton
                key={cIdx}
                className={`h-3.5 ${cIdx === 0 ? 'w-4/5' : cIdx === (headers?.length || columns) - 1 ? 'w-1/2 ml-auto' : 'w-3/4'}`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonForm({ fields = 4, className = '' }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading form"
      className={`bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4 ${className}`}
    >
      <span className="sr-only">Loading form...</span>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {Array.from({ length: fields }).map((_, idx) => (
          <div key={idx} aria-hidden="true" className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading dashboard metrics">
      <span className="sr-only">Loading dashboard metrics...</span>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((n) => (
          <SkeletonCard key={n} />
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((n) => (
          <SkeletonCard key={n} />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-3">
          <Skeleton className="h-4 w-32" />
          <SkeletonText lines={4} />
        </div>
        <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-3">
          <Skeleton className="h-4 w-48" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[1, 2, 3, 4].map((n) => (
              <Skeleton key={n} className="h-14 w-full" />
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SkeletonChart />
        <SkeletonChart />
      </div>
    </div>
  );
}

export function PageSkeleton({ hasStats = true, statCount = 4, rows = 6, cols = 5, headers = null }) {
  return (
    <div className="space-y-5" role="status" aria-busy="true" aria-label="Loading page content">
      <span className="sr-only">Loading page content...</span>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-3.5 w-72" />
        </div>
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>
      {hasStats && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: statCount }).map((_, idx) => (
            <SkeletonCard key={idx} />
          ))}
        </div>
      )}
      <SkeletonTable rows={rows} columns={cols} headers={headers} />
    </div>
  );
}

export function LoadingSpinner({ size = 15, className = '', label = 'Loading' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role="status"
      aria-label={label}
      className={`animate-spin shrink-0 ${className}`}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function LoadingButton({
  loading = false,
  loadingText = null,
  disabled = false,
  children,
  className = '',
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-65 disabled:cursor-not-allowed ${className}`}
      {...props}
    >
      {loading && <LoadingSpinner size={15} label={loadingText || 'Processing'} />}
      <span>{loading && loadingText ? loadingText : children}</span>
    </button>
  );
}

export function InlineLoader({ text = 'Loading…', className = '' }) {
  return (
    <span role="status" className={`inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] ${className}`}>
      <LoadingSpinner size={14} label={text} />
      <span>{text}</span>
    </span>
  );
}

export function BackgroundRefreshIndicator({ active = false, label = 'Updating…' }) {
  if (!active) return null;
  return (
    <span
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)]"
    >
      <LoadingSpinner size={12} label={label} />
      <span>{label}</span>
    </span>
  );
}

export function OperationProgress({
  label = 'Processing',
  processed = null,
  total = null,
  succeeded = null,
  failed = null,
  skipped = null,
  stage = '',
  status = 'IN_PROGRESS',
  className = '',
}) {
  const hasCounts = typeof processed === 'number' && typeof total === 'number' && total > 0;
  const pct = hasCounts ? Math.min(100, Math.round((processed / total) * 100)) : null;

  return (
    <div
      className={`rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-2.5 ${className}`}
      role="region"
      aria-label={label}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
          {status === 'IN_PROGRESS' && <LoadingSpinner size={14} label={label} />}
          <span>{label}</span>
          {stage && <span className="font-normal text-[var(--text-muted)]">&middot; {stage}</span>}
        </div>
        {pct !== null && (
          <span className="font-semibold text-[var(--text-primary)] mm-tabular">
            {pct}% complete
          </span>
        )}
      </div>

      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct !== null ? pct : undefined}
        className="h-2 w-full rounded-full bg-[var(--skeleton-base)] overflow-hidden relative"
      >
        {pct !== null ? (
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              status === 'FAILED' ? 'bg-[var(--danger)]' : 'bg-[var(--accent-solid)]'
            }`}
            style={{ width: `${pct}%` }}
          />
        ) : (
          <div className="mm-nav-progress-bar rounded-full" />
        )}
      </div>

      {hasCounts && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)] mm-tabular">
          <span>{processed.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')} processed</span>
          {typeof succeeded === 'number' && (
            <span className="text-[var(--success)]">Succeeded: {succeeded.toLocaleString('en-IN')}</span>
          )}
          {typeof failed === 'number' && failed > 0 && (
            <span className="text-[var(--danger)]">Failed: {failed.toLocaleString('en-IN')}</span>
          )}
          {typeof skipped === 'number' && skipped > 0 && (
            <span className="text-[var(--text-muted)]">Skipped: {skipped.toLocaleString('en-IN')}</span>
          )}
        </div>
      )}
    </div>
  );
}

export function ContentReveal({ children, className = '' }) {
  return <div className={`mm-reveal ${className}`}>{children}</div>;
}

/**
 * Thin 2.5px GymOS red progress bar rendered underneath portal headers
 * on genuine route transitions, with a 120ms anti-flash threshold.
 */
export function NavigationProgress() {
  const location = useLocation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let showTimer = null;
    let hideTimer = null;

    showTimer = setTimeout(() => {
      setVisible(true);
    }, 80);

    hideTimer = setTimeout(() => {
      setVisible(false);
    }, 450);

    return () => {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
      setVisible(false);
    };
  }, [location.pathname, location.search]);

  if (!visible) return null;

  return (
    <div
      className="mm-nav-progress-track"
      role="progressbar"
      aria-label="Navigating"
      aria-valuetext="Loading page"
    >
      <div className="mm-nav-progress-bar" />
    </div>
  );
}

export function BrandedLoader({ message = 'Preparing your workspace', tenantBrand = null }) {
  return (
    <div
      className="min-h-screen bg-[#F5F6F8] text-[#172130] flex flex-col items-center justify-center p-6"
      role="status"
      aria-busy="true"
      aria-label={message}
    >
      <div className="flex flex-col items-center gap-5 max-w-xs w-full">
        <BrandLogo
          variant="horizontal"
          theme="light"
          size="lg"
          tenantBrand={tenantBrand}
        />
        <div className="w-48 h-1 rounded-full bg-[#E2E8F0] overflow-hidden relative">
          <div className="mm-nav-progress-bar rounded-full" />
        </div>
        <p className="text-xs font-medium text-[#64748B]">{message}</p>
      </div>
    </div>
  );
}
