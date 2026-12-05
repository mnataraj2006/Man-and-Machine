const fs = require('fs');
const path = require('path');
const http = require('http');

const backendNodeModules = path.resolve(__dirname, '../../../backend/node_modules');
if (!module.paths.includes(backendNodeModules)) {
  module.paths.unshift(backendNodeModules);
}

const { RedisMemoryServer } = require('redis-memory-server');

const { io: ioClient } = require('socket.io-client');
const { createTestEnvironment } = require('../../../backend/src/testing/testEnvironment');
const { markTestServer } = require('../../../backend/src/scripts/testSafetyGuard');
const { seedDataset } = require('../datasets/seed');

async function main() {
  const redisServer = new RedisMemoryServer();
  const rHost = await redisServer.getHost();
  const rPort = await redisServer.getPort();
  const redisUrl = `redis://${rHost}:${rPort}`;

  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = redisUrl;
  process.env.REDIS_KEY_PREFIX = `gymos:ws:${Date.now()}:`;
  process.env.REDIS_SOCKET_ADAPTER_ENABLED = 'true';

  const env = await createTestEnvironment({ name: 'k6_ws_cap' });
  const redisManager = require('../../../backend/src/config/redis');
  const app = require('../../../backend/src/server');
  const { initSocketServer, closeSocketServer } = require('../../../backend/src/services/socketService');

  const rClient = redisManager.initRedis();
  await new Promise((resolve) => {
    if (rClient.status === 'ready') return resolve();
    rClient.once('ready', resolve);
  });

  const manifest = await seedDataset('small');
  const server = markTestServer(http.createServer(app), env);
  initSocketServer(server, { origin: '*' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Login 2 tenants via HTTP
  const tokens = [];
  for (let i = 0; i < 2; i++) {
    const r = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: manifest.tenants[i].adminEmail, password: manifest.tenants[i].password }),
    });
    const d = await r.json();
    tokens.push(d.token);
  }

  const levels = [25, 50, 100, 250, 500];
  const results = [];

  for (const target of levels) {
    const t0 = Date.now();
    const sockets = [];
    let connected = 0;
    let failed = 0;

    await Promise.all(
      Array.from({ length: target }, (_, idx) => new Promise((resolve) => {
        const s = ioClient(baseUrl, {
          auth: { token: tokens[idx % tokens.length] },
          transports: ['websocket'],
          reconnection: false,
          timeout: 8000,
        });
        s.on('connect', () => { connected++; sockets.push(s); resolve(); });
        s.on('connect_error', () => { failed++; resolve(); });
        setTimeout(resolve, 9000);
      }))
    );

    const connectMs = Date.now() - t0;
    const rssMB = +(process.memoryUsage().rss / 1048576).toFixed(2);
    results.push({ targetConnections: target, connected, failed, connectMs, rssMB });

    for (const s of sockets) s.disconnect();
    await new Promise((r) => setTimeout(r, 250));
  }

  const outPath = path.resolve(__dirname, '../results/websocket_capacity_results.json');
  fs.writeFileSync(outPath, JSON.stringify({ results }, null, 2));
  console.log(JSON.stringify({ results }, null, 2));

  await closeSocketServer().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  await redisManager.closeRedis?.().catch(() => {});
  await env.cleanup();
  await redisServer.stop();
}

main().catch((e) => { console.error(e); process.exit(1); });
