const crypto = require('crypto');
const SupportTicket = require('../models/SupportTicket');
const { recordAuditLog } = require('./platformService');

function sanitizeTicketForTenant(ticketDoc) {
  const plain = ticketDoc.toObject ? ticketDoc.toObject() : { ...ticketDoc };
  plain.messages = (plain.messages || []).filter((m) => !m.isInternalNote);
  return plain;
}

async function createTicket(tenantId, user, { subject, description, category = 'GENERAL', priority = 'MEDIUM' }) {
  if (!subject || !description) {
    const err = new Error('Subject and description are required.');
    err.statusCode = 400;
    throw err;
  }
  const ticketNumber = `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const ticket = await SupportTicket.create({
    ticketNumber,
    tenantId,
    createdByUserId: user._id,
    subject: String(subject).trim(),
    description: String(description).trim(),
    category,
    priority,
    status: 'OPEN',
    messages: [
      {
        senderUserId: user._id,
        senderRole: user.role,
        senderName: user.name || 'Gym Admin',
        body: String(description).trim(),
        isInternalNote: false,
      },
    ],
  });
  return sanitizeTicketForTenant(ticket);
}

async function listTenantTickets(tenantId, { status = '' } = {}) {
  const filter = { tenantId };
  if (status && status !== 'ALL') filter.status = status;
  const rows = await SupportTicket.find(filter).sort({ updatedAt: -1 }).lean();
  return rows.map(sanitizeTicketForTenant);
}

async function getTenantTicketById(tenantId, ticketId) {
  const ticket = await SupportTicket.findById(ticketId).lean();
  if (!ticket) {
    const err = new Error('Support ticket not found.');
    err.statusCode = 404;
    throw err;
  }
  if (String(ticket.tenantId) !== String(tenantId)) {
    const err = new Error('Forbidden: support ticket belongs to a different gym tenant.');
    err.statusCode = 403;
    throw err;
  }
  return sanitizeTicketForTenant(ticket);
}

async function replyAsTenant(tenantId, ticketId, user, body) {
  if (!body || !String(body).trim()) {
    const err = new Error('Reply message body is required.');
    err.statusCode = 400;
    throw err;
  }
  const ticket = await SupportTicket.findById(ticketId);
  if (!ticket) {
    const err = new Error('Support ticket not found.');
    err.statusCode = 404;
    throw err;
  }
  if (String(ticket.tenantId) !== String(tenantId)) {
    const err = new Error('Forbidden: support ticket belongs to a different gym tenant.');
    err.statusCode = 403;
    throw err;
  }

  ticket.messages.push({
    senderUserId: user._id,
    senderRole: user.role,
    senderName: user.name || 'Gym Admin',
    body: String(body).trim(),
    isInternalNote: false,
  });
  if (ticket.status === 'WAITING_FOR_CUSTOMER') ticket.status = 'IN_PROGRESS';
  await ticket.save();
  return sanitizeTicketForTenant(ticket);
}

// ─── Platform Support ────────────────────────────────────────────────────────

async function listAllTickets({
  status = '',
  priority = '',
  category = '',
  tenantId = '',
  assignedToUserId = '',
  search = '',
  page = 1,
  limit = 30,
} = {}) {
  const mongoose = require('mongoose');
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
  const filter = {};
  if (status && status !== 'ALL') filter.status = status;
  if (priority && priority !== 'ALL') filter.priority = priority;
  if (category && category !== 'ALL') filter.category = category;
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) filter.tenantId = tenantId;
  if (assignedToUserId === 'UNASSIGNED') {
    filter.assignedToUserId = null;
  } else if (assignedToUserId && mongoose.Types.ObjectId.isValid(assignedToUserId)) {
    filter.assignedToUserId = assignedToUserId;
  }
  if (search && String(search).trim()) {
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ ticketNumber: rx }, { subject: rx }, { description: rx }, { contactPerson: rx }];
  }

  const [total, items] = await Promise.all([
    SupportTicket.countDocuments(filter),
    SupportTicket.find(filter)
      .populate('tenantId', 'name slug')
      .populate('assignedToUserId', 'name role')
      .sort({ updatedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function replyAsPlatform(ticketId, actor, { body, isInternalNote = false }, req = null) {
  if (!body || !String(body).trim()) {
    const err = new Error('Reply body is required.');
    err.statusCode = 400;
    throw err;
  }
  const ticket = await SupportTicket.findById(ticketId);
  if (!ticket) {
    const err = new Error('Support ticket not found.');
    err.statusCode = 404;
    throw err;
  }
  ticket.messages.push({
    senderUserId: actor._id,
    senderRole: actor.role,
    senderName: actor.name || actor.role,
    body: String(body).trim(),
    isInternalNote: Boolean(isInternalNote),
  });
  if (!isInternalNote && ticket.status === 'OPEN') {
    ticket.status = 'WAITING_FOR_CUSTOMER';
  }
  await ticket.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: isInternalNote ? 'SUPPORT_INTERNAL_NOTE_ADDED' : 'SUPPORT_REPLY_SENT',
    targetEntity: 'SupportTicket',
    targetId: ticket._id,
    tenantId: ticket.tenantId,
    req,
  });

  return ticket;
}

async function createPlatformCase(actor, payload = {}, req = null) {
  const {
    tenantId,
    contactPerson = '',
    subject,
    description,
    category = 'GENERAL',
    contactChannel = 'PHONE',
    priority = 'MEDIUM',
    status = 'OPEN',
    assignedToUserId = null,
    internalNote = '',
    resolutionDetails = '',
  } = payload;

  if (!tenantId) {
    const err = new Error('Gym / tenant selection is required.');
    err.statusCode = 400;
    throw err;
  }
  if (!description || !String(description).trim()) {
    const err = new Error('Issue description is required.');
    err.statusCode = 400;
    throw err;
  }

  const cleanDesc = String(description).trim();
  const cleanSubject = String(subject || '').trim() || cleanDesc.slice(0, 80);
  const ticketNumber = `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const messages = [];
  if (internalNote && String(internalNote).trim()) {
    messages.push({
      senderUserId: actor._id,
      senderRole: actor.role,
      senderName: actor.name || actor.role,
      body: String(internalNote).trim(),
      isInternalNote: true,
    });
  }

  const ticket = await SupportTicket.create({
    ticketNumber,
    tenantId,
    createdByUserId: actor._id,
    contactPerson: String(contactPerson || '').trim(),
    contactChannel: ['PHONE', 'WHATSAPP', 'EMAIL', 'PORTAL', 'OTHER'].includes(contactChannel)
      ? contactChannel
      : 'PHONE',
    subject: cleanSubject,
    description: cleanDesc,
    category,
    priority,
    status: ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED'].includes(status) ? status : 'OPEN',
    assignedToUserId: assignedToUserId || actor._id,
    resolutionDetails: String(resolutionDetails || '').trim(),
    messages,
  });

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'SUPPORT_CASE_CREATED',
    targetEntity: 'SupportTicket',
    targetId: ticket._id,
    tenantId,
    req,
  });

  return ticket;
}

