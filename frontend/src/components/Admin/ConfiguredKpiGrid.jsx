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

const TONE_STYLES = {
  emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
  amber: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
  accent: 'bg-[#EB3E2E]/10 border-[#EB3E2E]/30 text-[#EB3E2E]',
  neutral: 'bg-[#202020] border-[#303030] text-[#F5F5F5]',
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
      <div className="bg-[#181818] border border-[#303030] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#F5F5F5]">
            No Dashboard KPIs Enabled
          </p>
          <p className="text-[11px] text-[#B8B8B8] mt-0.5">
            Enable KPI cards in Settings &rarr; Value Configuration to display metrics here.
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/admin/settings/value-configuration')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EB3E2E] hover:bg-[#FF493B] text-white text-xs font-bold uppercase tracking-wider cursor-pointer shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Configure Values</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4"
      data-testid="configured-kpi-grid"
    >
      {enabledDefinitions.map((def) => {
        const Icon = getKpiIcon(def);
        const rawVal = values?.[def.key] ?? 0;
        const formattedVal =
          def.format === 'currency'
            ? `₹${Number(rawVal || 0).toLocaleString()}`
            : Number(rawVal || 0).toLocaleString();

        return (
          <div
            key={def.key}
            data-kpi-key={def.key}
            onClick={() => def.route && onNavigate && onNavigate(def.route)}
            className={`bg-[#181818] border border-[#303030] rounded-2xl p-4 sm:p-5 flex flex-col justify-between hover:border-[#EB3E2E]/50 transition-colors ${
              def.route ? 'cursor-pointer' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono uppercase text-[#B8B8B8] truncate">
                {def.label}
              </span>
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                  TONE_STYLES[def.tone] || TONE_STYLES.neutral
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
            </div>

            <div className="mt-3 flex flex-col">
              <span
                className="text-2xl sm:text-3xl font-bold text-[#F5F5F5]"
                style={{ fontFamily: "'Oswald', sans-serif" }}
              >
                {formattedVal}
              </span>
              <span className="text-[11px] text-[#B8B8B8] mt-0.5 truncate">
                {def.description}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
