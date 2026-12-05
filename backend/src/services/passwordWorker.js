const { parentPort } = require('node:worker_threads');
const bcrypt = require('bcryptjs');

parentPort.on('message', async (msg) => {
  const { id, op, password, hash, rounds } = msg || {};
  try {
    if (op === 'hash') {
      const salt = await bcrypt.genSalt(rounds || 10);
      const result = await bcrypt.hash(String(password), salt);
      parentPort.postMessage({ id, ok: true, result });
    } else if (op === 'compare') {
      const result = await bcrypt.compare(String(password), String(hash));
      parentPort.postMessage({ id, ok: true, result });
    } else {
      parentPort.postMessage({ id, ok: false, error: 'Unsupported password operation' });
    }
  } catch (err) {
    parentPort.postMessage({ id, ok: false, error: err?.message || 'Password worker error' });
  }
});
