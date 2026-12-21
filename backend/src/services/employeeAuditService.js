const mongoose = require('mongoose');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const Branch = require('../models/Branch');
const User = require('../models/User');
const { resolveAuthorizedBranchFilter } = require('../utils/tenantPermissions');

const SENSITIVE_KEY_RE =
  /password|secret|token|hash|authorization|cookie|credential|cvv|cardNumber|fingerprint|faceTemplate|biometricTemplate|otp|mfaSecret/i;

const SENSITIVE_ACTIONS = new Set([
  'MEMBER_DELETE',
  'MEMBER_BULK_DELETE',
  'MEMBER_PERMANENT_DELETE',
  'MEMBER_BULK_PERMANENT_DELETE',
  'MEMBERSHIP_EXTENDED',
  'MEMBERSHIP_COMPLIMENTARY_EXTENSION',
  'MEMBERSHIP_EXPIRY_CHANGED',
  'MEMBERSHIP_PLAN_CHANGED',
  'MEMBERSHIP_CANCELLED',
  'MEMBERSHIP_PRICE_OVERRIDE',
  'PLAN_PRICE_CHANGED',
  'PLAN_DELETED',
  'PAYMENT_REFUNDED',
  'PAYMENT_REVERSED',
  'PAYMENT_ADJUSTED',
  'INVOICE_CANCELLED',
  'INVOICE_MODIFIED',
  'EXPENSE_DELETED',
  'EMPLOYEE_ROLE_CHANGED',
  'EMPLOYEE_PERMISSIONS_CHANGED',
  'EMPLOYEE_DELETED',
  'ATTENDANCE_MANUAL_UPDATE',
  'ATTENDANCE_DELETED',
  'AUDIT_EXPORTED',
]);

const CRITICAL_ACTIONS = new Set([
  'MEMBER_PERMANENT_DELETE',
  'MEMBER_BULK_PERMANENT_DELETE',
  'MEMBER_BULK_DELETE',
  'PAYMENT_REVERSED',
  'EMPLOYEE_PERMISSIONS_CHANGED',
  'EMPLOYEE_ROLE_CHANGED',
]);

function inferActorType(role = '') {
  const r = String(role || '').toUpperCase();
  if (r === 'GYM_OWNER' || r === 'OWNER' || r === 'SUPER_ADMIN') return 'OWNER';
  if (r === 'ADMIN' || r === 'GYM_ADMIN') return 'ADMIN';
  if (r === 'SYSTEM') return 'SYSTEM';
  return 'EMPLOYEE';
}

function inferModuleFromAction(action = '', targetEntity = '') {
  const a = String(action || '').toUpperCase();
  const e = String(targetEntity || '').toUpperCase();
  if (a.startsWith('MEMBER_DELETE') || a.startsWith('MEMBER_BULK_DELETE') || a.startsWith('MEMBER_PERMANENT_DELETE') || a.startsWith('MEMBER_RESTORE') || a.startsWith('MEMBER_BULK_RESTORE')) {
    return 'MEMBER_DELETION';
  }
  if (a.startsWith('MEMBER_') || e === 'CLIENTPROFILE') return 'MEMBERS';
  if (a.startsWith('MEMBERSHIP_EXT') || a.includes('EXPIRY')) return 'MEMBERSHIP_EXTENSIONS';
  if (a.startsWith('MEMBERSHIP_') || e === 'MEMBERSHIP') return 'MEMBERSHIPS';
  if (a.startsWith('PLAN_') || e === 'MEMBERSHIPPLAN') return 'PLANS';
  if (a.startsWith('PAYMENT_') || a.startsWith('INVOICE_') || a.startsWith('EXPENSE_') || a.includes('CASH_PAYMENT') || e === 'PAYMENT' || e === 'INVOICE' || e === 'EXPENSE') {
    return 'FINANCE';
  }
  if (a.startsWith('EMPLOYEE_') || e === 'EMPLOYEE') return 'EMPLOYEES';
  if (a.startsWith('ATTENDANCE_') || a.startsWith('BIOMETRIC_') || e === 'ATTENDANCE') return 'BIOMETRIC_ATTENDANCE';
  if (a.startsWith('AUDIT_')) return 'AUDIT';
  return 'OPERATIONS';
}

