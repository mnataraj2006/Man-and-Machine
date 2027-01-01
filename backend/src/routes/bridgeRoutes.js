const express = require('express');
const router = express.Router();
const bridgeService = require('../services/bridgeService');
const biometricDeviceService = require('../services/biometricDeviceService');
const biometricSetupService = require('../services/biometricSetupService');
const BiometricDevice = require('../models/BiometricDevice');
const Branch = require('../models/Branch');
const Tenant = require('../models/Tenant');
const BridgeRegistration = require('../models/BridgeRegistration');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const { SUPPORTED_DEVICE_MODELS } = require('../services/biometricAdapters/deviceCatalog');
const entitlementService = require('../services/saasUsageEntitlementService');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const pairingLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'bridge-pair',
  message: 'Too many pairing attempts. Please wait 15 minutes and try again.',
});

const bridgeApiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  keyPrefix: 'bridge-api',
  message: 'Too many bridge API requests.',
});

async function requireBridgeAuth(req, res, next) {
  try {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = String(req.headers['x-adms-secret'] || bearer || '').trim();
    if (!token) {
      return res.status(401).json({ success: false, code: 'BRIDGE_UNAUTHORIZED', message: 'Bridge credential required.' });
    }

    const bridge = await bridgeService.resolveBridgeByCredential(token);
    if (!bridge?._id) {
      return res.status(401).json({ success: false, code: 'BRIDGE_REVOKED_OR_INVALID', message: 'Bridge credential is invalid or has been revoked.' });
    }

    const entitlements = await entitlementService.getTenantEntitlements(bridge.tenantId);
    if (!entitlements.isEntitled || !entitlements.features.includes('BIOMETRIC_INTEGRATION')) {
      return res.status(403).json({
        success: false,
        code: 'FEATURE_NOT_ENTITLED',
        message: 'Biometric Integration entitlement is not active for this gym.',
      });
    }

    req.bridge = bridge;
    req.bridgeTenantId = bridge.tenantId;
    req.bridgeBranchId = bridge.branchId;
    req.bridgeEntitlements = entitlements;
    return next();
  } catch (err) {
    return next(err);
  }
}

