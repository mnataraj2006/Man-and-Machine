const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const ClientSequence = require('../models/ClientSequence');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');
const MembershipPlan = require('../models/MembershipPlan');
const MigrationSession = require('../models/MigrationSession');
const MigrationJob = require('../models/MigrationJob');

const { parseMigrationFile } = require('../services/migrationParserService');
const { suggestColumnMappings } = require('../services/migrationColumnMapperService');
const { stageAndReconcileSourceRows } = require('../services/migrationReconciliationService');
const { generateMigrationPreview, approveMigrationSession } = require('../services/migrationExecutionService');
const {
  getMigrationExecutionAvailability,
  enqueueMigrationJob,
  claimAndExecuteMigrationJob,
  processNextFallbackJob,
} = require('../services/migrationJobRunnerService');

function buildAnonymized222Csv() {
  const plans = [
    ...Array(184).fill('WEIGHT TRAINING 1 MONTH'),
    ...Array(16).fill('WEIGHT TRAINING 6 MONTH'),
    ...Array(14).fill('FITNESS 12M'),
    ...Array(7).fill('WEIGHT TRAINING 3 MONTH'),
    'PERSONAL TRAINING  1 MONTH',
  ];
  const lines = [
    'Members Report',
    'MEMBER ID,MEMBER NAME,GENDER,CONTACT,GROUP,MEMBERSHIP,START DATE,END DATE,TRAINER,REMARK',
  ];
  for (let i = 0; i < 222; i += 1) {
    lines.push(
      `EXT-${1000 + i},Demo Member ${i + 1},${i % 2 === 0 ? 'M' : 'F'},98765${String(10000 + i)},General,${plans[i]},04-Dec-2026,04-Jan-2027,Coach A,Migrated`
    );
  }
  lines.push('Number of records: 222');
  return Buffer.from(lines.join('\n'), 'utf8');
}