function inferSeverity(action = '') {
  const a = String(action || '').toUpperCase();
  if (CRITICAL_ACTIONS.has(a)) return 'CRITICAL';
  if (SENSITIVE_ACTIONS.has(a)) return 'SENSITIVE';
  return 'INFO';
}

function sanitizeAuditValue(val, depth = 0) {
  if (val === null || val === undefined) return val;
  if (depth > 4) return '[Nested]';
  if (val instanceof Date) return val.toISOString();
  if (val instanceof mongoose.Types.ObjectId) return String(val);
  if (Array.isArray(val)) return val.slice(0, 50).map((item) => sanitizeAuditValue(item, depth + 1));
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeAuditValue(v, depth + 1);
      }
    }
    return out;
  }
  if (typeof val === 'string' && val.length > 1000) return `${val.slice(0, 1000)}…`;
  return val;
}

function normalizeComparable(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val.toISOString();
  if (val instanceof mongoose.Types.ObjectId) return String(val);
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

/**
 * Computes only the changed keys between `beforeObj` and `afterObj`.
 */
function computeStateDiff(beforeObj, afterObj) {
  if (!beforeObj || !afterObj || typeof beforeObj !== 'object' || typeof afterObj !== 'object') {
    return {
      changedFields: [],
      previousState: beforeObj ? sanitizeAuditValue(beforeObj) : null,
      newState: afterObj ? sanitizeAuditValue(afterObj) : null,
    };
  }
  const allKeys = new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]);
  const changedFields = [];
  const prevDiff = {};
  const nextDiff = {};
  for (const key of allKeys) {
    if (key === '__v' || key === 'updatedAt' || key === 'createdAt') continue;
    const oldVal = beforeObj[key];
    const newVal = afterObj[key];
    if (normalizeComparable(oldVal) !== normalizeComparable(newVal)) {
      changedFields.push(key);
      if (SENSITIVE_KEY_RE.test(key)) {
        prevDiff[key] = '[REDACTED]';
        nextDiff[key] = '[REDACTED]';
      } else {
        prevDiff[key] = sanitizeAuditValue(oldVal);
        nextDiff[key] = sanitizeAuditValue(newVal);
      }
    }
  }
  return {
    changedFields,
    previousState: changedFields.length ? prevDiff : null,
    newState: changedFields.length ? nextDiff : null,
  };
}

/**
 * Server-side validation enforcing meaningful non-empty reasons for sensitive actions.
 */
function assertReasonProvided(reason, actionLabel = 'This action') {
  const clean = String(reason || '').trim();
  if (!clean || clean.length < 3) {
    const err = new Error(`${actionLabel} requires a meaningful reason (minimum 3 characters).`);
    err.statusCode = 400;
    err.code = 'AUDIT_REASON_REQUIRED';
    throw err;
  }
  return clean;
}

/**
 * Centralized, append-only backend audit logger.
 * Reuses PlatformAuditLog so there is a single source of truth for accountability.
 */
