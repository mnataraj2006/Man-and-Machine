const PlatformSettings = require('../models/PlatformSettings');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const SecurityActivity = require('../models/SecurityActivity');
const Notification = require('../models/Notification');
const PlatformAnnouncement = require('../models/PlatformAnnouncement');
const PlatformSupportAccessSession = require('../models/PlatformSupportAccessSession');
const BackupRecord = require('../models/BackupRecord');
const { recordAuditLog } = require('./platformService');

const MAX_BATCH_DELETE = 500;

function daysAgoDate(days) {
  const safeDays = Math.max(7, Number(days) || 30);
  return new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);
}

async function computeRetentionPlan(settingsDoc) {
  const settings = settingsDoc || (await PlatformSettings.getSettings());
  const rp = settings?.retentionPolicy || {};

  const auditDays = Math.max(30, Number(rp.auditLogRetentionDays) || 365);
  const securityDays = Math.max(30, Number(rp.securityActivityRetentionDays) || 90);
  const notifDays = Math.max(7, Number(rp.notificationHistoryRetentionDays) || 90);
  const announcementDays = Math.max(30, Number(rp.archivedAnnouncementRetentionDays) || 180);
  const supportDays = Math.max(30, Number(rp.expiredSupportSessionRetentionDays) || 90);
  const backupDays = Math.max(7, Number(rp.backupRetentionDays) || 30);

  // Protect financial/legal-hold audit records from automated deletion
  const auditFilter = {
    createdAt: { $lt: daysAgoDate(auditDays) },
    action: { $nin: ['SAAS_PAYMENT_REFUNDED', 'PLATFORM_BACKUP_CREATED', 'PLATFORM_BACKUP_RESTORE_VERIFIED'] },
  };
  const securityFilter = { createdAt: { $lt: daysAgoDate(securityDays) } };
  const notifFilter = { createdAt: { $lt: daysAgoDate(notifDays) }, isRead: true };
  const announcementFilter = { status: 'ARCHIVED', updatedAt: { $lt: daysAgoDate(announcementDays) } };
  const supportFilter = { status: { $in: ['EXPIRED', 'REVOKED'] }, createdAt: { $lt: daysAgoDate(supportDays) } };

  // Never delete the latest verified/completed backup
  const latestProtectedBackup = await BackupRecord.findOne({
    status: 'VERIFIED',
  })
    .sort({ createdAt: -1 })
    .select('_id')
    .lean();

  const backupFilter = {
    createdAt: { $lt: daysAgoDate(backupDays) },
    ...(latestProtectedBackup?._id ? { _id: { $ne: latestProtectedBackup._id } } : {}),
  };

  const [
    auditCount,
    securityCount,
    notifCount,
    announcementCount,
    supportCount,
    backupCount,
  ] = await Promise.all([
    PlatformAuditLog.countDocuments(auditFilter),
    SecurityActivity.countDocuments(securityFilter),
    Notification.countDocuments(notifFilter),
    PlatformAnnouncement.countDocuments(announcementFilter),
    PlatformSupportAccessSession.countDocuments(supportFilter),
    BackupRecord.countDocuments(backupFilter),
  ]);

  return {
    executionEnabled: Boolean(rp.retentionExecution?.enabled),
    isRunning: Boolean(rp.retentionExecution?.isRunning),
    lastDryRunAt: rp.retentionExecution?.lastDryRunAt || null,
    lastRunAt: rp.retentionExecution?.lastRunAt || null,
    lastSummary: rp.retentionExecution?.lastSummary || null,
    categories: [
      {
        key: 'auditLogs',
        label: 'Platform Audit Logs (Immutable / Append-Only — Protected)',
        retentionDays: auditDays,
        eligibleCount: auditCount,
        immutableProtected: true,
        model: PlatformAuditLog,
        filter: auditFilter,
      },
      {
        key: 'securityActivity',
        label: 'Security Activity Events',
        retentionDays: securityDays,
        eligibleCount: securityCount,
        model: SecurityActivity,
        filter: securityFilter,
      },
      {
        key: 'notifications',
        label: 'Read Notification History',
        retentionDays: notifDays,
        eligibleCount: notifCount,
        model: Notification,
        filter: notifFilter,
      },
      {
        key: 'archivedAnnouncements',
        label: 'Archived Platform Announcements',
        retentionDays: announcementDays,
        eligibleCount: announcementCount,
        model: PlatformAnnouncement,
        filter: announcementFilter,
      },
      {
        key: 'expiredSupportSessions',
        label: 'Expired / Revoked Support Access Sessions',
        retentionDays: supportDays,
        eligibleCount: supportCount,
        model: PlatformSupportAccessSession,
        filter: supportFilter,
      },
      {
        key: 'backups',
        label: 'Expired Backup Metadata Records (always keeps latest valid backup)',
        retentionDays: backupDays,
        eligibleCount: backupCount,
        model: BackupRecord,
        filter: backupFilter,
      },
    ],
  };
}

