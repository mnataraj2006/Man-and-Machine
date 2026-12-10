import React, { useState, useEffect, useMemo } from 'react';
import {
  Fingerprint,
  ChevronDown,
  Wifi,
  WifiOff,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Info,
  Search,
  ShieldCheck,
} from 'lucide-react';
import employeeService from '../../services/employeeService.js';

const formatSyncTime = (val) => {
  if (!val) return 'Never synced';
  try {
    return new Date(val).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Unknown';
  }
};

const deriveEmployeeBiometricBadge = (employee) => {
  if (!employee) return { label: 'Not configured', cls: 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]' };
  const status = employee.biometricEnrollmentStatus;
  if (employee.employmentStatus && ['INACTIVE', 'RESIGNED', 'TERMINATED'].includes(employee.employmentStatus)) {
    return { label: 'Access disabled', cls: 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]' };
  }
  switch (status) {
    case 'VERIFIED':
      return { label: 'Enrolled', cls: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' };
    case 'PENDING_VERIFICATION':
      return { label: 'Awaiting biometric enrollment', cls: 'bg-amber-500/10 text-amber-500 border-amber-500/30' };
    case 'LINKED':
      return { label: 'Device user registered (unverified)', cls: 'bg-sky-500/10 text-sky-500 border-sky-500/30' };
    case 'ERROR':
      return { label: 'Synchronization failed', cls: 'bg-red-500/10 text-red-500 border-red-500/30' };
    default:
      return { label: 'Not configured', cls: 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-primary)]' };
  }
};

const MODES = [
  {
    value: 'CONFIGURE_LATER',
    title: 'Configure later',
    description: 'Create or save the employee profile without assigning a biometric device now.',
  },
  {
    value: 'CREATE_NEW',
    title: 'Create new biometric user',
    description: 'Register the employee on the selected device(s) with an available machine PIN.',
  },
  {
    value: 'LINK_EXISTING',
    title: 'Link existing biometric user',
    description: 'Connect an existing machine PIN already registered on the selected device.',
  },
];

