const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const biometricDeviceService = require('../services/biometricDeviceService');
const bridgeService = require('../services/bridgeService');
const Tenant = require('../models/Tenant');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

// ADMS devices send text/plain tab-separated payloads (strict 256KB limit)
router.use(express.text({ type: '*/*', limit: '256kb' }));

const extractRawAdmsBody = (req) => {
  if (typeof req.body === 'string') return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  if (req.body && typeof req.body === 'object') {
    const entries = Object.entries(req.body);
    if (entries.length === 0) return '';
    return entries.map(([k, v]) => (v === undefined || v === null || v === '' ? k : `${k}=${v}`)).join('&');
  }
  return '';
};

// Rate limit ADMS endpoints to prevent flood/abuse while allowing continuous heartbeats and batch bursts
router.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 10000 : 3000,
    keyPrefix: 'adms',
    message: 'Too many ADMS requests.',
  })
);

const timingSafeMatches = (provided, expected) => {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

/**
 * Optional IP allowlist & shared secret validation for ADMS receiver.
 * In production, ADMS_SHARED_SECRET is mandatory so unauthenticated internet
 * requests cannot spoof device punches. In local development (NODE_ENV !== 'production'),
 * unconfigured ADMS_SHARED_SECRET is allowed unless ADMS_REQUIRE_SECRET=true.
 */
const verifyAdmsAuth = async (req, res, next) => {
  const allowedIps = (process.env.ADMS_ALLOWED_IPS || '')
    .split(',')
    .map((ip) => ip.trim())
    .filter(Boolean);

  if (allowedIps.length > 0) {
    const rawReqIp = req.ip || req.socket?.remoteAddress || '';
    const reqIp = rawReqIp.startsWith('::ffff:') ? rawReqIp.slice(7) : rawReqIp;
    const normalizedAllowed = allowedIps.map((ip) => (ip.startsWith('::ffff:') ? ip.slice(7) : ip));
    if (!normalizedAllowed.includes(reqIp)) {
      return res.status(403).type('text/plain').send('ERROR: Forbidden source IP');
    }
  }

  req.admsTenantId = null;
  req.admsBridge = null;
  const secret = String(process.env.ADMS_SHARED_SECRET || '').trim();
  const isProd = process.env.NODE_ENV === 'production';
  const requireSecretInDev = process.env.ADMS_REQUIRE_SECRET === 'true';
  const provided = String(req.headers['x-adms-secret'] || '').trim();

  if (provided) {
    if (secret && timingSafeMatches(provided, secret)) {
      return next();
    }
    // Check registered ADMS Bridge credential
    const bridge = await bridgeService.resolveBridgeByCredential(provided);
    if (bridge?._id) {
      req.admsTenantId = bridge.tenantId;
      req.admsBridge = bridge;
      return next();
    }
    // Check tenant-scoped bridge key using timing-safe comparison
    const candidateTenants = await Tenant.find({ status: 'ACTIVE', 'config.admsBridgeKey': { $exists: true, $ne: '' } })
      .select('_id config.admsBridgeKey')
      .lean();
    const matchedTenant = candidateTenants.find(
      (t) => t.config?.admsBridgeKey && timingSafeMatches(provided, String(t.config.admsBridgeKey))
    );
    if (matchedTenant?._id) {
      req.admsTenantId = matchedTenant._id;
      return next();
    }
    return res.status(401).type('text/plain').send('ERROR: Unauthorized');
  }

  if (!secret) {
    if (isProd || requireSecretInDev) {
      return res.status(503).type('text/plain').send('ERROR: ADMS authentication not configured');
    }
    return next();
  }

  return res.status(401).type('text/plain').send('ERROR: Unauthorized');
};

const requireDeviceSn = (req, res, next) => {
  const sn = String(req.query.SN || req.query.sn || '').trim();
  if (!sn || !/^[A-Za-z0-9_-]{3,40}$/.test(sn)) {
    return res.status(400).type('text/plain').send('ERROR: Invalid or missing device SN');
  }
  return next();
};

const extractDeviceNetworkAddress = (req) => {
  const raw = String(req.headers['x-device-ip'] || '').trim();
  if (!raw || raw.length > 64) return '';
  if (!/^[0-9a-fA-F:.]+$/.test(raw)) return '';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
};

const isBridgeAuthorizedForDevice = (req, device) => {
  if (!device) return false;
  if (req.admsTenantId && String(device.tenantId || '') !== String(req.admsTenantId)) {
    return false;
  }
  if (req.admsBridge) {
    const assigned = Array.isArray(req.admsBridge.assignedDeviceIds) ? req.admsBridge.assignedDeviceIds : [];
    if (assigned.length === 0) {
      // Fail closed when bridge has no assigned devices (must match bridge branchId if present, else deny)
      if (!req.admsBridge.branchId || String(device.branchId || '') !== String(req.admsBridge.branchId)) {
        return false;
      }
    } else {
      const allowedSet = new Set(assigned.map((id) => String(id)));
      if (!allowedSet.has(String(device._id))) {
        return false;
      }
    }
  }
  return true;
};

const { runWithSystemTenantContext } = require('../utils/tenantContext');
const entitlementService = require('../services/saasUsageEntitlementService');

const assertDeviceTenantBiometricEntitled = async (device) => {
  if (!device?.tenantId) return { ok: true };
  const ent = await entitlementService.getTenantEntitlements(device.tenantId);
  if (!ent.isEntitled) {
    return { ok: false, message: `ERROR: Subscription ${ent.status}` };
  }
  if (!ent.isLegacyUnassigned && !ent.features.includes('BIOMETRIC_INTEGRATION')) {
    return { ok: false, message: 'ERROR: BIOMETRIC_INTEGRATION not enabled' };
  }
  return { ok: true };
};

const runInDeviceTenantContext = (device, reason, fn) => {
  if (device?.tenantId) {
    return runWithSystemTenantContext(device.tenantId, reason, fn);
  }
  return fn();
};

router.use(verifyAdmsAuth);

/**
 * GET /iclock/devices/allowed
 * Returns active registered biometric device serials for the local ADMS bridge cache.
 */
router.get('/devices/allowed', async (req, res) => {
  try {
    if (req.headers['x-forwarded-by'] === 'ManAndMachine-ADMS-Bridge') {
      if (req.admsBridge?._id) {
        await bridgeService.recordRegisteredBridgeHeartbeat(req.admsBridge._id, {}).catch(() => {});
      }
      await biometricDeviceService.recordBridgeHeartbeat({
        tenantId: req.admsTenantId || null,
        bridgeId: req.admsBridge?.bridgeId || 'default',
      }).catch(() => {});
    }
    let devices = await biometricDeviceService.getAuthorizedAdmsDevices(req.admsTenantId || null);
    if (req.admsBridge && Array.isArray(req.admsBridge.assignedDeviceIds) && req.admsBridge.assignedDeviceIds.length > 0) {
      // Filter to only devices explicitly assigned to this bridge
      const BiometricDevice = require('../models/BiometricDevice');
      const assignedDocs = await BiometricDevice.find({
        _id: { $in: req.admsBridge.assignedDeviceIds },
        tenantId: req.admsBridge.tenantId,
        isActive: true,
        isDeleted: { $ne: true },
        status: { $ne: 'DELETED' },
      })
        .select('serialNumber')
        .lean();
      const allowedSerials = new Set(assignedDocs.map((d) => String(d.serialNumber || '').toUpperCase()));
      devices = devices.filter((d) => allowedSerials.has(d.serialNumber));
    }
    return res.status(200).json({
      success: true,
      serials: devices.map((d) => d.serialNumber),
      devices,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('ADMS GET /iclock/devices/allowed error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load authorized devices' });
  }
});

/**
 * POST /iclock/bridge/heartbeat
 * Bridge-level heartbeat (tracks BRIDGE_CONNECTED independently of physical device status).
 */
router.post('/bridge/heartbeat', async (req, res) => {
  try {
    let payload = {};
    if (typeof req.body === 'string' && req.body.trim()) {
      try {
        payload = JSON.parse(req.body);
      } catch {
        payload = {};
      }
    } else if (req.body && typeof req.body === 'object') {
      payload = req.body;
    }

    if (req.admsBridge?._id) {
      await bridgeService.recordRegisteredBridgeHeartbeat(req.admsBridge._id, payload).catch(() => {});
    }
    const state = await biometricDeviceService.recordBridgeHeartbeat({
      ...payload,
      tenantId: req.admsTenantId || null,
      bridgeId: req.admsBridge?.bridgeId || payload.bridgeId || 'default',
    });
    return res.status(200).json({
      success: true,
      bridgeStatus: 'BRIDGE_CONNECTED',
      lastBridgeHeartbeatAt: state?.lastBridgeHeartbeatAt || new Date().toISOString(),
    });
  } catch (err) {
    console.error('ADMS POST /iclock/bridge/heartbeat error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to record bridge heartbeat' });
  }
});

router.use(requireDeviceSn);

/**
 * GET /iclock/cdata?SN=TDDB250600919&options=all
 * eSSL / ZKTeco ADMS initial handshake
 */
router.get(['/cdata', '/cdata.aspx'], async (req, res) => {
  try {
    const sn = req.query.SN || req.query.sn;
    const networkAddress = extractDeviceNetworkAddress(req);
    const requestPath = `${req.method} ${req.path}`;
    const preCheck = await biometricDeviceService.findActiveDeviceBySN(sn);
    if (!preCheck) {
      await biometricDeviceService.recordUnregisteredAdmsAttempt({
        tenantId: req.admsTenantId || null,
        serialNumber: sn,
        networkAddress,
        requestPath,
      }).catch(() => {});
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (!isBridgeAuthorizedForDevice(req, preCheck)) {
      return res.status(403).type('text/plain').send('ERROR: Device belongs to another tenant or bridge');
    }
    const device = await biometricDeviceService.handleAdmsHeartbeat(sn, {
      firmwareVersion: req.query.pushver || '',
      networkAddress,
      requestPath,
    });

    if (!device) {
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (!device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED') {
      return res.status(403).type('text/plain').send('ERROR: Device disabled');
    }

    let admsTzMinutes = 330;
    try {
      const Branch = require('../models/Branch');
      const { resolveTimezone, getTzOffsetMinutes } = require('../services/membershipValidityService');
      const branchDoc = device.branchId ? await Branch.findById(device.branchId).select('timezone').lean() : null;
      const tz = resolveTimezone(branchDoc, { defaults: { timezone: device.deviceTimezone || 'Asia/Kolkata' } });
      admsTzMinutes = getTzOffsetMinutes(new Date(), tz);
    } catch {
      admsTzMinutes = 330;
    }

    const reply = [
      `GET OPTION FROM: ${device.serialNumber}`,
      'ATTLOGStamp=None',
      'OPERLOGStamp=None',
      'ATTPHOTOStamp=None',
      'ErrorDelay=30',
      'Delay=10',
      'TransTimes=00:00;14:05',
      'TransInterval=1',
      'TransFlag=TransData AttLog\tOpLog\tAttPhoto\tEnrollUser\tChgUser\tEnrollFP\tChgFP\tFACE',
      'Realtime=1',
      'Encrypt=None',
      `TimeZone=${admsTzMinutes}`,
    ].join('\n');

    return res.status(200).type('text/plain').send(reply);
  } catch (err) {
    console.error('ADMS GET /iclock/cdata error:', err.message);
    return res.status(500).type('text/plain').send('ERROR');
  }
});

/**
 * POST /iclock/cdata?SN=TDDB250600919&table=ATTLOG
 * Receives attendance punches (ATTLOG) and user/template updates (OPERLOG)
 */
const isStrictAttlogPayload = (bodyText) => {
  const lines = String(bodyText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return false;
  return lines.every((line) => {
    const parts = line.split('\t');
    if (parts.length < 2) return false;
    const pin = parts[0].trim();
    const ts = parts[1].trim();
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(pin)) return false;
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.test(ts)) {
      return false;
    }
    const parsed = new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}+05:30`);
    return !Number.isNaN(parsed.getTime());
  });
};

router.post(['/cdata', '/cdata.aspx'], async (req, res) => {
  try {
    const sn = req.query.SN || req.query.sn;
    const cleanSn = String(sn || '').trim().toUpperCase();
    const explicitTable = String(req.query.table || '').trim().toUpperCase();
    const bodyText = extractRawAdmsBody(req);
    const table = explicitTable || (isStrictAttlogPayload(bodyText) ? 'ATTLOG' : '');

    const networkAddress = extractDeviceNetworkAddress(req);
    const requestPath = `${req.method} ${req.path}${table ? `?table=${table}` : ''}`;
    const isQueuedReplay = req.headers['x-adms-queued'] === 'true';

    if (table === 'ATTLOG') {
      const targetDev = await biometricDeviceService.findActiveDeviceBySN(sn);
      if (targetDev && !isBridgeAuthorizedForDevice(req, targetDev)) {
        return res.status(403).type('text/plain').send('ERROR: Device belongs to another tenant or bridge');
      }
      if (targetDev) {
        const bioEnt = await assertDeviceTenantBiometricEntitled(targetDev);
        if (!bioEnt.ok) return res.status(403).type('text/plain').send(bioEnt.message);
      }
      const result = await runInDeviceTenantContext(targetDev, 'adms-attlog', () =>
        biometricDeviceService.handleAdmsAttLog(sn, bodyText, {
          networkAddress,
          requestPath,
          isQueuedReplay,
        })
      );
      if (!result.found) {
        if (isQueuedReplay) {
          const deletedDev = await biometricDeviceService.findMostRecentDeletedDeviceBySN(sn, req.admsTenantId || null);
          const deletedDevAuthorized =
            deletedDev &&
            (!req.admsTenantId || String(deletedDev.tenantId || '') === String(req.admsTenantId)) &&
            (!req.admsBridge?.branchId || String(deletedDev.branchId || '') === String(req.admsBridge.branchId));
          if (deletedDevAuthorized) {
            const bioEnt = await assertDeviceTenantBiometricEntitled(deletedDev);
            if (!bioEnt.ok) return res.status(403).type('text/plain').send(bioEnt.message);
            const reconciled = await runInDeviceTenantContext(deletedDev, 'adms-attlog-replay', () =>
              biometricDeviceService.reconcileOfflineAttlogForDeletedDevice(
                deletedDev,
                bodyText,
                { networkAddress, requestPath }
              )
            );
            return res.status(200).type('text/plain').send(`OK: ${reconciled.processed + reconciled.duplicates}`);
          }
        }
        await biometricDeviceService.recordUnregisteredAdmsAttempt({ tenantId: req.admsTenantId || null, serialNumber: sn, networkAddress, requestPath }).catch(() => {});
        return res.status(404).type('text/plain').send('ERROR: Device not registered');
      }
      if (result.disabled) return res.status(403).type('text/plain').send('ERROR: Device disabled');
      if (result.malformed) return res.status(400).type('text/plain').send('ERROR: Malformed ATTLOG payload');
      if (process.env.ADMS_DEBUG_LOGS === 'true') {
        console.info(
          `[ADMS] SN=${cleanSn} table=${table} explicit=${Boolean(explicitTable)} processed=${result.processed} rejected=${result.rejected || 0} duplicates=${result.duplicates}`
        );
      }
      return res.status(200).type('text/plain').send(`OK: ${result.processed + result.duplicates}`);
    }

    if (['OPERLOG', 'BIODATA', 'USERINFO', 'USER', 'FP', 'FACE'].includes(table)) {
      const targetDev = await biometricDeviceService.findActiveDeviceBySN(sn);
      if (targetDev && !isBridgeAuthorizedForDevice(req, targetDev)) {
        return res.status(403).type('text/plain').send('ERROR: Device belongs to another tenant or bridge');
      }
      if (targetDev) {
        const bioEnt = await assertDeviceTenantBiometricEntitled(targetDev);
        if (!bioEnt.ok) return res.status(403).type('text/plain').send(bioEnt.message);
      }
      const device = await runInDeviceTenantContext(targetDev, 'adms-operlog', () =>
        biometricDeviceService.handleAdmsOperLog(sn, bodyText, {
          networkAddress,
          requestPath,
          isQueuedReplay,
        })
      );
      if (!device) {
        await biometricDeviceService.recordUnregisteredAdmsAttempt({ tenantId: req.admsTenantId || null, serialNumber: sn, networkAddress, requestPath }).catch(() => {});
        return res.status(404).type('text/plain').send('ERROR: Device not registered');
      }
      if (process.env.ADMS_DEBUG_LOGS === 'true') {
        console.info(`[ADMS] SN=${cleanSn} table=OPERLOG processed=0 rejected=0 duplicates=0`);
      }
      return res.status(200).type('text/plain').send('OK: 1');
    }

    const targetDev = await biometricDeviceService.findActiveDeviceBySN(sn);
    if (!targetDev) {
      await biometricDeviceService.recordUnregisteredAdmsAttempt({ tenantId: req.admsTenantId || null, serialNumber: sn, networkAddress, requestPath }).catch(() => {});
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (!isBridgeAuthorizedForDevice(req, targetDev)) {
      return res.status(403).type('text/plain').send('ERROR: Device belongs to another tenant or bridge');
    }

    const hbDevice = await biometricDeviceService.handleAdmsHeartbeat(sn, { networkAddress, requestPath });
    if (!hbDevice) {
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (process.env.ADMS_DEBUG_LOGS === 'true') {
      console.info(`[ADMS] SN=${cleanSn} table=${explicitTable || 'NONE'} processed=0 rejected=0 duplicates=0`);
    }
    return res.status(200).type('text/plain').send('OK');
  } catch (err) {
    console.error('ADMS POST /iclock/cdata error:', err.message);
    return res.status(500).type('text/plain').send('ERROR');
  }
});

/**
 * GET /iclock/getrequest?SN=TDDB250600919
 * Periodic ADMS heartbeat & command poll
 */
router.get(['/getrequest', '/getrequest.aspx'], async (req, res) => {
  try {
    const sn = req.query.SN || req.query.sn;
    const networkAddress = extractDeviceNetworkAddress(req);
    const requestPath = `${req.method} ${req.path}`;
    const preCheck = await biometricDeviceService.findActiveDeviceBySN(sn);
    if (!preCheck) {
      await biometricDeviceService.recordUnregisteredAdmsAttempt({ tenantId: req.admsTenantId || null, serialNumber: sn, networkAddress, requestPath }).catch(() => {});
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (!isBridgeAuthorizedForDevice(req, preCheck)) {
      return res.status(403).type('text/plain').send('ERROR: Device belongs to another tenant or bridge');
    }
    const bioEntPoll = await assertDeviceTenantBiometricEntitled(preCheck);
    if (!bioEntPoll.ok) return res.status(403).type('text/plain').send(bioEntPoll.message);
    const { device, commandLines } = await runInDeviceTenantContext(preCheck, 'adms-getrequest', async () => {
      const d = await biometricDeviceService.handleAdmsHeartbeat(sn, {
        networkAddress,
        requestPath,
      });
      if (!d || !d.isActive || d.status === 'DISABLED' || d.status === 'REPLACED') {
        return { device: d, commandLines: [] };
      }
      const resCmd = await biometricDeviceService.dispatchPendingCommandsForDevice(d);
      return { device: d, commandLines: resCmd.commandLines || [] };
    });
    if (!device) {
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (!device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED') {
      return res.status(403).type('text/plain').send('ERROR: Device disabled');
    }
    if (commandLines && commandLines.length > 0) {
      return res.status(200).type('text/plain').send(`${commandLines.join('\n')}\n`);
    }
    return res.status(200).type('text/plain').send('OK');
  } catch (err) {
    console.error('ADMS GET /iclock/getrequest error:', err.message);
    return res.status(500).type('text/plain').send('ERROR');
  }
});

/**
 * POST /iclock/devicecmd?SN=TDDB250600919
 */
router.post(['/devicecmd', '/devicecmd.aspx'], async (req, res) => {
  try {
    const sn = req.query.SN || req.query.sn;
    const networkAddress = extractDeviceNetworkAddress(req);
    const requestPath = `${req.method} ${req.path}`;
    const preCheck = await biometricDeviceService.findActiveDeviceBySN(sn);
    if (!preCheck) {
      await biometricDeviceService.recordUnregisteredAdmsAttempt({ tenantId: req.admsTenantId || null, serialNumber: sn, networkAddress, requestPath }).catch(() => {});
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (!isBridgeAuthorizedForDevice(req, preCheck)) {
      return res.status(403).type('text/plain').send('ERROR: Device belongs to another tenant or bridge');
    }
    const device = await biometricDeviceService.handleAdmsHeartbeat(sn, {
      networkAddress,
      requestPath,
    });
    if (!device) {
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (!device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED') {
      return res.status(403).type('text/plain').send('ERROR: Device disabled');
    }
    const rawBody = extractRawAdmsBody(req);
    const ackResult = await biometricDeviceService.handleAdmsDeviceCmdResponse(sn, rawBody);
    return res.status(200).type('text/plain').send('OK');
  } catch (err) {
    return res.status(500).type('text/plain').send('ERROR');
  }
});

/**
 * POST /iclock/registry & POST /iclock/push
 * ADMS protocol compatibility endpoints for ZKTeco/eSSL terminals.
 */
router.post(['/registry', '/push'], async (req, res) => {
  try {
    const sn = req.query.SN || req.query.sn;
    const networkAddress = extractDeviceNetworkAddress(req);
    const requestPath = `${req.method} ${req.path}`;
    const preCheck = await biometricDeviceService.findActiveDeviceBySN(sn);
    if (!preCheck) {
      await biometricDeviceService.recordUnregisteredAdmsAttempt({
        tenantId: req.admsTenantId || null,
        serialNumber: sn,
        networkAddress,
        requestPath,
      }).catch(() => {});
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (!isBridgeAuthorizedForDevice(req, preCheck)) {
      return res.status(403).type('text/plain').send('ERROR: Device belongs to another tenant or bridge');
    }
    const device = await biometricDeviceService.handleAdmsHeartbeat(sn, {
      networkAddress,
      requestPath,
    });
    if (!device) {
      return res.status(404).type('text/plain').send('ERROR: Device not registered');
    }
    if (!device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED') {
      return res.status(403).type('text/plain').send('ERROR: Device disabled');
    }
    return res.status(200).type('text/plain').send(`RegistryCode=${device.serialNumber}`);
  } catch (err) {
    return res.status(500).type('text/plain').send('ERROR');
  }
});

module.exports = router;
