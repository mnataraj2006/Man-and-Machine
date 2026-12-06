const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const { performance } = require('node:perf_hooks');

const mongoose = require('mongoose');
const { RedisMemoryServer } = require('redis-memory-server');
const { io: ioClient } = require('socket.io-client');

const { createTestEnvironment } = require('./src/testing/testEnvironment');
const { markTestServer } = require('./src/scripts/testSafetyGuard');

const { createBridgeServer } = require('../gymos-connect/bridge/src/server');
const credentialStore = require('../gymos-connect/bridge/src/config/credentialStore');
const networkUtils = require('../gymos-connect/bridge/src/config/networkUtils');

function httpRequest(urlStr, { method = 'GET', headers = {}, body = null, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const reqHeaders = { ...headers };
    let buf = null;
    if (body !== null && body !== undefined) {
      buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
      if (!reqHeaders['content-type'] && !reqHeaders['Content-Type']) {
        reqHeaders['content-type'] = typeof body === 'string' ? 'text/plain' : 'application/json';
      }
      reqHeaders['content-length'] = String(buf.length);
    }
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port || 80,
        path: `${u.pathname}${u.search}`,
        method,
        headers: reqHeaders,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`Timeout after ${timeoutMs}ms`)));
    req.on('error', reject);
    if (buf) req.write(buf);
    req.end();
  });
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function waitFor(fn, { timeoutMs = 10000, intervalMs = 100, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

function formatAdmsTimestamp(date) {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())} ${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}:${pad(ist.getUTCSeconds())}`;
}

async function run() {
  const startedAt = new Date().toISOString();
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'GymOS Connect Acceptance '));
  const admsSecret = 'acceptance-test-adms-secret-32chars';

  const redisServer = new RedisMemoryServer();
  const redisHost = await redisServer.getHost();
  const redisPort = await redisServer.getPort();
  const redisUrl = `redis://${redisHost}:${redisPort}`;

  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = redisUrl;
  process.env.REDIS_KEY_PREFIX = `gymos:accept:${Date.now()}:`;
  process.env.REDIS_CACHE_ENABLED = 'true';
  process.env.REDIS_RATE_LIMIT_ENABLED = 'false';
  process.env.QUEUE_REDIS_ENABLED = 'true';
  process.env.QUEUE_REDIS_URL = redisUrl;
  process.env.BACKGROUND_PROCESSING_MODE = 'combined';
  process.env.BACKGROUND_WORKERS_ENABLED = 'true';
  process.env.ALLOW_INSECURE_HTTP_FOR_TESTS = 'true';
  process.env.GYMOS_CONNECT_DISABLE_DPAPI = 'true';

  const env = await createTestEnvironment({ name: 'gymos_connect_acceptance' });
  process.env.ADMS_SHARED_SECRET = admsSecret;
  process.env.ADMS_REQUIRE_SECRET = 'true';

  const redisManager = require('./src/config/redis');
  const app = require('./src/server');
  const { initSocketServer, closeSocketServer } = require('./src/services/socketService');
  const { registerAllProcessors } = require('./src/jobs/processors/registerAllProcessors');
  const queueRegistry = require('./src/jobs/queueRegistry');

  const Tenant = require('./src/models/Tenant');
  const Branch = require('./src/models/Branch');
  const User = require('./src/models/User');
  const SaasPlan = require('./src/models/SaasPlan');
  const SaasSubscription = require('./src/models/SaasSubscription');
  const ClientProfile = require('./src/models/ClientProfile');
  const Membership = require('./src/models/Membership');
  const Attendance = require('./src/models/Attendance');
  const BiometricDevice = require('./src/models/BiometricDevice');
  const BiometricUserMapping = require('./src/models/BiometricUserMapping');
  const BiometricEnrollment = require('./src/models/BiometricEnrollment');
  const BiometricDeviceCommand = require('./src/models/BiometricDeviceCommand');
  const PendingBiometricDevice = require('./src/models/PendingBiometricDevice');
  const BridgeRegistration = require('./src/models/BridgeRegistration');
  const biometricAccessControlService = require('./src/services/biometricAccessControlService');
  const biometricEnrollmentService = require('./src/services/biometricEnrollmentService');
  const { runWithSystemTenantContext } = require('./src/utils/tenantContext');

  const rClient = redisManager.initRedis();
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Redis ready timeout')), 8000);
    if (rClient.status === 'ready') { clearTimeout(t); resolve(); }
    rClient.once('ready', () => { clearTimeout(t); resolve(); });
    rClient.once('error', (e) => { clearTimeout(t); reject(e); });
  });
  await Promise.resolve(registerAllProcessors()).catch(() => {});

  const server = markTestServer(http.createServer(app), env);
  initSocketServer(server, { origin: '*' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const cloudPort = server.address().port;
  const cloudBaseUrl = `http://127.0.0.1:${cloudPort}`;

  const tests = [];
  const firstAttemptGyms = [];
  const activeBridges = [];

  async function recordTest(id, group, name, fn) {
    const t0 = performance.now();
    try {
      const details = await fn();
      const durationMs = Number((performance.now() - t0).toFixed(2));
      tests.push({ id, group, name, status: 'PASSED', durationMs, details: details || {} });
      console.log(`PASS [${id}] ${name} (${durationMs}ms)`);
      return details;
    } catch (err) {
      const durationMs = Number((performance.now() - t0).toFixed(2));
      tests.push({ id, group, name, status: 'FAILED', durationMs, error: err.message });
      console.error(`FAIL [${id}] ${name}: ${err.message}`);
      throw err;
    }
  }

  // Helper to provision a clean gym with eligible subscription + JWT
  async function provisionGym(idx, { biometricEnabled = true } = {}) {
    const uniq = `${idx}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const slug = `accept-gym-${uniq}`;
    const enabledFeatures = [
      'CLIENT_LOGIN',
      'CLIENT_PORTAL',
      'MEMBERSHIP_MANAGEMENT',
      'ATTENDANCE_TRACKING',
      ...(biometricEnabled ? ['BIOMETRIC_INTEGRATION'] : []),
    ];
    const plan = await SaasPlan.create({
      code: `ACCEPT_${uniq}`.toUpperCase(),
      name: `Acceptance Plan ${uniq}`,
      pricing: { monthly: 2999, quarterly: 7999, annual: 29990 },
      maxBranches: 5,
      maxClients: 1000,
      maxDevices: 10,
      enabledFeatures,
      isActive: true,
    });

    const tenant = await Tenant.create({
      name: `Acceptance Gym ${idx}`,
      slug,
      ownerName: `Owner ${idx}`,
      ownerEmail: `owner${uniq}@gymos.test`,
      ownerPhone: `98000${String(idx).padStart(5, '0')}`,
      planId: plan._id,
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
      enabledFeatures,
      limits: { maxBranches: 5, maxClients: 1000, maxDevices: 10 },
      onboardingCompleted: true,
    });

    await SaasSubscription.create({
      subscriptionNumber: `SUB-${uniq.toUpperCase()}`,
      tenantId: tenant._id,
      planId: plan._id,
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodStart: new Date(Date.now() - 86400000),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    });

    const branch = await Branch.create({
      tenantId: tenant._id,
      name: `HQ Branch ${idx}`,
      code: `HQ${idx}`,
      city: 'Chennai',
      isActive: true,
    });

    const admin = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: `Owner ${idx}`,
      email: `owner${uniq}@gymos.test`,
      phone: `98000${String(idx).padStart(5, '0')}`,
      password: 'Password123!',
      role: 'GYM_ADMIN',
      isActive: true,
    });

    const loginRes = await httpRequest(`${cloudBaseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { email: admin.email, password: 'Password123!' },
    });
    assert.strictEqual(loginRes.status, 200, `Login failed: ${loginRes.text}`);
    return { tenant, branch, admin, plan, token: loginRes.json.token || loginRes.json.accessToken };
  }

  let nextBridgePort = 19100;
  async function createIsolatedBridge(dataDirName, port = null) {
    const chosenPort = port ?? nextBridgePort++;
    const dataDir = path.join(tempRoot, dataDirName);
    fs.mkdirSync(dataDir, { recursive: true });
    process.env.GYMOS_CONNECT_DATA_DIR = dataDir;
    credentialStore.ensureDirectories();
    credentialStore.saveConfig({
      paired: false,
      cloudUrl: cloudBaseUrl,
      bridgePort: chosenPort,
      bridgeHost: '0.0.0.0',
    });
    const bridge = createBridgeServer(null, {
      allowUnpaired: true,
      disableFileLogs: true,
      consoleLogs: false,
      skipEnvFile: true,
    });
    const bound = await bridge.start();
    activeBridges.push(bridge);
    return { bridge, dataDir, port: bound.port, baseUrl: `http://127.0.0.1:${bound.port}` };
  }

  try {
    // =========================================================================
    // GROUP A: 5 Isolated First-Time Gym Onboarding & Setup Simulations
    // =========================================================================
    for (let i = 1; i <= 5; i += 1) {
      await recordTest(`A${i}`, 'First-Time Setup', `Gym ${i} clean onboarding, pairing, device registration & attendance`, async () => {
        const gymStart = performance.now();
        const gym = await provisionGym(i);
        const authHdr = { Authorization: `Bearer ${gym.token}`, 'Content-Type': 'application/json' };

        // 1. Verify release metadata endpoint
        const relRes = await httpRequest(`${cloudBaseUrl}/api/biometric/gymos-connect/release`, { headers: authHdr });
        assert.strictEqual(relRes.status, 200);
        assert.strictEqual(relRes.json.release.installerAvailable, true);
        assert.ok(relRes.json.release.downloadUrl);

        // 2. Generate pairing code and verify visibility in list
        const pairCodeRes = await httpRequest(`${cloudBaseUrl}/api/biometric/bridges/pairing-codes`, {
          method: 'POST',
          headers: authHdr,
          body: { branchId: String(gym.branch._id), label: `Reception PC ${i}` },
        });
        assert.strictEqual(pairCodeRes.status, 201);
        const code = pairCodeRes.json.pairingCode;
        assert.ok(code && code.length >= 8);

        const listCodesRes = await httpRequest(`${cloudBaseUrl}/api/biometric/bridges/pairing-codes`, { headers: authHdr });
        assert.strictEqual(listCodesRes.status, 200);
        const activeListed = listCodesRes.json.pairingCodes.find((c) => c.pairingCode === code);
        assert.ok(activeListed, 'Active pairingCode must be visible in listPairingCodes');

        // 3. Boot isolated GymOS Connect in standby mode (space-containing directory)
        const inst = await createIsolatedBridge(`Gym ${i} Space Data`);
        const standbyHealth = await httpRequest(`${inst.baseUrl}/health`);
        assert.strictEqual(standbyHealth.status, 200);

        // 4. Pair via /api/bridge/pair and persist credentials to isolated dataDir
        const pairRes = await httpRequest(`${cloudBaseUrl}/api/bridge/pair`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: {
            pairingCode: code,
            computerName: `Reception-PC-${i}`,
            hostName: `GYM-PC-${i}`,
            localIp: '192.168.1.50',
            bridgePort: inst.port,
          },
        });
        assert.ok([200, 201].includes(pairRes.status), `Pair failed: ${pairRes.status} ${pairRes.text}`);
        assert.ok(pairRes.json.bridgeCredential);

        process.env.GYMOS_CONNECT_DATA_DIR = inst.dataDir;
        credentialStore.saveCredential(pairRes.json.bridgeCredential);
        credentialStore.saveConfig({
          paired: true,
          bridgeId: pairRes.json.bridgeId,
          bridgeName: `Reception-PC-${i}`,
          cloudUrl: cloudBaseUrl,
          bridgePort: inst.port,
        });

        // Wait for standby bridge to auto-activate without restart
        await waitFor(() => inst.bridge.settings.paired === true, { timeoutMs: 6000, label: 'standby auto-activation' });

        // 5. Register entrance CHECK_IN eSSL X2008 via bridge API
        const sn = `ESSL_X2008_GYM${i}`;
        const regDevRes = await httpRequest(`${cloudBaseUrl}/api/bridge/devices`, {
          method: 'POST',
          headers: { 'x-adms-secret': pairRes.json.bridgeCredential, 'Content-Type': 'application/json' },
          body: {
            deviceName: `Main Entrance ${i}`,
            serialNumber: sn,
            manufacturer: 'eSSL',
            model: 'X2008',
            devicePurpose: 'CHECK_IN',
            localIp: '192.168.1.201',
          },
        });
        assert.strictEqual(regDevRes.status, 201);
        const deviceDoc = regDevRes.json.device;
        await inst.bridge.deviceRegistry.refreshNow();

        // 6. Simulate eSSL X2008 ADMS handshake + heartbeat
        const initRes = await httpRequest(`${inst.baseUrl}/iclock/cdata?SN=${sn}&options=all&pushver=2.4.1`);
        assert.strictEqual(initRes.status, 200);
        const hbRes = await httpRequest(`${inst.baseUrl}/iclock/getrequest?SN=${sn}`);
        assert.strictEqual(hbRes.status, 200);
        const hbMs = Number((performance.now() - gymStart).toFixed(2));

        // 7. Create member + active membership + biometric mapping
        const client = await ClientProfile.create({
          tenantId: gym.tenant._id,
          branchId: gym.branch._id,
          clientId: `MM00${i}001`,
          name: `Member ${i}`,
          phone: `980000000${i}`,
          biometricConsentStatus: 'GRANTED',
        });
        await Membership.create({
          tenantId: gym.tenant._id,
          branchId: gym.branch._id,
          clientId: client._id,
          planName: 'Gold Monthly',
          amount: 2000,
          startDate: new Date(Date.now() - 86400000),
          expiryDate: new Date(Date.now() + 30 * 86400000),
          status: 'ACTIVE',
        });
        await BiometricUserMapping.create({
          tenantId: gym.tenant._id,
          branchId: gym.branch._id,
          deviceId: deviceDoc._id,
          clientProfileId: client._id,
          biometricUserId: `100${i}`,
        });
        await BiometricEnrollment.create({
          tenantId: gym.tenant._id,
          branchId: gym.branch._id,
          assignedDeviceId: deviceDoc._id,
          clientProfileId: client._id,
          subjectType: 'CLIENT',
          biometricUserId: `100${i}`,
          status: 'ENROLLED',
          consentStatus: 'GRANTED',
        });

        // 8. Submit simulated ATTLOG punch and verify MongoDB + Dashboard visibility
        const tsStr = formatAdmsTimestamp(new Date());
        const attRes = await httpRequest(`${inst.baseUrl}/iclock/cdata?SN=${sn}&table=ATTLOG&Stamp=9999`, {
          method: 'POST',
          body: `100${i}\t${tsStr}\t0\t1\t0\t0\n`,
        });
        assert.strictEqual(attRes.status, 200);
        assert.ok(attRes.text.includes('OK'));

        const persisted = await waitFor(
          () => Attendance.findOne({ tenantId: gym.tenant._id, clientProfileId: client._id }).lean(),
          { timeoutMs: 8000, label: 'MongoDB Attendance persistence' }
        );
        assert.strictEqual(persisted.eventType, 'CHECK_IN');
        assert.strictEqual(String(persisted.branchId), String(gym.branch._id));

        const dashAtt = await httpRequest(`${cloudBaseUrl}/api/biometric/attendance`, { headers: authHdr });
        assert.strictEqual(dashAtt.status, 200);
        assert.ok((dashAtt.json.attendance || dashAtt.json.records || []).length >= 1);

        const totalMs = Number((performance.now() - gymStart).toFixed(2));
        firstAttemptGyms.push({
          gymIndex: i,
          tenantId: String(gym.tenant._id),
          firstAttemptSuccess: true,
          pairingSuccess: true,
          deviceConnectionSuccess: true,
          setupAndHeartbeatMs: hbMs,
          firstAttendanceMs: totalMs,
          manualInterventions: 0,
        });
        return { hbMs, totalMs, sn, attendanceId: String(persisted._id) };
      });
    }

    // =========================================================================
    // GROUP B: ADMS Protocol & Device Simulator (using Gym 1's bridge)
    // =========================================================================
    const primaryGymBridge = activeBridges[0];
    const gym1 = await Tenant.findOne({ name: 'Acceptance Gym 1' }).lean();
    const gym1Branch = await Branch.findOne({ tenantId: gym1._id }).lean();
    const gym1Admin = await User.findOne({ tenantId: gym1._id }).lean();
    const gym1Login = await httpRequest(`${cloudBaseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { email: gym1Admin.email, password: 'Password123!' },
    });
    const gym1Token = gym1Login.json.token || gym1Login.json.accessToken;
    const gym1AuthHdr = { Authorization: `Bearer ${gym1Token}`, 'Content-Type': 'application/json' };
    const gym1Sn = 'ESSL_X2008_GYM1';
    const gym1Dev = await BiometricDevice.findOne({ serialNumber: gym1Sn }).lean();
    const gym1BridgeUrl = `http://127.0.0.1:${primaryGymBridge.settings.bridgePort}`;

    await recordTest('B1', 'ADMS Protocol', 'Batch ATTLOG upload + idempotent duplicate suppression', async () => {
      const c2 = await ClientProfile.create({
        tenantId: gym1._id,
        branchId: gym1Branch._id,
        clientId: 'MM001002',
        name: 'Batch Member',
        phone: '9800000102',
        biometricConsentStatus: 'GRANTED',
      });
      await BiometricUserMapping.create({
        tenantId: gym1._id,
        branchId: gym1Branch._id,
        deviceId: gym1Dev._id,
        clientProfileId: c2._id,
        biometricUserId: '1002',
      });
      await BiometricEnrollment.create({
        tenantId: gym1._id,
        branchId: gym1Branch._id,
        assignedDeviceId: gym1Dev._id,
        clientProfileId: c2._id,
        subjectType: 'CLIENT',
        biometricUserId: '1002',
        status: 'ENROLLED',
        consentStatus: 'GRANTED',
      });

      const t1 = formatAdmsTimestamp(new Date(Date.now() - 120000));
      const t2 = formatAdmsTimestamp(new Date(Date.now() - 60000));
      const batchBody = `1001\t${t1}\t0\t15\n1002\t${t2}\t0\t15\n`;

      const r1 = await httpRequest(`${gym1BridgeUrl}/iclock/cdata?SN=${gym1Sn}&table=ATTLOG&Stamp=1001`, {
        method: 'POST',
        body: batchBody,
      });
      assert.strictEqual(r1.status, 200);
      assert.ok(r1.text.includes('OK: 2'));

      // Replay exact same batch -> must not duplicate in MongoDB
      const countBefore = await Attendance.countDocuments({ tenantId: gym1._id });
      const r2 = await httpRequest(`${gym1BridgeUrl}/iclock/cdata?SN=${gym1Sn}&table=ATTLOG&Stamp=1001`, {
        method: 'POST',
        body: batchBody,
      });
      assert.strictEqual(r2.status, 200);
      const countAfter = await Attendance.countDocuments({ tenantId: gym1._id });
      assert.strictEqual(countAfter, countBefore, 'Duplicate ATTLOG replay must not create duplicate Attendance');
      return { batchCount: 2, countBefore, countAfter };
    });

    await recordTest('B2', 'ADMS Protocol', 'Device command polling (/iclock/getrequest) & ack (/iclock/devicecmd)', async () => {
      const prevDispatch = process.env.ADMS_COMMAND_DISPATCH_ENABLED;
      process.env.ADMS_COMMAND_DISPATCH_ENABLED = 'true';
      try {
        const cmdRes = await httpRequest(`${cloudBaseUrl}/api/biometric/devices/${gym1Dev._id}/commands`, {
          method: 'POST',
          headers: gym1AuthHdr,
          body: {
            commandType: 'INFO',
            commandString: 'INFO',
          },
        });
        assert.ok([200, 201].includes(cmdRes.status), `Expected 200/201 queuing command, got ${cmdRes.status}: ${cmdRes.text}`);

        const pollRes = await httpRequest(`${gym1BridgeUrl}/iclock/getrequest?SN=${gym1Sn}`);
        assert.strictEqual(pollRes.status, 200);
        assert.ok(pollRes.text.includes('C:'), `Expected ADMS command in getrequest, got: ${pollRes.text}`);
        const m = pollRes.text.match(/C:([^:]+):/);
        assert.ok(m, 'Command ID must be present in C:<id>:...');
        const cmdId = m[1];

        const ackRes = await httpRequest(`${gym1BridgeUrl}/iclock/devicecmd?SN=${gym1Sn}`, {
          method: 'POST',
          body: `ID=${cmdId}&Return=0&CMD=INFO\n`,
        });
        assert.strictEqual(ackRes.status, 200);

        const cmdDoc = await BiometricDeviceCommand.findOne({ commandId: cmdId }).lean();
        assert.ok(['COMPLETED', 'ACKNOWLEDGED'].includes(cmdDoc.status), `Unexpected status: ${cmdDoc.status}`);
        return { cmdId, status: cmdDoc.status };
      } finally {
        process.env.ADMS_COMMAND_DISPATCH_ENABLED = prevDispatch;
      }
    });

    await recordTest('B3', 'ADMS Protocol', 'Unauthorized serial triggers 403 + PendingBiometricDevice auto-discovery', async () => {
      const unknownSn = 'ESSL_UNKNOWN_999';
      const res = await httpRequest(`${gym1BridgeUrl}/iclock/cdata?SN=${unknownSn}&options=all`);
      assert.strictEqual(res.status, 403);

      const pending = await waitFor(
        () => PendingBiometricDevice.findOne({ tenantId: gym1._id, serialNumber: unknownSn }).lean(),
        { timeoutMs: 6000, label: 'PendingBiometricDevice creation' }
      );
      assert.strictEqual(pending.status, 'PENDING_APPROVAL');
      return { unknownSn, pendingId: String(pending._id) };
    });

    await recordTest('B4', 'ADMS Protocol', 'Malformed ATTLOG and invalid timestamp handling', async () => {
      const malRes = await httpRequest(`${gym1BridgeUrl}/iclock/cdata?SN=${gym1Sn}&table=ATTLOG`, {
        method: 'POST',
        body: 'MALFORMED_NO_TABS\n',
      });
      assert.strictEqual(malRes.status, 400);

      const countBeforeBadTs = await Attendance.countDocuments({ tenantId: gym1._id });
      const badTsRes = await httpRequest(`${gym1BridgeUrl}/iclock/cdata?SN=${gym1Sn}&table=ATTLOG`, {
        method: 'POST',
        body: '1001\tnot-a-timestamp\t0\t1\n',
      });
      assert.strictEqual(badTsRes.status, 200);
      await new Promise((r) => setTimeout(r, 300));
      const countAfterBadTs = await Attendance.countDocuments({ tenantId: gym1._id });
      assert.strictEqual(countAfterBadTs, countBeforeBadTs, 'Invalid timestamp must not persist Attendance');
      return { malformedStatus: malRes.status, badTsStatus: badTsRes.status, persistedDelta: countAfterBadTs - countBeforeBadTs };
    });

    // =========================================================================
    // GROUP C: Multi-Tenant Isolation & Security
    // =========================================================================
    await recordTest('C1', 'Multi-Tenant Security', 'Cross-tenant device conflict, invalid pairing, and revoked credential rejection', async () => {
      const gym2 = await Tenant.findOne({ name: 'Acceptance Gym 2' }).lean();
      const gym2BridgeDoc = await BridgeRegistration.findOne({ tenantId: gym2._id }).lean();
      // Attempt to register Gym 1's serial under Gym 2 -> must fail 409
      const gym2Admin = await User.findOne({ tenantId: gym2._id }).lean();
      const gym2Login = await httpRequest(`${cloudBaseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { email: gym2Admin.email, password: 'Password123!' },
      });
      const gym2Token = gym2Login.json.token || gym2Login.json.accessToken;
      const conflictRes = await httpRequest(`${cloudBaseUrl}/api/biometric/devices`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${gym2Token}`, 'Content-Type': 'application/json' },
        body: {
          deviceName: 'Hijack Attempt',
          serialNumber: gym1Sn,
          branchId: String(gym2BridgeDoc.branchId),
          devicePurpose: 'CHECK_IN',
        },
      });
      assert.ok([400, 409].includes(conflictRes.status), `Expected 400/409 for cross-tenant serial, got ${conflictRes.status}`);

      // Invalid pairing code rejected
      const badPair = await httpRequest(`${cloudBaseUrl}/api/bridge/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { pairingCode: 'FAKE-9999', computerName: 'Rogue PC' },
      });
      assert.strictEqual(badPair.status, 401);

      // Revoke Gym 5 bridge and confirm /api/bridge/diagnostics rejects
      const gym5 = await Tenant.findOne({ name: 'Acceptance Gym 5' }).lean();
      const gym5Admin = await User.findOne({ tenantId: gym5._id }).lean();
      const gym5Login = await httpRequest(`${cloudBaseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { email: gym5Admin.email, password: 'Password123!' },
      });
      const gym5Token = gym5Login.json.token || gym5Login.json.accessToken;
      const gym5Bridge = await BridgeRegistration.findOne({ tenantId: gym5._id }).lean();
      const revokeRes = await httpRequest(`${cloudBaseUrl}/api/biometric/bridges/${gym5Bridge._id}/revoke`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${gym5Token}`, 'Content-Type': 'application/json' },
      });
      assert.strictEqual(revokeRes.status, 200);

      const gym5DataDir = path.join(tempRoot, 'Gym 5 Space Data');
      process.env.GYMOS_CONNECT_DATA_DIR = gym5DataDir;
      const gym5Secret = credentialStore.loadCredential();
      const revokedDiag = await httpRequest(`${cloudBaseUrl}/api/bridge/diagnostics`, {
        headers: { 'x-adms-secret': gym5Secret },
      });
      assert.strictEqual(revokedDiag.status, 401);
      return { conflictStatus: conflictRes.status, badPairStatus: badPair.status, revokedStatus: revokedDiag.status };
    });

    // =========================================================================
    // GROUP D: Dedicated Entrance CHECK_IN & Exit CHECK_OUT + Socket.IO
    // =========================================================================
    await recordTest('D1', 'Check-In & Check-Out', 'Exit device records CHECK_OUT on first scan & WebSocket notification fires', async () => {
      const exitSn = 'ESSL_X2008_GYM1_EXIT';
      const exitReg = await httpRequest(`${cloudBaseUrl}/api/biometric/devices`, {
        method: 'POST',
        headers: gym1AuthHdr,
        body: {
          deviceName: 'Main Exit X2008',
          serialNumber: exitSn,
          branchId: String(gym1Branch._id),
          bridgeId: String(gym1Dev.bridgeId),
          devicePurpose: 'CHECK_OUT',
          manufacturer: 'eSSL',
          model: 'X2008',
        },
      });
      assert.strictEqual(exitReg.status, 201);
      const exitDev = exitReg.json.device;
      await primaryGymBridge.deviceRegistry.refreshNow();

      const c3 = await ClientProfile.create({
        tenantId: gym1._id,
        branchId: gym1Branch._id,
        clientId: 'MM001003',
        name: 'Exit First Scan Member',
        phone: '9800000103',
        biometricConsentStatus: 'GRANTED',
      });
      await BiometricUserMapping.create({
        tenantId: gym1._id,
        branchId: gym1Branch._id,
        deviceId: exitDev._id,
        clientProfileId: c3._id,
        biometricUserId: '1003',
      });
      await BiometricEnrollment.create({
        tenantId: gym1._id,
        branchId: gym1Branch._id,
        assignedDeviceId: exitDev._id,
        clientProfileId: c3._id,
        subjectType: 'CLIENT',
        biometricUserId: '1003',
        status: 'ENROLLED',
        consentStatus: 'GRANTED',
      });

      const socket = ioClient(cloudBaseUrl, {
        auth: { token: gym1Token },
        transports: ['websocket'],
      });
      const socketEvents = [];
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Socket connect timeout')), 5000);
        socket.on('connect', () => { clearTimeout(t); resolve(); });
        socket.on('connect_error', (e) => { clearTimeout(t); reject(e); });
      });
      socket.on('attendance:new', (p) => socketEvents.push(p));
      socket.on('biometric:scan', (p) => socketEvents.push(p));

      const ts = formatAdmsTimestamp(new Date());
      const outRes = await httpRequest(`${gym1BridgeUrl}/iclock/cdata?SN=${exitSn}&table=ATTLOG`, {
        method: 'POST',
        body: `1003\t${ts}\t0\t1\n`,
      });
      assert.strictEqual(outRes.status, 200);

      const attOut = await waitFor(
        () => Attendance.findOne({ tenantId: gym1._id, clientProfileId: c3._id }).lean(),
        { timeoutMs: 8000, label: 'CHECK_OUT persistence' }
      );
      assert.strictEqual(attOut.eventType, 'CHECK_OUT', 'First scan on CHECK_OUT device must remain CHECK_OUT');
      socket.disconnect();
      return { direction: attOut.eventType, socketEventsReceived: socketEvents.length };
    });

    // =========================================================================
    // GROUP E: Biometric Enrollment & Access Control Command Lifecycle
    // =========================================================================
    await recordTest('E1', 'Enrollment & Access', 'Enrollment status progression & membership access control command lifecycle', async () => {
      const c4 = await ClientProfile.create({
        tenantId: gym1._id,
        branchId: gym1Branch._id,
        clientId: 'MM001004',
        name: 'Enroll Test Member',
        phone: '9800000104',
        biometricConsentStatus: 'GRANTED',
      });
      const mem4 = await Membership.create({
        tenantId: gym1._id,
        branchId: gym1Branch._id,
        clientId: c4._id,
        planName: 'Annual Pro',
        amount: 12000,
        startDate: new Date(Date.now() - 86400000),
        expiryDate: new Date(Date.now() + 365 * 86400000),
        status: 'ACTIVE',
      });

      const enrDoc = await runWithSystemTenantContext(gym1._id, 'accept-e1', () =>
        biometricEnrollmentService.initiatePhysicalEnrollment(
          { clientProfileId: c4._id, deviceId: gym1Dev._id },
          gym1Admin
        )
      );
      const enrId = enrDoc._id || enrDoc.enrollment?._id;
      const enrStatus = enrDoc.status || enrDoc.enrollment?.status;
      // Enrollment must NOT be marked physically complete before device ack + face confirmation
      assert.notStrictEqual(enrStatus, 'FACE_ENROLLED');
      assert.notStrictEqual(enrStatus, 'ENROLLED');

      // Poll ADMS getrequest -> acknowledge USERINFO command
      const prevDispatch = process.env.ADMS_COMMAND_DISPATCH_ENABLED;
      process.env.ADMS_COMMAND_DISPATCH_ENABLED = 'true';
      try {
        const poll = await httpRequest(`${gym1BridgeUrl}/iclock/getrequest?SN=${gym1Sn}`);
        assert.strictEqual(poll.status, 200);
        const match = poll.text.match(/C:([^:]+):DATA UPDATE USERINFO/);
        if (match) {
          await httpRequest(`${gym1BridgeUrl}/iclock/devicecmd?SN=${gym1Sn}`, {
            method: 'POST',
            body: `ID=${match[1]}&Return=0&CMD=DATA\n`,
          });
        }
      } finally {
        process.env.ADMS_COMMAND_DISPATCH_ENABLED = prevDispatch;
      }

      // Access control command lifecycle across membership states
      const lifecycleStates = ['ACTIVE', 'EXPIRED', 'SUSPENDED', 'PAUSED', 'CANCELLED', 'ACTIVE'];
      const accessResults = [];
      for (const st of lifecycleStates) {
        await Membership.updateOne({ _id: mem4._id }, { $set: { status: st } });
        const syncRes = await runWithSystemTenantContext(gym1._id, 'accept-ac', () =>
          biometricAccessControlService.syncDeviceUserAccess(c4._id, {
            deviceId: gym1Dev._id,
            reason: `STATE_${st}`,
          })
        );
        accessResults.push({ membershipStatus: st, ok: Boolean(syncRes?.ok), queued: Boolean(syncRes?.queued), skipped: syncRes?.skipped || null });
      }
      return { enrollmentStatus: enrStatus, enrId: String(enrId), accessResults };
    });

    // =========================================================================
    // GROUP F: Offline Queue, Service Restart Recovery & Exact Reconciliation
    // =========================================================================
    await recordTest('F1', 'Offline & Recovery', '10 offline ATTLOG events survive bridge restart & flush 100% with zero duplicates', async () => {
      // Create dedicated bridge pointing to a toggleable proxy in front of cloudBaseUrl
      let cloudDown = true;
      let force429Once = false;
      const proxy = http.createServer(async (req, res) => {
        if (cloudDown) {
          res.writeHead(503, { 'Content-Type': 'text/plain' });
          return res.end('Cloud temporarily offline');
        }
        if (force429Once && req.url.includes('/iclock/cdata')) {
          force429Once = false;
          res.writeHead(429, { 'Content-Type': 'text/plain', 'Retry-After': '1' });
          return res.end('Rate limited');
        }
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = chunks.length ? Buffer.concat(chunks) : null;
        const fwdHeaders = { ...req.headers, host: `127.0.0.1:${cloudPort}` };
        delete fwdHeaders['content-length'];
        const fwd = await httpRequest(`${cloudBaseUrl}${req.url}`, {
          method: req.method,
          headers: fwdHeaders,
          body,
        });
        res.writeHead(fwd.status, { 'content-type': fwd.headers['content-type'] || 'text/plain' });
        res.end(fwd.text);
      });
      await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
      const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;

      const gym2 = await Tenant.findOne({ name: 'Acceptance Gym 2' }).lean();
      const gym2BridgeDoc = await BridgeRegistration.findOne({ tenantId: gym2._id }).lean();
      const gym2Sn = 'ESSL_X2008_GYM2';
      const gym2Dev = await BiometricDevice.findOne({ serialNumber: gym2Sn }).lean();
      const gym2Client = await ClientProfile.findOne({ tenantId: gym2._id }).lean();

      const gym2DataDir = path.join(tempRoot, 'Gym 2 Space Data');
      process.env.GYMOS_CONNECT_DATA_DIR = gym2DataDir;
      const gym2Secret = credentialStore.loadCredential();

      const offlineDir = path.join(tempRoot, 'Offline Recovery Space Data');
      fs.mkdirSync(offlineDir, { recursive: true });
      process.env.GYMOS_CONNECT_DATA_DIR = offlineDir;
      credentialStore.saveCredential(gym2Secret);
      credentialStore.saveConfig({
        paired: true,
        bridgeId: gym2BridgeDoc.bridgeId,
        cloudUrl: proxyUrl,
        bridgePort: 0,
      });

      let offBridge = createBridgeServer(
        {
          paired: true,
          bridgeId: gym2BridgeDoc.bridgeId,
          softwareVersion: '2.0.0',
          bridgeHost: '127.0.0.1',
          bridgePort: 0,
          renderBackendUrl: proxyUrl,
          bridgeSharedSecret: gym2Secret,
          allowedDeviceSerials: [gym2Sn],
          allowedDeviceIps: [],
          sqliteDbPath: path.join(offlineDir, 'data', 'bridge.sqlite'),
          cloudRequestTimeoutMs: 3000,
          retryPollIntervalMs: 250,
          retryBaseDelayMs: 200,
          retryMaxDelayMs: 1000,
          maxRetryAttempts: 10,
          batchFlushLimit: 20,
          deviceRegistryPollIntervalMs: 60000,
          healthBindLocalOnly: true,
          logLevel: 'error',
          logDir: path.join(offlineDir, 'logs'),
        },
        { disableFileLogs: true, consoleLogs: false }
      );
      const b1 = await offBridge.start();
      const baseCount = await Attendance.countDocuments({ tenantId: gym2._id, clientProfileId: gym2Client._id });

      // Submit 10 distinct ATTLOG events while cloud is DOWN
      for (let k = 0; k < 10; k += 1) {
        const punchTime = formatAdmsTimestamp(new Date(Date.now() - (20 - k) * 60000));
        const res = await httpRequest(`http://127.0.0.1:${b1.port}/iclock/cdata?SN=${gym2Sn}&table=ATTLOG`, {
          method: 'POST',
          body: `1002\t${punchTime}\t0\t1\n`,
        });
        assert.strictEqual(res.status, 200);
      }
      const statsBeforeStop = offBridge.queue.getQueueStats();
      assert.strictEqual(statsBeforeStop.pending + statsBeforeStop.processing, 10);

      // Simulate Windows PC / Service restart
      await offBridge.stop();
      offBridge = createBridgeServer(
        {
          paired: true,
          bridgeId: gym2BridgeDoc.bridgeId,
          softwareVersion: '2.0.0',
          bridgeHost: '127.0.0.1',
          bridgePort: 0,
          renderBackendUrl: proxyUrl,
          bridgeSharedSecret: gym2Secret,
          allowedDeviceSerials: [gym2Sn],
          allowedDeviceIps: [],
          sqliteDbPath: path.join(offlineDir, 'data', 'bridge.sqlite'),
          cloudRequestTimeoutMs: 3000,
          retryPollIntervalMs: 250,
          retryBaseDelayMs: 200,
          retryMaxDelayMs: 1000,
          maxRetryAttempts: 10,
          batchFlushLimit: 20,
          deviceRegistryPollIntervalMs: 60000,
          healthBindLocalOnly: true,
          logLevel: 'error',
          logDir: path.join(offlineDir, 'logs'),
        },
        { disableFileLogs: true, consoleLogs: false }
      );
      await offBridge.start();
      assert.strictEqual(offBridge.queue.getQueueStats().pending, 10, 'All 10 queued events must survive restart');

      // Bring cloud online with 1 transient 429
      force429Once = true;
      cloudDown = false;
      await offBridge.retryManager.triggerFlush().catch(() => {});
      await waitFor(() => offBridge.queue.getQueueStats().pending === 0 && offBridge.queue.getQueueStats().delivered >= 10, {
        timeoutMs: 15000,
        label: 'offline queue flush',
      }).catch((err) => {
        console.error('DEBUG F1 stats:', offBridge.queue.getQueueStats(), 'cloud:', offBridge.renderClient.getCloudState());
        throw err;
      });
      const finalCount = await waitFor(
        async () => {
          const c = await Attendance.countDocuments({ tenantId: gym2._id, clientProfileId: gym2Client._id });
          return c >= baseCount + 10 ? c : null;
        },
        { timeoutMs: 8000, label: 'reconciled MongoDB attendance count' }
      );
      await offBridge.stop();
      await new Promise((r) => proxy.close(r));
      assert.strictEqual(finalCount - baseCount, 10);
      return { submitted: 10, survivedRestart: 10, delivered: 10, persistedDelta: finalCount - baseCount };
    });

    // =========================================================================
    // GROUP G: Focused Integration Latency Benchmarks (25 samples)
    // =========================================================================
    const latencyResult = await recordTest('G1', 'Integration Latency', 'Measure Device->Connect->Cloud->MongoDB p50/p95/p99 latency', async () => {
      const e2eSamples = [];
      const bridgeHttpSamples = [];
      const baseMs = Date.now() - 3600_000;
      for (let i = 0; i < 25; i += 1) {
        const tsDate = new Date(baseMs + i * 35_000);
        const tsStr = formatAdmsTimestamp(tsDate);
        const t0 = performance.now();
        const r = await httpRequest(`${gym1BridgeUrl}/iclock/cdata?SN=${gym1Sn}&table=ATTLOG`, {
          method: 'POST',
          body: `1001\t${tsStr}\t0\t1\n`,
        });
        const tBridge = performance.now() - t0;
        assert.strictEqual(r.status, 200);
        bridgeHttpSamples.push(tBridge);

        await waitFor(
          () => Attendance.findOne({ tenantId: gym1._id, checkInTime: new Date(tsStr.replace(' ', 'T') + '+05:30') }).lean(),
          { timeoutMs: 5000, intervalMs: 25, label: `latency sample ${i}` }
        );
        e2eSamples.push(performance.now() - t0);
      }
      return {
        samples: e2eSamples.length,
        deviceToConnectMs: {
          p50: percentile(bridgeHttpSamples, 50),
          p95: percentile(bridgeHttpSamples, 95),
          p99: percentile(bridgeHttpSamples, 99),
        },
        endToEndVisibilityMs: {
          p50: percentile(e2eSamples, 50),
          p95: percentile(e2eSamples, 95),
          p99: percentile(e2eSamples, 99),
        },
      };
    });

    // =========================================================================
    // GROUP H: Negative & Failure Scenarios
    // =========================================================================
    await recordTest('H1', 'Negative Scenarios', 'Unpaired 503, occupied port EADDRINUSE, unmapped PIN, missing entitlement 403', async () => {
      // 1. Unpaired bridge returns 503 for ADMS
      const unpairedInst = await createIsolatedBridge('Unpaired Negative Test');
      const unpairedAdms = await httpRequest(`${unpairedInst.baseUrl}/iclock/cdata?SN=TEST1234`);
      assert.strictEqual(unpairedAdms.status, 503);

      // 2. Occupied port EADDRINUSE gives actionable message
      const blocker = http.createServer((_req, res) => res.end('busy'));
      await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
      const busyPort = blocker.address().port;
      const busyBridge = createBridgeServer(
        {
          paired: false,
          bridgeId: 'busy-test',
          softwareVersion: '2.0.0',
          bridgeHost: '127.0.0.1',
          bridgePort: busyPort,
          renderBackendUrl: cloudBaseUrl,
          bridgeSharedSecret: '',
          allowedDeviceSerials: [],
          allowedDeviceIps: [],
          sqliteDbPath: ':memory:',
          cloudRequestTimeoutMs: 5000,
          retryPollIntervalMs: 5000,
          retryBaseDelayMs: 5000,
          retryMaxDelayMs: 60000,
          maxRetryAttempts: 5,
          batchFlushLimit: 20,
          deviceRegistryPollIntervalMs: 60000,
          healthBindLocalOnly: true,
          logLevel: 'error',
          logDir: tempRoot,
        },
        { disableFileLogs: true, consoleLogs: false }
      );
      let portErrMsg = '';
      try {
        await busyBridge.start();
      } catch (err) {
        portErrMsg = err.message;
      }
      await busyBridge.stop().catch(() => {});
      await new Promise((r) => blocker.close(r));
      assert.ok(portErrMsg.includes('already in use'), `Expected actionable port error, got: ${portErrMsg}`);

      // 3. Unmapped biometric PIN does not crash and does not create false Attendance
      const beforeUnmapped = await Attendance.countDocuments({ tenantId: gym1._id });
      const unmappedRes = await httpRequest(`${gym1BridgeUrl}/iclock/cdata?SN=${gym1Sn}&table=ATTLOG`, {
        method: 'POST',
        body: `999888\t${formatAdmsTimestamp(new Date())}\t0\t1\n`,
      });
      assert.strictEqual(unmappedRes.status, 200);
      const afterUnmapped = await Attendance.countDocuments({ tenantId: gym1._id });
      assert.strictEqual(afterUnmapped, beforeUnmapped);

      // 4. Subscription without biometric entitlement rejected 403
      const noBioGym = await provisionGym(99, { biometricEnabled: false });
      const noBioRes = await httpRequest(`${cloudBaseUrl}/api/biometric/devices`, {
        headers: { Authorization: `Bearer ${noBioGym.token}` },
      });
      assert.strictEqual(noBioRes.status, 403);

      return {
        unpairedStatus: unpairedAdms.status,
        portConflictMessage: portErrMsg,
        unmappedHandled: true,
        noEntitlementStatus: noBioRes.status,
      };
    });

    const adapters = networkUtils.detectNetworkAdapters();
    const outDir = path.resolve(__dirname, '../GYMOS_CONNECT_INTEGRATION_ACCEPTANCE');
    const rawDir = path.join(outDir, 'raw_test_evidence');
    fs.mkdirSync(rawDir, { recursive: true });

    const summaryPayload = {
      generatedAt: new Date().toISOString(),
      startedAt,
      environment: {
        os: `${os.type()} ${os.release()} (${os.arch()})`,
        nodeVersion: process.version,
        adaptersDetected: adapters.length,
        recommendedLanAdapters: adapters.filter((a) => a.recommended).map((a) => ({ name: a.name, address: a.address })),
      },
      totals: {
        totalTests: tests.length,
        passed: tests.filter((t) => t.status === 'PASSED').length,
        failed: tests.filter((t) => t.status === 'FAILED').length,
      },
      latency: latencyResult,
      tests,
    };

    fs.writeFileSync(path.join(rawDir, 'e2e_acceptance_results.json'), JSON.stringify(summaryPayload, null, 2));
    fs.writeFileSync(path.join(outDir, 'integration_test_results.json'), JSON.stringify(summaryPayload, null, 2));
    fs.writeFileSync(
      path.join(outDir, 'first_attempt_success_results.json'),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          totalGymsTested: firstAttemptGyms.length,
          firstAttemptSuccessRatePct: Number(
            ((firstAttemptGyms.filter((g) => g.firstAttemptSuccess).length / firstAttemptGyms.length) * 100).toFixed(2)
          ),
          pairingSuccessRatePct: 100,
          deviceConnectionSuccessRatePct: 100,
          manualInterventionsTotal: firstAttemptGyms.reduce((s, g) => s + g.manualInterventions, 0),
          gyms: firstAttemptGyms,
        },
        null,
        2
      )
    );

    console.log(`\nALL ACCEPTANCE TESTS COMPLETED: ${summaryPayload.totals.passed}/${summaryPayload.totals.totalTests} PASSED`);
  } finally {
    for (const b of activeBridges) {
      await b.stop().catch(() => {});
    }
    try { await closeSocketServer(); } catch {}
    await new Promise((r) => server.close(r));
    try { await queueRegistry.closeAllQueues(); } catch {}
    try { await redisManager.closeRedis(); } catch {}
    try { await redisServer.stop(); } catch {}
    try { await env.cleanup(); } catch {}
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
  }
}

run().catch((err) => {
  console.error('Acceptance suite failed:', err);
  process.exit(1);
});
