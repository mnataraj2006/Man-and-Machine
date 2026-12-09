import React, { useState, useEffect } from 'react';
import {
  X,
  ArrowDownLeft,
  ArrowUpRight,
  HelpCircle,
  User,
  Edit3,
  Cpu,
  History,
  ChevronDown,
  ChevronUp,
  Link2,
  ShieldAlert,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import {
  formatAttendanceTime,
  formatAttendanceDate,
  formatAttendanceDateTime,
  getAttendanceMethodInfo,
  getRecordStatusBadge,
  getMembershipContextBadge,
  getPersonTypeLabel,
} from '../../utils/attendanceFormatters.js';

export default function AttendanceDetailsDrawer({
  open,
  record,
  timeZone = 'Asia/Kolkata',
  use24Hour = false,
  showSeconds = false,
  onClose,
  onCorrect,
  onReconcile,
  onViewProfile,
  onViewDevice,
  onViewHistory,
}) {
  const [showTechnical, setShowTechnical] = useState(false);

  useEffect(() => {
    if (!open) return;
    setShowTechnical(false);
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !record) return null;

  const isUnmapped = record.isUnmapped || record.attendanceStatus === 'UNMAPPED_USER' || record.subjectType === 'UNKNOWN';
  const personName = isUnmapped
    ? `Unmapped Biometric ID${record.biometricUserId ? ` (${record.biometricUserId})` : ''}`
    : record.personName || 'Member';
  const personCode = record.personCode || (record.biometricUserId ? `Bio ID: ${record.biometricUserId}` : null);
  const personTypeLabel = getPersonTypeLabel(record.personType || record.subjectType);
  const branchName = record.branchName || record.branchId?.city || record.branchId?.name || '—';
  const eventTs = record.eventTime || record.checkInTime;
  const methodInfo = getAttendanceMethodInfo(record);
  const statusBadge = getRecordStatusBadge(record);
  const membershipBadge = getMembershipContextBadge(record.membershipStatusAtEvent);
  const timeOpts = { timeZone, use24Hour, showSeconds };

  const isCheckOut = record.eventType === 'CHECK_OUT';
  const isUnknownDir = record.eventType === 'UNKNOWN';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]" role="dialog" aria-modal="true" aria-label="Attendance Details">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div
        className="relative z-10 w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
        style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div>
            <h2 className="text-[18px] font-semibold text-slate-900 leading-tight">Attendance Details</h2>
            <p className="text-[13px] text-slate-500 mt-0.5">
              {formatAttendanceDateTime(eventTs, timeOpts)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
            aria-label="Close details panel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Person Information */}
          <section className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
            <div className="flex items-start gap-3.5">
              {!isUnmapped && record.personPhoto ? (
                <img
                  src={record.personPhoto}
                  alt={personName}
                  className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div
                  className={`w-12 h-12 rounded-full border flex items-center justify-center font-semibold text-base shrink-0 ${
                    isUnmapped
                      ? 'bg-red-50 border-red-200 text-red-700'
                      : 'bg-red-50 border-red-200 text-[#D62E1F]'
                  }`}
                >
                  {isUnmapped ? '?' : (personName[0] || 'M').toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[16px] font-semibold text-slate-900 truncate">{personName}</h3>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                    {personTypeLabel}
                  </span>
                </div>
                <div className="mt-1 text-[13px] text-slate-600 space-y-0.5">
                  {personCode && <div>Identifier: {personCode}</div>}
                  {record.personPhone && <div>Phone: {record.personPhone}</div>}
                  <div>Branch: {branchName}</div>
                </div>
              </div>
            </div>

            {isUnmapped && (
              <div className="mt-3 p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="text-[13px] text-red-800">
                  This biometric scan could not be matched to an existing member or staff profile.
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => onReconcile(record)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[13px] font-medium cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Map to Existing Profile
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Attendance Information */}
          <section className="space-y-3">
            <h4 className="text-[14px] font-semibold text-slate-900">Attendance Information</h4>
            <div className="grid grid-cols-2 gap-3 text-[14px]">
              <div className="p-3 rounded-lg border border-slate-200 bg-white">
                <div className="text-[12px] text-slate-500">Attendance Event</div>
                <div className="mt-1 flex items-center gap-1.5 font-semibold text-slate-900">
                  {isCheckOut ? (
                    <>
                      <ArrowUpRight className="w-4 h-4 text-amber-600" />
                      <span>Check-out</span>
                    </>
                  ) : isUnknownDir ? (
                    <>
                      <HelpCircle className="w-4 h-4 text-slate-500" />
                      <span>Unknown</span>
                    </>
                  ) : (
                    <>
                      <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                      <span>Check-in</span>
                    </>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-lg border border-slate-200 bg-white">
                <div className="text-[12px] text-slate-500">Record Status</div>
                <div className="mt-1">
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${statusBadge.cls}`}>
                    {statusBadge.label}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-lg border border-slate-200 bg-white">
                <div className="text-[12px] text-slate-500">Attendance Time</div>
                <div className="mt-1 text-[15px] font-semibold text-slate-900">
                  {formatAttendanceTime(eventTs, timeOpts)}
                </div>
                <div className="text-[12px] text-slate-500">
                  {formatAttendanceDate(eventTs, timeOpts)}
                </div>
              </div>

              <div className="p-3 rounded-lg border border-slate-200 bg-white">
                <div className="text-[12px] text-slate-500">Attendance Method</div>
                <div className="mt-1 font-medium text-slate-900">{methodInfo.label}</div>
                {methodInfo.detail && (
                  <div className="text-[12px] text-slate-500">{methodInfo.detail}</div>
                )}
              </div>

              <div className="col-span-2 p-3 rounded-lg border border-slate-200 bg-white flex items-center justify-between">
                <div>
                  <div className="text-[12px] text-slate-500">Device</div>
                  <div className="mt-0.5 font-medium text-slate-900">
                    {record.deviceName || record.deviceId?.deviceName || (record.source === 'ADMIN_MANUAL' ? 'Manual Entry (Admin)' : '—')}
                  </div>
                </div>
                {record.deviceId?._id && (
                  <button
                    type="button"
                    onClick={() => onViewDevice(record.deviceId._id)}
                    className="text-[13px] font-medium text-[#D62E1F] hover:underline cursor-pointer"
                  >
                    View Device
                  </button>
                )}
              </div>
            </div>

            {/* Membership Context at Event Time */}
            {(membershipBadge || record.accessDecision !== 'N/A') && (
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="text-[12px] font-medium text-slate-500">Membership &amp; Access Context at Event Time</div>
                <div className="flex flex-wrap items-center gap-2">
                  {membershipBadge && (
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${membershipBadge.cls}`}>
                      {membershipBadge.label}
                    </span>
                  )}
                  {record.accessDecision && record.accessDecision !== 'N/A' && (
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${
                        record.accessDecision === 'ALLOWED'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-red-50 text-red-700 border-red-200'
                      }`}
                    >
                      Access Eligibility: {record.accessDecision === 'ALLOWED' ? 'Eligible' : 'Restricted'}
                    </span>
                  )}
                </div>
                {record.accessDenialReason && (
                  <p className="text-[13px] text-red-700">Reason: {record.accessDenialReason}</p>
                )}
                <p className="text-[12px] text-slate-500">
                  Attendance logs preserve every physical scan regardless of membership eligibility.
                </p>
              </div>
            )}

            {record.notes && (
              <div className="p-3 rounded-lg border border-slate-200 bg-white">
                <div className="text-[12px] text-slate-500">Manual Entry Notes</div>
                <p className="mt-1 text-[13px] text-slate-800">{record.notes}</p>
              </div>
            )}
          </section>

          {/* Synchronization Information */}
          <section className="space-y-2.5">
            <h4 className="text-[14px] font-semibold text-slate-900">Synchronization Information</h4>
            <div className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-2 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Original Device / Event Time</span>
                <span className="font-medium text-slate-900">
                  {formatAttendanceDateTime(record.originalEventSnapshot?.eventTime || record.eventTime || record.checkInTime, timeOpts)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Server Received Time</span>
                <span className="font-medium text-slate-900">
                  {formatAttendanceDateTime(record.createdAt, timeOpts)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Synchronization Status</span>
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Recorded
                </span>
              </div>
            </div>
          </section>

          {/* Audit Information */}
          <section className="space-y-2.5">
            <h4 className="text-[14px] font-semibold text-slate-900">Audit Information</h4>
            <div className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-2.5 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Record Source</span>
                <span className="font-medium text-slate-900">
                  {record.source === 'BIOMETRIC_ADMS'
                    ? 'Biometric Device (ADMS)'
                    : record.source === 'QR'
                      ? 'QR Code Scan'
                      : 'Manual Admin Entry'}
                </span>
              </div>
              {record.recordedBy?.name && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Recorded By</span>
                  <span className="font-medium text-slate-900">{record.recordedBy.name}</span>
                </div>
              )}

              {record.originalEventSnapshot?.capturedAt && (
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[12px] text-slate-700">
                  <div className="font-medium text-slate-900">Preserved Original Event</div>
                  <div className="mt-0.5">
                    {record.originalEventSnapshot.eventType === 'CHECK_OUT' ? 'Check-out' : 'Check-in'} at{' '}
                    {formatAttendanceDateTime(record.originalEventSnapshot.checkInTime, timeOpts)}
                  </div>
                </div>
              )}

              {Array.isArray(record.correctionHistory) && record.correctionHistory.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="text-[12px] font-medium text-slate-700 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-amber-600" />
                    Correction History ({record.correctionHistory.length})
                  </div>
                  {record.correctionHistory.map((c, idx) => (
                    <div key={idx} className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 text-[12px] space-y-1">
                      <div className="font-medium text-slate-900">
                        {c.previousEventType} → {c.newEventType}
                      </div>
                      <div className="text-slate-700">Reason: {c.reason}</div>
                      <div className="text-slate-500">
                        By {c.correctedBy?.name || 'Admin'} • {formatAttendanceDateTime(c.correctedAt, timeOpts)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {Array.isArray(record.mappingHistory) && record.mappingHistory.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="text-[12px] font-medium text-slate-700">Identity Reconciliation History</div>
                  {record.mappingHistory.map((m, idx) => (
                    <div key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[12px] space-y-0.5">
                      <div className="text-slate-800">{m.note}</div>
                      <div className="text-slate-500">
                        By {m.mappedBy?.name || 'Admin'} • {formatAttendanceDateTime(m.mappedAt, timeOpts)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Collapsible Technical Identifiers */}
          <section className="border border-slate-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowTechnical((v) => !v)}
              className="w-full px-3.5 py-2.5 bg-slate-50 flex items-center justify-between text-[13px] font-medium text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <span>Technical Identifiers</span>
              {showTechnical ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showTechnical && (
              <div className="p-3.5 bg-white border-t border-slate-200 space-y-1.5 text-[12px] text-slate-600">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Attendance ID</span>
                  <span className="text-slate-800 break-all">{record._id}</span>
                </div>
                {record.biometricUserId && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Device User ID</span>
                    <span className="text-slate-800">{record.biometricUserId}</span>
                  </div>
                )}
                {record.deviceId?.serialNumber && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Device Serial</span>
                    <span className="text-slate-800">{record.deviceId.serialNumber}</span>
                  </div>
                )}
                {record.rawEventReference && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Event Reference</span>
                    <span className="text-slate-800 break-all">{record.rawEventReference}</span>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {!isUnmapped && (
              <>
                <button
                  type="button"
                  onClick={() => onViewProfile(record)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[13px] font-medium cursor-pointer"
                >
                  <User className="w-4 h-4 text-slate-500" />
                  View Profile
                </button>
                <button
                  type="button"
                  onClick={() => onViewHistory(record)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[13px] font-medium cursor-pointer"
                >
                  <Clock className="w-4 h-4 text-slate-500" />
                  History
                </button>
              </>
            )}
            {record.deviceId?._id && (
              <button
                type="button"
                onClick={() => onViewDevice(record.deviceId._id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[13px] font-medium cursor-pointer"
              >
                <Cpu className="w-4 h-4 text-slate-500" />
                Device
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => onCorrect(record)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[13px] font-semibold cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
            Correct Attendance
          </button>
        </div>
      </div>
    </div>
  );
}
