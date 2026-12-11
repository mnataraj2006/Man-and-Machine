import React from 'react';
import { AlertCircle, CheckCircle2, Loader2, RotateCcw, Save } from 'lucide-react';

export function SettingsSectionHeader({ title, description, action }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-primary)]">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight">{title}</h2>
        {description && <p className="text-sm text-[var(--text-muted)] mt-0.5">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function SettingsCard({ title, description, children, action }) {
  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
      {(title || description || action) && (
        <div className="px-5 py-4 border-b border-[var(--border-secondary)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            {title && <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>}
            {description && <p className="text-xs text-[var(--text-muted)] mt-0.5">{description}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className="p-5 space-y-4">{children}</div>
    </div>
  );
}

export function SettingsRow({ label, description, children, htmlFor }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 py-2.5 border-b border-[var(--border-secondary)] last:border-b-0 last:pb-0 first:pt-0">
      <div className="min-w-0 flex-1">
        <label
          htmlFor={htmlFor}
          className="block text-sm font-medium text-[var(--text-primary)]"
        >
          {label}
        </label>
        {description && <p className="text-xs text-[var(--text-muted)] mt-0.5">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function SettingsToggle({ checked, onChange, disabled = false, label, id }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
      } ${
        checked
          ? 'bg-[var(--accent-solid)] border-[var(--accent-solid)]'
          : 'bg-[var(--bg-muted)] border-[var(--border-primary)]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

export function SettingsField({ label, hint, children, required = false, htmlFor }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={htmlFor} className="block text-xs font-medium text-[var(--text-secondary)]">
          {label} {required && <span className="text-[var(--accent-primary)]">*</span>}
        </label>
      )}
      {children}
      {hint && <p className="text-[11px] text-[var(--text-muted)]">{hint}</p>}
    </div>
  );
}

export const inputCls =
  'w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] focus-visible:ring-1 focus-visible:ring-[var(--accent-primary)] disabled:opacity-60';

export const btnPrimaryCls =
  'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export const btnSecondaryCls =
  'inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-primary)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export function SettingsStatusBanner({ error, success }) {
  if (!error && !success) return null;
  if (error) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-[var(--danger)] text-xs"
      >
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>{error}</span>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2.5 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[var(--success)] text-xs">
      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
      <span>{success}</span>
    </div>
  );
}

export function SettingsSaveBar({ dirty, saving, onSave, onDiscard }) {
  if (!dirty) return null;
  return (
    <div className="sticky bottom-3 z-20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] shadow-md">
      <p className="text-xs font-medium text-[var(--text-secondary)]">
        You have unsaved changes in this section.
      </p>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onDiscard} disabled={saving} className={btnSecondaryCls}>
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Discard</span>
        </button>
        <button type="button" onClick={onSave} disabled={saving} className={btnPrimaryCls}>
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>{saving ? 'Saving...' : 'Save changes'}</span>
        </button>
      </div>
    </div>
  );
}
