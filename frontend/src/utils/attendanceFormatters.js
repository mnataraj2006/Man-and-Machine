export function formatAttendanceTime(val, { timeZone = 'Asia/Kolkata', use24Hour = false, showSeconds = false } = {}) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleTimeString(use24Hour ? 'en-GB' : 'en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      ...(showSeconds ? { second: '2-digit' } : {}),
      hour12: !use24Hour,
    });
  } catch {
    return '—';
  }
}

export function formatAttendanceDate(val, { timeZone = 'Asia/Kolkata' } = {}) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleDateString('en-GB', {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

export function formatAttendanceDateTime(val, opts = {}) {
  if (!val) return '—';
  return `${formatAttendanceTime(val, opts)} · ${formatAttendanceDate(val, opts)}`;
}

export function getDateInputStrInTz(date = new Date(), timeZone = 'Asia/Kolkata') {
  try {
    return new Date(date).toLocaleDateString('en-CA', { timeZone });
  } catch {
    return new Date(date).toISOString().slice(0, 10);
  }
}

export function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function toLocalDateTimeInput(val, timeZone = 'Asia/Kolkata') {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const map = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    const hour = map.hour === '24' ? '00' : map.hour;
    return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
  } catch {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}

export function getAttendanceMethodInfo(record) {
  if (!record) return { label: '—', detail: '' };
  if (record.source === 'ADMIN_MANUAL' || record.method === 'MANUAL') {
    return { label: 'Manual', detail: record.recordedBy?.name ? `By ${record.recordedBy.name}` : 'Admin entry' };
  }
  if (record.source === 'QR' || record.method === 'QR_SCAN') {
    return { label: 'QR Scan', detail: '' };
  }
  if (record.source === 'BIOMETRIC_ADMS' || record.method === 'BIOMETRIC') {
    const vm = String(record.verificationMethod || '').toUpperCase();
    if (vm === 'FACE') return { label: 'Face Recognition', detail: 'Biometric' };
    if (vm === 'FINGERPRINT') return { label: 'Fingerprint', detail: 'Biometric' };
    if (vm === 'CARD') return { label: 'RFID Card', detail: 'Biometric' };
    if (vm === 'PASSWORD') return { label: 'PIN / Password', detail: 'Biometric' };
    return { label: 'Biometric', detail: '' };
  }
  return { label: record.method === 'STAFF_CHECKIN' ? 'Manual' : record.method || '—', detail: '' };
}

export function getRecordStatusBadge(record) {
  const status = record?.recordStatus || (
    record?.attendanceStatus === 'UNMAPPED_USER' || record?.subjectType === 'UNKNOWN'
      ? 'UNMAPPED'
      : record?.correctionHistory?.length > 0
        ? 'CORRECTED'
        : record?.source === 'ADMIN_MANUAL'
          ? 'MANUAL'
          : 'ORIGINAL'
  );

  switch (status) {
    case 'CORRECTED':
      return {
        key: 'CORRECTED',
        label: 'Corrected',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'MANUAL':
      return {
        key: 'MANUAL',
        label: 'Manually Recorded',
        cls: 'bg-blue-50 text-blue-700 border-blue-200',
      };
    case 'UNMAPPED':
      return {
        key: 'UNMAPPED',
        label: 'Unmapped',
        cls: 'bg-red-50 text-red-700 border-red-200',
      };
    case 'ORIGINAL':
    default:
      return {
        key: 'ORIGINAL',
        label: 'Original',
        cls: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

export function getMembershipContextBadge(status) {
  switch (String(status || '').toUpperCase()) {
    case 'ACTIVE':
      return { label: 'Active Membership', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'EXPIRED':
      return { label: 'Expired Membership', cls: 'bg-red-50 text-red-700 border-red-200' };
    case 'FROZEN':
      return { label: 'Frozen Membership', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'SUSPENDED':
      return { label: 'Suspended Membership', cls: 'bg-red-50 text-red-700 border-red-200' };
    case 'CANCELLED':
      return { label: 'Cancelled Membership', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    case 'NO_MEMBERSHIP':
    case 'NOT_FOUND':
      return { label: 'No Valid Membership', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    default:
      return null;
  }
}

export function getPersonTypeLabel(personType) {
  switch (String(personType || '').toUpperCase()) {
    case 'CLIENT':
      return 'Member';
    case 'EMPLOYEE':
      return 'Employee';
    case 'TRAINER':
      return 'Trainer';
    case 'UNMAPPED':
    case 'UNKNOWN':
      return 'Unmapped';
    default:
      return 'Member';
  }
}

export function getDeviceConnectionBadge(status, configured = true) {
  if (!configured || status === 'NOT_CONFIGURED') {
    return { label: 'Not Configured', cls: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' };
  }
  switch (String(status || '').toUpperCase()) {
    case 'ONLINE':
      return { label: 'Online', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' };
    case 'SYNCING':
      return { label: 'Syncing', cls: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500' };
    case 'DISABLED':
    case 'DISCONNECTED':
      return { label: 'Disconnected', cls: 'bg-slate-100 text-slate-700 border-slate-200', dot: 'bg-slate-500' };
    case 'ERROR':
      return { label: 'Connection Error', cls: 'bg-red-50 text-red-700 border-red-200', dot: 'bg-red-500' };
    case 'OFFLINE':
    default:
      return { label: 'Offline', cls: 'bg-red-50 text-red-700 border-red-200', dot: 'bg-red-500' };
  }
}

export function formatRelativeTime(val) {
  if (!val) return 'Never';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}
