const crypto = require('crypto');
const zlib = require('zlib');
const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const Attendance = require('../models/Attendance');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const TenantExportJob = require('../models/TenantExportJob');
const s3BackupAdapter = require('./s3BackupAdapter');
const { recordDurablePlatformAudit } = require('./durablePlatformAuditService');

const BATCH_SIZE = 500;
const MAX_RECORDS_PER_DATASET = 50000;
const MAX_TOTAL_EXPORT_RECORDS = 150000;
const MAX_ARCHIVE_SIZE_BYTES = Number(process.env.TENANT_EXPORT_MAX_BYTES || 50 * 1024 * 1024); // 50 MB cap

/**
 * Explicit allowlists per dataset. Only these fields may ever leave the database.
 * Passwords, MFA secrets, recovery codes, session tokens, API/bridge credentials,
 * encryption keys, raw biometric templates, and other tenants' data are impossible to export.
 */
const DATASET_ALLOWLISTS = {
  tenant: ['_id', 'name', 'slug', 'status', 'contactEmail', 'contactPhone', 'timezone', 'currency', 'createdAt', 'updatedAt'],
  branches: ['_id', 'name', 'code', 'address', 'city', 'state', 'phone', 'email', 'status', 'isHeadquarters', 'createdAt'],
  members: [
    '_id', 'clientId', 'name', 'email', 'phone', 'gender', 'dateOfBirth', 'address',
    'branchId', 'status', 'joiningDate', 'importedId', 'biometricPin', 'createdAt',
  ],
  employees: [
    '_id', 'employeeCode', 'name', 'email', 'phone', 'gender', 'department', 'designation',
    'employmentType', 'branchId', 'status', 'joiningDate', 'exitDate', 'biometricPin', 'createdAt',
  ],
  membershipPlans: ['_id', 'name', 'code', 'description', 'planType', 'durationDays', 'durationMonths', 'status', 'createdAt'],
  memberships: [
    '_id', 'clientProfileId', 'userId', 'branchId', 'planId', 'planName', 'status',
    'startDate', 'expiryDate', 'durationDays', 'basePrice', 'joiningFee', 'discountType',
    'discountValue', 'finalAmount', 'createdAt',
  ],
  attendance: ['_id', 'clientProfileId', 'userId', 'branchId', 'date', 'checkInTime', 'checkOutTime', 'source', 'status', 'createdAt'],
  payments: [
    '_id', 'clientProfileId', 'userId', 'branchId', 'invoiceId', 'membershipId',
    'transactionId', 'receiptNumber', 'referenceNumber', 'description', 'amount',
    'paymentMethod', 'status', 'date', 'notes', 'createdAt',
  ],
  invoices: [
    '_id', 'invoiceNumber', 'clientProfileId', 'userId', 'branchId', 'membershipId',
    'status', 'issueDate', 'dueDate', 'subtotal', 'discountAmount', 'taxAmount',
    'totalAmount', 'paidAmount', 'balanceDue', 'createdAt',
  ],
};

const DATASET_MODELS = {
  tenant: { model: Tenant, isRoot: true },
  branches: { model: Branch },
  members: { model: ClientProfile },
  employees: { model: Employee },
  membershipPlans: { model: MembershipPlan },
  memberships: { model: Membership },
  attendance: { model: Attendance },
  payments: { model: Payment },
  invoices: { model: Invoice },
};

const EXCLUDED_EXPORT_FIELDS = [
  'passwords',
  'sessionTokens',
  'mfaSecrets',
  'recoveryCodes',
  'apiCredentials',
  'bridgeCredentials',
  'encryptionKeys',
  'biometricTemplates',
  'otherTenants',
];

function getExportEncryptionKey() {
  const raw = String(
    process.env.TENANT_EXPORT_ENCRYPTION_KEY ||
      process.env.BACKUP_ENCRYPTION_KEY ||
      process.env.MFA_ENCRYPTION_KEY ||
      ''
  ).trim();
  if (/^[a-fA-F0-9]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  if (raw.length >= 16) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('TENANT_EXPORT_ENCRYPTION_KEY (or BACKUP_ENCRYPTION_KEY) is required in production.');
  }
  return crypto.createHash('sha256').update('gymos-dev-export-key-do-not-use-in-prod', 'utf8').digest();
}

