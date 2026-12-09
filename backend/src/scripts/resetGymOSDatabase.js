const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EJSON } = require('bson');

if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.join(__dirname, '../../.env') });
}

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const dashboardCache = require('../utils/dashboardCache');

const EXPECTED_CONFIRM_TOKEN = 'RESET_MAN_AND_MACHINE_CLEAN_SLATE';
const DEFAULT_TARGET_DB = 'man_and_machine';
const ROOT_DIR = path.resolve(__dirname, '../../..');
const BACKUPS_ROOT = path.resolve(__dirname, '../../backups');
const UPLOADS_TENANTS_DIR = path.resolve(__dirname, '../../uploads/tenants');

/**
 * Explicit collection retention & cleanup policy.
 * Ordered so dependent/child operational collections are cleared before parent collections.
 */
const COLLECTION_POLICIES = [
  // 1. Biometric & ADMS operational data (leaf logs/events/commands first)
  { name: 'biometricdevicelogs', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Historical raw biometric device logs' },
  { name: 'accesscontrolevents', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Historical access control events' },
  { name: 'biometricdevicecommands', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Pending/historical device commands' },
  { name: 'biometricdevicesyncjobs', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Device synchronization job history' },
  { name: 'biometricenrollments', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Member/staff biometric enrollment records' },
  { name: 'biometricconsents', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Member biometric consent records' },
  { name: 'biometricusermappings', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Biometric PIN-to-user mappings' },
  { name: 'biometricpinsequences', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Tenant biometric PIN counters (reset to clean state)' },
  { name: 'admsbridgestates', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'ADMS bridge heartbeat/sync states' },
  { name: 'bridgepairingcodes', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Transient bridge pairing codes' },
  { name: 'bridgeregistrations', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'ADMS bridge registrations and pairings' },
  { name: 'identityreservations', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Tenant biometric/member identity reservations' },
  { name: 'migrationjobs', action: 'CLEAR_ALL', category: 'Migration Center', reason: 'Tenant migration jobs' },
  { name: 'migrationsessions', action: 'CLEAR_ALL', category: 'Migration Center', reason: 'Tenant migration sessions' },
  { name: 'migrationstagingrecords', action: 'CLEAR_ALL', category: 'Migration Center', reason: 'Tenant migration staging records' },
  { name: 'biometricdevices', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Registered biometric hardware devices' },
  { name: 'accesscontrollers', action: 'CLEAR_ALL', category: 'Biometric & ADMS', reason: 'Registered physical access controllers' },

  // 2. Attendance, workouts & fitness operational data
  { name: 'attendancenotifications', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Historical attendance alerts' },
  { name: 'attendances', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Historical check-in/check-out records' },
  { name: 'workoutsessions', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Member workout session records' },
  { name: 'workoutplans', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Trainer/member workout plans' },
  { name: 'progressrecords', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Member body measurement & progress records' },
  { name: 'exercises', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Tenant-scoped exercise catalog records' },
  { name: 'trainernotes', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Trainer notes on members' },
  { name: 'trainerbookings', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Personal training bookings' },
  { name: 'trainingappointments', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Training appointments' },
  { name: 'trainerprofiles', action: 'CLEAR_ALL', category: 'Attendance & Fitness', reason: 'Trainer profiles' },

  // 3. Gym memberships, clients, staff & enquiries
  { name: 'memberships', action: 'CLEAR_ALL', category: 'Memberships & CRM', reason: 'Member subscriptions & renewals' },
  { name: 'membershipplans', action: 'CLEAR_ALL', category: 'Memberships & CRM', reason: 'Gym-level membership plans' },
  { name: 'clientprofiles', action: 'CLEAR_ALL', category: 'Memberships & CRM', reason: 'Gym member/client profiles' },
  { name: 'clientsequences', action: 'CLEAR_ALL', category: 'Memberships & CRM', reason: 'Gym member ID sequences' },
  { name: 'employees', action: 'CLEAR_ALL', category: 'Memberships & CRM', reason: 'Gym staff & employee records' },
  { name: 'staffinvitations', action: 'CLEAR_ALL', category: 'Memberships & CRM', reason: 'Pending/historical staff invitations' },
  { name: 'enquiries', action: 'CLEAR_ALL', category: 'Memberships & CRM', reason: 'Gym leads & enquiries' },

  // 4. Gym financial data
  { name: 'refundrecords', action: 'CLEAR_ALL', category: 'Gym Financials', reason: 'Member refund records' },
  { name: 'payments', action: 'CLEAR_ALL', category: 'Gym Financials', reason: 'Member payment transactions' },
  { name: 'invoices', action: 'CLEAR_ALL', category: 'Gym Financials', reason: 'Member invoices' },
  { name: 'expenses', action: 'CLEAR_ALL', category: 'Gym Financials', reason: 'Gym expense records' },
  { name: 'financecounters', action: 'CLEAR_ALL', category: 'Gym Financials', reason: 'Tenant invoice/receipt numbering sequences' },
  { name: 'financeconfigs', action: 'CLEAR_ALL', category: 'Gym Financials', reason: 'Tenant financial configurations' },

  // 5. Communications & notifications
  { name: 'notifications', action: 'CLEAR_ALL', category: 'Communications', reason: 'In-app notifications' },
  { name: 'emaillogs', action: 'CLEAR_ALL', category: 'Communications', reason: 'Email delivery logs' },
  { name: 'emailtemplates', action: 'CLEAR_ALL', category: 'Communications', reason: 'Tenant-scoped email templates' },
  { name: 'smslogs', action: 'CLEAR_ALL', category: 'Communications', reason: 'SMS delivery logs' },
  { name: 'smstemplates', action: 'CLEAR_ALL', category: 'Communications', reason: 'Tenant-scoped SMS templates' },
  { name: 'smssettings', action: 'CLEAR_ALL', category: 'Communications', reason: 'Tenant SMS provider settings' },
  { name: 'whatsappmessages', action: 'CLEAR_ALL', category: 'Communications', reason: 'WhatsApp message histories' },
  { name: 'whatsapptemplates', action: 'CLEAR_ALL', category: 'Communications', reason: 'WhatsApp templates' },
  { name: 'whatsappautomations', action: 'CLEAR_ALL', category: 'Communications', reason: 'Tenant WhatsApp automation rules' },

  // 6. Tenant CMS, configuration, roles & branches
  { name: 'websitecontents', action: 'CLEAR_ALL', category: 'Tenant & CMS', reason: 'Tenant website CMS content' },
  { name: 'websitemedias', action: 'CLEAR_ALL', category: 'Tenant & CMS', reason: 'Tenant website media records' },
  { name: 'dashboardconfigurations', action: 'CLEAR_ALL', category: 'Tenant & CMS', reason: 'Tenant dashboard configurations' },
  { name: 'customroles', action: 'CLEAR_ALL', category: 'Tenant & CMS', reason: 'Tenant custom RBAC roles' },
  { name: 'tenantusagecounters', action: 'CLEAR_ALL', category: 'Tenant & CMS', reason: 'Tenant quota & usage counters' },
  { name: 'branches', action: 'CLEAR_ALL', category: 'Tenant & CMS', reason: 'Gym branches' },

  // 7. SaaS commercial subscriptions, plans, billing & support
  { name: 'saaswebhookevents', action: 'CLEAR_ALL', category: 'SaaS Billing & Plans', reason: 'SaaS payment webhook events' },
  { name: 'saaspayments', action: 'CLEAR_ALL', category: 'SaaS Billing & Plans', reason: 'SaaS subscription payment records' },
  { name: 'saasinvoices', action: 'CLEAR_ALL', category: 'SaaS Billing & Plans', reason: 'SaaS platform invoices' },
  { name: 'saassubscriptions', action: 'CLEAR_ALL', category: 'SaaS Billing & Plans', reason: 'Tenant SaaS subscriptions' },
  { name: 'saasplanversions', action: 'RETAIN_ALL', category: 'SaaS Billing & Plans', reason: 'Preserve SaaS subscription plan version definitions' },
  { name: 'saasplans', action: 'RETAIN_ALL', category: 'SaaS Billing & Plans', reason: 'Preserve SaaS subscription plans for registration' },
  { name: 'saasfeatures', action: 'RETAIN_ALL', category: 'SaaS Billing & Plans', reason: 'Preserve platform feature catalog' },
  { name: 'pendinggymregistrations', action: 'CLEAR_ALL', category: 'SaaS Billing & Plans', reason: 'Pending gym registrations' },
  { name: 'supporttickets', action: 'CLEAR_ALL', category: 'Platform Operations', reason: 'Tenant support tickets' },
  { name: 'platformannouncements', action: 'CLEAR_ALL', category: 'Platform Operations', reason: 'Platform announcements' },
  { name: 'platformsupportaccesssessions', action: 'CLEAR_ALL', category: 'Platform Operations', reason: 'Support impersonation sessions' },
  { name: 'backuprecords', action: 'CLEAR_ALL', category: 'Platform Operations', reason: 'Historical backup metadata records' },

  // 8. Tenants (after all tenant-scoped child records)
  { name: 'tenants', action: 'CLEAR_ALL', category: 'Tenants', reason: 'Registered gym tenants' },

  // 9. Users (retain ONLY the verified PLATFORM_OWNER, increment tokenVersion)
  { name: 'users', action: 'RETAIN_SUPER_ADMIN_ONLY', category: 'Users & Auth', reason: 'Retain ONLY verified PLATFORM_OWNER; delete all other users; increment tokenVersion to revoke old sessions' },

  // 10. Auth sessions, rate limits, queues & scheduler locks
  { name: 'revokedtokens', action: 'CLEAR_ALL', category: 'Auth & Runtime', reason: 'Expired/historical revoked JWT records' },
  { name: 'ratelimitbuckets', action: 'CLEAR_ALL', category: 'Auth & Runtime', reason: 'Transient rate-limit buckets' },
  { name: 'schedulerlocks', action: 'CLEAR_ALL', category: 'Auth & Runtime', reason: 'Scheduler lease locks' },
  { name: 'outboxevents', action: 'CLEAR_ALL', category: 'Auth & Runtime', reason: 'Pending/historical outbox worker events' },
  { name: 'idempotencyrecords', action: 'CLEAR_ALL', category: 'Auth & Runtime', reason: 'API idempotency keys' },

  // 11. Essential Platform Infrastructure (Retained / Reset)
  { name: 'platformsettings', action: 'RETAIN_PLATFORM_SETTINGS', category: 'Platform Infrastructure', reason: 'Retain PLATFORM_SETTINGS doc for platform startup & settings page; clear updatedBy' },
  { name: 'saasbillingconfigs', action: 'RETAIN_AND_RESET_SAAS_BILLING_CONFIG', category: 'Platform Infrastructure', reason: 'Retain PLATFORM_SAAS_CONFIG & DEFAULT config docs; reset invoiceSequence to 0' },
  { name: 'migrationrecords', action: 'RETAIN_ALL', category: 'Platform Infrastructure', reason: 'Schema migration tracking records' },

  // 12. Audit logs (clear historical, insert 1 reset audit record)
  { name: 'platformauditlogs', action: 'CLEAR_AND_LOG_RESET', category: 'Platform Audit', reason: 'Clear historical audit records and write 1 administrative reset audit entry' },
];

const POLICY_MAP = new Map(COLLECTION_POLICIES.map((p) => [p.name, p]));

function parseArgs(argv) {
  const args = {
    mode: null,
    targetDb: DEFAULT_TARGET_DB,
    confirm: '',
    backupDir: '',
    cleanUploads: true,
    writeReports: true,
  };

  for (const raw of argv) {
    if (raw === '--dry-run') args.mode = 'dry-run';
    else if (raw === '--backup') args.mode = 'backup';
    else if (raw === '--verify-backup') args.mode = 'verify-backup';
    else if (raw === '--execute') args.mode = 'execute';
    else if (raw === '--verify') args.mode = 'verify';
    else if (raw.startsWith('--target-db=')) args.targetDb = raw.slice('--target-db='.length).trim();
    else if (raw.startsWith('--confirm=')) args.confirm = raw.slice('--confirm='.length).trim();
    else if (raw.startsWith('--backup-dir=')) args.backupDir = raw.slice('--backup-dir='.length).trim();
    else if (raw === '--no-clean-uploads') args.cleanUploads = false;
    else if (raw === '--no-reports') args.writeReports = false;
  }

  return args;
}

function getSanitizedTarget(conn) {
  const uri = process.env.MONGODB_URI || '';
  const isAtlas = uri.includes('mongodb+srv://') || uri.includes('mongodb.net');
  const isLocal = uri.includes('127.0.0.1') || uri.includes('localhost') || !uri;
  return {
    environment: process.env.NODE_ENV || 'development',
    deploymentType: isAtlas ? 'MongoDB Atlas' : isLocal ? 'Local MongoDB' : 'MongoDB',
    host: conn.connection.host,
    port: conn.connection.port || null,
    databaseName: conn.connection.name,
  };
}

function validateTargetDatabase(conn, expectedDb) {
  if (process.env.NODE_ENV === 'test' || process.env.APP_ENV === 'test') {
    throw new Error('Refusing to run resetGymOSDatabase in test environment.');
  }
  const actualDb = conn.connection.name;
  if (!actualDb || actualDb !== expectedDb) {
    throw new Error(`Target database mismatch. Expected "${expectedDb}", got "${actualDb}". Aborting.`);
  }
}

async function identifyUniqueSuperAdmin(db) {
  const owners = await db
    .collection('users')
    .find(
      { role: 'PLATFORM_OWNER' },
      {
        projection: {
          _id: 1,
          name: 1,
          email: 1,
          phone: 1,
          role: 1,
          status: 1,
          tenantId: 1,
          branchId: 1,
          permissions: 1,
          tokenVersion: 1,
          'mfa.enabled': 1,
          'mfa.enrolledAt': 1,
          lastLoginAt: 1,
          createdAt: 1,
          password: 1,
        },
      }
    )
    .toArray();

  if (owners.length === 0) {
    throw new Error('FAIL-CLOSED: No PLATFORM_OWNER account found in users collection.');
  }
  if (owners.length > 1) {
    throw new Error(`FAIL-CLOSED: Multiple (${owners.length}) PLATFORM_OWNER accounts found. Explicit disambiguation required.`);
  }

  const owner = owners[0];
  if (owner.status !== 'ACTIVE') {
    throw new Error(`FAIL-CLOSED: PLATFORM_OWNER account ${owner.email} is not ACTIVE (status=${owner.status}).`);
  }
  if (owner.tenantId != null || owner.branchId != null) {
    throw new Error(`FAIL-CLOSED: PLATFORM_OWNER account ${owner.email} has non-null tenantId or branchId.`);
  }
  if (!owner.password || typeof owner.password !== 'string' || owner.password.length < 20) {
    throw new Error(`FAIL-CLOSED: PLATFORM_OWNER account ${owner.email} does not have a valid password hash.`);
  }

  const envOwnerEmail = String(process.env.PLATFORM_OWNER_EMAIL || '').toLowerCase().trim();
  if (envOwnerEmail && owner.email.toLowerCase() !== envOwnerEmail) {
    throw new Error(`FAIL-CLOSED: PLATFORM_OWNER email "${owner.email}" does not match PLATFORM_OWNER_EMAIL "${envOwnerEmail}".`);
  }

  // Return sanitized metadata (NEVER expose password hash)
  return {
    _id: String(owner._id),
    objectId: owner._id,
    name: owner.name,
    email: owner.email,
    phone: owner.phone || '',
    role: owner.role,
    status: owner.status,
    tenantId: owner.tenantId,
    branchId: owner.branchId,
    permissions: Array.isArray(owner.permissions) ? owner.permissions : [],
    tokenVersion: typeof owner.tokenVersion === 'number' ? owner.tokenVersion : 0,
    mfaEnabled: Boolean(owner.mfa?.enabled),
    mfaEnrolledAt: owner.mfa?.enrolledAt || null,
    hasPasswordHash: true,
    lastLoginAt: owner.lastLoginAt || null,
    createdAt: owner.createdAt || null,
  };
}

async function discoverCollections(db) {
  const rawCols = await db.listCollections().toArray();
  const names = rawCols.map((c) => c.name).sort((a, b) => a.localeCompare(b));
  const unknown = names.filter((n) => !POLICY_MAP.has(n));
  if (unknown.length > 0) {
    throw new Error(`FAIL-CLOSED: Unclassified collections discovered in database: ${unknown.join(', ')}. Update COLLECTION_POLICIES before proceeding.`);
  }

  const ordered = [];
  for (const policy of COLLECTION_POLICIES) {
    if (names.includes(policy.name)) {
      const count = await db.collection(policy.name).countDocuments();
      const indexes = await db.collection(policy.name).indexes();
      ordered.push({ ...policy, count, indexCount: indexes.length });
    }
  }
  return ordered;
}

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

async function createBackup(db, targetInfo, collections) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(BACKUPS_ROOT, `pre-reset-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const manifest = {
    createdAt: new Date().toISOString(),
    target: targetInfo,
    totalCollections: collections.length,
    totalDocuments: 0,
    collections: [],
  };

  for (const col of collections) {
    const docs = await db.collection(col.name).find({}).toArray();
    const indexes = await db.collection(col.name).indexes();
    const payload = EJSON.stringify({ collection: col.name, indexes, documents: docs }, { relaxed: false });
    const fileName = `${col.name}.ejson.json`;
    const filePath = path.join(backupDir, fileName);
    fs.writeFileSync(filePath, payload, 'utf8');

    manifest.totalDocuments += docs.length;
    manifest.collections.push({
      name: col.name,
      fileName,
      documentCount: docs.length,
      indexCount: indexes.length,
      sha256: sha256(payload),
      bytes: Buffer.byteLength(payload, 'utf8'),
    });
  }

  const manifestPath = path.join(backupDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  return { backupDir, manifestPath, manifest };
}

function verifyBackup(backupDir) {
  if (!backupDir || !fs.existsSync(backupDir)) {
    throw new Error(`Backup directory does not exist: ${backupDir}`);
  }
  const manifestPath = path.join(backupDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Backup manifest.json missing in ${backupDir}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  let verifiedDocs = 0;

  for (const entry of manifest.collections) {
    const filePath = path.join(backupDir, entry.fileName);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Backup file missing: ${entry.fileName}`);
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const actualHash = sha256(raw);
    if (actualHash !== entry.sha256) {
      throw new Error(`Checksum mismatch for ${entry.fileName}`);
    }
    const parsed = EJSON.parse(raw);
    if (!Array.isArray(parsed.documents) || parsed.documents.length !== entry.documentCount) {
      throw new Error(`Document count mismatch in ${entry.fileName}`);
    }
    verifiedDocs += parsed.documents.length;
  }

  if (verifiedDocs !== manifest.totalDocuments) {
    throw new Error(`Total verified documents (${verifiedDocs}) != manifest totalDocuments (${manifest.totalDocuments})`);
  }

  return {
    verified: true,
    backupDir,
    createdAt: manifest.createdAt,
    databaseName: manifest.target?.databaseName,
    totalCollections: manifest.collections.length,
    totalDocuments: verifiedDocs,
  };
}

async function buildDryRunReport(db, targetInfo, superAdmin, collections) {
  const plan = [];
  let totalBefore = 0;
  let totalEstimatedDelete = 0;
  let totalEstimatedRetain = 0;

  for (const col of collections) {
    let retainCount = 0;
    let deleteCount = col.count;

    if (col.action === 'RETAIN_SUPER_ADMIN_ONLY') {
      retainCount = col.count > 0 ? 1 : 0;
      deleteCount = Math.max(0, col.count - retainCount);
    } else if (col.action === 'RETAIN_PLATFORM_SETTINGS') {
      const hasSettings = await db.collection(col.name).countDocuments({ key: 'PLATFORM_SETTINGS' });
      retainCount = hasSettings;
      deleteCount = Math.max(0, col.count - retainCount);
    } else if (col.action === 'RETAIN_AND_RESET_SAAS_BILLING_CONFIG') {
      const retained = await db.collection(col.name).countDocuments({ key: { $in: ['PLATFORM_SAAS_CONFIG', 'DEFAULT'] } });
      retainCount = retained;
      deleteCount = Math.max(0, col.count - retainCount);
    } else if (col.action === 'RETAIN_ALL') {
      retainCount = col.count;
      deleteCount = 0;
    } else if (col.action === 'CLEAR_AND_LOG_RESET') {
      retainCount = 1; // 1 new administrative reset audit entry
      deleteCount = col.count;
    }

    totalBefore += col.count;
    totalEstimatedDelete += deleteCount;
    totalEstimatedRetain += retainCount;

    plan.push({
      collection: col.name,
      category: col.category,
      action: col.action,
      currentCount: col.count,
      estimatedDelete: deleteCount,
      estimatedRetain: retainCount,
      indexCount: col.indexCount,
      reason: col.reason,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    mode: 'DRY_RUN',
    target: targetInfo,
    retainedSuperAdmin: {
      _id: superAdmin._id,
      name: superAdmin.name,
      email: superAdmin.email,
      role: superAdmin.role,
      status: superAdmin.status,
      tokenVersionBefore: superAdmin.tokenVersion,
      tokenVersionAfter: superAdmin.tokenVersion + 1,
      mfaEnabled: superAdmin.mfaEnabled,
      hasPasswordHash: superAdmin.hasPasswordHash,
    },
    summary: {
      collectionsInspected: collections.length,
      totalDocumentsBefore: totalBefore,
      estimatedDocumentsDeleted: totalEstimatedDelete,
      estimatedDocumentsRetainedAfterReset: totalEstimatedRetain,
    },
    collections: plan,
  };
}

async function executeReset(db, targetInfo, superAdmin, collections, args) {
  if (args.confirm !== EXPECTED_CONFIRM_TOKEN) {
    throw new Error(`Refusing destructive execution. Pass --confirm=${EXPECTED_CONFIRM_TOKEN}`);
  }

  let backupResult;
  if (args.backupDir) {
    backupResult = verifyBackup(path.resolve(args.backupDir));
  } else {
    const created = await createBackup(db, targetInfo, collections);
    backupResult = verifyBackup(created.backupDir);
  }

  const results = [];
  let totalBefore = 0;
  let totalDeleted = 0;
  let totalAfter = 0;

  for (const col of collections) {
    const before = col.count;
    let deleted = 0;

    if (col.action === 'CLEAR_ALL') {
      const res = await db.collection(col.name).deleteMany({});
      deleted = res.deletedCount || 0;
    } else if (col.action === 'RETAIN_SUPER_ADMIN_ONLY') {
      const res = await db.collection(col.name).deleteMany({ _id: { $ne: superAdmin.objectId } });
      deleted = res.deletedCount || 0;
      await db.collection(col.name).updateOne(
        { _id: superAdmin.objectId },
        { $inc: { tokenVersion: 1 } }
      );
    } else if (col.action === 'RETAIN_PLATFORM_SETTINGS') {
      const res = await db.collection(col.name).deleteMany({ key: { $ne: 'PLATFORM_SETTINGS' } });
      deleted = res.deletedCount || 0;
      await db.collection(col.name).updateOne(
        { key: 'PLATFORM_SETTINGS' },
        { $set: { updatedBy: null } }
      );
    } else if (col.action === 'RETAIN_AND_RESET_SAAS_BILLING_CONFIG') {
      const res = await db.collection(col.name).deleteMany({ key: { $nin: ['PLATFORM_SAAS_CONFIG', 'DEFAULT'] } });
      deleted = res.deletedCount || 0;
      await db.collection(col.name).updateMany(
        { key: { $in: ['PLATFORM_SAAS_CONFIG', 'DEFAULT'] } },
        { $set: { invoiceSequence: 0 } }
      );
    } else if (col.action === 'RETAIN_ALL') {
      deleted = 0;
    } else if (col.action === 'CLEAR_AND_LOG_RESET') {
      const res = await db.collection(col.name).deleteMany({});
      deleted = res.deletedCount || 0;
      await db.collection(col.name).insertOne({
        actorUserId: superAdmin.objectId,
        actorRole: superAdmin.role,
        action: 'PLATFORM_DATABASE_RESET',
        targetEntity: 'DATABASE',
        targetId: targetInfo.databaseName,
        tenantId: null,
        previousState: null,
        newState: {
          cleanSlate: true,
          retainedSuperAdminId: superAdmin._id,
          backupCreatedAt: backupResult.createdAt,
        },
        reason: 'Controlled clean-slate SaaS database reset for end-to-end manual testing',
        ipAddress: '127.0.0.1',
        userAgent: 'resetGymOSDatabase.js',
        createdAt: new Date(),
      });
    }

    const after = await db.collection(col.name).countDocuments();
    totalBefore += before;
    totalDeleted += deleted;
    totalAfter += after;

    results.push({
      collection: col.name,
      category: col.category,
      action: col.action,
      beforeCount: before,
      deletedCount: deleted,
      afterCount: after,
      indexCount: (await db.collection(col.name).indexes()).length,
    });
  }

  dashboardCache.clearAllDashboardCache();

  let cleanedUploadDirs = 0;
  if (args.cleanUploads && fs.existsSync(UPLOADS_TENANTS_DIR)) {
    const entries = fs.readdirSync(UPLOADS_TENANTS_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        fs.rmSync(path.join(UPLOADS_TENANTS_DIR, entry.name), { recursive: true, force: true });
        cleanedUploadDirs += 1;
      }
    }
  }

  return {
    executedAt: new Date().toISOString(),
    mode: 'EXECUTE',
    target: targetInfo,
    backupVerification: backupResult,
    cleanedTenantUploadDirectories: cleanedUploadDirs,
    summary: {
      collectionsProcessed: results.length,
      totalDocumentsBefore: totalBefore,
      totalDocumentsDeleted: totalDeleted,
      totalDocumentsAfter: totalAfter,
    },
    collections: results,
  };
}

async function verifyCleanSlate(db, targetInfo, superAdmin) {
  const collections = await discoverCollections(db);
  const nonEmpty = [];
  const mustBeZero = [
    'tenants', 'branches', 'saassubscriptions',
    'saasinvoices', 'saaspayments', 'saaswebhookevents', 'pendinggymregistrations',
    'membershipplans', 'memberships', 'clientprofiles', 'employees', 'trainerprofiles',
    'biometricdevices', 'biometricusermappings', 'biometricenrollments', 'biometricdevicelogs',
    'biometricdevicecommands', 'admsbridgestates', 'bridgepairingcodes', 'bridgeregistrations',
    'identityreservations', 'migrationjobs', 'migrationsessions', 'migrationstagingrecords',
    'attendances', 'payments', 'invoices', 'expenses', 'platformannouncements', 'notifications',
    'emaillogs', 'smslogs', 'revokedtokens',
  ];

  const failures = [];
  for (const col of collections) {
    if (col.count > 0) {
      nonEmpty.push({ name: col.name, count: col.count });
    }
    if (mustBeZero.includes(col.name) && col.count !== 0) {
      failures.push(`Collection ${col.name} expected 0 documents, found ${col.count}`);
    }
  }

  const totalUsers = await db.collection('users').countDocuments();
  if (totalUsers !== 1) {
    failures.push(`Expected exactly 1 user in users collection, found ${totalUsers}`);
  }

  return {
    verifiedAt: new Date().toISOString(),
    passed: failures.length === 0,
    target: targetInfo,
    retainedSuperAdmin: {
      _id: superAdmin._id,
      email: superAdmin.email,
      role: superAdmin.role,
      status: superAdmin.status,
      tokenVersion: superAdmin.tokenVersion,
      hasPasswordHash: superAdmin.hasPasswordHash,
    },
    totalUsers,
    nonEmptyCollections: nonEmpty,
    failures,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.mode) {
    console.error('Usage: node src/scripts/resetGymOSDatabase.js [--dry-run | --backup | --verify-backup --backup-dir=<dir> | --execute --confirm=RESET_MAN_AND_MACHINE_CLEAN_SLATE --target-db=man_and_machine | --verify]');
    process.exit(1);
  }

  if (args.mode === 'verify-backup') {
    const res = verifyBackup(path.resolve(args.backupDir));
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
  }

  const conn = await connectDB();
  try {
    validateTargetDatabase(conn, args.targetDb);
    const db = conn.connection.db;
    const targetInfo = getSanitizedTarget(conn);
    const superAdmin = await identifyUniqueSuperAdmin(db);
    const collections = await discoverCollections(db);

    if (args.mode === 'dry-run') {
      const dryRun = await buildDryRunReport(db, targetInfo, superAdmin, collections);
      if (args.writeReports) {
        fs.writeFileSync(path.join(ROOT_DIR, 'DATABASE_RESET_DRY_RUN.json'), JSON.stringify(dryRun, null, 2), 'utf8');
        fs.writeFileSync(
          path.join(ROOT_DIR, 'SUPER_ADMIN_RETENTION_VERIFICATION.json'),
          JSON.stringify({ verifiedAt: new Date().toISOString(), phase: 'PRE_RESET', superAdmin: dryRun.retainedSuperAdmin }, null, 2),
          'utf8'
        );
      }
      console.log(JSON.stringify(dryRun.summary, null, 2));
    } else if (args.mode === 'backup') {
      const created = await createBackup(db, targetInfo, collections);
      const verified = verifyBackup(created.backupDir);
      console.log(JSON.stringify(verified, null, 2));
    } else if (args.mode === 'execute') {
      const execReport = await executeReset(db, targetInfo, superAdmin, collections, args);
      if (args.writeReports) {
        fs.writeFileSync(path.join(ROOT_DIR, 'DATABASE_RESET_RESULTS.json'), JSON.stringify(execReport, null, 2), 'utf8');
      }
      console.log(JSON.stringify(execReport.summary, null, 2));
    } else if (args.mode === 'verify') {
      const verification = await verifyCleanSlate(db, targetInfo, superAdmin);
      if (args.writeReports) {
        fs.writeFileSync(
          path.join(ROOT_DIR, 'SUPER_ADMIN_RETENTION_VERIFICATION.json'),
          JSON.stringify({ verifiedAt: verification.verifiedAt, phase: 'POST_RESET', superAdmin: verification.retainedSuperAdmin, passed: verification.passed }, null, 2),
          'utf8'
        );
      }
      console.log(JSON.stringify(verification, null, 2));
      if (!verification.passed) {
        process.exitCode = 1;
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('❌ [DB_RESET_ERROR]', err.message);
  process.exit(1);
});
