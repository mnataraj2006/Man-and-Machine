import React, { useState, useEffect, useCallback } from 'react';
import {
  CalendarCheck,
  Plus,
  Download,
  Clock,
  ShieldCheck,
  Edit3,
  Trash2,
  Calendar,
  AlertTriangle,
  ArrowRight,
  History,
  X,
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import employeeService from '../../services/employeeService.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';

const formatTimeIST = (val) => {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return '—';
  }
};

const toLocalDateTimeInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function Attendance() {
  const { branches, selectedBranch } = useAdmin();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [branchFilter, setBranchFilter] = useState(selectedBranch);
  const [memberSearch, setMemberSearch] = useState('');
  const [eventTypeFilter, setEventTypeFilter] = useState('ALL');
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [dailySummaries, setDailySummaries] = useState([]);
  const [branchDeviceAvailability, setBranchDeviceAvailability] = useState([]);
  const [monthTotal, setMonthTotal] = useState(0);

  // Record Manual Punch Modal
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [subjectKind, setSubjectKind] = useState('EMPLOYEE'); // 'EMPLOYEE' | 'CLIENT'
  const [allEmployees, setAllEmployees] = useState([]);
  const [allClients, setAllClients] = useState([]);
  const [recordForm, setRecordForm] = useState({
    employeeId: '',
    userId: '',
    branchId: '',
    date: new Date().toISOString().slice(0, 10),
    checkInTime: toLocalDateTimeInput(new Date()),
    eventType: 'CHECK_IN',
    method: 'STAFF_CHECKIN',
  });

  // Investigate / Correct Record Modal
  const [correctModal, setCorrectModal] = useState({ open: false, record: null });
  const [correctForm, setCorrectForm] = useState({
    eventType: 'CHECK_IN',
    checkInTime: '',
    reason: '',
  });
  const [correctBusy, setCorrectBusy] = useState(false);

  useEffect(() => {
    setBranchFilter(selectedBranch);
  }, [selectedBranch]);

  const fetchAttendance = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [res, clientsRes, empRes] = await Promise.all([
        adminService.getAttendance({ branchId: branchFilter, date }),
        adminService.getClients({ limit: 100 }).catch(() => ({ clients: [] })),
        employeeService.listEmployees({ limit: 100, employmentStatus: 'ACTIVE' }).catch(() => ({ employees: [] })),
      ]);
      setAttendanceRecords(res.records || []);
      setDailySummaries(res.dailySummaries || []);
      setBranchDeviceAvailability(res.branchDeviceAvailability || []);
      setMonthTotal(res.monthTotal || 0);
      if (clientsRes.clients) setAllClients(clientsRes.clients);
      if (empRes.employees) setAllEmployees(empRes.employees);
    } catch (err) {
      if (!silent) {
        setError(err.message || 'Failed to fetch attendance');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [branchFilter, date]);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  useEffect(() => {
    const onLiveAttendance = (event) => {
      const detail = event?.detail;
      if (branchFilter !== 'ALL' && detail?.branchId && String(detail.branchId) !== String(branchFilter)) {
        return;
      }
      fetchAttendance({ silent: true });
    };
    window.addEventListener('mm:attendance-updated', onLiveAttendance);
    return () => window.removeEventListener('mm:attendance-updated', onLiveAttendance);
  }, [fetchAttendance, branchFilter]);

  const handleRecordSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const payload = {
        ...(subjectKind === 'EMPLOYEE'
          ? { employeeId: recordForm.employeeId }
          : { userId: recordForm.userId }),
        branchId: recordForm.branchId,
        date: recordForm.date,
        checkInTime: recordForm.checkInTime,
        eventType: recordForm.eventType,
        method: recordForm.method,
      };
      const res = await adminService.recordAttendance(payload);
      setSuccess(res.message || 'Attendance punch recorded!');
      setIsRecordModalOpen(false);
      fetchAttendance();
    } catch (err) {
      setError(err.message || 'Failed to record attendance');
    }
  };

  const openCorrectModal = (rec) => {
    setCorrectForm({
      eventType: rec.eventType || 'CHECK_IN',
      checkInTime: toLocalDateTimeInput(rec.checkInTime),
      reason: '',
    });
    setCorrectModal({ open: true, record: rec });
  };

  const handleCorrectSubmit = async (e) => {
    e.preventDefault();
    if (!correctModal.record) return;
    setCorrectBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await adminService.correctAttendance(correctModal.record._id, {
        eventType: correctForm.eventType,
        checkInTime: correctForm.checkInTime,
        reason: correctForm.reason || 'Admin manual investigation & correction',
      });
      setSuccess('Attendance record updated with audit trail.');
      setCorrectModal({ open: false, record: null });
      fetchAttendance();
    } catch (err) {
      setError(err.message || 'Failed to update attendance record');
    } finally {
      setCorrectBusy(false);
    }
  };

  const handleExportCSV = () => {
    const exportData = attendanceRecords.map((a) => ({
      Name: a.userId?.name || 'Member',
      Branch: a.branchId?.city || '',
      Date: new Date(a.date).toLocaleDateString('en-IN'),
      Time: formatTimeIST(a.checkInTime),
      EventType: a.eventType || 'CHECK_IN',
      Method: a.verificationMethod || a.method,
      BiometricID: a.biometricUserId || '',
      Status: a.attendanceStatus || 'SUCCESS',
    }));
    adminService.exportToCSV(exportData, `attendance_${date}.csv`);
  };

  const handleDeleteRecord = async (id, name) => {
    if (!window.confirm(`Delete attendance punch for ${name}?`)) return;
    try {
      await adminService.correctAttendance(id, { action: 'DELETE' });
      fetchAttendance();
    } catch (err) {
      setError(err.message || 'Failed to remove record');
    }
  };

  const anomalyCount = dailySummaries.filter((s) => s.hasAnomalies).length;

  return (
    <div className="space-y-6">
      {/* ── HEADER ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2
            className="text-xl sm:text-2xl font-bold uppercase tracking-tight text-[#F5F5F7]"
            style={{ fontFamily: "'Barlow', sans-serif" }}
          >
            ATTENDANCE &amp; FACILITY ACCESS
          </h2>
          <p className="text-xs text-[#9CA0A8]">
            Multi-punch daily workforce &amp; athlete access log, work session pairing, and ADMS event deduplication.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider bg-[#1E1E24] hover:bg-[#1E1E24] text-[#F5F5F7] border border-[#2A2A32] hover:border-[#F24B3D] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#F24B3D]" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRecordForm({
                employeeId: allEmployees[0]?._id || '',
                userId: allClients[0]?.id || '',
                branchId: branches[0]?._id || '',
                date: new Date().toISOString().slice(0, 10),
                checkInTime: toLocalDateTimeInput(new Date()),
                eventType: 'CHECK_IN',
                method: 'STAFF_CHECKIN',
              });
              setIsRecordModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider bg-[#D62E1F] hover:bg-[#FF493B] text-white transition-all cursor-pointer shadow-lg shadow-[#F24B3D]/10"
          >
            <Plus className="w-4 h-4" />
            <span>Record Punch</span>
          </button>
        </div>
      </div>

      {/* Global Notice */}
      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs">{error}</div>}
      {success && <div className="p-3 rounded-xl bg-green-500/10 border border-green-500/30 text-green-400 text-xs">{success}</div>}

      {/* ── METRICS SUMMARY STRIP ── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-mono uppercase text-[#9CA0A8]">DAY TOTAL PUNCHES</span>
            <p className="text-2xl font-bold text-[#F5F5F7] mt-1">{attendanceRecords.length}</p>
            <span className="text-[11px] text-[#9CA0A8]">{dailySummaries.length} unique member/staff</span>
          </div>
          <CalendarCheck className="w-8 h-8 text-[#F24B3D]" />
        </div>

        <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-mono uppercase text-[#9CA0A8]">MONTH TOTAL PUNCHES</span>
            <p className="text-2xl font-bold text-green-400 mt-1">{monthTotal}</p>
          </div>
          <Calendar className="w-8 h-8 text-green-400" />
        </div>

        <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-mono uppercase text-[#9CA0A8]">PUNCH POLICY &amp; ANOMALIES</span>
            <p className="text-xs font-semibold text-[#F5F5F7] mt-1">Multiple IN / OUT Allowed</p>
            <span className={`text-[11px] ${anomalyCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
              {anomalyCount > 0
                ? `${anomalyCount} unmatched / unusual sequence(s)`
                : 'Event-Level Deduplication Active'}
            </span>
          </div>
          {anomalyCount > 0 ? (
            <AlertTriangle className="w-8 h-8 text-amber-400" />
          ) : (
            <ShieldCheck className="w-8 h-8 text-emerald-400" />
          )}
        </div>
      </div>

      {/* ── BRANCH BIOMETRIC DEVICE AVAILABILITY ── */}
      {branchDeviceAvailability.length > 0 && (
        <div className="bg-[#141414] border border-[#2C2C2C] rounded-2xl p-3.5 flex flex-wrap items-center gap-3 text-xs">
          <span className="text-[11px] font-mono uppercase text-[#9A9A9A] tracking-wider">
            Biometric Terminals:
          </span>
          {branchDeviceAvailability.map((b) => (
            <div
              key={b.branchId}
              className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-[#1A1A1A] border border-[#2E2E2E]"
            >
              <span className="font-bold text-[#F5F5F7]">{b.branchName || 'Branch'}:</span>
              <span
                className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                  !b.checkIn?.configured
                    ? 'bg-[#1E1E24] text-[#9CA0A8] border-[#333333]'
                    : b.checkIn.status === 'ONLINE'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-red-500/15 text-red-300 border-red-500/35'
                }`}
              >
                CHECK_IN: {b.checkIn?.configured ? (b.checkIn.status === 'ONLINE' ? 'Connected' : b.checkIn.status) : 'Not configured'}
              </span>
              <span
                className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                  !b.checkOut?.configured
                    ? 'bg-[#1E1E24] text-[#9CA0A8] border-[#333333]'
                    : b.checkOut.status === 'ONLINE'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                }`}
              >
                CHECK_OUT: {b.checkOut?.configured ? (b.checkOut.status === 'ONLINE' ? 'Connected' : b.checkOut.status) : 'Not configured'}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* ── FILTER BY DATE & BRANCH ── */}
      <div className="bg-[#111114] border border-[#2A2A32] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-[#9CA0A8] uppercase">Select Date:</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="px-3 py-1.5 bg-[#111114] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-[#9CA0A8] uppercase">Branch:</span>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-1.5 bg-[#111114] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] cursor-pointer"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.city} Branch
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-[#9CA0A8] uppercase">Event:</span>
            <select
              value={eventTypeFilter}
              onChange={(e) => setEventTypeFilter(e.target.value)}
              className="px-3 py-1.5 bg-[#111114] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] cursor-pointer"
            >
              <option value="ALL">All Events</option>
              <option value="CHECK_IN">CHECK_IN</option>
              <option value="CHECK_OUT">CHECK_OUT</option>
            </select>
          </div>

          <input
            type="text"
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="Filter member / Bio ID..."
            className="px-3 py-1.5 bg-[#111114] border border-[#2A2A32] rounded-xl text-xs text-[#F5F5F7] placeholder-[#9CA0A8] focus:outline-none focus:border-[#F24B3D]"
          />
        </div>

        <button
          type="button"
          onClick={() => setDate(new Date().toISOString().slice(0, 10))}
          className="text-xs font-bold text-[#F24B3D] hover:underline cursor-pointer"
        >
          Reset to Today
        </button>
      </div>

      {/* ── CHRONOLOGICAL ATTENDANCE LOG TABLE ── */}
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-[#2A2A32] bg-[#111114] text-[11px] font-mono uppercase tracking-wider text-[#9CA0A8]">
                <th className="py-3 px-4 font-semibold">Employee / Member</th>
                <th className="py-3 px-4 font-semibold">Branch</th>
                <th className="py-3 px-4 font-semibold">Event</th>
                <th className="py-3 px-4 font-semibold">Punch Time (IST)</th>
                <th className="py-3 px-4 font-semibold">Method / Device</th>
                <th className="py-3 px-4 font-semibold">Audit</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E1E24] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#9CA0A8]">
                    Loading attendance records...
                  </td>
                </tr>
              ) : attendanceRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#9CA0A8]">
                    No punches recorded for {date} at selected hub.
                  </td>
                </tr>
              ) : (
                attendanceRecords
                  .filter((a) => {
                    if (eventTypeFilter !== 'ALL' && (a.eventType || 'CHECK_IN') !== eventTypeFilter) {
                      return false;
                    }
                    const q = memberSearch.trim().toLowerCase();
                    if (!q) return true;
                    const name = (a.userId?.name || a.clientProfileId?.name || a.employeeId?.fullName || '').toLowerCase();
                    const code = (a.clientProfileId?.clientId || a.employeeId?.employeeId || a.biometricUserId || '').toLowerCase();
                    return name.includes(q) || code.includes(q);
                  })
                  .map((a) => (
                  <tr key={a._id} className="hover:bg-[#1E1E24] transition-colors">
                    <td className="py-3 px-4 font-bold text-[#F5F5F7]">
                      {a.userId?.name || a.clientProfileId?.name || a.employeeId?.fullName || 'Unmapped Biometric User'}
                      {a.accessDecision === 'DENIED' && (
                        <span className="ml-2 px-1.5 py-0.5 rounded text-[11px] font-mono uppercase bg-red-500/15 text-red-400 border border-red-500/30">
                          {a.accessDenialReason || 'DENIED'}
                        </span>
                      )}
                      <span className="block text-[11px] text-[#9CA0A8] font-mono font-normal">
                        {a.biometricUserId ? `Bio ID: ${a.biometricUserId}` : a.userId?.phone || '—'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#F24B3D]">
                      {a.branchId?.city || 'HQ'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase border ${
                          a.eventType === 'CHECK_OUT'
                            ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            : a.eventType === 'UNKNOWN'
                            ? 'bg-[#1E1E24] text-[#9CA0A8] border-[#353535]'
                            : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        }`}
                      >
                        {a.eventType || 'CHECK_IN'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-green-400 font-bold">
                      {formatTimeIST(a.checkInTime)}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-md bg-[#1E1E24] text-[#9CA0A8] font-mono text-[11px]">
                        {a.verificationMethod || a.method}
                      </span>
                      {a.deviceId?.deviceName && (
                        <span className="block text-[11px] text-[#9CA0A8] mt-0.5">{a.deviceId.deviceName}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[11px] text-[#9CA0A8]">
                      {a.correctionHistory?.length > 0 ? (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <History className="w-3 h-3" />
                          {a.correctionHistory.length} edit(s)
                        </span>
                      ) : (
                        'Original'
                      )}
                    </td>
                    <td className="py-3 px-4 text-right space-x-1">
                      <button
                        type="button"
                        onClick={() => openCorrectModal(a)}
                        className="p-1.5 rounded text-[#9CA0A8] hover:text-white hover:bg-[#2A2A2A] cursor-pointer"
                        title="Investigate / Correct Punch"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRecord(a._id, a.userId?.name || 'User')}
                        className="p-1.5 rounded text-[#9CA0A8] hover:text-red-400 hover:bg-[#2A2A2A] cursor-pointer"
                        title="Delete Attendance Entry"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── RECORD ATTENDANCE MODAL ── */}
      {isRecordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl w-full max-w-md p-6 relative">
            <h3
              className="text-lg font-bold uppercase tracking-tight text-[#F5F5F7] mb-4"
              style={{ fontFamily: "'Barlow', sans-serif" }}
            >
              Record Attendance Punch
            </h3>

            <form onSubmit={handleRecordSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSubjectKind('EMPLOYEE')}
                  className={`py-2 rounded-xl text-xs font-bold uppercase border cursor-pointer ${
                    subjectKind === 'EMPLOYEE'
                      ? 'bg-[#D62E1F] text-white border-[#F24B3D]'
                      : 'bg-[#111114] text-[#9CA0A8] border-[#2A2A32]'
                  }`}
                >
                  Employee
                </button>
                <button
                  type="button"
                  onClick={() => setSubjectKind('CLIENT')}
                  className={`py-2 rounded-xl text-xs font-bold uppercase border cursor-pointer ${
                    subjectKind === 'CLIENT'
                      ? 'bg-[#D62E1F] text-white border-[#F24B3D]'
                      : 'bg-[#111114] text-[#9CA0A8] border-[#2A2A32]'
                  }`}
                >
                  Client
                </button>
              </div>

              {subjectKind === 'EMPLOYEE' ? (
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Select Employee</label>
                  <select
                    required
                    value={recordForm.employeeId}
                    onChange={(e) => setRecordForm({ ...recordForm, employeeId: e.target.value })}
                    className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                  >
                    <option value="">-- Choose Employee --</option>
                    {allEmployees.map((emp) => (
                      <option key={emp._id} value={emp._id}>
                        {emp.fullName} ({emp.employeeId})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Select Client</label>
                  <select
                    required
                    value={recordForm.userId}
                    onChange={(e) => setRecordForm({ ...recordForm, userId: e.target.value })}
                    className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                  >
                    <option value="">-- Choose Client --</option>
                    {allClients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone || c.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Event Type</label>
                  <select
                    value={recordForm.eventType}
                    onChange={(e) => setRecordForm({ ...recordForm, eventType: e.target.value })}
                    className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                  >
                    <option value="CHECK_IN">Check-in</option>
                    <option value="CHECK_OUT">Check-out</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Hub Branch</label>
                  <select
                    value={recordForm.branchId}
                    onChange={(e) => setRecordForm({ ...recordForm, branchId: e.target.value })}
                    className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                  >
                    {branches.map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.city}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Punch Date &amp; Time</label>
                <input
                  type="datetime-local"
                  required
                  value={recordForm.checkInTime}
                  onChange={(e) => setRecordForm({ ...recordForm, checkInTime: e.target.value })}
                  className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                />
              </div>

              <p className="text-[11px] text-[#9CA0A8] italic pt-1">
                Multiple legitimate check-in and check-out punches per day are supported for shifts and breaks.
              </p>

              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsRecordModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider bg-[#1E1E24] text-[#9CA0A8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider bg-[#D62E1F] text-white cursor-pointer"
                >
                  Log Punch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── INVESTIGATE & CORRECT PUNCH MODAL (WITH AUDIT TRAIL) ── */}
      {correctModal.open && correctModal.record && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#16161A] border border-[#2A2A32] rounded-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold uppercase text-[#F5F5F7]">
                Investigate &amp; Correct Punch
              </h3>
              <button
                type="button"
                onClick={() => setCorrectModal({ open: false, record: null })}
                className="text-[#9CA0A8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCorrectSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Event Direction</label>
                <select
                  value={correctForm.eventType}
                  onChange={(e) => setCorrectForm({ ...correctForm, eventType: e.target.value })}
                  className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                >
                  <option value="CHECK_IN">CHECK_IN</option>
                  <option value="CHECK_OUT">CHECK_OUT</option>
                  <option value="UNKNOWN">UNKNOWN</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Punch Timestamp</label>
                <input
                  type="datetime-local"
                  required
                  value={correctForm.checkInTime}
                  onChange={(e) => setCorrectForm({ ...correctForm, checkInTime: e.target.value })}
                  className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">Audit Reason *</label>
                <input
                  type="text"
                  required
                  value={correctForm.reason}
                  onChange={(e) => setCorrectForm({ ...correctForm, reason: e.target.value })}
                  placeholder="e.g. Fixed terminal direction code"
                  className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                />
              </div>

              {correctModal.record.correctionHistory?.length > 0 && (
                <div className="p-3 rounded-xl bg-[#111114] border border-[#1E1E24] space-y-1.5 max-h-32 overflow-y-auto">
                  <div className="text-[11px] font-bold uppercase text-[#9CA0A8]">Previous Corrections</div>
                  {correctModal.record.correctionHistory.map((h, i) => (
                    <div key={i} className="text-[11px] text-[#9CA0A8]">
                      {h.previousEventType} → {h.newEventType} ({h.reason})
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCorrectModal({ open: false, record: null })}
                  className="px-4 py-2 rounded-xl bg-[#1E1E24] text-[#9CA0A8] text-xs font-bold uppercase cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={correctBusy}
                  className="px-4 py-2 rounded-xl bg-[#D62E1F] text-white text-xs font-bold uppercase cursor-pointer disabled:opacity-50"
                >
                  {correctBusy ? 'Saving...' : 'Save Correction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
