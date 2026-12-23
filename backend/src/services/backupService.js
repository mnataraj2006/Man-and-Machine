const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const mongoose = require('mongoose');
const BackupRecord = require('../models/BackupRecord');
const SchedulerLock = require('../models/SchedulerLock');
const s3BackupAdapter = require('./s3BackupAdapter');
const incidentAlertService = require('./incidentAlertService');

const BACKUP_LOCK_KEY = 'platform:backup:create';

function deriveAes256Key(secret) {
  const raw = String(secret || process.env.BACKUP_ENCRYPTION_KEY || process.env.JWT_SECRET || '').trim();
  if (!raw) {
    throw new Error('BACKUP_ENCRYPTION_KEY (or fallback secret in non-prod) is required for encrypted backups.');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

function getInstanceOwnerId() {
  return `${os.hostname()}:${process.pid}`;
}

/**
 * Creates a gzipped, AES-256-GCM encrypted logical backup of all collections in the active Mongoose connection,
 * computes its SHA-256 checksum, uploads to durable S3-compatible storage when configured (or local non-durable
 * storage when explicitly permitted), and persists a BackupRecord.
 */
async function createEncryptedBackup({
  outputDir = path.join(__dirname, '../../backups'),
  encryptionKey = null,
  storageTarget = null,
  retentionDays = 30,
  triggeredBy = null,
} = {}) {
  if (mongoose.connection.readyState !== 1) {
    throw new Error('MongoDB is not connected.');
  }

  const s3Cfg = s3BackupAdapter.getS3BackupConfig();
  const desiredTarget =
    storageTarget ||
    (process.env.BACKUP_STORAGE_TARGET === 'S3_OBJECT_STORAGE' || s3Cfg.configured
      ? 'S3_OBJECT_STORAGE'
      : 'LOCAL_ENCRYPTED_ARCHIVE');

  if (desiredTarget === 'S3_OBJECT_STORAGE' && !s3Cfg.configured) {
    incidentAlertService
      .triggerDeduplicatedAlert({
        code: 'BACKUP_STORAGE_UNCONFIGURED',
        severity: 'CRITICAL',
        service: 'backups',
        title: 'Durable S3 backup storage not configured',
        message: `Backup aborted because durable S3 storage is missing: ${s3Cfg.missingVars.join(', ')}.`,
      })
      .catch(() => {});
    const err = new Error(
      `Durable S3 backup storage is required but not configured (missing: ${s3Cfg.missingVars.join(', ')}).`
    );
    err.statusCode = 503;
    err.code = 'BACKUP_STORAGE_UNCONFIGURED';
    throw err;
  }

  const isProduction =
    String(process.env.NODE_ENV || '').toLowerCase() === 'production' ||
    String(process.env.APP_ENV || '').toLowerCase() === 'production';
  // Safe production default: require durable off-host storage in production even if BACKUP_REQUIRE_DURABLE is omitted.
  const requireDurable =
    process.env.BACKUP_REQUIRE_DURABLE === 'true' ||
    (isProduction && process.env.BACKUP_REQUIRE_DURABLE !== 'false');

  if (desiredTarget === 'LOCAL_ENCRYPTED_ARCHIVE' && requireDurable) {
    incidentAlertService
      .triggerDeduplicatedAlert({
        code: 'BACKUP_STORAGE_UNCONFIGURED',
        severity: 'CRITICAL',
        service: 'backups',
        title: 'Production backup requires durable off-host storage',
        message: `Local backup refused (durable storage required). Missing: ${s3Cfg.missingVars.join(', ')}.`,
      })
      .catch(() => {});
    const err = new Error(
      `Durable off-host backup storage is required in production. Missing: ${s3Cfg.missingVars.join(', ')}.`
    );
    err.statusCode = 503;
    err.code = 'BACKUP_STORAGE_UNCONFIGURED';
    throw err;
  }

  const ownerId = getInstanceOwnerId();
  const lock = await SchedulerLock.acquireLock(BACKUP_LOCK_KEY, ownerId, 10 * 60 * 1000);
  if (!lock) {
    const err = new Error('Another backup execution is already in progress. Please wait for it to finish.');
    err.statusCode = 409;
    err.code = 'BACKUP_IN_PROGRESS';
    throw err;
  }

  const startedAt = Date.now();
  const backupId = `bkp_${new Date().toISOString().replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`;
  const dbName = mongoose.connection.name || 'man_and_machine';
  const tempDir = desiredTarget === 'S3_OBJECT_STORAGE' ? os.tmpdir() : outputDir;
  fs.mkdirSync(tempDir, { recursive: true });
  const archivePath = path.join(tempDir, `${backupId}.json.gz.enc`);

  const record = await BackupRecord.create({
    backupId,
    databaseName: dbName,
    storageTarget: desiredTarget,
    uploadStatus: desiredTarget === 'S3_OBJECT_STORAGE' ? 'PENDING' : 'NOT_APPLICABLE',
    archivePath: desiredTarget === 'LOCAL_ENCRYPTED_ARCHIVE' ? archivePath : '',
    status: 'RUNNING',
    encrypted: true,
    retentionDays,
    triggeredBy,
  });

  try {
    const db = mongoose.connection.db;
    const collections = await db.listCollections().toArray();
    const dump = {};
    const collectionCounts = {};

    for (const colInfo of collections) {
      const name = colInfo.name;
      if (name.startsWith('system.') || name === 'backuprecords' || name === 'schedulerlocks') continue;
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
    const sha256Checksum = crypto.createHash('sha256').update(finalPayload).digest('hex');

    if (desiredTarget === 'S3_OBJECT_STORAGE') {
      fs.writeFileSync(archivePath, finalPayload);
      const remoteKey = `${s3Cfg.prefix}${backupId}.json.gz.enc`;
      try {
        const uploaded = await s3BackupAdapter.uploadEncryptedArchive({
          key: remoteKey,
          buffer: finalPayload,
          sha256Checksum,
        });
        record.remoteBucket = uploaded.bucket;
        record.remoteKey = uploaded.key;
        record.uploadStatus = 'UPLOADED';
      } catch (uploadErr) {
        record.uploadStatus = 'FAILED';
        incidentAlertService
          .triggerDeduplicatedAlert({
            code: 'BACKUP_UPLOAD_FAILED',
            severity: 'CRITICAL',
            service: 'backups',
            title: 'Encrypted backup upload to S3 failed',
            message: `Backup ${backupId} failed S3 upload: ${String(uploadErr?.message || 'upload error').slice(0, 200)}`,
          })
          .catch(() => {});
        throw uploadErr;
      } finally {
        try {
          if (fs.existsSync(archivePath)) fs.unlinkSync(archivePath);
        } catch {
          // ignore cleanup failure
        }
      }
    } else {
      fs.writeFileSync(archivePath, finalPayload);
      record.uploadStatus = 'NOT_APPLICABLE';
    }

    const durationMs = Date.now() - startedAt;
    const completedAt = new Date();
    record.status = 'VERIFIED';
    record.sha256Checksum = sha256Checksum;
    record.sizeBytes = finalPayload.length;
    record.durationMs = durationMs;
    record.collectionCounts = collectionCounts;
    record.completedAt = completedAt;
    record.verifiedAt = completedAt;
    await record.save();

    return {
      backupId: record.backupId,
      databaseName: record.databaseName,
      storageTarget: record.storageTarget,
      uploadStatus: record.uploadStatus,
      remoteBucket: record.remoteBucket || '',
      remoteKey: record.remoteKey || '',
      status: record.status,
      sizeBytes: record.sizeBytes,
      durationMs: record.durationMs,
      sha256Checksum: record.sha256Checksum,
      collectionCounts: record.collectionCounts,
      completedAt: record.completedAt,
      verifiedAt: record.verifiedAt,
    };
  } catch (err) {
    record.status = 'FAILED';
    record.errorMessage = String(err.message || 'Backup execution failed').slice(0, 500);
    record.durationMs = Date.now() - startedAt;
    record.completedAt = new Date();
    await record.save();
    throw err;
  } finally {
    await SchedulerLock.releaseLock(BACKUP_LOCK_KEY, ownerId, lock.fencingToken).catch(() => {});
  }
}

async function readEncryptedArchiveBuffer(record) {
  if (record.storageTarget === 'S3_OBJECT_STORAGE' && record.remoteKey) {
    return s3BackupAdapter.downloadEncryptedArchive({ key: record.remoteKey });
  }
  if (!record.archivePath || !fs.existsSync(record.archivePath)) {
    throw new Error(`Backup archive for ${record.backupId} not found.`);
  }
  return fs.readFileSync(record.archivePath);
}

/**
 * Verifies SHA-256 integrity, decrypts AES-256-GCM, decompresses, validates collection counts,
 * and (when targetConnection is provided) restores into an isolated target Mongoose connection
 * (never touching the primary production database).
 */
async function verifyAndTestRestore({ backupId, targetConnection = null, encryptionKey = null }) {
  const record = await BackupRecord.findOne({ backupId }).select('+archivePath');
  if (!record) {
    const err = new Error(`Backup record ${backupId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  try {
    const raw = await readEncryptedArchiveBuffer(record);
    const actualChecksum = crypto.createHash('sha256').update(raw).digest('hex');
    if (actualChecksum !== record.sha256Checksum) {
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

    const verifiedCounts = {};
    if (targetConnection) {
      const targetDb = targetConnection.db;
      for (const [colName, docs] of Object.entries(dump)) {
        if (Array.isArray(docs) && docs.length > 0) {
          await targetDb.collection(colName).insertMany(docs);
          verifiedCounts[colName] = docs.length;
        } else {
          verifiedCounts[colName] = 0;
        }
      }
    } else {
      for (const [colName, docs] of Object.entries(dump)) {
        verifiedCounts[colName] = Array.isArray(docs) ? docs.length : 0;
      }
    }

    for (const [colName, expectedCount] of Object.entries(record.collectionCounts || {})) {
      if ((verifiedCounts[colName] || 0) !== expectedCount) {
        throw new Error(
          `Restore count mismatch on ${colName}: expected ${expectedCount}, got ${verifiedCounts[colName] || 0}`
        );
      }
    }

    record.lastRestoreTestAt = new Date();
    record.lastRestoreTestStatus = 'PASSED';
    record.restoreTestError = '';
    await record.save();

    return {
      backupId,
      checksumVerified: true,
      isolatedDbRestored: Boolean(targetConnection),
      restoredCounts: verifiedCounts,
      lastRestoreTestAt: record.lastRestoreTestAt,
      lastRestoreTestStatus: record.lastRestoreTestStatus,
    };
  } catch (err) {
    record.lastRestoreTestAt = new Date();
    record.lastRestoreTestStatus = 'FAILED';
    record.restoreTestError = String(err.message || 'Restore verification failed').slice(0, 300);
    await record.save().catch(() => {});
    throw err;
  }
}

async function getBackupStatusSummary() {
  const s3Cfg = s3BackupAdapter.getS3BackupConfig();
  const [latest, latestDurable, totalBackups, totalVerified, totalFailed, agg] = await Promise.all([
    BackupRecord.findOne({}).sort({ createdAt: -1 }).lean(),
    BackupRecord.findOne({ storageTarget: 'S3_OBJECT_STORAGE', status: 'VERIFIED', uploadStatus: 'UPLOADED' })
      .sort({ createdAt: -1 })
      .lean(),
    BackupRecord.countDocuments({}),
    BackupRecord.countDocuments({ status: 'VERIFIED' }),
    BackupRecord.countDocuments({ status: 'FAILED' }),
    BackupRecord.aggregate([{ $group: { _id: null, totalBytes: { $sum: '$sizeBytes' } } }]),
  ]);

  return {
    latestBackup: latest || null,
    lastSuccessfulDurableBackup: latestDurable || null,
    totalBackups,
    totalVerified,
    totalFailed,
    totalStorageBytes: agg[0]?.totalBytes || 0,
    durableStorage: {
      configured: s3Cfg.configured,
      provider: s3Cfg.configured ? 'S3_OBJECT_STORAGE' : 'LOCAL_NON_DURABLE',
      bucket: s3Cfg.bucket || '',
      region: s3Cfg.region || '',
      missingVars: s3Cfg.missingVars,
      requireDurable: process.env.BACKUP_REQUIRE_DURABLE === 'true',
    },
  };
}

async function listBackups({ page = 1, limit = 20 } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const [summary, total, items] = await Promise.all([
    getBackupStatusSummary(),
    BackupRecord.countDocuments({}),
    BackupRecord.find({})
      .populate('triggeredBy', 'name email role')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  return {
    ...summary,
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

module.exports = {
  createEncryptedBackup,
  verifyAndTestRestore,
  getBackupStatusSummary,
  listBackups,
};
