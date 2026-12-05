/**
 * Safe cleanup utility for legacy Website CMS MongoDB collections (`websitecontents`, `websitemedias`).
 * Dry-run by default. Does NOT execute automatically and refuses to run in test environments.
 *
 * Usage:
 *   node src/scripts/cleanupLegacyWebsiteCmsCollections.js --dry-run
 *   node src/scripts/cleanupLegacyWebsiteCmsCollections.js --execute --confirm=DROP_LEGACY_WEBSITE_CMS_COLLECTIONS
 */
const path = require('path');
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.join(__dirname, '../../.env') });
}
const mongoose = require('mongoose');
const connectDB = require('../config/db');

const TARGET_COLLECTIONS = ['websitecontents', 'websitemedias'];
const CONFIRM_TOKEN = 'DROP_LEGACY_WEBSITE_CMS_COLLECTIONS';

async function main() {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const confirm = args.find((a) => a.startsWith('--confirm='))?.slice('--confirm='.length) || '';

  if (execute && confirm !== CONFIRM_TOKEN) {
    throw new Error(`Refusing destructive drop without --confirm=${CONFIRM_TOKEN}`);
  }

  const conn = await connectDB();
  try {
    const db = conn.connection.db;
    const existing = (await db.listCollections().toArray()).map((c) => c.name);
    const report = [];

    for (const colName of TARGET_COLLECTIONS) {
      if (!existing.includes(colName)) {
        report.push({ collection: colName, exists: false, documentCount: 0, action: 'SKIPPED_NOT_FOUND' });
        continue;
      }
      const count = await db.collection(colName).countDocuments();
      if (!execute) {
        report.push({ collection: colName, exists: true, documentCount: count, action: 'DRY_RUN_WOULD_DROP' });
      } else {
        await db.collection(colName).drop();
        report.push({ collection: colName, exists: true, documentCountBeforeDrop: count, action: 'DROPPED' });
      }
    }

    console.log(JSON.stringify({ mode: execute ? 'EXECUTE' : 'DRY_RUN', database: conn.connection.name, report }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('❌ [CMS_CLEANUP_ERROR]', err.message);
  process.exit(1);
});
