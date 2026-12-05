const fs = require('fs');
const path = require('path');

const backendNodeModules = path.resolve(__dirname, '../../../backend/node_modules');
if (!module.paths.includes(backendNodeModules)) {
  module.paths.unshift(backendNodeModules);
}

const mongoose = require('mongoose');
const { createTestEnvironment } = require('../../../backend/src/testing/testEnvironment');
const { seedDataset } = require('../datasets/seed');

async function testDataset(size) {
  const env = await createTestEnvironment({ name: `db_scale_${size}` });
  const manifest = await seedDataset(size);
  const ClientProfile = require('../../../backend/src/models/ClientProfile');
  const Attendance = require('../../../backend/src/models/Attendance');
  const Invoice = require('../../../backend/src/models/Invoice');
  const Payment = require('../../../backend/src/models/Payment');

  const tid = new mongoose.Types.ObjectId(manifest.tenants[0].tenantId);

  const q1 = await ClientProfile.find({ tenantId: tid, status: 'ACTIVE' }).limit(20).explain('executionStats');
  const q2 = await Attendance.find({ tenantId: tid }).sort({ checkInTime: -1 }).limit(50).explain('executionStats');
  const q3 = await Invoice.find({ tenantId: tid, status: 'PARTIALLY_PAID' }).limit(20).explain('executionStats');
  const q4 = await Payment.aggregate([
    { $match: { tenantId: tid, paymentStatus: 'COMPLETED' } },
    { $group: { _id: '$branchId', total: { $sum: '$amount' } } },
  ]).explain('executionStats');

  const dbStats = await mongoose.connection.db.stats();
  const pickStats = (e, { requireNonEmpty = false } = {}) => {
    const es = e.executionStats || {};
    const stage = e.queryPlanner?.winningPlan?.stage || e.queryPlanner?.winningPlan?.inputStage?.stage || 'AGG';
    const nReturned = es.nReturned ?? 0;
    if (requireNonEmpty && nReturned === 0) {
      throw new Error(`Invalid DB scalability benchmark: query returned 0 documents (stage=${stage})`);
    }
    return {
      executionTimeMillis: es.executionTimeMillis,
      totalDocsExamined: es.totalDocsExamined,
      totalKeysExamined: es.totalKeysExamined,
      nReturned,
      winningStage: stage,
    };
  };

  const result = {
    datasetSize: size,
    seedDurationMs: manifest.seedDurationMs,
    dbStats: {
      objects: dbStats.objects,
      dataSizeMB: +(dbStats.dataSize / 1048576).toFixed(2),
      storageSizeMB: +(dbStats.storageSize / 1048576).toFixed(2),
      indexSizeMB: +(dbStats.indexSize / 1048576).toFixed(2),
    },
    queries: {
      clientListing: pickStats(q1, { requireNonEmpty: true }),
      attendanceHistory: pickStats(q2, { requireNonEmpty: true }),
      pendingInvoices: pickStats(q3, { requireNonEmpty: true }),
      paymentAggregation: pickStats(q4),
    },
  };

  await env.cleanup();
  return result;
}

async function main() {
  const size = process.argv[2] || 'small';
  const outPath = path.resolve(__dirname, '../results/db_scalability_results.json');
  let existing = { results: [] };
  if (fs.existsSync(outPath)) {
    try { existing = JSON.parse(fs.readFileSync(outPath, 'utf8')); } catch {}
  }
  const r = await testDataset(size);
  existing.results = existing.results.filter((x) => x.datasetSize !== size);
  existing.results.push(r);
  fs.writeFileSync(outPath, JSON.stringify(existing, null, 2));
  console.log(JSON.stringify(r, null, 2));
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
