import React from 'react';

/**
 * Shared Gym Admin page header matching the approved Members (/admin/clients) benchmark.
 */
export function AdminPageHeader({ title, badge = null, description = null, actions = null }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1
            className="text-[24px] font-bold leading-[30px] tracking-[-0.015em] text-[var(--text-primary)]"
            style={{ fontFamily: 'Barlow, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}
          >
            {title}
          </h1>
          {badge !== null && badge !== undefined && badge !== '' && (
            <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-muted)] tabular-nums">
              {badge}
            </span>
          )}
        </div>
        {description && (
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5 leading-relaxed">
            {description}
          </p>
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
 * Connected horizontal summary strip matching the exact computed styles
 * of the approved Members (/admin/clients) benchmark:
 *   Label: Inter 12px / 500 / 18px
 *   Value: Inter 26px / 600 / 32.5px tabular-nums
 */
export function AdminSummaryStrip({ items = [], columnsClass = null }) {
  const cols =
    columnsClass ||
    (items.length >= 5
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
      : items.length === 4
        ? 'grid-cols-2 lg:grid-cols-4'
        : 'grid-cols-2 sm:grid-cols-3');

  return (
    <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
      <div className={`grid ${cols} divide-y lg:divide-y-0 sm:divide-x divide-[var(--border-secondary)]`}>
        {items.map((item) => (
          <div key={item.label} className="px-4 py-3.5">
            <div className="text-[12px] font-medium leading-[18px] text-[var(--text-muted)]">{item.label}</div>
            <div className={`tabular-nums text-[26px] font-semibold leading-[32.5px] mt-0.5 ${item.tone || 'text-[var(--text-primary)]'}`}>
              {item.value}
            </div>
            {item.sub && (
              <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{item.sub}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