async function recordAuditEvent({
  tenantId = null,
  branchId = null,
  actor = null,
  actorUserId = null,
  actorName = '',
  actorRole = '',
  actorType = '',
  module = '',
  action,
  targetEntity,
  targetId = '',
  entityDisplayId = '',
  entityName = '',
  previousState = null,
  newState = null,
  changedFields = null,
  reason = '',
  outcome = 'SUCCESS',
  severity = '',
  correlationId = '',
  relatedRef = null,
  metadata = null,
  ipAddress = '',
  userAgent = '',
  session = null,
  computeDiff = false,
}) {
  const resolvedActorId = toObjectIdOrNull(actorUserId || actor?._id);
  const resolvedActorRole = String(actorRole || actor?.role || 'SYSTEM').toUpperCase();
  const resolvedActorName = actorName || actor?.name || actor?.email || resolvedActorRole;
  const resolvedActorType = actorType || inferActorType(resolvedActorRole);
  const resolvedModule = module || inferModuleFromAction(action, targetEntity);
  const resolvedSeverity = severity || inferSeverity(action);
  const resolvedTenantId = toObjectIdOrNull(tenantId || actor?.tenantId);
  const resolvedBranchId = toObjectIdOrNull(branchId || actor?.branchId);

  let finalChanged = Array.isArray(changedFields) ? changedFields : [];
  let finalPrev = previousState ? sanitizeAuditValue(previousState) : null;
  let finalNext = newState ? sanitizeAuditValue(newState) : null;

  if (computeDiff && previousState && newState) {
    const diff = computeStateDiff(previousState, newState);
    finalChanged = diff.changedFields;
    finalPrev = diff.previousState;
    finalNext = diff.newState;
  } else if (!finalChanged.length && finalPrev && finalNext && typeof finalPrev === 'object' && typeof finalNext === 'object') {
    finalChanged = computeStateDiff(finalPrev, finalNext).changedFields;
  }

  const doc = {
    tenantId: resolvedTenantId && mongoose.Types.ObjectId.isValid(String(resolvedTenantId))
      ? new mongoose.Types.ObjectId(String(resolvedTenantId))
      : null,
    branchId: resolvedBranchId && mongoose.Types.ObjectId.isValid(String(resolvedBranchId))
      ? new mongoose.Types.ObjectId(String(resolvedBranchId))
      : null,
    actorUserId: resolvedActorId && mongoose.Types.ObjectId.isValid(String(resolvedActorId))
      ? new mongoose.Types.ObjectId(String(resolvedActorId))
      : null,
    actorName: String(resolvedActorName || '').trim(),
    actorRole: resolvedActorRole,
    actorType: resolvedActorType,
    module: resolvedModule,
    action: String(action || '').trim().toUpperCase(),
    targetEntity: String(targetEntity || 'System').trim(),
    targetId: String(targetId || '').trim(),
    entityDisplayId: String(entityDisplayId || '').trim(),
    entityName: String(entityName || '').trim(),
    changedFields: finalChanged,
    previousState: finalPrev,
    newState: finalNext,
    reason: String(reason || '').trim(),
    outcome: outcome === 'FAILED' ? 'FAILED' : 'SUCCESS',
    severity: ['INFO', 'SENSITIVE', 'CRITICAL'].includes(resolvedSeverity) ? resolvedSeverity : 'INFO',
    correlationId: String(correlationId || '').trim(),
    relatedRef: relatedRef ? sanitizeAuditValue(relatedRef) : null,
    metadata: metadata ? sanitizeAuditValue(metadata) : null,
    ipAddress: String(ipAddress || '').trim(),
    userAgent: String(userAgent || '').trim().slice(0, 300),
  };

  if (session) {
    const [created] = await PlatformAuditLog.create([doc], { session });
    return created;
  }
  try {
    return await PlatformAuditLog.create(doc);
  } catch (writeErr) {
    // Durable MongoDB outbox fallback so audit events are never silently lost on transient failure
    try {
      const crypto = require('crypto');
      const { enqueueOutboxEvent } = require('./outboxService');
      const idempotencyKey =
        doc.correlationId ||
        crypto
          .createHash('sha256')
          .update(`${doc.tenantId || ''}:${doc.action}:${doc.targetEntity}:${doc.targetId}:${Date.now()}`)
          .digest('hex')
          .slice(0, 32);
      if (doc.tenantId) {
        const durablePayload = {
          ...doc,
          metadata: { ...(doc.metadata || {}), outboxIdempotencyKey: idempotencyKey },
        };
        await enqueueOutboxEvent({
          tenantId: doc.tenantId,
          eventType: 'AUDIT_EVENT_RECORD',
          entityType: doc.targetEntity || 'System',
          entityId: doc.targetId && mongoose.Types.ObjectId.isValid(doc.targetId) ? doc.targetId : null,
          idempotencyKey,
          payload: durablePayload,
        });
        return { queued: true, idempotencyKey, fallbackReason: writeErr?.message || 'Direct audit write failed' };
      }
    } catch (_) {
      // Fall through and rethrow the original error if even durable fallback fails
    }
    throw writeErr;
  }
}

