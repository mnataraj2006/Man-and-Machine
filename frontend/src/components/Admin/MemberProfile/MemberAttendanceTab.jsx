import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import authService from '../../../services/auth.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const authHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
});

const formatTime = (val, tz) => {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleTimeString('en-IN', {
      timeZone: tz || 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
};

const formatDate = (val, tz) => {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleDateString('en-IN', {
      timeZone: tz || 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
};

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

  const loadAttendance = useCallback(async () => {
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
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Unable to load attendance.');
      setData(json);
    } catch (err) {
      setError(err.message || 'Failed to load attendance.');
    } finally {
      setLoading(false);
    }
  }, [memberId, range, startDate, endDate, branchId, source, page, calendarMonth]);

  useEffect(() => {
    loadAttendance();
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
      cells.push({ day, key, info, isFuture });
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
          formatDate(r.checkInTime || r.date, data?.timezone),
          formatTime(r.checkInTime || r.date, data?.timezone),
          formatTime(r.checkOutTime, data?.timezone),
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

  const sum = data?.summary || {};
  const tz = data?.timezone || 'Asia/Kolkata';

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-[var(--danger)]">{error}</div>
      )}

      {/* Attendance Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Visits this month</div>
          <div className="text-lg font-semibold text-[var(--text-primary)] mt-0.5">{sum.visitsThisMonth ?? 0}</div>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Visits last month</div>
          <div className="text-lg font-semibold text-[var(--text-primary)] mt-0.5">{sum.visitsLastMonth ?? 0}</div>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Last 30 days</div>
          <div className="text-lg font-semibold text-[var(--text-primary)] mt-0.5">{sum.visitsLast30Days ?? 0}</div>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Total recorded visits</div>
          <div className="text-lg font-semibold text-[var(--text-primary)] mt-0.5">{sum.totalVisits ?? 0}</div>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Avg visits / week</div>
          <div className="text-lg font-semibold text-[var(--text-primary)] mt-0.5">
            {sum.avgVisitsPerWeek !== null && sum.avgVisitsPerWeek !== undefined ? sum.avgVisitsPerWeek : 'Not enough data'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Monthly Calendar */}
        <div className="lg:col-span-5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Calendar className="w-4 h-4 text-[var(--accent-primary)]" />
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
                className="p-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
                className="p-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[var(--text-muted)]">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 text-xs">
            {calendarGrid.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} className="h-8" />;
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
                  className={`h-8 rounded flex items-center justify-center border text-xs ${
                    cell.isFuture
                      ? 'border-transparent text-[var(--text-muted)] opacity-45'
                      : attended && incomplete
                      ? 'bg-amber-500/15 border-amber-500/35 text-[var(--warning)] font-semibold'
                      : attended
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-[var(--success)] font-semibold'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-secondary)] text-[var(--text-muted)]'
                  }`}
                >
                  {cell.day}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-emerald-500/30 border border-emerald-500/50" /> Attended
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-amber-500/30 border border-amber-500/50" /> Incomplete checkout
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)]" /> No visit recorded
            </span>
          </div>

          <div className="pt-2 border-t border-[var(--border-secondary)] grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-[var(--text-muted)] block">Last check-in</span>
              <span className="font-medium text-[var(--text-primary)]">
                {sum.lastCheckIn ? `${formatDate(sum.lastCheckIn, tz)} · ${formatTime(sum.lastCheckIn, tz)}` : 'No visits yet'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Days since last visit</span>
              <span className="font-medium text-[var(--text-primary)]">
                {sum.daysSinceLastVisit !== null && sum.daysSinceLastVisit !== undefined ? `${sum.daysSinceLastVisit} day(s)` : '—'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Last check-out</span>
              <span className="font-medium text-[var(--text-primary)]">
                {sum.lastCheckOut ? `${formatDate(sum.lastCheckOut, tz)} · ${formatTime(sum.lastCheckOut, tz)}` : 'Not recorded'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block">Avg visit duration</span>
              <span className="font-medium text-[var(--text-primary)]">
                {sum.avgDurationMinutes ? `${sum.avgDurationMinutes} min` : 'Insufficient data'}
              </span>
            </div>
          </div>
        </div>

        {/* Attendance History Table */}
        <div className="lg:col-span-7 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="p-4 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={range}
                onChange={(e) => {
                  setRange(e.target.value);
                  setPage(1);
                }}
                className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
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
                    onChange={(e) => setStartDate(e.target.value)}
                    className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)]"
                  />
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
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
                className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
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
                className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="ALL">All sources</option>
                <option value="BIOMETRIC">Biometric</option>
                <option value="MANUAL">Manual</option>
                <option value="MIGRATION">Migrated</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!(data?.records?.length)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading attendance history...</div>
          ) : !(data?.records?.length) ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              No attendance records match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-primary)] text-[var(--text-muted)] bg-[var(--bg-elevated)]">
                    <th className="py-2.5 px-3 font-medium">Date</th>
                    <th className="py-2.5 px-3 font-medium">Check-in</th>
                    <th className="py-2.5 px-3 font-medium">Check-out</th>
                    <th className="py-2.5 px-3 font-medium">Duration</th>
                    <th className="py-2.5 px-3 font-medium">Branch</th>
                    <th className="py-2.5 px-3 font-medium">Source / Device</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {data.records.map((r) => (
                    <tr key={r._id}>
                      <td className="py-2.5 px-3 text-[var(--text-primary)] font-medium">
                        {formatDate(r.checkInTime || r.date, tz)}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                        {formatTime(r.checkInTime || r.date, tz)}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                        {formatTime(r.checkOutTime, tz)}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                        {formatDuration(r.checkInTime, r.checkOutTime)}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">{r.branchId?.name || '—'}</td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                        {r.deviceId?.deviceName || r.source || '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
                          {r.attendanceStatus || 'RECORDED'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data && data.totalPages > 1 && (
            <div className="px-4 py-2.5 border-t border-[var(--border-secondary)] flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Page {data.page} of {data.totalPages} ({data.total} total)</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={page >= data.totalPages}
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  className="p-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
