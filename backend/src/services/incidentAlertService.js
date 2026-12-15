const crypto = require('crypto');
const mongoose = require('mongoose');
const OperationalIncident = require('../models/OperationalIncident');
const OperationalAlert = require('../models/OperationalAlert');
const PlatformAuditLog = require('../models/PlatformAuditLog');

const ALERT_COOLDOWN_MS = 15 * 60 * 1000;

async function notifyOperatorsOfAlert({ code, severity, service, title, message }) {
  if (!['CRITICAL', 'HIGH'].includes(String(severity || '').toUpperCase())) return;
  try {
    const User = require('../models/User');
    const Notification = require('../models/Notification');
    const operators = await User.find({
      role: { $in: ['PLATFORM_OWNER', 'PLATFORM_ADMIN'] },
      status: 'ACTIVE',
      isDeleted: { $ne: true },
    })
      .select('_id')
      .limit(25)
      .lean();
    if (!operators.length) return;

    await Notification.insertMany(
      operators.map((op) => ({
        userId: op._id,
        tenantId: null,
        title: `[${severity}] ${title}`,
        message: `${service}: ${String(message || '').slice(0, 220)}`,
        category: 'SYSTEM',
        isRead: false,
      })),
      { ordered: false }
    ).catch(() => {});
  } catch (err) {
    await PlatformAuditLog.create({
      actorRole: 'SYSTEM',
      action: 'OPERATOR_ALERT_DELIVERY_FAILED',
      targetEntity: 'OperationalAlert',
      targetId: code,
      reason: String(err?.message || 'Notification dispatch failed').slice(0, 300),
    }).catch(() => {});
  }
}