async function persistAuditOutboxEvent(event) {
  if (!event?.payload) return;
  if (event.idempotencyKey) {
    const exists = await PlatformAuditLog.exists({
      tenantId: event.tenantId || event.payload.tenantId || null,
      'metadata.outboxIdempotencyKey': event.idempotencyKey,
    });
    if (exists) return;
  }
  await PlatformAuditLog.create({
    ...event.payload,
    metadata: {
      ...(event.payload.metadata || {}),
      ...(event.idempotencyKey ? { outboxIdempotencyKey: event.idempotencyKey } : {}),
    },
  });
}

async function replayPendingAuditEvents({ limit = 25 } = {}) {
  const { processOutboxBatch } = require('./outboxService');
  return processOutboxBatch({
    limit,
    handlerMap: {
      AUDIT_EVENT_RECORD: persistAuditOutboxEvent,
    },
  });
}

async function getPendingAuditEventsCount(tenantId = null) {
  const OutboxEvent = require('../models/OutboxEvent');
  const filter = { eventType: 'AUDIT_EVENT_RECORD', status: { $in: ['PENDING', 'PROCESSING', 'DEAD_LETTER'] } };
  if (tenantId && mongoose.Types.ObjectId.isValid(String(tenantId))) {
    filter.tenantId = new mongoose.Types.ObjectId(String(tenantId));
  }
  return OutboxEvent.countDocuments(filter);
}

function extractIdString(val) {
  if (!val) return '';
  if (typeof val === 'object' && val._id) return String(val._id);
  return String(val);
}

function toObjectIdOrNull(val) {
  const s = extractIdString(val);
  return s && mongoose.Types.ObjectId.isValid(s) ? new mongoose.Types.ObjectId(s) : null;
}

function buildTenantScope(user) {
  const id = toObjectIdOrNull(user?.tenantId);
  return id ? { tenantId: id } : {};
}

function buildBranchScopeForAudit(user, requestedBranchId) {
  const isSpecific = requestedBranchId && requestedBranchId !== 'ALL';
  const authFilter = resolveAuthorizedBranchFilter(user, isSpecific ? requestedBranchId : null);
  if (!authFilter.branchId) return {};

  // Backward-compatible: include legacy audit records that stored branchId as a string inside previousState/newState
  const bVal = authFilter.branchId;
  if (bVal instanceof mongoose.Types.ObjectId) {
    const bStr = String(bVal);
    return {
      $or: [
        { branchId: bVal },
        { branchId: null, 'newState.branchId': bStr },
        { branchId: null, 'previousState.branchId': bStr },
      ],
    };
  }
  if (bVal && Array.isArray(bVal.$in)) {
    const bStrs = bVal.$in.map(String);
    return {
      $or: [
        { branchId: bVal },
        { branchId: null, 'newState.branchId': { $in: bStrs } },
        { branchId: null, 'previousState.branchId': { $in: bStrs } },
      ],
    };
  }
  return { branchId: bVal };
}

