import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  MoreVertical,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';

/* ── Shared Formatting Helpers ───────────────────────────────────────────── */
export function formatINR(amount, { decimals = 0, currencySymbol = '₹' } = {}) {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  return `${currencySymbol}${safe.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatDateIN(value, includeTime = false) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

/* ── Buttons & Interactive Triggers ──────────────────────────────────────── */
export function Button({
  children,
  variant = 'primary', // 'primary' | 'secondary' | 'danger' | 'ghost'
  size = 'md', // 'sm' | 'md' | 'lg'
  loading = false,
  disabled = false,
  className = '',
  type = 'button',
  ...props
}) {
  const sizes = {
    sm: 'min-h-[36px] px-3.5 py-1.5 text-xs',
    md: 'min-h-[40px] px-4 py-2 text-[13px]',
    lg: 'min-h-[46px] px-6 py-3 text-sm',
  };

  const variants = {
    primary:
      'bg-[#D62E1F] hover:bg-[#BD2417] text-white border border-transparent shadow-sm',
    secondary:
      'bg-[#16161A] hover:bg-[#1E1E24] text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D]/60',
    danger:
      'bg-red-950/70 hover:bg-[#D62E1F] text-red-100 hover:text-white border border-red-500/40',
    ghost:
      'bg-transparent hover:bg-[#1E1E24] text-[#C2C5CC] hover:text-[#F5F5F7] border border-transparent',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      {...props}
      className={`inline-flex items-center justify-center gap-2 font-semibold rounded-lg transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] ${sizes[size]} ${variants[variant]} ${className}`}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  icon: Icon,
  variant = 'ghost',
  size = 'md',
  className = '',
  ...props
}) {
  const sizes = {
    sm: 'w-9 h-9',
    md: 'w-10 h-10',
    lg: 'w-11 h-11',
  };
  const variants = {
    ghost: 'bg-transparent hover:bg-[#1E1E24] text-[#C2C5CC] hover:text-[#F5F5F7] border border-transparent',
    secondary: 'bg-[#16161A] hover:bg-[#1E1E24] text-[#C2C5CC] hover:text-[#F5F5F7] border border-[#2A2A32]',
    danger: 'bg-red-950/40 hover:bg-[#D62E1F] text-red-300 hover:text-white border border-red-500/30',
  };

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={`inline-flex items-center justify-center rounded-lg transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] ${sizes[size]} ${variants[variant]} ${className}`}
    >
      {Icon && <Icon className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />}
    </button>
  );
}

/* ── Structural Containers & Headers ─────────────────────────────────────── */
export function Card({ children, elevated = false, className = '', ...props }) {
  return (
    <div
      {...props}
      className={`rounded-xl border border-[#2A2A32] ${
        elevated ? 'bg-[#1E1E24]' : 'bg-[#16161A]'
      } transition-colors duration-150 ${className}`}
    >
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, breadcrumbs, className = '' }) {
  return (
    <header
      className={`flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#202027] ${className}`}
    >
      <div className="flex flex-col gap-1 min-w-0">
        {breadcrumbs && <div className="mb-1">{breadcrumbs}</div>}
        <h1 className="mm-page-title">{title}</h1>
        {subtitle && <p className="text-sm text-[#C2C5CC] leading-relaxed">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </header>
  );
}

export function SectionHeader({ title, subtitle, actions, className = '' }) {
  return (
    <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h2 className="mm-section-heading">{title}</h2>
        {subtitle && <p className="text-xs text-[#9CA0A8] mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function MetricStrip({ items = [], className = '' }) {
  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#202027] rounded-xl border border-[#2A2A32] bg-[#16161A] overflow-hidden ${className}`}
    >
      {items.map((item, idx) => (
        <StatItem key={item.key || idx} {...item} />
      ))}
    </div>
  );
}

export function StatItem({ label, value, hint, tone = 'neutral', onClick }) {
  const toneClasses = {
    neutral: 'text-[var(--text-primary)]',
    accent: 'text-[var(--accent-primary)]',
    success: 'text-[var(--success)]',
    warning: 'text-[var(--warning)]',
    danger: 'text-[var(--danger)]',
  };
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`p-4 sm:p-5 text-left flex flex-col gap-1.5 ${
        onClick ? 'hover:bg-[#1E1E24] transition-colors cursor-pointer w-full' : ''
      }`}
    >
      <span className="text-xs font-medium text-[#9CA0A8]">{label}</span>
      <span className={`mm-kpi-value mm-tabular ${toneClasses[tone] || toneClasses.neutral}`}>{value}</span>
      {hint && <span className="text-xs text-[#C2C5CC] truncate">{hint}</span>}
    </Wrapper>
  );
}

