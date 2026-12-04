const mongoose = require('mongoose');
const Tenant = require('../models/Tenant');
const WebsiteContent = require('../models/WebsiteContent');

async function run({ dryRun = true, tenantId = '', contentId = '' } = {}) {
  const col = WebsiteContent.collection;
  const unowned = await col.find({ $or: [{ tenantId: null }, { tenantId: { $exists: false } }] }).toArray();
  const mapping = new Map();
  const unresolved = [];
  for (const doc of unowned) {
    if (contentId && String(doc._id) !== String(contentId)) continue;
    if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId)) {
      unresolved.push({ contentId: String(doc._id), key: doc.key || 'main', reason: 'Explicit tenant selection required.' });
      continue;
    }
    const tenant = await Tenant.findOne({ _id: tenantId }).select('_id status').lean();
    if (!tenant) {
      unresolved.push({ contentId: String(doc._id), key: doc.key || 'main', reason: 'Selected tenant does not exist.' });
      continue;
    }
    const collision = await col.findOne({ tenantId: tenant._id, key: doc.key || 'main' });
    if (collision) {
      unresolved.push({ contentId: String(doc._id), tenantId, reason: `Tenant already has content ${String(collision._id)} for this key.` });
      continue;
    }
    mapping.set(String(doc._id), tenant._id);
  }
  if (!dryRun && unresolved.length) throw new Error(`Refusing migration with ${unresolved.length} unresolved mapping conflict(s).`);
  if (!dryRun) {
    for (const [id, owner] of mapping) {
      const result = await col.updateOne({ _id: new mongoose.Types.ObjectId(id), $or: [{ tenantId: null }, { tenantId: { $exists: false } }] }, { $set: { tenantId: owner } });
      if (result.modifiedCount !== 1) throw new Error(`Content ${id} changed during migration.`);
    }
  }
  return { documentsInspected: unowned.length, contentIdFilter: contentId || null, tenantId: tenantId || null, assignedCount: mapping.size, unresolved, dryRun, mutated: !dryRun && mapping.size > 0 };
}

module.exports = { run };
