const membershipUpgradeService = require('../services/membershipUpgradeService');

const getUpgradeQuote = async (req, res, next) => {
  try {
    const data = await membershipUpgradeService.getUpgradeQuote({
      tenantId: req.user?.tenantId,
      membershipId: req.params.id,
      targetPlanId: req.body?.targetPlanId,
      upgradeType: req.body?.upgradeType || 'SCHEDULED',
      discountType: req.body?.discountType || 'NONE',
      discountValue: req.body?.discountValue || 0,
      user: req.user,
    });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const executeUpgrade = async (req, res, next) => {
  try {
    const idempotencyKey = req.headers['idempotency-key'] || req.body?.idempotencyKey || '';
    const data = await membershipUpgradeService.executeUpgrade({
      tenantId: req.user?.tenantId,
      membershipId: req.params.id,
      targetPlanId: req.body?.targetPlanId,
      upgradeType: req.body?.upgradeType || 'SCHEDULED',
      paymentMethod: req.body?.paymentMethod || 'CASH',
      paymentOption: req.body?.paymentOption || 'FULL',
      amountReceived: req.body?.amountReceived,
      referenceNumber: req.body?.referenceNumber || '',
      discountType: req.body?.discountType || 'NONE',
      discountValue: req.body?.discountValue || 0,
      reason: req.body?.reason || '',
      notes: req.body?.notes || '',
      allowScheduleAfterUpcoming: Boolean(req.body?.allowScheduleAfterUpcoming),
      idempotencyKey,
      user: req.user,
      reqMeta: { ipAddress: req.ip || '', userAgent: req.headers['user-agent'] || '' },
    });
    res.status(data.replayed ? 200 : 201).json({
      success: true,
      message: data.replayed
        ? 'Upgrade already processed.'
        : data.upgrade?.upgradeType === 'IMMEDIATE'
        ? 'Membership upgraded immediately.'
        : 'Membership upgrade scheduled successfully.',
      ...data,
    });
  } catch (err) {
    next(err);
  }
};

const cancelScheduledUpgrade = async (req, res, next) => {
  try {
    const data = await membershipUpgradeService.cancelScheduledUpgrade({
      tenantId: req.user?.tenantId,
      upgradeId: req.params.upgradeId,
      reason: req.body?.reason || '',
      user: req.user,
      reqMeta: { ipAddress: req.ip || '', userAgent: req.headers['user-agent'] || '' },
    });
    res.status(200).json({ success: true, message: 'Scheduled upgrade cancelled.', ...data });
  } catch (err) {
    next(err);
  }
};

const listUpgrades = async (req, res, next) => {
  try {
    const data = await membershipUpgradeService.getUpgradeReport(req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getUpgradeQuote,
  executeUpgrade,
  cancelScheduledUpgrade,
  listUpgrades,
};
