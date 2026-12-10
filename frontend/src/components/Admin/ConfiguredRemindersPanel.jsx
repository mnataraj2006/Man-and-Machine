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
    badge: 'text-[var(--warning)] bg-amber-500/10 border-amber-500/25',
    text: 'text-[var(--warning)]',
  },
  accent: {
    badge: 'text-[var(--accent-primary)] bg-[var(--accent-soft)] border-[var(--accent-primary)]/25',
    text: 'text-[var(--accent-primary)]',
  },
  red: {
    badge: 'text-[var(--danger)] bg-red-500/10 border-red-500/25',
    text: 'text-[var(--danger)]',
  },
  emerald: {
    badge: 'text-[var(--success)] bg-emerald-500/10 border-emerald-500/25',
    text: 'text-[var(--success)]',
  },
  neutral: {
    badge: 'text-[var(--text-secondary)] bg-[var(--bg-elevated)] border-[var(--border-primary)]',
    text: 'text-[var(--text-secondary)]',
  },
};

const REMINDER_LABEL_OVERRIDES = {
  'Membership Expiry': 'Memberships Expiring Soon',
  'Membership Expiry 7': 'Memberships Expiring Within 7 Days',
  'Pending Balance Reminder': 'Upcoming Payment Balances',
  'Pending Balance Overdue': 'Overdue Payment Balances',
};

function getReminderIcon(key) {
  if (key === 'memberBirthday') return Cake;
  if (key === 'memberAnniversary') return Award;
  if (key === 'leadReminder') return UserPlus;
  if (key.includes('Overdue')) return AlertTriangle;
  if (key.includes('Expiry') || key.includes('Balance')) return Clock;
  return Bell;
}

function resolveMemberName(item) {
  if (item.memberName) return item.memberName;
  const cp = item.clientProfileId && typeof item.clientProfileId === 'object' ? item.clientProfileId : null;
  const u = item.userId && typeof item.userId === 'object' ? item.userId : null;
  const raw = (cp?.name || u?.name || item.name || '').trim();
  const code = cp?.clientId || cp?.legacyMemberId || '';
  if (raw && raw.toLowerCase() !== 'athlete' && raw.toLowerCase() !== 'client') return raw;
  return code ? `Unnamed Member (${code})` : 'Unnamed Member';
}

