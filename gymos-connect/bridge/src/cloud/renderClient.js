const http = require('node:http');
const https = require('node:https');

function createRenderClient(settings, logger) {
  const baseUrl = new URL(settings.renderBackendUrl);
  const isHttps = baseUrl.protocol === 'https:';
  const transport = isHttps ? https : http;

  const cloudState = {
    reachable: null,
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastError: null,
    lastStatusCode: null,
  };

  function request({ method, pathWithQuery, body = null, contentType = 'text/plain', deviceIp = '', extraHeaders = {} }) {
    return new Promise((resolve) => {
      const targetUrl = new URL(pathWithQuery, baseUrl);
      const headers = {
        'x-adms-secret': settings.bridgeSharedSecret,
        'x-forwarded-by': 'ManAndMachine-ADMS-Bridge',
        ...extraHeaders,
      };
      if (deviceIp) {
        headers['x-device-ip'] = String(deviceIp).trim();
      }

      let payloadBuffer = null;
      if (body !== null && body !== undefined) {
        payloadBuffer = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
        headers['content-type'] = contentType;
        headers['content-length'] = String(payloadBuffer.length);
      }

      const reqOptions = {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port || (isHttps ? 443 : 80),
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers,
        timeout: settings.cloudRequestTimeoutMs,
      };

      if (isHttps) {
        reqOptions.rejectUnauthorized = true;
      }

      cloudState.lastAttemptAt = new Date().toISOString();

      const req = transport.request(reqOptions, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const responseBody = Buffer.concat(chunks).toString('utf8');
          const statusCode = res.statusCode || 0;
          cloudState.lastStatusCode = statusCode;

          if (statusCode >= 200 && statusCode < 300) {
            cloudState.reachable = true;
            cloudState.lastSuccessAt = new Date().toISOString();
            cloudState.lastError = null;
          } else if (statusCode >= 500) {
            cloudState.reachable = false;
            cloudState.lastError = `HTTP ${statusCode}`;
          } else {
            cloudState.reachable = true;
            cloudState.lastError = `HTTP ${statusCode}`;
          }

          resolve({
            ok: statusCode >= 200 && statusCode < 300,
            statusCode,
            body: responseBody,
            headers: res.headers,
            error: null,
          });
        });
      });

      req.on('timeout', () => {
        req.destroy(new Error(`Request timed out after ${settings.cloudRequestTimeoutMs}ms`));
      });

      req.on('error', (err) => {
        cloudState.reachable = false;
        cloudState.lastStatusCode = null;
        cloudState.lastError = err.message;
        logger.warn('Cloud request error', {
          method,
          path: targetUrl.pathname,
          error: err.message,
        });
        resolve({
          ok: false,
          statusCode: 0,
          body: '',
          headers: {},
          error: err.message,
        });
      });

      if (payloadBuffer) {
        req.write(payloadBuffer);
      }
      req.end();
    });
  }

  function forwardCdataGet(queryString, { deviceIp = '' } = {}) {
    const qs = queryString ? `?${queryString}` : '';
    return request({
      method: 'GET',
      pathWithQuery: `/iclock/cdata${qs}`,
      deviceIp,
    });
  }

  function forwardCdataPost(queryString, rawPayload, { deviceIp = '', queuedReplay = false } = {}) {
    const qs = queryString ? `?${queryString}` : '';
    return request({
      method: 'POST',
      pathWithQuery: `/iclock/cdata${qs}`,
      body: rawPayload,
      contentType: 'text/plain',
      deviceIp,
      extraHeaders: queuedReplay ? { 'x-adms-queued': 'true' } : {},
    });
  }

  function forwardGetRequest(queryString, { deviceIp = '' } = {}) {
    const qs = queryString ? `?${queryString}` : '';
    return request({
      method: 'GET',
      pathWithQuery: `/iclock/getrequest${qs}`,
      deviceIp,
    });
  }

  function forwardDeviceCmd(queryString, rawPayload, { deviceIp = '' } = {}) {
    const qs = queryString ? `?${queryString}` : '';
    return request({
      method: 'POST',
      pathWithQuery: `/iclock/devicecmd${qs}`,
      body: rawPayload || '',
      contentType: 'text/plain',
      deviceIp,
    });
  }

  function forwardRegistryOrPush(endpointPath, queryString, rawPayload, { deviceIp = '' } = {}) {
    const cleanPath = endpointPath === '/iclock/push' ? '/iclock/push' : '/iclock/registry';
    const qs = queryString ? `?${queryString}` : '';
    return request({
      method: 'POST',
      pathWithQuery: `${cleanPath}${qs}`,
      body: rawPayload || '',
      contentType: 'text/plain',
      deviceIp,
    });
  }

  function fetchAllowedDevices() {
    return request({
      method: 'GET',
      pathWithQuery: '/iclock/devices/allowed',
    });
  }

  function sendBridgeHeartbeat(payload = {}) {
    const isPerBridgeToken = String(settings.bridgeSharedSecret || '').startsWith('mmb_');
    return request({
      method: 'POST',
      pathWithQuery: isPerBridgeToken ? '/api/bridge/heartbeat' : '/iclock/bridge/heartbeat',
      body: JSON.stringify(payload),
      contentType: 'application/json',
    });
  }

  function fetchBridgeDiagnostics() {
    return request({
      method: 'GET',
      pathWithQuery: '/api/bridge/diagnostics',
    });
  }

  function registerDeviceViaBridge(devicePayload) {
    return request({
      method: 'POST',
      pathWithQuery: '/api/bridge/devices',
      body: JSON.stringify(devicePayload),
      contentType: 'application/json',
    });
  }

  function reportPendingDevice(observationPayload) {
    return request({
      method: 'POST',
      pathWithQuery: '/api/bridge/pending-devices',
      body: JSON.stringify(observationPayload),
      contentType: 'application/json',
    });
  }

  function completeReplacementMigration(revokeOldBridge = true) {
    return request({
      method: 'POST',
      pathWithQuery: '/api/bridge/migration/complete',
      body: JSON.stringify({ revokeOldBridge }),
      contentType: 'application/json',
    });
  }

  function disconnectBridge() {
    return request({
      method: 'POST',
      pathWithQuery: '/api/bridge/disconnect',
      body: JSON.stringify({}),
      contentType: 'application/json',
    });
  }

  function fetchLatestUpdate() {
    return request({
      method: 'GET',
      pathWithQuery: '/api/bridge/updates/latest',
    });
  }

  function getCloudState() {
    return { ...cloudState };
  }

  return {
    forwardCdataGet,
    forwardCdataPost,
    forwardGetRequest,
    forwardDeviceCmd,
    forwardRegistryOrPush,
    fetchAllowedDevices,
    sendBridgeHeartbeat,
    fetchBridgeDiagnostics,
    registerDeviceViaBridge,
    reportPendingDevice,
    completeReplacementMigration,
    disconnectBridge,
    fetchLatestUpdate,
    getCloudState,
  };
}

module.exports = {
  createRenderClient,
};
