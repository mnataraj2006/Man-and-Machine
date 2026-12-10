import React from 'react';
import {
  Users,
  CheckCircle2,
  AlertTriangle,
  CalendarCheck,
  TrendingUp,
  Clock,
  CreditCard,
  UserCheck,
  Briefcase,
  SlidersHorizontal,
} from 'lucide-react';
import { DASHBOARD_WIDGET_DEFINITIONS } from '../../config/dashboardWidgetRegistry.js';

const TONE_TEXT = {
  emerald: 'text-[var(--success)]',
  amber: 'text-[var(--warning)]',
  accent: 'text-[var(--accent-primary)]',
  neutral: 'text-[var(--text-primary)]',
};

const LABEL_OVERRIDES = {
  'Active Member Count': 'Active Members',
  'Present Member Count': "Today's Check-ins",
  'Total Member Count': 'Total Members',
  'Membership Expiry Count': 'Expired Memberships',
  'Active Staff Count': 'Active Staff',
};

function getKpiIcon(def) {
  if (def.category === 'finance') {
    if (def.key.includes('Pending') || def.key === 'pendingBalance') return Clock;
    return TrendingUp;
  }
  if (def.category === 'leads_staff') {
    if (def.key.includes('Staff')) return Briefcase;
    return UserCheck;
  }
  if (def.key.includes('Expiry') || def.key.includes('inactive')) return AlertTriangle;
  if (def.key.includes('present')) return CalendarCheck;
  if (def.key.includes('active')) return CheckCircle2;
  if (def.key.includes('Membership')) return CreditCard;
  return Users;
}

export default function ConfiguredKpiGrid({
  dashboardValues = {},
  kpiOrder = [],
  values = {},
  onNavigate,
  hasFeature = () => true,
}) {
  const defByKey = new Map(DASHBOARD_WIDGET_DEFINITIONS.map((d) => [d.key, d]));
  const orderedKeys = [
    ...kpiOrder.filter((k) => defByKey.has(k)),
    ...DASHBOARD_WIDGET_DEFINITIONS.map((d) => d.key).filter((k) => !kpiOrder.includes(k)),
  ];
  const enabledDefinitions = orderedKeys
    .map((k) => defByKey.get(k))
    .filter((def) => def && Boolean(dashboardValues?.[def.key]) && (!def.requiredFeature || hasFeature(def.requiredFeature)));

  if (enabledDefinitions.length === 0) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[var(--shadow-card)]">
        <div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            No dashboard metrics enabled
          </p>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Enable metrics in Settings &rarr; Value Configuration to display them here.
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/admin/settings/value-configuration')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer shrink-0 transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Customize Dashboard</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5"
      data-testid="configured-kpi-grid"
    >
      {enabledDefinitions.map((def) => {
        const Icon = getKpiIcon(def);
        const rawVal = values?.[def.key] ?? 0;
        const formattedVal =
          def.format === 'currency'
            ? `₹${Number(rawVal || 0).toLocaleString('en-IN')}`
            : Number(rawVal || 0).toLocaleString('en-IN');
        const clickable = Boolean(def.route && onNavigate);
        const El = clickable ? 'button' : 'div';
        const displayLabel = LABEL_OVERRIDES[def.label] || def.label;
        const isZeroWarning = Number(rawVal || 0) === 0 && (def.tone === 'amber' || def.tone === 'accent');
        const valueColor = isZeroWarning ? 'text-[var(--text-primary)]' : (TONE_TEXT[def.tone] || TONE_TEXT.neutral);

        return (
          <El
            key={def.key}
            type={clickable ? 'button' : undefined}
            data-kpi-key={def.key}
            onClick={clickable ? () => onNavigate(def.route) : undefined}
            className={`text-left bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 flex flex-col justify-between shadow-[var(--shadow-card)] transition-colors ${
              clickable ? 'hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] cursor-pointer' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="text-xs font-medium text-[var(--text-secondary)] truncate">
                {displayLabel}
              </span>
              <Icon className="w-4 h-4 text-[var(--text-muted)] shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </div>

            <div className="mt-2.5 flex flex-col">
              <span className={`text-[28px] font-semibold leading-tight mm-tabular ${valueColor}`}>
                {formattedVal}
              </span>
              <span className="text-xs text-[var(--text-muted)] mt-1 truncate">
                {def.description}
              </span>
            </div>
          </El>
        );
      })}
    </div>
  );
}
