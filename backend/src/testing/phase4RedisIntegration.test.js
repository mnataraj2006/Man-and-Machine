const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { RedisMemoryServer } = require('redis-memory-server');
const { io: ioClient } = require('socket.io-client');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  // 1. Start real isolated Redis server + isolated MongoMemoryReplSet
  const redisServer = new RedisMemoryServer();
  const redisHost = await redisServer.getHost();
  const redisPort = await redisServer.getPort();
  const redisUrl = `redis://${redisHost}:${redisPort}`;

  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = redisUrl;
  process.env.REDIS_KEY_PREFIX = `gymos:test:${Date.now()}:`;
  process.env.REDIS_CACHE_ENABLED = 'true';
  process.env.REDIS_RATE_LIMIT_ENABLED = 'true';
  process.env.REDIS_SOCKET_ADAPTER_ENABLED = 'true';
  process.env.REDIS_AUTH_REVOCATION_CACHE_ENABLED = 'true';

  const env = await createTestEnvironment({ name: 'phase4_redis' });
  const redisManager = require('../config/redis');
  const distributedCache = require('../services/distributedCacheService');
  const { createRateLimiter, RateLimitBucket, getRateLimitStats } = require('../middleware/rateLimitMiddleware');
  const app = require('../server');
  const { initSocketServer, closeSocketServer } = require('../services/socketService');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const RevokedToken = require('../models/RevokedToken');

  const client = redisManager.initRedis();
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Redis ready timeout')), 5000);
    if (client.status === 'ready') { clearTimeout(t); resolve(); }
    client.once('ready', () => { clearTimeout(t); resolve(); });
    client.once('error', (e) => { clearTimeout(t); reject(e); });
  });

  const server = markTestServer(http.createServer(app), env);
  initSocketServer(server, { origin: '*' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // A. Health Summary
    const health = await redisManager.getHealthSummary();
    assert.strictEqual(health.status, 'READY');
    assert.strictEqual(health.enabled, true);

    // B. Cache Key Isolation + Stampede + Stale-Refill Guard
    const keyA = distributedCache.buildKey({ tenantId: 'tenantA', branchScope: 'b1', resource: 'dash', params: { b: 2, a: 1 } });
    const keyA2 = distributedCache.buildKey({ tenantId: 'tenantA', branchScope: 'b1', resource: 'dash', params: { a: 1, b: 2 } });
    const keyB = distributedCache.buildKey({ tenantId: 'tenantB', branchScope: 'b1', resource: 'dash', params: { a: 1, b: 2 } });
    assert.strictEqual(keyA, keyA2, 'Canonicalized params must yield identical keys');
    assert.notStrictEqual(keyA, keyB, 'Different tenants must have distinct cache keys');

    // Stampede test: 20 concurrent getOrSet -> fetcher runs ONCE
    let fetchCount = 0;
    const stampedeKey = distributedCache.buildKey({ tenantId: 't1', resource: 'stampede' });
    const stampedeResults = await Promise.all(
      Array.from({ length: 20 }, () =>
        distributedCache.getOrSet(stampedeKey, 15000, async () => {
          fetchCount += 1;
          await new Promise((r) => setTimeout(r, 30));
          return { total: 42 };
        })
      )
    );
    assert.strictEqual(fetchCount, 1, 'Cache stampede must coalesce to 1 fetcher execution');
    assert.ok(stampedeResults.every((r) => r.total === 42));

    // Stale-refill race test: invalidation happens mid-fetch -> stale result NOT cached
    const raceNs = 'race_ns';
    const raceKey = distributedCache.buildKey({ tenantId: 't1', resource: raceNs });
    await distributedCache.getOrSet(
      raceKey,
      15000,
      async () => {
        await distributedCache.incrNamespaceVersion(raceNs);
        return { stale: true };
      },
      { namespace: raceNs }
    );
    assert.strictEqual(await distributedCache.get(raceKey), null, 'Stale refill after mid-flight invalidation must be discarded');

    // C. Distributed Rate Limiter (0 MongoDB ops when Redis is healthy)
    const express = require('express');
    const rlApp = express();
    rlApp.get('/rl', createRateLimiter({ windowMs: 10000, max: 3, keyPrefix: 'p4test' }), (req, res) => res.json({ ok: true }));
    const rlServer = http.createServer(rlApp);
    await new Promise((r) => rlServer.listen(0, '127.0.0.1', r));
    const rlUrl = `http://127.0.0.1:${rlServer.address().port}/rl`;

    const beforeMongoBuckets = await RateLimitBucket.countDocuments({ key: /^p4test:/ });
    const statsBefore = getRateLimitStats();
    for (let i = 0; i < 3; i++) {
      const r = await fetch(rlUrl);
      assert.strictEqual(r.status, 200);
    }
    const r429 = await fetch(rlUrl);
    assert.strictEqual(r429.status, 429, '4th request must be rate-limited (429)');
    const afterMongoBuckets = await RateLimitBucket.countDocuments({ key: /^p4test:/ });
    const statsAfter = getRateLimitStats();
    assert.strictEqual(afterMongoBuckets - beforeMongoBuckets, 0, '0 MongoDB RateLimitBucket docs created when Redis is healthy');
    assert.strictEqual(statsAfter.redisDecisions - statsBefore.redisDecisions, 4);

    // D. Auth Revocation Safety (Redis eviction must NOT reactivate revoked token)
    const tenantA = await Tenant.create({ name: 'P4 Gym A', slug: 'p4-gym-a', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'P4 Gym B', slug: 'p4-gym-b', status: 'ACTIVE' });
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main A', city: 'Chennai', code: 'P4A', isActive: true });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Main B', city: 'Madurai', code: 'P4B', isActive: true });
    const ownerA = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Owner A', email: 'oa@p4.test', phone: '9400000001', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const ownerB = await User.create({ tenantId: tenantB._id, branchId: branchB._id, name: 'Owner B', email: 'ob@p4.test', phone: '9400000002', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });

    const revJti = 'p4-revoked-jti-1';
    const revTok = jwt.sign({ id: String(ownerA._id), role: ownerA.role, tenantId: String(tenantA._id), jti: revJti, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    await RevokedToken.create({ jti: revJti, userId: ownerA._id, reason: 'LOGOUT', expiresAt: new Date(Date.now() + 3600000) });

    const revRes1 = await fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${revTok}` } });
    assert.strictEqual(revRes1.status, 401);
    await client.flushall(); // Simulate full Redis eviction/restart
    const revRes2 = await fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${revTok}` } });
    assert.strictEqual(revRes2.status, 401, 'Revoked token must remain 401 even after Redis eviction');

    // E. Multi-instance Socket.IO via @socket.io/redis-adapter
    const pub2 = client.duplicate();
    const sub2 = client.duplicate();
    pub2.on('error', () => {});
    sub2.on('error', () => {});
    await Promise.all([
      new Promise((r) => pub2.once('ready', r)),
      new Promise((r) => sub2.once('ready', r)),
    ]);
    const srv2 = http.createServer();
    const io2 = new Server(srv2, { cors: { origin: '*' } });
    io2.adapter(createAdapter(pub2, sub2));
    await new Promise((r) => srv2.listen(0, '127.0.0.1', r));

    // Wait briefly for server1's async adapter attachment
    await new Promise((r) => setTimeout(r, 300));

    const tokA = jwt.sign({ id: String(ownerA._id), role: ownerA.role, tenantId: String(tenantA._id), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const tokB = jwt.sign({ id: String(ownerB._id), role: ownerB.role, tenantId: String(tenantB._id), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });

    const sockA = ioClient(baseUrl, { auth: { token: tokA }, transports: ['websocket'] });
    const sockB = ioClient(baseUrl, { auth: { token: tokB }, transports: ['websocket'] });

    await Promise.all([
      new Promise((r, rej) => { sockA.on('socket:ready', r); sockA.on('connect_error', rej); }),
      new Promise((r, rej) => { sockB.on('socket:ready', r); sockB.on('connect_error', rej); }),
    ]);

    let receivedByA = null;
    let receivedByB = null;
    sockA.on('attendance:client', (p) => { receivedByA = p; });
    sockB.on('attendance:client', (p) => { receivedByB = p; });

    // Emit from instance 2 -> must reach Tenant A on instance 1, NOT Tenant B
    io2.to([`admin:tenant:${tenantA._id}:all`, `admin:tenant:${tenantA._id}:branch:${branchA._id}`]).emit('attendance:client', { tenantId: String(tenantA._id), branchId: String(branchA._id), memberName: 'Cross-Instance Member' });
    await new Promise((r) => setTimeout(r, 250));
    assert.ok(receivedByA && receivedByA.memberName === 'Cross-Instance Member', 'Tenant A on instance 1 must receive event emitted from instance 2');
    assert.strictEqual(receivedByB, null, 'Tenant B must NOT receive Tenant A event');

    sockA.disconnect();
    sockB.disconnect();
    await io2.close();
    await new Promise((r) => srv2.close(r));
    await pub2.quit();
    await sub2.quit();
    await closeSocketServer();

    // F. Redis Outage Fallback & Recovery on Rate Limiter
    await redisServer.stop();
    await new Promise((r) => setTimeout(r, 200));
    const rlFallbackUrl = `http://127.0.0.1:${rlServer.address().port}/rl`;
    const fbStatsBefore = getRateLimitStats();
    const fb1 = await fetch(rlFallbackUrl);
    assert.strictEqual(fb1.status, 200, 'Rate limiter must fall back safely during Redis outage');
    const fbStatsAfter = getRateLimitStats();
    assert.ok(fbStatsAfter.mongoFallbackDecisions > fbStatsBefore.mongoFallbackDecisions, 'MongoDB fallback must activate during Redis outage');

    if (typeof rlServer.closeAllConnections === 'function') rlServer.closeAllConnections();
    await new Promise((r) => rlServer.close(r));
    console.log('PASS: Phase 4 real-Redis integration, stampede/stale-refill, rate limiter (0 Mongo ops + outage fallback), revocation safety, and multi-instance Socket.IO verified.');
  } finally {
    const passwordService = require('../services/passwordService');
    await passwordService.shutdown();
    await closeSocketServer();
    await redisManager.closeAll();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
    await redisServer.stop().catch(() => {});
  }
}

run().catch((err) => {
  console.error('P4 TEST FAIL:', err);
  process.exit(1);
});