export default function EmployeeBiometricFormSection({
  mode = 'create',
  employee = null,
  branchDevices = [],
  configMode = 'CONFIGURE_LATER',
  assignedDeviceIds = [],
  biometricUserId = '',
  biometricConsentGiven = false,
  errors = {},
  disabled = false,
  onChangeMode,
  onToggleDevice,
  onChangePin,
  onChangeConsent,
}) {
  const [expanded, setExpanded] = useState(() => configMode !== 'CONFIGURE_LATER');
  const [deviceUsers, setDeviceUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearch, setUserSearch] = useState('');

  useEffect(() => {
    if (configMode !== 'CONFIGURE_LATER') {
      setExpanded(true);
    }
  }, [configMode]);

  const primaryDeviceId = assignedDeviceIds[0] || '';
  const selectedDevices = useMemo(
    () => branchDevices.filter((d) => assignedDeviceIds.includes(String(d._id))),
    [branchDevices, assignedDeviceIds]
  );
  const hasOfflineDevice = selectedDevices.some(
    (d) => (d.effectiveStatus || d.status) !== 'ONLINE'
  );

  useEffect(() => {
    if (configMode !== 'LINK_EXISTING' || !primaryDeviceId) {
      setDeviceUsers([]);
      return;
    }
    let cancelled = false;
    setLoadingUsers(true);
    employeeService
      .getDeviceRegisteredUsers(primaryDeviceId)
      .then((res) => {
        if (!cancelled) {
          setDeviceUsers(res?.users || []);
        }
      })
      .catch(() => {
        if (!cancelled) setDeviceUsers([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingUsers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [configMode, primaryDeviceId]);

  const filteredDeviceUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return deviceUsers;
    return deviceUsers.filter(
      (u) =>
        String(u.biometricUserId || '').toLowerCase().includes(q) ||
        String(u.ownerName || '').toLowerCase().includes(q) ||
        String(u.ownerCode || '').toLowerCase().includes(q)
    );
  }, [deviceUsers, userSearch]);

  const statusBadge = deriveEmployeeBiometricBadge(employee);

  return (
    <div className="pt-5 border-t border-[var(--border-secondary)]">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-3 text-left py-1 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]/45 rounded-[6px]"
      >
        <div className="flex items-center gap-2.5">
          <Fingerprint className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
          <div>
            <span className="text-sm font-semibold text-[var(--text-primary)] block">
              Biometric access
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              Optional device registration, PIN mapping, and attendance sync
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {mode === 'edit' && employee ? (
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${statusBadge.cls}`}>
              {statusBadge.label}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-[6px] text-[11px] font-medium bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-primary)]">
              {configMode === 'CONFIGURE_LATER' ? 'Optional' : configMode === 'CREATE_NEW' ? 'New user' : 'Link existing'}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-muted)] transition-transform ${expanded ? 'rotate-180' : ''}`}
          />
        </div>
      </button>

      {expanded && (
        <div className="mt-4 space-y-5">
          {/* Edit mode current device evidence */}
          {mode === 'edit' && employee && employee.biometricError && (
            <div className="p-3 rounded-[6px] bg-red-500/10 border border-red-500/30 text-xs text-red-500 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-medium block">Previous synchronization issue</span>
                <span className="opacity-90">{employee.biometricError}</span>
              </div>
            </div>
          )}

          {/* Mode selector */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {MODES.map((m) => {
              const active = configMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeMode?.(m.value)}
                  className={`p-3 rounded-[6px] border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]/45 disabled:opacity-50 ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] hover:border-[var(--text-muted)] text-[var(--text-secondary)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">{m.title}</span>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                        active ? 'border-[var(--accent-primary)]' : 'border-[var(--text-muted)]'
                      }`}
                    >
                      {active && <span className="w-2 h-2 rounded-full bg-[var(--accent-primary)]" />}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)] leading-relaxed">{m.description}</p>
                </button>
              );
            })}
          </div>

          {configMode !== 'CONFIGURE_LATER' && (
            <div className="space-y-4">
              {/* Device selection */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-[var(--text-secondary)]">
                    Compatible branch devices <span className="text-[var(--accent-primary)]">*</span>
                  </label>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {branchDevices.length} available in selected branch
                  </span>
                </div>

                {branchDevices.length === 0 ? (
                  <div className="p-3.5 rounded-[6px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-muted)] flex items-center gap-2">
                    <Info className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    <span>
                      No active biometric devices are registered for this branch. You can save the employee with &ldquo;Configure later&rdquo; and assign a device once paired.
                    </span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {branchDevices.map((d) => {
                      const dId = String(d._id);
                      const checked = assignedDeviceIds.includes(dId);
                      const effectiveStatus = d.effectiveStatus || d.status || 'OFFLINE';
                      const isOnline = effectiveStatus === 'ONLINE';
                      const branchLabel = d.branchId?.city || d.branchId?.name || 'Branch';

                      return (
                        <button
                          key={dId}
                          type="button"
                          disabled={disabled}
                          onClick={() => onToggleDevice?.(dId)}
                          className={`p-3 rounded-[6px] border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]/45 ${
                            checked
                              ? 'bg-[var(--bg-elevated)] border-[var(--accent-primary)]'
                              : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] hover:border-[var(--text-muted)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                {d.deviceName}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                                {d.manufacturer ? `${d.manufacturer} ` : ''}
                                {d.model || 'Biometric Terminal'} • {branchLabel}
                              </div>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[10px] font-medium shrink-0 ${
                                isOnline
                                  ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/25'
                                  : 'bg-amber-500/10 text-amber-500 border border-amber-500/25'
                              }`}
                            >
                              {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                              {isOnline ? 'Online' : 'Offline'}
                            </span>
                          </div>

                          <div className="mt-2 pt-2 border-t border-[var(--border-secondary)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatSyncTime(d.lastSeenAt)}
                            </span>
                            <span className={checked ? 'text-[var(--accent-primary)] font-medium' : ''}>
                              {checked ? 'Selected' : 'Select'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                {errors.assignedDeviceIds && (
                  <p className="mt-1.5 text-xs text-red-500">{errors.assignedDeviceIds}</p>
                )}
              </div>

              {/* Offline warning */}
              {hasOfflineDevice && (
                <div className="p-3 rounded-[6px] bg-amber-500/10 border border-amber-500/30 text-xs text-amber-500 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Selected device is currently offline. The employee profile will be saved and biometric synchronization will be queued automatically until the device reconnects.
                  </span>
                </div>
              )}

              {/* Existing device users picker when LINK_EXISTING */}
              {configMode === 'LINK_EXISTING' && primaryDeviceId && (
                <div className="rounded-[6px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Existing users on selected device
                    </span>
                    <div className="relative sm:w-56">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Filter by PIN or name..."
                        className="w-full h-8 pl-8 pr-2.5 rounded-[6px] bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    </div>
                  </div>

                  {loadingUsers ? (
                    <p className="text-xs text-[var(--text-muted)] py-2">Loading device user mappings...</p>
                  ) : filteredDeviceUsers.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] py-2">
                      No cached device mappings found. Enter the existing machine PIN below to link it directly.
                    </p>
                  ) : (
                    <div className="max-h-36 overflow-y-auto divide-y divide-[var(--border-secondary)] border border-[var(--border-secondary)] rounded-[6px]">
                      {filteredDeviceUsers.map((u) => {
                        const isCurrentEmp = employee && u.employeeId === String(employee._id);
                        const isBlocked = !u.isAvailableForEmployeeLink && !isCurrentEmp;
                        const isPicked = biometricUserId === u.biometricUserId;
                        return (
                          <button
                            key={u._id}
                            type="button"
                            disabled={isBlocked || disabled}
                            onClick={() => onChangePin?.(u.biometricUserId)}
                            className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                              isPicked
                                ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                : isBlocked
                                  ? 'opacity-50 cursor-not-allowed text-[var(--text-muted)]'
                                  : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-mono font-semibold text-[var(--text-primary)]">
                                {u.biometricUserId}
                              </span>
                              <span className="truncate">{u.ownerName}</span>
                              {u.ownerCode && (
                                <span className="text-[11px] text-[var(--text-muted)] font-mono">
                                  ({u.ownerCode})
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] shrink-0">
                              {isCurrentEmp
                                ? 'Current'
                                : isBlocked
                                  ? `Assigned (${u.subjectType.toLowerCase()})`
                                  : isPicked
                                    ? 'Selected'
                                    : 'Available'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Machine PIN input */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="biometric-pin" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Biometric machine PIN{' '}
                    {configMode === 'LINK_EXISTING' ? (
                      <span className="text-[var(--accent-primary)]">*</span>
                    ) : (
                      <span className="text-[var(--text-muted)] font-normal">(optional — auto-assigned if blank)</span>
                    )}
                  </label>
                  <input
                    id="biometric-pin"
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    disabled={disabled}
                    value={biometricUserId}
                    onChange={(e) => onChangePin?.(e.target.value)}
                    placeholder={configMode === 'CREATE_NEW' ? 'Leave blank to auto-allocate or enter e.g. 00101' : 'e.g. 00101'}
                    className={`w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[#F24B3D]/45 ${
                      errors.biometricUserId ? 'border-red-500/70' : 'border-[var(--border-primary)] focus:border-[var(--accent-primary)]'
                    }`}
                  />
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    Separate from Company Employee ID. Stored as text so leading zeros (e.g. <span className="font-mono">00101</span>) are preserved.
                  </p>
                  {errors.biometricUserId && (
                    <p className="mt-1 text-xs text-red-500">{errors.biometricUserId}</p>
                  )}
                </div>

                {/* Biometric Consent */}
                <div className="flex flex-col justify-center">
                  <label className="flex items-start gap-2.5 p-3 rounded-[6px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={biometricConsentGiven}
                      onChange={(e) => onChangeConsent?.(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[var(--border-primary)] bg-[var(--bg-card)] text-[#D62E1F] focus:ring-[#F24B3D]/45"
                    />
                    <div className="text-xs">
                      <span className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        Biometric authorization &amp; consent
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] block mt-0.5">
                        Confirm employee authorization has been obtained for attendance verification on branch terminals.
                      </span>
                    </div>
                  </label>
                  {errors.biometricConsentGiven && (
                    <p className="mt-1 text-xs text-red-500">{errors.biometricConsentGiven}</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
