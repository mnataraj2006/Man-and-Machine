const { UnrecoverableError } = require('bullmq');

const QUEUE_NAMES = {
  SMS_SCHEDULER: 'sms-scheduler',
  NOTIFICATIONS: 'notifications',
  BIOMETRIC_RETRY: 'biometric-retry',
  MEMBERSHIP_EXPIRY: 'membership-expiry',
  SAAS_RENEWAL: 'saas-renewal',
  OUTBOX_EVENTS: 'outbox-events',
  MAINTENANCE: 'maintenance',
  MIGRATION: 'migration',
};

const QUEUE_POLICIES = {
  [QUEUE_NAMES.SMS_SCHEDULER]: {
    group: 'schedulers',
    concurrency: 1,
    lockDuration: 120000,
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { count: 100, age: 86400 },
    removeOnFail: { count: 200, age: 604800 },
  },
  [QUEUE_NAMES.NOTIFICATIONS]: {
    group: 'notifications',
    concurrency: 3,
    limiter: { max: 25, duration: 1000 },
    lockDuration: 60000,
    attempts: 4,
    backoff: { type: 'exponential', delay: 3000 },
    removeOnComplete: { count: 500, age: 86400 },
    removeOnFail: { count: 500, age: 604800 },
  },
  [QUEUE_NAMES.BIOMETRIC_RETRY]: {
    group: 'critical',
    concurrency: 2,
    lockDuration: 60000,
    attempts: 5,
    backoff: { type: 'exponential', delay: 4000 },
    removeOnComplete: { count: 300, age: 86400 },
    removeOnFail: { count: 500, age: 604800 },
  },
  [QUEUE_NAMES.MEMBERSHIP_EXPIRY]: {
    group: 'critical',
    concurrency: 1,
    lockDuration: 120000,
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { count: 100, age: 86400 },
    removeOnFail: { count: 200, age: 604800 },
  },
  [QUEUE_NAMES.SAAS_RENEWAL]: {
    group: 'critical',
    concurrency: 1,
    lockDuration: 120000,
    attempts: 3,
    backoff: { type: 'exponential', delay: 10000 },
    removeOnComplete: { count: 100, age: 86400 },
    removeOnFail: { count: 200, age: 604800 },
  },
  [QUEUE_NAMES.OUTBOX_EVENTS]: {
    group: 'critical',
    concurrency: 2,
    lockDuration: 60000,
    attempts: 5,
    backoff: { type: 'exponential', delay: 3000 },
    removeOnComplete: { count: 500, age: 86400 },
    removeOnFail: { count: 500, age: 604800 },
  },
  [QUEUE_NAMES.MAINTENANCE]: {
    group: 'maintenance',
    concurrency: 1,
    lockDuration: 180000,
    attempts: 2,
    backoff: { type: 'exponential', delay: 15000 },
    removeOnComplete: { count: 50, age: 604800 },
    removeOnFail: { count: 100, age: 1209600 },
  },
  [QUEUE_NAMES.MIGRATION]: {
    group: 'maintenance',
    concurrency: 1,
    lockDuration: 300000,
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { count: 100, age: 604800 },
    removeOnFail: { count: 200, age: 1209600 },
  },
};

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'jwt',
  'secret',
  'biometrictemplate',
  'template',
  'fingerprint',
]);

function validateJobPayload(jobName, payload = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new UnrecoverableError(`Invalid job payload for ${jobName}: must be a plain object.`);
  }
  for (const key of Object.keys(payload)) {
    if (FORBIDDEN_PAYLOAD_KEYS.has(String(key).toLowerCase())) {
      throw new UnrecoverableError(`Forbidden sensitive field "${key}" in job payload (${jobName}).`);
    }
  }
  return {
    schemaVersion: Number(payload.schemaVersion || 1),
    ...payload,
  };
}

function classifyJobError(err) {
  const statusCode = Number(err?.statusCode || err?.status || 0);
  const code = String(err?.code || '').toUpperCase();
  if (
    err instanceof UnrecoverableError ||
    statusCode === 400 ||
    statusCode === 401 ||
    statusCode === 403 ||
    statusCode === 404 ||
    code === 'UNRECOVERABLE' ||
    code === 'STALE_PERMISSION_VERSION' ||
    code === 'UNAUTHORIZED_TENANT'
  ) {
    return { retryable: false, category: 'PERMANENT' };
  }
  return { retryable: true, category: 'TRANSIENT' };
}

module.exports = {
  QUEUE_NAMES,
  QUEUE_POLICIES,
  validateJobPayload,
  classifyJobError,
  UnrecoverableError,
};
