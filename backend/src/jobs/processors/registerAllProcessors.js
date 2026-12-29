const { UnrecoverableError } = require('bullmq');
const { QUEUE_NAMES, registerProcessor } = require('../queueRegistry');
const { runWithSystemTenantContext } = require('../../utils/tenantContext');

let registered = false;

function registerAllProcessors() {
  if (registered) return;
  registered = true;

  // 1. Recurring SMS & Notification Scheduler Pass
  registerProcessor(QUEUE_NAMES.SMS_SCHEDULER, async (job) => {
    const { trackSchedulerRun } = require('../../services/schedulerHeartbeatService');
    const smsSchedulerService = require('../../services/smsSchedulerService');
    const summary = await trackSchedulerRun('smsScheduler', () => smsSchedulerService.runScheduledSmsPass());
    return { jobId: job.id, ...summary };
  });

  // 2. Asynchronous Notification Delivery Worker (with pre-send revalidation)
  registerProcessor(QUEUE_NAMES.NOTIFICATIONS, async (job) => {
    const { tenantId, membershipId, channel = 'SMS', operation = 'GENERIC' } = job.data || {};
    if (!tenantId) {
      throw new UnrecoverableError('Notification job missing tenantId.');
    }

    return runWithSystemTenantContext(tenantId, 'bullmq-notifications', async () => {
      if (operation === 'RENEWAL_REMINDER' && membershipId) {
        const Membership = require('../../models/Membership');
        const mem = await Membership.findOne({ _id: membershipId, tenantId }).select('status expiryDate').lean();
        if (!mem) {
          return { skipped: true, reason: 'MEMBERSHIP_NOT_FOUND' };
        }
        // If member already renewed (expiry extended > 15 days out), skip stale reminder
        if (mem.status === 'ACTIVE' && new Date(mem.expiryDate).getTime() > Date.now() + 15 * 24 * 60 * 60 * 1000) {
          return { skipped: true, reason: 'ALREADY_RENEWED' };
        }
      }

      if (process.env.NODE_ENV === 'test' || process.env.MOCK_COMMUNICATION_PROVIDERS === 'true') {
        return { delivered: true, mocked: true, channel, operation };
      }

      const entitlementService = require('../../services/saasUsageEntitlementService');
      if (channel === 'EMAIL') {
        await entitlementService.assertFeatureEntitled(tenantId, 'EMAIL_NOTIFICATIONS');
        const emailService = require('../../services/emailService');
        const payload = job.data.emailPayload || {};
        if (typeof emailService.sendEmailNotification === 'function') {
          return emailService.sendEmailNotification({ ...payload, tenantId });
        }
        return { skipped: true, reason: 'EMAIL_HANDLER_MISSING', channel, operation };
      }
      if (channel === 'WHATSAPP') {
        await entitlementService.assertFeatureEntitled(tenantId, 'WHATSAPP_NOTIFICATIONS');
        const whatsappService = require('../../services/whatsappService');
        const payload = job.data.whatsappPayload || {};
        if (typeof whatsappService.queueTemplateMessage === 'function') {
          return whatsappService.queueTemplateMessage({ ...payload, tenantId });
        }
        return { skipped: true, reason: 'WHATSAPP_HANDLER_MISSING', channel, operation };
      }
      await entitlementService.assertFeatureEntitled(tenantId, 'SMS_NOTIFICATIONS');
      const smsService = require('../../services/smsService');
      const smsPayload = job.data.smsPayload || null;
      if (typeof smsService.sendNotification === 'function' && smsPayload) {
        return smsService.sendNotification({ ...smsPayload, tenantId });
      }
      return { skipped: true, reason: 'SMS_HANDLER_OR_PAYLOAD_MISSING', channel, operation };
    });
  });

  // 3. Biometric Device Retry & Version-Checked Access Sync
  registerProcessor(QUEUE_NAMES.BIOMETRIC_RETRY, async (job) => {
    const { operation = 'RETRY_SWEEP', tenantId, clientProfileId, expectedPermissionVersion } = job.data || {};
    if (operation === 'SYNC_CLIENT_ACCESS' && tenantId && clientProfileId) {
      return runWithSystemTenantContext(tenantId, 'bullmq-biometric-sync', async () => {
        const BiometricEnrollment = require('../../models/BiometricEnrollment');
        if (typeof expectedPermissionVersion === 'number') {
          const latest = await BiometricEnrollment.findOne({ tenantId, clientProfileId })
            .sort({ permissionVersion: -1 })
            .select('permissionVersion')
            .lean();
          if (latest && Number(latest.permissionVersion || 0) > expectedPermissionVersion) {
            return { skipped: true, reason: 'STALE_PERMISSION_VERSION', currentVersion: latest.permissionVersion };
          }
        }
        const { syncBiometricAccessForClient } = require('../../services/membershipEligibilityService');
        return syncBiometricAccessForClient(clientProfileId);
      });
    }

    const { trackSchedulerRun } = require('../../services/schedulerHeartbeatService');
    const biometricDeviceSyncService = require('../../services/biometricDeviceSyncService');
    return trackSchedulerRun('biometricRetryScheduler', () =>
      biometricDeviceSyncService.processRetryableSyncJobs({ limit: Number(job.data?.limit) || 10 })
    );
  });

  // 4. Membership Expiry Sweep
  registerProcessor(QUEUE_NAMES.MEMBERSHIP_EXPIRY, async () => {
    const { trackSchedulerRun } = require('../../services/schedulerHeartbeatService');
    const { runMembershipExpirySweep } = require('../../services/membershipEligibilityService');
    return trackSchedulerRun('membershipExpiryScheduler', () => runMembershipExpirySweep());
  });

  // 5. SaaS Subscription Lifecycle & Renewal Sweep
  registerProcessor(QUEUE_NAMES.SAAS_RENEWAL, async () => {
    const { trackSchedulerRun } = require('../../services/schedulerHeartbeatService');
    const { runSaasLifecycleSweep } = require('../../services/saasRenewalSchedulerService');
    return trackSchedulerRun('saasRenewalScheduler', () => runSaasLifecycleSweep());
  });

  // 6. Durable Outbox Relay & Event Execution
  registerProcessor(QUEUE_NAMES.OUTBOX_EVENTS, async (job) => {
    const { trackSchedulerRun } = require('../../services/schedulerHeartbeatService');
    const outboxService = require('../../services/outboxService');
    const handlerMap = outboxService.getDefaultOutboxHandlers();
    const { eventId, tenantId } = job.data || {};
    if (eventId && tenantId) {
      return runWithSystemTenantContext(tenantId, 'bullmq-outbox-event', async () => {
        return trackSchedulerRun('outboxWorker', () =>
          outboxService.processOutboxBatch({ limit: 1, eventId, handlerMap })
        );
      });
    }
    if (tenantId) {
      return runWithSystemTenantContext(tenantId, 'bullmq-outbox-batch', async () => {
        return trackSchedulerRun('outboxWorker', () =>
          outboxService.processOutboxBatch({ limit: Number(job.data?.limit) || 20, handlerMap })
        );
      });
    }
    return trackSchedulerRun('outboxWorker', () =>
      outboxService.processOutboxBatch({ limit: Number(job.data?.limit) || 20, handlerMap })
    );
  });

  // 7. Controlled Maintenance (Tenant Exports, Scheduled Ops, Legacy Invoice Backfill & Bulk Member Deletion)
  registerProcessor(QUEUE_NAMES.MAINTENANCE, async (job) => {
    const rawOp = job.data?.operation || (job.name === 'TENANT_EXPORT' ? 'TENANT_EXPORT' : 'LEGACY_INVOICE_SYNC');
    const {
      dryRun = true,
      tenantId = null,
      batchSize = 50,
      bulkDeletionJobId = null,
      exportId = null,
    } = job.data || {};
    if (rawOp === 'TENANT_EXPORT') {
      if (!exportId) {
        throw new UnrecoverableError('TENANT_EXPORT job missing exportId.');
      }
      const { processTenantExportJob } = require('../../services/tenantExportPipeline');
      return processTenantExportJob(exportId);
    }
    if (rawOp === 'TENANT_EXPORT_EXPIRY') {
      const { expireOldTenantExports } = require('../../services/tenantExportPipeline');
      return expireOldTenantExports();
    }
    if (rawOp === 'TENANT_EXPORT_RECOVERY') {
      const { recoverStaleAndPendingExports } = require('../../services/tenantExportPipeline');
      return recoverStaleAndPendingExports();
    }
    if (rawOp === 'DUNNING_FOLLOW_UP') {
      const { executeDunningRun } = require('../../services/platformPhase2Service');
      return executeDunningRun({ dryRun: Boolean(dryRun) });
    }
    if (rawOp === 'FINANCIAL_RECONCILIATION_SCAN') {
      const { runFinancialReconciliation } = require('../../services/platformPhase3OpsService');
      return runFinancialReconciliation();
    }
    if (rawOp === 'BULK_MEMBER_DELETION' && bulkDeletionJobId && tenantId) {
      return runWithSystemTenantContext(tenantId, 'bullmq-bulk-member-deletion', async () => {
        const bulkJobService = require('../../services/bulkMemberDeletionJobService');
        return bulkJobService.claimAndProcessJob(bulkDeletionJobId, `bullmq:${job.id}`);
      });
    }
    if (rawOp === 'LEGACY_INVOICE_SYNC' && job.name !== 'TENANT_EXPORT') {
      const legacyMaintenance = require('../../services/legacyInvoiceMaintenanceService');
      return legacyMaintenance.runLegacyInvoiceBackfill({ dryRun, tenantId, batchSize });
    }
    throw new UnrecoverableError(`Unsupported maintenance operation: ${rawOp}`);
  });

  // 8. Background Gym Migration Center Execution (shared authoritative MigrationJob lock)
  registerProcessor(QUEUE_NAMES.MIGRATION, async (job) => {
    const { migrationJobId = null, sessionId, tenantId, actorUserId = null, batchSize = 200 } = job.data || {};
    if (!sessionId || !tenantId) {
      throw new UnrecoverableError('Migration job missing sessionId or tenantId.');
    }
    return runWithSystemTenantContext(tenantId, 'bullmq-migration-execution', async () => {
      if (migrationJobId) {
        const { claimAndExecuteMigrationJob } = require('../../services/migrationJobRunnerService');
        return claimAndExecuteMigrationJob({
          migrationJobId,
          sessionId,
          ownerId: `bullmq:${job.id}`,
        });
      }
      const { executeMigrationSession } = require('../../services/migrationExecutionService');
      return executeMigrationSession({ sessionId, tenantId, actorUserId, batchSize });
    });
  });
}

module.exports = {
  registerAllProcessors,
};
