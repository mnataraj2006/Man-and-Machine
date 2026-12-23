/**
 * Dry-run-by-default utility to inspect and optionally enqueue missing
 * MIGRATION_BIOMETRIC_PROVISION outbox events for migrated enrollments
 * that have no active BiometricDeviceSyncJob.
 *
 * Usage:
 *   node src/scripts/repairMissingMigrationBiometricOutbox.js [--tenantId=<id>] [--execute]
 */
require('dotenv').config();
const mongoose = require('mongoose');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const OutboxEvent = require('../models/OutboxEvent');
const { runWithSystemTenantContext } = require('../utils/tenantContext');

const args = process.argv.slice(2);
const execute = args.includes('--execute');
const tenantArg = args.find((a) => a.startsWith('--tenantId='));
const targetTenantId = tenantArg ? tenantArg.split('=')[1].trim() : null;

async function main() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error('MONGODB_URI is required');
  await mongoose.connect(uri);

  const filter = {
    enrollmentOrigin: { $in: ['MIGRATED_NEW', 'MIGRATED_EXISTING'] },
    status: { $ne: 'REVOKED' },
    assignedDeviceId: { $ne: null },
    biometricUserId: { $nin: ['', null] },
    ...(targetTenantId ? { tenantId: new mongoose.Types.ObjectId(targetTenantId) } : {}),
  };

  const candidates = await BiometricEnrollment.find(filter)
    .select('_id tenantId branchId assignedDeviceId subjectType clientProfileId employeeId biometricUserId deviceUserSyncJobId')
    .lean();

  let missingCount = 0;
  let enqueuedCount = 0;
  const sample = [];

  for (const enr of candidates) {
    if (!enr.tenantId || !enr.assignedDeviceId) continue;
    const activeJob = await BiometricDeviceSyncJob.findOne({
      tenantId: enr.tenantId,
      enrollmentId: enr._id,
      deviceId: enr.assignedDeviceId,
      biometricUserId: enr.biometricUserId,
      status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED', 'VERIFIED'] },
    })
      .select('_id')
      .lean();
    if (activeJob) continue;

    const device = await BiometricDevice.findOne({ _id: enr.assignedDeviceId, tenantId: enr.tenantId })
      .select('_id isActive')
      .lean();
    if (!device || device.isActive === false) continue;

    missingCount += 1;
    const subjectType = enr.subjectType === 'EMPLOYEE' ? 'EMPLOYEE' : 'CLIENT';
    const subjectId = subjectType === 'EMPLOYEE' ? enr.employeeId : enr.clientProfileId;
    if (!subjectId) continue;

    const idempotencyKey = `repair-bio-prov:${String(enr.assignedDeviceId)}:${subjectType}:${String(subjectId)}:${String(enr.biometricUserId).trim()}`;
    if (sample.length < 10) {
      sample.push({
        tenantId: String(enr.tenantId),
        enrollmentId: String(enr._id),
        subjectType,
        subjectId: String(subjectId),
        deviceId: String(enr.assignedDeviceId),
        biometricUserId: String(enr.biometricUserId),
      });
    }

    if (execute) {
      await runWithSystemTenantContext(enr.tenantId, 'repair-migration-bio-outbox', async () => {
        await OutboxEvent.updateOne(
          {
            tenantId: enr.tenantId,
            eventType: 'MIGRATION_BIOMETRIC_PROVISION',
            idempotencyKey,
          },
          {
            $setOnInsert: {
              tenantId: enr.tenantId,
              eventType: 'MIGRATION_BIOMETRIC_PROVISION',
              entityType: subjectType === 'EMPLOYEE' ? 'Employee' : 'ClientProfile',
              entityId: subjectId,
              idempotencyKey,
              payload: {
                sessionId: null,
                subjectType,
                clientProfileId: subjectType === 'CLIENT' ? String(subjectId) : null,
                employeeId: subjectType === 'EMPLOYEE' ? String(subjectId) : null,
                branchId: String(enr.branchId),
                deviceId: String(enr.assignedDeviceId),
                biometricUserId: String(enr.biometricUserId).trim(),
                actorUserId: null,
                repairSource: 'repairMissingMigrationBiometricOutbox',
              },
              status: 'PENDING',
              attemptCount: 0,
              maxAttempts: 5,
              nextRetryAt: new Date(),
              leaseExpiresAt: null,
              lockedBy: '',
              lastError: '',
              completedAt: null,
            },
          },
          { upsert: true }
        );
      });
      enqueuedCount += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: execute ? 'EXECUTE' : 'DRY_RUN',
        tenantFilter: targetTenantId || 'ALL',
        candidatesScanned: candidates.length,
        missingActiveSyncJob: missingCount,
        enqueuedOutboxEvents: enqueuedCount,
        sample,
      },
      null,
      2
    )
  );

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('repairMissingMigrationBiometricOutbox failed:', err);
  process.exit(1);
});
