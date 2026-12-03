const crypto = require('crypto');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const generateBase32Secret = (bytes = 20) => {
  const buf = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i += 1) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
};

const decodeBase32 = (secret) => {
  const clean = String(secret || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
};

const generateTotpCode = (secret, timestampMs = Date.now(), stepSeconds = 30) => {
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const key = decodeBase32(secret);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1000000;
  return String(code).padStart(6, '0');
};

const verifyTotpCode = (secret, token, windowSteps = 1, timestampMs = Date.now()) => {
  const cleanToken = String(token || '').trim();
  if (!/^\d{6}$/.test(cleanToken)) return false;
  for (let w = -windowSteps; w <= windowSteps; w += 1) {
    const expected = generateTotpCode(secret, timestampMs + w * 30000);
    if (crypto.timingSafeEqual(Buffer.from(cleanToken), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
};

const hashRecoveryCode = (code) =>
  crypto.createHash('sha256').update(String(code || '').trim().toUpperCase()).digest('hex');

const generateRecoveryCodes = (count = 6) => {
  const plain = [];
  const hashes = [];
  for (let i = 0; i < count; i += 1) {
    const c = crypto.randomBytes(4).toString('hex').toUpperCase();
    plain.push(c);
    hashes.push(hashRecoveryCode(c));
  }
  return { plain, hashes };
};

module.exports = {
  generateBase32Secret,
  generateTotpCode,
  verifyTotpCode,
  hashRecoveryCode,
  generateRecoveryCodes,
};
