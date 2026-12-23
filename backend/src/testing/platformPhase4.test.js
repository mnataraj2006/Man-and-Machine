const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  const env = await createTestEnvironment({ name: 'platform_phase4' });

  const User = require('../models/User');
  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const ClientProfile = require('../models/ClientProfile');
  const BiometricDevice = require('../models/BiometricDevice');
  const BridgeRegistration = require('../models/BridgeRegistration');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const PlatformAuditLog = require('../models/PlatformAuditLog');
  const p4 = require('../services/platformPhase4Service');

  try {
    const owner = await User.create({
      name: 'PO Phase 4',
      email: 'po4@gymos.test',
      phone: '9000000001',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });

    const tenantA = await Tenant.create({ name: 'Iron Fleet A', slug: 'iron-fleet-a', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Iron Fleet B', slug: 'iron-fleet-b', status: 'ACTIVE' });
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main A', code: 'MA', city: 'Chennai', address: '1 A St' });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Main B', code: 'MB', city: 'Madurai', address: '2 B St' });

    const bridgeA = await BridgeRegistration.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      bridgeId: 'BRG-A-01',
      bridgeName: 'Bridge A',
      credentialHash: 'secret-hash-must-never-leak',
      status: 'ACTIVE',
      softwareVersion: '2.0.1',
      lastHeartbeatAt: new Date(),
    });
    const bridgeRevoked = await BridgeRegistration.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      bridgeId: 'BRG-REV-01',
      bridgeName: 'Revoked Bridge',
      credentialHash: 'secret-hash-revoked',
      status: 'REVOKED',
      softwareVersion: '1.9.0',
    });
    const bridgeB = await BridgeRegistration.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      bridgeId: 'BRG-B-01',
      bridgeName: 'Bridge B',
      credentialHash: 'secret-hash-b',
      status: 'ACTIVE',
      softwareVersion: '2.1.0',
      lastHeartbeatAt: new Date(),
    });

    // Devices: 1 online, 1 cross-tenant bridge issue, 1 revoked bridge issue, 1 disabled
    await BiometricDevice.create([
      {
        deviceId: 1,
        tenantId: tenantA._id,
        branchId: branchA._id,
        bridgeId: bridgeA._id,
        deviceName: 'X2008 Online',
        serialNumber: 'SN-A-001',
        status: 'ONLINE',
        isActive: true,
        lastDeviceHeartbeatAt: new Date(),
        lastSeenAt: new Date(),
      },
      {
        deviceId: 2,
        tenantId: tenantA._id,
        branchId: branchA._id,
        bridgeId: bridgeB._id, // cross-tenant!
        deviceName: 'X2008 CrossTenant',
        serialNumber: 'SN-A-002',
        status: 'OFFLINE',
        isActive: true,
      },
      {
        deviceId: 3,
        tenantId: tenantA._id,
        branchId: branchA._id,
        bridgeId: bridgeRevoked._id, // revoked!
        deviceName: 'X2008 RevokedBridge',
        serialNumber: 'SN-A-003',
        status: 'OFFLINE',
        isActive: true,
      },
      {
        deviceId: 4,
        tenantId: tenantA._id,
        branchId: branchA._id,
        deviceName: 'X2008 Disabled',
        serialNumber: 'SN-A-004',
        status: 'DISABLED',
        isActive: false,
      },
    ]);

    // 1. 4A Fleet overview & connectivity states
    console.log('1. Testing 4A fleet overview & connectivity...');
    const fleet = await p4.getFleetOverview();
    assert.strictEqual(fleet.counts.totalDevices, 4);
    assert.strictEqual(fleet.counts.online, 1);
    assert.strictEqual(fleet.counts.disabled, 1);
    assert.strictEqual(fleet.counts.neverConnected, 2);
    assert.strictEqual(fleet.physicalHardwareAcceptance, 'PHYSICAL_ACCEPTANCE_REQUIRED');
    console.log('   ✓ 4A fleet overview verified.');

    // 2. 4B GymOS Connect governance & secret redaction (authoritative v2.0.9)
    console.log('2. Testing 4B GymOS Connect governance & association audit...');
    const connect = await p4.getConnectFleetOverview();
    assert.strictEqual(connect.governance.recommendedVersion, '2.0.9');
    assert.strictEqual(connect.installations.length, 3);
    assert.ok(!JSON.stringify(connect).includes('secret-hash-must-never-leak'), 'credentialHash must never be exposed');
    assert.ok(connect.associationIssues.some((i) => i.type === 'CROSS_TENANT_BRIDGE'));
    assert.ok(connect.associationIssues.some((i) => i.type === 'REVOKED_BRIDGE'));
    const brgAView = connect.installations.find((b) => b.bridgeId === 'BRG-A-01');
    assert.strictEqual(brgAView.connectivityStatus, 'ONLINE');
    assert.strictEqual(brgAView.compatibilityStatus, 'UPDATE_AVAILABLE');
    const brgBView = connect.installations.find((b) => b.bridgeId === 'BRG-B-01');
    assert.strictEqual(brgBView.compatibilityStatus, 'CURRENT');
    const brgRevView = connect.installations.find((b) => b.bridgeId === 'BRG-REV-01');
    assert.strictEqual(brgRevView.compatibilityStatus, 'REVOKED');
    console.log('   ✓ 4B Connect governance verified.');

    // 3. 4C Enrollment reconciliation (device-assigned PIN conflicts only, no template exposure)
    console.log('3. Testing 4C enrollment reconciliation...');
    const onlineDev = await BiometricDevice.findOne({ serialNumber: 'SN-A-001' }).lean();
    await BiometricEnrollment.create([
      {
        tenantId: tenantA._id,
        branchId: branchA._id,
        assignedDeviceId: onlineDev._id,
        subjectType: 'EMPLOYEE',
        biometricUserId: 'EMP001',
        enrollmentOrigin: 'MIGRATED_EXISTING',
        existingEnrollmentVerificationStatus: 'DETECTED_UNVERIFIED',
      },
      {
        tenantId: tenantA._id,
        branchId: branchA._id,
        assignedDeviceId: onlineDev._id,
        subjectType: 'EMPLOYEE',
        biometricUserId: 'EMP001',
        enrollmentOrigin: 'NEW_ENROLLMENT',
        existingEnrollmentVerificationStatus: 'VERIFIED',
      },
      {
        tenantId: tenantA._id,
        branchId: branchA._id,
        assignedDeviceId: null, // unassigned must NOT trigger device PIN conflict
        subjectType: 'EMPLOYEE',
        biometricUserId: 'EMP999',
        enrollmentOrigin: 'NEW_ENROLLMENT',
      },
      {
        tenantId: tenantA._id,
        branchId: branchA._id,
        assignedDeviceId: null,
        subjectType: 'EMPLOYEE',
        biometricUserId: 'EMP999',
        enrollmentOrigin: 'NEW_ENROLLMENT',
      },
    ]);
    const recon = await p4.getEnrollmentReconciliation({ tenantId: tenantA._id });
    assert.strictEqual(recon.rawTemplatesExposed, false);
    assert.strictEqual(recon.unverifiedExistingCount, 1);
    assert.strictEqual(recon.pinConflictCount, 1, 'Only assigned device-level duplicate PINs should conflict');
    console.log('   ✓ 4C enrollment reconciliation verified.');

    // 4. 4D Migration governance & PO-14 tenant storage summary
    console.log('4. Testing 4D migration governance & PO-14 storage summary...');
    await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Member One',
      email: 'm1@fleet.test',
      phone: '9111111111',
      clientId: 'FA-001',
    });
    const migrations = await p4.listPlatformMigrations({ tenantId: tenantA._id });
    assert.strictEqual(migrations.total, 0);
    const storage = await p4.getTenantStorageAndLifecycleSummary(tenantA._id);
    assert.strictEqual(storage.measurementMethod, 'COUNT_BASED_SHARED_CLUSTER');
    assert.strictEqual(storage.exactDiskBytesAvailable, false);
    assert.strictEqual(storage.counts.members, 1);
    assert.strictEqual(storage.counts.enrollments, 4);
    console.log('   ✓ 4D migration & storage summary verified.');

    // 5. 4E Device incidents & durable acknowledgment
    console.log('5. Testing 4E device incidents summary & acknowledgment...');
    const inc = await p4.getDeviceIncidentsSummary();
    assert.ok(inc.incidentCount >= 2);
    // Unknown incident ID rejected with 404
    const badIncErr = await p4
      .acknowledgeDeviceIncident({ incidentId: 'does-not-exist', reason: 'test', actorUser: owner })
      .catch((e) => e);
    assert.strictEqual(badIncErr.statusCode, 404);
    const ackRes = await p4.acknowledgeDeviceIncident({
      incidentId: inc.incidents[0].id,
      reason: 'Operator investigating bridge association',
      actorUser: owner,
    });
    assert.strictEqual(ackRes.resolved, false, 'Acknowledging must not claim incident resolved');
    assert.ok(await PlatformAuditLog.exists({ action: 'DEVICE_INCIDENT_ACKNOWLEDGED' }));
    console.log('   ✓ 4E incidents & audit verified.');

    const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
    const platformService = require('../services/platformService');
    const unsafeCmd = await BiometricDeviceCommand.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: onlineDev._id,
      commandId: 'CMD-UNSAFE-001',
      commandType: 'DATA_UPDATE_USERINFO',
      commandPayload: 'DATA UPDATE USERINFO PIN=1',
      status: 'FAILED',
    });
    const unsafeRetryErr = await platformService.retryFleetCommand(unsafeCmd._id, owner).catch((e) => e);
    assert.strictEqual(unsafeRetryErr.statusCode, 403, 'DATA_UPDATE_USERINFO must be rejected by strict allowlist');

    // maxRetries: 0 must be respected (not coerced to 3/5)
    const zeroRetryCmd = await BiometricDeviceCommand.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: onlineDev._id,
      commandId: 'CMD-ZERO-001',
      commandType: 'INFO',
      commandPayload: 'INFO',
      status: 'FAILED',
      retryCount: 0,
      maxRetries: 0,
    });
    const zeroRetryErr = await platformService.retryFleetCommand(zeroRetryCmd._id, owner).catch((e) => e);
    assert.strictEqual(zeroRetryErr.statusCode, 409, 'maxRetries=0 must prevent retry');

    // Verify all RBAC permission strings in platformPhase4Routes.js exist in ALL_PERMISSIONS
    const fs = require('fs');
    const path = require('path');
    const { ALL_PERMISSIONS } = require('../utils/platformPermissions');
    const routeSrc = fs.readFileSync(path.join(__dirname, '../routes/platformPhase4Routes.js'), 'utf8');
    const usedPerms = [...routeSrc.matchAll(/requirePlatformPermission\('([^']+)'\)/g)].map((m) => m[1]);
    assert.ok(usedPerms.length >= 6);
    for (const perm of usedPerms) {
      assert.ok(ALL_PERMISSIONS.includes(perm), `Invalid RBAC permission in platformPhase4Routes.js: ${perm}`);
    }
    console.log('   ✓ RBAC permission registry & maxRetries=0 verified.');

    console.log('\nPASS: platformPhase4.test.js');
  } finally {
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