function encryptBufferAes256Gcm(plainBuffer) {
  const key = getExportEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Format: [4B magic "GEXP"][12B iv][16B authTag][ciphertext]
  const magic = Buffer.from('GEXP', 'ascii');
  return Buffer.concat([magic, iv, authTag, encrypted]);
}

function decryptBufferAes256Gcm(payloadBuffer) {
  if (!Buffer.isBuffer(payloadBuffer) || payloadBuffer.length < 32) {
    throw new Error('Encrypted export payload is corrupted or truncated.');
  }
  const magic = payloadBuffer.subarray(0, 4).toString('ascii');
  if (magic !== 'GEXP') {
    throw new Error('Unsupported encrypted export format.');
  }
  const iv = payloadBuffer.subarray(4, 16);
  const authTag = payloadBuffer.subarray(16, 32);
  const ciphertext = payloadBuffer.subarray(32);
  const key = getExportEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function pickAllowlisted(doc, fields) {
  const out = {};
  for (const field of fields) {
    const val = doc[field];
    if (val === undefined) continue;
    if (val instanceof Date) {
      out[field] = val.toISOString();
    } else if (val && typeof val === 'object' && typeof val.toHexString === 'function') {
      out[field] = val.toHexString();
    } else {
      out[field] = val;
    }
  }
  return out;
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function rowsToCsv(rows, columns) {
  const header = columns.join(',');
  const lines = rows.map((row) => columns.map((col) => escapeCsvCell(row[col])).join(','));
  return [header, ...lines].join('\r\n');
}

// Pure-Node CRC32 table for standard PKZIP archive creation
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let j = 0; j < 8; j += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const deflated = zlib.deflateRawSync(dataBuf);
    const sum = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(sum, 14);
    localHeader.writeUInt32LE(deflated.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, deflated);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(sum, 16);
    centralHeader.writeUInt32LE(deflated.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + deflated.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

async function extractDatasetBounded(datasetName, tenantId, dateRange = null) {
  const meta = DATASET_MODELS[datasetName];
  const allowlist = DATASET_ALLOWLISTS[datasetName];
  if (!meta || !allowlist) return [];

  const projection = allowlist.join(' ');
  if (meta.isRoot) {
    const doc = await meta.model.findById(tenantId).select(projection).lean();
    return doc ? [pickAllowlisted(doc, allowlist)] : [];
  }

  const query = { tenantId };
  if (dateRange?.from || dateRange?.to) {
    const range = {};
    if (dateRange.from) range.$gte = new Date(dateRange.from);
    if (dateRange.to) range.$lte = new Date(dateRange.to);
    query.createdAt = range;
  }

  const rows = [];
  let skip = 0;
  while (rows.length < MAX_RECORDS_PER_DATASET) {
    const batch = await meta.model
      .find(query)
      .select(projection)
      .sort({ _id: 1 })
      .skip(skip)
      .limit(BATCH_SIZE)
      .lean();
    if (!batch.length) break;
    for (const doc of batch) {
      rows.push(pickAllowlisted(doc, allowlist));
    }
    if (batch.length < BATCH_SIZE) break;
    skip += batch.length;
  }
  return rows;
}

async function generateTenantExportArchive({ tenantId, exportId, datasets, format = 'JSON', dateRange = null }) {
  const extracted = {};
  const recordCounts = {};
  const fileChecksums = {};
  let runningTotal = 0;

  for (const ds of datasets) {
    if (!DATASET_ALLOWLISTS[ds]) continue;
    const rows = await extractDatasetBounded(ds, tenantId, dateRange);
    runningTotal += rows.length;
    if (runningTotal > MAX_TOTAL_EXPORT_RECORDS) {
      const err = new Error(
        `Export exceeds maximum total record limit (${MAX_TOTAL_EXPORT_RECORDS}). Narrow the date range or datasets.`
      );
      err.statusCode = 413;
      throw err;
    }
    extracted[ds] = rows;
    recordCounts[ds] = rows.length;
  }

  const totalRecords = Object.values(recordCounts).reduce((s, n) => s + Number(n || 0), 0);
  const manifestBase = {
    exportId,
    tenantId: String(tenantId),
    schemaVersion: '1.0',
    format,
    datasets: Object.keys(extracted),
    recordCounts,
    totalRecords,
    excludedCategories: EXCLUDED_EXPORT_FIELDS,
    generatedAt: new Date().toISOString(),
  };

  let plainBuffer;
  let contentType;
  let fileExtension;

  if (format === 'ZIP') {
    const entries = [];
    for (const [ds, rows] of Object.entries(extracted)) {
      const csvBuf = Buffer.from(rowsToCsv(rows, DATASET_ALLOWLISTS[ds]), 'utf8');
      fileChecksums[`${ds}.csv`] = crypto.createHash('sha256').update(csvBuf).digest('hex');
      entries.push({ name: `${ds}.csv`, data: csvBuf });
    }
    const manifestJson = Buffer.from(JSON.stringify({ ...manifestBase, fileChecksums }, null, 2), 'utf8');
    entries.unshift({ name: 'manifest.json', data: manifestJson });
    plainBuffer = buildZipBuffer(entries);
    contentType = 'application/zip';
    fileExtension = 'zip';
  } else if (format === 'CSV') {
    const sections = [];
    for (const [ds, rows] of Object.entries(extracted)) {
      const csv = rowsToCsv(rows, DATASET_ALLOWLISTS[ds]);
      sections.push(`# DATASET: ${ds}\r\n${csv}`);
      fileChecksums[`${ds}.csv`] = crypto.createHash('sha256').update(csv, 'utf8').digest('hex');
    }
    plainBuffer = Buffer.from(sections.join('\r\n\r\n'), 'utf8');
    contentType = 'text/csv; charset=utf-8';
    fileExtension = 'csv';
  } else {
    const payload = { manifest: manifestBase, datasets: extracted };
    plainBuffer = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
    contentType = 'application/json; charset=utf-8';
    fileExtension = 'json';
  }

  if (plainBuffer.length > MAX_ARCHIVE_SIZE_BYTES) {
    const err = new Error(
      `Export archive exceeds maximum allowed size (${Math.round(MAX_ARCHIVE_SIZE_BYTES / (1024 * 1024))} MB). Narrow the date range or datasets.`
    );
    err.statusCode = 413;
    throw err;
  }

  const sha256Checksum = crypto.createHash('sha256').update(plainBuffer).digest('hex');
  const encryptedBuffer = encryptBufferAes256Gcm(plainBuffer);
  const encryptedSha256 = crypto.createHash('sha256').update(encryptedBuffer).digest('hex');

  return {
    plainBuffer,
    encryptedBuffer,
    contentType,
    fileExtension,
    sha256Checksum,
    encryptedSha256,
    sizeBytes: plainBuffer.length,
    manifest: {
      ...manifestBase,
      sha256Checksum,
      encryptedSha256,
      fileChecksums,
      sizeBytes: plainBuffer.length,
      generatedAt: new Date(manifestBase.generatedAt),
    },
  };
}

async function processTenantExportJob(exportId) {
  const existing = await TenantExportJob.findOne({ exportId });
  if (!existing) {
    const err = new Error(`Export job ${exportId} not found.`);
    err.statusCode = 404;
    throw err;
  }
  const s3Cfg = s3BackupAdapter.getS3BackupConfig();
  if (!s3Cfg.configured) {
    existing.status = 'STORAGE_REQUIRED';
    existing.storageTarget = 'NONE';
    existing.failureReason = `Durable private object storage is not configured (missing: ${s3Cfg.missingVars.join(', ')}).`;
    await existing.save();
    return existing;
  }

  // Atomic worker claim with lease so recovery cannot reclaim an actively processing job
  const LEASE_DURATION_MS = 10 * 60 * 1000;
  const now = new Date();
  const job = await TenantExportJob.findOneAndUpdate(
    {
      exportId,
      $or: [
        { status: { $in: ['PENDING', 'QUEUED', 'FAILED'] } },
        { status: { $in: ['PROCESSING', 'UPLOADING', 'VERIFYING'] }, leaseExpiresAt: { $lt: now } },
      ],
    },
    {
      $set: {
        status: 'PROCESSING',
        progressPercent: 10,
        leaseExpiresAt: new Date(Date.now() + LEASE_DURATION_MS),
        failureReason: '',
      },
    },
    { returnDocument: 'after' }
  );
  if (!job) {
    return existing;
  }

  try {
    const archive = await generateTenantExportArchive({
      tenantId: job.tenantId,
      exportId: job.exportId,
      datasets: job.datasets,
      format: job.format,
      dateRange: job.dateRange,
    });
    job.progressPercent = 65;
    job.status = 'UPLOADING';
    job.leaseExpiresAt = new Date(Date.now() + LEASE_DURATION_MS);
    await job.save();

    const remoteKey = `${s3Cfg.prefix}tenant-exports/${String(job.tenantId)}/${job.exportId}.${archive.fileExtension}.enc`;
    await s3BackupAdapter.uploadEncryptedArchive({
      key: remoteKey,
      buffer: archive.encryptedBuffer,
      sha256Checksum: archive.encryptedSha256,
    });

    job.status = 'VERIFYING';
    job.progressPercent = 90;
    job.leaseExpiresAt = new Date(Date.now() + LEASE_DURATION_MS);
    await job.save();

    job.status = 'READY';
    job.progressPercent = 100;
    job.leaseExpiresAt = null;
    job.storageTarget = 'S3_OBJECT_STORAGE';
    job.remoteKey = remoteKey;
    job.manifest = archive.manifest;
    job.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    job.failureReason = '';
    await job.save();
    return job;
  } catch (err) {
    job.status = 'FAILED';
    job.leaseExpiresAt = null;
    job.failureReason = String(err.message || 'Export processing failed.').slice(0, 400);
    await job.save();
    throw err;
  }
}

async function downloadTenantExportArchive({ exportId, actorUser, req = null }) {
  const job = await TenantExportJob.findOne({ exportId });
  if (!job) {
    const err = new Error('Export job not found.');
    err.statusCode = 404;
    throw err;
  }
  if (job.expiresAt && new Date(job.expiresAt) < new Date()) {
    job.status = 'EXPIRED';
    await job.save();
    const err = new Error('This export archive has expired.');
    err.statusCode = 410;
    throw err;
  }
  if (job.status !== 'READY' || !job.remoteKey) {
    const err = new Error(`Export archive is not ready for download (status: ${job.status}).`);
    err.statusCode = 409;
    throw err;
  }

  const encrypted = await s3BackupAdapter.downloadEncryptedArchive({ key: job.remoteKey });
  const plainBuffer = decryptBufferAes256Gcm(encrypted);
  const actualSha = crypto.createHash('sha256').update(plainBuffer).digest('hex');
  if (job.manifest?.sha256Checksum && actualSha !== job.manifest.sha256Checksum) {
    const err = new Error('Export archive integrity check failed (SHA-256 mismatch).');
    err.statusCode = 500;
    throw err;
  }

  job.downloadCount = Number(job.downloadCount || 0) + 1;
  job.lastDownloadedAt = new Date();
  await job.save();

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'DATA_EXPORT',
    action: 'TENANT_EXPORT_DOWNLOADED',
    targetEntity: 'TenantExportJob',
    targetId: job._id,
    tenantId: job.tenantId,
    newState: { exportId: job.exportId, downloadCount: job.downloadCount, format: job.format },
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  const ext = job.format === 'ZIP' ? 'zip' : job.format === 'CSV' ? 'csv' : 'json';
  const contentType =
    job.format === 'ZIP'
      ? 'application/zip'
      : job.format === 'CSV'
        ? 'text/csv; charset=utf-8'
        : 'application/json; charset=utf-8';

  return {
    buffer: plainBuffer,
    contentType,
    filename: `${job.exportId}.${ext}`,
    sha256Checksum: actualSha,
    job,
  };
}

async function expireOldTenantExports(now = new Date()) {
  const s3Cfg = s3BackupAdapter.getS3BackupConfig();
  const expiredJobs = await TenantExportJob.find({
    $or: [
      { status: { $in: ['READY', 'PENDING', 'QUEUED', 'STORAGE_REQUIRED'] }, expiresAt: { $lt: now } },
      { remoteCleanupPending: true, remoteKey: { $ne: '' } },
    ],
  })
    .select('_id exportId remoteKey')
    .lean();

  let remoteDeletedCount = 0;
  let cleanupPendingCount = 0;
  let expiredCount = 0;

  for (const j of expiredJobs) {
    if (!j.remoteKey) {
      await TenantExportJob.updateOne({ _id: j._id }, { $set: { status: 'EXPIRED', remoteCleanupPending: false } });
      expiredCount += 1;
      continue;
    }
    if (!s3Cfg.configured) {
      // Retain remoteKey and mark cleanup pending until storage is available
      await TenantExportJob.updateOne({ _id: j._id }, { $set: { status: 'EXPIRED', remoteCleanupPending: true } });
      cleanupPendingCount += 1;
      expiredCount += 1;
      continue;
    }
    try {
      const del = await s3BackupAdapter.deleteEncryptedArchive({ key: j.remoteKey });
      if (del && del.deleted) {
        await TenantExportJob.updateOne(
          { _id: j._id },
          { $set: { status: 'EXPIRED', remoteKey: '', remoteCleanupPending: false } }
        );
        remoteDeletedCount += 1;
      } else {
        await TenantExportJob.updateOne({ _id: j._id }, { $set: { status: 'EXPIRED', remoteCleanupPending: true } });
        cleanupPendingCount += 1;
      }
      expiredCount += 1;
    } catch (err) {
      console.warn(`[PO-13] Failed to delete expired export object ${j.remoteKey}; retaining for retry:`, err.message);
      await TenantExportJob.updateOne({ _id: j._id }, { $set: { status: 'EXPIRED', remoteCleanupPending: true } });
      cleanupPendingCount += 1;
      expiredCount += 1;
    }
  }

  return { expiredCount, remoteDeletedCount, cleanupPendingCount };
}

async function recoverStaleAndPendingExports({ staleAfterMs = 15 * 60 * 1000 } = {}) {
  const now = new Date();
  const cutoff = new Date(Date.now() - staleAfterMs);
  // Only reclaim jobs whose lease expired (or legacy jobs without a lease past staleAfterMs)
  const recovered = await TenantExportJob.updateMany(
    {
      status: { $in: ['PROCESSING', 'UPLOADING', 'VERIFYING'] },
      $or: [
        { leaseExpiresAt: { $ne: null, $lt: now } },
        { leaseExpiresAt: null, updatedAt: { $lt: cutoff } },
      ],
    },
    { $set: { status: 'PENDING', progressPercent: 0, leaseExpiresAt: null, failureReason: 'Recovered expired worker lease.' } }
  );
  const pendingJobs = await TenantExportJob.find({ status: 'PENDING' })
    .select('exportId')
    .limit(50)
    .lean();
  const { enqueueTenantExportBackground } = require('./platformPhase3OpsService');
  let reEnqueuedCount = 0;
  for (const pj of pendingJobs) {
    const res = await enqueueTenantExportBackground(pj.exportId, { forceNewJobId: true });
    if (res.queued) reEnqueuedCount += 1;
  }
  return {
    recoveredStaleCount: recovered.modifiedCount || 0,
    pendingFound: pendingJobs.length,
    reEnqueuedCount,
  };
}

module.exports = {
  DATASET_ALLOWLISTS,
  EXCLUDED_EXPORT_FIELDS,
  encryptBufferAes256Gcm,
  decryptBufferAes256Gcm,
  generateTenantExportArchive,
  processTenantExportJob,
  downloadTenantExportArchive,
  expireOldTenantExports,
  recoverStaleAndPendingExports,
};
