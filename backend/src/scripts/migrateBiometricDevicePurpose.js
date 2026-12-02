/**
 * Idempotent migration for existing BiometricDevice records:
 * - Sets devicePurpose = 'CHECK_IN' on any device missing devicePurpose.
 * - Preserves all attendance records, PIN mappings, templates, and branch mappings.
 * - Never creates checkout devices automatically.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const BiometricDevice = require('../models/BiometricDevice');

async function migrateBiometricDevicePurpose() {
  const result = await BiometricDevice.updateMany(
    {
      $or: [
        { devicePurpose: { $exists: false } },
        { devicePurpose: null },
        { devicePurpose: '' },
      ],
    },
    { $set: { devicePurpose: 'CHECK_IN' } }
  );
  return {
    matchedCount: result.matchedCount || 0,
    modifiedCount: result.modifiedCount || 0,
  };
}

if (require.main === module) {
  (async () => {
    try {
      await connectDB();
      const res = await migrateBiometricDevicePurpose();
      console.log('[MIGRATION] BiometricDevice devicePurpose migration complete:', res);
    } catch (err) {
      console.error('[MIGRATION] Failed:', err.message);
      process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
    }
  })();
}

module.exports = { migrateBiometricDevicePurpose };