async function updateTicketMeta(
  ticketId,
  actor,
  { status, priority, assignedToUserId, resolutionDetails, contactPerson, contactChannel },
  req = null
) {
  const ticket = await SupportTicket.findById(ticketId);
  if (!ticket) {
    const err = new Error('Support ticket not found.');
    err.statusCode = 404;
    throw err;
  }
  const prev = { status: ticket.status, priority: ticket.priority, assignedToUserId: ticket.assignedToUserId };
  if (status) ticket.status = status;
  if (priority) ticket.priority = priority;
  if (assignedToUserId !== undefined) ticket.assignedToUserId = assignedToUserId || null;
  if (resolutionDetails !== undefined) ticket.resolutionDetails = String(resolutionDetails || '').trim();
  if (contactPerson !== undefined) ticket.contactPerson = String(contactPerson || '').trim();
  if (contactChannel !== undefined) ticket.contactChannel = contactChannel;
  await ticket.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'SUPPORT_TICKET_UPDATED',
    targetEntity: 'SupportTicket',
    targetId: ticket._id,
    tenantId: ticket.tenantId,
    previousState: prev,
    newState: { status: ticket.status, priority: ticket.priority },
    req,
  });

  return ticket;
}

module.exports = {
  sanitizeTicketForTenant,
  createTicket,
  listTenantTickets,
  getTenantTicketById,
  replyAsTenant,
  listAllTickets,
  createPlatformCase,
  replyAsPlatform,
  updateTicketMeta,
};
