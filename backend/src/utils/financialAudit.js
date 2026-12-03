const PlatformAuditLog = require('../models/PlatformAuditLog');

/**
 * Record an immutable financial audit trail entry without exposing secrets or card data.
 */
async function logFinancialAudit({
  actorUserId = null,
  tenantId = null,
  branchId = null,
  action,
  targetModel,
  targetId = null,
  oldStatus = null,
  newStatus = null,
  oldAmount = null,
  newAmount = null,
  reason = '',
  correlationId = '',
} = {}) {
  try {
    await PlatformAuditLog.create({
      actorUserId: actorUserId || null,
      actorRole: 'FINANCE_ACTOR',
      action: String(action || 'FINANCIAL_EVENT').trim(),
      targetEntity: String(targetModel || 'FINANCE').trim(),
      targetId: targetId ? String(targetId) : '',
      tenantId: tenantId || null,
      metadata: {
        branchId: branchId ? String(branchId) : null,
        oldStatus,
        newStatus,
        oldAmount,
        newAmount,
        reason: String(reason || '').slice(0, 300),
        correlationId: String(correlationId || ''),
      },
    });
  } catch (err) {
    console.error('[FinancialAudit] Failed to write audit log:', err.message);
  }
}

module.exports = { logFinancialAudit };
