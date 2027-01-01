const os = require('os');
const crypto = require('crypto');
const SaasSubscription = require('../models/SaasSubscription');
const SaasPlan = require('../models/SaasPlan');
const SaasBillingConfig = require('../models/SaasBillingConfig');
const SchedulerLock = require('../models/SchedulerLock');
const Tenant = require('../models/Tenant');
const saasSubscriptionService = require('./saasSubscriptionService');
const entitlementService = require('./saasUsageEntitlementService');

const INSTANCE_ID = `${os.hostname()}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
const RENEWAL_LOCK_KEY = 'SAAS_RENEWAL_SWEEP';
let renewalTimer = null;
let isRunningSweep = false;

async function runSaasLifecycleSweep({ now = new Date() } = {}) {
  if (isRunningSweep) return { skipped: true, reason: 'IN_PROCESS_LOCK' };
  isRunningSweep = true;

  let lockAcquired = false;
  const summary = {
    trialsExpired: 0,
    cancelledAtPeriodEnd: 0,
    scheduledDowngradesApplied: 0,
    movedToGracePeriod: 0,
    suspended: 0,
    remindersSent: 0,
    errors: [],
  };

  try {
    const lock = await SchedulerLock.acquireLock(RENEWAL_LOCK_KEY, INSTANCE_ID, 60000);
    if (!lock) {
      return { skipped: true, reason: 'DISTRIBUTED_LOCK_HELD' };
    }
    lockAcquired = true;

    const config = await SaasBillingConfig.getConfig();
    const graceDays = Number(config.defaultGracePeriodDays ?? 7);

    // 1. Expire overdue trials
    const expiredTrials = await SaasSubscription.find({
      status: 'TRIALING',
      trialEndDate: { $lt: now },
    }).populate('planId', 'name');

    for (const sub of expiredTrials) {
      try {
        // Atomic guard against concurrent sweep/payment
        const upd = await SaasSubscription.findOneAndUpdate(
          { _id: sub._id, status: 'TRIALING' },
          {
            $set: { status: 'EXPIRED' },
            $push: {
              auditLogs: {
                action: 'TRIAL_EXPIRED',
                previousStatus: 'TRIALING',
                newStatus: 'EXPIRED',
                reason: 'Trial period ended without paid conversion',
                timestamp: now,
              },
            },
          },
          { returnDocument: 'after' }
        );
        if (upd) {
          summary.trialsExpired += 1;
          await Tenant.updateOne(
            { _id: sub.tenantId },
            { $set: { 'subscriptionRef.status': 'EXPIRED' } }
          );
          entitlementService.invalidateEntitlementCache(sub.tenantId);
          await saasSubscriptionService.notifyTenantOwners(sub.tenantId, {
            eventKey: `trial-expired-${sub._id}`,
            subject: 'Your Free Trial Has Expired',
            message: `Your trial for ${sub.planId?.name || 'Man & Machine'} has expired. Subscribe in Settings → Subscription & Billing to continue.`,
          });
        }
      } catch (err) {
        summary.errors.push(`Trial expire ${sub._id}: ${err.message}`);
      }
    }

    // 2. Cancel subscriptions marked cancelAtPeriodEnd
    const pendingCancels = await SaasSubscription.find({
      status: 'ACTIVE',
      cancelAtPeriodEnd: true,
      currentPeriodEnd: { $lt: now },
    });
    for (const sub of pendingCancels) {
      try {
        const upd = await SaasSubscription.findOneAndUpdate(
          { _id: sub._id, status: 'ACTIVE', cancelAtPeriodEnd: true },
          {
            $set: { status: 'CANCELLED', cancelAtPeriodEnd: false },
            $push: {
              auditLogs: {
                action: 'SUBSCRIPTION_CANCELLED_AT_PERIOD_END',
                previousStatus: 'ACTIVE',
                newStatus: 'CANCELLED',
                reason: sub.cancellationReason || 'Period ended after cancellation request',
                timestamp: now,
              },
            },
          },
          { returnDocument: 'after' }
        );
        if (upd) {
          summary.cancelledAtPeriodEnd += 1;
          await Tenant.updateOne(
            { _id: sub.tenantId },
            { $set: { 'subscriptionRef.status': 'CANCELLED' } }
          );
          entitlementService.invalidateEntitlementCache(sub.tenantId);
        }
      } catch (err) {
        summary.errors.push(`Period-end cancel ${sub._id}: ${err.message}`);
      }
    }

    // 2b. Apply due scheduled plan downgrades / billing cycle changes at period end
    const dueScheduledChanges = await SaasSubscription.find({
      status: 'ACTIVE',
      cancelAtPeriodEnd: { $ne: true },
      scheduledPlanId: { $ne: null },
      currentPeriodEnd: { $lt: now },
    });
    for (const sub of dueScheduledChanges) {
      try {
        const targetPlan = await SaasPlan.findById(sub.scheduledPlanId).lean();
        if (!targetPlan) {
          await SaasSubscription.updateOne(
            { _id: sub._id },
            { $set: { scheduledPlanId: null, scheduledBillingInterval: null } }
          );
          continue;
        }
        const nextInterval = sub.scheduledBillingInterval || sub.billingInterval || 'MONTHLY';
        const prevPlanId = sub.planId;
        const planChanged = String(prevPlanId) !== String(targetPlan._id);
        const snapshot = saasSubscriptionService.buildPlanSnapshot(targetPlan, {
          billingInterval: nextInterval,
          agreedPrice: null,
          capturedAt: now,
        });
        const upd = await SaasSubscription.findOneAndUpdate(
          { _id: sub._id, status: 'ACTIVE', scheduledPlanId: sub.scheduledPlanId },
          {
            $set: {
              planId: targetPlan._id,
              planVersion: targetPlan.version || 1,
              planSnapshot: snapshot,
              billingInterval: nextInterval,
              ...(planChanged ? { customPriceOverride: null } : {}),
              scheduledPlanId: null,
              scheduledBillingInterval: null,
            },
            $push: {
              planChangeHistory: {
                fromPlanId: prevPlanId,
                toPlanId: targetPlan._id,
                action: 'DOWNGRADE',
                reason: 'Scheduled plan change applied at end of billing period',
                effectiveAt: now,
              },
              auditLogs: {
                action: 'SCHEDULED_PLAN_CHANGE_APPLIED',
                previousStatus: 'ACTIVE',
                newStatus: 'ACTIVE',
                reason: `Applied scheduled switch to ${targetPlan.name} (${nextInterval})`,
                timestamp: now,
              },
            },
          },
          { returnDocument: 'after' }
        );
        if (upd) {
          summary.scheduledDowngradesApplied += 1;
          await saasSubscriptionService.syncTenantSubscriptionSnapshot(sub.tenantId, upd, targetPlan.name);
          await entitlementService.reconcileTenantUsage(sub.tenantId);
          entitlementService.invalidateEntitlementCache(sub.tenantId);
        }
      } catch (err) {
        summary.errors.push(`Scheduled downgrade ${sub._id}: ${err.message}`);
      }
    }

    // 3. Move past-due ACTIVE subscriptions (without auto-mandate) to GRACE_PERIOD
    const dueActives = await SaasSubscription.find({
      status: 'ACTIVE',
      cancelAtPeriodEnd: { $ne: true },
      isLegacyArrangement: { $ne: true },
      currentPeriodEnd: { $lt: now },
    });
    for (const sub of dueActives) {
      try {
        const periodEndMs = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).getTime() : now.getTime();
        const graceEnd = new Date(periodEndMs + graceDays * 24 * 60 * 60 * 1000);
        const upd = await SaasSubscription.findOneAndUpdate(
          { _id: sub._id, status: 'ACTIVE' },
          {
            $set: {
              status: 'GRACE_PERIOD',
              gracePeriodEnd: graceEnd,
              lastRenewalAttemptAt: now,
            },
            $inc: { renewalRetryCount: 1 },
            $push: {
              auditLogs: {
                action: 'GRACE_PERIOD_STARTED',
                previousStatus: 'ACTIVE',
                newStatus: 'GRACE_PERIOD',
                reason: `Billing period ended; ${graceDays}-day grace period started until ${graceEnd.toDateString()}`,
                timestamp: now,
              },
            },
          },
          { returnDocument: 'after' }
        );
        if (upd) {
          summary.movedToGracePeriod += 1;
          await Tenant.updateOne(
            { _id: sub.tenantId },
            {
              $set: {
                'subscriptionRef.status': 'GRACE_PERIOD',
                'subscriptionRef.gracePeriodEnd': graceEnd,
              },
            }
          );
          entitlementService.invalidateEntitlementCache(sub.tenantId);
          await saasSubscriptionService.notifyTenantOwners(sub.tenantId, {
            eventKey: `grace-${sub._id}-${sub.renewalRetryCount + 1}`,
            subject: 'Subscription Renewal Overdue — Grace Period Active',
            message: `Your SaaS subscription renewal is overdue. Please complete manual renewal before ${graceEnd.toDateString()} to avoid suspension.`,
          });
        }
      } catch (err) {
        summary.errors.push(`Grace transition ${sub._id}: ${err.message}`);
      }
    }

    // 4. Suspend subscriptions whose GRACE_PERIOD has ended (or PAST_DUE without gracePeriodEnd past currentPeriodEnd + graceDays)
    const stalePastDueCutoff = new Date(now.getTime() - graceDays * 24 * 60 * 60 * 1000);
    const expiredGrace = await SaasSubscription.find({
      $or: [
        { status: { $in: ['GRACE_PERIOD', 'PAST_DUE'] }, gracePeriodEnd: { $lt: now } },
        { status: 'PAST_DUE', gracePeriodEnd: null, currentPeriodEnd: { $lt: stalePastDueCutoff } },
      ],
    });
    for (const sub of expiredGrace) {
      try {
        await saasSubscriptionService.suspendSubscription(
          sub._id,
          'Grace period expired without renewal payment',
          null
        );
        entitlementService.invalidateEntitlementCache(sub.tenantId);
        summary.suspended += 1;
      } catch (err) {
        summary.errors.push(`Grace suspend ${sub._id}: ${err.message}`);
      }
    }

    // 5. Trial ending soon reminders (within 3 days)
    const threeDaysOut = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const endingSoon = await SaasSubscription.find({
      status: 'TRIALING',
      trialEndDate: { $gt: now, $lte: threeDaysOut },
    }).lean();
    for (const sub of endingSoon) {
      await saasSubscriptionService.notifyTenantOwners(sub.tenantId, {
        eventKey: `trial-ending-${sub._id}`,
        subject: 'Your Man & Machine Free Trial Ends Soon',
        message: `Your free trial ends on ${new Date(sub.trialEndDate).toDateString()}. Choose a plan in Settings → Subscription & Billing.`,
      });
      summary.remindersSent += 1;
    }

    // 6. Recover abandoned/expired durable quota reservations across all tenants
    try {
      const { recovered } = await entitlementService.recoverAbandonedReservations({ now });
      summary.recoveredReservations = recovered;
    } catch (err) {
      summary.errors.push(`Quota reservation recovery: ${err.message}`);
    }

    return summary;
  } finally {
    if (lockAcquired) {
      await SchedulerLock.releaseLock(RENEWAL_LOCK_KEY, INSTANCE_ID).catch(() => {});
    }
    isRunningSweep = false;
  }
}

function startSaasRenewalScheduler(intervalMs = 60 * 60 * 1000) {
  if (renewalTimer) return;
  renewalTimer = setInterval(() => {
    const { trackSchedulerRun } = require('./schedulerHeartbeatService');
    trackSchedulerRun('saasRenewalScheduler', () => runSaasLifecycleSweep()).catch((err) => {
      console.error('SaaS renewal sweep error:', err.message);
    });
  }, intervalMs);
  if (typeof renewalTimer.unref === 'function') {
    renewalTimer.unref();
  }
}

function stopSaasRenewalScheduler() {
  if (renewalTimer) {
    clearInterval(renewalTimer);
    renewalTimer = null;
  }
}

module.exports = {
  runSaasLifecycleSweep,
  startSaasRenewalScheduler,
  stopSaasRenewalScheduler,
};
