const bridgeService = require('../services/bridgeService');

const listBridges = async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId;
    const branchId = req.user?.branchId?._id || req.user?.branchId || req.query.branchId || null;
    const bridges = await bridgeService.listBridges(tenantId, branchId);
    res.status(200).json({ success: true, bridges });
  } catch (err) {
    next(err);
  }
};

const registerBridge = async (req, res, next) => {
  try {
    const result = await bridgeService.registerBridge(req.body || {}, req.user);
    res.status(201).json({
      success: true,
      message: 'ADMS Bridge registered. Copy the one-time bridge credential now; it will not be shown again.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const rotateCredential = async (req, res, next) => {
  try {
    const result = await bridgeService.rotateBridgeCredential(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Bridge credential rotated. Update your local bridge .env with the new credential.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const revokeBridge = async (req, res, next) => {
  try {
    const bridge = await bridgeService.revokeBridge(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Bridge registration revoked.',
      bridge,
    });
  } catch (err) {
    next(err);
  }
};

const reassignBridge = async (req, res, next) => {
  try {
    const bridge = await bridgeService.reassignBridgeDevices(req.params.id, req.body || {}, req.user);
    res.status(200).json({
      success: true,
      message: 'Bridge devices updated.',
      bridge,
    });
  } catch (err) {
    next(err);
  }
};

const getInstallerBundle = async (req, res, next) => {
  try {
    const backendUrl =
      req.query.backendUrl ||
      `${req.protocol}://${req.get('host')}`;
    const bundle = await bridgeService.generateBridgeInstallerBundle(req.params.id, req.user, backendUrl);
    res.status(200).json({ success: true, ...bundle });
  } catch (err) {
    next(err);
  }
};

const getPlatformFleet = async (req, res, next) => {
  try {
    const fleet = await bridgeService.getPlatformFleetOverview();
    res.status(200).json({ success: true, ...fleet });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  listBridges,
  registerBridge,
  rotateCredential,
  revokeBridge,
  reassignBridge,
  getInstallerBundle,
  getPlatformFleet,
};
