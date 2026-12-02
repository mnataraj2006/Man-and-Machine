const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const mongoose = require('mongoose');
const BackupRecord = require('../models/BackupRecord');

function deriveAes256Key(secret) {
  const raw = String(secret || process.env.BACKUP_ENCRYPTION_KEY || process.env.JWT_SECRET || '').trim();
  if (!raw) {
    throw new Error('BACKUP_ENCRYPTION_KEY (or fallback secret in non-prod) is required for encrypted backups.');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

/**
 * Creates a gzipped, AES-256-GCM encrypted backup of all collections in the active Mongoose connection,
 * computes its SHA-256 checksum, and persists a BackupRecord.
 */
async function createEncryptedBackup({
  outputDir = path.join(__dirname, '../../backups'),
  encryptionKey = null,
  storageTarget = 'LOCAL_ENCRYPTED_ARCHIVE',
  retentionDays = 30,
} = {}) {
  if (mongoose.connection.readyState !== 1) {
    throw new Error('MongoDB is not connected.');
  }

  const startedAt = Date.now();
  const backupId = `bkp_${new Date().toISOString().replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`;
  const dbName = mongoose.connection.name || 'man_and_machine';

  fs.mkdirSync(outputDir, { recursive: true });
  const archivePath = path.join(outputDir, `${backupId}.json.gz.enc`);

  const record = await BackupRecord.create({
    backupId,
    databaseName: dbName,
    storageTarget,
    archivePath,
    status: 'RUNNING',
    encrypted: true,
    retentionDays,
  });

  try {
    const db = mongoose.connection.db;
    const collections = await db.listCollections().toArray();
    const dump = {};
    const collectionCounts = {};

    for (const colInfo of collections) {
      const name = colInfo.name;
      if (name.startsWith('system.') || name === 'backuprecords') continue;
      const docs = await db.collection(name).find({}).toArray();
      dump[name] = docs;
      collectionCounts[name] = docs.length;
    }

    const jsonBuffer = Buffer.from(JSON.stringify(dump), 'utf8');
    const gzipped = zlib.gzipSync(jsonBuffer);

    const key = deriveAes256Key(encryptionKey);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(gzipped), cipher.final()]);
    const authTag = cipher.getAuthTag();

    // Format: [12B IV][16B AuthTag][Ciphertext]
    const finalPayload = Buffer.concat([iv, authTag, encrypted]);
    fs.writeFileSync(archivePath, finalPayload);

    const sha256Checksum = crypto.createHash('sha256').update(finalPayload).digest('hex');
    const durationMs = Date.now() - startedAt;

    record.status = 'VERIFIED';
    record.sha256Checksum = sha256Checksum;
    record.sizeBytes = finalPayload.length;
    record.durationMs = durationMs;
    record.collectionCounts = collectionCounts;
    record.verifiedAt = new Date();
    await record.save();

    return {
      backupId: record.backupId,
      databaseName: record.databaseName,
      status: record.status,
      sizeBytes: record.sizeBytes,
      durationMs: record.durationMs,
      sha256Checksum: record.sha256Checksum,
      collectionCounts: record.collectionCounts,
      verifiedAt: record.verifiedAt,
    };
  } catch (err) {
    record.status = 'FAILED';
    record.errorMessage = err.message;
    record.durationMs = Date.now() - startedAt;
    await record.save();
    throw err;
  }
}

/**
 * Verifies SHA-256 integrity, decrypts, and restores a backup into an isolated
 * target Mongoose connection (never overwriting the primary production DB).
 */
async function verifyAndTestRestore({ backupId, targetConnection, encryptionKey = null }) {
  if (!targetConnection) {
    throw new Error('An isolated targetConnection is required for restore verification.');
  }

  const record = await BackupRecord.findOne({ backupId }).select('+archivePath');
  if (!record || !record.archivePath || !fs.existsSync(record.archivePath)) {
    throw new Error(`Backup archive for ${backupId} not found.`);
  }

  const raw = fs.readFileSync(record.archivePath);
  const actualChecksum = crypto.createHash('sha256').update(raw).digest('hex');
  if (actualChecksum !== record.sha256Checksum) {
    record.lastRestoreTestAt = new Date();
    record.lastRestoreTestStatus = 'FAILED';
    await record.save();
    throw new Error('Backup checksum verification failed; archive may be corrupted.');
  }

  const iv = raw.subarray(0, 12);
  const authTag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const key = deriveAes256Key(encryptionKey);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const gzipped = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const jsonStr = zlib.gunzipSync(gzipped).toString('utf8');
  const dump = JSON.parse(jsonStr);

  const restoredCounts = {};
  const targetDb = targetConnection.db;
  for (const [colName, docs] of Object.entries(dump)) {
    if (Array.isArray(docs) && docs.length > 0) {
      await targetDb.collection(colName).insertMany(docs);
      restoredCounts[colName] = docs.length;
    } else {
      restoredCounts[colName] = 0;
    }
  }

  // Verify counts match original snapshot
  for (const [colName, expectedCount] of Object.entries(record.collectionCounts || {})) {
    if ((restoredCounts[colName] || 0) !== expectedCount) {
      record.lastRestoreTestAt = new Date();
      record.lastRestoreTestStatus = 'FAILED';
      await record.save();
      throw new Error(`Restore count mismatch on ${colName}: expected ${expectedCount}, got ${restoredCounts[colName] || 0}`);
    }
  }

  record.lastRestoreTestAt = new Date();
  record.lastRestoreTestStatus = 'PASSED';
  await record.save();

  return {
    backupId,
    checksumVerified: true,
    restoredCounts,
    lastRestoreTestAt: record.lastRestoreTestAt,
    lastRestoreTestStatus: record.lastRestoreTestStatus,
  };
}

async function getBackupStatusSummary() {
  const [latest, totalVerified, totalFailed, agg] = await Promise.all([
    BackupRecord.findOne({}).sort({ createdAt: -1 }).lean(),
    BackupRecord.countDocuments({ status: 'VERIFIED' }),
    BackupRecord.countDocuments({ status: 'FAILED' }),
    BackupRecord.aggregate([{ $group: { _id: null, totalBytes: { $sum: '$sizeBytes' } } }]),
  ]);

  return {
    latestBackup: latest || null,
    totalVerified,
    totalFailed,
    totalStorageBytes: agg[0]?.totalBytes || 0,
  };
}

module.exports = {
  createEncryptedBackup,
  verifyAndTestRestore,
  getBackupStatusSummary,
};
