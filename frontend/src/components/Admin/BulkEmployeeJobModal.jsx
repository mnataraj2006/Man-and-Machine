import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import employeeService from '../../services/employeeService.js';

const ACTION_LABELS = {
  SUSPEND: 'Suspend Employees',
  REACTIVATE: 'Reactivate Employees',
  DELETE: 'Delete Employees',
  RESTORE: 'Restore Employees',
  PERMANENT_DELETE: 'Permanently Delete Employees',
};

export default function BulkEmployeeJobModal({
  isOpen,
  action, // 'SUSPEND' | 'REACTIVATE' | 'DELETE' | 'RESTORE' | 'PERMANENT_DELETE'
  selectedCount,
  selectedIds,
  selectAllMatching,
  filters,
  onClose,
  onCompleted,
}) {
  const [stage, setStage] = useState('confirm'); // confirm | running | done
  const [reason, setReason] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [jobId, setJobId] = useState('');
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStage('confirm');
    setReason('');
    setEffectiveDate(new Date().toISOString().slice(0, 10));
    setJobId('');
    setJob(null);
    setError('');
    setSubmitting(false);
  }, [isOpen, action]);

  useEffect(() => {
    if (stage !== 'running' || !jobId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await employeeService.getBulkJobStatus(jobId);
        if (cancelled) return;
        setJob(res.job);
        if (res.job?.status === 'COMPLETED' || res.job?.status === 'FAILED') {
          setStage('done');
          onCompleted?.(res.job);
        }
      } catch {
        // Keep polling on transient error
      }
    };
    poll();
    const timer = setInterval(poll, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [stage, jobId, onCompleted]);

  if (!isOpen || !action) return null;

  const reasonRequired = action === 'SUSPEND';

  const handleStart = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (reasonRequired && !reason.trim()) {
      setError('Please enter a suspension reason.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await employeeService.startBulkLifecycleJob({
        action,
        employeeIds: selectedIds,
        selectAllMatching,
        filters,
        payload: { reason: reason.trim(), effectiveDate },
      });
      setJobId(res.job.jobId);
      setJob({
        totalCount: res.job.totalCount,
        processedCount: 0,
        successCount: 0,
        failedCount: 0,
        status: res.job.status,
      });
      setStage('running');
    } catch (err) {
      setError(err.message || 'Unable to start bulk operation.');
    } finally {
      setSubmitting(false);
    }
  };

  const total = job?.totalCount || selectedCount || 0;
  const processed = job?.processedCount || 0;
  const pct = total > 0 ? Math.round((processed / total) * 100) : 0;
  const failures = (job?.results || []).filter((r) => !r.success);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-lg overflow-hidden">
        <div className="px-5 py-4 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] flex items-center justify-between">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {ACTION_LABELS[action] || 'Bulk Employee Operation'}
          </h3>
          {stage !== 'running' && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {stage === 'confirm' && (
          <form onSubmit={handleStart} className="p-5 space-y-4">
            <p className="text-xs text-[var(--text-secondary)]">
              You are about to apply <strong>{ACTION_LABELS[action]}</strong> to{' '}
              <strong>{selectedCount}</strong> selected employee(s).
              {action === 'PERMANENT_DELETE' &&
                ' Employees with historical attendance, training bookings, or linked user accounts will be skipped and protected.'}
            </p>

            {error && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-[var(--danger)]">
                {error}
              </div>
            )}

            {action !== 'PERMANENT_DELETE' && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Reason {reasonRequired ? '*' : '(optional)'}
                </label>
                <input
                  type="text"
                  required={reasonRequired}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Enter reason for audit log..."
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Starting...' : `Confirm (${selectedCount})`}
              </button>
            </div>
          </form>
        )}

        {stage === 'running' && (
          <div className="p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-sm font-medium text-[var(--text-primary)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
              <span>Processing {processed} of {total} employees ({pct}%)</span>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--bg-muted)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent-solid)] transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Succeeded: {job?.successCount || 0}</span>
              <span>Failed / Skipped: {job?.failedCount || 0}</span>
              <span>Remaining: {Math.max(0, total - processed)}</span>
            </div>
          </div>
        )}

        {stage === 'done' && (
          <div className="p-5 space-y-4">
            <div className="flex items-start gap-2.5 text-sm">
              {job?.failedCount > 0 ? (
                <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
              )}
              <div>
                <div className="font-semibold text-[var(--text-primary)]">
                  {job?.status === 'FAILED'
                    ? 'Bulk operation failed'
                    : `Completed: ${job?.successCount || 0} succeeded, ${job?.failedCount || 0} failed`}
                </div>
                {job?.error && <div className="text-xs text-[var(--danger)] mt-0.5">{job.error}</div>}
              </div>
            </div>

            {failures.length > 0 && (
              <div className="max-h-44 overflow-y-auto rounded-lg border border-[var(--border-primary)] divide-y divide-[var(--border-secondary)] text-xs">
                {failures.map((f, idx) => (
                  <div key={`${f.employeeObjectId}-${idx}`} className="p-2.5">
                    <span className="font-medium text-[var(--text-primary)]">{f.fullName}</span>{' '}
                    <span className="font-mono text-[var(--text-muted)]">({f.employeeId})</span>
                    <div className="text-[var(--danger)] mt-0.5">{f.message}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
