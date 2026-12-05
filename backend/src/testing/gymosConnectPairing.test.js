const assert = require('node:assert/strict');
const http = require('node:http');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

(async () => {
  const fixture = await createTestEnvironment({ name: 'gymos_connect_pairing' });

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const BridgePairingCode = require('../models/BridgePairingCode');
  const BridgeRegistration = require('../models/BridgeRegistration');
  const bridgeService = require('../services/bridgeService');
  const app = require('../server');

  const server = markTestServer(http.createServer(app), fixture);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Create two isolated tenants with Biometric Integration entitlement
    const plan = await SaasPlan.create({
      code: 'PRO_TEST',
      name: 'Pro Test',
      status: 'PUBLISHED',
      isPublic: true,
      pricing: { monthly: 1999, quarterly: 5499, halfYearly: 9999, annual: 18999 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'ATTENDANCE_TRACKING', 'BIOMETRIC_INTEGRATION'],
      quotas: { maxBranches: 5, maxMembers: 500, maxBiometricDevices: 10 },
    });

    const tenantA = await Tenant.create({ name: 'Alpha Gym', slug: 'alpha-gym', status: 'ACTIVE', ownerEmail: 'owner@alpha.test' });
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Alpha HQ', city: 'Chennai', code: 'AHQ', isActive: true });
    const adminA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Alpha Admin',
      email: 'admin@alpha.test',
      phone: '+91 98765 00001',
      password: 'Password@123',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    await SaasSubscription.create({
      tenantId: tenantA._id,
      planId: plan._id,
      subscriptionNumber: 'SUB-TEST-001',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    });

    const tenantB = await Tenant.create({ name: 'Beta Gym', slug: 'beta-gym', status: 'ACTIVE', ownerEmail: 'owner@beta.test' });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Beta HQ', city: 'Madurai', code: 'BHQ', isActive: true });
    const adminB = await User.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      name: 'Beta Admin',
      email: 'admin@beta.test',
      phone: '+91 98765 00002',
      password: 'Password@123',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });

    // 2. Cross-tenant branch pairing generation must be rejected
    let crossTenantRejected = false;
    try {
      await bridgeService.createPairingCode({ branchId: branchB._id }, adminA);
    } catch (err) {
      crossTenantRejected = err.statusCode === 403;
    }
    assert.equal(crossTenantRejected, true, 'Admin A must not generate pairing code for Branch B');

    // 3. Generate pairing code for Tenant A / Branch A
    const gen = await bridgeService.createPairingCode({ branchId: branchA._id, label: 'Reception PC' }, adminA);
    assert.match(gen.pairingCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // 4. Concurrent redemption: only ONE of two simultaneous requests may succeed
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/bridge/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairingCode: gen.pairingCode, computerName: 'PC-1' }),
      }),
      fetch(`${baseUrl}/api/bridge/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairingCode: gen.pairingCode, computerName: 'PC-2' }),
      }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 401], 'Concurrent redemption must allow exactly 1 success and 1 rejection');

    const winner = r1.status === 200 ? await r1.json() : await r2.json();
    assert.ok(winner.bridgeCredential.startsWith('mmb_'));
    assert.equal(winner.tenant.name, 'Alpha Gym');
    assert.equal(winner.branch.name, 'Alpha HQ');

    // 5. Register device via authenticated bridge endpoint (even if malicious tenantId is sent in body, server ignores it)
    const devRes = await fetch(`${baseUrl}/api/bridge/devices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-adms-secret': winner.bridgeCredential,
      },
      body: JSON.stringify({
        tenantId: String(tenantB._id),
        deviceName: 'Entrance X2008',
        serialNumber: 'TDBD242100623',
        devicePurpose: 'CHECK_IN',
      }),
    });
    assert.equal(devRes.status, 201);
    const devJson = await devRes.json();
    assert.equal(String(devJson.device.tenantId), String(tenantA._id), 'Device must belong to authenticated bridge tenant A');

    // 6. Replacement workflow: generate replacement code, redeem, complete migration -> old bridge revoked
    const bridgeDoc = await BridgeRegistration.findOne({ bridgeId: winner.bridgeId });
    const repCode = await bridgeService.createPairingCode({ replaceBridgeId: bridgeDoc._id }, adminA);
    const repRedeem = await fetch(`${baseUrl}/api/bridge/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: repCode.pairingCode, computerName: 'New Reception PC' }),
    });
    assert.equal(repRedeem.status, 200);
    const repJson = await repRedeem.json();

    const migRes = await fetch(`${baseUrl}/api/bridge/migration/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-adms-secret': repJson.bridgeCredential,
      },
      body: JSON.stringify({ revokeOldBridge: true }),
    });
    assert.equal(migRes.status, 200);
    const migJson = await migRes.json();
    assert.equal(migJson.migrated, true);
    assert.equal(migJson.oldBridgeRevoked, true);

    // 7. Old revoked bridge must be rejected with 401
    const oldHb = await fetch(`${baseUrl}/api/bridge/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-adms-secret': winner.bridgeCredential },
      body: JSON.stringify({ queuePending: 0 }),
    });
    assert.equal(oldHb.status, 401, 'Revoked bridge must be rejected');

    // 8. Expired pairing code must be rejected
    const expCode = await bridgeService.createPairingCode({ branchId: branchA._id }, adminA);
    await BridgePairingCode.updateOne({ _id: expCode.pairingRecord._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const expRes = await fetch(`${baseUrl}/api/bridge/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: expCode.pairingCode }),
    });
    assert.equal(expRes.status, 401, 'Expired pairing code must be rejected');

    console.log('PASS: GymOS Connect pairing, atomic concurrency, cross-tenant isolation, replacement, and revocation verified.');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
    const passwordService = require('../services/passwordService');
    const { closeAll } = require('../config/redis');
    await Promise.allSettled([
      passwordService.shutdown(),
      closeAll(),
      fixture.cleanup(),
    ]);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
