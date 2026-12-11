const net = require('node:net');
const { URL } = require('node:url');
const { validateDeviceRequest, normalizeIp } = require('../security/deviceValidation');
const {
  parseAdmsLines,
  isLikelyMalformedAttlog,
  isStrictAttlogLines,
  ensureQueryTableParam,
  extractFirmwareVersion,
} = require('./protocolHandler');
const { sendText, sendJson, buildFallbackCdataOptions } = require('./responseHandler');
const { buildDiagnosticsPayload, renderDashboardHtml } = require('../monitoring/dashboard');

const MAX_BODY_BYTES = 256 * 1024;

function readRequestBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        req.pause();
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function isLoopbackIp(ip) {
  const norm = normalizeIp(ip);
  return norm === '127.0.0.1' || norm === '::1' || norm === 'localhost';
}

function createRequestHandler({
  settings,
  queue,
  renderClient,
  retryManager,
  healthMonitor,
  deviceRegistry = null,
  logger,
}) {
  const pendingReportCooldownMs = 15000;
  const lastPendingReportedAt = new Map();

  return async function handleRequest(req, res) {
    const remoteIp = req.socket?.remoteAddress || '';
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const queryString = parsedUrl.search.startsWith('?') ? parsedUrl.search.slice(1) : '';
    const method = (req.method || 'GET').toUpperCase();
    logger.info('Incoming HTTP request', {
      method,
      pathname,
      remoteIp: normalizeIp(remoteIp),
    });

    try {
      // Local administrative health, diagnostics & dashboard endpoints (strictly localhost-only)
      const isLocalAdminRoute =
        (method === 'GET' &&
          (pathname === '/health' ||
            pathname === '/status' ||
            pathname === '/dashboard' ||
            pathname === '/api/diagnostics')) ||
        (method === 'POST' &&
          (pathname === '/api/control/flush' ||
            pathname === '/api/control/refresh-registry' ||
            pathname === '/api/control/probe-device'));

      if (isLocalAdminRoute) {
        if (settings.healthBindLocalOnly && !isLoopbackIp(remoteIp)) {
          logger.warn('Rejected non-local admin/health check', { remoteIp: normalizeIp(remoteIp), pathname });
          return sendJson(res, 403, { error: 'Diagnostics and control endpoints are restricted to localhost' });
        }
        if (pathname === '/health' || pathname === '/status') {
          return sendJson(res, 200, healthMonitor.getStatusSnapshot());
        }
        if (pathname === '/api/diagnostics') {
          return sendJson(
            res,
            200,
            buildDiagnosticsPayload({ settings, queue, renderClient, deviceRegistry, healthMonitor })
          );
        }
        if (pathname === '/dashboard') {
          const html = renderDashboardHtml(
            buildDiagnosticsPayload({ settings, queue, renderClient, deviceRegistry, healthMonitor })
          );
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Length': Buffer.byteLength(html, 'utf8'),
          });
          return res.end(html);
        }
        if (pathname === '/api/control/flush') {
          await retryManager.triggerFlush();
          return sendJson(res, 200, { success: true, message: 'Queue flush completed' });
        }
        if (pathname === '/api/control/refresh-registry') {
          const ok = deviceRegistry ? await deviceRegistry.refreshNow() : false;
          return sendJson(res, 200, { success: ok });
        }
        if (pathname === '/api/control/probe-device') {
          const rawBody = await readRequestBody(req);
          let payload = {};
          try {
            payload = JSON.parse(rawBody || '{}');
          } catch {
            return sendJson(res, 400, { success: false, error: 'Invalid JSON payload' });
          }
          const targetIp = normalizeIp(payload.ip || '');
          const targetPort = Number(payload.port) || 4370;
          if (!targetIp || net.isIP(targetIp) === 0 || targetPort < 1 || targetPort > 65535) {
            return sendJson(res, 400, { success: false, error: 'Valid IP address and port (1-65535) are required' });
          }
          const probeResult = await new Promise((resolve) => {
            const socket = new net.Socket();
            let settled = false;
            const done = (reachable, reason) => {
              if (settled) return;
              settled = true;
              socket.destroy();
              resolve({ reachable, ip: targetIp, port: targetPort, reason });
            };
            socket.setTimeout(2500);
            socket.on('connect', () => done(true, 'TCP port reachable on local LAN'));
            socket.on('timeout', () => done(false, 'Connection timed out after 2500ms'));
            socket.on('error', (err) => done(false, err.message || 'TCP connection refused'));
            socket.connect(targetPort, targetIp);
          });
          return sendJson(res, 200, { success: true, ...probeResult });
        }
      }

      // ADMS endpoints (support both standard and .aspx eSSL/ZKTeco firmware paths)
      const isCdata = pathname === '/iclock/cdata' || pathname === '/iclock/cdata.aspx';
      const isGetRequest =
        pathname === '/iclock/getrequest' || pathname === '/iclock/getrequest.aspx';
      const isDeviceCmd =
        pathname === '/iclock/devicecmd' || pathname === '/iclock/devicecmd.aspx';
      const isRegistry =
        pathname === '/iclock/registry' || pathname === '/iclock/registry.aspx';
      const isPush =
        pathname === '/iclock/push' || pathname === '/iclock/push.aspx';

      if (isCdata || isGetRequest || isDeviceCmd || isRegistry || isPush) {
        if (settings.paired === false) {
          logger.warn('Rejected ADMS request while bridge is unpaired', {
            remoteIp: normalizeIp(remoteIp),
            pathname,
          });
          return sendText(res, 503, 'ERROR: GymOS Connect is not paired with a GymOS workspace yet.');
        }
        const sn = parsedUrl.searchParams.get('SN') || parsedUrl.searchParams.get('sn') || '';
        if (deviceRegistry && sn && !deviceRegistry.isSerialAuthorized(sn)) {
          await deviceRegistry.refreshIfNeededForUnknown(sn);
        }
        const validation = validateDeviceRequest({ sn, remoteIp, settings, deviceRegistry });
        if (!validation.ok) {
          logger.warn('Rejected ADMS request', {
            reason: validation.reason,
            sn: sn || null,
            remoteIp: normalizeIp(remoteIp),
            pathname,
          });
          if (
            (isCdata || isGetRequest) &&
            sn &&
            (validation.reason === 'SERIAL_NOT_ALLOWED' || validation.reason === 'UNAUTHORIZED_SERIAL') &&
            typeof renderClient?.reportPendingDevice === 'function'
          ) {
            const cleanSn = String(sn).trim().toUpperCase();
            const nowMs = Date.now();
            const prevMs = lastPendingReportedAt.get(cleanSn) || 0;
            if (nowMs - prevMs >= pendingReportCooldownMs) {
              lastPendingReportedAt.set(cleanSn, nowMs);
              renderClient
                .reportPendingDevice({
                  serialNumber: cleanSn,
                  localIp: normalizeIp(remoteIp),
                  lastRequestPath: pathname,
                })
                .catch(() => {});
            }
          }
          return sendText(res, validation.statusCode, `ERROR: ${validation.message}`);
        }

        const validSn = validation.sn;
        const validIp = validation.remoteIp;

        // 1. Handshake / Options: GET /iclock/cdata
        if (isCdata && method === 'GET') {
          const fw = extractFirmwareVersion(parsedUrl.searchParams);
          queue.recordDeviceActivity({
            deviceSerial: validSn,
            ip: validIp,
            firmwareVersion: fw,
            heartbeat: true,
          });

          const cloudRes = await renderClient.forwardCdataGet(queryString, { deviceIp: validIp });
          if (cloudRes.ok) {
            queue.recordDeviceActivity({
              deviceSerial: validSn,
              cloudSync: true,
              cloudError: '__CLEAR__',
            });
            logger.info('ADMS handshake forwarded to Render', { sn: validSn, ip: validIp });
            return sendText(res, cloudRes.statusCode, cloudRes.body);
          }

          // If Render explicitly rejected the device (401/403/404), surface that
          if (cloudRes.statusCode >= 400 && cloudRes.statusCode < 500) {
            queue.recordDeviceActivity({
              deviceSerial: validSn,
              cloudError: `HTTP ${cloudRes.statusCode}`,
            });
            logger.warn('Render rejected ADMS handshake', {
              sn: validSn,
              statusCode: cloudRes.statusCode,
            });
            return sendText(res, cloudRes.statusCode, cloudRes.body || `ERROR: HTTP ${cloudRes.statusCode}`);
          }

          queue.recordDeviceActivity({
            deviceSerial: validSn,
            cloudError: cloudRes.error || `HTTP ${cloudRes.statusCode || 0}`,
          });
          // Network/5xx fallback so X2008 can still initialize and queue logs offline
          logger.warn('Render unreachable during handshake; serving local fallback options', {
            sn: validSn,
            error: cloudRes.error || `HTTP ${cloudRes.statusCode}`,
          });
          return sendText(res, 200, buildFallbackCdataOptions(validSn));
        }

        // 2. Attendance / Operlog upload: POST /iclock/cdata
        if (isCdata && method === 'POST') {
          const rawBody = await readRequestBody(req);
          const explicitTable = (parsedUrl.searchParams.get('table') || '').trim().toUpperCase();
          const lines = parseAdmsLines(rawBody);

          let tableName = explicitTable;
          let forwardedQueryString = queryString;

          if (!tableName) {
            queue.recordDeviceActivity({ deviceSerial: validSn, ip: validIp, heartbeat: true });
            if (lines.length === 0 || !isStrictAttlogLines(lines)) {
              if (lines.length > 0) {
                logger.info('Forwarding unclassified ADMS keepalive/info upload without table parameter', {
                  sn: validSn,
                  lineCount: lines.length,
                });
              }
              const cloudRes = await renderClient.forwardCdataPost(queryString, rawBody, { deviceIp: validIp });
              if (cloudRes.ok) {
                queue.recordDeviceActivity({
                  deviceSerial: validSn,
                  cloudSync: true,
                  cloudError: '__CLEAR__',
                });
                return sendText(res, cloudRes.statusCode, cloudRes.body || 'OK');
              }
              if (cloudRes.statusCode >= 400 && cloudRes.statusCode < 500) {
                queue.recordDeviceActivity({
                  deviceSerial: validSn,
                  cloudError: `HTTP ${cloudRes.statusCode}`,
                });
                return sendText(res, cloudRes.statusCode, cloudRes.body || `ERROR: HTTP ${cloudRes.statusCode}`);
              }
              queue.recordDeviceActivity({
                deviceSerial: validSn,
                cloudError: cloudRes.error || `HTTP ${cloudRes.statusCode || 0}`,
              });
              return sendText(res, 200, 'OK');
            }
            tableName = 'ATTLOG';
            forwardedQueryString = ensureQueryTableParam(queryString, 'ATTLOG');
          }

          const SUPPORTED_OPER_TABLES = new Set(['OPERLOG', 'BIODATA', 'USERINFO', 'USER', 'FP', 'FACE']);
          if (tableName !== 'ATTLOG' && !SUPPORTED_OPER_TABLES.has(tableName) && tableName !== 'ATTPHOTO') {
            logger.info('Ignored unsupported ADMS table upload', { sn: validSn, tableName });
            return sendText(res, 200, 'OK');
          }

          if (tableName === 'ATTPHOTO') {
            return sendText(res, 200, 'OK');
          }

          // Strip raw biometric template blobs before queuing/forwarding while preserving metadata (PIN, Type, Size, Valid)
          const sanitizedBody = SUPPORTED_OPER_TABLES.has(tableName)
            ? rawBody.replace(/\b(TMP|FaceTmp|Template)=([^\t\r\n]*)/gi, '$1=[REDACTED]')
            : rawBody;

          if (tableName === 'ATTLOG' && isLikelyMalformedAttlog(lines)) {
            logger.warn('Rejected malformed ATTLOG payload', { sn: validSn, ip: validIp });
            return sendText(res, 400, 'ERROR: Malformed ATTLOG payload');
          }

          if (lines.length === 0) {
            queue.recordDeviceActivity({ deviceSerial: validSn, ip: validIp, heartbeat: true });
            return sendText(res, 200, tableName === 'ATTLOG' ? 'OK: 0' : 'OK: 1');
          }

          const queued = queue.enqueueEvent({
            deviceSerial: validSn,
            tableName,
            queryString: forwardedQueryString,
            rawPayload: sanitizedBody,
            lineCount: lines.length,
          });

          queue.recordDeviceActivity({
            deviceSerial: validSn,
            ip: validIp,
            heartbeat: true,
            attlog: tableName === 'ATTLOG',
            operlog: SUPPORTED_OPER_TABLES.has(tableName),
          });

          logger.info('Persisted ADMS event to SQLite outbox', {
            eventId: queued.id,
            inserted: queued.inserted,
            sn: validSn,
            table: tableName,
            lineCount: lines.length,
          });

          // Trigger asynchronous flush without blocking the X2008 response
          retryManager.triggerFlush().catch((err) => {
            logger.error('Async flush trigger failed', { error: err.message });
          });

          return sendText(res, 200, tableName === 'ATTLOG' ? `OK: ${lines.length}` : 'OK: 1');
        }

        // 3. Heartbeat / Command poll: GET /iclock/getrequest(.aspx) (live only, never queued)
        if (isGetRequest && method === 'GET') {
          queue.recordDeviceActivity({
            deviceSerial: validSn,
            ip: validIp,
            heartbeat: true,
          });

          const cloudRes = await renderClient.forwardGetRequest(queryString, { deviceIp: validIp });
          if (cloudRes.ok) {
            queue.recordDeviceActivity({
              deviceSerial: validSn,
              cloudSync: true,
              cloudError: '__CLEAR__',
            });
            const bodyStr = String(cloudRes.body || '').trim();
            if (bodyStr && bodyStr !== 'OK') {
              const cmdLines = bodyStr
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter((l) => l.startsWith('C:'));
              const parsedCmds = cmdLines.slice(0, 20).map((l) => {
                const rest = l.slice(2);
                const colonIdx = rest.indexOf(':');
                const cmdId = colonIdx >= 0 ? rest.slice(0, colonIdx) : '';
                const payload = colonIdx >= 0 ? rest.slice(colonIdx + 1) : rest;
                const cmdType = payload.split(/\s+/)[0] || 'CMD';
                const pinMatch = payload.match(/\bPIN=([^\t\s]+)/i);
                return {
                  id: cmdId,
                  type: cmdType,
                  ...(pinMatch ? { pin: pinMatch[1] } : {}),
                };
              });
              logger.info('Forwarded ADMS commands to device', {
                sn: validSn,
                ip: validIp,
                commandCount: cmdLines.length,
                bytes: Buffer.byteLength(bodyStr, 'utf8'),
                commands: parsedCmds,
              });
            }
            return sendText(res, cloudRes.statusCode, cloudRes.body);
          }

          if (cloudRes.statusCode >= 400 && cloudRes.statusCode < 500) {
            queue.recordDeviceActivity({
              deviceSerial: validSn,
              cloudError: `HTTP ${cloudRes.statusCode}`,
            });
            return sendText(res, cloudRes.statusCode, cloudRes.body || `ERROR: HTTP ${cloudRes.statusCode}`);
          }

          queue.recordDeviceActivity({
            deviceSerial: validSn,
            cloudError: cloudRes.error || `HTTP ${cloudRes.statusCode || 0}`,
          });
          logger.debug('Render unreachable on getrequest; returning local OK', {
            sn: validSn,
            error: cloudRes.error || `HTTP ${cloudRes.statusCode}`,
          });
          return sendText(res, 200, 'OK');
        }

        // 4. Device command acknowledgment: POST /iclock/devicecmd(.aspx) (live only, never queued)
        if (isDeviceCmd && method === 'POST') {
          const rawBody = await readRequestBody(req);
          queue.recordDeviceActivity({
            deviceSerial: validSn,
            ip: validIp,
            heartbeat: true,
          });

          const cloudRes = await renderClient.forwardDeviceCmd(queryString, rawBody, { deviceIp: validIp });
          const ackLines = String(rawBody || '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .slice(0, 25)
            .map((l) => {
              const p = new URLSearchParams(l.replace(/\t/g, '&'));
              return {
                id: p.get('ID') || p.get('id') || '',
                returnCode: p.get('Return') || p.get('return') || '',
                cmd: p.get('CMD') || p.get('cmd') || '',
              };
            });
          logger.info('Forwarded device command acknowledgement to Render', {
            sn: validSn,
            ip: validIp,
            ackCount: ackLines.length,
            acks: ackLines,
            cloudStatus: cloudRes.statusCode,
          });
          if (cloudRes.ok) {
            queue.recordDeviceActivity({
              deviceSerial: validSn,
              cloudSync: true,
              cloudError: '__CLEAR__',
            });
            return sendText(res, cloudRes.statusCode, cloudRes.body);
          }

          if (cloudRes.statusCode >= 400 && cloudRes.statusCode < 500) {
            queue.recordDeviceActivity({
              deviceSerial: validSn,
              cloudError: `HTTP ${cloudRes.statusCode}`,
            });
            return sendText(res, cloudRes.statusCode, cloudRes.body || `ERROR: HTTP ${cloudRes.statusCode}`);
          }

          queue.recordDeviceActivity({
            deviceSerial: validSn,
            cloudError: cloudRes.error || `HTTP ${cloudRes.statusCode || 0}`,
          });
          return sendText(res, 200, 'OK');
        }

        // 5. Device registry / push: POST /iclock/registry(.aspx) or /iclock/push(.aspx)
        if ((isRegistry || isPush) && method === 'POST') {
          const rawBody = await readRequestBody(req);
          queue.recordDeviceActivity({
            deviceSerial: validSn,
            ip: validIp,
            heartbeat: true,
          });

          const targetPath = isPush ? '/iclock/push' : '/iclock/registry';
          const cloudRes = await renderClient.forwardRegistryOrPush(targetPath, queryString, rawBody, {
            deviceIp: validIp,
          });
          if (cloudRes.ok) {
            queue.recordDeviceActivity({
              deviceSerial: validSn,
              cloudSync: true,
              cloudError: '__CLEAR__',
            });
            return sendText(res, cloudRes.statusCode, cloudRes.body);
          }

          if (cloudRes.statusCode >= 400 && cloudRes.statusCode < 500) {
            queue.recordDeviceActivity({
              deviceSerial: validSn,
              cloudError: `HTTP ${cloudRes.statusCode}`,
            });
            return sendText(res, cloudRes.statusCode, cloudRes.body || `ERROR: HTTP ${cloudRes.statusCode}`);
          }

          queue.recordDeviceActivity({
            deviceSerial: validSn,
            cloudError: cloudRes.error || `HTTP ${cloudRes.statusCode || 0}`,
          });
          return sendText(res, 200, `RegistryCode=${validSn}`);
        }

        return sendText(res, 405, 'ERROR: Method Not Allowed');
      }

      return sendText(res, 404, 'Not Found');
    } catch (err) {
      if (err && err.statusCode === 413) {
        return sendText(res, 413, 'ERROR: Payload Too Large');
      }
      logger.error('Unhandled request error', { pathname, method, error: err.message });
      return sendText(res, 500, 'ERROR: Internal Bridge Error');
    }
  };
}

module.exports = {
  createRequestHandler,
};
