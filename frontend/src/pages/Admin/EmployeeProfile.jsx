import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ArrowLeft,
  Edit3,
  RotateCcw,
  Fingerprint,
  CalendarCheck,
  Building2,
  Briefcase,
  Phone,
  Mail,
  MapPin,
  Clock,
  AlertCircle,
  CheckCircle2,
  X,
  ShieldCheck,
  PauseCircle,
  Ban,
  Trash2,
  MoreVertical,
  RefreshCw,
} from 'lucide-react';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import TrainerAvatar, { resolveMediaUrl } from '../../components/UI/TrainerAvatar.jsx';
import EmployeeFormModal from '../../components/Admin/EmployeeFormModal.jsx';
import EmployeeStatusModal from '../../components/Admin/EmployeeStatusModal.jsx';
import StaffBiometricSection from '../../components/Admin/StaffBiometricSection.jsx';
import employeeService from '../../services/employeeService.js';
import biometricService from '../../services/biometricService.js';
import {
  fmtDate,
  fmtDateTime,
  humanizeEnum,
  humanizeEventTitle,
  sanitizeApiError,
  statusBadgeClass,
} from '../../components/Admin/MemberProfile/memberProfileUtils.js';

const BIOMETRIC_LABEL_MAP = {
  NOT_LINKED: { label: 'Not configured', status: 'UNKNOWN' },
  LINKED: { label: 'Device user registered', status: 'LINKED' },
  PENDING_VERIFICATION: { label: 'Awaiting enrollment', status: 'PENDING_VERIFICATION' },
  VERIFIED: { label: 'Enrolled & verified', status: 'VERIFIED' },
  ERROR: { label: 'Sync failed', status: 'FAILED' },
};

function StatusPill({ status, label }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${statusBadgeClass(
        status
      )}`}
    >
      {label || humanizeEnum(status, 'Unknown')}
    </span>
  );
}

function DetailRow({ label, value, mono = false, full = false, icon: Icon }) {
  return (
    <div className={full ? 'col-span-2 min-w-0' : 'min-w-0'}>
      <dt className="text-[11px] font-medium text-[var(--text-muted)] flex items-center gap-1">
        {Icon && <Icon className="w-3 h-3 shrink-0" />}
        <span>{label}</span>
      </dt>
      <dd
        className={`mt-0.5 text-xs font-medium text-[var(--text-primary)] break-words ${
          mono ? 'font-mono' : ''
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function EmployeeSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading employee profile">
      <div className="h-4 w-28 rounded bg-[var(--bg-card)] animate-pulse" />
      <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] overflow-hidden">
        <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-lg bg-[var(--bg-elevated)] animate-pulse shrink-0" />
            <div className="space-y-2">
              <div className="h-5 w-44 rounded bg-[var(--bg-elevated)] animate-pulse" />
              <div className="h-3.5 w-64 max-w-full rounded bg-[var(--bg-elevated)] animate-pulse" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-28 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
            <div className="h-8 w-20 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)] border-t border-[var(--border-secondary)]">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="p-3.5 space-y-2">
              <div className="h-3 w-20 rounded bg-[var(--bg-elevated)] animate-pulse" />
              <div className="h-5 w-16 rounded bg-[var(--bg-elevated)] animate-pulse" />
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-56 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
        ))}
      </div>
    </div>
  );
}

