import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, RotateCw, X } from 'lucide-react';
import adminService from '../../services/adminService';

export const ACTIVE_BULK_DELETE_STORAGE_KEY = 'mm_active_bulk_delete_job';

export default function BulkDeletionProgressModal({
  job: initialJob,
  onClose,
  onComplete,
  onJobUpdate,
}) {
  const [job, setJob] = useState(initialJob);
  const [pollWarning, setPollWarning] = useState('');
  const [retrying, setRetrying] = useState(false);
  const completedHandledRef = useRef(null);

  useEffect(() => {
    setJob(initialJob);
    setPollWarning('');
  }, [initialJob]);

  const jobId = job?.jobId;
  const status = job?.status;
  const isRunning = status === 'QUEUED' || status === 'RUNNING';

  useEffect(() => {
    if (!jobId) return;
    if (isRunning) {
      try {
        sessionStorage.setItem(
          ACTIVE_BULK_DELETE_STORAGE_KEY,
          JSON.stringify({ jobId, operation: job.operation })
        );
      } catch {
        // ignore storage errors
      }
    } else {
      try {
        sessionStorage.removeItem(ACTIVE_BULK_DELETE_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
  }, [jobId, isRunning, job?.operation]);

  useEffect(() => {
    if (!jobId || !isRunning) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await adminService.getBulkDeletionJobStatus(jobId);
        if (cancelled || !res?.job) return;
        setPollWarning('');
        setJob(res.job);
        if (onJobUpdate) onJobUpdate(res.job);

        const nextStatus = res.job.status;
        if (
          !['QUEUED', 'RUNNING'].includes(nextStatus) &&
          completedHandledRef.current !== jobId
        ) {
          completedHandledRef.current = jobId;
          adminService.invalidateMemberCaches();
          if (onComplete) await onComplete(res.job);
        }
      } catch {
        if (!cancelled) {
          setPollWarning(
            'Temporary connection interruption while checking status. Reconnecting to background job…'
          );
        }
      }
    };

    const timer = setInterval(poll, 1200);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [jobId, isRunning, onComplete, onJobUpdate]);

  if (!job) return null;

  const isPermanent = job.operation === 'PERMANENT_DELETE';
  const total = Number(job.total || 0);
  const processed = Number(job.processed || 0);
  const succeeded = Number(job.succeeded || 0);
  const skipped = Number(job.skipped || 0);
  const failed = Number(job.failed || 0);
  const pct = Number(job.percentage ?? (total > 0 ? Math.round((processed / total) * 100) : 0));

  const title = isRunning
    ? isPermanent
      ? 'Permanently deleting members…'
      : 'Deleting members…'
    : status === 'COMPLETED'
      ? isPermanent
        ? 'Permanent deletion completed'
        : 'Deletion completed'
      : status === 'PARTIAL_FAILURE'
        ? 'Deletion completed with partial failures'
        : 'Deletion failed';

  const summaryMessage = (() => {
    if (isRunning) {
      return `${processed} of ${total} records processed (${pct}%)`;
    }
    if (status === 'COMPLETED' && failed === 0) {
      if (skipped > 0 && succeeded === 0) {
        return `${skipped} record(s) skipped (already deleted or pending biometric cleanup).`;
      }
      return `All ${succeeded} record${succeeded === 1 ? '' : 's'} deleted successfully.${
        skipped > 0 ? ` (${skipped} skipped)` : ''
      }`;
    }
    if (status === 'PARTIAL_FAILURE' || (succeeded > 0 && failed > 0)) {
      return `${succeeded} record${succeeded === 1 ? '' : 's'} deleted, ${failed} failed.`;
    }
    return `Deletion failed: ${job.errorMessage || job.failedRecords?.[0]?.reason || 'One or more records could not be deleted.'}`;
  })();

  const eligibleFailed = (job.failedRecords || []).filter((r) => r.retryEligible !== false);

  const handleRetryFailed = async () => {
    if (retrying || eligibleFailed.length === 0) return;
    setRetrying(true);
    try {
      const res = await adminService.retryBulkDeletionJob(job.jobId);
      if (res?.job) {
        completedHandledRef.current = null;
        setJob(res.job);
      }
    } catch (err) {
      setPollWarning(err.message || 'Could not start retry job.');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-xl shadow-2xl w-full max-w-lg p-5 space-y-4 text-[#F5F5F7]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {isRunning ? (
              <Loader2 className="w-5 h-5 text-[#F03B2E] animate-spin shrink-0" />
            ) : status === 'COMPLETED' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />
            )}
            <div>
              <h3 className="text-base font-semibold">{title}</h3>
              <p className="text-xs text-[#9CA0A8] mt-0.5">{summaryMessage}</p>
            </div>
          </div>
          {!isRunning && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-[#9CA0A8] hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-[#9CA0A8]">
            <span>Status: {status}</span>
            <span className="font-mono">{pct}%</span>
          </div>
          <div className="w-full h-2.5 bg-[#111114] rounded-full overflow-hidden border border-[#2A2A32]">
            <div
              className={`h-full transition-all duration-300 ${
                status === 'FAILED'
                  ? 'bg-red-500'
                  : status === 'COMPLETED'
                    ? 'bg-emerald-500'
                    : 'bg-[#F03B2E]'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {isRunning && (
          <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
            Please do not start another deletion operation while this is running.
          </div>
        )}

        {pollWarning && (
          <div className="px-3 py-2 rounded-lg bg-sky-500/10 border border-sky-500/25 text-xs text-sky-200 flex items-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{pollWarning}</span>
          </div>
        )}

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-2.5 rounded-lg bg-[#111114] border border-[#2A2A32]">
            <div className="text-[#9CA0A8]">Total selected</div>
            <div className="text-base font-semibold mt-0.5">{total}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#111114] border border-[#2A2A32]">
            <div className="text-[#9CA0A8]">Processed</div>
            <div className="text-base font-semibold mt-0.5">{processed}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
            <div className="text-emerald-300">Deleted</div>
            <div className="text-base font-semibold text-emerald-300 mt-0.5">{succeeded}</div>
          </div>
          <div
            className={`p-2.5 rounded-lg border ${
              failed > 0
                ? 'bg-red-500/10 border-red-500/30'
                : 'bg-[#111114] border-[#2A2A32]'
            }`}
          >
            <div className={failed > 0 ? 'text-red-300' : 'text-[#9CA0A8]'}>Failed</div>
            <div className={`text-base font-semibold mt-0.5 ${failed > 0 ? 'text-red-300' : ''}`}>
              {failed}
            </div>
          </div>
        </div>

        {/* Failed records list (if any) */}
        {Array.isArray(job.failedRecords) && job.failedRecords.length > 0 && (
          <div className="max-h-36 overflow-y-auto rounded-lg bg-[#111114] border border-[#2A2A32] p-2.5 space-y-1.5 text-xs">
            <div className="font-medium text-red-300">Failed / Skipped Details:</div>
            {job.failedRecords.slice(0, 20).map((fr, idx) => (
              <div key={idx} className="text-[#C2C5CC] flex justify-between gap-2">
                <span className="truncate">
                  {fr.name || 'Member'} {fr.clientId ? `(#${fr.clientId})` : ''}
                </span>
                <span className="text-red-300 shrink-0">{fr.reason}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2A2A32]">
          {!isRunning && eligibleFailed.length > 0 && (
            <button
              type="button"
              disabled={retrying}
              onClick={handleRetryFailed}
              className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
              <span>Retry Failed ({eligibleFailed.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2A2A32] text-xs font-medium text-[#F5F5F7] cursor-pointer"
          >
            {isRunning ? 'Continue in Background' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
}
