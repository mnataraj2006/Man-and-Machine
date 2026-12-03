const PlatformAuditLog = require('../models/PlatformAuditLog');

/**
 * Records sanitized security-sensitive events into PlatformAuditLog without ever throwing
 * or exposing secrets, passwords, hashes, JWTs, signatures, or biometric templates.
 */
async function logSecurityEvent({
  action,
  actorUserId = null,
  actorRole = 'SYSTEM',
  tenantId = null,
  targetEntity = 'Security',
  targetId = null,
  outcome = 'FAILURE',
  reason = '',
  metadata = {},
  req = null,
}) {
  try {
    const cleanMeta = {};
    const sensitivePattern = /password|hash|token|secret|signature|template|key|cookie|auth/i;
    if (metadata && typeof metadata === 'object') {
      for (const [k, v] of Object.entries(metadata)) {
        if (sensitivePattern.test(k)) continue;
        cleanMeta[k] = typeof v === 'string' ? v.slice(0, 300) : v;
      }
    }
    cleanMeta.outcome = outcome;
    if (req?.id || req?.headers?.['x-request-id']) {
      cleanMeta.correlationId = String(req.id || req.headers['x-request-id']).slice(0, 64);
    }

    await PlatformAuditLog.create({
      actorUserId: actorUserId || null,
      actorRole: String(actorRole || 'SYSTEM'),
      action: String(action || 'SECURITY_EVENT'),
      targetEntity: String(targetEntity),
      targetId: targetId ? String(targetId) : null,
      tenantId: tenantId || null,
      newState: cleanMeta,
      reason: String(reason || '').slice(0, 500),
      ipAddress:
        req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
        req?.ip ||
        req?.socket?.remoteAddress ||
        '',
      userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 300),
    });
  } catch (err) {
    console.error('[SecurityAudit] Failed to record audit event:', err.message);
  }
}

module.exports = { logSecurityEvent };