/* ── Form Controls ───────────────────────────────────────────────────────── */
export function FormSection({ title, description, children, className = '' }) {
  return (
    <fieldset className={`border border-[#2A2A32] rounded-xl p-4 sm:p-5 space-y-4 bg-[#111114]/60 ${className}`}>
      {title && (
        <legend className="px-2 text-xs font-semibold uppercase tracking-wider text-[#C2C5CC]">
          {title}
        </legend>
      )}
      {description && <p className="text-xs text-[#9CA0A8] -mt-1">{description}</p>}
      {children}
    </fieldset>
  );
}

export function Input({ label, error, hint, id: providedId, className = '', ...props }) {
  const autoId = useId();
  const inputId = providedId || autoId;
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={inputId} className="text-xs font-semibold text-[#C2C5CC]">
          {label}
        </label>
      )}
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        {...props}
        className={`mm-input ${error ? 'border-[#F87171]' : ''} ${className}`}
      />
      {hint && !error && <span className="text-xs text-[#9CA0A8]">{hint}</span>}
      {error && (
        <span role="alert" className="text-xs text-[#F87171]">
          {error}
        </span>
      )}
    </div>
  );
}

export function Textarea({ label, error, hint, id: providedId, rows = 3, className = '', ...props }) {
  const autoId = useId();
  const textareaId = providedId || autoId;
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={textareaId} className="text-xs font-semibold text-[#C2C5CC]">
          {label}
        </label>
      )}
      <textarea
        id={textareaId}
        rows={rows}
        aria-invalid={Boolean(error)}
        {...props}
        className={`mm-textarea ${error ? 'border-[#F87171]' : ''} ${className}`}
      />
      {hint && !error && <span className="text-xs text-[#9CA0A8]">{hint}</span>}
      {error && (
        <span role="alert" className="text-xs text-[#F87171]">
          {error}
        </span>
      )}
    </div>
  );
}

export function SearchInput({ value, onChange, onClear, placeholder = 'Search...', label = 'Search', className = '', ...props }) {
  return (
    <div className={`relative flex items-center w-full ${className}`}>
      <Search className="w-4 h-4 text-[#9CA0A8] absolute left-3 pointer-events-none" aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        {...props}
        className="mm-input pl-9 pr-9"
      />
      {value && onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear search"
          className="absolute right-2 p-1 rounded text-[#9CA0A8] hover:text-[#F5F5F7] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function Select({ label, error, hint, id: providedId, children, className = '', ...props }) {
  const autoId = useId();
  const selectId = providedId || autoId;
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={selectId} className="text-xs font-semibold text-[#C2C5CC]">
          {label}
        </label>
      )}
      <select
        id={selectId}
        aria-invalid={Boolean(error)}
        {...props}
        className={`mm-select ${error ? 'border-[#F87171]' : ''} ${className}`}
      >
        {children}
      </select>
      {hint && !error && <span className="text-xs text-[#9CA0A8]">{hint}</span>}
      {error && (
        <span role="alert" className="text-xs text-[#F87171]">
          {error}
        </span>
      )}
    </div>
  );
}

export function DateInput(props) {
  return <Input type="date" {...props} />;
}

