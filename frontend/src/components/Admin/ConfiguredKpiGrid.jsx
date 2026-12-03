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
  emerald: 'text-emerald-400',
  amber: 'text-amber-300',
  accent: 'text-[#F24B3D]',
  neutral: 'text-[#F5F5F7]',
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
  values = {},
  onNavigate,
}) {
  const enabledDefinitions = DASHBOARD_WIDGET_DEFINITIONS.filter(
    (def) => Boolean(dashboardValues?.[def.key])
  );

  if (enabledDefinitions.length === 0) {
    return (
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#F5F5F7]">
            No Dashboard KPIs Enabled
          </p>
          <p className="text-xs text-[#9CA0A8] mt-0.5">
            Enable metrics in Settings &rarr; Value Configuration to display them here.
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/admin/settings/value-configuration')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] text-white text-xs font-semibold cursor-pointer shrink-0 transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Configure Values</span>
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

        return (
          <El
            key={def.key}
            type={clickable ? 'button' : undefined}
            data-kpi-key={def.key}
            onClick={clickable ? () => onNavigate(def.route) : undefined}
            className={`text-left bg-[#16161A] border border-[#2A2A32] rounded-xl p-4 flex flex-col justify-between transition-colors ${
              clickable ? 'hover:border-[#F24B3D]/60 hover:bg-[#1E1E24] cursor-pointer' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="text-xs font-medium text-[#9CA0A8] truncate">
                {def.label}
              </span>
              <Icon className="w-4 h-4 text-[#9CA0A8] shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </div>

            <div className="mt-2.5 flex flex-col">
              <span className={`mm-kpi-value ${TONE_TEXT[def.tone] || TONE_TEXT.neutral}`}>
                {formattedVal}
              </span>
              <span className="text-xs text-[#C2C5CC] mt-1 truncate">
                {def.description}
              </span>
            </div>
          </El>
        );
      })}
    </div>
  );
}
