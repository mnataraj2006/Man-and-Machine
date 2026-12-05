const http = require('node:http');
const os = require('node:os');
const { loadSettings } = require('./config/settings');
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
  const deviceRegistry = createDeviceRegistry({ db, renderClient, settings, logger });
  const retryManager = createRetryManager({ queue, renderClient, settings, logger });
  const healthMonitor = createHealthMonitor({ settings, queue, renderClient, deviceRegistry });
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

  function emitBridgeHeartbeat() {
    const stats = queue.getQueueStats();
    const todaySyncedCount = typeof queue.getTodaySyncedCount === 'function' ? queue.getTodaySyncedCount() : 0;
    return renderClient
      .sendBridgeHeartbeat({
        bridgeId: settings.bridgeId || 'default',
        installationId: settings.installationId || '',
        softwareVersion: settings.softwareVersion || '2.0.0',
        osInfo: `${os.type()} ${os.release()} (${os.arch()})`,
        hostName: os.hostname(),
        backendUrl: settings.renderBackendUrl,
        bridgeHost: settings.bridgeHost,
        bridgePort: settings.bridgePort,
        queuePending: stats.pending || 0,
        queueFailed: stats.failed || 0,
        todaySyncedCount,
        lastError: renderClient.getCloudState().lastError || '',
      })
      .catch(() => {});
  }

  async function start() {
    if (typeof queue.logActivity === 'function') {
      queue.logActivity('SERVICE', 'INFO', `GymOS Connect bridge engine started on port ${settings.bridgePort}.`);
    }
    if (typeof queue.pruneOldDeliveredEvents === 'function') {
      queue.pruneOldDeliveredEvents(14);
    }
    deviceRegistry.start();
    retryManager.start();
    if (!customOptions.disableFileLogs) {
      emitBridgeHeartbeat();
    }
    bridgeHeartbeatTimer = setInterval(emitBridgeHeartbeat, 60_000);
    if (typeof bridgeHeartbeatTimer.unref === 'function') {
      bridgeHeartbeatTimer.unref();
    }
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(settings.bridgePort, settings.bridgeHost, () => {
        server.removeListener('error', reject);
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

if (require.main === module) {
  let bridge;
  try {
    bridge = createBridgeServer();
  } catch (err) {
    console.error(`[FATAL] Failed to initialize ManAndMachine-ADMS-Bridge: ${err.message}`);
    process.exit(1);
  }

  bridge.start().catch((err) => {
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
