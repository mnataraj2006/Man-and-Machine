import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, ChevronLeft, ChevronRight, Download, RefreshCw } from 'lucide-react';
import authService from '../../../services/auth.js';
import { fmtDate, fmtTime, humanizeEnum, sanitizeApiError, statusBadgeClass } from './memberProfileUtils.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const authHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
});

const formatDuration = (inTime, outTime) => {
  if (!inTime || !outTime) return '—';
  const mins = Math.round((new Date(outTime).getTime() - new Date(inTime).getTime()) / 60000);
  if (mins <= 0 || mins > 720) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

export default function MemberAttendanceTab({ memberId, branches = [] }) {
  const now = new Date();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const [range, setRange] = useState('this_month');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [branchId, setBranchId] = useState('ALL');
  const [source, setSource] = useState('ALL');
  const [page, setPage] = useState(1);
  const [calendarMonth, setCalendarMonth] = useState(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  );

  const loadAttendance = useCallback(
    async (signal) => {
      if (!memberId) return;
      setLoading(true);
      setError('');
      try {
        const qs = new URLSearchParams({
          range,
          page: String(page),
          limit: '15',
          calendarMonth,
          ...(branchId !== 'ALL' ? { branchId } : {}),
          ...(source !== 'ALL' ? { source } : {}),
          ...(range === 'custom' && startDate ? { startDate } : {}),
          ...(range === 'custom' && endDate ? { endDate } : {}),
        }).toString();
        const res = await fetch(`${API_BASE_URL}/admin/clients/${memberId}/attendance-360?${qs}`, {
          headers: authHeaders(),
          signal,
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(sanitizeApiError(json.message, 'Unable to load attendance records.'));
        }
        if (!signal?.aborted) setData(json);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setError(sanitizeApiError(err?.message, 'Unable to load attendance records.'));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [memberId, range, startDate, endDate, branchId, source, page, calendarMonth]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadAttendance(controller.signal);
    return () => controller.abort();
  }, [loadAttendance]);

  const shiftMonth = (delta) => {
    const [y, m] = calendarMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setCalendarMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const calendarGrid = useMemo(() => {
    const [y, m] = calendarMonth.split('-').map(Number);
    const firstDay = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const todayKey = new Date().toISOString().slice(0, 10);
    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const info = data?.calendarDays?.[key] || null;
      const isFuture = key > todayKey;
      const isToday = key === todayKey;
      cells.push({ day, key, info, isFuture, isToday });
    }
    return cells;
  }, [calendarMonth, data?.calendarDays]);

  const handleExportCsv = () => {
    const rows = data?.records || [];
    if (!rows.length) return;
    const csv = [
      ['Date', 'Check-in', 'Check-out', 'Duration', 'Branch', 'Source', 'Status'].join(','),
      ...rows.map((r) =>
        [
          fmtDate(r.checkInTime || r.date, data?.timezone),
          fmtTime(r.checkInTime || r.date, data?.timezone),
          fmtTime(r.checkOutTime, data?.timezone),
          formatDuration(r.checkInTime, r.checkOutTime),
          r.branchId?.name || '—',
          r.deviceId?.deviceName || r.source || '—',
          r.attendanceStatus || 'RECORDED',
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `member-attendance-${memberId}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const sum = data?.summary || null;
  const tz = data?.timezone || 'Asia/Kolkata';
  const hasSummary = Boolean(!error && sum);

  return (
    <div className="space-y-4 min-w-0">
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--danger)]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadAttendance()}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] font-medium cursor-pointer shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Compact Hairline-Divided Attendance Summary Strip */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 divide-[var(--border-secondary)] overflow-hidden">
        {[
          { label: 'This month', value: hasSummary ? sum.visitsThisMonth ?? 0 : '—' },
          { label: 'Last month', value: hasSummary ? sum.visitsLastMonth ?? 0 : '—' },
          { label: 'Last 30 days', value: hasSummary ? sum.visitsLast30Days ?? 0 : '—' },
          { label: 'Total visits', value: hasSummary ? sum.totalVisits ?? 0 : '—' },
          {
            label: 'Avg / week',
            value: hasSummary
              ? sum.avgVisitsPerWeek !== null && sum.avgVisitsPerWeek !== undefined
                ? sum.avgVisitsPerWeek
                : '—'
              : '—',
          },
        ].map((item, idx) => (
          <div
            key={item.label}
            className={`px-4 py-3 min-w-0 ${idx > 0 ? 'sm:border-l sm:border-[var(--border-secondary)]' : ''}`}
          >
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              {item.label}
            </div>
            <div className="text-base font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
              {loading && !data ? (
                <span className="inline-block h-5 w-10 rounded bg-[var(--bg-elevated)] animate-pulse" />
              ) : (
                item.value
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Compact Monthly Attendance Calendar */}
        <section className="lg:col-span-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Calendar className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>
                {new Date(`${calendarMonth}-01T00:00:00`).toLocaleDateString('en-US', {
                  month: 'long',
                  year: 'numeric',
                })}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
                className="p-1 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
                className="p-1 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3.5 space-y-2.5">
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                <div key={d} className="py-0.5">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1 text-[11px] tabular-nums">
              {calendarGrid.map((cell, idx) => {
                if (!cell) return <div key={`empty-${idx}`} className="h-7" />;
                const attended = Boolean(cell.info && cell.info.count > 0);
                const incomplete = Boolean(cell.info?.incomplete);
                return (
                  <div
                    key={cell.key}
                    title={
                      cell.isFuture
                        ? 'Future date'
                        : attended
                        ? `${cell.info.count} visit(s)${incomplete ? ' (no checkout recorded)' : ''}`
                        : 'No attendance recorded'
                    }
                    className={`h-7 rounded flex items-center justify-center border transition-colors ${
                      cell.isToday ? 'ring-1 ring-[var(--accent-primary)] ' : ''
                    }${
                      cell.isFuture
                        ? 'border-transparent text-[var(--text-muted)] opacity-40'
                        : attended && incomplete
                        ? 'bg-amber-500/15 border-amber-500/35 text-[var(--warning)] font-semibold'
                        : attended
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-[var(--success)] font-semibold'
                        : 'bg-[var(--bg-elevated)]/60 border-[var(--border-secondary)] text-[var(--text-muted)]'
                    }`}
                  >
                    {cell.day}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[10px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-emerald-500/40" /> Attended
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-amber-500/40" /> No checkout
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-[var(--bg-elevated)] border border-[var(--border-primary)]" /> Absent
              </span>
            </div>

            <dl className="pt-2.5 border-t border-[var(--border-secondary)] grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
              <div>
                <dt className="text-[var(--text-muted)]">Last check-in</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                  {sum?.lastCheckIn ? `${fmtDate(sum.lastCheckIn, tz)}, ${fmtTime(sum.lastCheckIn, tz)}` : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Days since visit</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                  {sum?.daysSinceLastVisit !== null && sum?.daysSinceLastVisit !== undefined
                    ? `${sum.daysSinceLastVisit} day(s)`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Last check-out</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                  {sum?.lastCheckOut ? `${fmtDate(sum.lastCheckOut, tz)}, ${fmtTime(sum.lastCheckOut, tz)}` : 'Not recorded'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Avg duration</dt>
                <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                  {sum?.avgDurationMinutes ? `${sum.avgDurationMinutes} min` : '—'}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Attendance History Table */}
        <section className="lg:col-span-8 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={range}
                onChange={(e) => {
                  setRange(e.target.value);
                  setPage(1);
                }}
                aria-label="Date range"
                className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              >
                <option value="this_month">This month</option>
                <option value="last_month">Last month</option>
                <option value="last_30_days">Last 30 days</option>
                <option value="all">All records</option>
                <option value="custom">Custom range</option>
              </select>

              {range === 'custom' && (
                <>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Start date"
                    className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)]"
                  />
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setPage(1);
                    }}
                    aria-label="End date"
                    className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)]"
                  />
                </>
              )}

              <select
                value={branchId}
                onChange={(e) => {
                  setBranchId(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by branch"
                className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              >
                <option value="ALL">All branches</option>
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>{b.name}</option>
                ))}
              </select>

              <select
                value={source}
                onChange={(e) => {
                  setSource(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by source"
                className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              >
                <option value="ALL">All sources</option>
                <option value="BIOMETRIC">Biometric</option>
                <option value="ADMIN_MANUAL">Manual</option>
                <option value="MIGRATION">Migrated</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!(data?.records?.length) || loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading attendance history...</div>
          ) : error && !(data?.records?.length) ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              Unable to load attendance history. Use Retry above to try again.
            </div>
          ) : !(data?.records?.length) ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              No attendance records match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead>
                  <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                    <th className="py-2 px-3 font-medium">Date</th>
                    <th className="py-2 px-3 font-medium">Check-in</th>
                    <th className="py-2 px-3 font-medium">Check-out</th>
                    <th className="py-2 px-3 font-medium">Duration</th>
                    <th className="py-2 px-3 font-medium">Branch</th>
                    <th className="py-2 px-3 font-medium">Source / Device</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {data.records.map((r) => (
                    <tr key={r._id} className="hover:bg-[var(--bg-elevated)]/40 transition-colors">
                      <td className="py-2 px-3 font-medium text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                        {fmtDate(r.checkInTime || r.date, tz)}
                      </td>
                      <td className="py-2 px-3 text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {fmtTime(r.checkInTime || r.date, tz)}
                      </td>
                      <td className="py-2 px-3 text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {fmtTime(r.checkOutTime, tz)}
                      </td>
                      <td className="py-2 px-3 text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {formatDuration(r.checkInTime, r.checkOutTime)}
                      </td>
                      <td className="py-2 px-3 text-[var(--text-secondary)]">
                        {r.branchId?.name || '—'}
                      </td>
                      <td className="py-2 px-3 text-[var(--text-secondary)]">
                        {r.deviceId?.deviceName || humanizeEnum(r.source, '—')}
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${statusBadgeClass(
                            r.attendanceStatus || 'COMPLETED'
                          )}`}
                        >
                          {humanizeEnum(r.attendanceStatus || 'Recorded')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data && data.totalPages > 1 && (
            <div className="px-4 py-2 border-t border-[var(--border-secondary)] flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span className="tabular-nums">
                Page {data.page} of {data.totalPages} · {data.total} total
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={page >= data.totalPages}
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  className="p-1.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
