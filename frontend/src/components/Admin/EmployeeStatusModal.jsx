import React, { useState, useEffect } from 'react';
import { X, AlertTriangle, CheckCircle2, ShieldAlert, PauseCircle, Ban, Trash2, RotateCcw } from 'lucide-react';
import employeeService from '../../services/employeeService.js';

const ACTION_META = {
  suspend: {
    title: 'Suspend Employee',
    confirmLabel: 'Confirm Suspension',
    icon: PauseCircle,
    tone: 'text-amber-400',
    btnCls: 'bg-amber-600 hover:bg-amber-700',
    notice:
      'Suspends employment, restricts biometric device access where supported, and pauses portal login while preserving biometric PIN, templates, and attendance history.',
  },
  reactivate: {
    title: 'Reactivate Employee',
    confirmLabel: 'Confirm Reactivation',
    icon: CheckCircle2,
    tone: 'text-emerald-400',
    btnCls: 'bg-emerald-600 hover:bg-emerald-700',
    notice:
      'Restores active employment status, re-enables eligible portal access, and queues biometric access restoration with the existing PIN and templates.',
  },
  terminate: {
    title: 'Terminate Employment',
    confirmLabel: 'Confirm Termination',
    icon: Ban,
    tone: 'text-red-400',
    btnCls: 'bg-[#D62E1F] hover:bg-[#BD2417]',
    notice:
      'Marks employment as terminated, revokes biometric and portal access, and preserves historical attendance, salary, and employment records.',
  },
  delete: {
    title: 'Move to Deleted Employees',
    confirmLabel: 'Delete Employee',
    icon: Trash2,
    tone: 'text-red-400',
    btnCls: 'bg-[#D62E1F] hover:bg-[#BD2417]',
    notice:
      'Moves this employee to Deleted Employees, revokes biometric and portal access, and preserves recoverable records.',
  },
  restore: {
    title: 'Restore Employee',
    confirmLabel: 'Restore Employee',
    icon: RotateCcw,
    tone: 'text-sky-400',
    btnCls: 'bg-sky-600 hover:bg-sky-700',
    notice:
      'Restores this employee to their previous employment status without granting unexpected permissions.',
  },
  'permanent-delete': {
    title: 'Permanently Delete Employee',
    confirmLabel: 'Permanently Delete',
    icon: Trash2,
    tone: 'text-red-400',
    btnCls: 'bg-red-700 hover:bg-red-800',
    notice:
      'Permanently removes this employee record. Records with historical attendance, training bookings, or linked user accounts are protected and cannot be permanently deleted.',
  },
  deactivate: {
    title: 'Deactivate Employee',
    confirmLabel: 'Confirm Deactivation',
    icon: ShieldAlert,
    tone: 'text-amber-400',
    btnCls: 'bg-amber-600 hover:bg-amber-700',
    notice: 'Marks employee inactive and preserves biometric mapping and attendance history.',
  },
};

export default function EmployeeStatusModal({
  isOpen,
  employee = null,
  action = 'suspend',
  onClose,
  onSuccess,
}) {
  const [reason, setReason] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const today = new Date().toISOString().slice(0, 10);
    setReason('');
    setEffectiveDate(today);
    setEndDate('');
    setNotes('');
    setError('');
  }, [isOpen, employee, action]);

  if (!isOpen || !employee) return null;

  const meta = ACTION_META[action] || ACTION_META.suspend;
  const Icon = meta.icon;
  const reasonRequired = action === 'suspend' || action === 'terminate';

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (reasonRequired && !reason.trim()) {
      setError('Please provide a reason.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let res;
      if (action === 'suspend') {
        res = await employeeService.suspendEmployee(employee._id, {
          reason: reason.trim(),
          effectiveDate,
          endDate: endDate || null,
          notes: notes.trim(),
        });
      } else if (action === 'terminate') {
        res = await employeeService.terminateEmployee(employee._id, {
          terminationDate: effectiveDate,
          reason: reason.trim(),
          notes: notes.trim(),
        });
      } else if (action === 'reactivate') {
        res = await employeeService.reactivateEmployee(employee._id, { reason: reason.trim() });
      } else if (action === 'delete') {
        res = await employeeService.softDeleteEmployee(employee._id, { reason: reason.trim() });
      } else if (action === 'restore') {
        res = await employeeService.restoreEmployee(employee._id, { reason: reason.trim() });
      } else if (action === 'permanent-delete') {
        res = await employeeService.permanentDeleteEmployee(employee._id);
      } else {
        res = await employeeService.deactivateEmployee(employee._id, { reason: reason.trim(), exitDate: effectiveDate });
      }

      const bioNote = res?.biometricOutcome?.note ? ` (${res.biometricOutcome.note})` : '';
      onSuccess?.(res.employee || employee, `${res.message || 'Action completed.'}${bioNote}`);
      onClose?.();
    } catch (err) {
      setError(err.message || `Failed to ${action} employee.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-lg overflow-hidden">
        <div className="px-5 py-4 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Icon className={`w-5 h-5 ${meta.tone}`} />
            <h3 className="text-base font-semibold text-[var(--text-primary)]">{meta.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">
              {employee.fullName} <span className="font-mono text-[var(--accent-primary)]">({employee.employeeId})</span>
            </div>
            <div className="text-[var(--text-muted)]">
              {employee.designation} · {employee.department}
              {action === 'restore' && employee.previousEmploymentStatus
                ? ` · Previous status: ${employee.previousEmploymentStatus}`
                : ''}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-[var(--text-secondary)] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <span>{meta.notice}</span>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-[var(--danger)]">
              {error}
            </div>
          )}

          {action === 'suspend' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Effective date</label>
                <input
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">End date (optional)</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>
          )}

          {(action === 'terminate' || action === 'deactivate') && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {action === 'terminate' ? 'Termination date' : 'Exit date'}
              </label>
              <input
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
          )}

          {action !== 'permanent-delete' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Reason {reasonRequired ? '*' : '(optional)'}
              </label>
              <input
                type="text"
                required={reasonRequired}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  action === 'suspend'
                    ? 'e.g., Policy review or temporary leave'
                    : action === 'terminate'
                    ? 'e.g., Resignation or end of contract'
                    : 'Optional note...'
                }
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
          )}

          {(action === 'suspend' || action === 'terminate') && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Administrative notes (optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Additional context for audit history..."
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className={`px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${meta.btnCls}`}
            >
              {busy ? 'Processing...' : meta.confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
