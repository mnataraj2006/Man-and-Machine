const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { loadSettings } = require('./config/settings');
const credentialStore = require('./config/credentialStore');
const { createLogger } = require('./monitoring/logger');
const { openDatabase } = require('./storage/database');
const { createEventQueue } = require('./storage/eventQueue');
const { createRenderClient } = require('./cloud/renderClient');
const { createRetryManager } = require('./cloud/retryManager');
const { createHealthMonitor } = require('./monitoring/health');
const { createRequestHandler } = require('./adms/requestHandler');
const { createDeviceRegistry } = require('./security/deviceRegistry');

function createBridgeServer(customSettings = null, customOptions = {}) {
  const settings = customSettings || loadSettings(customOptions);
  const logger = createLogger({
    level: settings.logLevel,
    logDir: customOptions.disableFileLogs ? null : settings.logDir,
    console: customOptions.consoleLogs !== false,
  });

  const db = openDatabase(settings.sqliteDbPath);
  const queue = createEventQueue(db);
  const renderClient = createRenderClient(settings, logger);
  const heartbeatState = {
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastError: null,
    lastStatusCode: null,
    consecutiveFailures: 0,
  };
  const deviceRegistry = createDeviceRegistry({ db, renderClient, settings, logger });
  const retryManager = createRetryManager({ queue, renderClient, settings, logger });
  const healthMonitor = createHealthMonitor({ settings, queue, renderClient, deviceRegistry, heartbeatState });
  const requestHandler = createRequestHandler({
    settings,
    queue,
    renderClient,
    retryManager,
    healthMonitor,
    deviceRegistry,
    logger,
  });

  const server = http.createServer(requestHandler);
  let bridgeHeartbeatTimer = null;
  let pairingWatchTimer = null;
  let activeRuntimeStarted = false;

  function emitBridgeHeartbeat() {
    if (settings.paired === false) return Promise.resolve();
    const stats = queue.getQueueStats();
    const todaySyncedCount = typeof queue.getTodaySyncedCount === 'function' ? queue.getTodaySyncedCount() : 0;
    let networkAdapters = [];
    let localIp = '';
    try {
      const { detectNetworkAdapters } = require('./config/networkUtils');
      networkAdapters = detectNetworkAdapters();
      const recommended = networkAdapters.find((a) => a.recommended) || networkAdapters.find((a) => !a.virtual) || null;
      localIp = recommended?.address || '';
    } catch {
      networkAdapters = [];
      localIp = '';
    }
    heartbeatState.lastAttemptAt = new Date().toISOString();
    return renderClient
      .sendBridgeHeartbeat({
        bridgeId: settings.bridgeId || 'default',
        installationId: settings.installationId || '',
        softwareVersion: settings.softwareVersion || require('../../package.json').version,
        osInfo: `${os.type()} ${os.release()} (${os.arch()})`,
        hostName: os.hostname(),
        backendUrl: settings.renderBackendUrl,
        bridgeHost: settings.bridgeHost,
        bindAddress: settings.bridgeHost,
        localIp,
        networkAdapters,
        bridgePort: settings.bridgePort,
        queuePending: stats.pending || 0,
        queueFailed: stats.failed || 0,
        todaySyncedCount,
        deviceStates: typeof queue.getDeviceStates === 'function' ? queue.getDeviceStates() : [],
        lastError: renderClient.getCloudState().lastError || '',
      })
      .then((res) => {
        if (res && res.ok) {
          heartbeatState.lastSuccessAt = new Date().toISOString();
          heartbeatState.lastError = null;
          heartbeatState.lastStatusCode = res.statusCode || 200;
          heartbeatState.consecutiveFailures = 0;
        } else {
          heartbeatState.consecutiveFailures += 1;
          heartbeatState.lastStatusCode = res?.statusCode || 0;
          heartbeatState.lastError = res?.error || (res?.statusCode ? `HTTP ${res.statusCode}` : 'Heartbeat failed');
        }
      })
      .catch((err) => {
        heartbeatState.consecutiveFailures += 1;
        heartbeatState.lastStatusCode = 0;
        heartbeatState.lastError = err?.message || 'Heartbeat error';
      });
  }

  function startActiveBridgeRuntime() {
    if (activeRuntimeStarted) return;
    activeRuntimeStarted = true;
    deviceRegistry.start();
    retryManager.start();
    if (!customOptions.disableFileLogs) {
      emitBridgeHeartbeat();
    }
    bridgeHeartbeatTimer = setInterval(emitBridgeHeartbeat, 60_000);
    if (typeof bridgeHeartbeatTimer.unref === 'function') {
      bridgeHeartbeatTimer.unref();
    }
  }

  async function start() {
    if (typeof queue.logActivity === 'function') {
      queue.logActivity(
        'SERVICE',
        'INFO',
        settings.paired === false
          ? `GymOS Connect bridge engine started in standby on port ${settings.bridgePort} (awaiting pairing).`
          : `GymOS Connect bridge engine started on port ${settings.bridgePort}.`
      );
    }
    if (typeof queue.pruneOldDeliveredEvents === 'function') {
      queue.pruneOldDeliveredEvents(14);
    }

    if (settings.paired !== false) {
      startActiveBridgeRuntime();
    } else {
      logger.info('GymOS Connect started in standby mode awaiting workspace pairing');
      pairingWatchTimer = setInterval(() => {
        try {
          const refreshed = loadSettings({ ...customOptions, allowUnpaired: true });
          if (refreshed.paired && refreshed.bridgeSharedSecret) {
            Object.assign(settings, refreshed);
            clearInterval(pairingWatchTimer);
            pairingWatchTimer = null;
            logger.info('Pairing detected; activating GymOS Connect bridge runtime', {
              bridgeId: settings.bridgeId,
            });
            if (typeof queue.logActivity === 'function') {
              queue.logActivity('PAIRING', 'INFO', 'Bridge pairing detected; background sync activated.');
            }
            startActiveBridgeRuntime();
          }
        } catch {
          // Ignore transient read errors while config is being written
        }
      }, 2000);
      if (typeof pairingWatchTimer.unref === 'function') {
        pairingWatchTimer.unref();
      }
    }

    await new Promise((resolve, reject) => {
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          reject(
            new Error(
              `Port ${settings.bridgePort} is already in use by another application. Free port ${settings.bridgePort} or change ADMS Listening Port in GymOS Connect Settings.`
            )
          );
          return;
        }
        reject(err);
      });
      server.listen(settings.bridgePort, settings.bridgeHost, () => {
        server.removeAllListeners('error');
        resolve();
      });
    });

    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : settings.bridgePort;
    logger.info('ManAndMachine-ADMS-Bridge started', {
      host: settings.bridgeHost,
      port,
      renderBackendUrl: settings.renderBackendUrl,
      allowedDeviceSerials: settings.allowedDeviceSerials,
      sqliteDbPath: settings.sqliteDbPath,
    });
    return { port, host: settings.bridgeHost };
  }

  async function stop() {
    logger.info('Stopping ManAndMachine-ADMS-Bridge');
    if (pairingWatchTimer) {
      clearInterval(pairingWatchTimer);
      pairingWatchTimer = null;
    }
    if (bridgeHeartbeatTimer) {
      clearInterval(bridgeHeartbeatTimer);
      bridgeHeartbeatTimer = null;
    }
    deviceRegistry.stop();
    await retryManager.stop();
    await new Promise((resolve) => {
      server.close(() => resolve());
    });
    db.close();
  }

  return {
    server,
    settings,
    logger,
    db,
    queue,
    renderClient,
    deviceRegistry,
    retryManager,
    healthMonitor,
    start,
    stop,
  };
}