export function Checkbox({ label, description, checked, onChange, disabled = false, id: providedId }) {
  const autoId = useId();
  const cbId = providedId || autoId;
  return (
    <label
      htmlFor={cbId}
      className={`flex items-start gap-3 cursor-pointer select-none ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
    >
      <input
        id={cbId}
        type="checkbox"
        checked={Boolean(checked)}
        onChange={onChange}
        disabled={disabled}
        className="mt-0.5 w-4 h-4 rounded border-[#2A2A32] bg-[#111114] text-[#D62E1F] accent-[#D62E1F] cursor-pointer"
      />
      <span className="flex flex-col">
        <span className="text-sm font-medium text-[#F5F5F7]">{label}</span>
        {description && <span className="text-xs text-[#9CA0A8]">{description}</span>}
      </span>
    </label>
  );
}

export function RadioGroup({ legend, name, options = [], value, onChange }) {
  return (
    <fieldset className="space-y-2">
      {legend && <legend className="text-xs font-semibold text-[#C2C5CC] mb-1.5">{legend}</legend>}
      <div className="flex flex-wrap gap-3">
        {options.map((opt) => (
          <label
            key={opt.value}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${
              value === opt.value
                ? 'border-[#F24B3D] bg-[#D62E1F]/15 text-[#F5F5F7]'
                : 'border-[#2A2A32] bg-[#111114] text-[#C2C5CC] hover:border-[#9CA0A8]'
            }`}
          >
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={value === opt.value}
              onChange={() => onChange(opt.value)}
              className="accent-[#D62E1F]"
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ToggleSwitch({ checked, onChange, label, description, disabled = false }) {
  return (
    <div className="flex items-center justify-between gap-4">
      {(label || description) && (
        <div className="min-w-0">
          {label && <div className="text-sm font-medium text-[#F5F5F7]">{label}</div>}
          {description && <div className="text-xs text-[#9CA0A8]">{description}</div>}
        </div>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(checked)}
        aria-label={label || 'Toggle'}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
          checked ? 'bg-[#D62E1F] border-[#D62E1F]' : 'bg-[#26262E] border-[#2A2A32]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

export function FileUploadControl({ label, accept, onFileSelect, hint, fileName }) {
  const autoId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      {label && <span className="text-xs font-semibold text-[#C2C5CC]">{label}</span>}
      <label
        htmlFor={autoId}
        className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-dashed border-[#2A2A32] bg-[#111114] hover:border-[#F24B3D] cursor-pointer transition-colors"
      >
        <span className="flex items-center gap-2.5 text-sm text-[#C2C5CC] truncate">
          <Upload className="w-4 h-4 text-[#F24B3D] shrink-0" aria-hidden="true" />
          <span className="truncate">{fileName || 'Choose a file to upload'}</span>
        </span>
        <span className="text-xs font-semibold text-[#F24B3D] shrink-0">Browse</span>
        <input
          id={autoId}
          type="file"
          accept={accept}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file && onFileSelect) onFileSelect(file);
          }}
        />
      </label>
      {hint && <span className="text-xs text-[#9CA0A8]">{hint}</span>}
    </div>
  );
}

/* ── Indicators, Alerts, Tooltips, Navigation ────────────────────────────── */
export function Badge({ children, tone = 'neutral', className = '' }) {
  const tones = {
    red: 'bg-[#D62E1F]/15 text-[#F24B3D] border-[#F24B3D]/40',
    neutral: 'bg-[#1E1E24] text-[#C2C5CC] border-[#2A2A32]',
    success: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35',
    warning: 'bg-amber-500/12 text-amber-300 border-amber-500/35',
    danger: 'bg-red-500/12 text-red-300 border-red-500/35',
    info: 'bg-sky-500/12 text-sky-300 border-sky-500/35',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold uppercase tracking-wide border ${tones[tone] || tones.neutral} ${className}`}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status = 'UNKNOWN', className = '' }) {
  const key = String(status).toUpperCase();
  let tone = 'neutral';
  if (['ACTIVE', 'PAID', 'ONLINE', 'VERIFIED', 'CONNECTED', 'COMPLETED', 'RESOLVED'].includes(key)) tone = 'success';
  else if (['PENDING', 'PAUSED', 'TRIALING', 'EXPIRING', 'STALE', 'PARTIALLY_PAID', 'QUEUED', 'IN_PROGRESS'].includes(key)) tone = 'warning';
  else if (['SUSPENDED', 'EXPIRED', 'CANCELLED', 'FAILED', 'OFFLINE', 'REVOKED', 'OVERDUE', 'DEAD_LETTER'].includes(key)) tone = 'danger';
  else if (['CHECK_IN', 'INFO', 'SENT'].includes(key)) tone = 'info';

  return (
    <Badge tone={tone} className={className}>
      {key.replace(/_/g, ' ')}
    </Badge>
  );
}

export function Alert({ tone = 'info', title, children, action, onDismiss, className = '' }) {
  const styles = {
    info: { box: 'bg-sky-500/10 border-sky-500/30 text-sky-200', Icon: Info },
    success: { box: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200', Icon: CheckCircle2 },
    warning: { box: 'bg-amber-500/10 border-amber-500/30 text-amber-200', Icon: AlertTriangle },
    danger: { box: 'bg-red-500/10 border-red-500/30 text-red-200', Icon: AlertCircle },
  };
  const cfg = styles[tone] || styles.info;
  const IconComp = cfg.Icon;
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border ${cfg.box} ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <IconComp className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="text-sm leading-relaxed min-w-0">
          {title && <div className="font-semibold text-[#F5F5F7]">{title}</div>}
          <div className="text-xs opacity-90">{children}</div>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {action}
        {onDismiss && (
          <button type="button" onClick={onDismiss} aria-label="Dismiss alert" className="p-1 rounded hover:bg-white/10 cursor-pointer">
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

export function ToastBanner({ message, tone = 'success', onClose }) {
  if (!message) return null;
  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm shadow-xl mm-page-enter">
      <Alert tone={tone} onDismiss={onClose}>
        {message}
      </Alert>
    </div>
  );
}

export function Tooltip({ text, children }) {
  return (
    <span className="relative inline-flex items-center group" title={text}>
      {children}
      {text && (
        <span
          role="tooltip"
          className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-40 whitespace-nowrap rounded-md bg-[#09090B] border border-[#2A2A32] px-2.5 py-1 text-[11px] font-medium text-[#F5F5F7] shadow-lg"
        >
          {text}
        </span>
      )}
    </span>
  );
}

export function DropdownMenu({ triggerLabel = 'Actions', items = [] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  return (
    <div className="relative inline-block" ref={ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#2A2A32] bg-[#16161A] text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24] cursor-pointer"
      >
        <MoreVertical className="w-4 h-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-48 rounded-lg border border-[#2A2A32] bg-[#1E1E24] py-1 shadow-xl z-50"
        >
          {items.map((item, idx) => (
            <button
              key={item.key || idx}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                if (item.onClick) item.onClick();
              }}
              className={`w-full text-left px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                item.tone === 'danger'
                  ? 'text-red-300 hover:bg-red-500/15'
                  : 'text-[#F5F5F7] hover:bg-[#26262E]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Tabs({ tabs = [], activeTab, onChange, className = '' }) {
  return (
    <div role="tablist" className={`flex flex-wrap items-center gap-1 border-b border-[#202027] pb-2 ${className}`}>
      {tabs.map((tab) => {
        const isActive = tab.key === activeTab;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.key)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              isActive
                ? 'bg-[#D62E1F] text-white'
                : 'text-[#C2C5CC] hover:text-[#F5F5F7] hover:bg-[#1E1E24]'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function Breadcrumbs({ items = [] }) {
  if (!items.length) return null;
  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-[#9CA0A8] flex-wrap">
      {items.map((item, idx) => (
        <React.Fragment key={idx}>
          {idx > 0 && <span aria-hidden="true">/</span>}
          {item.onClick ? (
            <button
              type="button"
              onClick={item.onClick}
              className="hover:text-[#F5F5F7] transition-colors cursor-pointer"
            >
              {item.label}
            </button>
          ) : (
            <span className={idx === items.length - 1 ? 'text-[#C2C5CC] font-medium' : ''}>
              {item.label}
            </span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}

/* ── Tables, FilterBars & Charts ─────────────────────────────────────────── */
export function FilterBar({ children, className = '' }) {
  return (
    <div
      className={`flex flex-col md:flex-row md:items-center gap-3 p-3.5 rounded-xl border border-[#2A2A32] bg-[#16161A] ${className}`}
    >
      {children}
    </div>
  );
}

export function DataTable({ columns = [], rows = [], emptyState = null, keyField = '_id', className = '' }) {
  if (!rows.length && emptyState) return emptyState;
  return (
    <div className={`rounded-xl border border-[#2A2A32] bg-[#16161A] overflow-hidden ${className}`}>
      <div className="mm-table-wrap">
        <table className="mm-table">
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.key} className={col.align === 'right' ? 'text-right' : ''}>
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr key={row[keyField] || idx}>
                {columns.map((col) => (
                  <td key={col.key} className={col.align === 'right' ? 'mm-num-cell' : ''}>
                    {col.render ? col.render(row) : row[col.key] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ChartContainer({ title, subtitle, actions, loading, empty, emptyText = 'No data available yet.', children, className = '' }) {
  return (
    <Card className={`p-5 space-y-4 ${className}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#F5F5F7]">{title}</h3>
          {subtitle && <p className="text-xs text-[#9CA0A8]">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
      {loading ? (
        <LoadingSkeleton rows={1} height="h-48" />
      ) : empty ? (
        <div className="h-44 flex items-center justify-center text-xs text-[#9CA0A8] border border-dashed border-[#2A2A32] rounded-lg">
          {emptyText}
        </div>
      ) : (
        children
      )}
    </Card>
  );
}

/* ── Overlays, Dialogs & Feedback States ─────────────────────────────────── */
export function Modal({ isOpen, onClose, title, subtitle, children, maxWidth = 'max-w-lg' }) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Dialog'}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} bg-[#16161A] border border-[#2A2A32] rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden mm-page-enter max-h-[92dvh] flex flex-col`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-[#111114] border-b border-[#202027] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-bold text-[#F5F5F7] truncate">{title}</h3>
            {subtitle && <p className="text-xs text-[#9CA0A8] mt-0.5 truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg bg-[#1E1E24] text-[#C2C5CC] hover:text-white border border-[#2A2A32] inline-flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 sm:p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function Drawer({ isOpen, onClose, title, subtitle, children }) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Detail drawer'}
      className="fixed inset-0 z-50 bg-black/75 flex justify-end"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-md h-full bg-[#111114] border-l border-[#2A2A32] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#202027] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#F5F5F7] truncate">{title}</h3>
            {subtitle && <p className="text-xs text-[#9CA0A8] truncate">{subtitle}</p>}
          </div>
          <IconButton label="Close drawer" icon={X} variant="secondary" size="sm" onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </aside>
    </div>
  );
}

export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  consequence,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  loading = false,
  children,
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="space-y-4">
        {description && <p className="text-sm text-[#C2C5CC] leading-relaxed">{description}</p>}
        {consequence && (
          <Alert tone={tone === 'danger' ? 'warning' : 'info'}>
            {consequence}
          </Alert>
        )}
        {children}
        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#202027]">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-10 flex flex-col items-center justify-center text-center gap-3">
      {Icon && (
        <div className="w-11 h-11 rounded-xl bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-center text-[#F24B3D]">
          <Icon className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
        </div>
      )}
      <h3 className="text-base font-bold text-[#F5F5F7]">{title}</h3>
      {description && <p className="text-sm text-[#C2C5CC] max-w-md">{description}</p>}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Unable to load data', message, onRetry }) {
  return (
    <div role="alert" className="bg-[#16161A] border border-red-500/35 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-red-400 mt-0.5 shrink-0" aria-hidden="true" />
        <div>
          <h3 className="text-sm font-bold text-[#F5F5F7]">{title}</h3>
          {message && <p className="text-xs text-[#C2C5CC] mt-0.5">{message}</p>}
        </div>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
        </Button>
      )}
    </div>
  );
}

export function LoadingSkeleton({ rows = 3, height = 'h-16' }) {
  return (
    <div className="flex flex-col gap-3 w-full" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className={`w-full ${height} rounded-xl bg-[#16161A] border border-[#202027] animate-pulse`}
        />
      ))}
    </div>
  );
}

export function Pagination({ page, totalPages, onPageChange }) {
  if (!totalPages || totalPages <= 1) return null;

  return (
    <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#202027]">
      <span className="text-xs text-[#9CA0A8] mm-tabular">
        Page <strong className="text-[#F5F5F7]">{page}</strong> of {totalPages}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="w-9 h-9 rounded-lg bg-[#16161A] border border-[#2A2A32] text-[#C2C5CC] hover:text-white inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
          aria-label="Previous page"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>
        <span className="px-3 py-1.5 rounded-lg bg-[#D62E1F] text-white text-xs font-bold mm-tabular">
          {page}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="w-9 h-9 rounded-lg bg-[#16161A] border border-[#2A2A32] text-[#C2C5CC] hover:text-white inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
          aria-label="Next page"
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
