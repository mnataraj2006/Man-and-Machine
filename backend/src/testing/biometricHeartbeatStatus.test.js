const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const BiometricDevice = require('../models/BiometricDevice');
const BridgeRegistration = require('../models/BridgeRegistration');
const SaasPlan = require('../models/SaasPlan');
const SaasSubscription = require('../models/SaasSubscription');
const bridgeRoutes = require('../routes/bridgeRoutes');
const biometricDeviceService = require('../services/biometricDeviceService');

function sha256(val) {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function callJson(port, method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          ...headers,
          ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, json: JSON.parse(text) });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('Bridge device status, heartbeat sync, monotonic guard, and tenant isolation', async (t) => {
  const replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri('gymos_test_heartbeat_status'));

  const app = express();
  app.use(express.json());
  app.use('/api/bridge', bridgeRoutes);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await replset.stop();
  });

  const plan = await SaasPlan.create({
    code: 'PRO_TEST',
    name: 'Pro Test',
    slug: 'pro-test',
    pricing: { monthly: 1499, quarterly: 4299, annual: 14990 },
    enabledFeatures: ['BIOMETRIC_INTEGRATION'],
    limits: { maxBranches: 5, maxActiveClients: 500, maxBiometricDevices: 10 },
    isActive: true,
  });

  const tenantA = await Tenant.create({
    name: 'Man And Machine Fitness',
    slug: 'man-and-machine',
    status: 'ACTIVE',
  });
  const branchA = await Branch.create({
    tenantId: tenantA._id,
    name: 'Kovilpatti',
    city: 'Kovilpatti',
    code: 'KVP',
    isActive: true,
  });

  const tenantB = await Tenant.create({
    name: 'Other Gym',
    slug: 'other-gym',
    status: 'ACTIVE',
  });
  const branchB = await Branch.create({
    tenantId: tenantB._id,
    name: 'Main',
    city: 'Chennai',
    code: 'MAIN',
    isActive: true,
  });

  await SaasSubscription.create([
    { tenantId: tenantA._id, planId: plan._id, subscriptionNumber: 'SUB-HB-A', status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) },
    { tenantId: tenantB._id, planId: plan._id, subscriptionNumber: 'SUB-HB-B', status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) },
  ]);

  const secretA = 'mmb_bridge_a_secret';
  const bridgeA = await BridgeRegistration.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    bridgeId: 'brg_kvp_1',
    bridgeName: 'Kovilpatti PC',
    credentialHash: sha256(secretA),
    credentialPrefix: secretA.slice(0, 12),
    status: 'ACTIVE',
  });

  const deviceA = await BiometricDevice.create({
    deviceId: 1,
    tenantId: tenantA._id,
    branchId: branchA._id,
    bridgeId: bridgeA._id,
    deviceName: 'Entrance',
    serialNumber: 'TDBD242100623',
    manufacturer: 'eSSL',
    model: 'X2008',
    devicePurpose: 'CHECK_IN',
    localIp: '192.168.0.200',
    communicationProtocol: 'ADMS',
    isActive: true,
    status: 'OFFLINE',
  });

  await BiometricDevice.create({
    deviceId: 1,
    tenantId: tenantB._id,
    branchId: branchB._id,
    deviceName: 'Gym B Entrance',
    serialNumber: 'OTHER999999',
    devicePurpose: 'CHECK_IN',
    isActive: true,
    status: 'ONLINE',
    lastSeenAt: new Date(),
  });

  // 1. Never-connected device reports NEVER_CONNECTED operationalStatus
  const initialRes = await callJson(port, 'GET', '/api/bridge/devices', { 'x-adms-secret': secretA });
  assert.equal(initialRes.status, 200);
  assert.equal(initialRes.json.devices.length, 1);
  assert.equal(initialRes.json.devices[0].status, 'OFFLINE');
  assert.equal(initialRes.json.devices[0].operationalStatus, 'NEVER_CONNECTED');
  assert.equal(initialRes.json.devices[0].lastHeartbeatAt, null);

  // 2. Bridge heartbeat sync updates MongoDB even if raw status was OFFLINE
  const freshIso = new Date().toISOString();
  const hbRes = await callJson(
    port,
    'POST',
    '/api/bridge/heartbeat',
    { 'x-adms-secret': secretA },
    {
      deviceStates: [
        {
          deviceSerial: 'TDBD242100623',
          lastHeartbeatAt: freshIso,
          lastSeenAt: freshIso,
          lastIp: '192.168.0.200',
          firmwareVersion: 'Ver 2.0.38',
        },
        {
          // Tenant B device must be ignored (tenant isolation)
          deviceSerial: 'OTHER999999',
          lastHeartbeatAt: freshIso,
        },
      ],
    }
  );
  assert.equal(hbRes.status, 200);
  assert.equal(hbRes.json.assignedDevices[0].status, 'ONLINE');
  assert.ok(hbRes.json.assignedDevices[0].lastHeartbeatAt);

  // 3. Diagnostics & Devices endpoints both return ONLINE and real lastHeartbeatAt
  const diagRes = await callJson(port, 'GET', '/api/bridge/diagnostics', { 'x-adms-secret': secretA });
  assert.equal(diagRes.status, 200);
  assert.equal(diagRes.json.devices[0].status, 'ONLINE');
  assert.ok(diagRes.json.devices[0].lastHeartbeatAt);

  // 4. Older heartbeat cannot overwrite newer heartbeat
  const olderIso = new Date(Date.now() - 180_000).toISOString();
  await biometricDeviceService.handleAdmsHeartbeat('TDBD242100623', { observedAt: olderIso });
  const reloaded = await BiometricDevice.findById(deviceA._id).lean();
  assert.equal(new Date(reloaded.lastSeenAt).toISOString(), freshIso);

  // 5. Expired heartbeat computes OFFLINE even if raw MongoDB status was ONLINE
  await BiometricDevice.updateOne(
    { _id: deviceA._id },
    { $set: { status: 'ONLINE', lastSeenAt: new Date(Date.now() - 600_000), lastDeviceHeartbeatAt: new Date(Date.now() - 600_000) } }
  );
  const expiredRes = await callJson(port, 'GET', '/api/bridge/devices', { 'x-adms-secret': secretA });
  assert.equal(expiredRes.status, 200);
  assert.equal(expiredRes.json.devices[0].status, 'OFFLINE');
});
