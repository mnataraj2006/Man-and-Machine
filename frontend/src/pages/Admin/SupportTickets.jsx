import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  HelpCircle,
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

function formatWhatsappHref(rawNumber, gymName) {
  const digits = String(rawNumber || '').replace(/\D/g, '');
  if (!digits) return '#';
  const greeting = gymName
    ? `Hello, I need assistance with ${gymName} on GymOS.`
    : 'Hello, I need assistance with GymOS.';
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
        fetch(`${API_BASE_URL}/support/contact-info`, { headers: headers() }),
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
    supportInfo &&
      (supportInfo.phoneEnabled || supportInfo.whatsappEnabled || supportInfo.emailEnabled)
  );

  return (
    <div className="bg-slate-50 text-slate-900 rounded-lg border border-slate-200 p-5 sm:p-6 max-w-5xl space-y-6">
      {/* Header */}
      <div className="pb-4 border-b border-slate-200">
        <div className="flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-red-600" />
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">Help &amp; Support</h1>
        </div>
        <p className="text-xs sm:text-sm text-slate-600 mt-1">
          Reach the {supportInfo?.brandName || 'GymOS'} team directly by phone, WhatsApp, or email for fast human assistance—no ticket forms required.
        </p>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-10 text-center text-xs text-slate-500">Loading support channels…</div>
      ) : (
        <>
          {/* Direct Contact Channels */}
          {!hasAnyChannel ? (
            <div className="bg-white border border-slate-200 rounded-lg p-5 text-xs text-slate-600">
              Direct support contact details have not been published yet. Please check back shortly or contact your onboarding representative.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {supportInfo.phoneEnabled && (
                <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <Phone className="w-4 h-4 text-red-600" />
                      <span>Phone Support</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Speak directly with our support team for urgent operational or hardware issues.
                    </p>
                    <div className="pt-1 text-sm font-mono font-semibold text-slate-900">
                      {supportInfo.phone}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <a
                      href={formatTelHref(supportInfo.phone)}
                      className="px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Call Support</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopy('phone', supportInfo.phone)}
                      className="px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedField === 'phone' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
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

              {supportInfo.whatsappEnabled && (
                <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <MessageCircle className="w-4 h-4 text-emerald-600" />
                      <span>WhatsApp Support</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Message us directly and share screenshots of your issue for quick troubleshooting.
                    </p>
                    <div className="pt-1 text-sm font-mono font-semibold text-slate-900">
                      {supportInfo.whatsappNumber}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <a
                      href={formatWhatsappHref(supportInfo.whatsappNumber, gymName)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Open WhatsApp</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}

              {supportInfo.emailEnabled && (
                <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <Mail className="w-4 h-4 text-red-600" />
                      <span>Email Support</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Send migration files, billing questions, or detailed requests anytime.
                    </p>
                    <div className="pt-1 text-xs font-mono font-semibold text-slate-900 break-all">
                      {supportInfo.email}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <a
                      href={`mailto:${supportInfo.email}?subject=${encodeURIComponent(
                        gymName ? `Support Request - ${gymName}` : 'GymOS Support Request'
                      )}`}
                      className="px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Send Email</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopy('email', supportInfo.email)}
                      className="px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedField === 'email' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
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

          {/* Business Hours & Assistance Categories */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Clock className="w-4 h-4 text-red-600" />
                <span>Support Hours &amp; Availability</span>
              </div>
              {supportInfo?.businessDays || supportInfo?.openingHour ? (
                <div className="text-xs text-slate-700 space-y-1">
                  {supportInfo.businessDays && (
                    <div>
                      <span className="text-slate-500">Business days:</span>{' '}
                      <strong>{supportInfo.businessDays}</strong>
                    </div>
                  )}
                  {(supportInfo.openingHour || supportInfo.closingHour) && (
                    <div>
                      <span className="text-slate-500">Hours:</span>{' '}
                      <strong>
                        {supportInfo.openingHour || '—'} – {supportInfo.closingHour || '—'}
                      </strong>{' '}
                      {supportInfo.timezone ? `(${supportInfo.timezone})` : ''}
                    </div>
                  )}
                  {supportInfo.availabilityMessage && (
                    <p className="text-slate-600 pt-1">{supportInfo.availabilityMessage}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Support availability hours have not been configured yet.
                </p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
              <h2 className="text-sm font-semibold text-slate-900">What we can help you with</h2>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-600">
                {ASSISTANCE_TOPICS.map((topic) => (
                  <li key={topic} className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-600 shrink-0" />
                    <span>{topic}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Preserved Historical Support Records (only shown if gym has prior cases) */}
          {tickets.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Previous Support History</h2>
              <div className="divide-y divide-slate-100 text-xs">
                {tickets.map((t) => (
                  <div key={t._id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-slate-500 mr-2">[{t.ticketNumber}]</span>
                      <span className="font-medium text-slate-800">{t.subject}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-medium">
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