function escapeRx(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function resolveDateRangeFilter(query = {}) {
  const { resolveReportDateRange } = require('./reportService');
  const range = resolveReportDateRange({
    preset: query.preset || 'last_30_days',
    from: query.from,
    to: query.to,
  });
  return range;
}

function buildChangeSummary(log) {
  const fields = Array.isArray(log.changedFields) && log.changedFields.length > 0
    ? log.changedFields
    : (log.newState && typeof log.newState === 'object' ? Object.keys(log.newState).slice(0, 4) : []);
  if (fields.length > 0) {
    return `Changed: ${fields.slice(0, 4).join(', ')}${fields.length > 4 ? ` (+${fields.length - 4})` : ''}`;
  }
  if (log.reason) return log.reason;
  return log.action.replace(/_/g, ' ');
}

function normalizeAuditRow(log, branchMap, userMap) {
  const actorObj = log.actorUserId ? userMap.get(String(log.actorUserId)) : null;
  const branchIdStr = log.branchId
    ? String(log.branchId)
    : (log.newState?.branchId || log.previousState?.branchId || '');
  const resolvedBranchName = branchIdStr ? branchMap.get(String(branchIdStr)) || '' : '';
  const resolvedModule = log.module || inferModuleFromAction(log.action, log.targetEntity);
  const resolvedSeverity = log.severity || inferSeverity(log.action);
  const displayId = log.entityDisplayId || log.newState?.clientId || log.previousState?.clientId || '';
  const displayName = log.entityName || log.newState?.name || log.previousState?.name || '';

  return {
    id: String(log._id),
    timestamp: log.createdAt,
    actorUserId: log.actorUserId ? String(log.actorUserId) : null,
    actorName: log.actorName || actorObj?.name || actorObj?.email || log.actorRole || 'System',
    actorRole: log.actorRole || actorObj?.role || 'SYSTEM',
    actorType: log.actorType || inferActorType(log.actorRole),
    branchId: branchIdStr || null,
    branch: resolvedBranchName || 'All Branches',
    module: resolvedModule,
    action: log.action,
    targetEntity: log.targetEntity,
    targetId: log.targetId || '',
    entityDisplayId: displayId,
    entityName: displayName,
    affectedRecord: [displayName, displayId ? `#${displayId}` : ''].filter(Boolean).join(' ') || `${log.targetEntity}${log.targetId ? ` (${log.targetId.slice(-6)})` : ''}`,
    changedFields: Array.isArray(log.changedFields) ? log.changedFields : [],
    previousState: log.previousState || null,
    newState: log.newState || null,
    reason: log.reason || '',
    outcome: log.outcome || 'SUCCESS',
    severity: resolvedSeverity,
    changeSummary: buildChangeSummary(log),
    relatedRef: log.relatedRef || null,
    legacyRecord: !log.module,
  };
}

/**
 * Queries the centralized immutable PlatformAuditLog with server-side filtering, sorting, and pagination.
 */
async function getAuditEvents(query = {}, user, forcedFilter = {}) {
  const tenantScope = buildTenantScope(user);
  const branchScope = buildBranchScopeForAudit(user, query.branchId);
  const range = resolveDateRangeFilter(query);

  const andClauses = [];
  if (branchScope && Object.keys(branchScope).length > 0) andClauses.push(branchScope);
  if (forcedFilter && Object.keys(forcedFilter).length > 0) andClauses.push(forcedFilter);

  const match = {
    ...tenantScope,
    createdAt: { $gte: range.start, $lte: range.end },
  };

  if (query.actorUserId && query.actorUserId !== 'ALL' && mongoose.Types.ObjectId.isValid(query.actorUserId)) {
    match.actorUserId = new mongoose.Types.ObjectId(query.actorUserId);
  }
  if (query.actorRole && query.actorRole !== 'ALL') {
    match.actorRole = String(query.actorRole).toUpperCase();
  }
  if (query.module && query.module !== 'ALL' && !forcedFilter.module) {
    match.module = String(query.module).toUpperCase();
  }
  if (query.action && query.action !== 'ALL' && !forcedFilter.action) {
    match.action = String(query.action).toUpperCase();
  }
  if (query.outcome && query.outcome !== 'ALL') {
    match.outcome = String(query.outcome).toUpperCase();
  }
  if (query.sensitiveOnly === 'true' || query.sensitiveOnly === true) {
    match.severity = { $in: ['SENSITIVE', 'CRITICAL'] };
  } else if (query.severity && query.severity !== 'ALL') {
    match.severity = String(query.severity).toUpperCase();
  }
  if (query.targetId && String(query.targetId).trim()) {
    match.targetId = String(query.targetId).trim();
  }
  if (query.search && String(query.search).trim()) {
    const rx = new RegExp(escapeRx(String(query.search).trim()), 'i');
    andClauses.push({
      $or: [
        { actorName: rx },
        { actorRole: rx },
        { action: rx },
        { entityName: rx },
        { entityDisplayId: rx },
        { reason: rx },
        { targetId: rx },
        { 'newState.clientId': rx },
        { 'previousState.clientId': rx },
        { 'newState.name': rx },
        { 'previousState.name': rx },
      ],
    });
  }
  if (andClauses.length > 0) {
    match.$and = andClauses;
  }

  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const skip = (page - 1) * limit;
  const sortOrder = String(query.sortOrder || 'desc').toLowerCase() === 'asc' ? 1 : -1;

  const [facetRes] = await PlatformAuditLog.aggregate([
    { $match: match },
    {
      $facet: {
        rows: [
          { $sort: { createdAt: sortOrder, _id: sortOrder } },
          { $skip: skip },
          { $limit: limit },
        ],
        total: [{ $count: 'count' }],
        uniqueActors: [
          { $match: { actorUserId: { $ne: null } } },
          { $group: { _id: '$actorUserId' } },
          { $count: 'count' },
        ],
        memberMods: [
          { $match: { action: { $in: ['MEMBER_UPDATED', 'MEMBER_CREATE', 'MEMBER_CREATED', 'MEMBER_PROFILE_UPDATED', 'MEMBER_TRAINER_REASSIGNED', 'MEMBER_STATUS_CHANGED', 'MEMBER_BRANCH_TRANSFERRED'] } } },
          { $count: 'count' },
        ],
        membershipMods: [
          { $match: { action: { $in: ['MEMBERSHIP_UPDATED', 'MEMBERSHIP_PLAN_CHANGED', 'MEMBERSHIP_START_CHANGED', 'MEMBERSHIP_EXPIRY_CHANGED', 'MEMBERSHIP_CANCELLED', 'MEMBERSHIP_FROZEN', 'MEMBERSHIP_UNFROZEN', 'MEMBERSHIP_ACTIVATED', 'MEMBERSHIP_STATUS_CHANGED'] } } },
          { $count: 'count' },
        ],
        extensions: [
          { $match: { action: { $in: ['MEMBERSHIP_EXTENDED', 'MEMBERSHIP_COMPLIMENTARY_EXTENSION', 'MEMBERSHIP_PAID_EXTENSION'] } } },
          { $count: 'count' },
        ],
        deletions: [
          { $match: { action: { $in: ['MEMBER_DELETE', 'MEMBER_BULK_DELETE', 'MEMBER_PERMANENT_DELETE', 'MEMBER_BULK_PERMANENT_DELETE'] } } },
          { $count: 'count' },
        ],
        financialAdj: [
          { $match: { action: { $in: ['PAYMENT_REFUNDED', 'PAYMENT_REVERSED', 'PAYMENT_ADJUSTED', 'INVOICE_CANCELLED', 'INVOICE_MODIFIED', 'EXPENSE_DELETED', 'CASH_PAYMENT_APPROVED', 'CASH_PAYMENT_REJECTED'] } } },
          { $count: 'count' },
        ],
        sensitive: [
          { $match: { severity: { $in: ['SENSITIVE', 'CRITICAL'] } } },
          { $count: 'count' },
        ],
      },
    },
  ]);

  const rawRows = facetRes?.rows || [];
  const total = facetRes?.total?.[0]?.count || 0;

  const branchIds = Array.from(
    new Set(
      rawRows
        .map((r) => r.branchId || r.newState?.branchId || r.previousState?.branchId)
        .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)))
        .map(String)
    )
  );
  const actorIds = Array.from(
    new Set(rawRows.map((r) => r.actorUserId).filter(Boolean).map(String))
  );

  const [branches, users] = await Promise.all([
    branchIds.length ? Branch.find({ _id: { $in: branchIds } }).select('name city').lean() : Promise.resolve([]),
    actorIds.length ? User.find({ _id: { $in: actorIds } }).select('name email role').lean() : Promise.resolve([]),
  ]);

  const branchMap = new Map(branches.map((b) => [String(b._id), b.name || b.city || 'Branch']));
  const userMap = new Map(users.map((u) => [String(u._id), u]));

  const rows = rawRows.map((r) => normalizeAuditRow(r, branchMap, userMap));

  return {
    range,
    kpis: {
      totalActivities: total,
      uniqueActors: facetRes?.uniqueActors?.[0]?.count || 0,
      memberModifications: facetRes?.memberMods?.[0]?.count || 0,
      membershipModifications: facetRes?.membershipMods?.[0]?.count || 0,
      membershipExtensions: facetRes?.extensions?.[0]?.count || 0,
      deletions: facetRes?.deletions?.[0]?.count || 0,
      financialAdjustments: facetRes?.financialAdj?.[0]?.count || 0,
      sensitiveActions: facetRes?.sensitive?.[0]?.count || 0,
    },
    rows,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

async function getMemberModificationReport(query, user) {
  return getAuditEvents(query, user, {
    $or: [
      { module: 'MEMBERS' },
      { targetEntity: 'ClientProfile', action: { $in: ['MEMBER_UPDATED', 'MEMBER_PROFILE_UPDATED', 'MEMBER_CREATED', 'MEMBER_TRAINER_REASSIGNED', 'MEMBER_STATUS_CHANGED', 'MEMBER_BRANCH_TRANSFERRED'] } },
    ],
  });
}

async function getMembershipModificationReport(query, user) {
  return getAuditEvents(query, user, {
    action: {
      $in: [
        'MEMBERSHIP_UPDATED',
        'MEMBERSHIP_PLAN_CHANGED',
        'MEMBERSHIP_START_CHANGED',
        'MEMBERSHIP_EXPIRY_CHANGED',
        'MEMBERSHIP_FROZEN',
        'MEMBERSHIP_UNFROZEN',
        'MEMBERSHIP_CANCELLED',
        'MEMBERSHIP_ACTIVATED',
        'MEMBERSHIP_STATUS_CHANGED',
      ],
    },
  });
}

async function getMembershipExtensionReport(query, user) {
  return getAuditEvents(query, user, {
    action: {
      $in: ['MEMBERSHIP_EXTENDED', 'MEMBERSHIP_COMPLIMENTARY_EXTENSION', 'MEMBERSHIP_PAID_EXTENSION'],
    },
  });
}

async function getMemberDeletionReport(query, user) {
  return getAuditEvents(query, user, {
    action: {
      $in: [
        'MEMBER_DELETE',
        'MEMBER_BULK_DELETE',
        'MEMBER_PERMANENT_DELETE',
        'MEMBER_BULK_PERMANENT_DELETE',
        'MEMBER_RESTORE',
        'MEMBER_BULK_RESTORE',
      ],
    },
  });
}

async function getMembershipPlanChangeReport(query, user) {
  return getAuditEvents(query, user, {
    $or: [
      { module: 'PLANS' },
      { targetEntity: 'MembershipPlan' },
    ],
  });
}

async function getAuditReportFacets(user) {
  const tenantScope = buildTenantScope(user);
  const branchScope = buildBranchScopeForAudit(user, null);
  const match = { ...tenantScope, ...branchScope };

  const [actors, modules, actions] = await Promise.all([
    PlatformAuditLog.distinct('actorUserId', match),
    PlatformAuditLog.distinct('module', match),
    PlatformAuditLog.distinct('action', match),
  ]);

  const actorIds = actors.filter(Boolean);
  const users = actorIds.length
    ? await User.find({ _id: { $in: actorIds } }).select('name email role').sort({ name: 1 }).lean()
    : [];

  return {
    employees: users.map((u) => ({ id: String(u._id), name: u.name || u.email, role: u.role })),
    modules: modules.filter(Boolean).sort(),
    actions: actions.filter(Boolean).sort(),
  };
}

module.exports = {
  SENSITIVE_ACTIONS,
  CRITICAL_ACTIONS,
  sanitizeAuditValue,
  computeStateDiff,
  assertReasonProvided,
  recordAuditEvent,
  persistAuditOutboxEvent,
  replayPendingAuditEvents,
  getPendingAuditEventsCount,
  getAuditEvents,
  getMemberModificationReport,
  getMembershipModificationReport,
  getMembershipExtensionReport,
  getMemberDeletionReport,
  getMembershipPlanChangeReport,
  getAuditReportFacets,
};
