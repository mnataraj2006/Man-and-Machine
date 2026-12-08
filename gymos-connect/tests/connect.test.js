const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gymos-connect-test-'));
process.env.GYMOS_CONNECT_DATA_DIR = tempRoot;
process.env.GYMOS_CONNECT_DISABLE_DPAPI = 'true';
process.env.NODE_ENV = 'test';

const credentialStore = require('../bridge/src/config/credentialStore');
const networkUtils = require('../bridge/src/config/networkUtils');
const { openDatabase, checkDatabaseHealth } = require('../bridge/src/storage/database');
const { createEventQueue } = require('../bridge/src/storage/eventQueue');
const { loadSettings } = require('../bridge/src/config/settings');

test('1. Credential store protects secret and never writes plaintext to config JSON', () => {
  credentialStore.ensureDirectories();
  credentialStore.saveCredential('mmb_super_secret_token_12345');
  const cfg = credentialStore.saveConfig({
    paired: true,
    bridgeId: 'brg_test01',
    bridgeName: 'Reception PC',
    cloudUrl: 'https://man-and-machine-2we2.onrender.com',
    bridgePort: 8081,
  });

  assert.equal(cfg.paired, true);
  const rawConfigText = fs.readFileSync(credentialStore.getPaths().configPath, 'utf8');
  assert.equal(rawConfigText.includes('mmb_super_secret_token_12345'), false);
  assert.equal(credentialStore.loadCredential(), 'mmb_super_secret_token_12345');

  const settings = loadSettings({ skipEnvFile: true });
  assert.equal(settings.bridgeId, 'brg_test01');
  assert.equal(settings.bridgeSharedSecret, 'mmb_super_secret_token_12345');
});

test('2. Network adapter filter marks virtual/VPN adapters as non-recommended', () => {
  assert.equal(networkUtils.isVirtualOrVpnAdapter('vEthernet (Default Switch)'), true);
  assert.equal(networkUtils.isVirtualOrVpnAdapter('Tailscale Tunnel'), true);
  assert.equal(networkUtils.isVirtualOrVpnAdapter('Ethernet'), false);
  const adapters = networkUtils.detectNetworkAdapters();
  assert.ok(Array.isArray(adapters));
});

test('3. SQLite v2 activity_log, todaySyncedCount, and health check work', () => {
  const dbPath = path.join(tempRoot, 'data', 'test.sqlite');
  const db = openDatabase(dbPath);
  try {
    const queue = createEventQueue(db);
    queue.logActivity('SYNC', 'INFO', 'Synced 2 events');
    const activity = queue.getRecentActivity(10);
    assert.equal(activity.length, 1);
    assert.equal(activity[0].category, 'SYNC');

    const enq = queue.enqueueEvent({
      deviceSerial: 'TDBD242100623',
      tableName: 'ATTLOG',
      queryString: 'SN=TDBD242100623&table=ATTLOG',
      rawPayload: '101\t2026-12-05 09:00:00\t0\t1',
      lineCount: 1,
    });
    const claimed = queue.claimPendingBatch(10);
    assert.equal(claimed.length, 1);
    queue.markDelivered(enq.id, 200);
    assert.equal(queue.getTodaySyncedCount(), 1);

    const health = checkDatabaseHealth(db, dbPath);
    assert.equal(health.ok, true);
    assert.equal(health.integrityOk, true);
  } finally {
    db.close();
  }
});

test('4. Clear pairing removes stored credential cleanly', () => {
  const cleared = credentialStore.clearPairing();
  assert.equal(cleared.paired, false);
  assert.equal(credentialStore.loadCredential(), '');
});

test('5. WinSW service XML points to valid relative Electron exe and app.asar paths', () => {
  const xmlPath = path.join(__dirname, '..', 'service', 'GymOS-Connect-Service.xml');
  const xml = fs.readFileSync(xmlPath, 'utf8');
  assert.ok(xml.includes('<executable>%BASE%\\..\\..\\GymOS Connect.exe</executable>'));
  assert.ok(xml.includes('<arguments>"%BASE%\\..\\app.asar\\bridge\\src\\server.js"</arguments>'));
  assert.ok(xml.includes('<env name="ELECTRON_RUN_AS_NODE" value="1" />'));
});

test('6. Startup diagnostics reader parses persistent startup-error.log', () => {
  const logsDir = path.join(tempRoot, 'logs-diag-test');
  fs.mkdirSync(logsDir, { recursive: true });
  fs.writeFileSync(
    path.join(logsDir, 'startup-error.log'),
    `${JSON.stringify({ ts: '2026-12-07T14:00:00.000Z', message: 'Port 8081 is already in use', hint: 'Free port 8081' })}\n`,
    'utf8'
  );
  const diag = networkUtils.readServiceStartupDiagnostics(logsDir);
  assert.equal(diag.source, 'startup-error.log');
  assert.equal(diag.lastError, 'Port 8081 is already in use');
  assert.equal(diag.hint, 'Free port 8081');
});

test('7. Device registry prunes deleted devices from local monitoring and retryManager treats 404 as permanent', async () => {
  const { createDeviceRegistry } = require('../bridge/src/security/deviceRegistry');
  const { createRetryManager } = require('../bridge/src/cloud/retryManager');
  const dbPath = path.join(tempRoot, 'registry-prune.db');
  const db = openDatabase(dbPath);
  const queue = createEventQueue(db);

  queue.recordDeviceActivity({ deviceSerial: 'SN-DEL-1', ip: '192.168.1.10', heartbeat: true });
  queue.recordDeviceActivity({ deviceSerial: 'SN-KEEP-2', ip: '192.168.1.11', heartbeat: true });
  assert.equal(db.prepare('SELECT device_serial FROM device_state').all().length, 2);

  let allowedList = ['SN-KEEP-2'];
  const fakeLogger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
  const fakeRenderClient = {
    fetchAllowedDevices: async () => ({
      ok: true,
      statusCode: 200,
      body: JSON.stringify({ serials: allowedList }),
    }),
    forwardCdataPost: async () => ({
      ok: false,
      statusCode: 404,
      body: 'ERROR: Device not registered',
      error: null,
    }),
  };

  const registry = createDeviceRegistry({
    db,
    renderClient: fakeRenderClient,
    settings: { allowedDeviceSerials: [] },
    logger: fakeLogger,
  });

  const ok = await registry.refreshNow();
  assert.equal(ok, true);
  assert.equal(registry.isSerialAuthorized('SN-DEL-1'), false);
  assert.equal(registry.isSerialAuthorized('SN-KEEP-2'), true);

  const remaining = db.prepare('SELECT device_serial FROM device_state').all();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].device_serial, 'SN-KEEP-2');

  const queued = queue.enqueueEvent({
    deviceSerial: 'SN-DEL-1',
    tableName: 'ATTLOG',
    queryString: 'SN=SN-DEL-1&table=ATTLOG',
    rawPayload: '1001\t2026-12-08 10:00:00\t0\t15',
    lineCount: 1,
  });
  const retryManager = createRetryManager({
    queue,
    renderClient: fakeRenderClient,
    settings: { batchFlushLimit: 10, retryBaseDelayMs: 1000, retryMaxDelayMs: 5000, maxRetryAttempts: 5 },
    logger: fakeLogger,
  });
  await retryManager.triggerFlush();
  const row = db.prepare('SELECT status FROM outbox_events WHERE id = ?').get(queued.id);
  assert.equal(row.status, 'FAILED');
  db.close();
});
