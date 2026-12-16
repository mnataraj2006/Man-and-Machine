import React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';

/**
 * Unified Page Header for all Platform Owner views.
 */
export function PlatformPageHeader({
  title,
  badge = null,
  description,
  meta = null,
  actions = null,
  className = '',
}) {
  return (
    <div
      className={`flex flex-col gap-4 pb-5 border-b border-[var(--border-primary)] lg:flex-row lg:items-start lg:justify-between ${className}`}
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-[var(--text-primary)] leading-tight">
            {title}
          </h1>
          {badge}
        </div>
        {description && (
          <p className="text-sm text-[var(--text-secondary)] max-w-2xl leading-relaxed">
            {description}
          </p>
        )}
        {meta && (
          <div className="text-xs text-[var(--text-muted)] pt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            {meta}
          </div>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0 lg:pt-0.5">
          {actions}
        </div>
      )}
    </div>
  );
}

/**
 * Standard surface container for tables, forms, and panels.
 */
export function PlatformPanel({ children, className = '', padded = false }) {
  return (
    <div
      className={`rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] ${
        padded ? 'p-4 sm:p-5' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Section header inside a panel or above a block.
 */
export function PlatformSectionHeader({ title, description = null, actions = null, className = '' }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-[var(--text-primary)] leading-snug">{title}</h2>
        {description && (
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

const BADGE_VARIANTS = {
  neutral: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]',
  success: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
  warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25',
  danger: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25',
  info: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/25',
  brand: 'bg-[#D62E1F]/10 text-[#D62E1F] dark:text-[#F87171] border-[#D62E1F]/25',
};

/**
 * Restrained semantic status badge.
 */
export function PlatformStatusBadge({ children, variant = 'neutral', className = '' }) {
  const styles = BADGE_VARIANTS[variant] || BADGE_VARIANTS.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styles} ${className}`}
    >
      {children}
    </span>
  );
}

/**
 * Grouped metric strip to avoid card-in-card clutter.
 */
export function PlatformMetricStrip({ items = [], columns = 4, className = '' }) {
  const gridCols =
    columns === 6
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
      : columns === 5
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
      : columns === 3
      ? 'grid-cols-1 sm:grid-cols-3'
      : 'grid-cols-2 lg:grid-cols-4';

  return (
    <div
      className={`rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] grid ${gridCols} divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] overflow-hidden ${className}`}
    >
      {items.map((item) => {
        const clickable = typeof item.onClick === 'function';
        const Tag = clickable ? 'button' : 'div';
        return (
          <Tag
            key={item.key || item.label}
            type={clickable ? 'button' : undefined}
            onClick={item.onClick}
            className={`p-4 text-left transition-colors ${
              clickable ? 'cursor-pointer hover:bg-[var(--bg-hover)]' : ''
            } ${
              item.active ? 'bg-[var(--bg-elevated)] ring-1 ring-inset ring-[#D62E1F]/40' : ''
            }`}
          >
            <div className="text-xs font-medium text-[var(--text-secondary)] truncate">
              {item.label}
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
              {item.value}
            </div>
            {item.hint && (
              <div className="mt-1 text-xs text-[var(--text-muted)] truncate">{item.hint}</div>
            )}
          </Tag>
        );
      })}
    </div>
  );
}

/**
 * Consistent empty state block.
 */
export function PlatformEmptyState({ icon: Icon = Inbox, title, description, action = null }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4">
      <div className="h-10 w-10 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] flex items-center justify-center text-[var(--text-muted)] mb-3">
        <Icon className="h-5 w-5" />
      </div>
      <div className="text-sm font-medium text-[var(--text-primary)]">{title}</div>
      {description && (
        <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-md">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * Consistent readable error notice with optional retry button.
 */
export function PlatformErrorNotice({
  title = 'Unable to load data',
  message,
  onRetry = null,
  retrying = false,
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
    >
      <div className="flex items-start gap-3 min-w-0">
        <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--text-primary)]">{title}</div>
          {message && (
            <p className="text-xs text-[var(--text-secondary)] mt-0.5 break-words">{message}</p>
          )}
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
          <span>{retrying ? 'Retrying…' : 'Retry'}</span>
        </button>
      )}
    </div>
  );
}
