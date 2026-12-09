import React from 'react';
import { Clock, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import {
  formatAttendanceTime,
  formatAttendanceDate,
  getPersonTypeLabel,
} from '../../utils/attendanceFormatters.js';

export default function AttendanceSessionsView({
  summaries = [],
  loading = false,
  error = null,
  timeZone = 'Asia/Kolkata',
  use24Hour = false,
  showSeconds = false,
  onRetry,
}) {
  const timeOpts = { timeZone, use24Hour, showSeconds };

  if (loading) {
    return (
      <div className="p-8 text-center text-[14px] text-slate-500">
        Computing attendance sessions...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 text-center space-y-3">
        <p className="text-[14px] text-red-700">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[13px] font-medium text-slate-700 cursor-pointer"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (!summaries.length) {
    return (
      <div className="p-10 text-center text-[14px] text-slate-500">
        No attendance sessions found for the selected scope.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="mx-5 sm:mx-6 mt-4 p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-[13px] text-slate-600">
        <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        <span>
          Sessions are derived by pairing chronological check-ins and check-outs. Missing scans are never fabricated, and raw attendance events remain the primary source of truth.
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-slate-50 border-y border-slate-200 sticky top-0 z-10">
            <tr className="text-[13px] font-semibold text-slate-600">
              <th className="py-3 px-5">Member / Staff</th>
              <th className="py-3 px-4">Branch</th>
              <th className="py-3 px-4">First Check-in</th>
              <th className="py-3 px-4">Last Check-out</th>
              <th className="py-3 px-4">Paired Sessions</th>
              <th className="py-3 px-4">Total Duration</th>
              <th className="py-3 px-5">Session Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-[14px]">
            {summaries.map((s) => {
              const hasOpen = s.flags?.includes('OPEN_CHECK_IN');
              const hasUnmatchedOut = s.flags?.includes('UNMATCHED_CHECK_OUT');
              const hasConsecutiveIn = s.flags?.includes('CONSECUTIVE_CHECK_IN');
              const isOvernight = (s.sessions || []).some((sess) => {
                const d1 = formatAttendanceDate(sess.checkInTime, timeOpts);
                const d2 = formatAttendanceDate(sess.checkOutTime, timeOpts);
                return d1 !== d2;
              });

              return (
                <tr key={s.subjectKey} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3.5 px-5">
                    <div className="text-[15px] font-semibold text-slate-900">{s.subjectName}</div>
                    <div className="text-[13px] text-slate-500">
                      {getPersonTypeLabel(s.subjectType)}
                      {s.subjectCode && s.subjectCode !== '—' ? ` • ${s.subjectCode}` : ''}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">{s.branchName || '—'}</td>
                  <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                    {s.firstCheckIn ? formatAttendanceTime(s.firstCheckIn, timeOpts) : '—'}
                  </td>
                  <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                    {s.lastCheckOut ? formatAttendanceTime(s.lastCheckOut, timeOpts) : '—'}
                  </td>
                  <td className="py-3.5 px-4">
                    {s.sessions?.length > 0 ? (
                      <div className="space-y-1">
                        {s.sessions.map((sess, idx) => (
                          <div key={idx} className="text-[13px] text-slate-700 whitespace-nowrap">
                            {formatAttendanceTime(sess.checkInTime, timeOpts)} → {formatAttendanceTime(sess.checkOutTime, timeOpts)}{' '}
                            <span className="text-slate-500">({sess.formattedDuration})</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[13px] text-slate-400">No complete pair</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {s.sessions?.length > 0 ? s.formattedTotalWorked : '—'}
                    </span>
                  </td>
                  <td className="py-3.5 px-5">
                    <div className="flex flex-wrap gap-1.5">
                      {!s.hasAnomalies ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3" />
                          Complete ({s.sessions.length})
                        </span>
                      ) : (
                        <>
                          {hasOpen && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                              <AlertTriangle className="w-3 h-3" />
                              Incomplete (Open Check-in)
                            </span>
                          )}
                          {hasUnmatchedOut && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                              Unmatched Check-out
                            </span>
                          )}
                          {hasConsecutiveIn && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                              Repeated Check-ins
                            </span>
                          )}
                        </>
                      )}
                      {isOvernight && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-medium bg-sky-50 text-sky-700 border border-sky-200">
                          Overnight
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
