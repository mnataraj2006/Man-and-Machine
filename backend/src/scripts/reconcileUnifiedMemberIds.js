#!/usr/bin/env node
/**
 * Idempotent CLI for Unified Member ID & Biometric User ID Reconciliation.
 *
 * Usage:
 *   node src/scripts/reconcileUnifiedMemberIds.js --dry-run [--tenant <tenantId>]
 *   node src/scripts/reconcileUnifiedMemberIds.js --apply [--tenant <tenantId>]
 *   node src/scripts/reconcileUnifiedMemberIds.js --rollback <backupDir>
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const {
  reconcileTenantIds,
  rollbackReconciliation,
} = require('../services/memberIdReconciliationService');

const parseArgs = (argv) => {
  const args = { dryRun: true, apply: false, tenantId: null, rollback: null, reportPath: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') {
      args.apply = true;
      args.dryRun = false;
    } else if (a === '--dry-run') {
      args.apply = false;
      args.dryRun = true;
    } else if (a === '--tenant' && argv[i + 1]) {
      args.tenantId = argv[i + 1];
      i += 1;
    } else if (a === '--rollback' && argv[i + 1]) {
      args.rollback = argv[i + 1];
      i += 1;
    } else if (a === '--report' && argv[i + 1]) {
      args.reportPath = argv[i + 1];
      i += 1;
    }
  }
  return args;
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await connectDB();

  try {
    let result;
    if (args.rollback) {
      result = await rollbackReconciliation({ backupDir: path.resolve(args.rollback) });
      console.log('Rollback completed:', JSON.stringify(result, null, 2));
    } else {
      result = await reconcileTenantIds({
        tenantId: args.tenantId,
        apply: args.apply,
      });
      console.log(`Reconciliation (${result.mode}) summary:`, JSON.stringify(result.summary, null, 2));
      if (result.backupDir) {
        console.log(`Backup written to: ${result.backupDir}`);
      }
      if (args.reportPath) {
        fs.writeFileSync(path.resolve(args.reportPath), JSON.stringify(result, null, 2));
        console.log(`Report written to: ${args.reportPath}`);
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('Reconciliation failed:', err);
  process.exit(1);
});
