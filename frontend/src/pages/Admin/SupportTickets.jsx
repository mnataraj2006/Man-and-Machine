import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Mail,
  MessageCircle,
  Phone,
} from 'lucide-react';
import authService from '../../services/auth';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const ASSISTANCE_TOPICS = [
  'Biometric devices and GymOS Connect',
  'Member and staff migration',
  'Employee and member management',
  'Attendance issues',
  'Subscription and billing',
  'Account assistance',
  'Technical problems',
  'Feature suggestions',
];

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function format12Hour(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return hhmm || '—';
  let h = Number(m[1]);
  const min = m[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${min} ${suffix}`;
}

function getTimezoneLabel(tz) {
  if (!tz) return 'IST';
  if (tz === 'Asia/Kolkata') return 'IST';
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date());
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value;
    return tzPart || tz;
  } catch {
    return tz;
  }
}

function parseMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function isDayIncluded(businessDaysStr, dayIdx) {
  const text = String(businessDaysStr || '').toLowerCase().trim();
  if (!text) return true;
  if (text.includes('daily') || text.includes('every day') || text.includes('all days')) return true;

  const dayName = WEEKDAYS[dayIdx];
  const shortName = dayName.slice(0, 3);

  // Check range like "Monday - Saturday" or "Mon–Sat"
  const rangeMatch = text.match(/([a-z]+)\s*[–\-to]+\s*([a-z]+)/);
  if (rangeMatch) {
    const startIdx = WEEKDAYS.findIndex((d) => d.startsWith(rangeMatch[1].slice(0, 3)));
    const endIdx = WEEKDAYS.findIndex((d) => d.startsWith(rangeMatch[2].slice(0, 3)));
    if (startIdx !== -1 && endIdx !== -1) {
      if (startIdx <= endIdx) return dayIdx >= startIdx && dayIdx <= endIdx;
      return dayIdx >= startIdx || dayIdx <= endIdx;
    }
  }

  return text.includes(dayName) || text.includes(shortName);
}

function computeSupportAvailability(supportInfo) {
  if (!supportInfo || (!supportInfo.openingHour && !supportInfo.closingHour && !supportInfo.businessDays)) {
    return null;
  }
  const tz = supportInfo.timezone || 'Asia/Kolkata';
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'long',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const weekdayStr = (parts.find((p) => p.type === 'weekday')?.value || '').toLowerCase();
    const dayIdx = WEEKDAYS.indexOf(weekdayStr);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    const currentMin = hour * 60 + minute;

    const dayOk = dayIdx === -1 ? true : isDayIncluded(supportInfo.businessDays, dayIdx);
    const openMin = parseMinutes(supportInfo.openingHour);
    const closeMin = parseMinutes(supportInfo.closingHour);

    if (openMin !== null && closeMin !== null) {
      const timeOk = openMin <= closeMin
        ? currentMin >= openMin && currentMin < closeMin
        : currentMin >= openMin || currentMin < closeMin;
      return dayOk && timeOk;
    }
    return dayOk;
  } catch {
    return null;
  }
}

function formatWhatsappHref(rawNumber, gymName) {
  const digits = String(rawNumber || '').replace(/\D/g, '');
  if (!digits) return '#';
  const greeting = gymName
    ? `Hello GymOS Support Team, I need assistance with ${gymName}.`
    : 'Hello GymOS Support Team, I need assistance.';
  return `https://wa.me/${digits}?text=${encodeURIComponent(greeting)}`;
}

function formatTelHref(rawPhone) {
  const cleaned = String(rawPhone || '').replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : '#';
}

export default function SupportTickets() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [supportInfo, setSupportInfo] = useState(null);
  const [gymName, setGymName] = useState('');
  const [tickets, setTickets] = useState([]);
  const [copiedField, setCopiedField] = useState('');

  const headers = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
  });

  const loadSupportData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [infoRes, tktRes] = await Promise.all([
        fetch(`${API_BASE_URL}/support/contact-info`, { headers: headers(), cache: 'no-store' }),
        fetch(`${API_BASE_URL}/support/tickets`, { headers: headers() }).catch(() => null),
      ]);
      const infoJson = await infoRes.json().catch(() => ({}));
      if (!infoRes.ok) {
        throw new Error(infoJson.message || 'Unable to load support contact details.');
      }
      setSupportInfo(infoJson.support || null);
      setGymName(infoJson.gymName || '');

      if (tktRes && tktRes.ok) {
        const tktJson = await tktRes.json().catch(() => ({}));
        setTickets(tktJson.tickets || []);
      }
    } catch (err) {
      setError(err.message || 'Failed to load Help & Support details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSupportData();
  }, [loadSupportData]);

  const handleCopy = async (field, value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(''), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const hasAnyChannel = Boolean(
    supportInfo && (supportInfo.phoneEnabled || supportInfo.whatsappEnabled || supportInfo.emailEnabled)
  );
  const isCurrentlyAvailable = useMemo(() => computeSupportAvailability(supportInfo), [supportInfo]);

  const formattedHours = useMemo(() => {
    if (!supportInfo?.openingHour && !supportInfo?.closingHour) return '';
    const openStr = format12Hour(supportInfo.openingHour);
    const closeStr = format12Hour(supportInfo.closingHour);
    const tzLabel = getTimezoneLabel(supportInfo.timezone);
    return `${openStr}–${closeStr} ${tzLabel}`;
  }, [supportInfo]);

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Header */}
      <div className="pb-4 border-b border-[var(--border-primary)]">
        <div className="text-xs font-medium text-[var(--accent-primary)]">Help &amp; Support</div>
        <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight mt-0.5">
          How can we help you?
        </h1>
        <p className="text-sm text-[var(--text-muted)] mt-1">
          Connect directly with the GymOS support team.
        </p>
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-44 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
      ) : (
        <>
          {!hasAnyChannel ? (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 text-sm text-[var(--text-muted)]">
              Direct support contact details have not been published yet. Please check back shortly or contact your onboarding representative.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Prominent Phone Support */}
              {supportInfo.phoneEnabled && (
                <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                      <Phone className="w-4 h-4 text-[var(--accent-primary)]" />
                      <span>Phone Support — GymOS Support Team</span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      Speak directly with our support team for urgent operational, billing, or biometric device issues.
                    </p>
                    <div className="text-base font-mono font-semibold text-[var(--text-primary)] pt-0.5">
                      {supportInfo.phone}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={formatTelHref(supportInfo.phone)}
                      className="px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Call Support</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopy('phone', supportInfo.phone)}
                      className="px-3 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      {copiedField === 'phone' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Secondary WhatsApp & Email Options */}
              {(supportInfo.whatsappEnabled || supportInfo.emailEnabled) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {supportInfo.whatsappEnabled && (
                    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                          <MessageCircle className="w-4 h-4 text-emerald-500" />
                          <span>WhatsApp Support</span>
                        </div>
                        <p className="text-xs text-[var(--text-muted)]">
                          Message the GymOS Support Team and share screenshots for quick troubleshooting.
                        </p>
                        <div className="text-xs font-mono font-medium text-[var(--text-secondary)] pt-0.5">
                          {supportInfo.whatsappNumber}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <a
                          href={formatWhatsappHref(supportInfo.whatsappNumber, gymName)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Open WhatsApp</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  )}

                  {supportInfo.emailEnabled && (
                    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                          <Mail className="w-4 h-4 text-[var(--accent-primary)]" />
                          <span>Email Support</span>
                        </div>
                        <p className="text-xs text-[var(--text-muted)]">
                          Send migration files, billing questions, or detailed inquiries anytime.
                        </p>
                        <div className="text-xs font-mono font-medium text-[var(--text-secondary)] break-all pt-0.5">
                          {supportInfo.email}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <a
                          href={`mailto:${supportInfo.email}?subject=${encodeURIComponent(
                            gymName ? `Support Request - ${gymName}` : 'GymOS Support Request'
                          )}`}
                          className="px-3.5 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Send Email</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopy('email', supportInfo.email)}
                          className="px-3 py-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          {copiedField === 'email' ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Support Hours & Assistance Categories */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <Clock className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>Support Hours</span>
                </div>
                {isCurrentlyAvailable !== null && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                      isCurrentlyAvailable
                        ? 'bg-emerald-500/10 text-[var(--success)] border-emerald-500/25'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isCurrentlyAvailable ? 'bg-emerald-500' : 'bg-[var(--text-muted)]'
                      }`}
                    />
                    {isCurrentlyAvailable ? 'Available now' : 'Outside support hours'}
                  </span>
                )}
              </div>

              {supportInfo?.businessDays || formattedHours ? (
                <div className="text-xs text-[var(--text-secondary)] space-y-1">
                  {supportInfo.businessDays && (
                    <div className="font-medium text-[var(--text-primary)]">{supportInfo.businessDays}</div>
                  )}
                  {formattedHours && <div>{formattedHours}</div>}
                  {supportInfo.availabilityMessage && (
                    <p className="text-[var(--text-muted)] pt-1">{supportInfo.availabilityMessage}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">
                  Support availability hours have not been configured yet.
                </p>
              )}
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-2.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">What we can help you with</h2>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-[var(--text-secondary)]">
                {ASSISTANCE_TOPICS.map((topic) => (
                  <li key={topic} className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] shrink-0" />
                    <span>{topic}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Preserved Historical Support Records (only shown if gym has prior cases) */}
          {tickets.length > 0 && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-2.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Previous Support History</h2>
              <div className="divide-y divide-[var(--border-secondary)] text-xs">
                {tickets.map((t) => (
                  <div key={t._id} className="py-2 flex flex-wrap items-center justify-between gap-2 first:pt-0 last:pb-0">
                    <div>
                      <span className="font-mono text-[var(--text-muted)] mr-2">[{t.ticketNumber}]</span>
                      <span className="font-medium text-[var(--text-primary)]">{t.subject}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-primary)] text-[11px] font-medium">
                      {t.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