async function triggerDeduplicatedAlert({ code, severity = 'HIGH', service, title, message, affectedTenantIds = [] }) {
  const now = new Date();
  const alertKey = `${service}:${code}`;
  const existing = await OperationalAlert.findOne({ alertKey });

  if (existing && existing.status !== 'RESOLVED') {
    if (existing.cooldownUntil && new Date(existing.cooldownUntil) > now) {
      return OperationalAlert.findOneAndUpdate(
        { _id: existing._id },
        { $inc: { occurrenceCount: 1 }, $set: { lastTriggeredAt: now } },
        { returnDocument: 'after' }
      );
    }
    existing.occurrenceCount += 1;
    existing.lastTriggeredAt = now;
    existing.cooldownUntil = new Date(now.getTime() + ALERT_COOLDOWN_MS);
    existing.message = String(message).slice(0, 500);
    await existing.save();
    return existing;
  }

  let incidentId = null;
  if (severity === 'CRITICAL') {
    let openInc = await OperationalIncident.findOne({
      affectedService: service,
      status: { $ne: 'RESOLVED' },
    });
    if (!openInc) {
      openInc = await OperationalIncident.create({
        incidentNumber: `INC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        title,
        severity,
        affectedService: service,
        affectedTenantIds,
        detectionSource: 'AUTO_HEALTH_EVALUATOR',
        status: 'DETECTED',
        operationalImpact: message,
        relatedAlertCodes: [code],
        timeline: [{ action: 'DETECTED', actorName: 'Health Evaluator', note: message, timestamp: now }],
      });
    } else if (!openInc.relatedAlertCodes.includes(code)) {
      openInc.relatedAlertCodes.push(code);
      await openInc.save();
    }
    incidentId = openInc._id;
  }

  const createdOrReset = await OperationalAlert.findOneAndUpdate(
    { alertKey },
    {
      $set: {
        code,
        severity,
        service,
        title,
        message: String(message).slice(0, 500),
        affectedTenantIds,
        status: 'FIRING',
        firstTriggeredAt: now,
        lastTriggeredAt: now,
        cooldownUntil: new Date(now.getTime() + ALERT_COOLDOWN_MS),
        acknowledgedAt: null,
        acknowledgedBy: null,
        resolvedAt: null,
        incidentId,
      },
      $setOnInsert: { occurrenceCount: 1 },
    },
    { upsert: true, returnDocument: 'after' }
  );

  await notifyOperatorsOfAlert({ code, severity, service, title, message }).catch(() => {});
  return createdOrReset;
}

async function resolveAlertKey(service, code) {
  const alertKey = `${service}:${code}`;
  await OperationalAlert.updateOne(
    { alertKey, status: { $ne: 'RESOLVED' } },
    { $set: { status: 'RESOLVED', resolvedAt: new Date() } }
  ).catch(() => {});
}

async function evaluateOperationalAlerts(health) {
  if (!health) return [];
  const fired = [];

  if (health.database?.status && health.database.status !== 'HEALTHY') {
    fired.push(await triggerDeduplicatedAlert({
      code: 'MONGODB_UNHEALTHY',
      severity: 'CRITICAL',
      service: 'MongoDB',
      title: 'MongoDB Connectivity Degraded or Unavailable',
      message: health.database.error || 'MongoDB health probe failed.',
    }));
  } else {
    await resolveAlertKey('MongoDB', 'MONGODB_UNHEALTHY');
  }

  if ((health.outbox?.deadLetter || 0) > 0) {
    fired.push(await triggerDeduplicatedAlert({
      code: 'OUTBOX_DEAD_LETTER_BACKLOG',
      severity: 'HIGH',
      service: 'DurableOutbox',
      title: 'Dead-Letter Outbox Events Require Review',
      message: `${health.outbox.deadLetter} outbox event(s) are in DEAD_LETTER state.`,
    }));
  } else {
    await resolveAlertKey('DurableOutbox', 'OUTBOX_DEAD_LETTER_BACKLOG');
  }

  if (health.backups?.latestStatus === 'FAILED') {
    fired.push(await triggerDeduplicatedAlert({
      code: 'BACKUP_FAILED',
      severity: 'HIGH',
      service: 'Backups',
      title: 'Latest Platform Backup Failed',
      message: health.backups?.failureReason || 'Latest encrypted backup failed.',
    }));
  } else if (health.backups?.latestStatus === 'VERIFIED') {
    await resolveAlertKey('Backups', 'BACKUP_FAILED');
  }

  return fired;
}

async function listAlerts({ status = 'ALL', severity = 'ALL', page = 1, limit = 25 } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const filter = {};
  if (status && status !== 'ALL') filter.status = status;
  if (severity && severity !== 'ALL') filter.severity = severity;

  const [total, items] = await Promise.all([
    OperationalAlert.countDocuments(filter),
    OperationalAlert.find(filter)
      .populate('acknowledgedBy', 'name email')
      .populate('incidentId', 'incidentNumber status')
      .sort({ lastTriggeredAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);
  return { items, pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.max(1, Math.ceil(total / safeLimit)) } };
}

async function acknowledgeAlert(alertId, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(alertId)) {
    const err = new Error('Invalid alert ID.');
    err.statusCode = 400;
    throw err;
  }
  const alert = await OperationalAlert.findByIdAndUpdate(
    alertId,
    { $set: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date(), acknowledgedBy: actor?._id || null } },
    { returnDocument: 'after' }
  );
  if (!alert) {
    const err = new Error('Alert not found.');
    err.statusCode = 404;
    throw err;
  }
  await PlatformAuditLog.create({
    actorUserId: actor?._id || null,
    actorRole: actor?.role || 'PLATFORM_OWNER',
    action: 'OPERATIONAL_ALERT_ACKNOWLEDGED',
    targetEntity: 'OperationalAlert',
    targetId: String(alert._id),
    newState: { code: alert.code, status: 'ACKNOWLEDGED' },
    reason: 'Alert acknowledged by operator',
    ipAddress: req?.ip || '',
  }).catch(() => {});
  return alert;
}

async function listIncidents({ status = 'ALL', severity = 'ALL', page = 1, limit = 25 } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const filter = {};
  if (status && status !== 'ALL') filter.status = status;
  if (severity && severity !== 'ALL') filter.severity = severity;

  const [total, items] = await Promise.all([
    OperationalIncident.countDocuments(filter),
    OperationalIncident.find(filter)
      .populate('assignedToUserId', 'name email role')
      .populate('affectedTenantIds', 'name slug')
      .sort({ detectedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);
  return { items, pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.max(1, Math.ceil(total / safeLimit)) } };
}

async function createIncident({ title, severity = 'MEDIUM', affectedService, operationalImpact = '', affectedTenantIds = [] }, actor, req = null) {
  if (!String(title || '').trim() || !String(affectedService || '').trim()) {
    const err = new Error('Incident title and affected service are required.');
    err.statusCode = 400;
    throw err;
  }
  const inc = await OperationalIncident.create({
    incidentNumber: `INC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    title: String(title).trim(),
    severity: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(severity) ? severity : 'MEDIUM',
    affectedService: String(affectedService).trim(),
    affectedTenantIds: Array.isArray(affectedTenantIds) ? affectedTenantIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) : [],
    detectionSource: 'MANUAL',
    status: 'DETECTED',
    operationalImpact: String(operationalImpact || '').trim(),
    assignedToUserId: actor?._id || null,
    timeline: [{ action: 'CREATED', actorUserId: actor?._id || null, actorName: actor?.name || actor?.role || 'Operator', note: operationalImpact || 'Incident created manually' }],
  });

  await PlatformAuditLog.create({
    actorUserId: actor?._id || null,
    actorRole: actor?.role || 'PLATFORM_OWNER',
    action: 'OPERATIONAL_INCIDENT_CREATED',
    targetEntity: 'OperationalIncident',
    targetId: String(inc._id),
    newState: { incidentNumber: inc.incidentNumber, severity: inc.severity, affectedService: inc.affectedService },
    reason: inc.title,
    ipAddress: req?.ip || '',
  }).catch(() => {});

  return inc;
}

async function updateIncident(incidentId, { status, assignedToUserId, note = '', resolutionSummary = '', recoveryAction = '' } = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(incidentId)) {
    const err = new Error('Invalid incident ID.');
    err.statusCode = 400;
    throw err;
  }
  const inc = await OperationalIncident.findById(incidentId);
  if (!inc) {
    const err = new Error('Incident not found.');
    err.statusCode = 404;
    throw err;
  }

  const prevStatus = inc.status;
  if (status && ['DETECTED', 'ACKNOWLEDGED', 'INVESTIGATING', 'MITIGATING', 'MONITORING', 'RESOLVED'].includes(status)) {
    if (status === 'RESOLVED' && !String(resolutionSummary || inc.resolutionSummary || '').trim()) {
      const err = new Error('A resolution summary is required to resolve an incident.');
      err.statusCode = 400;
      throw err;
    }
    inc.status = status;
    if (status === 'RESOLVED') {
      inc.resolvedAt = new Date();
      inc.resolvedBy = actor?._id || null;
      inc.resolutionSummary = String(resolutionSummary || inc.resolutionSummary).trim();
    } else if (prevStatus === 'RESOLVED') {
      inc.resolvedAt = null;
      inc.resolvedBy = null;
    }
  }
  if (assignedToUserId !== undefined) {
    inc.assignedToUserId = mongoose.Types.ObjectId.isValid(assignedToUserId) ? assignedToUserId : null;
  }
  if (recoveryAction && String(recoveryAction).trim()) {
    inc.recoveryActions.push(String(recoveryAction).trim());
  }
  if (note && String(note).trim()) {
    inc.investigationNotes = inc.investigationNotes
      ? `${inc.investigationNotes}\n[${new Date().toISOString()}] ${String(note).trim()}`
      : `[${new Date().toISOString()}] ${String(note).trim()}`;
  }
  inc.timeline.push({
    action: status && status !== prevStatus ? `STATUS_${status}` : 'UPDATED',
    actorUserId: actor?._id || null,
    actorName: actor?.name || actor?.role || 'Operator',
    note: String(note || recoveryAction || resolutionSummary || `Updated to ${inc.status}`).trim().slice(0, 300),
    timestamp: new Date(),
  });
  await inc.save();

  await PlatformAuditLog.create({
    actorUserId: actor?._id || null,
    actorRole: actor?.role || 'PLATFORM_OWNER',
    action: 'OPERATIONAL_INCIDENT_UPDATED',
    targetEntity: 'OperationalIncident',
    targetId: String(inc._id),
    previousState: { status: prevStatus },
    newState: { status: inc.status, resolutionSummary: inc.resolutionSummary },
    reason: String(note || resolutionSummary || `Status -> ${inc.status}`).trim(),
    ipAddress: req?.ip || '',
  }).catch(() => {});

  return inc;
}

module.exports = {
  triggerDeduplicatedAlert,
  evaluateOperationalAlerts,
  listAlerts,
  acknowledgeAlert,
  listIncidents,
  createIncident,
  updateIncident,
};
