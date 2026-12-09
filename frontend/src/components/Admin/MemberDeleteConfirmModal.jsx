import React from 'react';
import { X, Trash2, AlertTriangle, Fingerprint, IndianRupee, ShieldAlert } from 'lucide-react';

function formatINR(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString('en-IN')}`;
}

export default function MemberDeleteConfirmModal({
  open,
  loadingPreview,
  preview,
  previewError,
  selectAllMatching = false,
  reason,
  onReasonChange,
  confirmText,
  onConfirmTextChange,
  submitting,
  submitError,
  onClose,
  onConfirm,
}) {
  if (!open) return null;

  const eligibleCount = preview?.eligibleCount ?? 0;
  const isBulk = eligibleCount > 1 || selectAllMatching;
  const requiresTypedDelete = eligibleCount >= 5 || selectAllMatching;
  const singleMember = !isBulk && preview?.membersSummary?.[0] ? preview.membersSummary[0] : null;
  const canConfirm =
    !loadingPreview &&
    !previewError &&
    eligibleCount > 0 &&
    !submitting &&
    (!requiresTypedDelete || String(confirmText || '').trim().toUpperCase() === 'DELETE');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Member Deletion"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-4"
      onClick={() => !submitting && onClose()}
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      <div
        className="bg-white text-slate-900 border border-slate-200 rounded-xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center text-red-600 shrink-0">
              <Trash2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-[17px] font-semibold text-slate-900">
                {isBulk ? `Delete ${eligibleCount} Member(s)` : 'Delete Member'}
              </h2>
              <p className="text-[12px] text-slate-500">
                Safe soft-deletion with biometric cleanup and financial record preservation.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/50 text-[13px]">
          {loadingPreview ? (
            <div className="py-8 text-center text-slate-500">Inspecting member records, balances, and biometric devices...</div>
          ) : previewError ? (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{previewError}</span>
            </div>
          ) : (
            <>
              {submitError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700">
                  {submitError}
                </div>
              )}

              {singleMember ? (
                <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[15px] text-slate-900">{singleMember.name}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[12px]">
                      ID: {singleMember.clientId || '—'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[12px] pt-1 border-t border-slate-100">
                    <div>
                      <span className="text-slate-500 block">Branch</span>
                      <span className="font-medium text-slate-800">{singleMember.branchName}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Membership Status</span>
                      <span className="font-medium text-slate-800">{singleMember.membershipStatus}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
                    <div className="p-2 rounded bg-slate-50 border border-slate-100">
                      <span className="text-slate-500 block">Members</span>
                      <span className="font-semibold text-[15px] text-slate-900">{eligibleCount}</span>
                    </div>
                    <div className="p-2 rounded bg-slate-50 border border-slate-100">
                      <span className="text-slate-500 block">Active Plans</span>
                      <span className="font-semibold text-[15px] text-slate-900">{preview?.activeMembershipsCount || 0}</span>
                    </div>
                    <div className="p-2 rounded bg-slate-50 border border-slate-100">
                      <span className="text-slate-500 block">Biometric</span>
                      <span className="font-semibold text-[15px] text-slate-900">{preview?.enrolledBiometricCount || 0}</span>
                    </div>
                    <div className="p-2 rounded bg-slate-50 border border-slate-100">
                      <span className="text-slate-500 block">Outstanding</span>
                      <span className="font-semibold text-[15px] text-red-700">
                        {formatINR(preview?.totalOutstandingBalance || 0)}
                      </span>
                    </div>
                  </div>
                  {preview?.membersSummary?.length > 0 && (
                    <div className="max-h-28 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded text-[12px]">
                      {preview.membersSummary.slice(0, 15).map((m) => (
                        <div key={m.id} className="px-2.5 py-1.5 flex items-center justify-between">
                          <span className="font-medium text-slate-800 truncate">
                            {m.name} ({m.clientId || '—'})
                          </span>
                          <span className="text-slate-500 shrink-0">{m.branchName}</span>
                        </div>
                      ))}
                      {preview.membersSummary.length > 15 && (
                        <div className="px-2.5 py-1.5 text-slate-500 italic">
                          +{preview.membersSummary.length - 15} more member(s)
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Outstanding balance warning */}
              {(preview?.totalOutstandingBalance || 0) > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2 text-[12px]">
                  <IndianRupee className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <strong>Outstanding Balance: {formatINR(preview.totalOutstandingBalance)}</strong>
                    <p className="mt-0.5 text-amber-800">
                      Deleting will not waive balances or issue refunds. All invoices, payments, and receipts remain preserved.
                    </p>
                  </div>
                </div>
              )}

              {/* Associated biometric devices */}
              {preview?.associatedDevices?.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-800">
                    <Fingerprint className="w-4 h-4 text-[#D62E1F]" />
                    Associated Biometric Devices ({preview.associatedDevices.length})
                  </div>
                  <div className="space-y-1">
                    {preview.associatedDevices.map((d) => (
                      <div key={d.deviceId} className="flex items-center justify-between text-[12px] text-slate-600">
                        <span>
                          {d.deviceName} ({d.devicePurpose === 'CHECK_OUT' ? 'Check-out' : 'Check-in'})
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                            d.effectiveStatus === 'ONLINE'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {d.effectiveStatus === 'ONLINE' ? 'Online' : 'Offline (queued)'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Expected consequences */}
              <div className="bg-white border border-slate-200 rounded-lg p-3 text-[12px] text-slate-600 space-y-1">
                <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-slate-500" />
                  What happens when you delete:
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  <li>Member is removed from active Members & stats, and login is disabled.</li>
                  <li>Active memberships & reminders are cancelled; trainer assignments are cleared.</li>
                  <li>Biometric access is revoked and device user removal commands are queued via ADMS.</li>
                  <li>Historical payments, invoices, receipts, attendance, and Member IDs are preserved.</li>
                </ul>
              </div>

              <div>
                <label className="block text-[12px] font-medium text-slate-700 mb-1">
                  Deletion Reason (Optional)
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => onReasonChange(e.target.value)}
                  placeholder="e.g., Duplicate profile, member moved away"
                  className="w-full min-h-[38px] px-3 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-900"
                />
              </div>

              {requiresTypedDelete && (
                <div>
                  <label className="block text-[12px] font-medium text-red-700 mb-1">
                    Large bulk operation: type <strong>DELETE</strong> to confirm
                  </label>
                  <input
                    type="text"
                    value={confirmText}
                    onChange={(e) => onConfirmTextChange(e.target.value)}
                    placeholder="DELETE"
                    className="w-full min-h-[38px] px-3 bg-white border border-red-300 rounded-lg text-[13px] text-slate-900"
                  />
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[13px] font-medium text-slate-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={onConfirm}
            className="min-h-[38px] px-4 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? 'Deleting...'
              : isBulk
                ? `Delete ${eligibleCount} Member(s)`
                : 'Confirm Delete Member'}
          </button>
        </div>
      </div>
    </div>
  );
}