function getActionableStartupHint(err) {
  const msg = String(err?.message || err || '');
  if (err?.code === 'EADDRINUSE' || msg.includes('already in use')) {
    return 'Free the configured ADMS port (default 8081) or stop any legacy ManAndMachineADMSBridge service.';
  }
  if (err?.code === 'EACCES' || err?.code === 'EPERM') {
    return 'Verify %ProgramData%\\GymOS Connect folder permissions or re-run the GymOS Connect installer as Administrator.';
  }
  if (msg.toLowerCase().includes('sqlite')) {
    return 'Check %ProgramData%\\GymOS Connect\\data\\bridge.sqlite permissions and disk space.';
  }
  return 'Inspect %ProgramData%\\GymOS Connect\\logs\\GymOS-Connect-Service.wrapper.log and startup-error.log.';
}

function writePersistentStartupError(stage, err) {
  try {
    const paths = credentialStore.getPaths();
    fs.mkdirSync(paths.logsDir, { recursive: true });
    const entry = {
      ts: new Date().toISOString(),
      stage,
      code: err?.code || null,
      message: err?.message || String(err),
      hint: getActionableStartupHint(err),
      stack: err?.stack || null,
      pid: process.pid,
      nodeVersion: process.version,
    };
    const logPath = path.join(paths.logsDir, 'startup-error.log');
    fs.appendFileSync(logPath, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch {
    // Best-effort persistent logging; never mask original error
  }
}

if (require.main === module) {
  process.on('uncaughtException', (err) => {
    writePersistentStartupError('uncaughtException', err);
    console.error(`[FATAL] Uncaught exception: ${err?.message || err}`);
    process.exit(1);
  });
  process.on('unhandledRejection', (reason) => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    writePersistentStartupError('unhandledRejection', err);
    console.error(`[FATAL] Unhandled rejection: ${err.message}`);
    process.exit(1);
  });

  let bridge;
  try {
    bridge = createBridgeServer(null, { allowUnpaired: true });
  } catch (err) {
    writePersistentStartupError('createBridgeServer', err);
    console.error(`[FATAL] Failed to initialize ManAndMachine-ADMS-Bridge: ${err.message}`);
    process.exit(1);
  }

  bridge.start().catch((err) => {
    writePersistentStartupError('bridge.start', err);
    console.error(`[FATAL] Failed to start server: ${err.message}`);
    process.exit(1);
  });

  const shutdown = async (signal) => {
    bridge.logger.info('Received shutdown signal', { signal });
    try {
      await bridge.stop();
      process.exit(0);
    } catch (err) {
      bridge.logger.error('Error during shutdown', { error: err.message });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

module.exports = {
  createBridgeServer,
};
