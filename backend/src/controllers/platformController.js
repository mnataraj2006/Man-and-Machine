const platformService = require('../services/platformService');
const supportTicketService = require('../services/supportTicketService');
const { getPermissionsForRole } = require('../utils/platformPermissions');

const login = async (req, res, next) => {
  try {
    const result = await platformService.platformLogin({
      email: req.body?.email,
      password: req.body?.password,
      mfaCode: req.body?.mfaCode,
      recoveryCode: req.body?.recoveryCode,
      req,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const getMe = async (req, res) => {
  res.status(200).json({
    success: true,
    user: {
      _id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      permissions: getPermissionsForRole(req.user.role),
      lastLoginAt: req.user.lastLoginAt,
    },
  });
};

const getDashboard = async (req, res, next) => {
  try {
    const { getOrSetDomain } = require('../services/cacheRegistry');
    const q = {
      days: req.query?.days,
      from: req.query?.from,
      to: req.query?.to,
      environment: req.query?.environment,
      refresh: req.query?.refresh,
      gymSearch: req.query?.gymSearch,
      gymStatus: req.query?.gymStatus,
      gymSortBy: req.query?.gymSortBy,
      gymSortDir: req.query?.gymSortDir,
      gymPage: req.query?.gymPage,
      gymLimit: req.query?.gymLimit,
    };
    const isForceRefresh = String(q.refresh || '').toLowerCase() === 'true';
    const data = isForceRefresh
      ? await platformService.getPlatformDashboard(q)
      : await getOrSetDomain(
          'PLATFORM_OVERVIEW',
          { params: { ...q, refresh: '' } },
          () => platformService.getPlatformDashboard(q)
        );
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const listTenants = async (req, res, next) => {
  try {
    const data = await platformService.listTenants(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getTenantDetails = async (req, res, next) => {
  try {
    const data = await platformService.getTenantFullOverview(req.params.tenantId);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const createTenant = async (req, res, next) => {
  try {
    const result = await platformService.createTenant(req.body || {}, req.user, req);
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const updateTenant = async (req, res, next) => {
  try {
    const tenant = await platformService.updateTenant(req.params.tenantId, req.body || {}, req.user, req);
    res.status(200).json({ success: true, tenant });
  } catch (err) {
    next(err);
  }
};

const updateTenantStatus = async (req, res, next) => {
  try {
    const tenant = await platformService.updateTenantStatus(
      req.params.tenantId,
      req.body || {},
      req.user,
      req
    );
    res.status(200).json({ success: true, tenant });
  } catch (err) {
    next(err);
  }
};

const restoreTenant = async (req, res, next) => {
  try {
    const tenant = await platformService.restoreArchivedTenant(
      req.params.tenantId,
      req.body || {},
      req.user,
      req
    );
    res.status(200).json({ success: true, tenant });
  } catch (err) {
    next(err);
  }
};

const completeTenantOnboarding = async (req, res, next) => {
  try {
    const tenant = await platformService.completeTenantOnboarding(
      req.params.tenantId,
      req.user,
      req
    );
    res.status(200).json({ success: true, tenant });
  } catch (err) {
    next(err);
  }
};

const exportTenantsCsv = async (req, res, next) => {
  try {
    const csv = await platformService.exportTenantsCsv(req.user, req);
    const env = String(req.query?.environment || 'LIVE').toLowerCase();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gymos-gyms-${env}.csv"`);
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};

const resendTenantInvitation = async (req, res, next) => {
  try {
    const invitation = await platformService.resendTenantOwnerInvitation(
      req.params.tenantId,
      req.user,
      req
    );
    res.status(200).json({ success: true, invitation });
  } catch (err) {
    next(err);
  }
};

const listPayments = async (req, res, next) => {
  try {
    const data = await platformService.listPlatformBillingPayments(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const listInvoices = async (req, res, next) => {
  try {
    const data = await platformService.listPlatformBillingInvoices(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getRevenueReport = async (req, res, next) => {
  try {
    const { getOrSetDomain } = require('../services/cacheRegistry');
    const data = await getOrSetDomain(
      'PLATFORM_ANALYTICS',
      { params: { report: 'revenue', ...(req.query || {}) } },
      () => platformService.getRevenueReport(req.query)
    );
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const exportRevenueCsv = async (req, res, next) => {
  try {
    const csv = await platformService.exportRevenueCsv(req.user, req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="man-and-machine-saas-revenue.csv"');
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};

const exportDashboardCsv = async (req, res, next) => {
  try {
    const csv = await platformService.exportDashboardCsv(req.user, req);
    const env = String(req.query?.environment || 'LIVE').toLowerCase();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gymos-platform-overview-${env}.csv"`);
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};

const downloadPlatformInvoice = async (req, res, next) => {
  try {
    const SaasInvoice = require('../models/SaasInvoice');
    const saasSubscriptionService = require('../services/saasSubscriptionService');
    const inv = await SaasInvoice.findById(req.params.id).lean();
    if (!inv) {
      return res.status(404).json({ success: false, message: 'SaaS invoice not found.' });
    }
    const html = await saasSubscriptionService.generateInvoiceHtml(inv._id, inv.tenantId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${inv.invoiceNumber || 'saas-invoice'}.html"`);
    res.status(200).send(html);
  } catch (err) {
    next(err);
  }
};

const listDeviceFleet = async (req, res, next) => {
  try {
    const data = await platformService.listGlobalDeviceFleet(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getDeviceDetail = async (req, res, next) => {
  try {
    const data = await platformService.getFleetDeviceDetail(req.params.id);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const queueDeviceCommand = async (req, res, next) => {
  try {
    const command = await platformService.queueFleetDeviceCommand(req.params.id, req.body || {}, req.user, req);
    res.status(201).json({ success: true, command });
  } catch (err) {
    next(err);
  }
};

const retryDeviceCommand = async (req, res, next) => {
  try {
    const command = await platformService.retryFleetCommand(req.params.id, req.user, req);
    res.status(200).json({ success: true, command });
  } catch (err) {
    next(err);
  }
};

const enableDevice = async (req, res, next) => {
  try {
    const device = await platformService.enableFleetDevice(req.params.id, req.body?.reason, req.user, req);
    res.status(200).json({ success: true, device });
  } catch (err) {
    next(err);
  }
};

const disableDevice = async (req, res, next) => {
  try {
    const device = await platformService.disableFleetDevice(
      req.params.id,
      req.body?.reason,
      req.user,
      req
    );
    res.status(200).json({ success: true, device });
  } catch (err) {
    next(err);
  }
};

const revokeBridge = async (req, res, next) => {
  try {
    const bridge = await platformService.revokeFleetBridge(
      req.params.id,
      req.body?.reason,
      req.user,
      req
    );
    res.status(200).json({ success: true, bridge });
  } catch (err) {
    next(err);
  }
};

const createSupportTicket = async (req, res, next) => {
  try {
    const ticket = await supportTicketService.createPlatformCase(req.user, req.body || {}, req);
    res.status(201).json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
};

const listSupportTickets = async (req, res, next) => {
  try {
    const data = await supportTicketService.listAllTickets(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const replySupportTicket = async (req, res, next) => {
  try {
    const ticket = await supportTicketService.replyAsPlatform(
      req.params.id,
      req.user,
      req.body || {},
      req
    );
    res.status(200).json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
};

const updateSupportTicket = async (req, res, next) => {
  try {
    const ticket = await supportTicketService.updateTicketMeta(
      req.params.id,
      req.user,
      req.body || {},
      req
    );
    res.status(200).json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
};

const listPlatformUsers = async (req, res, next) => {
  try {
    const users = await platformService.listPlatformUsers();
    res.status(200).json({ success: true, users });
  } catch (err) {
    next(err);
  }
};

const createPlatformUser = async (req, res, next) => {
  try {
    const user = await platformService.createPlatformUser(req.body || {}, req.user, req);
    res.status(201).json({ success: true, user });
  } catch (err) {
    next(err);
  }
};

const updatePlatformUser = async (req, res, next) => {
  try {
    const user = await platformService.updatePlatformUser(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, user });
  } catch (err) {
    next(err);
  }
};

const getOnboardingOverview = async (req, res, next) => {
  try {
    const data = await platformService.getOnboardingOverview(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const retryOnboarding = async (req, res, next) => {
  try {
    const provisioned = await platformService.retryOnboardingProvisioning(req.params.id, req.user, req);
    res.status(200).json({ success: true, provisioned });
  } catch (err) {
    next(err);
  }
};

const listAnnouncements = async (req, res, next) => {
  try {
    const data = await platformService.listAnnouncements(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const sendAnnouncement = async (req, res, next) => {
  try {
    const announcement = await platformService.sendPlatformAnnouncement(req.body || {}, req.user, req);
    res.status(201).json({ success: true, announcement });
  } catch (err) {
    next(err);
  }
};

const updateAnnouncement = async (req, res, next) => {
  try {
    const announcement = await platformService.updateAnnouncement(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, announcement });
  } catch (err) {
    next(err);
  }
};

const publishAnnouncement = async (req, res, next) => {
  try {
    const announcement = await platformService.publishAnnouncement(req.params.id, req.user, req);
    res.status(200).json({ success: true, announcement });
  } catch (err) {
    next(err);
  }
};

const cancelAnnouncement = async (req, res, next) => {
  try {
    const announcement = await platformService.cancelScheduledAnnouncement(req.params.id, req.user, req);
    res.status(200).json({ success: true, announcement });
  } catch (err) {
    next(err);
  }
};

const duplicateAnnouncement = async (req, res, next) => {
  try {
    const announcement = await platformService.duplicateAnnouncement(req.params.id, req.user, req);
    res.status(201).json({ success: true, announcement });
  } catch (err) {
    next(err);
  }
};

const archiveAnnouncement = async (req, res, next) => {
  try {
    const announcement = await platformService.archiveAnnouncement(req.params.id, req.user, req);
    res.status(200).json({ success: true, announcement });
  } catch (err) {
    next(err);
  }
};

const restoreAnnouncement = async (req, res, next) => {
  try {
    const announcement = await platformService.restoreAnnouncement(req.params.id, req.user, req);
    res.status(200).json({ success: true, announcement });
  } catch (err) {
    next(err);
  }
};

const deleteAnnouncement = async (req, res, next) => {
  try {
    const result = await platformService.deleteAnnouncement(req.params.id, req.user, req);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const listAuditLogs = async (req, res, next) => {
  try {
    const data = await platformService.listAuditLogs(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getSystemHealth = async (req, res, next) => {
  try {
    const health = await platformService.getSystemHealth();
    res.status(200).json({ success: true, health });
  } catch (err) {
    next(err);
  }
};

const getPlatformSettings = async (req, res, next) => {
  try {
    const result = await platformService.getPlatformSettingsWithWorkspace();
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const updatePlatformSettings = async (req, res, next) => {
  try {
    const result = await platformService.updatePlatformSettings(req.body || {}, req.user, req);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const testPlatformIntegration = async (req, res, next) => {
  try {
    const result = await platformService.testPlatformIntegration(req.body?.provider, req.user, req);
    res.status(200).json({ success: true, result });
  } catch (err) {
    next(err);
  }
};

const getPlatformSettingsHistory = async (req, res, next) => {
  try {
    const data = await platformService.getPlatformSettingsHistory(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getPaymentConfiguration = async (req, res, next) => {
  try {
    const sandboxPaymentPolicyService = require('../services/sandboxPaymentPolicyService');
    const summary = await sandboxPaymentPolicyService.getPaymentConfigurationSummary();
    res.status(200).json({ success: true, config: summary });
  } catch (err) {
    next(err);
  }
};

const manageSandboxTesters = async (req, res, next) => {
  try {
    const sandboxPaymentPolicyService = require('../services/sandboxPaymentPolicyService');
    const { action, accessCode, enabled, rotate } = req.body || {};

    if (action === 'SET_REUSABLE_CODE') {
      const result = await sandboxPaymentPolicyService.setReusableAccessCode({
        accessCode,
        enabled: enabled !== false,
        rotate: Boolean(rotate),
        actorUser: req.user,
      });
      return res.status(200).json({
        success: true,
        generatedCode: result.generatedCode,
        config: result.summary,
      });
    }

    return res.status(400).json({ success: false, message: 'Invalid sandbox configuration action.' });
  } catch (err) {
    next(err);
  }
};

const startSupportAccess = async (req, res, next) => {
  try {
    const session = await platformService.startSupportAccess(req.body || {}, req.user, req);
    res.status(201).json({ success: true, session });
  } catch (err) {
    next(err);
  }
};

const revokeSupportAccess = async (req, res, next) => {
  try {
    const session = await platformService.revokeSupportAccess(req.params.id, req.user, req);
    res.status(200).json({ success: true, session });
  } catch (err) {
    next(err);
  }
};

const listActiveSupportAccess = async (req, res, next) => {
  try {
    const sessions = await platformService.listActiveSupportAccess(req.user);
    res.status(200).json({ success: true, sessions });
  } catch (err) {
    next(err);
  }
};

const getSupportAccessSnapshot = async (req, res, next) => {
  try {
    const PlatformSupportAccessSession = require('../models/PlatformSupportAccessSession');
    const session = await PlatformSupportAccessSession.findById(req.params.id).lean();
    if (!session || String(session.supportUserId) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: support session not found for current user.' });
    }
    if (session.status !== 'ACTIVE' || new Date(session.expiresAt) <= new Date()) {
      if (session.status === 'ACTIVE') {
        await PlatformSupportAccessSession.updateOne({ _id: session._id }, { $set: { status: 'EXPIRED' } });
      }
      return res.status(403).json({ success: false, code: 'SUPPORT_SESSION_EXPIRED', message: 'Support access session has expired or been revoked.' });
    }
    const overview = await platformService.getTenantFullOverview(session.tenantId);
    res.status(200).json({ success: true, readOnly: true, session, overview });
  } catch (err) {
    next(err);
  }
};

const getBackupStatus = async (req, res, next) => {
  try {
    const backupService = require('../services/backupService');
    const summary = await backupService.listBackups(req.query || {});
    res.status(200).json({ success: true, ...summary });
  } catch (err) {
    next(err);
  }
};

const runBackupNow = async (req, res, next) => {
  try {
    const backupService = require('../services/backupService');
    const backup = await backupService.createEncryptedBackup({
      triggeredBy: req.user?._id || null,
    });
    await platformService.recordAuditLog({
      actorUserId: req.user._id,
      actorRole: req.user.role,
      action: 'PLATFORM_BACKUP_CREATED',
      targetEntity: 'BackupRecord',
      targetId: backup.backupId,
      newState: {
        storageTarget: backup.storageTarget,
        uploadStatus: backup.uploadStatus,
        sizeBytes: backup.sizeBytes,
      },
      reason: 'Manual encrypted backup triggered from Platform Control Center',
      req,
    });
    res.status(201).json({ success: true, backup });
  } catch (err) {
    next(err);
  }
};

const verifyBackupRestore = async (req, res, next) => {
  try {
    const backupService = require('../services/backupService');
    const result = await backupService.verifyAndTestRestore({
      backupId: req.params.backupId,
    });
    await platformService.recordAuditLog({
      actorUserId: req.user._id,
      actorRole: req.user.role,
      action: 'PLATFORM_BACKUP_RESTORE_VERIFIED',
      targetEntity: 'BackupRecord',
      targetId: req.params.backupId,
      newState: {
        checksumVerified: result.checksumVerified,
        lastRestoreTestStatus: result.lastRestoreTestStatus,
      },
      reason: 'Backup checksum & decryption restore verification executed',
      req,
    });
    res.status(200).json({ success: true, result });
  } catch (err) {
    next(err);
  }
};

const getFeatureCatalog = async (req, res, next) => {
  try {
    const data = await platformService.getPlatformFeaturesCatalog();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getFeatureDetail = async (req, res, next) => {
  try {
    const data = await platformService.getPlatformFeatureDetail(req.params.key);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const updateFeature = async (req, res, next) => {
  try {
    const feature = await platformService.updatePlatformFeature(req.params.key, req.body || {}, req.user, req);
    res.status(200).json({ success: true, feature });
  } catch (err) {
    next(err);
  }
};

const updateFeatureStatus = async (req, res, next) => {
  try {
    const feature = await platformService.updatePlatformFeatureStatus(req.params.key, req.body || {}, req.user, req);
    res.status(200).json({ success: true, feature });
  } catch (err) {
    next(err);
  }
};

const bulkUpdatePlanMatrix = async (req, res, next) => {
  try {
    const data = await platformService.bulkUpdatePlanFeatureMatrix(req.body || {}, req.user, req);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const searchOverrideGyms = async (req, res, next) => {
  try {
    const data = await platformService.searchFeatureOverrideGyms(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getTenantFeatureOverrides = async (req, res, next) => {
  try {
    const data = await platformService.getTenantFeatureOverridesDetail(req.params.tenantId);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const updateTenantFeatureOverride = async (req, res, next) => {
  try {
    const data = await platformService.updateTenantFeatureOverride(
      req.params.tenantId,
      req.body || {},
      req.user,
      req
    );
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getQueuesHealth = async (req, res, next) => {
  try {
    const { getQueueHealthMetrics } = require('../jobs/queueRegistry');
    const { getQueueRedisHealth } = require('../jobs/queueRedis');
    const OutboxEvent = require('../models/OutboxEvent');
    const [queueHealth, queueRedis, pendingOutbox, deadLetterOutbox] = await Promise.all([
      getQueueHealthMetrics(),
      getQueueRedisHealth(),
      OutboxEvent.countDocuments({ status: 'PENDING' }),
      OutboxEvent.countDocuments({ status: 'DEAD_LETTER' }),
    ]);
    res.status(200).json({
      success: true,
      queueHealth,
      queueRedis,
      outbox: { pending: pendingOutbox, deadLetter: deadLetterOutbox },
    });
  } catch (err) {
    next(err);
  }
};

const listQueueFailedJobs = async (req, res, next) => {
  try {
    const { listFailedJobs } = require('../jobs/queueRegistry');
    const jobs = await listFailedJobs(req.params.queueName, Number(req.query?.limit) || 25);
    res.status(200).json({ success: true, jobs });
  } catch (err) {
    next(err);
  }
};

const retryQueueFailedJob = async (req, res, next) => {
  try {
    const { retryFailedJob } = require('../jobs/queueRegistry');
    const result = await retryFailedJob(req.params.queueName, req.params.jobId);
    await platformService.recordAuditLog({
      actorUserId: req.user?._id,
      actorRole: req.user?.role,
      action: 'PLATFORM_QUEUE_JOB_RETRIED',
      targetEntity: 'BullMQJob',
      targetId: `${req.params.queueName}:${req.params.jobId}`,
      reason: String(req.body?.reason || 'Manual retry by platform administrator'),
      req,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const runLegacyInvoiceMaintenance = async (req, res, next) => {
  try {
    const { runLegacyInvoiceBackfill } = require('../services/legacyInvoiceMaintenanceService');
    const { dryRun = true, tenantId = null, batchSize = 50 } = req.body || {};
    const result = await runLegacyInvoiceBackfill({ dryRun: Boolean(dryRun), tenantId, batchSize });
    await platformService.recordAuditLog({
      actorUserId: req.user?._id,
      actorRole: req.user?.role,
      action: dryRun ? 'PLATFORM_LEGACY_INVOICE_DRY_RUN' : 'PLATFORM_LEGACY_INVOICE_SYNC',
      targetEntity: 'MaintenanceJob',
      targetId: tenantId || 'ALL',
      newState: result,
      reason: 'Platform maintenance execution',
      req,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const listUserSessions = async (req, res, next) => {
  try {
    const data = await platformService.listUserSessions(req.params.id);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const revokeUserSessions = async (req, res, next) => {
  try {
    const result = await platformService.revokeUserSessions(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const resetUserMfa = async (req, res, next) => {
  try {
    const result = await platformService.resetUserMfa(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const exportAuditLogsCsv = async (req, res, next) => {
  try {
    const csv = await platformService.exportAuditLogsCsv(req.query || {});
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="gymos-platform-audit-logs.csv"');
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};

const listSecurityActivity = async (req, res, next) => {
  try {
    const data = await platformService.listSecurityActivity(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const exportSecurityActivityCsv = async (req, res, next) => {
  try {
    const csv = await platformService.exportSecurityActivityCsv(req.query || {});
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="gymos-security-activity.csv"');
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};

const getRetentionPlan = async (req, res, next) => {
  try {
    const retentionService = require('../services/retentionService');
    const plan = await retentionService.computeRetentionPlan();
    res.status(200).json({
      success: true,
      executionEnabled: plan.executionEnabled,
      isRunning: plan.isRunning,
      lastDryRunAt: plan.lastDryRunAt,
      lastRunAt: plan.lastRunAt,
      lastSummary: plan.lastSummary,
      categories: plan.categories.map(({ key, label, retentionDays, eligibleCount }) => ({
        key,
        label,
        retentionDays,
        eligibleCount,
      })),
    });
  } catch (err) {
    next(err);
  }
};

const runRetentionDryRun = async (req, res, next) => {
  try {
    const retentionService = require('../services/retentionService');
    const result = await retentionService.runRetentionDryRun(req.user, req);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const executeRetentionCleanup = async (req, res, next) => {
  try {
    const retentionService = require('../services/retentionService');
    const result = await retentionService.executeRetentionCleanup(req.user, req.body || {}, req);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const getPublicBranding = async (req, res, next) => {
  try {
    const data = await platformService.getPublicBranding();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getHistoricalMetrics = async (req, res, next) => {
  try {
    const monitoringService = require('../services/monitoringService');
    const data = await monitoringService.getHistoricalMetrics({ range: req.query?.range || '24h' });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const retryQueueFailedJobsBulk = async (req, res, next) => {
  try {
    const { retryFailedJobsBulk } = require('../jobs/queueRegistry');
    const { jobIds = [], reason = '' } = req.body || {};
    if (!String(reason || '').trim()) {
      return res.status(400).json({ success: false, message: 'A reason is required for bulk job retry.' });
    }
    const result = await retryFailedJobsBulk(req.params.queueName, jobIds);
    await platformService.recordAuditLog({
      actorUserId: req.user?._id,
      actorRole: req.user?.role,
      action: 'PLATFORM_QUEUE_BULK_RETRIED',
      targetEntity: 'BullMQQueue',
      targetId: req.params.queueName,
      newState: result,
      reason: String(reason).trim(),
      req,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const listOutboxOperations = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const data = await ops.listOutboxOperations(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const retryOutboxDeadLetter = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const event = await ops.retryOutboxDeadLetter(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, event });
  } catch (err) {
    next(err);
  }
};

const listPlatformMigrations = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const data = await ops.listPlatformMigrations(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getMigrationFailureSummary = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const data = await ops.getMigrationFailureSummary(req.params.id);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const retryMigrationSession = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const result = await ops.retryMigrationSession(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const cancelMigrationSession = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const result = await ops.cancelMigrationSession(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const getDeviceDiagnostics = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const data = await ops.getDeviceDiagnosticTimeline(req.params.id);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getCommunicationHealth = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const data = await ops.getCommunicationHealth(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getPaymentWebhookHealth = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const data = await ops.getPaymentWebhookHealth(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const reconcilePendingRefund = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const payment = await ops.reconcilePendingRefund(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, payment });
  } catch (err) {
    next(err);
  }
};

const replayFailedWebhook = async (req, res, next) => {
  try {
    const ops = require('../services/operationsRecoveryService');
    const webhook = await ops.replayFailedWebhook(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, webhook });
  } catch (err) {
    next(err);
  }
};

const listOperationalAlerts = async (req, res, next) => {
  try {
    const incSvc = require('../services/incidentAlertService');
    const data = await incSvc.listAlerts(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const acknowledgeOperationalAlert = async (req, res, next) => {
  try {
    const incSvc = require('../services/incidentAlertService');
    const alert = await incSvc.acknowledgeAlert(req.params.id, req.user, req);
    res.status(200).json({ success: true, alert });
  } catch (err) {
    next(err);
  }
};

const listOperationalIncidents = async (req, res, next) => {
  try {
    const incSvc = require('../services/incidentAlertService');
    const data = await incSvc.listIncidents(req.query || {});
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const createOperationalIncident = async (req, res, next) => {
  try {
    const incSvc = require('../services/incidentAlertService');
    const incident = await incSvc.createIncident(req.body || {}, req.user, req);
    res.status(201).json({ success: true, incident });
  } catch (err) {
    next(err);
  }
};

const updateOperationalIncident = async (req, res, next) => {
  try {
    const incSvc = require('../services/incidentAlertService');
    const incident = await incSvc.updateIncident(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, incident });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getFeatureCatalog,
  getFeatureDetail,
  updateFeature,
  updateFeatureStatus,
  bulkUpdatePlanMatrix,
  searchOverrideGyms,
  getTenantFeatureOverrides,
  updateTenantFeatureOverride,
  getQueuesHealth,
  listQueueFailedJobs,
  retryQueueFailedJob,
  runLegacyInvoiceMaintenance,
  getBackupStatus,
  runBackupNow,
  verifyBackupRestore,
  login,
  getMe,
  getDashboard,
  exportDashboardCsv,
  listTenants,
  exportTenantsCsv,
  getTenantDetails,
  createTenant,
  updateTenant,
  updateTenantStatus,
  restoreTenant,
  completeTenantOnboarding,
  resendTenantInvitation,
  listPayments,
  listInvoices,
  getRevenueReport,
  exportRevenueCsv,
  downloadPlatformInvoice,
  listDeviceFleet,
  getDeviceDetail,
  queueDeviceCommand,
  retryDeviceCommand,
  enableDevice,
  disableDevice,
  revokeBridge,
  createSupportTicket,
  listSupportTickets,
  replySupportTicket,
  updateSupportTicket,
  listPlatformUsers,
  createPlatformUser,
  updatePlatformUser,
  listUserSessions,
  revokeUserSessions,
  resetUserMfa,
  getOnboardingOverview,
  retryOnboarding,
  listAnnouncements,
  sendAnnouncement,
  updateAnnouncement,
  publishAnnouncement,
  cancelAnnouncement,
  duplicateAnnouncement,
  archiveAnnouncement,
  restoreAnnouncement,
  deleteAnnouncement,
  listAuditLogs,
  exportAuditLogsCsv,
  listSecurityActivity,
  exportSecurityActivityCsv,
  getRetentionPlan,
  runRetentionDryRun,
  executeRetentionCleanup,
  getPublicBranding,
  getSystemHealth,
  getPlatformSettings,
  updatePlatformSettings,
  testPlatformIntegration,
  getPlatformSettingsHistory,
  getPaymentConfiguration,
  manageSandboxTesters,
  startSupportAccess,
  revokeSupportAccess,
  listActiveSupportAccess,
  getSupportAccessSnapshot,
  getHistoricalMetrics,
  retryQueueFailedJobsBulk,
  listOutboxOperations,
  retryOutboxDeadLetter,
  listPlatformMigrations,
  getMigrationFailureSummary,
  retryMigrationSession,
  cancelMigrationSession,
  getDeviceDiagnostics,
  getCommunicationHealth,
  getPaymentWebhookHealth,
  reconcilePendingRefund,
  replayFailedWebhook,
  listOperationalAlerts,
  acknowledgeOperationalAlert,
  listOperationalIncidents,
  createOperationalIncident,
  updateOperationalIncident,
};
