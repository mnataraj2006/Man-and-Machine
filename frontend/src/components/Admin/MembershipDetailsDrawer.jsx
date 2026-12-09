import React, { useEffect, useState } from 'react';
import {
  X,
  User,
  Calendar,
  Building2,
  IndianRupee,
  Fingerprint,
  RefreshCw,
  Clock,
  Pause,
  Play,
  Bell,
  Ban,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  History,
} from 'lucide-react';
import adminService from '../../services/adminService.js';

function formatDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function formatDateTime(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

function formatINR(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '—';
  return `₹${num.toLocaleString('en-IN')}`;
}

function getStatusBadge(status) {
  const st = String(status || '').toUpperCase();
  switch (st) {
    case 'ACTIVE':
      return { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'EXPIRING_SOON':
      return { label: 'Expiring Soon', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'UPCOMING':
      return { label: 'Upcoming', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'FROZEN':
    case 'PAUSED':
      return { label: 'Frozen', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'EXPIRED':
      return { label: 'Expired', cls: 'bg-red-50 text-red-700 border-red-200' };
    case 'CANCELLED':
      return { label: 'Cancelled', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    default:
      return { label: st || 'Unknown', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
}

function getBiometricEligibilityBadge(eligibility) {
  switch (String(eligibility || '').toUpperCase()) {
    case 'ELIGIBLE':
      return { label: 'Eligible for Access', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'FROZEN':
      return { label: 'Frozen', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'RESTRICTED':
      return { label: 'Restricted', cls: 'bg-red-50 text-red-700 border-red-200' };
    case 'NOT_ENROLLED':
    default:
      return { label: 'Not Enrolled', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
}

function getBiometricSyncBadge(syncStatus) {
  switch (String(syncStatus || '').toUpperCase()) {
    case 'SYNCED':
      return { label: 'Synced', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'PENDING':
      return { label: 'Sync Pending', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'FAILED':
      return { label: 'Sync Failed', cls: 'bg-red-50 text-red-700 border-red-200' };
    case 'NOT_MAPPED':
    default:
      return { label: 'Not Mapped', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
}

export function extractMemberInfo(m) {
  if (!m || typeof m !== 'object') {
    return { id: null, name: '', clientId: '', phone: '', email: '', photoUrl: null, hasValidClient: false };
  }
  const summary = m.clientSummary && typeof m.clientSummary === 'object' ? m.clientSummary : {};
  const profile = m.clientProfileId && typeof m.clientProfileId === 'object' ? m.clientProfileId : {};
  const user = m.userId && typeof m.userId === 'object' ? m.userId : {};
  const memberObj = m.member && typeof m.member === 'object' ? m.member : {};

  const name =
    summary.name ||
    profile.name ||
    user.name ||
    memberObj.name ||
    m.memberName ||
    '';
  const clientId =
    summary.clientId ||
    profile.clientId ||
    memberObj.clientId ||
    m.unifiedMemberId ||
    (typeof m.clientId === 'string' ? m.clientId : '') ||
    '';
  const phone = summary.phone || profile.phone || user.phone || memberObj.phone || '';
  const email = summary.email || profile.email || user.email || memberObj.email || '';
  const id =
    summary._id ||
    profile._id ||
    user._id ||
    memberObj._id ||
    (typeof m.clientProfileId === 'string' ? m.clientProfileId : null) ||
    (typeof m.userId === 'string' ? m.userId : null);
  const hasValidClient = Boolean(summary.hasValidClient || profile._id || user._id || memberObj._id || name);

  return { id, name, clientId, phone, email, photoUrl: null, hasValidClient };
}

export function extractBranchName(m, branches = []) {
  if (!m || typeof m !== 'object') return 'Branch unavailable';
  const branchObj =
    (m.branchId && typeof m.branchId === 'object' ? m.branchId : null) ||
    (m.branch && typeof m.branch === 'object' ? m.branch : null) ||
    (m.clientProfileId &&
    typeof m.clientProfileId === 'object' &&
    m.clientProfileId.branchId &&
    typeof m.clientProfileId.branchId === 'object'
      ? m.clientProfileId.branchId
      : null) ||
    branches.find((b) => String(b._id) === String(m.branchId || m.clientProfileId?.branchId || ''));

  if (branchObj) {
    const name = String(branchObj.name || '').trim();
    const city = String(branchObj.city || '').trim();
    if (city && (!name || name.toLowerCase() === 'main branch')) {
      return city;
    }
    return name || city || 'Branch unavailable';
  }
  if (m.branchName && String(m.branchName).trim().toLowerCase() !== 'main branch') {
    return String(m.branchName).trim();
  }
  return 'Branch unavailable';
}

export default function MembershipDetailsDrawer({
  isOpen,
  membershipId,
  initialMembership = null,
  branches = [],
  initialTab = 'overview',
  onClose,
  onViewMemberProfile,
  onRenew,
  onExtend,
  onFreeze,
  onResume,
  onRecordPayment,
  onSendReminder,
  onCancel,
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [details, setDetails] = useState(null);
  const [loadedId, setLoadedId] = useState(null);
  const [activeTab, setActiveTab] = useState(initialTab);
  const seqRef = React.useRef(0);

  useEffect(() => {
    setActiveTab(initialTab || 'overview');
  }, [initialTab, membershipId]);

  const fetchDetails = React.useCallback(async () => {
    if (!isOpen || !membershipId) return;
    const seq = ++seqRef.current;
    setDetails(null);
    setLoadedId(null);
    setLoading(true);
    setError('');
    try {
      const res = await adminService.getMembershipById(membershipId);
      if (seq !== seqRef.current) return;
      const membershipObj = res.membership || res;
      if (!membershipObj || !membershipObj._id) {
        throw new Error('Membership details response was empty.');
      }
      setDetails({
        ...membershipObj,
        payments: res.payments ?? membershipObj.payments ?? [],
        invoices: res.invoices ?? membershipObj.invoices ?? [],
        extensionHistory: res.extensionHistory ?? membershipObj.extensionHistory ?? [],
        freezeHistory: res.freezeHistory ?? membershipObj.freezeHistory ?? [],
      });
      setLoadedId(membershipId);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(err.message || 'Failed to load membership details.');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [isOpen, membershipId]);

  useEffect(() => {
    if (!isOpen || !membershipId) {
      setDetails(null);
      setLoadedId(null);
      setError('');
      return;
    }
    fetchDetails();
  }, [isOpen, membershipId, fetchDetails]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isVerified = Boolean(details && loadedId === membershipId && !error);
  const headerSource = isVerified ? details : initialMembership || {};
  const memberInfo = extractMemberInfo(headerSource);
  const memberName = memberInfo.name || (loading ? 'Loading member...' : 'Member unavailable');
  const unifiedId = memberInfo.clientId || 'Member ID unavailable';
  const photoUrl = memberInfo.photoUrl;
  const branchName = extractBranchName(headerSource, branches);
  const planName = headerSource.plan?.name || headerSource.planId?.name || headerSource.planName || 'Membership Plan';

  const m = isVerified ? details : {};
  const effectiveStatus = headerSource.effectiveStatus || headerSource.status;
  const stBadge = getStatusBadge(effectiveStatus);
  const fin = isVerified && m.financials ? m.financials : null;
  const feeStatus = fin?.feeStatus || null;
  const paymentStatus = fin?.paymentStatus || null;
  const bio = isVerified ? m.biometricSummary || m.biometricAccess || {} : {};
  const bioEligBadge = getBiometricEligibilityBadge(bio.eligibility);
  const bioSyncBadge = getBiometricSyncBadge(bio.syncStatus);

  const isFrozen = String(effectiveStatus || '').toUpperCase() === 'FROZEN' || String(effectiveStatus || '').toUpperCase() === 'PAUSED';
  const isCancelled = String(effectiveStatus || '').toUpperCase() === 'CANCELLED';
  const paymentDisabledReason =
    feeStatus === 'FREE' || feeStatus === 'DISCOUNTED_ZERO'
      ? 'Free / ₹0 plan — no payment due'
      : paymentStatus === 'PAID' || (fin?.outstandingAmount !== null && fin?.outstandingAmount !== undefined && fin.outstandingAmount <= 0)
        ? 'Paid in full — no balance due'
        : null;
  const payments = Array.isArray(m.payments) ? m.payments : [];
  const extensionHistory = Array.isArray(m.extensionHistory) ? m.extensionHistory : [];
  const freezeHistory = Array.isArray(m.freezeHistory) ? m.freezeHistory : [];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-label="Membership details"
      onClick={onClose}
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      <div
        className="w-full max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={memberName}
                className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-[#D62E1F] font-semibold text-base shrink-0">
                {memberName.trim()[0]?.toUpperCase() || 'M'}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[18px] font-semibold text-slate-900 truncate">{memberName}</h2>
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${stBadge.cls}`}>
                  {stBadge.label}
                </span>
              </div>
              <div className="text-[13px] text-slate-500 flex items-center gap-2 mt-0.5 flex-wrap">
                <span>{memberInfo.clientId ? `ID: ${unifiedId}` : unifiedId}</span>
                {memberInfo.phone && <span>• {memberInfo.phone}</span>}
                <span>• {branchName}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 border-b border-slate-200 bg-slate-50/70 flex items-center gap-6 shrink-0">
          {[
            { id: 'overview', label: 'Overview & Financials' },
            { id: 'biometric', label: 'Biometric Access' },
            { id: 'history', label: 'History' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-3 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? 'border-[#D62E1F] text-[#D62E1F]'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-slate-50/40">
          {loading && !isVerified && (
            <div className="space-y-4" aria-busy="true">
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 animate-pulse">
                <div className="h-4 w-36 bg-slate-200 rounded" />
                <div className="grid grid-cols-2 gap-4">
                  <div className="h-10 bg-slate-100 rounded" />
                  <div className="h-10 bg-slate-100 rounded" />
                  <div className="h-10 bg-slate-100 rounded" />
                  <div className="h-10 bg-slate-100 rounded" />
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 animate-pulse">
                <div className="h-4 w-44 bg-slate-200 rounded" />
                <div className="h-24 bg-slate-100 rounded" />
              </div>
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-[13px] text-red-800 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Unable to load verified membership details</div>
                  <p className="mt-0.5 text-red-700">{error}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={fetchDetails}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-700 font-medium hover:bg-red-50 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>
          )}

          {isVerified && activeTab === 'overview' && (
            <>
              {/* Plan & Validity Card */}
              <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-slate-900 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-slate-400" />
                    Plan & Validity
                  </h3>
                  {m.membershipRef && (
                    <span className="text-[12px] text-slate-500">Ref: {m.membershipRef}</span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4 text-[14px]">
                  <div>
                    <div className="text-[12px] text-slate-500">Membership Plan</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{planName}</div>
                  </div>
                  <div>
                    <div className="text-[12px] text-slate-500">Branch</div>
                    <div className="font-medium text-slate-800 mt-0.5 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      {branchName}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-slate-500">Start Date</div>
                    <div className="font-medium text-slate-800 mt-0.5">{formatDate(m.startDate)}</div>
                  </div>
                  <div>
                    <div className="text-[12px] text-slate-500">Expiry Date</div>
                    <div className="font-medium text-slate-800 mt-0.5">{formatDate(m.expiryDate)}</div>
                    {m.expiryLabel && (
                      <div className="text-[12px] text-slate-500 mt-0.5">{m.expiryLabel}</div>
                    )}
                  </div>
                </div>
              </section>

              {/* Financial Breakdown Card */}
              <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-slate-900 flex items-center gap-2">
                    <IndianRupee className="w-4 h-4 text-slate-400" />
                    Financial Breakdown
                  </h3>
                  <span className="text-[12px] font-medium px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                    {!fin
                      ? 'Payment status unavailable'
                      : feeStatus === 'NOT_RECORDED'
                      ? 'Fee Not Recorded'
                      : feeStatus === 'FREE'
                      ? 'Free Plan'
                      : feeStatus === 'DISCOUNTED_ZERO'
                      ? '100% Discounted'
                      : paymentStatus === 'PAID'
                      ? 'Paid in Full'
                      : paymentStatus === 'PARTIAL'
                      ? 'Partially Paid'
                      : paymentStatus === 'UNPAID'
                      ? 'Unpaid'
                      : 'Payment status unavailable'}
                  </span>
                </div>

                {!fin || feeStatus === 'NOT_RECORDED' ? (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-[13px] text-amber-800">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Fee not recorded</div>
                      <p className="mt-0.5 text-amber-700">
                        This legacy or migrated membership does not have a recorded historical fee. No ₹0 fee has been assumed.
                      </p>
                    </div>
                  </div>
                ) : feeStatus === 'FREE' ? (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-[13px] text-emerald-800 font-medium">
                    This membership is intentionally free (₹0).
                  </div>
                ) : (
                  <div className="space-y-2 text-[14px]">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Original Fee</span>
                      <span className="font-medium text-slate-900">
                        {fin.originalFee !== null && fin.originalFee !== undefined
                          ? formatINR(fin.originalFee)
                          : 'Fee not recorded'}
                      </span>
                    </div>
                    {(fin.discountAmount || 0) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Discount</span>
                        <span className="font-medium text-emerald-700">-{formatINR(fin.discountAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between pt-2 border-t border-slate-100 font-semibold">
                      <span className="text-slate-900">Final Agreed Fee</span>
                      <span className="text-slate-900">
                        {fin.finalAgreedFee !== null && fin.finalAgreedFee !== undefined
                          ? formatINR(fin.finalAgreedFee)
                          : 'Fee not recorded'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Amount Paid</span>
                      <span className="font-medium text-emerald-700">
                        {fin.amountPaid !== null && fin.amountPaid !== undefined
                          ? formatINR(fin.amountPaid)
                          : 'Unavailable'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Outstanding Balance</span>
                      <span className={`font-semibold ${(fin.outstandingAmount || 0) > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                        {fin.outstandingAmount !== null && fin.outstandingAmount !== undefined
                          ? formatINR(fin.outstandingAmount)
                          : 'Unavailable'}
                      </span>
                    </div>
                  </div>
                )}

                {payments.length > 0 && (
                  <div className="pt-3 border-t border-slate-200">
                    <div className="text-[12px] font-semibold text-slate-700 mb-2">Recorded Payments</div>
                    <div className="space-y-2">
                      {payments.map((p, idx) => (
                        <div
                          key={p._id || idx}
                          className="flex items-center justify-between text-[13px] py-1.5 px-2.5 rounded-lg bg-slate-50 border border-slate-200"
                        >
                          <div>
                            <div className="font-medium text-slate-800">
                              {formatINR(p.amount)} • {p.paymentMethod || p.method || 'CASH'}
                            </div>
                            <div className="text-[12px] text-slate-500">
                              {formatDate(p.paymentDate || p.createdAt)}
                              {p.receiptNumber ? ` • ${p.receiptNumber}` : ''}
                            </div>
                          </div>
                          <span className="text-[12px] font-medium text-emerald-700">{p.status || 'PAID'}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </>
          )}

          {isVerified && activeTab === 'biometric' && (
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold text-slate-900 flex items-center gap-2">
                  <Fingerprint className="w-4 h-4 text-slate-400" />
                  Biometric Door Access Status
                </h3>
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${bioEligBadge.cls}`}>
                  {bioEligBadge.label}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-[13px]">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Device Sync Status</div>
                  <div className="mt-1">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[12px] font-medium border ${bioSyncBadge.cls}`}>
                      {bioSyncBadge.label}
                    </span>
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Mapped Devices</div>
                  <div className="font-semibold text-slate-900 mt-1 text-[15px]">
                    {bio.mappedDevicesCount ?? 0}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Pending Commands</div>
                  <div className="font-semibold text-slate-900 mt-1 text-[15px]">
                    {bio.pendingCommandsCount ?? 0}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Last Synced</div>
                  <div className="font-medium text-slate-800 mt-1">
                    {bio.lastSyncedAt ? formatDateTime(bio.lastSyncedAt) : '—'}
                  </div>
                </div>
              </div>

              {bio.label && (
                <p className="text-[13px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  {bio.label}
                </p>
              )}

              <p className="text-[12px] text-slate-500">
                Unified member IDs and physical biometric templates are preserved across membership renewals, freezes, and expirations.
              </p>
            </section>
          )}

          {isVerified && activeTab === 'history' && (
            <div className="space-y-4">
              <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <h3 className="text-[14px] font-semibold text-slate-900 flex items-center gap-2">
                  <History className="w-4 h-4 text-slate-400" />
                  Extension History
                </h3>
                {extensionHistory.length === 0 ? (
                  <p className="text-[13px] text-slate-500">No extensions recorded for this membership.</p>
                ) : (
                  <div className="space-y-2">
                    {extensionHistory.map((ext, i) => (
                      <div key={i} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[13px]">
                        <div className="font-semibold text-slate-900">+{ext.additionalDays || ext.days} days</div>
                        <div className="text-slate-600 mt-0.5">{ext.reason || 'Extension'}</div>
                        <div className="text-[12px] text-slate-500 mt-1">
                          New expiry: {formatDate(ext.newExpiryDate)} • {formatDateTime(ext.extendedAt || ext.createdAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <h3 className="text-[14px] font-semibold text-slate-900 flex items-center gap-2">
                  <Pause className="w-4 h-4 text-slate-400" />
                  Freeze / Resume History
                </h3>
                {freezeHistory.length === 0 ? (
                  <p className="text-[13px] text-slate-500">No freeze events recorded for this membership.</p>
                ) : (
                  <div className="space-y-2">
                    {freezeHistory.map((fr, i) => (
                      <div key={i} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[13px]">
                        <div className="font-semibold text-slate-900">{fr.action || (fr.resumedAt ? 'Frozen & Resumed' : 'Frozen')}</div>
                        {fr.reason && <div className="text-slate-600 mt-0.5">{fr.reason}</div>}
                        <div className="text-[12px] text-slate-500 mt-1">
                          Frozen: {formatDate(fr.frozenAt || fr.startDate)}
                          {fr.resumedAt ? ` • Resumed: ${formatDate(fr.resumedAt)}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>

        {/* Fixed Action Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={!memberInfo.hasValidClient}
            onClick={() => onViewMemberProfile?.(headerSource)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[13px] font-medium text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            View Member Profile
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {isVerified && !isCancelled && (
              <>
                <button
                  type="button"
                  disabled={Boolean(paymentDisabledReason)}
                  title={paymentDisabledReason || 'Record payment against this membership'}
                  onClick={() => !paymentDisabledReason && onRecordPayment?.(m)}
                  className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[13px] font-medium text-slate-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  Record Payment
                </button>
                <button
                  type="button"
                  onClick={() => onExtend?.(m)}
                  className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[13px] font-medium text-slate-700 cursor-pointer"
                >
                  Extend
                </button>
                {isFrozen ? (
                  <button
                    type="button"
                    onClick={() => onResume?.(m)}
                    className="px-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[13px] font-medium text-emerald-700 cursor-pointer"
                  >
                    Resume
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onFreeze?.(m)}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[13px] font-medium text-slate-700 cursor-pointer"
                  >
                    Freeze
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onRenew?.(m)}
                  className="px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[13px] font-semibold cursor-pointer"
                >
                  Renew Membership
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