async function runRetentionDryRun(actor, req = null) {
  const settings = await PlatformSettings.getSettings();
  const plan = await computeRetentionPlan(settings);
  const now = new Date();
  await PlatformSettings.updateOne(
    { key: 'PLATFORM_SETTINGS' },
    { $set: { 'retentionPolicy.retentionExecution.lastDryRunAt': now } }
  );

  const summary = plan.categories.map(({ key, label, retentionDays, eligibleCount }) => ({
    key,
    label,
    retentionDays,
    eligibleCount,
  }));

  await recordAuditLog({
    actorUserId: actor?._id,
    actorRole: actor?.role || 'PLATFORM_OWNER',
    action: 'RETENTION_DRY_RUN_EXECUTED',
    targetEntity: 'PlatformSettings',
    targetId: 'PLATFORM_SETTINGS',
    newState: { summary },
    reason: 'Retention policy dry-run preview',
    req,
  });

  return {
    dryRun: true,
    executedAt: now.toISOString(),
    executionEnabled: plan.executionEnabled,
    categories: summary,
  };
}

async function executeRetentionCleanup(actor, { confirmExecute = false, reason = '' } = {}, req = null) {
  const settings = await PlatformSettings.getSettings();
  if (!settings?.retentionPolicy?.retentionExecution?.enabled && !confirmExecute) {
    const err = new Error('Destructive retention execution is disabled by policy. Enable retention execution or run a dry-run preview.');
    err.statusCode = 403;
    throw err;
  }

  // Overlap guard
  const locked = await PlatformSettings.findOneAndUpdate(
    { key: 'PLATFORM_SETTINGS', 'retentionPolicy.retentionExecution.isRunning': { $ne: true } },
    { $set: { 'retentionPolicy.retentionExecution.isRunning': true } },
    { returnDocument: 'after' }
  );
  if (!locked) {
    const err = new Error('A retention cleanup job is already in progress.');
    err.statusCode = 409;
    throw err;
  }

  try {
    const plan = await computeRetentionPlan(locked);
    const results = [];

    for (const cat of plan.categories) {
      if (cat.immutableProtected) {
        results.push({
          key: cat.key,
          label: cat.label,
          retentionDays: cat.retentionDays,
          eligibleCount: cat.eligibleCount,
          deletedCount: 0,
          protectedByImmutability: true,
        });
        continue;
      }
      // Bounded batch deletion
      const ids = await cat.model
        .find(cat.filter)
        .select('_id')
        .limit(MAX_BATCH_DELETE)
        .lean();
      let deletedCount = 0;
      if (ids.length > 0) {
        const res = await cat.model.deleteMany({ _id: { $in: ids.map((d) => d._id) } });
        deletedCount = res.deletedCount || 0;
      }
      results.push({
        key: cat.key,
        label: cat.label,
        retentionDays: cat.retentionDays,
        eligibleCount: cat.eligibleCount,
        deletedCount,
        batchLimited: cat.eligibleCount > MAX_BATCH_DELETE,
      });
    }

    const now = new Date();
    await PlatformSettings.updateOne(
      { key: 'PLATFORM_SETTINGS' },
      {
        $set: {
          'retentionPolicy.retentionExecution.isRunning': false,
          'retentionPolicy.retentionExecution.lastRunAt': now,
          'retentionPolicy.retentionExecution.lastSummary': results,
        },
      }
    );

    await recordAuditLog({
      actorUserId: actor?._id,
      actorRole: actor?.role || 'PLATFORM_OWNER',
      action: 'RETENTION_CLEANUP_EXECUTED',
      targetEntity: 'PlatformSettings',
      targetId: 'PLATFORM_SETTINGS',
      newState: { results },
      reason: String(reason || 'Bounded retention cleanup executed').trim(),
      req,
    });

    return {
      dryRun: false,
      executedAt: now.toISOString(),
      results,
    };
  } catch (err) {
    await PlatformSettings.updateOne(
      { key: 'PLATFORM_SETTINGS' },
      { $set: { 'retentionPolicy.retentionExecution.isRunning': false } }
    ).catch(() => {});
    throw err;
  }
}

module.exports = {
  computeRetentionPlan,
  runRetentionDryRun,
  executeRetentionCleanup,
};