export default function EmployeeProfile({ employeeId, onNavigate }) {
  const { branches } = useAdmin();

  const [employee, setEmployee] = useState(null);
  const [summary, setSummary] = useState({ totalPunches: 0, thisMonthPunches: 0, lastCheckIn: null });
  const [attendance, setAttendance] = useState([]);
  const [biometricLogs, setBiometricLogs] = useState([]);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error', message: string }

  const [editOpen, setEditOpen] = useState(false);
  const [statusModal, setStatusModal] = useState({ open: false, action: 'deactivate' });
  const [verifyingBio, setVerifyingBio] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [attFilter, setAttFilter] = useState('ALL');

  const notify = (type, message) => {
    setFeedback({ type, message: String(message || '') });
  };

  const loadProfile = useCallback(async () => {
    if (!employeeId) return;
    setLoading((prev) => (employee ? prev : true));
    setError('');
    try {
      const res = await employeeService.getEmployee(employeeId);
      setEmployee(res.employee);
      setSummary(res.attendanceSummary || { totalPunches: 0, thisMonthPunches: 0, lastCheckIn: null });
      setAttendance(res.recentAttendance || []);
      setBiometricLogs(res.biometricLogs || []);

      const branchId = res.employee?.branchId?._id || res.employee?.branchId || '';
      const devRes = await biometricService.getDevices({ branchId }).catch(() => ({ devices: [] }));
      setDevices(devRes.devices || []);
    } catch (err) {
      setError(sanitizeApiError(err?.message, 'Failed to load employee profile.'));
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    const close = () => setMoreOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && moreOpen) setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  const goBack = () => {
    if (onNavigate) onNavigate('/admin/employees');
  };

  const handleVerifyEnrollment = async () => {
    if (!employee || verifyingBio) return;
    setVerifyingBio(true);
    setFeedback(null);
    try {
      const res = await biometricService.verifyEnrollmentStatus({
        subjectType: 'EMPLOYEE',
        subjectId: employee._id,
      });
      notify('success', res.message || 'Enrollment status verified.');
      await loadProfile();
    } catch (err) {
      notify('error', sanitizeApiError(err?.message, 'Failed to verify enrollment status.'));
    } finally {
      setVerifyingBio(false);
    }
  };

  const filteredAttendance = useMemo(() => {
    if (attFilter === 'ALL') return attendance;
    if (attFilter === 'CHECK_IN' || attFilter === 'CHECK_OUT') {
      return attendance.filter((r) => (r.eventType || 'CHECK_IN') === attFilter);
    }
    return attendance.filter((r) => String(r.attendanceStatus || '').toUpperCase() === attFilter);
  }, [attendance, attFilter]);

  if (loading && !employee) {
    return <EmployeeSkeleton />;
  }

  if (error && !employee) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={goBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Employees</span>
        </button>
        <div
          role="alert"
          className="p-4 rounded-lg bg-red-500/10 border border-red-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--danger)]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error || 'Employee not found.'}</span>
          </div>
          <button
            type="button"
            onClick={loadProfile}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] font-medium cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  if (!employee) return null;

  const isActive = employee.employmentStatus === 'ACTIVE';
  const bioInfo = BIOMETRIC_LABEL_MAP[employee.biometricEnrollmentStatus] || BIOMETRIC_LABEL_MAP.NOT_LINKED;
  const branchLabel = employee.branchId?.name || employee.branchId?.city || '—';
  const empTypeLabel = humanizeEnum(employee.employmentType || 'FULL_TIME', 'Full time');

  return (
    <div className="space-y-4 min-w-0">
      {/* Compact Breadcrumb */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={goBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Employees</span>
        </button>
      </div>

      {/* Inline Feedback Banner (safely renders object or string) */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'error'
              ? 'bg-red-500/10 border-red-500/30 text-[var(--danger)]'
              : 'bg-emerald-500/10 border-emerald-500/30 text-[var(--success)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">{feedback.message}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setFeedback(null)}
            className="cursor-pointer shrink-0 hover:opacity-80"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact HR Identity Header + Hairline-Divided Summary Strip */}
      <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          {/* Identity */}
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <TrainerAvatar
              src={resolveMediaUrl(employee.profilePhoto)}
              name={employee.fullName}
              size="lg"
              rounded="rounded-lg"
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight leading-tight truncate">
                  {employee.fullName}
                </h1>
                <StatusPill status={employee.employmentStatus} />
                <StatusPill status={bioInfo.status} label={bioInfo.label} />
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs text-[var(--text-muted)]">
                <span className="font-mono font-semibold text-[var(--text-primary)]">{employee.employeeId}</span>
                <span className="text-[var(--border-primary)]" aria-hidden="true">·</span>
                <span>{employee.designation || 'Staff'}</span>
                <span className="text-[var(--border-primary)]" aria-hidden="true">·</span>
                <span>{employee.department || 'General'}</span>
                <span className="text-[var(--border-primary)]" aria-hidden="true">·</span>
                <span>{branchLabel}</span>
                <span className="text-[var(--border-primary)]" aria-hidden="true">·</span>
                <span>{empTypeLabel}</span>
              </div>
            </div>
          </div>

          {/* Non-wrapping Action Toolbar */}
          <div className="flex items-center gap-2 shrink-0 flex-nowrap">
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              style={{
                backgroundColor: 'var(--accent-solid)',
                color: 'var(--accent-foreground, #FFFFFF)',
              }}
            >
              <Edit3 className="w-3.5 h-3.5 shrink-0" />
              <span>Edit Employee</span>
            </button>

            {isActive && (
              <button
                type="button"
                onClick={() => setStatusModal({ open: true, action: 'suspend' })}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-xs font-medium text-[var(--warning)] whitespace-nowrap cursor-pointer"
              >
                <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Suspend</span>
              </button>
            )}

            {['SUSPENDED', 'INACTIVE'].includes(employee.employmentStatus) && (
              <button
                type="button"
                onClick={() => setStatusModal({ open: true, action: 'reactivate' })}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-xs font-medium text-[var(--success)] whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Reactivate</span>
              </button>
            )}

            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                aria-label="More actions"
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((o) => !o)}
                className="inline-flex items-center justify-center p-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
              {moreOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-9 z-40 w-48 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] shadow-lg py-1 text-xs"
                >
                  {isActive && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false);
                        setStatusModal({ open: true, action: 'suspend' });
                      }}
                      className="sm:hidden w-full px-3 py-2 text-left text-[var(--warning)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                    >
                      <PauseCircle className="w-3.5 h-3.5" />
                      <span>Suspend Employee</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      handleVerifyEnrollment();
                    }}
                    className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
                  >
                    <Fingerprint className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>Verify Biometrics</span>
                  </button>
                  {employee.employmentStatus !== 'TERMINATED' && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false);
                        setStatusModal({ open: true, action: 'terminate' });
                      }}
                      className="w-full px-3 py-2 text-left text-[var(--danger)] hover:bg-red-500/10 flex items-center gap-2 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Terminate Employee</span>
                    </button>
                  )}
                  {!employee.isDeleted && (
                    <>
                      <div className="my-1 border-t border-[var(--border-secondary)]" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false);
                          setStatusModal({ open: true, action: 'delete' });
                        }}
                        className="w-full px-3 py-2 text-left text-[var(--danger)] hover:bg-red-500/10 flex items-center gap-2 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Employee</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Hairline-Divided 4-Column Quick Stats Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-secondary)] border-t border-[var(--border-secondary)] bg-[var(--bg-elevated)]/40">
          <div className="px-4 py-3 border-r lg:border-r-0 border-[var(--border-secondary)]">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              Total Punches
            </div>
            <div className="text-lg font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
              {summary.totalPunches ?? 0}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              This Month
            </div>
            <div className="text-lg font-semibold text-[var(--success)] tabular-nums mt-0.5">
              {summary.thisMonthPunches ?? 0}
            </div>
          </div>
          <div className="px-4 py-3 border-r lg:border-r-0 border-[var(--border-secondary)]">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              Last Check-In
            </div>
            <div className="text-xs font-semibold text-[var(--text-primary)] tabular-nums mt-1.5">
              {summary.lastCheckIn ? fmtDateTime(summary.lastCheckIn) : 'No punches yet'}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              Biometric PIN
            </div>
            <div className="text-lg font-semibold font-mono text-[var(--text-primary)] mt-0.5">
              {employee.biometricUserId || '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Balanced 3-Column Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* Personal Details */}
        <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Personal Details
            </h2>
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              Edit
            </button>
          </div>
          <dl className="p-4 grid grid-cols-2 gap-x-4 gap-y-3">
            <DetailRow label="Phone" value={employee.phone || 'Not provided'} mono icon={Phone} full />
            <DetailRow label="Email" value={employee.email || '—'} icon={Mail} full />
            <DetailRow label="Address" value={employee.address || '—'} icon={MapPin} full />
            <DetailRow label="Gender" value={humanizeEnum(employee.gender, '—')} />
            <DetailRow label="Date of birth" value={fmtDate(employee.dateOfBirth)} />
            {employee.emergencyContact && (
              <DetailRow label="Emergency contact" value={employee.emergencyContact} full />
            )}
          </dl>
        </section>

        {/* Employment Information */}
        <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center gap-1.5">
            <Briefcase className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Employment Information
            </h2>
          </div>
          <dl className="p-4 grid grid-cols-2 gap-x-4 gap-y-3">
            <DetailRow label="Branch" value={branchLabel} icon={Building2} />
            <DetailRow label="Department" value={employee.department || '—'} />
            <DetailRow label="Designation" value={employee.designation || '—'} />
            <DetailRow label="Employment type" value={empTypeLabel} />
            <DetailRow label="Joining date" value={fmtDate(employee.joiningDate)} />
            <DetailRow label="Exit date" value={fmtDate(employee.exitDate)} />
            {employee.reportingManager && (
              <DetailRow label="Reporting manager" value={employee.reportingManager} full />
            )}
          </dl>
        </section>

        {/* Biometric Terminal Overview */}
        <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Fingerprint className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Biometric Overview
              </h2>
            </div>
            <button
              type="button"
              disabled={verifyingBio}
              onClick={handleVerifyEnrollment}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className={`w-3 h-3 ${verifyingBio ? 'animate-spin' : ''}`} />
              <span>{verifyingBio ? 'Checking...' : 'Verify'}</span>
            </button>
          </div>
          <dl className="p-4 grid grid-cols-2 gap-x-4 gap-y-3">
            <DetailRow
              label="Enrollment status"
              value={<StatusPill status={bioInfo.status} label={bioInfo.label} />}
              full
            />
            <DetailRow label="Biometric PIN" value={employee.biometricUserId || 'Not assigned'} mono />
            <DetailRow
              label="Assigned device"
              value={
                employee.assignedDeviceId
                  ? employee.assignedDeviceId.deviceName
                  : '—'
              }
            />
            <DetailRow
              label="Last check-in"
              value={summary.lastCheckIn ? fmtDateTime(summary.lastCheckIn) : '—'}
              full
            />
            {employee.biometricError && (
              <div className="col-span-2 p-2.5 rounded-lg bg-red-500/10 border border-red-500/25 text-[11px] text-[var(--danger)]">
                {employee.biometricError}
              </div>
            )}
          </dl>
        </section>
      </div>

      {/* ADMIN-CONTROLLED BIOMETRIC ENROLLMENT */}
      <StaffBiometricSection
        subjectType="EMPLOYEE"
        subjectId={employee._id}
        branchId={employee.branchId?._id || employee.branchId}
        devices={devices}
        onUpdated={loadProfile}
      />

      {/* Attendance & Check-In History */}
      <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarCheck className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Attendance &amp; Check-In History
            </h2>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              ({filteredAttendance.length})
            </span>
          </div>
          <select
            value={attFilter}
            onChange={(e) => setAttFilter(e.target.value)}
            aria-label="Filter attendance events"
            className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2.5 py-1 text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All events</option>
            <option value="CHECK_IN">Check-in</option>
            <option value="CHECK_OUT">Check-out</option>
            <option value="SUCCESS">Success</option>
          </select>
        </div>

        {filteredAttendance.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            No biometric or manual attendance punches match the current view.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                  <th className="py-2 px-3 font-medium">Timestamp (IST)</th>
                  <th className="py-2 px-3 font-medium">Event</th>
                  <th className="py-2 px-3 font-medium">Verification</th>
                  <th className="py-2 px-3 font-medium">Biometric ID</th>
                  <th className="py-2 px-3 font-medium">Device</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)] text-xs">
                {filteredAttendance.map((rec) => (
                  <tr key={rec._id} className="hover:bg-[var(--bg-elevated)]/40 transition-colors">
                    <td className="py-2 px-3 font-medium text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                        {fmtDateTime(rec.checkInTime)}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">
                      {humanizeEnum(rec.eventType || 'CHECK_IN')}
                    </td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">
                      {humanizeEnum(rec.verificationMethod || rec.method, '—')}
                    </td>
                    <td className="py-2 px-3 font-mono text-[var(--text-secondary)]">
                      {rec.biometricUserId || '—'}
                    </td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">
                      {rec.deviceId ? rec.deviceId.deviceName : '—'}
                    </td>
                    <td className="py-2 px-3">
                      <StatusPill status={rec.attendanceStatus || 'SUCCESS'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Side-by-side Activity Timelines */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Biometric Enrollment & Sync Logs */}
        <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Fingerprint className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Biometric Enrollment &amp; Sync Logs
              </h2>
            </div>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {biometricLogs.length} events
            </span>
          </div>
          {biometricLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">
              No biometric enrollment or sync events recorded yet.
            </div>
          ) : (
            <ol className="divide-y divide-[var(--border-secondary)] max-h-72 overflow-y-auto">
              {biometricLogs.map((log, idx) => (
                <li key={idx} className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-medium text-[var(--text-primary)]">
                      {humanizeEventTitle(log.action, log.action)}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                      <span className="font-mono">{log.action}</span>
                      {log.toStatus && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] font-mono text-[10px] text-[var(--text-secondary)]">
                          {log.fromStatus ? `${log.fromStatus} → ` : ''}
                          {log.toStatus}
                        </span>
                      )}
                      <span>by {log.actorName || 'System'}</span>
                    </div>
                    {log.note && <p className="text-[11px] text-[var(--text-secondary)]">{log.note}</p>}
                  </div>
                  <time className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                    {fmtDateTime(log.timestamp)}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* Account & Audit History */}
        <section className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Account &amp; Audit History
            </h2>
          </div>
          {(employee.deactivatedAt || employee.reactivatedAt) && (
            <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] bg-[var(--bg-elevated)]/40 space-y-1 text-[11px] text-[var(--text-secondary)]">
              {employee.deactivatedAt && (
                <div>
                  Last deactivated on <strong className="tabular-nums">{fmtDateTime(employee.deactivatedAt)}</strong>
                  {employee.deactivatedBy?.name ? ` by ${employee.deactivatedBy.name}` : ''}
                  {employee.deactivationReason ? ` — ${employee.deactivationReason}` : ''}
                </div>
              )}
              {employee.reactivatedAt && (
                <div>
                  Last reactivated on <strong className="tabular-nums">{fmtDateTime(employee.reactivatedAt)}</strong>
                  {employee.reactivatedBy?.name ? ` by ${employee.reactivatedBy.name}` : ''}
                </div>
              )}
            </div>
          )}
          {!(employee.statusHistory?.length) ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">
              No account status changes recorded yet.
            </div>
          ) : (
            <ol className="divide-y divide-[var(--border-secondary)] max-h-72 overflow-y-auto">
              {employee.statusHistory
                .slice()
                .reverse()
                .map((h, idx) => (
                  <li key={idx} className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--text-primary)]">
                        {humanizeEventTitle(h.action, h.action)}
                      </span>
                      {h.reason && <span className="text-[var(--text-secondary)]"> · {h.reason}</span>}
                      {h.actorUserId?.name && (
                        <span className="text-[var(--text-muted)]"> · by {h.actorUserId.name}</span>
                      )}
                    </div>
                    <time className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                      {fmtDateTime(h.timestamp)}
                    </time>
                  </li>
                ))}
            </ol>
          )}
        </section>
      </div>

      <EmployeeFormModal
        isOpen={editOpen}
        mode="edit"
        employee={employee}
        branches={branches}
        devices={devices}
        onClose={() => setEditOpen(false)}
        onSuccess={(_emp, msg) => {
          notify('success', msg || 'Employee updated successfully.');
          loadProfile();
        }}
      />

      <EmployeeStatusModal
        isOpen={statusModal.open}
        employee={employee}
        action={statusModal.action}
        onClose={() => setStatusModal({ open: false, action: 'deactivate' })}
        onSuccess={(_emp, msg) => {
          if (statusModal.action === 'delete') {
            goBack();
            return;
          }
          notify('success', msg || 'Employee status updated.');
          loadProfile();
        }}
      />
    </div>
  );
}
