import React, { useState, useEffect, useMemo } from 'react';
import { X, Search, AlertTriangle, CheckCircle2, Link2 } from 'lucide-react';
import adminService from '../../services/adminService.js';
import employeeService from '../../services/employeeService.js';
import {
  formatAttendanceDateTime,
  getDateInputStrInTz,
  toLocalDateTimeInput,
} from '../../utils/attendanceFormatters.js';

function ModalBackdrop({ title, subtitle, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div
        className="relative z-10 w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
          <div>
            <h3 className="text-[18px] font-semibold text-slate-900 leading-tight">{title}</h3>
            {subtitle && <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function RecordAttendanceModal({
  open,
  branches = [],
  defaultBranchId = '',
  timeZone = 'Asia/Kolkata',
  onClose,
  onSuccess,
}) {
  const [personKind, setPersonKind] = useState('CLIENT'); // 'CLIENT' | 'TRAINER' | 'EMPLOYEE'
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [clients, setClients] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [personSearch, setPersonSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [eventType, setEventType] = useState('CHECK_IN');
  const [dateTimeValue, setDateTimeValue] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestId, setRequestId] = useState('');

  useEffect(() => {
    if (!open) return;
    const now = new Date();
    setPersonKind('CLIENT');
    setPersonSearch('');
    setSelectedId('');
    setBranchId(defaultBranchId && defaultBranchId !== 'ALL' ? defaultBranchId : branches[0]?._id || '');
    setEventType('CHECK_IN');
    setDateTimeValue(toLocalDateTimeInput(now, timeZone));
    setNotes('');
    setConfirmStep(false);
    setError('');
    setRequestId(`manual_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  }, [open, defaultBranchId, branches, timeZone]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const loadPeople = async () => {
      setPeopleLoading(true);
      try {
        const [cRes, tRes, eRes] = await Promise.all([
          adminService.getClients({ limit: 200 }).catch(() => ({ clients: [] })),
          adminService.getTrainers({ limit: 200 }).catch(() => ({ trainers: [] })),
          employeeService.listEmployees({ limit: 200, employmentStatus: 'ACTIVE' }).catch(() => ({ employees: [] })),
        ]);
        if (cancelled) return;
        setClients(cRes.clients || []);
        setTrainers(tRes.trainers || []);
        setEmployees(eRes.employees || []);
      } finally {
        if (!cancelled) setPeopleLoading(false);
      }
    };
    loadPeople();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const options = useMemo(() => {
    const q = personSearch.trim().toLowerCase();
    let list = [];
    if (personKind === 'CLIENT') {
      list = clients.map((c) => ({
        id: c.clientProfileId || c.id || c._id,
        name: c.name || 'Member',
        code: c.clientId || '',
        sub: [c.clientId, c.phone].filter(Boolean).join(' • '),
        branchId: c.branchId?._id || c.branchId || '',
      }));
    } else if (personKind === 'TRAINER') {
      list = trainers.map((t) => ({
        id: t.trainerProfileId || t._id,
        name: t.name || t.userId?.name || 'Trainer',
        code: 'Trainer',
        sub: [t.specialization, t.phone || t.contactPhone].filter(Boolean).join(' • '),
        branchId: t.branchId?._id || t.branchId || '',
      }));
    } else {
      list = employees.map((e) => ({
        id: e._id,
        name: e.fullName || 'Employee',
        code: e.employeeId || '',
        sub: [e.employeeId, e.designation || e.department].filter(Boolean).join(' • '),
        branchId: e.branchId?._id || e.branchId || '',
      }));
    }
    if (!q) return list;
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.sub.toLowerCase().includes(q)
    );
  }, [personKind, clients, trainers, employees, personSearch]);

  const selectedPerson = useMemo(
    () => options.find((o) => String(o.id) === String(selectedId)) || null,
    [options, selectedId]
  );

  if (!open) return null;

  const handleProceedConfirm = (e) => {
    e.preventDefault();
    setError('');
    if (!selectedId) {
      setError('Please select a member, trainer, or employee.');
      return;
    }
    if (!branchId) {
      setError('Please select a branch.');
      return;
    }
    if (!dateTimeValue) {
      setError('Please enter attendance date and time.');
      return;
    }
    setConfirmStep(true);
  };

  const handleSave = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const eventDateObj = new Date(dateTimeValue);
      const dateStr = getDateInputStrInTz(eventDateObj, timeZone);
      const payload = {
        ...(personKind === 'CLIENT'
          ? { clientProfileId: selectedId }
          : personKind === 'TRAINER'
            ? { trainerProfileId: selectedId }
            : { employeeId: selectedId }),
        branchId,
        date: dateStr,
        checkInTime: eventDateObj.toISOString(),
        eventType,
        method: 'MANUAL',
        notes: notes.trim(),
        clientRequestId: requestId,
      };
      const res = await adminService.recordAttendance(payload);
      onSuccess(res.message || 'Attendance recorded successfully.');
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to record attendance.');
      setConfirmStep(false);
    } finally {
      setBusy(false);
    }
  };

  const selectedBranchName = branches.find((b) => String(b._id) === String(branchId))?.city || 'Selected Branch';

  return (
    <ModalBackdrop
      title="Record Attendance"
      subtitle="Manually log a member, trainer, or employee check-in or check-out."
      onClose={onClose}
    >
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[13px]">
          {error}
        </div>
      )}

      {!confirmStep ? (
        <form onSubmit={handleProceedConfirm} className="space-y-4">
          {/* Person Type */}
          <div>
            <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Person Type</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'CLIENT', label: 'Member' },
                { key: 'TRAINER', label: 'Trainer' },
                { key: 'EMPLOYEE', label: 'Employee' },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => {
                    setPersonKind(t.key);
                    setSelectedId('');
                    setPersonSearch('');
                  }}
                  className={`py-2 px-3 rounded-lg text-[13px] font-medium border transition-colors cursor-pointer ${
                    personKind === t.key
                      ? 'bg-[#D62E1F] text-white border-[#D62E1F]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search & Select */}
          <div className="space-y-2">
            <label className="block text-[13px] font-medium text-slate-700">
              Select {personKind === 'CLIENT' ? 'Member' : personKind === 'TRAINER' ? 'Trainer' : 'Employee'}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={personSearch}
                onChange={(e) => setPersonSearch(e.target.value)}
                placeholder="Search by name, ID, or phone..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
              />
            </div>
            <select
              required
              value={selectedId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedId(val);
                const found = options.find((o) => String(o.id) === String(val));
                if (found?.branchId) setBranchId(found.branchId);
              }}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
            >
              <option value="">
                {peopleLoading ? 'Loading...' : `-- Choose (${options.length} available) --`}
              </option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} {o.sub ? `(${o.sub})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-medium text-slate-700 mb-1">Branch</label>
              <select
                required
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
              >
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.city || b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-700 mb-1">Attendance Event</label>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
              >
                <option value="CHECK_IN">Check-in</option>
                <option value="CHECK_OUT">Check-out</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-slate-700 mb-1">Date &amp; Time</label>
            <input
              type="datetime-local"
              required
              value={dateTimeValue}
              onChange={(e) => setDateTimeValue(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-slate-700 mb-1">Reason / Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Forgot biometric card / front desk check-in"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[14px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold cursor-pointer"
            >
              Review &amp; Confirm
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5 text-[14px]">
            <div className="text-[13px] font-semibold text-slate-900">Confirm Manual Attendance</div>
            <div className="flex justify-between">
              <span className="text-slate-500">Person</span>
              <span className="font-semibold text-slate-900">{selectedPerson?.name || 'Selected'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Branch</span>
              <span className="font-medium text-slate-900">{selectedBranchName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Event</span>
              <span className="font-semibold text-slate-900">
                {eventType === 'CHECK_OUT' ? 'Check-out' : 'Check-in'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Attendance Time</span>
              <span className="font-medium text-slate-900">
                {formatAttendanceDateTime(new Date(dateTimeValue), { timeZone })}
              </span>
            </div>
            {notes.trim() && (
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Notes</span>
                <span className="text-slate-800 text-right">{notes.trim()}</span>
              </div>
            )}
            <div className="pt-2 border-t border-slate-200 text-[12px] text-slate-500">
              This will be recorded as Manually Recorded with your administrator account.
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmStep(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[14px] font-medium cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {busy ? 'Recording...' : 'Confirm & Save'}
            </button>
          </div>
        </div>
      )}
    </ModalBackdrop>
  );
}

export function CorrectAttendanceModal({
  open,
  record,
  timeZone = 'Asia/Kolkata',
  onClose,
  onSuccess,
}) {
  const [eventType, setEventType] = useState('CHECK_IN');
  const [checkInTime, setCheckInTime] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !record) return;
    setEventType(record.eventType || 'CHECK_IN');
    setCheckInTime(toLocalDateTimeInput(record.eventTime || record.checkInTime, timeZone));
    setReason('');
    setConfirmed(false);
    setError('');
  }, [open, record, timeZone]);

  if (!open || !record) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!reason.trim()) {
      setError('A correction reason is required for the audit trail.');
      return;
    }
    if (!confirmed) {
      setError('Please confirm that you want to apply this correction.');
      return;
    }
    setBusy(true);
    try {
      await adminService.correctAttendance(record._id, {
        eventType,
        checkInTime: new Date(checkInTime).toISOString(),
        reason: reason.trim(),
      });
      onSuccess('Attendance record corrected with audit trail preserved.');
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to update attendance record.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalBackdrop
      title="Correct Attendance Record"
      subtitle="Original event data is preserved in the audit trail."
      onClose={onClose}
    >
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[13px]">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Existing Value */}
        <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 text-[13px] space-y-1">
          <div className="font-medium text-slate-700">Current Recorded Value</div>
          <div className="text-slate-900 font-semibold">
            {record.personName || 'Unmapped'} — {record.eventType === 'CHECK_OUT' ? 'Check-out' : 'Check-in'} at{' '}
            {formatAttendanceDateTime(record.eventTime || record.checkInTime, { timeZone })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[13px] font-medium text-slate-700 mb-1">Proposed Event Direction</label>
            <select
              value={eventType}
              onChange={(e) => setEventType(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
            >
              <option value="CHECK_IN">Check-in</option>
              <option value="CHECK_OUT">Check-out</option>
            </select>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-slate-700 mb-1">Proposed Attendance Time</label>
            <input
              type="datetime-local"
              required
              value={checkInTime}
              onChange={(e) => setCheckInTime(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
            />
          </div>
        </div>

        <div>
          <label className="block text-[13px] font-medium text-slate-700 mb-1">Reason for Correction *</label>
          <input
            type="text"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Member scanned exit terminal on entry"
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
          />
        </div>

        <label className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-200 bg-amber-50/70 text-[13px] text-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 rounded border-slate-300 text-[#D62E1F] focus:ring-[#D62E1F]"
          />
          <span>
            I confirm this correction. The original event timestamp and direction will remain preserved in the audit history.
          </span>
        </label>

        <div className="pt-2 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[14px] font-medium cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Save Correction'}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
}

export function ReconcileUnmappedModal({
  open,
  record,
  timeZone = 'Asia/Kolkata',
  onClose,
  onSuccess,
}) {
  const [targetType, setTargetType] = useState('CLIENT');
  const [search, setSearch] = useState('');
  const [targetId, setTargetId] = useState('');
  const [loadingPeople, setLoadingPeople] = useState(false);
  const [clients, setClients] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !record) return;
    setTargetType('CLIENT');
    setSearch('');
    setTargetId('');
    setError('');
    let cancelled = false;
    const branchId = record.branchId?._id || record.branchId || '';
    const load = async () => {
      setLoadingPeople(true);
      try {
        const [cRes, tRes, eRes] = await Promise.all([
          adminService.getClients({ limit: 200, ...(branchId ? { branchId } : {}) }).catch(() => ({ clients: [] })),
          adminService.getTrainers({ limit: 200 }).catch(() => ({ trainers: [] })),
          employeeService.listEmployees({ limit: 200, ...(branchId ? { branchId } : {}) }).catch(() => ({ employees: [] })),
        ]);
        if (cancelled) return;
        setClients(cRes.clients || []);
        setTrainers(tRes.trainers || []);
        setEmployees(eRes.employees || []);
      } finally {
        if (!cancelled) setLoadingPeople(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [open, record]);

  const options = useMemo(() => {
    const q = search.trim().toLowerCase();
    const recordBranchId = String(record?.branchId?._id || record?.branchId || '');
    let list = [];
    if (targetType === 'CLIENT') {
      list = clients.map((c) => ({
        id: c.clientProfileId || c.id || c._id,
        name: c.name || 'Member',
        sub: [c.clientId, c.phone].filter(Boolean).join(' • '),
        branchId: String(c.branchId?._id || c.branchId || ''),
      }));
    } else if (targetType === 'TRAINER') {
      list = trainers.map((t) => ({
        id: t.trainerProfileId || t._id,
        name: t.name || t.userId?.name || 'Trainer',
        sub: [t.specialization, t.phone || t.contactPhone].filter(Boolean).join(' • '),
        branchId: String(t.branchId?._id || t.branchId || ''),
      }));
    } else {
      list = employees.map((e) => ({
        id: e._id,
        name: e.fullName || 'Employee',
        sub: [e.employeeId, e.designation || e.department].filter(Boolean).join(' • '),
        branchId: String(e.branchId?._id || e.branchId || ''),
      }));
    }
    if (recordBranchId) {
      list = list.filter((i) => !i.branchId || i.branchId === recordBranchId);
    }
    if (!q) return list;
    return list.filter((i) => i.name.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q));
  }, [targetType, clients, trainers, employees, search, record]);

  if (!open || !record) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!targetId) {
      setError('Please select a member, trainer, or employee profile to map.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await adminService.reconcileAttendance(record._id, {
        targetType,
        targetId,
      });
      onSuccess(res.message || 'Unmapped biometric event reconciled successfully.');
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to reconcile unmapped event.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalBackdrop
      title="Map Unmapped Biometric Event"
      subtitle="Link this device user ID to an existing profile in the same branch."
      onClose={onClose}
    >
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[13px]">
          {error}
        </div>
      )}

      <div className="mb-4 p-3.5 rounded-lg border border-slate-200 bg-slate-50 text-[13px] space-y-1">
        <div className="flex justify-between">
          <span className="text-slate-500">Device User ID</span>
          <span className="font-semibold text-slate-900">{record.biometricUserId || '—'}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Device</span>
          <span className="font-medium text-slate-900">{record.deviceName || record.deviceId?.deviceName || '—'}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Branch</span>
          <span className="font-medium text-slate-900">{record.branchName || record.branchId?.city || '—'}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Event Time</span>
          <span className="font-medium text-slate-900">
            {formatAttendanceDateTime(record.eventTime || record.checkInTime, { timeZone })}
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Profile Type</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { key: 'CLIENT', label: 'Member' },
              { key: 'TRAINER', label: 'Trainer' },
              { key: 'EMPLOYEE', label: 'Employee' },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setTargetType(t.key);
                  setTargetId('');
                }}
                className={`py-2 px-3 rounded-lg text-[13px] font-medium border cursor-pointer ${
                  targetType === t.key
                    ? 'bg-[#D62E1F] text-white border-[#D62E1F]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search existing profile..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
            />
          </div>
          <select
            required
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[14px] text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
          >
            <option value="">
              {loadingPeople ? 'Loading profiles...' : `-- Select profile (${options.length}) --`}
            </option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} {o.sub ? `(${o.sub})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2 text-[12px] text-slate-600">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            No new profile will be created. This maps Biometric ID {record.biometricUserId || '—'} on this device to the selected existing profile and logs an audit entry.
          </span>
        </div>

        <div className="pt-2 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[14px] font-medium cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50"
          >
            <Link2 className="w-4 h-4" />
            {busy ? 'Mapping...' : 'Map & Reconcile'}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
}
