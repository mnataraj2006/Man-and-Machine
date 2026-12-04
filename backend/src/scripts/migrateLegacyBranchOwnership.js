const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Branch = require('../models/Branch');
const Tenant = require('../models/Tenant');

const DEPENDENCIES = [
  ['User', 'branchId'], ['ClientProfile', 'branchId'], ['Membership', 'branchId'],
  ['MembershipPlan', 'branchId'], ['Payment', 'branchId'], ['Invoice', 'branchId'],
  ['Attendance', 'branchId'], ['Employee', 'branchId'], ['TrainerProfile', 'branchId'],
  ['BiometricDevice', 'branchId'], ['BiometricUserMapping', 'branchId'], ['BiometricEnrollment', 'branchId'],
];

const dependencyTenantField = {
  User: 'tenantId', ClientProfile: 'tenantId', Membership: 'tenantId', MembershipPlan: 'tenantId',
  Payment: 'tenantId', Invoice: 'tenantId', Attendance: 'tenantId', Employee: 'tenantId',
  TrainerProfile: 'tenantId', BiometricDevice: 'tenantId', BiometricUserMapping: 'tenantId',
  BiometricEnrollment: 'tenantId',
};

async function run({ mappingPath, dryRun = true }) {
  if (!mappingPath) throw new Error('Pass --mapping=<JSON file> containing explicit branchId-to-tenantId ownership approvals.');
  const mappings = JSON.parse(fs.readFileSync(path.resolve(mappingPath), 'utf8'));
  const unresolved = await Branch.collection.find({ $or: [{ tenantId: null }, { tenantId: { $exists: false } }] }, { projection: { _id: 1 } }).toArray();
  if (!Array.isArray(mappings)) throw new Error('Mapping file must be a JSON array.');
  const results = [];
  const seen = new Set();
  for (const mapping of mappings) {
    const branchId = String(mapping.branchId || '');
    const tenantId = String(mapping.tenantId || '');
    if (!mongoose.Types.ObjectId.isValid(branchId) || !mongoose.Types.ObjectId.isValid(tenantId) || !mapping.confirmedBy || String(mapping.confirmedBy).trim().length < 3) {
      throw new Error('Each mapping requires valid branchId, tenantId, and named administrative confirmation in confirmedBy.');
    }
    if (seen.has(branchId)) throw new Error(`Duplicate mapping for branch ${branchId}.`);
    seen.add(branchId);
    const [branch, tenant] = await Promise.all([
      Branch.collection.findOne({ _id: new mongoose.Types.ObjectId(branchId) }),
      Tenant.collection.findOne({ _id: new mongoose.Types.ObjectId(tenantId) }),
    ]);
    if (!branch) throw new Error(`Branch ${branchId} does not exist.`);
    if (!tenant) throw new Error(`Tenant ${tenantId} does not exist.`);
    if (branch.tenantId && String(branch.tenantId) !== tenantId) throw new Error(`Branch ${branchId} already belongs to another tenant.`);
    const dependentCounts = {};
    const conflicts = [];
    const unownedDependents = [];
    for (const [name, field] of DEPENDENCIES) {
      const Model = mongoose.models[name] || require(`../models/${name}`);
      const rows = await Model.find({ [field]: branch._id }).select(`_id ${dependencyTenantField[name]}`).lean();
      dependentCounts[name] = rows.length;
      for (const row of rows) {
        const relatedTenant = row[dependencyTenantField[name]];
        if (relatedTenant && String(relatedTenant) !== tenantId) conflicts.push({ model: name, recordId: String(row._id), tenantId: String(relatedTenant) });
        else if (!relatedTenant) unownedDependents.push({ model: name, recordId: row._id });
      }
    }
    if (conflicts.length) throw new Error(`Dependent tenant ownership conflicts for branch ${branchId}: ${JSON.stringify(conflicts)}`);
    results.push({ branchId, tenantId, confirmedBy: mapping.confirmedBy, dependentCounts, dependentTenantAssignments: unownedDependents.length, unownedDependents, status: branch.tenantId ? 'ALREADY_OWNED' : dryRun ? 'READY' : 'MIGRATED' });
  }
  if (!dryRun) {
    for (const result of results) {
      for (const [name] of DEPENDENCIES) {
        const records = result.unownedDependents.filter((r) => r.model === name);
        if (!records.length) continue;
        const Model = mongoose.models[name] || require(`../models/${name}`);
        const update = await Model.collection.updateMany(
          { _id: { $in: records.map((r) => r.recordId) }, $or: [{ [dependencyTenantField[name]]: null }, { [dependencyTenantField[name]]: { $exists: false } }] },
          { $set: { [dependencyTenantField[name]]: new mongoose.Types.ObjectId(result.tenantId) } }
        );
        if (update.modifiedCount !== records.length) throw new Error(`Dependent ownership changed during migration for ${name} on branch ${result.branchId}; stop and reconcile.`);
      }
      if (result.status !== 'MIGRATED') continue;
      const update = await Branch.collection.updateOne(
        { _id: new mongoose.Types.ObjectId(result.branchId), $or: [{ tenantId: null }, { tenantId: { $exists: false } }] },
        { $set: { tenantId: new mongoose.Types.ObjectId(result.tenantId) } }
      );
      if (update.modifiedCount !== 1) {
        const current = await Branch.collection.findOne({ _id: new mongoose.Types.ObjectId(result.branchId) }, { projection: { tenantId: 1 } });
        if (String(current?.tenantId || '') !== result.tenantId) throw new Error(`Branch ownership changed during migration for ${result.branchId}; stop and reconcile.`);
      }
    }
  }
  const report = { generatedAt: new Date().toISOString(), dryRun, mappingsReviewed: results.length, unresolvedUnmapped: unresolved.length - results.filter((r) => r.status !== 'ALREADY_OWNED').length, unresolvedBranchIds: unresolved.map((b) => String(b._id)).filter((id) => !seen.has(id)), results };
  return report;
}

if (require.main === module) {
  const mappingArg = process.argv.find((x) => x.startsWith('--mapping='));
  const mappingPath = mappingArg?.slice('--mapping='.length);
  const apply = process.argv.includes('--apply');
  const mongoUri = process.env.MONGODB_URI || '';
  const mongoHost = (() => { try { return new URL(mongoUri).hostname; } catch { return ''; } })();
  if (!mongoUri || !process.env.MONGODB_DB_NAME) {
    console.error('Refusing migration without explicit MONGODB_URI and MONGODB_DB_NAME.');
    process.exit(1);
  }
  if (apply && (process.env.NODE_ENV === 'production' || !['127.0.0.1', 'localhost'].includes(mongoHost)) && !process.argv.includes('--confirm-production')) {
    console.error('Refusing remote/production branch migration without --confirm-production.');
    process.exit(1);
  }
  if (apply && !process.argv.includes('--confirm-ownership-mapping')) {
    console.error('Refusing mutation without --apply --confirm-ownership-mapping.');
    process.exit(1);
  }
  connectDB().then(() => run({ mappingPath, dryRun: !apply })).then((report) => {
    console.log(JSON.stringify(report, null, 2));
    return mongoose.disconnect();
  }).catch((error) => {
    console.error('Legacy branch ownership migration failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { run, DEPENDENCIES, dependencyTenantField };
