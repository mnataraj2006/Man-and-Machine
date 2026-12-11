const bridgeService = require('../services/bridgeService');

const listBridges = async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId;
    const branchId = req.user?.branchId?._id || req.user?.branchId || req.query.branchId || null;
    const bridges = await bridgeService.listBridges(tenantId, branchId);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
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
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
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
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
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
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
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
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.status(200).json({ success: true, ...bundle });
  } catch (err) {
    next(err);
  }
};

const getPlatformFleet = async (req, res, next) => {
  try {
    const fleet = await bridgeService.getPlatformFleetOverview(req.query || {});
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.status(200).json({ success: true, ...fleet });
  } catch (err) {
    next(err);
  }
};

const createPairingCode = async (req, res, next) => {
  try {
    const result = await bridgeService.createPairingCode(req.body || {}, req.user);
    res.status(201).json({
      success: true,
      message: 'Pairing code generated. It expires in 10 minutes and can only be used once.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const listPairingCodes = async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId;
    const branchId = req.user?.branchId?._id || req.user?.branchId || req.query.branchId || null;
    const pairingCodes = await bridgeService.listPairingCodes(tenantId, branchId);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.status(200).json({ success: true, pairingCodes });
  } catch (err) {
    next(err);
  }
};

const cancelPairingCode = async (req, res, next) => {
  try {
    const pairingRecord = await bridgeService.cancelPairingCode(req.params.id, req.user);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.status(200).json({ success: true, message: 'Pairing code cancelled.', pairingRecord });
  } catch (err) {
    next(err);
  }
};

const startReplaceBridge = async (req, res, next) => {
  try {
    const result = await bridgeService.createPairingCode(
      { replaceBridgeId: req.params.id, label: req.body?.label || 'Replacement PC' },
      req.user
    );
    res.status(201).json({
      success: true,
      message: 'Replacement pairing code generated. Enter this code on the new computer.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const getGymOsConnectRelease = async (req, res, next) => {
  try {
    const release = bridgeService.getReleaseMetadata();
    const publicRelease = { ...release };
    delete publicRelease.installerPath;
    delete publicRelease.manualPdfPath;
    delete publicRelease.quickStartPdfPath;
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.status(200).json({
      success: true,
      release: {
        ...publicRelease,
        downloadUrl: release.externalDownloadUrl || (release.installerAvailable ? '/api/biometric/gymos-connect/download' : null),
        manualUrl: release.manualAvailable ? '/api/biometric/gymos-connect/manual' : null,
        quickStartUrl: release.quickStartAvailable ? '/api/biometric/gymos-connect/quick-start' : null,
      },
    });
  } catch (err) {
    next(err);
  }
};

const downloadGymOsConnectInstaller = async (req, res, next) => {
  try {
    const release = bridgeService.getReleaseMetadata();
    if (release.installerPath) {
      return res.download(release.installerPath, release.installerFileName);
    }
    if (release.externalDownloadUrl) {
      return res.redirect(302, release.externalDownloadUrl);
    }
    return res.status(404).json({
      success: false,
      code: 'INSTALLER_NOT_BUILT',
      message: 'GymOS-Connect-Setup.exe is not hosted on this server yet.',
    });
  } catch (err) {
    next(err);
  }
};

const downloadGymOsConnectManual = async (req, res, next) => {
  try {
    const release = bridgeService.getReleaseMetadata();
    if (!release.manualPdfPath) {
      return res.status(404).json({ success: false, message: 'User manual PDF is not available.' });
    }
    return res.download(release.manualPdfPath, 'GymOS-Connect-User-Manual.pdf');
  } catch (err) {
    next(err);
  }
};

const downloadGymOsConnectQuickStart = async (req, res, next) => {
  try {
    const release = bridgeService.getReleaseMetadata();
    if (!release.quickStartPdfPath) {
      return res.status(404).json({ success: false, message: 'Quick Start PDF is not available.' });
    }
    return res.download(release.quickStartPdfPath, 'GymOS-Connect-Quick-Start.pdf');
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
  createPairingCode,
  listPairingCodes,
  cancelPairingCode,
  startReplaceBridge,
  getGymOsConnectRelease,
  downloadGymOsConnectInstaller,
  downloadGymOsConnectManual,
  downloadGymOsConnectQuickStart,
};
