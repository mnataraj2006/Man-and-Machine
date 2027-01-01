const crypto = require('crypto');
const WhatsAppTemplate = require('../models/WhatsAppTemplate');
const WhatsAppMessage = require('../models/WhatsAppMessage');
const WhatsAppAutomation = require('../models/WhatsAppAutomation');
const whatsappService = require('../services/whatsappService');
const { getTenantId, getTenantFilter, assertBranchBelongsToTenant } = require('../utils/tenantContext');

const AUTOMATIONS = [
  ['NEW_MEMBER_WELCOME', 'New Member Welcome'], ['PAYMENT_CONFIRMATION', 'Payment Confirmation'], ['INVOICE_RECEIPT', 'Invoice / Receipt'], ['MEMBERSHIP_EXPIRY', 'Membership Expiry Reminder'], ['MEMBERSHIP_EXPIRED', 'Membership Expired'], ['PENDING_PAYMENT', 'Pending Payment Reminder'], ['TRAINER_SESSION', 'Trainer Session Confirmation'], ['WORKOUT_ASSIGNED', 'Workout Assigned'], ['FOLLOW_UP', 'Follow-up Reminder'], ['BIRTHDAY', 'Birthday Message'], ['ANNOUNCEMENTS', 'Announcements'],
];
const publicConnection = async (req, res) => {
  const test = await whatsappService.testConnection();
  res.json({ success: true, connection: { status: test.status, businessName: test.businessName || '', businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ? 'Configured' : '', phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID ? 'Configured' : '', displayNumber: test.displayNumber || '', provider: 'WhatsApp Cloud API', lastVerified: test.status === 'CONNECTED' ? new Date() : null, message: test.message || '' } });
};
const testConnection = publicConnection;
const getTemplates = async (req, res, next) => { try { res.json({ success: true, templates: await WhatsAppTemplate.find(getTenantFilter(req)).sort({ updatedAt: -1 }) }); } catch (e) { next(e); } };
const saveTemplate = async (req, res, next) => { try {
  const { name, category, language, content, variables = [], status = 'DRAFT', providerTemplateName = '' } = req.body;
  const safeVariables = [...new Set(variables)].filter((v) => whatsappService.allowedVariables.has(v));
  if (!name || !content || safeVariables.length !== variables.length) return res.status(400).json({ success: false, message: 'Use a name, content, and only supported variables.' });
  const template = await WhatsAppTemplate.create({ tenantId: getTenantId(req) || null, name, category, language, content, variables: safeVariables, status, providerTemplateName, createdBy: req.user._id, updatedBy: req.user._id }); res.status(201).json({ success: true, template });
} catch (e) { next(e); } };
const updateTemplate = async (req, res, next) => { try {
  const allowedFields = ['name', 'category', 'language', 'content', 'variables', 'status', 'providerTemplateName', 'isActive'];
  const updates = { updatedBy: req.user._id };
  for (const field of allowedFields) {
    if (req.body?.[field] !== undefined) updates[field] = req.body[field];
  }
  if (updates.variables) {
    if (!Array.isArray(updates.variables)) return res.status(400).json({ success: false, message: 'Variables must be an array.' });
    updates.variables = [...new Set(updates.variables)].filter((v) => whatsappService.allowedVariables.has(v));
  }
  const template = await WhatsAppTemplate.findOneAndUpdate({ _id: req.params.id, ...getTenantFilter(req) }, { $set: updates }, { returnDocument: 'after', runValidators: true });
  if (!template) return res.status(404).json({ success: false, message: 'Template not found.' });
  res.json({ success: true, template });
} catch (e) { next(e); } };
const ALLOWED_WA_LOG_STATUSES = new Set(['QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED']);
const getLogs = async (req, res, next) => {
  try {
    const { branchId, status, messageType, member, startDate, endDate, page = 1, limit = 30 } = req.query;
    const query = { ...getTenantFilter(req) };
    if (typeof branchId === 'string' && branchId && branchId !== 'ALL') {
      await assertBranchBelongsToTenant(branchId, req);
      query.branchId = String(branchId);
    }
    if (typeof status === 'string' && ALLOWED_WA_LOG_STATUSES.has(status.trim().toUpperCase())) {
      query.status = status.trim().toUpperCase();
    }
    if (typeof messageType === 'string' && messageType.trim()) {
      const cleanType = messageType.trim().slice(0, 80);
      if (/^[A-Za-z0-9_ -]+$/.test(cleanType)) {
        query.messageType = cleanType;
      }
    }
    if (typeof startDate === 'string' || typeof endDate === 'string') {
      const createdAt = {};
      if (typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(startDate)) {
        createdAt.$gte = new Date(startDate);
      }
      if (typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(endDate)) {
        createdAt.$lte = new Date(`${endDate.slice(0, 10)}T23:59:59.999Z`);
      }
      if (Object.keys(createdAt).length > 0) {
        query.createdAt = createdAt;
      }
    }
    if (typeof member === 'string' && member.trim()) {
      const escapedMember = member.trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const User = require('../models/User');
      const users = await User.find({
        ...getTenantFilter(req),
        name: { $regex: new RegExp(escapedMember, 'i') },
      }).select('_id');
      query.clientId = { $in: users.map((u) => u._id) };
    }
    const n = Math.min(100, Math.max(1, Number(limit) || 30));
    const [logs, total] = await Promise.all([
      WhatsAppMessage.find(query)
        .sort({ createdAt: -1 })
        .skip((Math.max(1, Number(page) || 1) - 1) * n)
        .limit(n)
        .populate('clientId', 'name')
        .populate('branchId', 'name city')
        .populate('templateId', 'name')
        .lean(),
      WhatsAppMessage.countDocuments(query),
    ]);
    res.json({ success: true, logs, total });
  } catch (e) {
    next(e);
  }
};
const retryMessage = async (req, res, next) => { try { const message = await WhatsAppMessage.findOne({ _id: req.params.id, ...getTenantFilter(req) }); if (!message) return res.status(404).json({ success: false, message: 'Message not found.' }); if (message.status !== 'FAILED') return res.status(400).json({ success: false, message: 'Only failed messages can be retried.' }); message.status = 'QUEUED'; message.retryCount += 1; message.failureReason = ''; await message.save(); setImmediate(() => whatsappService.sendQueuedMessage(message._id)); res.json({ success: true, message: 'Message queued for retry.' }); } catch (e) { next(e); } };
const getAutomations = async (req, res, next) => { try { const current = await WhatsAppAutomation.find(getTenantFilter(req)); const map = new Map(current.map((a) => [a.key, a])); const automations = AUTOMATIONS.map(([key, label]) => map.get(key) || { key, label, enabled: false, timings: key === 'MEMBERSHIP_EXPIRY' ? [30, 15, 7, 3, 1] : [] }); res.json({ success: true, automations }); } catch (e) { next(e); } };
const updateAutomation = async (req, res, next) => { try { const { enabled, timings = [], templateName = '' } = req.body; const found = AUTOMATIONS.find(([key]) => key === req.params.key); if (!found) return res.status(400).json({ success: false, message: 'Unknown automation.' }); const tenantId = getTenantId(req) || null; const automation = await WhatsAppAutomation.findOneAndUpdate({ key: req.params.key, ...getTenantFilter(req) }, { $set: { tenantId, label: found[1], enabled: Boolean(enabled), timings: [...new Set(timings.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 365))], templateName, updatedBy: req.user._id } }, { returnDocument: 'after', upsert: true, runValidators: true }); res.json({ success: true, automation }); } catch (e) { next(e); } };
const getSummary = async (req, res, next) => { try { const start = new Date(); start.setHours(0, 0, 0, 0); const rows = await WhatsAppMessage.aggregate([{ $match: { ...getTenantFilter(req), createdAt: { $gte: start } } }, { $group: { _id: '$status', count: { $sum: 1 } } }]); const counts = Object.fromEntries(rows.map((x) => [x._id, x.count])); res.json({ success: true, summary: { messagesToday: rows.reduce((sum, x) => sum + x.count, 0), delivered: counts.DELIVERED || 0, read: counts.READ || 0, failed: counts.FAILED || 0 } }); } catch (e) { next(e); } };
const verifyWebhook = (req, res) => {
  const expected = String(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '');
  const provided = String(req.query['hub.verify_token'] || '');
  if (!expected || !provided || req.query['hub.mode'] !== 'subscribe') {
    return res.sendStatus(403);
  }
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.sendStatus(403);
  }
  const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(challenge)) {
    return res.sendStatus(400);
  }
  return res.type('text/plain').status(200).send(challenge);
};
const receiveWebhook = async (req, res, next) => { try { const secret = process.env.WHATSAPP_APP_SECRET; const signature = req.get('x-hub-signature-256'); const raw = req.rawBody || Buffer.from(JSON.stringify(req.body)); if (!secret || !signature) return res.status(401).json({ success: false, message: 'Webhook signature missing or server secret not configured.' }); const expected = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`; if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return res.status(401).json({ success: false, message: 'Invalid webhook signature.' }); await whatsappService.processWebhookEvent(req.body); res.sendStatus(200); } catch (e) { next(e); } };
module.exports = { publicConnection, testConnection, getTemplates, saveTemplate, updateTemplate, getLogs, retryMessage, getAutomations, updateAutomation, getSummary, verifyWebhook, receiveWebhook };
