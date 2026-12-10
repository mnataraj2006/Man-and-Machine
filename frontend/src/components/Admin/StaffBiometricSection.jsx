import React, { useState, useEffect, useCallback } from 'react';
import { Fingerprint, RefreshCw, XCircle, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import biometricService from '../../services/biometricService.js';

const ACTIVE_ENROLLMENT_STATUSES = [
  'DEVICE_USER_SYNCING',
  'DEVICE_USER_READY',
  'FACE_ENROLLMENT_PENDING',
  'REMOTE_ENROLLMENT_PENDING',
  'AWAITING_PHYSICAL_ENROLLMENT',
  'DEVICE_ENROLLMENT_IN_PROGRESS',
];

const formatDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function StaffBiometricSection({
  subjectType,
  subjectId,
  branchId,
  devices = [],
  onUpdated,
}) {
  const [statusData, setStatusData] = useState(null);
  const [branchDevices, setBranchDevices] = useState(devices);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadStatus = useCallback(async () => {
    if (!subjectType || !subjectId) return;
    try {
      const res = await biometricService.getStaffBiometricStatus(subjectType, subjectId);
      setStatusData(res);
      if (res?.enrollment?.assignedDeviceId?._id) {
        setSelectedDeviceId((prev) => prev || res.enrollment.assignedDeviceId._id);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to load biometric status.' });
    } finally {
      setLoading(false);
    }
  }, [subjectType, subjectId]);

  useEffect(() => {
    setLoading(true);
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (devices && devices.length > 0) {
      setBranchDevices(devices);
      setSelectedDeviceId((prev) => prev || devices[0]?._id || '');
      return;
    }
    if (!branchId) return;
    biometricService
      .getDevices({ branchId })
      .then((res) => {
        const list = (res?.devices || []).filter((d) => d.isActive && d.status !== 'DISABLED');
        setBranchDevices(list);
        if (list.length > 0) {
          setSelectedDeviceId((prev) => prev || list[0]._id);
        }
      })
      .catch(() => {});
  }, [branchId, devices]);

  const enrollment = statusData?.enrollment || null;
  const enrStatus = enrollment?.status || 'NOT_STARTED';
  const subjectStatus = statusData?.subjectStatus || 'NOT_LINKED';

  const isInProgress =
    ACTIVE_ENROLLMENT_STATUSES.includes(enrStatus) ||
    subjectStatus === 'PENDING_VERIFICATION';
  const isEnrolled = !isInProgress && (enrStatus === 'ENROLLED' || subjectStatus === 'VERIFIED');
  const isFailed = !isInProgress && !isEnrolled && (enrStatus === 'FAILED' || subjectStatus === 'ERROR');

  // Light polling while enrollment is in progress so Admin sees X2008 confirmation automatically
  useEffect(() => {
    if (!isInProgress) return undefined;
    const timer = setInterval(() => {
      loadStatus();
    }, 8000);
    return () => clearInterval(timer);
  }, [isInProgress, loadStatus]);

  const handleStart = async (reEnroll = false) => {
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await biometricService.startStaffEnrollment({
        subjectType,
        subjectId,
        deviceId: selectedDeviceId || undefined,
        reEnroll,
      });
      setFeedback({
        type: 'success',
        text: res.message || 'Biometric enrollment started. Complete capture at the assigned biometric terminal.',
      });
      await loadStatus();
      if (onUpdated) onUpdated(res);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to start biometric enrollment.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await biometricService.cancelStaffEnrollment({
        enrollmentId: enrollment?._id,
        subjectType,
        subjectId,
      });
      setFeedback({ type: 'success', text: res.message || 'Biometric enrollment cancelled.' });
      await loadStatus();
      if (onUpdated) onUpdated(res);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to cancel biometric enrollment.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-4 sm:p-5 space-y-3.5">
      <div className="flex items-center justify-between gap-2 border-b border-[#1E1E24] pb-2.5">
        <div className="flex items-center gap-2">
          <Fingerprint className="w-4 h-4 text-[#F24B3D]" />
          <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#F5F5F7]">
            Biometric Status
          </h3>
        </div>
        <button
          type="button"
          onClick={loadStatus}
          disabled={loading || submitting}
          title="Refresh biometric status"
          className="p-1.5 rounded-lg bg-[#1E1E24] hover:bg-[#2A2A2A] text-[#9CA0A8] border border-[#2A2A32] cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {loading && !statusData ? (
        <p className="text-xs text-[#9CA0A8]">Loading biometric status...</p>
      ) : (
        <>
          {isEnrolled && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold uppercase text-[11px]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Enrolled
                </span>
                {statusData?.biometricUserId && (
                  <span className="font-mono text-[#9CA0A8]">PIN: {statusData.biometricUserId}</span>
                )}
              </div>
              <div className="text-[#9CA0A8] space-y-1">
                <p>
                  Enrolled on:{' '}
                  <span className="text-[#F5F5F7] font-mono">
                    {formatDateTime(statusData?.enrolledAt)}
                  </span>
                </p>
                {enrollment?.assignedDeviceId?.deviceName && (
                  <p>
                    Device:{' '}
                    <span className="text-[#F5F5F7]">
                      {enrollment.assignedDeviceId.deviceName}
                    </span>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleStart(true)}
                disabled={submitting}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#1E1E24] hover:bg-[#2C2C2C] text-xs font-bold text-[#F5F5F7] border border-[#353535] cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Starting...' : 'Re-enroll'}
              </button>
            </div>
          )}

          {isInProgress && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold uppercase text-[11px]">
                  <Clock className="w-3.5 h-3.5" />
                  Enrollment in progress...
                </span>
                {statusData?.biometricUserId && (
                  <span className="font-mono font-bold text-[#F5F5F7]">
                    PIN: {statusData.biometricUserId}
                  </span>
                )}
              </div>
              <p className="text-[#9CA0A8] leading-relaxed">
                Complete face/fingerprint capture on{' '}
                <span className="text-[#F5F5F7] font-semibold">
                  {enrollment?.assignedDeviceId?.deviceName || 'the branch X2008 terminal'}
                </span>{' '}
                using PIN <span className="font-mono text-[#F5F5F7]">{statusData?.biometricUserId}</span>.
                Status will update to Enrolled automatically once the machine confirms.
              </p>
              <button
                type="button"
                onClick={handleCancel}
                disabled={submitting}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-xs font-bold text-red-300 border border-red-500/30 cursor-pointer disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>{submitting ? 'Cancelling...' : 'Cancel'}</span>
              </button>
            </div>
          )}

          {isFailed && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/15 text-red-300 border border-red-500/30 font-bold uppercase text-[11px]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Enrollment Failed
                </span>
              </div>
              {statusData?.failureReason && (
                <p className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-[11px]">
                  {statusData.failureReason}
                </p>
              )}
              {branchDevices.length > 1 && (
                <select
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                >
                  {branchDevices.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.deviceName} ({d.model || 'X2008'})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => handleStart(false)}
                disabled={submitting || branchDevices.length === 0}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#D62E1F] hover:bg-[#D43223] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Retrying...' : 'Retry Enrollment'}
              </button>
            </div>
          )}

          {!isEnrolled && !isInProgress && !isFailed && (
            <div className="space-y-3 text-xs">
              <div>
                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#1E1E24] text-[#9CA0A8] border border-[#353535] font-bold uppercase text-[11px]">
                  Not Enrolled
                </span>
              </div>
              {branchDevices.length > 1 && (
                <select
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3 py-2 text-xs text-[#F5F5F7]"
                >
                  {branchDevices.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.deviceName} ({d.model || 'X2008'})
                    </option>
                  ))}
                </select>
              )}
              {branchDevices.length === 0 && (
                <p className="text-[11px] text-amber-300">
                  No active biometric device found for this branch.
                </p>
              )}
              <button
                type="button"
                onClick={() => handleStart(false)}
                disabled={submitting || branchDevices.length === 0}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#D62E1F] hover:bg-[#D43223] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Starting...' : 'Start Biometric Enrollment'}
              </button>
            </div>
          )}

          {feedback && (
            <p
              className={`text-[11px] p-2.5 rounded-xl border ${
                feedback.type === 'error'
                  ? 'bg-red-500/10 border-red-500/30 text-red-300'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              }`}
            >
              {feedback.text}
            </p>
          )}
        </>
      )}
    </div>
  );
}
