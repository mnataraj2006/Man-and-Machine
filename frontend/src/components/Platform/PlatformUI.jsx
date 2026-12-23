import React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';

/**
 * GymOS Enterprise Design System — Shared Platform Owner UI Primitives.
 * Follows Linear/Stripe/Vercel/GitHub visual restraint:
 * - 6px component radius (rounded-md), 8px dialog radius (rounded-lg)
 * - Subtle neutral borders, opaque surfaces, zero decorative gradients
 * - Tabular numerals for all financial figures and operational counts
 * - Full light & dark theme compatibility via CSS variables
 */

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
      className={`flex flex-col gap-3 pb-4 border-b border-[var(--border-primary)] lg:flex-row lg:items-center lg:justify-between ${className}`}
    >
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[var(--text-primary)] leading-tight">
            {title}
          </h1>
          {badge}
        </div>
        {description && (
          <p className="text-[13px] text-[var(--text-secondary)] max-w-3xl leading-snug">
            {description}
          </p>
        )}
        {meta && (
          <div className="text-[12px] text-[var(--text-muted)] pt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            {meta}
          </div>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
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
      className={`rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] ${
        padded ? 'p-4' : ''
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
        <h2 className="text-[16px] font-semibold text-[var(--text-primary)] leading-snug">{title}</h2>
        {description && (
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

const DOT_COLORS = {
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-rose-500',
  info: 'bg-sky-500',
  neutral: 'bg-slate-400',
  brand: 'bg-[#D62E1F]',
};

const DOT_TEXT = {
  success: 'text-emerald-700 dark:text-emerald-400',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-rose-700 dark:text-rose-400',
  info: 'text-sky-700 dark:text-sky-400',
  neutral: 'text-[var(--text-secondary)]',
  brand: 'text-[#D62E1F] dark:text-[#F87171]',
};

/**
 * Compact dot + text status indicator (preferred for ordinary operational states).
 */
export function PlatformStatusDot({ children, variant = 'neutral', className = '' }) {
  const dot = DOT_COLORS[variant] || DOT_COLORS.neutral;
  const text = DOT_TEXT[variant] || DOT_TEXT.neutral;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap ${text} ${className}`}>
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dot}`} aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

const BADGE_VARIANTS = {
  neutral: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]',
  success: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
  warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25',
  danger: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25',
  info: 'bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/25',
  brand: 'bg-[#D62E1F]/10 text-[#D62E1F] dark:text-[#F87171] border-[#D62E1F]/25',
};

/**
 * Restrained semantic status badge (reserved for high-distinction statuses).
 */
export function PlatformStatusBadge({ children, variant = 'neutral', className = '' }) {
  const styles = BADGE_VARIANTS[variant] || BADGE_VARIANTS.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${styles} ${className}`}
    >
      {children}
    </span>
  );
}

const BUTTON_VARIANTS = {
  primary: 'bg-[#D62E1F] hover:bg-[#BE2618] text-white border border-transparent',
  secondary: 'bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-primary)]',
  tertiary: 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)]',
  ghost: 'bg-transparent hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent',
  destructive: 'bg-rose-600 hover:bg-rose-700 text-white border border-transparent',
  icon: 'bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)] px-0 w-[34px]',
};

/**
 * Consistent button primitive across all Platform Owner views.
 */
export function PlatformButton({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  children,
  ...props
}) {
  const variantCls = BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.secondary;
  const sizeCls =
    variant === 'icon'
      ? size === 'sm' ? 'h-7 w-7' : 'h-[34px] w-[34px]'
      : size === 'sm'
      ? 'h-7 px-2.5 text-[12px]'
      : 'h-[34px] px-3 text-[13px]';
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D62E1F]/40 whitespace-nowrap ${variantCls} ${sizeCls} ${className}`}
      {...props}
    >
      {children}
    </button>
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
      className={`rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] grid ${gridCols} divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] overflow-hidden ${className}`}
    >
      {items.map((item) => {
        const clickable = typeof item.onClick === 'function';
        const Tag = clickable ? 'button' : 'div';
        return (
          <Tag
            key={item.key || item.label}
            type={clickable ? 'button' : undefined}
            onClick={item.onClick}
            className={`px-4 py-3 text-left transition-colors ${
              clickable ? 'cursor-pointer hover:bg-[var(--bg-hover)]' : ''
            } ${
              item.active ? 'bg-[var(--bg-elevated)] ring-1 ring-inset ring-[#D62E1F]/40' : ''
            }`}
          >
            <div className="text-[12px] font-medium text-[var(--text-muted)] truncate">
              {item.label}
            </div>
            <div className="mt-1 text-[22px] sm:text-[24px] leading-tight font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
              {item.value}
            </div>
            {item.hint && (
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)] truncate">{item.hint}</div>
            )}
          </Tag>
        );
      })}
    </div>
  );
}

/**
 * Compact segmented tab bar.
 */
export function PlatformTabs({ tabs = [], activeId, onChange, className = '' }) {
  return (
    <div
      role="tablist"
      className={`inline-flex flex-wrap items-center gap-0.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-0.5 ${className}`}
    >
      {tabs.map((tab) => {
        const active = activeId === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`rounded px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Lightweight skeleton loader matching standard panel layout.
 */
export function PlatformSkeleton({ rows = 4, className = '' }) {
  return (
    <div className={`rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-2.5 motion-safe:animate-pulse ${className}`}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={`h-4 rounded bg-[var(--bg-elevated)] ${i === 0 ? 'w-1/3' : i % 2 === 0 ? 'w-full' : 'w-5/6'}`} />
      ))}
    </div>
  );
}

/**
 * Consistent empty state block.
 */
export function PlatformEmptyState({ icon: Icon = Inbox, title, description, action = null }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-4">
      <Icon className="h-5 w-5 text-[var(--text-muted)] mb-2" aria-hidden="true" />
      <div className="text-[13px] font-medium text-[var(--text-primary)]">{title}</div>
      {description && (
        <p className="text-[12px] text-[var(--text-secondary)] mt-1 max-w-md">{description}</p>
      )}
      {action && <div className="mt-3">{action}</div>}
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
      className="rounded-md border border-rose-500/30 bg-rose-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</div>
          {message && (
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 break-words">{message}</p>
          )}
        </div>
      </div>
      {onRetry && (
        <PlatformButton
          variant="secondary"
          size="sm"
          onClick={onRetry}
          disabled={retrying}
          className="shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{retrying ? 'Retrying…' : 'Retry'}</span>
        </PlatformButton>
      )}
    </div>
  );
}
