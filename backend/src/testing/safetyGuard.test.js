const assert = require('node:assert/strict');
const { createTestEnvironment } = require('./testEnvironment');
const { assertSafeTarget, assertSafeServer, markTestServer } = require('../scripts/testSafetyGuard');
const http = require('node:http');

(async () => {
  const fixture = await createTestEnvironment({ name: 'safety_guard' });
  let rejectedTarget = false;
  const originalUri = process.env.MONGODB_URI;
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/production';
  try { await assertSafeTarget(fixture); } catch { rejectedTarget = true; }
  assert.equal(rejectedTarget, true, 'modified DB target must be rejected before write');
  process.env.MONGODB_URI = originalUri;

  const server = markTestServer(http.createServer((_req, res) => res.end('ok')), fixture);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  await assertSafeServer(fixture, server, `http://127.0.0.1:${server.address().port}`);
  let rejectedServer = false;
  try { await assertSafeServer(fixture, http.createServer(), `http://127.0.0.1:${server.address().port}`); } catch { rejectedServer = true; }
  assert.equal(rejectedServer, true, 'unmarked HTTP server must be rejected');
  const res = await fetch(`http://127.0.0.1:${server.address().port}`);
  assert.equal(await res.text(), 'ok');
  await fixture.verifyConnection();
  await fixture.cleanup();
  console.log('PASS: isolated replica-set fixture; mismatched database and HTTP server rejected; safe server worked.');
})().catch((error) => { console.error(error); process.exit(1); });
