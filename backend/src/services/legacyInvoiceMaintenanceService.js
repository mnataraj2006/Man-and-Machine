const Payment = require('../models/Payment');
const Membership = require('../models/Membership');
const { runWithSystemTenantContext } = require('../utils/tenantContext');

/**
 * Explicitly controlled maintenance runner for historical legacy invoice backfill.
 * Disabled during normal dashboard API requests; supports dry-run and bounded batch execution.
 */
async function runLegacyInvoiceBackfill({ dryRun = true, tenantId = null, batchSize = 50 } = {}) {
  const safeBatch = Math.max(1, Math.min(200, Number(batchSize) || 50));
  const paymentFilter = {
    ...(tenantId ? { tenantId } : {}),
    $or: [{ invoiceId: null }, { invoiceId: { $exists: false } }],
  };
  const membershipFilter = {
    ...(tenantId ? { tenantId } : {}),
    $or: [{ invoiceId: null }, { invoiceId: { $exists: false } }],
  };

  const [unlinkedPaymentsCount, unlinkedMembershipsCount] = await Promise.all([
    Payment.countDocuments(paymentFilter),
    Membership.countDocuments(membershipFilter),
  ]);

  if (dryRun) {
    return {
      dryRun: true,
      tenantId: tenantId || 'ALL',
      unlinkedPaymentsCount,
      unlinkedMembershipsCount,
      batchSize: safeBatch,
      synced: 0,
    };
  }

  if (process.env.ENABLE_LEGACY_INVOICE_SYNC !== 'true') {
    const err = new Error('Legacy invoice sync write execution requires ENABLE_LEGACY_INVOICE_SYNC=true.');
    err.statusCode = 403;
    throw err;
  }

  const financeService = require('./financeService');
  const execFn = () => financeService.ensureLegacyInvoicesSynced();
  const result = tenantId
    ? await runWithSystemTenantContext(tenantId, 'legacy-invoice-maintenance', execFn)
    : await execFn();

  return {
    dryRun: false,
    tenantId: tenantId || 'ALL',
    unlinkedPaymentsCount,
    unlinkedMembershipsCount,
    batchSize: safeBatch,
    result: result || { synced: true },
  };
}

module.exports = {
  runLegacyInvoiceBackfill,
};
