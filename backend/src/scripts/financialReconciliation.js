const mongoose = require('mongoose');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const Membership = require('../models/Membership');
const OutboxEvent = require('../models/OutboxEvent');
const RefundRecord = require('../models/RefundRecord');
const SaasPayment = require('../models/SaasPayment');
const { toPaise, fromPaise } = require('../utils/money');
const { runWithSystemTenantContext, runWithPlatformContext } = require('../utils/tenantContext');

/**
 * Read-only financial reconciliation utility.
 * Never mutates financial records; returns a sanitized diagnostic report.
 */
async function reconcileTenantFinance(tenantId) {
  return runWithSystemTenantContext(tenantId, 'financial-reconciliation', async () => {
    const [payments, invoices, memberships, deadLetterOutbox, pendingOutbox, refunds] = await Promise.all([
      Payment.find({ tenantId }).select('_id invoiceId membershipId amount status receiptNumber').lean(),
      Invoice.find({ tenantId }).select('_id invoiceNumber totalAmount paidAmount balanceAmount status').lean(),
      Membership.find({ tenantId }).select('_id status finalAmount amount').lean(),
      OutboxEvent.countDocuments({ tenantId, status: 'DEAD_LETTER' }),
      OutboxEvent.countDocuments({ tenantId, status: 'PENDING' }),
      RefundRecord.find({ tenantId, status: 'COMPLETED' }).select('_id paymentId settledAmount').lean(),
    ]);

    const invoiceMap = new Map(invoices.map((inv) => [String(inv._id), inv]));
    const paidByInvoicePaise = new Map();

    const issues = {
      paymentsWithoutInvoice: [],
      paymentsMissingInvoiceRef: [],
      invoiceBalanceMismatches: [],
      negativeBalances: [],
      settledTotals: {
        paidPaymentsCount: 0,
        paidPaymentsTotal: 0,
        invoicedTotal: 0,
        invoicedPaidTotal: 0,
      },
    };

    let paidTotalP = 0;
    for (const p of payments) {
      if (p.status === 'PAID') {
        const amtP = toPaise(p.amount);
        paidTotalP += amtP;
        issues.settledTotals.paidPaymentsCount += 1;
        if (p.invoiceId) {
          const invKey = String(p.invoiceId);
          paidByInvoicePaise.set(invKey, (paidByInvoicePaise.get(invKey) || 0) + amtP);
          if (!invoiceMap.has(invKey)) {
            issues.paymentsMissingInvoiceRef.push(String(p._id));
          }
        } else {
          issues.paymentsWithoutInvoice.push(String(p._id));
        }
      }
    }

    let invTotalP = 0;
    let invPaidP = 0;
    for (const inv of invoices) {
      const totalP = toPaise(inv.totalAmount);
      const paidP = toPaise(inv.paidAmount);
      const balP = toPaise(inv.balanceAmount);
      if (inv.status !== 'CANCELLED') {
        invTotalP += totalP;
        invPaidP += paidP;
      }
      if (balP < 0) {
        issues.negativeBalances.push({ invoiceId: String(inv._id), balanceAmount: inv.balanceAmount });
      }
      const computedPaidP = paidByInvoicePaise.get(String(inv._id)) || 0;
      if (inv.status === 'PAID' && computedPaidP > 0 && Math.abs(computedPaidP - paidP) > 1) {
        issues.invoiceBalanceMismatches.push({
          invoiceId: String(inv._id),
          recordedPaid: inv.paidAmount,
          settledPaymentsSum: fromPaise(computedPaidP),
        });
      }
    }

    issues.settledTotals.paidPaymentsTotal = fromPaise(paidTotalP);
    issues.settledTotals.invoicedTotal = fromPaise(invTotalP);
    issues.settledTotals.invoicedPaidTotal = fromPaise(invPaidP);
    issues.activeMembershipsCount = memberships.filter((m) => m.status === 'ACTIVE').length;
    issues.outbox = { deadLetterCount: deadLetterOutbox, pendingCount: pendingOutbox };

    const paymentMap = new Map(payments.map((p) => [String(p._id), p]));
    const refundedByPaymentP = new Map();
    for (const r of refunds) {
      const k = String(r.paymentId);
      refundedByPaymentP.set(k, (refundedByPaymentP.get(k) || 0) + toPaise(r.settledAmount));
    }
    issues.overRefunds = [];
    for (const [pId, refP] of refundedByPaymentP.entries()) {
      const orig = paymentMap.get(pId);
      if (!orig || refP > toPaise(orig.amount)) {
        issues.overRefunds.push({ paymentId: pId, refunded: fromPaise(refP), original: orig?.amount ?? 0 });
      }
    }

    return {
      tenantId: String(tenantId),
      ...issues,
      isClean:
        issues.paymentsMissingInvoiceRef.length === 0 &&
        issues.invoiceBalanceMismatches.length === 0 &&
        issues.negativeBalances.length === 0 &&
        issues.overRefunds.length === 0,
    };
  });
}

async function reconcileSaasEnvironmentIsolation(actorUser) {
  return new Promise((resolve, reject) => {
    runWithPlatformContext(actorUser, async () => {
      try {
        const [liveCount, sandboxCount, unknownCount] = await Promise.all([
          SaasPayment.countDocuments({ environment: 'LIVE', status: 'CAPTURED' }),
          SaasPayment.countDocuments({ environment: 'SANDBOX', status: 'CAPTURED' }),
          SaasPayment.countDocuments({ $or: [{ environment: 'UNKNOWN' }, { environment: { $exists: false } }], status: 'CAPTURED' }),
        ]);
        resolve({ livePaidCount: liveCount, sandboxPaidCount: sandboxCount, unknownPaidCount: unknownCount });
      } catch (err) {
        reject(err);
      }
    });
  });
}

module.exports = {
  reconcileTenantFinance,
  reconcileSaasEnvironmentIsolation,
};
