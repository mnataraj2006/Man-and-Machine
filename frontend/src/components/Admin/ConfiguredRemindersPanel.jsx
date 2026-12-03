import React from 'react';
import {
  AlertCircle,
  Clock,
  AlertTriangle,
  Cake,
  Award,
  Bell,
  UserPlus,
  CheckCircle2,
  SlidersHorizontal,
} from 'lucide-react';
import { REMINDER_LIST_DEFINITIONS } from '../../config/dashboardWidgetRegistry.js';

const REMINDER_TONE_CLASSES = {
  amber: {
    box: 'bg-amber-500/10 border-amber-500/30',
    title: 'text-amber-400',
    itemBorder: 'border-amber-500/20',
    badge: 'text-amber-400',
  },
  accent: {
    box: 'bg-[#D62E1F]/10 border-[#F24B3D]/30',
    title: 'text-[#F24B3D]',
    itemBorder: 'border-[#F24B3D]/25',
    badge: 'text-[#F24B3D]',
  },
  red: {
    box: 'bg-red-500/10 border-red-500/30',
    title: 'text-red-400',
    itemBorder: 'border-red-500/25',
    badge: 'text-red-400',
  },
  emerald: {
    box: 'bg-emerald-500/10 border-emerald-500/30',
    title: 'text-emerald-400',
    itemBorder: 'border-emerald-500/25',
    badge: 'text-emerald-400',
  },
  neutral: {
    box: 'bg-[#111114] border-[#2A2A32]',
    title: 'text-[#F5F5F7]',
    itemBorder: 'border-[#2A2A32]',
    badge: 'text-[#9CA0A8]',
  },
};

function getReminderIcon(key) {
  if (key === 'memberBirthday') return Cake;
  if (key === 'memberAnniversary') return Award;
  if (key === 'leadReminder') return UserPlus;
  if (key.includes('Overdue')) return AlertTriangle;
  if (key.includes('Expiry') || key.includes('Balance')) return Clock;
  return Bell;
}

function formatReminderItem(key, item) {
  if (key === 'membershipExpiry' || key === 'membershipExpiry7') {
    return {
      primary: item.userId?.name || 'Athlete',
      secondary: item.planName || item.branchId?.city || '',
      right: item.expiryDate ? new Date(item.expiryDate).toLocaleDateString() : '',
    };
  }
  if (
    key === 'pendingBalanceReminder' ||
    key === 'pendingBalanceOverdue' ||
    key === 'storePendingBalanceUpcomingReminder' ||
    key === 'storePendingBalanceOverdueReminder'
  ) {
    const clientName = item.clientId?.name || item.clientProfileId?.name || 'Client';
    return {
      primary: clientName,
      secondary: item.invoiceNumber || item.description || '',
      right: `₹${Number(item.balanceDue || 0).toLocaleString()}`,
    };
  }
  if (key === 'memberBirthday') {
    return {
      primary: item.name || 'Member',
      secondary: item.phone || '',
      right: item.dateOfBirth ? new Date(item.dateOfBirth).toLocaleDateString() : '',
    };
  }
  if (key === 'memberAnniversary') {
    return {
      primary: item.name || 'Member',
      secondary: item.phone || '',
      right: item.joiningDate ? new Date(item.joiningDate).toLocaleDateString() : '',
    };
  }
  if (key === 'leadReminder') {
    return {
      primary: item.name || 'Lead',
      secondary: `${item.status || 'NEW'}${item.phone ? ` • ${item.phone}` : ''}`,
      right: item.followUpDate ? new Date(item.followUpDate).toLocaleDateString() : 'Due',
    };
  }
  return {
    primary: item.title || item.userId?.name || 'Reminder',
    secondary: item.message || '',
    right: item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '',
  };
}

export default function ConfiguredRemindersPanel({
  reminderConfig = {},
  reminders = {},
  onNavigate,
}) {
  const enabledDefinitions = REMINDER_LIST_DEFINITIONS.filter(
    (def) => Boolean(reminderConfig?.[def.key]?.enabled)
  );

  return (
    <div
      className="lg:col-span-2 bg-[#16161A] border border-[#2A2A32] rounded-2xl p-5"
      data-testid="configured-reminders-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-amber-400" />
          <h3
            className="text-sm font-bold uppercase tracking-wider text-[#F5F5F7]"
            style={{ fontFamily: "'Barlow', sans-serif" }}
          >
            Configured Reminders &amp; Action Lists
          </h3>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/admin/settings/value-configuration')}
            className="inline-flex items-center gap-1 text-[11px] font-mono text-[#9CA0A8] hover:text-[#F24B3D] cursor-pointer"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Configure Lists</span>
          </button>
        )}
      </div>

      {enabledDefinitions.length === 0 ? (
        <div className="py-8 text-center flex flex-col items-center justify-center gap-2">
          <CheckCircle2 className="w-8 h-8 text-green-400/80" />
          <span className="text-xs font-bold uppercase tracking-wider text-[#F5F5F7]">
            No Reminder Lists Enabled
          </span>
          <span className="text-[11px] text-[#9CA0A8]">
            Enable reminder lists in Settings &rarr; Value Configuration to monitor expirations, balances, birthdays, or leads.
          </span>
        </div>
      ) : (
        <div className="space-y-3">
          {enabledDefinitions.map((def) => {
            const cfg = reminderConfig[def.key] || {};
            const rawItems = Array.isArray(reminders?.[def.key]) ? reminders[def.key] : [];
            const limit = Number(cfg.limit || def.defaultLimit || 10);
            const items = rawItems.slice(0, limit);
            const windowValue = cfg[def.windowField] ?? def.defaultDays;
            const tone = REMINDER_TONE_CLASSES[def.tone] || REMINDER_TONE_CLASSES.neutral;
            const Icon = getReminderIcon(def.key);

            return (
              <div
                key={def.key}
                data-reminder-key={def.key}
                className={`p-3.5 rounded-xl border flex flex-col gap-2 ${tone.box}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${tone.title}`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {items.length} {def.label}
                    </span>
                    <span className="text-[11px] font-mono opacity-80">
                      ({def.windowField === 'daysAfter' ? `${windowValue}d overdue` : `≤ ${windowValue}d`} • max {limit})
                    </span>
                  </span>
                  {def.route && onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate(def.route)}
                      className={`text-[11px] font-bold hover:underline cursor-pointer shrink-0 ${tone.title}`}
                    >
                      View All &rarr;
                    </button>
                  )}
                </div>

                {items.length === 0 ? (
                  <p className="text-[11px] text-[#9CA0A8] pl-1">
                    No matching records in the configured window.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                    {items.map((item, idx) => {
                      const row = formatReminderItem(def.key, item);
                      return (
                        <div
                          key={item._id || idx}
                          className={`text-xs bg-[#111114] p-2.5 rounded-lg border flex items-center justify-between gap-2 ${tone.itemBorder}`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#F5F5F7] truncate">
                              {row.primary}
                            </div>
                            {row.secondary && (
                              <div className="text-[11px] text-[#8A8A8A] truncate">
                                {row.secondary}
                              </div>
                            )}
                          </div>
                          <span className={`font-mono text-[11px] font-bold shrink-0 ${tone.badge}`}>
                            {row.right}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
