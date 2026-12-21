import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, ShieldAlert, CheckCircle2, XCircle, Clock, User, Building2, FileText } from 'lucide-react';

const fmtDateTimeSeconds = (d) => {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
};

const formatDiffValue = (v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return String(v);
};

const labelizeField = (k) =>
  String(k || '')
    .replace(/([A-Z])/g, ' $1')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase())
    .trim();

export default function AuditActivityDrawer({ event, onClose }) {
  useEffect(() => {
    if (!event) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [event, onClose]);

  if (!event) return null;

  const prev = event.previousState && typeof event.previousState === 'object' ? event.previousState : {};
  const next = event.newState && typeof event.newState === 'object' ? event.newState : {};

  const diffKeys = Array.isArray(event.changedFields) && event.changedFields.length > 0
    ? event.changedFields
    : Array.from(new Set([...Object.keys(prev), ...Object.keys(next)])).filter(
        (k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k])
      );

  const severityBadge =
    event.severity === 'CRITICAL'
      ? 'bg-red-500/15 text-red-600 border-red-500/30'
      : event.severity === 'SENSITIVE'
      ? 'bg-amber-500/15 text-amber-600 border-amber-500/30'
      : 'bg-slate-100 text-slate-600 border-slate-200';

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Activity Details"
    >
      <div
        className="w-full max-w-lg bg-white border-l border-slate-200 h-full flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${severityBadge}`}>
                {event.severity === 'CRITICAL' || event.severity === 'SENSITIVE' ? (
                  <ShieldAlert className="w-3 h-3" />
                ) : null}
                {event.severity || 'INFO'}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                {event.outcome === 'FAILED' ? (
                  <XCircle className="w-3 h-3 text-red-600" />
                ) : (
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                )}
                {event.outcome || 'SUCCESS'}
              </span>
            </div>
            <h2 className="text-base font-semibold text-slate-900 truncate">
              {labelizeField(event.action)}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              {fmtDateTimeSeconds(event.timestamp)} IST
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close activity details"
            className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500 flex items-center gap-1.5 mb-1">
                <User className="w-3.5 h-3.5" /> Performed by
              </span>
              <div className="font-medium text-slate-900">{event.actorName || 'System'}</div>
              <div className="text-[11px] text-slate-600 mt-0.5">{event.actorRole}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500 flex items-center gap-1.5 mb-1">
                <Building2 className="w-3.5 h-3.5" /> Branch
              </span>
              <div className="font-medium text-slate-900">{event.branch || 'All Branches'}</div>
              <div className="text-[11px] text-slate-600 mt-0.5">{event.module || 'OPERATIONS'}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 sm:col-span-2">
              <span className="text-slate-500 flex items-center gap-1.5 mb-1">
                <FileText className="w-3.5 h-3.5" /> Affected record
              </span>
              <div className="font-medium text-slate-900">{event.affectedRecord}</div>
              <div className="text-[11px] text-slate-600 font-mono mt-0.5">
                {event.targetEntity} {event.targetId ? `· ${event.targetId}` : ''}
              </div>
            </div>
          </div>

          {/* Reason */}
          <div>
            <h3 className="text-xs font-medium text-slate-600 mb-1.5">Reason</h3>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 leading-relaxed">
              {event.reason || 'No reason provided.'}
            </div>
          </div>

          {/* Before & After Comparison */}
          <div>
            <h3 className="text-xs font-medium text-slate-600 mb-2">
              Field changes {diffKeys.length > 0 ? `(${diffKeys.length})` : ''}
            </h3>
            {diffKeys.length === 0 ? (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                {event.legacyRecord
                  ? 'Detailed before-and-after values are unavailable for this legacy audit record.'
                  : 'No field-level changes recorded for this event.'}
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 font-medium text-slate-600">Field</th>
                      <th className="px-3 py-2 font-medium text-slate-600">Previous</th>
                      <th className="px-3 py-2 font-medium text-slate-600">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {diffKeys.map((key) => (
                      <tr key={key} className="bg-white">
                        <td className="px-3 py-2.5 font-medium text-slate-700 align-top">
                          {labelizeField(key)}
                        </td>
                        <td className="px-3 py-2.5 text-red-700 bg-red-500/5 font-mono text-[11px] break-all align-top">
                          {formatDiffValue(prev[key])}
                        </td>
                        <td className="px-3 py-2.5 text-emerald-700 bg-emerald-500/5 font-mono text-[11px] break-all align-top">
                          {formatDiffValue(next[key])}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-[11px] text-slate-500">
          <span className="font-mono">ID: {event.id}</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-medium cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
