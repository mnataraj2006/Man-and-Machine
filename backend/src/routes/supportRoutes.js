const express = require('express');
const router = express.Router();
const supportTicketService = require('../services/supportTicketService');
const { protect, authorize } = require('../middleware/authMiddleware');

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
