const crypto = require('crypto');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const FIXTURE_MARKER = Symbol.for('gymos.test.fixture');

function assertNoProductionInheritance() {
  const externalKeys = /^(RAZORPAY|STRIPE|TWILIO|SENDGRID|SMTP_|WHATSAPP_|ADMS_|BIOMETRIC_)/i;
  for (const key of Object.keys(process.env)) {
    if (externalKeys.test(key) && process.env[key]) {
      throw new Error(`Unsafe external integration environment variable present: ${key}`);
    }
  }
  if (process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production') {
    throw new Error('Refusing to initialize tests in a production environment.');
  }
}

function maskUri(uri) {
  return String(uri).replace(/(mongodb(?:\+srv)?:\/\/)[^@/]+@/i, '$1[redacted]@');
}

async function createTestEnvironment({ name = 'suite', port = 0 } = {}) {
  assertNoProductionInheritance();
  const runId = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  const dbName = `gymos_test_${name.replace(/[^a-z0-9_]/gi, '_').toLowerCase()}_${runId}`;
  const previous = {};
  const keys = [
    'NODE_ENV', 'APP_ENV', 'MONGODB_URI', 'MONGO_URI', 'MONGODB_DB_NAME', 'JWT_SECRET', 'PORT', 'GYMOS_TEST_FIXTURE_ID', 'GYMOS_TEST_FIXTURE_TOKEN',
    'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET',
    'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS',
    'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'ADMS_PORT', 'ADMS_HOST',
    'BIOMETRIC_REMOTE_USER_SYNC', 'BIOMETRIC_DEVICE_SYNC_ENABLED',
    'SAAS_BILLING_MODE', 'EMAIL_PROVIDER', 'SMS_PROVIDER', 'WHATSAPP_PROVIDER',
  ];
  for (const key of keys) previous[key] = process.env[key];

  const replSet = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || '7.0.14' },
    replSet: { count: 1 },
  });
  const uri = replSet.getUri(dbName);
  Object.assign(process.env, {
    NODE_ENV: 'test', APP_ENV: 'test', MONGODB_URI: uri, MONGO_URI: uri, MONGODB_DB_NAME: dbName,
    GYMOS_TEST_FIXTURE_ID: runId, GYMOS_TEST_FIXTURE_TOKEN: crypto.randomBytes(32).toString('hex'),
    JWT_SECRET: crypto.randomBytes(48).toString('hex'), PORT: String(port || 0),
    SAAS_BILLING_MODE: 'mock', EMAIL_PROVIDER: 'mock', SMS_PROVIDER: 'mock',
    WHATSAPP_PROVIDER: 'mock', ADMS_PORT: '', BIOMETRIC_REMOTE_USER_SYNC: 'false',
    BIOMETRIC_DEVICE_SYNC_ENABLED: 'false',
  });
  for (const key of [
    'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET',
    'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS',
    'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID',
  ]) delete process.env[key];

  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 10000 });
    const address = mongoose.connection.host;
    const verifiedName = mongoose.connection.name;
    if (verifiedName !== dbName || !/^127\.0\.0\.1$|^localhost$/.test(address)) {
      throw new Error('MongoDB test fixture identity verification failed.');
    }
    const fixture = {
      id: runId,
      dbName,
      uri,
      token: process.env.GYMOS_TEST_FIXTURE_TOKEN,
      server: null,
      replSet,
      [FIXTURE_MARKER]: true,
      async verifyConnection() {
        if (!this[FIXTURE_MARKER] || mongoose.connection.name !== dbName || mongoose.connection.host !== address || process.env.GYMOS_TEST_FIXTURE_ID !== runId || process.env.GYMOS_TEST_FIXTURE_TOKEN !== this.token) {
          throw new Error('MongoDB connection no longer matches this test fixture.');
        }
        return true;
      },
      async verifyServer(server) {
        await this.verifyConnection();
        const bound = server?.address?.();
        if (!server || server.gymosFixtureId !== runId || !bound || typeof bound === 'string') {
          throw new Error('HTTP server does not belong to this isolated test fixture.');
        }
        this.server = server;
        return true;
      },
      async cleanup() {
        await this.verifyConnection();
        if (this.server?.listening) {
          this.server.closeAllConnections?.();
          await new Promise((resolve, reject) => this.server.close((e) => e ? reject(e) : resolve()));
        }
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
        await replSet.stop();
        try {
          const pwPath = require.resolve('../services/passwordService');
          if (require.cache[pwPath]?.exports?.shutdown) {
            await require.cache[pwPath].exports.shutdown();
          }
        } catch {}
        try {
          const redisPath = require.resolve('../config/redis');
          if (require.cache[redisPath]?.exports?.closeAll) {
            await require.cache[redisPath].exports.closeAll();
          }
        } catch {}
        for (const key of keys) {
          if (previous[key] === undefined) delete process.env[key];
          else process.env[key] = previous[key];
        }
      },
    };
    console.log(`[test fixture] id=${runId} database=${dbName} target=${maskUri(uri)}`);
    return fixture;
  } catch (error) {
    await mongoose.disconnect().catch(() => {});
    await replSet.stop().catch(() => {});
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    throw error;
  }
}

async function assertFixture(fixture) {
  if (!fixture || fixture[FIXTURE_MARKER] !== true) throw new Error('A verified GymOS test fixture is required before writes.');
  await fixture.verifyConnection();
}

function markTestServer(server, fixture) {
  if (!fixture || fixture[FIXTURE_MARKER] !== true) throw new Error('Cannot mark server without verified fixture.');
  server.gymosFixtureId = fixture.id;
  return server;
}

module.exports = { createTestEnvironment, assertFixture, markTestServer, FIXTURE_MARKER };
