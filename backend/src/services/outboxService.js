const os = require('os');
const crypto = require('crypto');
const OutboxEvent = require('../models/OutboxEvent');
const Tenant = require('../models/Tenant');
const { getActiveTenantContext, runWithSystemTenantContext } = require('../utils/tenantContext');

const WORKER_ID = `${os.hostname()}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;

async function enqueueOutboxEvent({
  tenantId,
  eventType,
  entityType,
  entityId = null,
  idempotencyKey,
  payload = {},
  session = null,
}) {
  const opts = session ? { session } : {};
  try {
    const [doc] = await OutboxEvent.create(
      [
        {
          tenantId,
          eventType,
          entityType,
          entityId,
          idempotencyKey,
          payload,
          status: 'PENDING',
          nextRetryAt: new Date(),
        },
      ],
      opts
    );
    if (!session) {
      try {
        const { getQueueConfig } = require('../jobs/queueRedis');
        const cfg = getQueueConfig();
        if (cfg.mode === 'bullmq' && cfg.queueRedisEnabled) {
          const { QUEUE_NAMES, submitJob } = require('../jobs/queueRegistry');
          submitJob(
            QUEUE_NAMES.OUTBOX_EVENTS,
            'process-outbox-event',
            { schemaVersion: 1, tenantId: String(tenantId), eventId: String(doc._id), eventType },
            { jobId: `outbox-${doc._id}` }
          ).catch(() => {});
        }
      } catch {
        // Outbox relay reconciles if Redis enqueue fails
      }
    }
    return doc;
  } catch (err) {
    if (err.code === 11000) {
      return OutboxEvent.findOne({ tenantId, eventType, idempotencyKey }, null, opts);
    }
    throw err;
  }
}

async function processOutboxBatch({ limit = 10, handlerMap = null, leaseMs = 60000, eventId = null, eventType = null } = {}) {
  const effectiveHandlers =
    handlerMap && Object.keys(handlerMap).length > 0 ? handlerMap : getDefaultOutboxHandlers();
  if (!getActiveTenantContext()) {
    const tenants = await Tenant.find({ status: 'ACTIVE' }).select('_id').lean();
    const totals = { claimed: 0, completed: 0, retried: 0, deadLettered: 0 };
    for (const t of tenants) {
      const res = await runWithSystemTenantContext(t._id, 'outbox-worker', () =>
        processOutboxBatch({ limit, handlerMap: effectiveHandlers, leaseMs, eventId, eventType })
      );
      totals.claimed += res.claimed;
      totals.completed += res.completed;
      totals.retried += res.retried;
      totals.deadLettered += res.deadLettered;
    }
    return totals;
  }

  const now = new Date();
  const leaseUntil = new Date(now.getTime() + leaseMs);
  const stats = { claimed: 0, completed: 0, retried: 0, deadLettered: 0 };

  for (let i = 0; i < limit; i += 1) {
    const claimFilter = {
      $or: [
        { status: 'PENDING', nextRetryAt: { $lte: now } },
        { status: 'PROCESSING', leaseExpiresAt: { $lte: now } },
      ],
    };
    if (eventId && i === 0) {
      claimFilter._id = eventId;
    }
    if (eventType) {
      claimFilter.eventType = eventType;
    } else if (!eventId) {
      claimFilter.eventType = { $in: Object.keys(effectiveHandlers) };
    }
    const event = await OutboxEvent.findOneAndUpdate(
      claimFilter,
      {
        $set: {
          status: 'PROCESSING',
          lockedBy: WORKER_ID,
          leaseExpiresAt: leaseUntil,
        },
      },
      { sort: { nextRetryAt: 1, createdAt: 1 }, returnDocument: 'after' }
    );

    if (!event) break;
    stats.claimed += 1;

    const handler = effectiveHandlers[event.eventType];
    if (typeof handler !== 'function') {
      await OutboxEvent.updateOne(
        { _id: event._id },
        {
          $set: {
            status: 'DEAD_LETTER',
            lastError: `No outbox handler registered for eventType "${event.eventType}".`,
            leaseExpiresAt: null,
            lockedBy: '',
          },
        }
      );
      stats.deadLettered += 1;
      continue;
    }

    try {
      await handler(event);
      await OutboxEvent.updateOne(
        { _id: event._id },
        {
          $set: {
            status: 'COMPLETED',
            completedAt: new Date(),
            leaseExpiresAt: null,
            lockedBy: '',
            lastError: '',
          },
        }
      );
      stats.completed += 1;
    } catch (err) {
      const nextAttempt = (event.attemptCount || 0) + 1;
      const isDead = nextAttempt >= (event.maxAttempts || 5);
      const backoffMs = Math.min(30 * 60 * 1000, 5000 * Math.pow(2, nextAttempt - 1));
      await OutboxEvent.updateOne(
        { _id: event._id },
        {
          $set: {
            status: isDead ? 'DEAD_LETTER' : 'PENDING',
            attemptCount: nextAttempt,
            nextRetryAt: isDead ? null : new Date(Date.now() + backoffMs),
            leaseExpiresAt: null,
            lockedBy: '',
            lastError: String(err.message || 'Outbox handler error').slice(0, 500),
          },
        }
      );
      if (isDead) stats.deadLettered += 1;
      else stats.retried += 1;
    }
  }

  return stats;
}

function getDefaultOutboxHandlers() {
  return {
    AUDIT_EVENT_RECORD: async (event) => {
      const { persistAuditOutboxEvent } = require('./employeeAuditService');
      await persistAuditOutboxEvent(event);
    },
    MEMBER_BIOMETRIC_ENROLL: async (event) => {
      const p = event.payload || {};
      const biometricEnrollmentService = require('./biometricEnrollmentService');
      // Always reads fresh ClientProfile & active Membership state at execution time
      await biometricEnrollmentService.autoInitiateBiometricEnrollment({
        clientProfileId: p.clientProfileId || event.entityId || null,
        userId: p.userId || null,
        branchId: p.branchId || null,
        deviceId: p.deviceId || null,
        biometricUserId: p.biometricUserId || '',
        consentAgreed: Boolean(p.consentAgreed),
        ipAddress: p.ipAddress || '',
        source: p.source || 'WALK_IN',
        actorUser: p.actorUserId ? { _id: p.actorUserId, role: p.actorRole || 'ADMIN' } : null,
      });
    },
    MEMBER_BIOMETRIC_ACCESS_SYNC: async (event) => {
      const p = event.payload || {};
      const { syncMemberBiometricAccessOnMembershipChange } = require('./biometricAccessControlService');
      // Always evaluates latest membership and access-control state
      await syncMemberBiometricAccessOnMembershipChange({
        tenantId: event.tenantId,
        clientId: p.clientId || event.entityId || null,
        branchId: p.branchId || null,
        reason: p.reason || 'MEMBERSHIP_ASSIGNED',
        triggeredBy: p.triggeredBy || null,
      });
    },
    MIGRATION_BIOMETRIC_PROVISION: async (event) => {
      const p = event.payload || {};
      const tenantId = event.tenantId;
      const subjectType = p.subjectType === 'EMPLOYEE' ? 'EMPLOYEE' : 'CLIENT';
      const BiometricDevice = require('../models/BiometricDevice');
      const BiometricEnrollment = require('../models/BiometricEnrollment');
      const BiometricUserMapping = require('../models/BiometricUserMapping');
      const ClientProfile = require('../models/ClientProfile');
      const Employee = require('../models/Employee');
      const { syncEnrollmentDeviceUser, admsRemoteAdapter } = require('./biometricDeviceSyncService');

      const device = p.deviceId
        ? await BiometricDevice.findOne({ _id: p.deviceId, tenantId })
        : null;
      if (!device || device.isActive === false) return;

      const branchId = p.branchId || device.branchId;
      const pinToMap = String(p.biometricUserId || '').trim();
      if (!pinToMap) return;

      if (subjectType === 'CLIENT') {
        const clientProfile = p.clientProfileId
          ? await ClientProfile.findOne({ _id: p.clientProfileId, tenantId })
          : null;
        if (!clientProfile || clientProfile.isDeleted || clientProfile.status === 'DELETED') return;

        const enrollment = await BiometricEnrollment.findOne({
          tenantId,
          subjectType: 'CLIENT',
          clientProfileId: clientProfile._id,
          branchId,
        });
        if (!enrollment || enrollment.status === 'REVOKED') return;

        const existingDiscovered = (device.discoveredUsers || []).find(
          (u) => String(u.pin || u.biometricUserId || '').trim() === pinToMap
        );
        const existingMapping = await BiometricUserMapping.findOne({
          tenantId,
          deviceId: device._id,
          biometricUserId: pinToMap,
          status: 'ACTIVE',
        }).lean();
        const isSameSubject =
          existingMapping &&
          (existingMapping.subjectType || 'CLIENT') === 'CLIENT' &&
          String(existingMapping.clientProfileId) === String(clientProfile._id);

        // Never overwrite another person's biometric identity on the device!
        if (existingMapping && !isSameSubject) {
          throw new Error(
            `PIN "${pinToMap}" on device "${device.deviceName || device.serialNumber}" is already mapped to another user; manual conflict resolution required.`
          );
        }

        if (existingDiscovered && isSameSubject) {
          const { syncBiometricAccessForClient } = require('./membershipEligibilityService');
          await syncBiometricAccessForClient(clientProfile, {
            actorUserId: p.actorUserId || null,
          }).catch(() => {});
          return;
        }

        await syncEnrollmentDeviceUser({
          enrollment,
          device,
          clientProfile,
          adminUser: p.actorUserId ? { _id: p.actorUserId, role: 'ADMIN', tenantId } : null,
          remoteAdapter: admsRemoteAdapter,
        });

        // Always evaluate & apply authoritative membership-based VALID/INVALID access group after provisioning
        const { syncBiometricAccessForClient } = require('./membershipEligibilityService');
        await syncBiometricAccessForClient(clientProfile, {
          actorUserId: p.actorUserId || null,
        }).catch(() => {});
        return;
      }

      const employee = p.employeeId
        ? await Employee.findOne({ _id: p.employeeId, tenantId })
        : null;
      if (!employee || employee.isDeleted) return;

      const enrollment = await BiometricEnrollment.findOne({
        tenantId,
        subjectType: 'EMPLOYEE',
        employeeId: employee._id,
        branchId,
      });
      if (!enrollment || enrollment.status === 'REVOKED') return;

      const existingMappingEmp = await BiometricUserMapping.findOne({
        tenantId,
        deviceId: device._id,
        biometricUserId: pinToMap,
        status: 'ACTIVE',
      }).lean();
      if (
        existingMappingEmp &&
        (existingMappingEmp.subjectType !== 'EMPLOYEE' || String(existingMappingEmp.employeeId) !== String(employee._id))
      ) {
        throw new Error(
          `Employee PIN "${pinToMap}" on device "${device.deviceName || device.serialNumber}" collides with another active user; manual resolution required.`
        );
      }

      await syncEnrollmentDeviceUser({
        enrollment,
        device,
        subject: employee,
        adminUser: p.actorUserId ? { _id: p.actorUserId, role: 'ADMIN', tenantId } : { _id: employee._id, role: 'ADMIN', tenantId },
        remoteAdapter: admsRemoteAdapter,
      });
    },
  };
}

let outboxTimer = null;

function startOutboxWorker(intervalMs = 30000) {
  if (process.env.NODE_ENV === 'test' || outboxTimer) return;
  outboxTimer = setInterval(() => {
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1) return;
    const { trackSchedulerRun } = require('./schedulerHeartbeatService');
    trackSchedulerRun('outboxWorker', () =>
      processOutboxBatch({ limit: 10, handlerMap: getDefaultOutboxHandlers() })
    ).catch((err) => {
      console.error('Outbox worker error:', err.message);
    });
  }, intervalMs);
  if (typeof outboxTimer.unref === 'function') outboxTimer.unref();
}

function stopOutboxWorker() {
  if (outboxTimer) {
    clearInterval(outboxTimer);
    outboxTimer = null;
  }
}

module.exports = {
  enqueueOutboxEvent,
  processOutboxBatch,
  getDefaultOutboxHandlers,
  startOutboxWorker,
  stopOutboxWorker,
};