// Public pairing code redemption (strictly rate-limited, atomic single-use)
router.post('/pair', pairingLimiter, async (req, res, next) => {
  try {
    const result = await bridgeService.redeemPairingCode(req.body || {});
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// Latest approved GymOS Connect release manifest
router.get('/updates/latest', bridgeApiLimiter, (req, res) => {
  const release = bridgeService.getReleaseMetadata();
  const safe = { ...release };
  delete safe.installerPath;
  res.status(200).json({
    success: true,
    release: {
      ...safe,
      downloadUrl: release.installerAvailable ? '/api/biometric/gymos-connect/download' : null,
    },
  });
});

// All routes below require an active, non-revoked, entitled BridgeRegistration credential
router.use(bridgeApiLimiter, requireBridgeAuth);

const BRIDGE_DEVICE_SELECT =
  '_id deviceName serialNumber manufacturer model devicePurpose localIp lastKnownNetworkAddress status isActive isVerified bridgeId lastSeenAt lastDeviceHeartbeatAt lastEventAt lastSyncAt heartbeatTimeoutSeconds firmwareVersion onboarding';

function formatBridgeDeviceForResponse(d, nowMs = Date.now()) {
  const effectiveStatus = biometricDeviceService.computeEffectiveStatus(d, nowMs);
  const operationalStatus = biometricDeviceService.computeOperationalStatus(d, {}, nowMs);
  const lastHb = d.lastDeviceHeartbeatAt || d.lastSeenAt || null;
  const timeoutSeconds = Math.max(Number(d.heartbeatTimeoutSeconds) || 180, 300);
  return {
    ...d,
    status: effectiveStatus,
    effectiveStatus,
    operationalStatus,
    lastSeenAt: d.lastSeenAt || null,
    lastDeviceHeartbeatAt: lastHb,
    lastHeartbeatAt: lastHb,
    lastAttlogAt: d.lastEventAt || null,
    configuredIp: d.localIp || '',
    detectedIp: d.lastKnownNetworkAddress || '',
    heartbeatTimeoutSeconds: timeoutSeconds,
  };
}

router.post('/heartbeat', async (req, res, next) => {
  try {
    const body = req.body || {};
    if (Array.isArray(body.deviceStates) && body.deviceStates.length > 0) {
      await biometricDeviceService.syncBridgeDeviceHeartbeats({
        tenantId: req.bridgeTenantId,
        branchId: req.bridgeBranchId,
        assignedDeviceIds: req.bridge?.assignedDeviceIds || [],
        deviceStates: body.deviceStates,
      });
    }
    const updated = await bridgeService.recordRegisteredBridgeHeartbeat(req.bridge._id, body);
    await biometricDeviceService
      .recordBridgeHeartbeat({
        ...body,
        tenantId: req.bridgeTenantId,
        bridgeId: req.bridge?.bridgeId || 'default',
      })
      .catch(() => {});
    const nowMs = Date.now();
    const rawAssigned = await BiometricDevice.find({
      tenantId: req.bridgeTenantId,
      branchId: req.bridgeBranchId,
      isActive: true,
      isDeleted: { $ne: true },
      status: { $ne: 'DELETED' },
    })
      .select(BRIDGE_DEVICE_SELECT)
      .lean();
    const assignedDevices = rawAssigned.map((d) => formatBridgeDeviceForResponse(d, nowMs));

    res.status(200).json({
      success: true,
      bridge: {
        id: String(updated._id),
        bridgeId: updated.bridgeId,
        bridgeName: updated.bridgeName,
        status: updated.status,
        lastHeartbeatAt: updated.lastHeartbeatAt,
        lastSyncAt: updated.lastSyncAt,
      },
      entitlementActive: true,
      assignedDevices,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/diagnostics', async (req, res, next) => {
  try {
    const [tenant, branch, rawDevices] = await Promise.all([
      Tenant.findById(req.bridgeTenantId).select('name slug status').lean(),
      Branch.findById(req.bridgeBranchId).select('name code city isActive').lean(),
      BiometricDevice.find({
        tenantId: req.bridgeTenantId,
        branchId: req.bridgeBranchId,
        isDeleted: { $ne: true },
        status: { $ne: 'DELETED' },
      })
        .select(BRIDGE_DEVICE_SELECT)
        .lean(),
    ]);
    const nowMs = Date.now();
    const devices = rawDevices.map((d) => formatBridgeDeviceForResponse(d, nowMs));

    res.status(200).json({
      success: true,
      cloudAvailable: true,
      authenticated: true,
      entitlementActive: true,
      bridge: {
        id: String(req.bridge._id),
        bridgeId: req.bridge.bridgeId,
        bridgeName: req.bridge.bridgeName,
        status: req.bridge.status,
        lastHeartbeatAt: req.bridge.lastHeartbeatAt,
        lastSyncAt: req.bridge.lastSyncAt,
        softwareVersion: req.bridge.softwareVersion,
      },
      tenant: tenant ? { id: String(tenant._id), name: tenant.name, slug: tenant.slug, status: tenant.status } : null,
      branch: branch ? { id: String(branch._id), name: branch.name, code: branch.code, city: branch.city } : null,
      devices,
      supportedModels: SUPPORTED_DEVICE_MODELS,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/devices', async (req, res, next) => {
  try {
    const [rawDevices, pendingDevices] = await Promise.all([
      BiometricDevice.find({
        tenantId: req.bridgeTenantId,
        branchId: req.bridgeBranchId,
        isDeleted: { $ne: true },
        status: { $ne: 'DELETED' },
      })
        .select(BRIDGE_DEVICE_SELECT)
        .sort({ createdAt: -1 })
        .lean(),
      biometricSetupService.listPendingDevices({
        tenantId: req.bridgeTenantId,
        branchId: req.bridgeBranchId,
        bridgeId: req.bridge._id,
      }),
    ]);
    const nowMs = Date.now();
    const devices = rawDevices.map((d) => formatBridgeDeviceForResponse(d, nowMs));

    res.status(200).json({
      success: true,
      devices,
      pendingDevices,
      supportedModels: SUPPORTED_DEVICE_MODELS,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/pending-devices', async (req, res, next) => {
  try {
    const result = await biometricSetupService.recordPendingDeviceObservation({
      bridge: req.bridge,
      payload: req.body || {},
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/devices', async (req, res, next) => {
  try {
    const body = req.body || {};
    const serialNumber = String(body.serialNumber || '').trim().toUpperCase();
    const deviceName = String(body.deviceName || '').trim();
    if (!serialNumber || !/^[A-Z0-9_-]{3,40}$/.test(serialNumber)) {
      return res.status(400).json({ success: false, message: 'Valid device serialNumber is required (3-40 alphanumeric characters).' });
    }
    if (!deviceName) {
      return res.status(400).json({ success: false, message: 'Device name is required.' });
    }

    const existing = await BiometricDevice.findOne({ serialNumber, isDeleted: { $ne: true }, status: { $ne: 'DELETED' } }).lean();
    if (existing) {
      if (String(existing.tenantId) !== String(req.bridgeTenantId)) {
        return res.status(409).json({ success: false, message: 'This device serial number is already registered to another gym.' });
      }
      await BridgeRegistration.updateOne(
        { _id: req.bridge._id },
        { $addToSet: { assignedDeviceIds: existing._id } }
      );
      return res.status(200).json({ success: true, device: existing, alreadyRegistered: true });
    }

    const devicePurpose = ['CHECK_IN', 'CHECK_OUT'].includes(String(body.devicePurpose || '').toUpperCase())
      ? String(body.devicePurpose).toUpperCase()
      : 'CHECK_IN';

    const conflictingPurpose = await BiometricDevice.exists({
      tenantId: req.bridgeTenantId,
      branchId: req.bridgeBranchId,
      devicePurpose,
      isActive: true,
      isDeleted: { $ne: true },
      status: { $nin: ['REPLACED', 'DELETED'] },
    });
    if (conflictingPurpose) {
      return res.status(409).json({
        success: false,
        message: `An active ${devicePurpose} device is already registered for this branch.`,
      });
    }

    const latestDevice = await BiometricDevice.findOne({ branchId: req.bridgeBranchId, isDeleted: { $ne: true } }).sort({ deviceId: -1 }).select('deviceId').lean();
    const nextDeviceId = (latestDevice?.deviceId || 0) + 1;

    const bioRes = await entitlementService.assertWithinPlanLimit(req.bridgeTenantId, 'biometricDevices', { increment: true });
    const bioReservationId = bioRes?.reservationId || null;
    let device;
    try {
      device = await BiometricDevice.create({
        deviceId: nextDeviceId,
        tenantId: req.bridgeTenantId,
        branchId: req.bridgeBranchId,
        bridgeId: req.bridge._id,
        registrationSource: 'BRIDGE_CONNECT',
        deviceName,
        serialNumber,
        manufacturer: String(body.manufacturer || '').trim(),
        model: String(body.model || '').trim(),
        devicePurpose,
        localIp: String(body.localIp || '').trim(),
        communicationProtocol: 'ADMS',
        isActive: true,
        status: 'OFFLINE',
      });
      if (bioReservationId) await entitlementService.commitReservation(bioReservationId, req.bridgeTenantId, 'bridgeRegisterDevice');
    } catch (createErr) {
      if (bioReservationId) await entitlementService.releaseReservedSlot(req.bridgeTenantId, 'biometricDevices', 1, { reservationId: bioReservationId }).catch(() => {});
      throw createErr;
    }

    await BridgeRegistration.updateOne(
      { _id: req.bridge._id },
      {
        $addToSet: { assignedDeviceIds: device._id },
        $push: {
          auditLogs: {
            action: 'DEVICE_REGISTERED_VIA_CONNECT',
            note: `Registered ${device.deviceName} (${device.serialNumber}, ${devicePurpose}).`,
          },
        },
      }
    );

    res.status(201).json({ success: true, device });
  } catch (err) {
    next(err);
  }
});

router.post('/migration/complete', async (req, res, next) => {
  try {
    const result = await bridgeService.completeBridgeReplacement(req.bridge, {
      revokeOldBridge: req.body?.revokeOldBridge !== false,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// Read-only existing biometric user discovery for Migration Center (via GymOS Connect)
router.post('/devices/:deviceId/discover-users', async (req, res, next) => {
  try {
    const migrationDeviceDiscoveryService = require('../services/migrationDeviceDiscoveryService');
    const result = await migrationDeviceDiscoveryService.requestReadOnlyDeviceUserDiscovery({
      deviceId: req.params.deviceId,
      tenantId: req.bridgeTenantId,
      adminUser: null,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.get('/devices/:deviceId/discovered-users', async (req, res, next) => {
  try {
    const migrationDeviceDiscoveryService = require('../services/migrationDeviceDiscoveryService');
    const result = await migrationDeviceDiscoveryService.getDiscoveredUsersForDevice({
      deviceId: req.params.deviceId,
      tenantId: req.bridgeTenantId,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.get('/migration/sessions', async (req, res, next) => {
  try {
    const MigrationSession = require('../models/MigrationSession');
    const { computeSessionBiometricSyncSummary } = require('../services/migrationExecutionService');
    const executedStatuses = new Set(['RUNNING', 'PARTIALLY_COMPLETED', 'COMPLETED', 'FAILED', 'APPROVED']);
    const rawSessions = await MigrationSession.find({
      tenantId: req.bridgeTenantId,
      status: {
        $in: [
          'RUNNING',
          'PARTIALLY_COMPLETED',
          'COMPLETED',
          'FAILED',
          'APPROVED',
          'READY',
          'REVIEW_REQUIRED',
          'MAPPING',
          'DISCOVERING',
          'UPLOADING',
          'DRAFT',
        ],
      },
    })
      .select('_id name category scenario status biometricSyncSummary executionSummary createdAt updatedAt')
      .sort({ updatedAt: -1, createdAt: -1 })
      .limit(20)
      .lean();

    // Prioritize executed/synchronizing sessions over draft mapping sessions
    const prioritized = [
      ...rawSessions.filter((s) => executedStatuses.has(s.status)),
      ...rawSessions.filter((s) => !executedStatuses.has(s.status)),
    ].slice(0, 20);

    const sessions = await Promise.all(
      prioritized.map(async (s) => {
        if (!executedStatuses.has(s.status)) {
          return s;
        }
        try {
          const liveSummary = await computeSessionBiometricSyncSummary({
            sessionId: s._id,
            tenantId: req.bridgeTenantId,
          });
          return { ...s, biometricSyncSummary: liveSummary };
        } catch {
          return s;
        }
      })
    );

    res.status(200).json({ success: true, sessions });
  } catch (err) {
    next(err);
  }
});

router.post('/migration/sessions/:sessionId/device-users', async (req, res, next) => {
  try {
    const migrationDeviceDiscoveryService = require('../services/migrationDeviceDiscoveryService');
    const result = await migrationDeviceDiscoveryService.importDiscoveredDeviceUsersToSession({
      sessionId: req.params.sessionId,
      tenantId: req.bridgeTenantId,
      deviceId: req.body?.deviceId,
      users: req.body?.users || null,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/disconnect', async (req, res, next) => {
  try {
    await BridgeRegistration.updateOne(
      { _id: req.bridge._id },
      {
        $set: { status: 'REVOKED', revokedAt: new Date() },
        $push: {
          auditLogs: {
            action: 'BRIDGE_SELF_DISCONNECTED',
            note: 'Bridge disconnected from GymOS Connect desktop utility.',
          },
        },
      }
    );
    await PlatformAuditLog.create({
      actorRole: 'BRIDGE_SELF',
      action: 'BRIDGE_SELF_DISCONNECTED',
      targetEntity: 'BridgeRegistration',
      targetId: String(req.bridge._id),
      tenantId: req.bridgeTenantId,
      reason: 'Bridge disconnected locally via GymOS Connect',
    }).catch(() => {});
    res.status(200).json({ success: true, message: 'Bridge disconnected and credential revoked.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
