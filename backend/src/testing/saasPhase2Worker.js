/**
 * Independent worker process for multi-process distributed quota verification.
 * Reads JSON command from stdin/env and writes JSON result line to stdout.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase2-dist-worker-jwt-secret-32chars!';

const mongoose = require('mongoose');
const entitlementService = require('../services/saasUsageEntitlementService');

async function main() {
  const mongoUri = process.env.WORKER_MONGO_URI;
  const tenantId = process.env.WORKER_TENANT_ID;
  const resource = process.env.WORKER_RESOURCE || 'activeMembers';
  const count = Number(process.env.WORKER_REQUEST_COUNT || 1);
  const mode = process.env.WORKER_MODE || 'reserve'; // 'reserve' | 'reconcile'
  const delayMs = Number(process.env.WORKER_DELAY_MS || 0);

  if (!mongoUri || !tenantId) {
    console.log(JSON.stringify({ ok: false, error: 'Missing WORKER_MONGO_URI or WORKER_TENANT_ID' }));
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  try {
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    if (mode === 'reconcile') {
      const counter = await entitlementService.reconcileTenantUsage(tenantId);
      console.log(JSON.stringify({ ok: true, pid: process.pid, mode, counter }));
      return;
    }

    const results = await Promise.allSettled(
      Array.from({ length: count }, () =>
        entitlementService.assertWithinPlanLimit(tenantId, resource, { increment: true })
      )
    );
    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    const rejected = results.filter((r) => r.status === 'rejected').length;
    const errors = results
      .filter((r) => r.status === 'rejected')
      .map((r) => r.reason?.code || r.reason?.message || 'ERROR');
    console.log(JSON.stringify({ ok: true, pid: process.pid, mode, succeeded, rejected, errors }));
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.log(JSON.stringify({ ok: false, error: err?.message || String(err) }));
  process.exit(1);
});
