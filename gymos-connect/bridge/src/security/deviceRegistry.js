function createDeviceRegistry({ db, renderClient, settings, logger }) {
  const selectAllStmt = db.prepare('SELECT serial_number, branch_id, device_name, model, updated_at FROM registry_cache');
  const clearStmt = db.prepare('DELETE FROM registry_cache');
  const insertStmt = db.prepare(`
    INSERT INTO registry_cache (serial_number, branch_id, device_name, model, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  let cachedSerials = new Set();
  let cloudSyncedOnce = false;
  let lastSyncAt = null;
  let lastAttemptMs = 0;
  let lastError = null;
  let pollTimer = null;
  let inFlightRefresh = null;

  const bootstrapSerials = new Set(
    (settings.allowedDeviceSerials || []).map((s) => String(s).trim().toUpperCase()).filter(Boolean)
  );

  // Load persisted SQLite cache on initialization
  const initialRows = selectAllStmt.all();
  for (const row of initialRows) {
    if (row?.serial_number) {
      cachedSerials.add(String(row.serial_number).trim().toUpperCase());
    }
  }

  function replaceSqliteCache(devices) {
    const now = Date.now();
    db.exec('BEGIN');
    try {
      clearStmt.run();
      for (const dev of devices) {
        insertStmt.run(
          dev.serialNumber,
          dev.branchId || null,
          dev.deviceName || null,
          dev.model || null,
          now
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  async function refreshNow() {
    if (inFlightRefresh) return inFlightRefresh;
    inFlightRefresh = (async () => {
      lastAttemptMs = Date.now();
      try {
        const res = await renderClient.fetchAllowedDevices();
        if (!res.ok) {
          lastError = res.error || `HTTP ${res.statusCode}`;
          logger.debug('Device registry refresh skipped/failed; retaining cached registry', {
            error: lastError,
            cachedCount: cachedSerials.size,
          });
          return false;
        }

        const parsed = JSON.parse(res.body || '{}');
        const list = Array.isArray(parsed.devices)
          ? parsed.devices
          : Array.isArray(parsed.serials)
            ? parsed.serials.map((serialNumber) => ({ serialNumber }))
            : [];

        const normalizedDevices = [];
        const nextSet = new Set();
        for (const item of list) {
          const sn = String(item?.serialNumber || item || '').trim().toUpperCase();
          if (!sn) continue;
          nextSet.add(sn);
          normalizedDevices.push({
            serialNumber: sn,
            branchId: item?.branchId || null,
            deviceName: item?.deviceName || null,
            model: item?.model || null,
          });
        }

        replaceSqliteCache(normalizedDevices);
        const removedSerials = [];
        for (const prevSn of cachedSerials) {
          if (!nextSet.has(prevSn)) removedSerials.push(prevSn);
        }
        // Remove deleted/deauthorized devices from active local monitoring (device_state)
        try {
          const stateRows = db.prepare('SELECT device_serial FROM device_state').all();
          const deleteStateStmt = db.prepare('DELETE FROM device_state WHERE device_serial = ?');
          for (const row of stateRows) {
            const stateSn = String(row?.device_serial || '').trim().toUpperCase();
            if (stateSn && !nextSet.has(stateSn)) {
              deleteStateStmt.run(row.device_serial);
              if (!removedSerials.includes(stateSn)) removedSerials.push(stateSn);
            }
          }
        } catch {
          // ignore if device_state not initialized
        }
        if (removedSerials.length > 0) {
          logger.info('Removed deauthorized/deleted biometric device(s) from local GymOS Connect monitoring', {
            removedSerials,
          });
        }
        cachedSerials = nextSet;
        cloudSyncedOnce = true;
        lastSyncAt = new Date().toISOString();
        lastError = null;
        logger.debug('Refreshed authorized device registry from Render', {
          count: cachedSerials.size,
        });
        return true;
      } catch (err) {
        lastError = err.message;
        logger.warn('Failed to parse/refresh device registry from Render', { error: err.message });
        return false;
      } finally {
        inFlightRefresh = null;
      }
    })();
    return inFlightRefresh;
  }

  function isSerialAuthorized(sn) {
    const norm = String(sn || '').trim().toUpperCase();
    if (!norm) return false;
    if (cloudSyncedOnce || cachedSerials.size > 0) {
      return cachedSerials.has(norm);
    }
    if (bootstrapSerials.size > 0) {
      return bootstrapSerials.has(norm);
    }
    return false;
  }

  async function refreshIfNeededForUnknown(sn) {
    if (isSerialAuthorized(sn)) return true;
    const minCooldown = settings.registryMissCooldownMs ?? 5000;
    if (Date.now() - lastAttemptMs >= minCooldown) {
      await refreshNow();
    }
    return isSerialAuthorized(sn);
  }

  function start() {
    refreshNow().catch(() => {});
    if (pollTimer) clearInterval(pollTimer);
    const intervalMs = settings.deviceRegistryPollIntervalMs || 60000;
    pollTimer = setInterval(() => {
      refreshNow().catch(() => {});
    }, intervalMs);
    if (typeof pollTimer.unref === 'function') {
      pollTimer.unref();
    }
  }

  function stop() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function getRegistryStatus() {
    return {
      source: cloudSyncedOnce ? 'cloud' : cachedSerials.size > 0 ? 'sqlite_cache' : 'bootstrap_env',
      cloudSyncedOnce,
      authorizedSerials: Array.from(cachedSerials.size > 0 || cloudSyncedOnce ? cachedSerials : bootstrapSerials),
      lastSyncAt,
      lastError,
    };
  }

  return {
    start,
    stop,
    refreshNow,
    refreshIfNeededForUnknown,
    isSerialAuthorized,
    getRegistryStatus,
  };
}

module.exports = {
  createDeviceRegistry,
};
