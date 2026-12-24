export function formatMigrationStatus(sessionOrStatus, progress = null) {
  const status = typeof sessionOrStatus === 'string' ? sessionOrStatus : sessionOrStatus?.status;
  const prog = progress || (typeof sessionOrStatus === 'object' ? sessionOrStatus?.progress : null);

  if (
    status === 'COMPLETED' &&
    prog &&
    Number(prog.total || 0) === 0 &&
    Number(prog.succeeded || 0) === 0 &&
    Number(prog.skipped || 0) === 0 &&
    Number(prog.failed || 0) === 0
  ) {
    return { label: 'Empty / No records', tone: 'neutral' };
  }

  switch (status) {
    case 'DRAFT':
      return { label: 'Draft', tone: 'neutral' };
    case 'UPLOADING':
      return { label: 'Uploading file', tone: 'info' };
    case 'DISCOVERING':
      return { label: 'Discovering devices', tone: 'info' };
    case 'MAPPING':
      return { label: 'Draft / Mapping in progress', tone: 'info' };
    case 'VALIDATING':
      return { label: 'Validating records', tone: 'info' };
    case 'REVIEW_REQUIRED':
      return { label: 'Review required', tone: 'warning' };
    case 'READY':
      return { label: 'Ready to migrate', tone: 'info' };
    case 'APPROVED':
      return { label: 'Approved', tone: 'info' };
    case 'RUNNING':
      return { label: 'In progress', tone: 'info' };
    case 'PAUSED':
      return { label: 'Paused', tone: 'warning' };
    case 'PARTIALLY_COMPLETED':
      return { label: 'Partially completed', tone: 'warning' };
    case 'COMPLETED':
      return { label: 'Completed', tone: 'success' };
    case 'FAILED':
      return { label: 'Failed', tone: 'danger' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'neutral' };
    case 'ROLLBACK_IN_PROGRESS':
      return { label: 'Rollback in progress', tone: 'warning' };
    case 'ROLLED_BACK':
      return { label: 'Rolled back', tone: 'neutral' };
    default:
      return { label: status || 'Unknown', tone: 'neutral' };
  }
}

export function formatBiometricSyncStatus(syncSummary) {
  if (!syncSummary || !syncSummary.status || syncSummary.status === 'NOT_STARTED') {
    return { label: 'Not started', tone: 'neutral' };
  }
  const {
    status,
    acknowledged = 0,
    existingRetained = 0,
    failed = 0,
    queued = 0,
    processing = 0,
    outboxPending = 0,
    outboxProcessing = 0,
  } = syncSummary;
  if (status === 'PARTIAL_FAILURE' || (failed > 0 && queued === 0 && processing === 0 && outboxPending === 0 && outboxProcessing === 0)) {
    if (acknowledged > 0 || existingRetained > 0) {
      return { label: 'Some records require attention', tone: 'warning' };
    }
    return { label: 'Synchronization failed', tone: 'danger' };
  }
  if (status === 'FAILED') {
    return { label: 'Synchronization failed', tone: 'danger' };
  }
  if (status === 'PENDING_SYNC' || queued > 0 || processing > 0 || outboxPending > 0 || outboxProcessing > 0) {
    return { label: 'Synchronization pending', tone: 'info' };
  }
  if (status === 'SYNC_INCOMPLETE') {
    return { label: 'Synchronization incomplete', tone: 'warning' };
  }
  if (status === 'COMPLETED') {
    return { label: 'Synchronized', tone: 'success' };
  }
  return { label: String(status).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()), tone: 'neutral' };
}

export function toneClasses(tone) {
  switch (tone) {
    case 'success':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'warning':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'danger':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'info':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}
