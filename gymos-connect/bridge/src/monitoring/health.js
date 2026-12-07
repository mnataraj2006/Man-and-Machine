function createHealthMonitor({ settings, queue, renderClient, deviceRegistry = null, heartbeatState = null }) {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();

  function getStatusSnapshot() {
    const queueStats = queue.getQueueStats();
    const devices = queue.getDeviceStates();
    const cloud = renderClient.getCloudState();
    const registry = deviceRegistry ? deviceRegistry.getRegistryStatus() : null;
    const heartbeat = heartbeatState ? { ...heartbeatState } : null;

    let status = 'healthy';
    if (queueStats.failed > 0 || (queueStats.pending > 0 && cloud.reachable === false)) {
      status = 'degraded';
    }

    return {
      service: 'ManAndMachine-ADMS-Bridge',
      status,
      startedAt,
      uptimeSeconds: Math.floor((Date.now() - startMs) / 1000),
      config: {
        bridgeHost: settings.bridgeHost,
        bridgePort: settings.bridgePort,
        renderBackendUrl: settings.renderBackendUrl,
        allowedDeviceSerials: settings.allowedDeviceSerials,
        allowedDeviceIps: settings.allowedDeviceIps,
        healthBindLocalOnly: settings.healthBindLocalOnly,
        sharedSecretConfigured: Boolean(settings.bridgeSharedSecret),
      },
      registry,
      queue: queueStats,
      cloud,
      heartbeat,
      devices,
    };
  }

  return {
    getStatusSnapshot,
  };
}

module.exports = {
  createHealthMonitor,
};