function formatReminderItem(key, item) {
  if (key === 'membershipExpiry' || key === 'membershipExpiry7') {
    const cpId = item.clientProfileId?._id || item.clientProfileId;
    const code = item.clientProfileId?.clientId || item.memberCode || '';
    return {
      primary: resolveMemberName(item),
      secondary: [item.planName, item.branchId?.city || item.branchName].filter(Boolean).join(' · '),
      right: item.expiryDate
        ? new Date(item.expiryDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
        : '',
      route: code ? `/admin/clients?search=${encodeURIComponent(code)}` : cpId ? `/admin/clients` : '/admin/memberships',
    };
  }
  if (
    key === 'pendingBalanceReminder' ||
    key === 'pendingBalanceOverdue' ||
    key === 'storePendingBalanceUpcomingReminder' ||
    key === 'storePendingBalanceOverdueReminder'
  ) {
    const cp = item.clientProfileId && typeof item.clientProfileId === 'object' ? item.clientProfileId : null;
    const cl = item.clientId && typeof item.clientId === 'object' ? item.clientId : null;
    const clientName = cp?.name || cl?.name || item.memberName || 'Unnamed Member';
    return {
      primary: clientName,
      secondary: item.invoiceNumber || item.description || '',
      right: `₹${Number(item.balanceDue ?? item.balanceAmount ?? 0).toLocaleString('en-IN')}`,
      route: '/admin/finance/invoices',
    };
  }
  if (key === 'memberBirthday') {
    return {
      primary: item.name || 'Unnamed Member',
      secondary: item.phone || '',
      right: item.dateOfBirth
        ? new Date(item.dateOfBirth).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
        : '',
      route: '/admin/clients',
    };
  }
  if (key === 'memberAnniversary') {
    return {
      primary: item.name || 'Unnamed Member',
      secondary: item.phone || '',
      right: item.joiningDate
        ? new Date(item.joiningDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
        : '',
      route: '/admin/clients',
    };
  }
  if (key === 'leadReminder') {
    return {
      primary: item.name || 'Lead',
      secondary: `${item.status || 'NEW'}${item.phone ? ` · ${item.phone}` : ''}`,
      right: item.followUpDate
        ? new Date(item.followUpDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
        : 'Due',
      route: '/admin/clients',
    };
  }
  return {
    primary: item.title || item.userId?.name || 'Reminder',
    secondary: item.message || '',
    right: item.createdAt
      ? new Date(item.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
      : '',
    route: '/admin/notifications',
  };
}

export default function ConfiguredRemindersPanel({
  reminderConfig = {},
  reminderOrder = [],
  reminders = {},
  onNavigate,
  hasFeature = () => true,
}) {
  const defByKey = new Map(REMINDER_LIST_DEFINITIONS.map((d) => [d.key, d]));
  const orderedKeys = [
    ...reminderOrder.filter((k) => defByKey.has(k)),
    ...REMINDER_LIST_DEFINITIONS.map((d) => d.key).filter((k) => !reminderOrder.includes(k)),
  ];
  const enabledDefinitions = orderedKeys
    .map((k) => defByKey.get(k))
    .filter((def) => def && Boolean(reminderConfig?.[def.key]?.enabled) && (!def.requiredFeature || hasFeature(def.requiredFeature)));

  return (
    <div
      className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 shadow-[var(--shadow-card)]"
      data-testid="configured-reminders-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-[var(--warning)]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            Action Required
          </h3>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/admin/settings/value-configuration')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--accent-primary)] cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Customize Reminders</span>
          </button>
        )}
      </div>

      {enabledDefinitions.length === 0 ? (
        <div className="py-6 text-center flex flex-col items-center justify-center gap-2">
          <CheckCircle2 className="w-7 h-7 text-[var(--success)]" aria-hidden="true" />
          <span className="text-sm font-medium text-[var(--text-primary)]">
            No reminder lists enabled
          </span>
          <span className="text-xs text-[var(--text-muted)]">
            Enable reminder lists in Settings &rarr; Value Configuration to monitor expirations, balances, birthdays, or leads.
          </span>
        </div>
      ) : (
        <div className="space-y-4">
          {enabledDefinitions.map((def) => {
            const cfg = reminderConfig[def.key] || {};
            const rawItems = Array.isArray(reminders?.[def.key]) ? reminders[def.key] : [];
            const limit = Number(cfg.limit || def.defaultLimit || 10);
            const items = rawItems.slice(0, limit);
            const windowValue = cfg[def.windowField] ?? def.defaultDays;
            const tone = REMINDER_TONE_CLASSES[def.tone] || REMINDER_TONE_CLASSES.neutral;
            const Icon = getReminderIcon(def.key);
            const label = REMINDER_LABEL_OVERRIDES[def.label] || def.label;

            return (
              <div
                key={def.key}
                data-reminder-key={def.key}
                className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3.5 flex flex-col gap-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${tone.text}`} aria-hidden="true" />
                    <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {label}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-xs font-medium border mm-tabular ${tone.badge}`}>
                      {rawItems.length}
                    </span>
                    <span className="text-xs text-[var(--text-muted)] hidden sm:inline">
                      {def.windowField === 'daysAfter' ? `${windowValue}d overdue` : `Next ${windowValue} days`}
                    </span>
                  </div>
                  {def.route && onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate(def.route)}
                      className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer shrink-0"
                    >
                      View All &rarr;
                    </button>
                  )}
                </div>

                {items.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] pl-6">
                    No matching records in this window.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {items.map((item, idx) => {
                      const row = formatReminderItem(def.key, item);
                      return (
                        <button
                          key={item._id || idx}
                          type="button"
                          onClick={() => onNavigate && onNavigate(row.route)}
                          className="text-left text-xs bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] p-2.5 rounded-md border border-[var(--border-primary)] flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-[var(--text-primary)] truncate">
                              {row.primary}
                            </div>
                            {row.secondary && (
                              <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                                {row.secondary}
                              </div>
                            )}
                          </div>
                          <span className={`text-xs font-semibold shrink-0 mm-tabular ${tone.text}`}>
                            {row.right}
                          </span>
                        </button>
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
