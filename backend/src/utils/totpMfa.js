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

const isEncryptedMfaSecret = (value) =>
  typeof value === 'string' && value.startsWith('v1:');

const parseMfaKeyring = () => {
  const keys = new Map();
  let activeKeyId = process.env.MFA_ENCRYPTION_KEY_ID || 'k1';

  const multi = String(process.env.MFA_ENCRYPTION_KEYS || '').trim();
  if (multi) {
    for (const entry of multi.split(',')) {
      const [id, hex] = entry.split(':').map((s) => s.trim());
      if (id && /^[0-9a-fA-F]{64}$/.test(hex || '')) {
        keys.set(id, Buffer.from(hex, 'hex'));
      }
    }
    if (keys.size > 0 && !keys.has(activeKeyId)) {
      activeKeyId = keys.keys().next().value;
    }
  }

  const singleHex = String(process.env.MFA_ENCRYPTION_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(singleHex)) {
    if (!keys.has(activeKeyId)) {
      keys.set(activeKeyId, Buffer.from(singleHex, 'hex'));
    }
  }

  if (keys.size === 0 && process.env.NODE_ENV !== 'production') {
    const fallbackHex = String(process.env.BIOMETRIC_ENCRYPTION_KEY || '').trim();
    if (/^[0-9a-fA-F]{64}$/.test(fallbackHex)) {
      keys.set('dev1', Buffer.from(fallbackHex, 'hex'));
      activeKeyId = 'dev1';
    }
  }

  if (keys.size === 0) {
    const err = new Error('MFA encryption key is not configured.');
    err.statusCode = 500;
    err.code = 'MFA_KEY_MISSING';
    throw err;
  }

  return { keys, activeKeyId };
};

const encryptMfaSecret = (plaintext) => {
  if (!plaintext) return '';
  const { keys, activeKeyId } = parseMfaKeyring();
  const key = keys.get(activeKeyId);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${activeKeyId}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
};

const decryptMfaSecret = (stored) => {
  if (!stored) return '';
  if (!isEncryptedMfaSecret(stored)) {
    // Legacy plaintext Base32 compatibility until migrated
    if (/^[A-Z2-7]{16,}$/i.test(String(stored).trim())) {
      return String(stored).trim();
    }
    throw new Error('Invalid MFA secret format.');
  }
  const parts = String(stored).split(':');
  if (parts.length !== 5 || parts[0] !== 'v1') {
    throw new Error('Malformed encrypted MFA secret.');
  }
  const [, keyId, ivB64, tagB64, cipherB64] = parts;
  const { keys } = parseMfaKeyring();
  const key = keys.get(keyId);
  if (!key) {
    const err = new Error(`Unknown MFA encryption key version: ${keyId}`);
    err.code = 'MFA_KEY_VERSION_MISSING';
    throw err;
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(cipherB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
};

module.exports = {
  generateBase32Secret,
  generateTotpCode,
  verifyTotpCode,
  hashRecoveryCode,
  generateRecoveryCodes,
  isEncryptedMfaSecret,
  encryptMfaSecret,
  decryptMfaSecret,
};
