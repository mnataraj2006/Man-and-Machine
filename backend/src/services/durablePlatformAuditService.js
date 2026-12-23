const crypto = require('crypto');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const incidentAlertService = require('./incidentAlertService');

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|secret|token|mfa(code)?|totp|recovery(code)?|apikey|api_key|privatekey|private_key|authorization|credential|cookie|biometrictemplate|template/i;

function sanitizeAuditValue(value, depth = 0) {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeAuditValue(item, depth + 1));
  if (typeof value === 'object') {
    // Handle Mongoose ObjectId / Buffer safely
    if (typeof value.toHexString === 'function') return value.toHexString();
    if (Buffer.isBuffer(value)) return '[BINARY_REDACTED]';
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY_PATTERN.test(k) ? '[REDACTED]' : sanitizeAuditValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

/**
 * Durable administrative audit writer (SEC-04).
 * - Redacts sensitive fields recursively.
 * - Writes synchronously inside optional Mongoose session.
 * - Emits a deduplicated CRITICAL operational alert if persistence fails.
 */
async function recordDurablePlatformAudit(
  {
    actorUserId = null,
    actorName = '',
    actorRole = 'SYSTEM',
    module = 'PLATFORM_SECURITY',
    action,
    targetEntity,
    targetId = '',
    tenantId = null,
    previousState = null,
    newState = null,
    changedFields = [],
    reason = '',
    outcome = 'SUCCESS',
    severity = 'SENSITIVE',
    correlationId = '',
    stepUpVerified = false,
    metadata = null,
    req = null,
  },
  { session = null, failOnError = true } = {}
) {
  const safeCorrelationId =
    correlationId ||
    req?.headers?.['x-request-id'] ||
    req?.headers?.['x-correlation-id'] ||
    crypto.randomBytes(6).toString('hex');

  const payload = {
    actorUserId: actorUserId || req?.user?._id || null,
    actorName: actorName || req?.user?.name || '',
    actorRole: actorRole || req?.user?.role || 'SYSTEM',
    module,
    action: String(action || 'UNKNOWN_ACTION'),
    targetEntity: String(targetEntity || 'Platform'),
    targetId: String(targetId || ''),
    tenantId: tenantId || null,
    changedFields: Array.isArray(changedFields) ? changedFields : [],
    previousState: sanitizeAuditValue(previousState),
    newState: sanitizeAuditValue(newState),
    reason: String(reason || '').slice(0, 500),
    outcome: outcome === 'FAILED' ? 'FAILED' : 'SUCCESS',
    severity: ['INFO', 'SENSITIVE', 'CRITICAL'].includes(severity) ? severity : 'SENSITIVE',
    correlationId: String(safeCorrelationId),
    metadata: sanitizeAuditValue({
      ...(metadata && typeof metadata === 'object' ? metadata : {}),
      stepUpVerified: Boolean(stepUpVerified),
    }),
    ipAddress: String(req?.ip || req?.headers?.['x-forwarded-for'] || '').slice(0, 100),
    userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 240),
  };

  try {
    if (session) {
      const [doc] = await PlatformAuditLog.create([payload], { session });
      return doc;
    }
    return await PlatformAuditLog.create(payload);
  } catch (err) {
    incidentAlertService
      .triggerDeduplicatedAlert({
        code: 'AUDIT_PERSISTENCE_FAILED',
        severity: 'CRITICAL',
        service: 'platform-audit',
        title: 'Administrative audit persistence failure',
        message: `Failed to persist audit event ${payload.action} (${payload.correlationId}): ${String(err?.message || 'unknown error').slice(0, 200)}`,
        affectedTenantIds: payload.tenantId ? [payload.tenantId] : [],
      })
      .catch(() => {});
    if (failOnError) {
      const auditErr = new Error('Unable to record mandatory administrative audit event. Operation aborted for safety.');
      auditErr.statusCode = 503;
      auditErr.code = 'AUDIT_PERSISTENCE_FAILED';
      throw auditErr;
    }
    return null;
  }
}

module.exports = {
  sanitizeAuditValue,
  recordDurablePlatformAudit,
};
