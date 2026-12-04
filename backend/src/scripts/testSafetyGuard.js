const { assertFixture, markTestServer } = require('../testing/testEnvironment');

async function assertSafeTarget(fixture) {
  await assertFixture(fixture);
  if (process.env.MONGODB_URI !== fixture.uri || process.env.MONGO_URI !== fixture.uri) {
    throw new Error('Test MongoDB target differs from the verified fixture.');
  }
}

async function assertSafeServer(fixture, server, baseUrl) {
  await assertSafeTarget(fixture);
  await fixture.verifyServer(server);
  const address = server.address();
  const url = new URL(baseUrl);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || Number(url.port) !== address.port) {
    throw new Error('HTTP base URL does not match this fixture-bound local test server.');
  }
  return true;
}

async function guardedRequest({ fixture, server, baseUrl, path = '/', method = 'GET', headers = {}, body }) {
  await assertSafeServer(fixture, server, baseUrl);
  const url = new URL(path, baseUrl);
  return fetch(url, { method, headers, body });
}

module.exports = { assertSafeTarget, assertSafeServer, guardedRequest, markTestServer };
