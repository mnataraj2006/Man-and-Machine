const DEFAULT_HEARTBEAT_TIMEOUT_SECONDS = 300;

function parseUtcMs(val) {
  if (!val) return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  const ms = Date.parse(String(val));
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function pickNewestIso(...candidates) {
  let bestMs = null;
  for (const c of candidates) {
    const ms = parseUtcMs(c);
    if (ms !== null && (bestMs === null || ms > bestMs)) {
      bestMs = ms;
    }
  }
  return bestMs !== null ? new Date(bestMs).toISOString() : null;
}

function computeDeviceConnectivity(cloudDevice = {}, localDevice = null, nowMs = Date.now()) {
  const timeoutSeconds = Math.max(Number(cloudDevice?.heartbeatTimeoutSeconds) || 180, DEFAULT_HEARTBEAT_TIMEOUT_SECONDS);
  const timeoutMs = timeoutSeconds * 1000;

  const localHeartbeatAt = pickNewestIso(localDevice?.lastHeartbeatAt, localDevice?.lastSeenAt);
  const cloudHeartbeatAt = pickNewestIso(
    cloudDevice?.lastDeviceHeartbeatAt,
    cloudDevice?.lastSeenAt,
    cloudDevice?.lastHeartbeatAt
  );
  const effectiveHeartbeatAt = pickNewestIso(localHeartbeatAt, cloudHeartbeatAt);
  const effectiveMs = parseUtcMs(effectiveHeartbeatAt);
  const heartbeatAgeSeconds =
    effectiveMs !== null ? Math.max(0, Math.floor((nowMs - effectiveMs) / 1000)) : null;

  let status = 'OFFLINE';
  if (cloudDevice?.isDeleted || cloudDevice?.status === 'DELETED') {
    status = 'DELETED';
  } else if (cloudDevice?.status === 'REPLACED') {
    status = 'REPLACED';
  } else if (cloudDevice?.isActive === false || cloudDevice?.status === 'DISABLED') {
    status = 'DISABLED';
  } else if (cloudDevice?.onboarding?.isDraft || !cloudDevice?.serialNumber) {
    status = 'CONFIGURATION_REQUIRED';
  } else if (effectiveMs === null) {
    status = 'NEVER_CONNECTED';
  } else {
    const elapsed = nowMs - effectiveMs;
    status = elapsed >= -60_000 && elapsed <= timeoutMs ? 'ONLINE' : 'OFFLINE';
  }

  const localMs = parseUtcMs(localHeartbeatAt);
  const cloudMs = parseUtcMs(cloudHeartbeatAt);
  const localCloudSyncMs = parseUtcMs(localDevice?.lastCloudSyncAt);
  const syncedMs =
    cloudMs !== null && localCloudSyncMs !== null
      ? Math.max(cloudMs, localCloudSyncMs)
      : cloudMs ?? localCloudSyncMs;
  let cloudSyncStatus = 'IDLE';
  if (localDevice?.lastCloudError) {
    cloudSyncStatus = 'ERROR';
  } else if (localMs !== null && (syncedMs === null || localMs - syncedMs > 60_000)) {
    cloudSyncStatus = 'PENDING';
  } else if (syncedMs !== null) {
    cloudSyncStatus = 'SYNCED';
  }

  return {
    status,
    effectiveStatus: status,
    localLastSeenAt: localDevice?.lastSeenAt || null,
    localLastHeartbeatAt: localHeartbeatAt,
    cloudLastHeartbeatAt: cloudHeartbeatAt,
    lastHeartbeatAt: effectiveHeartbeatAt,
    lastSeenAt: effectiveHeartbeatAt,
    heartbeatAgeSeconds,
    heartbeatTimeoutSeconds: timeoutSeconds,
    localLastAttlogAt: localDevice?.lastAttlogAt || cloudDevice?.lastAttlogAt || cloudDevice?.lastEventAt || null,
    localLastIp: localDevice?.lastIp || '',
    configuredIp: cloudDevice?.configuredIp || cloudDevice?.localIp || '',
    detectedIp: localDevice?.lastIp || cloudDevice?.detectedIp || cloudDevice?.lastKnownNetworkAddress || '',
    cloudSyncStatus,
    localLastCloudError: localDevice?.lastCloudError || null,
  };
}

module.exports = {
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  parseUtcMs,
  pickNewestIso,
  computeDeviceConnectivity,
};
