const express = require('express');
const router = express.Router();
const supportTicketService = require('../services/supportTicketService');
const { protect, authorize } = require('../middleware/authMiddleware');

const PORTAL_SUPPORT_ROLES = ['GYM_OWNER', 'GYM_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT'];

router.get('/contact-info', protect, authorize(...PORTAL_SUPPORT_ROLES), async (req, res, next) => {
  try {
    const PlatformSettings = require('../models/PlatformSettings');
    const Tenant = require('../models/Tenant');
    const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId;
    const [settings, tenant] = await Promise.all([
      PlatformSettings.getSettings(),
      tenantId ? Tenant.findById(tenantId).select('name').lean() : null,
    ]);
    const sc = settings?.supportConfig || {};
    const phone = String(settings?.supportPhone || '').trim();
    const whatsappNumber = String(sc.whatsappNumber || '').trim();
    const email = String(settings?.supportEmail || '').trim();

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      gymName: tenant?.name || '',
      support: {
        brandName: 'GymOS',
        phoneEnabled: Boolean(sc.phoneEnabled && phone),
        phone,
        whatsappEnabled: Boolean(sc.whatsappEnabled && whatsappNumber),
        whatsappNumber,
        emailEnabled: Boolean(sc.emailEnabled && email),
        email,
        businessDays: sc.businessDays || '',
        openingHour: sc.openingHour || '',
        closingHour: sc.closingHour || '',
        timezone: sc.timezone || 'Asia/Kolkata',
        availabilityMessage: sc.availabilityMessage || '',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.use(protect, authorize('GYM_OWNER', 'GYM_ADMIN', 'ADMIN'));

router.get('/tickets', async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId;
    const tickets = await supportTicketService.listTenantTickets(tenantId, req.query);
    res.status(200).json({ success: true, tickets });
  } catch (err) {
    next(err);
  }
});

router.post('/tickets', async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId;
    const ticket = await supportTicketService.createTicket(tenantId, req.user, req.body || {});
    res.status(201).json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
});

router.get('/tickets/:id', async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId;
    const ticket = await supportTicketService.getTenantTicketById(tenantId, req.params.id);
    res.status(200).json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
});

router.post('/tickets/:id/reply', async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId;
    const ticket = await supportTicketService.replyAsTenant(tenantId, req.params.id, req.user, req.body?.body);
    res.status(200).json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
