require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const { isEncryptedMfaSecret, encryptMfaSecret, decryptMfaSecret } = require('../utils/totpMfa');

async function runMigration({ apply = false, rotate = false } = {}) {
  const users = await User.find({
    $or: [
      { 'mfa.secretEncrypted': { $nin: ['', null] } },
      { 'mfa.pendingSecretEncrypted': { $nin: ['', null] } },
    ],
  }).select('+mfa.secretEncrypted +mfa.pendingSecretEncrypted');

  const stats = { totalScanned: users.length, alreadyEncrypted: 0, migratedPlaintext: 0, rotated: 0, errors: 0 };
  const targetKeyId = process.env.MFA_ENCRYPTION_KEY_ID || 'k1';

  for (const user of users) {
    try {
      const updates = {};
      for (const field of ['secretEncrypted', 'pendingSecretEncrypted']) {
        const val = user.mfa?.[field];
        if (!val) continue;
        if (!isEncryptedMfaSecret(val)) {
          updates[`mfa.${field}`] = encryptMfaSecret(val);
          stats.migratedPlaintext += 1;
        } else if (rotate && !val.startsWith(`v1:${targetKeyId}:`)) {
          const plain = decryptMfaSecret(val);
          updates[`mfa.${field}`] = encryptMfaSecret(plain);
          stats.rotated += 1;
        } else {
          stats.alreadyEncrypted += 1;
        }
      }
      if (apply && Object.keys(updates).length > 0) {
        await User.updateOne({ _id: user._id }, { $set: updates });
      }
    } catch {
      stats.errors += 1;
    }
  }
  return stats;
}

if (require.main === module) {
  const args = new Set(process.argv.slice(2));
  const apply = args.has('--apply');
  const rotate = args.has('--rotate');
  (async () => {
    await mongoose.connect(process.env.MONGO_URI);
    const stats = await runMigration({ apply, rotate });
    console.log(JSON.stringify({ mode: apply ? 'APPLY' : 'DRY_RUN', rotate, ...stats }, null, 2));
    await mongoose.disconnect();
  })().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { runMigration };