test('1. MongoDB persistent migration fallback executes 222-member migration, prevents duplicates, and recovers interrupted jobs', async () => {
  const prevRedisEnabled = process.env.QUEUE_REDIS_ENABLED;
  const prevRedisUrl = process.env.QUEUE_REDIS_URL;
  const prevRemoteSync = process.env.BIOMETRIC_REMOTE_USER_SYNC;
  process.env.QUEUE_REDIS_ENABLED = 'false';
  delete process.env.QUEUE_REDIS_URL;
  process.env.BIOMETRIC_REMOTE_USER_SYNC = 'true';

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const avail = getMigrationExecutionAvailability();
    assert.equal(avail.available, true);
    assert.equal(avail.mode, 'MONGODB_FALLBACK');

    await MigrationJob.init();
    const tenant = await Tenant.create({ name: 'Fallback Test Gym', slug: `fb-gym-${Date.now()}` });
    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const plan = await SaasPlan.create({
      code: `FB_PRO_${Date.now()}`,
      name: 'Fallback Pro',
      slug: `fallback-pro-${Date.now()}`,
      pricing: { monthly: 2999, quarterly: 8499, annual: 29990 },
      enabledFeatures: [
        'GYM_ADMINISTRATION',
        'CLIENT_MANAGEMENT',
        'MEMBERSHIP_MANAGEMENT',
        'ATTENDANCE_TRACKING',
        'BIOMETRIC_INTEGRATION',
        'MIGRATION_CENTER',
      ],
      limits: { maxBranches: -1, maxActiveMembers: -1, maxEmployees: -1, maxBiometricDevices: -1 },
      status: 'PUBLISHED',
    });
    await SaasSubscription.create({
      tenantId: tenant._id,
      planId: plan._id,
      subscriptionNumber: `SUB-FB-${Date.now()}`,
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
    });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', city: 'Chennai' });
    await ClientSequence.ensureSequenceFloor({
      seqId: `${tenant._id}:member_numeric`,
      tenantId: tenant._id,
      sequenceKey: 'member_numeric',
      minSequence: 105,
    });

    const offlineDev = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 101,
      deviceName: 'Offline Entrance',
      serialNumber: 'OFF-101',
      devicePurpose: 'CHECK_IN',
      supportsRemoteEnrollment: true,
      status: 'OFFLINE',
      isActive: true,
    });
    const onlineDev = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 102,
      deviceName: 'Online Exit',
      serialNumber: 'ON-102',
      devicePurpose: 'CHECK_OUT',
      supportsRemoteEnrollment: true,
      status: 'ONLINE',
      isActive: true,
    });

    const parsed = await parseMigrationFile({
      buffer: buildAnonymized222Csv(),
      originalName: 'anonymized-222.csv',
      category: 'MEMBERS',
    });
    assert.equal(parsed.rows.length, 222);

    const mapping = suggestColumnMappings({
      category: 'MEMBERS',
      headers: parsed.headers,
      sampleRows: parsed.rows.slice(0, 3),
    });
    assert.equal(mapping.mappedCount, 10);

    const session = await MigrationSession.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Fallback 222 Test',
      scenario: 'SOFTWARE_AND_DEVICE',
      config: {
        destinationBranchId: branch._id,
        selectedDeviceIds: [offlineDev._id, onlineDev._id],
        syncBiometricsAfterMigration: true,
        biometricMode: 'MEMBER_ONLY',
      },
      columnMappings: { src1: mapping.mappings },
    });

    await stageAndReconcileSourceRows({
      session,
      sourceId: 'src1',
      category: 'MEMBERS',
      rows: parsed.rows,
      mapping: mapping.mappings,
    });
    await generateMigrationPreview({ sessionId: session._id, tenantId: tenant._id });
    await approveMigrationSession({ sessionId: session._id, tenantId: tenant._id });

    // Enqueue twice concurrently (repeated confirmation) -> only 1 MigrationJob created
    const [d1, d2] = await Promise.all([
      enqueueMigrationJob({ sessionId: session._id, tenantId: tenant._id, batchSize: 100, autoStartFallback: false }),
      enqueueMigrationJob({ sessionId: session._id, tenantId: tenant._id, batchSize: 100, autoStartFallback: false }),
    ]);
    assert.equal(d1.queuedVia, 'MONGODB_FALLBACK');
    assert.equal(d1.alreadyQueued || d2.alreadyQueued, true);
    assert.equal(await MigrationJob.countDocuments({ sessionId: session._id }), 1);

    // Concurrent worker claim lock: only 1 worker wins the claim
    const [claimA, claimB] = await Promise.all([
      claimAndExecuteMigrationJob({ migrationJobId: d1.job._id, ownerId: 'worker-A' }),
      claimAndExecuteMigrationJob({ migrationJobId: d1.job._id, ownerId: 'worker-B' }),
    ]);
    const wonCount = [claimA, claimB].filter((c) => c.claimed).length;
    assert.equal(wonCount, 1);

    // Verify 222 members (sequential IDs 106..327), 222 memberships, 5 plans, and pending device commands
    assert.equal(await ClientProfile.countDocuments({ tenantId: tenant._id }), 222);
    assert.equal(await Membership.countDocuments({ tenantId: tenant._id }), 222);
    assert.equal(await MembershipPlan.countDocuments({ tenantId: tenant._id }), 5);
    assert.ok((await BiometricDeviceCommand.countDocuments({ tenantId: tenant._id, status: 'PENDING' })) > 0);

    // Normal registration continues sequentially from 328
    const walkin = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Walkin After Migration',
      phone: '9999900001',
    });
    assert.equal(walkin.clientId, '328');

    // Interrupted job recovery test: simulate a crashed worker with expired lease
    const session2 = await MigrationSession.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Interrupted Recovery Test',
      scenario: 'SOFTWARE_ONLY',
      status: 'APPROVED',
      config: { destinationBranchId: branch._id },
    });
    const expiredJob = await MigrationJob.create({
      tenantId: tenant._id,
      sessionId: session2._id,
      status: 'RUNNING',
      dispatchMode: 'BULLMQ',
      leaseOwnerId: 'crashed-worker',
      leaseExpiresAt: new Date(Date.now() - 60000),
    });
    const recovered = await processNextFallbackJob();
    assert.equal(recovered.claimed, true);
    const updatedJob = await MigrationJob.findById(expiredJob._id).lean();
    assert.equal(updatedJob.status, 'COMPLETED');
  } finally {
    if (prevRedisEnabled === undefined) delete process.env.QUEUE_REDIS_ENABLED;
    else process.env.QUEUE_REDIS_ENABLED = prevRedisEnabled;
    if (prevRedisUrl === undefined) delete process.env.QUEUE_REDIS_URL;
    else process.env.QUEUE_REDIS_URL = prevRedisUrl;
    if (prevRemoteSync === undefined) delete process.env.BIOMETRIC_REMOTE_USER_SYNC;
    else process.env.BIOMETRIC_REMOTE_USER_SYNC = prevRemoteSync;
    await mongoose.disconnect();
    await mongod.stop();
  }
});
