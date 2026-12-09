const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { createBridgeServer } = require('../bridge/src/server');
const { computeDeviceConnectivity } = require('../bridge/src/monitoring/deviceStatus');

function httpRequest(port, method, urlPath, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: body !== null ? { 'content-type': 'text/plain', 'content-length': Buffer.byteLength(body) } : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ statusCode: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

test('eSSL ADMS handshake, polling, offline cloud resilience, monotonic timestamps, and attendance delivery', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymos-connect-adms-'));
  const sqliteDbPath = path.join(tmpDir, 'bridge.sqlite');

  let cloudMode = 'OK';
  const cloudRequests = [];
  const mockCloud = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      cloudRequests.push({ method: req.method, url: req.url, body });

      if (cloudMode === 'DOWN') {
        res.writeHead(503, { 'content-type': 'text/plain' });
        return res.end('Service Unavailable');
      }

      if (req.url.startsWith('/iclock/devices/allowed')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ success: true, serials: ['TDBD242100623'] }));
      }
      if (req.url.startsWith('/iclock/cdata') && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('GET OPTION FROM: TDBD242100623\nDelay=10\nRealtime=1');
      }
      if (req.url.startsWith('/iclock/cdata') && req.method === 'POST') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('OK: 1');
      }
      if (req.url.startsWith('/iclock/getrequest')) {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('OK');
      }
      if (req.url.startsWith('/iclock/registry')) {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('RegistryCode=TDBD242100623');
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ success: true }));
    });
  });

  await new Promise((resolve) => mockCloud.listen(0, '127.0.0.1', resolve));
  const cloudPort = mockCloud.address().port;

  const bridge = createBridgeServer(
    {
      bridgeHost: '127.0.0.1',
      bridgePort: 0,
      renderBackendUrl: `http://127.0.0.1:${cloudPort}`,
      bridgeSharedSecret: 'mmb_test_secret_123',
      allowedDeviceSerials: ['TDBD242100623'],
      allowedDeviceIps: [],
      sqliteDbPath,
      logDir: tmpDir,
      logLevel: 'error',
      healthBindLocalOnly: true,
      retryBaseDelayMs: 50,
      retryMaxDelayMs: 200,
      maxRetryAttempts: 3,
      cloudRequestTimeoutMs: 2000,
      paired: true,
      bridgeId: 'brg_test',
    },
    { disableFileLogs: true, consoleLogs: false }
  );

  t.after(async () => {
    await bridge.stop();
    await new Promise((resolve) => mockCloud.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const { port } = await bridge.start();

  // 1. Unauthorized serial is rejected and never recorded
  const unauthRes = await httpRequest(port, 'GET', '/iclock/getrequest?SN=UNKNOWN999');
  assert.equal(unauthRes.statusCode, 403);
  assert.equal(bridge.queue.getDeviceStates().length, 0);

  // 2. Registered device sends initial ADMS handshake
  const cdataRes = await httpRequest(port, 'GET', '/iclock/cdata?SN=TDBD242100623&options=all&pushver=Ver%202.0.38');
  assert.equal(cdataRes.statusCode, 200);
  assert.match(cdataRes.body, /GET OPTION FROM: TDBD242100623/);

  // 3. Periodic poll & registry endpoints
  const pollRes = await httpRequest(port, 'GET', '/iclock/getrequest?SN=TDBD242100623');
  assert.equal(pollRes.statusCode, 200);
  assert.equal(pollRes.body, 'OK');

  const regRes = await httpRequest(port, 'POST', '/iclock/registry?SN=TDBD242100623', '');
  assert.equal(regRes.statusCode, 200);
  assert.equal(regRes.body, 'RegistryCode=TDBD242100623');

  const localStates = bridge.queue.getDeviceStates();
  assert.equal(localStates.length, 1);
  assert.equal(localStates[0].deviceSerial, 'TDBD242100623');
  assert.ok(localStates[0].lastHeartbeatAt);

  // Even if cloud device doc still has stale status: 'OFFLINE', computeDeviceConnectivity marks ONLINE
  const conn = computeDeviceConnectivity(
    { serialNumber: 'TDBD242100623', status: 'OFFLINE', isActive: true },
    localStates[0]
  );
  assert.equal(conn.status, 'ONLINE');
  assert.equal(conn.cloudSyncStatus, 'SYNCED');

  // 4. Local heartbeat succeeds while cloud is unreachable
  cloudMode = 'DOWN';
  const offlinePoll = await httpRequest(port, 'GET', '/iclock/getrequest?SN=TDBD242100623');
  assert.equal(offlinePoll.statusCode, 200);
  assert.equal(offlinePoll.body, 'OK');
  const statesWhileCloudDown = bridge.queue.getDeviceStates();
  const connCloudDown = computeDeviceConnectivity(
    { serialNumber: 'TDBD242100623', status: 'OFFLINE', isActive: true },
    statesWhileCloudDown[0]
  );
  assert.equal(connCloudDown.status, 'ONLINE');
  assert.equal(connCloudDown.cloudSyncStatus, 'ERROR');

  // 5. Monotonic guard: older timestamp cannot overwrite newer timestamp
  const newestBefore = Date.parse(statesWhileCloudDown[0].lastHeartbeatAt);
  bridge.queue.recordDeviceActivity({
    deviceSerial: 'TDBD242100623',
    heartbeat: true,
    observedAtMs: newestBefore - 120_000,
  });
  const afterOlder = Date.parse(bridge.queue.getDeviceStates()[0].lastHeartbeatAt);
  assert.equal(afterOlder, newestBefore);

  // 6. Attendance upload queues and delivers when cloud recovers
  cloudMode = 'OK';
  const attRes = await httpRequest(
    port,
    'POST',
    '/iclock/cdata?SN=TDBD242100623&table=ATTLOG',
    '1001\t2026-12-09 20:21:12\t0\t15\n'
  );
  assert.equal(attRes.statusCode, 200);
  assert.equal(attRes.body, 'OK: 1');
  for (let i = 0; i < 20; i += 1) {
    await bridge.retryManager.triggerFlush();
    if (bridge.queue.getQueueStats().delivered === 1) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const stats = bridge.queue.getQueueStats();
  assert.equal(stats.delivered, 1);
  assert.equal(stats.failed, 0);
});

test('Device connectivity status semantics (ONLINE, OFFLINE, NEVER_CONNECTED, CONFIGURATION_REQUIRED, UTC/IST)', () => {
  const nowMs = Date.parse('2026-12-09T14:51:12.000Z'); // 20:21:12 IST

  // Recent IST timestamp (+05:30) equals same UTC instant -> ONLINE
  const istOnline = computeDeviceConnectivity(
    { serialNumber: 'TDBD242100623', isActive: true, status: 'OFFLINE' },
    { lastHeartbeatAt: '2026-12-09T20:20:12+05:30', lastSeenAt: '2026-12-09T20:20:12+05:30' },
    nowMs
  );
  assert.equal(istOnline.status, 'ONLINE');
  assert.equal(istOnline.heartbeatAgeSeconds, 60);

  // Expired heartbeat (> 300s) -> OFFLINE
  const expired = computeDeviceConnectivity(
    { serialNumber: 'TDBD242100623', isActive: true, status: 'ONLINE', heartbeatTimeoutSeconds: 180 },
    { lastHeartbeatAt: new Date(nowMs - 305_000).toISOString() },
    nowMs
  );
  assert.equal(expired.status, 'OFFLINE');

  // Never connected -> NEVER_CONNECTED
  const never = computeDeviceConnectivity(
    { serialNumber: 'TDBD242100623', isActive: true, status: 'OFFLINE' },
    null,
    nowMs
  );
  assert.equal(never.status, 'NEVER_CONNECTED');

  // Draft onboarding -> CONFIGURATION_REQUIRED
  const draft = computeDeviceConnectivity(
    { serialNumber: 'TDBD242100623', isActive: true, onboarding: { isDraft: true } },
    null,
    nowMs
  );
  assert.equal(draft.status, 'CONFIGURATION_REQUIRED');
});
