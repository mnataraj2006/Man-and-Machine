const { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, nativeImage, clipboard, Notification } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const credentialStore = require('../bridge/src/config/credentialStore');
const networkUtils = require('../bridge/src/config/networkUtils');
const { openDatabase, checkDatabaseHealth } = require('../bridge/src/storage/database');
const { createEventQueue } = require('../bridge/src/storage/eventQueue');
const { computeDeviceConnectivity } = require('../bridge/src/monitoring/deviceStatus');

let mainWindow = null;
let tray = null;
let isQuitting = false;

const APP_VERSION = require('../package.json').version;

function createTrayIcon() {
  // 16x16 minimal PNG (GymOS crimson-slate badge)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="7" fill="#0F172A"/>
    <path d="M8 16h4l3-6 4 12 3-6h4" stroke="#EF4444" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 10000);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json
    }
    return { ok: res.ok, status: res.status, json, text };
  } catch (err) {
    return { ok: false, status: 0, json: null, error: err.message };
  } finally {
    clearTimeout(timeout);
  }
}

function getLocalBridgeHealth(port = 8081) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/health`, { timeout: 2500 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve({ reachable: true, statusCode: res.statusCode, data: parsed });
        } catch {
          resolve({ reachable: false, statusCode: res.statusCode, data: null });
        }
      });
    });
    req.on('error', (err) => resolve({ reachable: false, statusCode: 0, error: err.message }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ reachable: false, statusCode: 0, error: 'Timeout' });
    });
  });
}

function readLocalSqliteSnapshot() {
  const paths = credentialStore.getPaths();
  if (!fs.existsSync(paths.sqlitePath)) {
    return {
      exists: false,
      queue: { pending: 0, processing: 0, delivered: 0, failed: 0, oldestPendingAt: null, lastDeliveredAt: null },
      todaySyncedCount: 0,
      devices: [],
      activity: [],
      dbHealth: { ok: false, integrityOk: false, diskFreeBytes: null, diskLowWarning: false },
    };
  }
  const db = openDatabase(paths.sqlitePath);
  try {
    const queue = createEventQueue(db);
    return {
      exists: true,
      queue: queue.getQueueStats(),
      todaySyncedCount: queue.getTodaySyncedCount(),
      devices: queue.getDeviceStates(),
      activity: queue.getRecentActivity(50),
      dbHealth: checkDatabaseHealth(db, paths.sqlitePath),
    };
  } finally {
    db.close();
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServiceState(serviceName, targetState, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const svc = networkUtils.getWindowsServiceStatus(serviceName);
    if (svc.state === targetState) return svc;
    await sleep(500);
  }
  return networkUtils.getWindowsServiceStatus(serviceName);
}

async function waitForBridgeHealth(port = 8081, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const h = await getLocalBridgeHealth(port);
    if (h.reachable && h.statusCode === 200) return h;
    await sleep(500);
  }
  return getLocalBridgeHealth(port);
}

function isAccessDeniedError(err) {
  const combined = [err?.stdout, err?.stderr, err?.message]
    .map((v) => (Buffer.isBuffer(v) ? v.toString('utf8') : String(v || '')))
    .join('\n')
    .toLowerCase();
  return combined.includes('access is denied') || /\bfailed\s+5\b/.test(combined) || err?.status === 5;
}

function runElevatedServiceRestart(serviceName = 'GymOSConnectBridge') {
  const script = [
    `$svc = '${serviceName}'`,
    `sc.exe stop $svc | Out-Null`,
    `$deadline = (Get-Date).AddSeconds(15)`,
    `while ((Get-Date) -lt $deadline) {`,
    `  $q = (sc.exe query $svc | Out-String)`,
    `  if ($q -match 'STATE\\s*:\\s*1\\s+STOPPED') { break }`,
    `  Start-Sleep -Milliseconds 500`,
    `}`,
    `sc.exe start $svc | Out-Null`,
  ].join('; ');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded}'`,
    ],
    { windowsHide: true, timeout: 45000 }
  );
}

async function restartWindowsService(port = 8081) {
  if (process.platform !== 'win32') {
    return { ok: false, message: 'Windows Service control is only available on Windows.' };
  }
  const serviceName = 'GymOSConnectBridge';
  const svc = networkUtils.getWindowsServiceStatus(serviceName);
  if (!svc.installed) {
    return { ok: false, message: 'GymOSConnectBridge service is not installed on this machine.' };
  }

  let usedElevation = false;
  try {
    if (svc.running || svc.state === 'TRANSITIONING') {
      try {
        execFileSync('sc.exe', ['stop', serviceName], { windowsHide: true, timeout: 10000 });
      } catch (stopErr) {
        if (isAccessDeniedError(stopErr)) {
          throw stopErr;
        }
        // Ignore ALREADY_STOPPED (1062) or STOP_PENDING (1061) while polling
      }
      const afterStop = await waitForServiceState(serviceName, 'STOPPED', 15000);
      if (afterStop.state !== 'STOPPED') {
        return {
          ok: false,
          message: `Service did not stop within 15s (current state: ${afterStop.statusText}).`,
        };
      }
    }

    try {
      execFileSync('sc.exe', ['start', serviceName], { windowsHide: true, timeout: 10000 });
    } catch (startErr) {
      if (isAccessDeniedError(startErr)) {
        throw startErr;
      }
      const msg = [startErr?.stdout, startErr?.stderr, startErr?.message]
        .map((v) => (Buffer.isBuffer(v) ? v.toString('utf8') : String(v || '')))
        .join(' ')
        .trim();
      return { ok: false, message: msg || 'Failed to start GymOSConnectBridge service.' };
    }
  } catch (err) {
    if (!isAccessDeniedError(err)) {
      const msg = [err?.stdout, err?.stderr, err?.message]
        .map((v) => (Buffer.isBuffer(v) ? v.toString('utf8') : String(v || '')))
        .join(' ')
        .trim();
      return { ok: false, message: msg || 'Failed to restart GymOSConnectBridge service.' };
    }
    try {
      usedElevation = true;
      runElevatedServiceRestart(serviceName);
    } catch (uacErr) {
      const uacMsg = String(uacErr?.message || '');
      const canceled = uacMsg.toLowerCase().includes('canceled by the user') || uacMsg.toLowerCase().includes('cancelled');
      return {
        ok: false,
        message: canceled
          ? 'Administrator approval (UAC) was cancelled. Approve the prompt or restart GymOSConnectBridge in Windows Services (services.msc).'
          : `Elevated service restart failed: ${uacMsg || 'Access denied.'}`,
      };
    }
  }

  const finalSvc = await waitForServiceState(serviceName, 'RUNNING', 15000);
  if (!finalSvc.running) {
    return {
      ok: false,
      message: `Service did not reach RUNNING state after restart (state: ${finalSvc.statusText}).`,
    };
  }

  const health = await waitForBridgeHealth(port, 15000);
  if (!health.reachable || health.statusCode !== 200) {
    return {
      ok: false,
      message: `Service is RUNNING, but local bridge health check on port ${port} failed (${health.error || `HTTP ${health.statusCode}`}).`,
    };
  }

  return {
    ok: true,
    elevated: usedElevation,
    message: `Background service restarted and verified healthy on port ${port}.`,
  };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 960,
    minHeight: 640,
    title: 'GymOS Connect',
    backgroundColor: '#F3F4F6',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  // Prevent arbitrary navigation or popups inside privileged Electron window
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function refreshTrayMenu(localReachable = null, sqliteSnap = null) {
  if (!tray) return;
  const cfg = credentialStore.loadConfig();
  const svc = networkUtils.getWindowsServiceStatus('GymOSConnectBridge');
  const snap = sqliteSnap || readLocalSqliteSnapshot();
  const healthLabel = !cfg.paired
    ? 'Setup Required'
    : svc.running || localReachable
      ? 'Background Bridge: Running'
      : 'Background Bridge: Stopped';
  const syncLabel = `Sync Queue: ${snap.queue?.pending || 0} pending • ${snap.todaySyncedCount || 0} today`;

  const menu = Menu.buildFromTemplate([
    { label: `GymOS Connect v${APP_VERSION}`, enabled: false },
    { label: healthLabel, enabled: false },
    { label: syncLabel, enabled: false },
    { type: 'separator' },
    {
      label: 'Open GymOS Connect',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Synchronization Status',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('navigate-tab', 'sync');
        }
      },
    },
    {
      label: 'Run Diagnostics',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('navigate-tab', 'diagnostics');
        }
      },
    },
    {
      label: 'Open GymOS Web Dashboard',
      click: () => {
        const current = credentialStore.loadConfig();
        const base = current.dashboardUrl || 'https://manandmachine.in';
        shell.openExternal(base);
      },
    },
    { type: 'separator' },
    {
      label: 'About GymOS Connect',
      click: () => {
        dialog.showMessageBox({
          type: 'info',
          title: 'About GymOS Connect',
          message: `GymOS Connect v${APP_VERSION}`,
          detail: 'Local biometric bridge and offline synchronization service for GymOS.\n\nClosing the desktop window keeps the Windows background service running.',
        });
      },
    },
    {
      label: 'Exit Desktop Interface (Service Keeps Running)',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function setupTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('GymOS Connect — Biometric Bridge');
  refreshTrayMenu();
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function registerIpcHandlers() {
  ipcMain.handle('get-state', async () => {
    const config = credentialStore.loadConfig();
    const paths = credentialStore.getPaths();
    const adapters = networkUtils.detectNetworkAdapters();
    const recommendedAdapter = adapters.find((a) => a.recommended) || adapters[0] || null;
    const selectedAdapter =
      adapters.find((a) => config.lastKnownIp && a.address === config.lastKnownIp) || recommendedAdapter;
    const serviceStatus = networkUtils.getWindowsServiceStatus('GymOSConnectBridge');
    const legacyServiceStatus = networkUtils.getWindowsServiceStatus('ManAndMachineADMSBridge');
    const firewallStatus = networkUtils.getFirewallRuleStatus('GymOS Connect ADMS');
    const localHealth = await getLocalBridgeHealth(config.bridgePort || 8081);
    const sqlite = readLocalSqliteSnapshot();
    const serviceDiagnostics = networkUtils.readServiceStartupDiagnostics(paths.logsDir);

    const cloudUrl = (config.cloudUrl || credentialStore.DEFAULT_PRODUCTION_CLOUD_URL).replace(/\/+$/, '');
    const cloudPing = await fetchJson(`${cloudUrl}/api/health`, { timeoutMs: 4000 });
    const cloudHealth = {
      reachable: cloudPing.ok,
      statusCode: cloudPing.status,
      error: cloudPing.ok ? null : (cloudPing.error || `HTTP ${cloudPing.status || 0}`),
    };

    const ipChanged = Boolean(
      config.lastKnownIp &&
      recommendedAdapter &&
      !adapters.some((a) => a.address === config.lastKnownIp)
    );

    return {
      appVersion: APP_VERSION,
      config,
      adapters,
      selectedAdapter,
      selectedIp: selectedAdapter?.address || '127.0.0.1',
      recommendedIp: recommendedAdapter?.address || '127.0.0.1',
      ipChanged,
      serviceStatus,
      legacyServiceStatus,
      serviceDiagnostics,
      firewallStatus,
      localHealth,
      cloudHealth,
      sqlite,
    };
  });

  ipcMain.handle('pair-gym', async (_event, payload = {}) => {
    const config = credentialStore.loadConfig();
    const cloudUrl = (config.cloudUrl || credentialStore.DEFAULT_PRODUCTION_CLOUD_URL).replace(/\/+$/, '');
    const adapters = networkUtils.detectNetworkAdapters();
    const primary = adapters.find((a) => a.recommended) || adapters[0];

    const res = await fetchJson(`${cloudUrl}/api/bridge/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: String(payload.pairingCode || '').trim(),
        computerName: String(payload.computerName || os.hostname()).trim(),
        hostName: os.hostname(),
        osInfo: `${os.type()} ${os.release()} (${os.arch()})`,
        installationId: config.installationId,
        softwareVersion: APP_VERSION,
        installerVersion: APP_VERSION,
        localIp: primary?.address || '',
        bridgePort: config.bridgePort || 8081,
      }),
    });

    if (!res.ok || !res.json?.success) {
      return {
        success: false,
        message: res.json?.message || res.error || `Pairing failed (HTTP ${res.status}).`,
      };
    }

    credentialStore.saveCredential(res.json.bridgeCredential);
    const saved = credentialStore.saveConfig({
      paired: true,
      bridgeId: res.json.bridgeId,
      bridgeName: res.json.bridge?.bridgeName || payload.computerName || os.hostname(),
      tenant: res.json.tenant,
      branch: res.json.branch,
      replacesBridgeId: res.json.replacesBridgeId || null,
      lastKnownIp: primary?.address || '',
      pairedAt: new Date().toISOString(),
    });

    // Ensure SQLite exists and log pairing activity
    const paths = credentialStore.ensureDirectories();
    const db = openDatabase(paths.sqlitePath);
    try {
      const q = createEventQueue(db);
      q.logActivity('PAIRING', 'INFO', `Paired with ${res.json.tenant?.name} — ${res.json.branch?.name}.`);
    } finally {
      db.close();
    }

    // Attempt to start/restart background service if installed
    await restartWindowsService(config.bridgePort || 8081).catch(() => {});

    return {
      success: true,
      config: saved,
      assignedDevices: res.json.assignedDevices || [],
      replacesBridgeId: res.json.replacesBridgeId || null,
    };
  });

  ipcMain.handle('detect-network', async (_event, port = 8081) => {
    const adapters = networkUtils.detectNetworkAdapters();
    const portCheck = await networkUtils.checkPortAvailable(Number(port) || 8081);
    const serviceStatus = networkUtils.getWindowsServiceStatus('GymOSConnectBridge');
    const firewallStatus = networkUtils.getFirewallRuleStatus('GymOS Connect ADMS');
    const localHealth = await getLocalBridgeHealth(Number(port) || 8081);
    return {
      adapters,
      portCheck,
      serviceStatus,
      firewallStatus,
      localHealth,
    };
  });

  ipcMain.handle('save-settings', async (_event, payload = {}) => {
    const next = {};
    if (payload.bridgeName) next.bridgeName = String(payload.bridgeName).trim().slice(0, 80);
    if (Number.isFinite(Number(payload.bridgePort))) {
      const p = Number(payload.bridgePort);
      if (p >= 1024 && p <= 65535) next.bridgePort = p;
    }
    if (payload.selectedAdapterIp) next.lastKnownIp = String(payload.selectedAdapterIp).trim();
    if (typeof payload.notificationsEnabled === 'boolean') {
      next.notificationsEnabled = payload.notificationsEnabled;
    }
    if (payload.notificationPrefs && typeof payload.notificationPrefs === 'object') {
      next.notificationPrefs = {
        checkIn: payload.notificationPrefs.checkIn !== false,
        checkOut: payload.notificationPrefs.checkOut !== false,
        deviceOffline: payload.notificationPrefs.deviceOffline !== false,
        syncFailure: payload.notificationPrefs.syncFailure !== false,
      };
    }
    if (typeof payload.launchAtStartup === 'boolean') {
      next.launchAtStartup = payload.launchAtStartup;
      if (process.platform === 'win32' && app.isPackaged) {
        try {
          app.setLoginItemSettings({ openAtLogin: payload.launchAtStartup });
        } catch {
          // ignore if restricted
        }
      }
    }
    const saved = credentialStore.saveConfig(next);
    refreshTrayMenu();
    return { success: true, config: saved };
  });

  ipcMain.handle('copy-text', async (_event, text) => {
    clipboard.writeText(String(text || ''));
    return { ok: true };
  });

  ipcMain.handle('get-sync-status', async () => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    const sqlite = readLocalSqliteSnapshot();
    const localHealth = await getLocalBridgeHealth(config.bridgePort || 8081);

    let cloudDiag = null;
    let migrationSessions = [];
    if (config.paired && secret) {
      const cloudUrl = (config.cloudUrl || credentialStore.DEFAULT_PRODUCTION_CLOUD_URL).replace(/\/+$/, '');
      const [diagRes, migRes] = await Promise.all([
        fetchJson(`${cloudUrl}/api/bridge/diagnostics`, { headers: { 'x-adms-secret': secret }, timeoutMs: 6000 }),
        fetchJson(`${cloudUrl}/api/bridge/migration/sessions`, { headers: { 'x-adms-secret': secret }, timeoutMs: 6000 }),
      ]);
      if (diagRes.ok) cloudDiag = diagRes.json;
      if (migRes.ok) migrationSessions = migRes.json?.sessions || [];
    }

    const localMap = new Map((sqlite.devices || []).map((d) => [String(d.deviceSerial || '').toUpperCase(), d]));
    const nowMs = Date.now();
    const mergedDevices = (cloudDiag?.devices || []).map((d) => {
      const local = localMap.get(String(d.serialNumber || '').toUpperCase()) || null;
      return {
        ...d,
        ...computeDeviceConnectivity(d, local, nowMs),
      };
    });

    return {
      localHealth,
      sqlite,
      devices: mergedDevices,
      migrationSessions,
    };
  });

  ipcMain.handle('get-logs', async () => {
    const paths = credentialStore.getPaths();
    const redactLine = (line) =>
      String(line || '')
        .replace(/mmb_[A-Za-z0-9_-]+/g, '[REDACTED_CREDENTIAL]')
        .replace(/"x-adms-secret"\s*:\s*"[^"]*"/gi, '"x-adms-secret":"[REDACTED]"')
        .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');

    const readTail = (filePath, maxLines = 80) => {
      if (!fs.existsSync(filePath)) return [];
      try {
        const lines = fs.readFileSync(filePath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
        return lines.slice(-maxLines).map(redactLine);
      } catch {
        return [];
      }
    };

    const todayStr = new Date().toISOString().slice(0, 10);
    return {
      logsDir: paths.logsDir,
      wrapperLog: readTail(path.join(paths.logsDir, 'GymOS-Connect-Service.wrapper.log'), 60),
      startupErrors: readTail(path.join(paths.logsDir, 'startup-error.log'), 40),
      bridgeLog: readTail(path.join(paths.logsDir, `bridge-${todayStr}.log`), 80),
    };
  });

  ipcMain.handle('list-devices', async () => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    if (!config.paired || !secret) {
      return { success: false, devices: [], supportedModels: [], message: 'Bridge is not paired.' };
    }
    const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
    const res = await fetchJson(`${cloudUrl}/api/bridge/devices`, {
      method: 'GET',
      headers: { 'x-adms-secret': secret },
    });
    const sqlite = readLocalSqliteSnapshot();
    const localMap = new Map(sqlite.devices.map((d) => [String(d.deviceSerial || '').toUpperCase(), d]));
    const nowMs = Date.now();
    const cloudDevices = res.json?.devices || [];
    const devices = cloudDevices.map((d) => {
      const local = localMap.get(String(d.serialNumber || '').toUpperCase()) || null;
      return {
        ...d,
        ...computeDeviceConnectivity(d, local, nowMs),
      };
    });
    return {
      success: Boolean(res.ok),
      cloudOffline: !res.ok,
      devices,
      supportedModels: res.json?.supportedModels || [],
      message: res.json?.message || res.error || '',
    };
  });

  ipcMain.handle('discover-device-users', async (_event, deviceId) => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    if (!config.paired || !secret) return { success: false, message: 'Bridge is not paired.' };
    const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
    const res = await fetchJson(`${cloudUrl}/api/bridge/devices/${encodeURIComponent(deviceId)}/discover-users`, {
      method: 'POST',
      headers: { 'x-adms-secret': secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    return { success: Boolean(res.ok), ...(res.json || {}), message: res.json?.message || res.error || '' };
  });

  ipcMain.handle('get-discovered-users', async (_event, deviceId) => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    if (!config.paired || !secret) return { success: false, users: [], message: 'Bridge is not paired.' };
    const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
    const res = await fetchJson(`${cloudUrl}/api/bridge/devices/${encodeURIComponent(deviceId)}/discovered-users`, {
      method: 'GET',
      headers: { 'x-adms-secret': secret },
    });
    return { success: Boolean(res.ok), ...(res.json || {}), message: res.json?.message || res.error || '' };
  });

  ipcMain.handle('list-migration-sessions', async () => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    if (!config.paired || !secret) return { success: false, sessions: [] };
    const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
    const res = await fetchJson(`${cloudUrl}/api/bridge/migration/sessions`, {
      method: 'GET',
      headers: { 'x-adms-secret': secret },
    });
    return { success: Boolean(res.ok), sessions: res.json?.sessions || [] };
  });

  ipcMain.handle('submit-discovered-users', async (_event, { sessionId, deviceId, users }) => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    if (!config.paired || !secret) return { success: false, message: 'Bridge is not paired.' };
    const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
    const res = await fetchJson(`${cloudUrl}/api/bridge/migration/sessions/${encodeURIComponent(sessionId)}/device-users`, {
      method: 'POST',
      headers: { 'x-adms-secret': secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, users }),
    });
    return { success: Boolean(res.ok), ...(res.json || {}), message: res.json?.message || res.error || '' };
  });

  ipcMain.handle('register-device', async (_event, payload = {}) => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    if (!config.paired || !secret) {
      return { success: false, message: 'Pair this computer before registering devices.' };
    }
    const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
    const res = await fetchJson(`${cloudUrl}/api/bridge/devices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-adms-secret': secret,
      },
      body: JSON.stringify({
        deviceName: String(payload.deviceName || '').trim(),
        serialNumber: String(payload.serialNumber || '').trim().toUpperCase(),
        manufacturer: String(payload.manufacturer || 'eSSL').trim(),
        model: String(payload.model || 'X2008').trim(),
        devicePurpose: String(payload.devicePurpose || 'CHECK_IN').toUpperCase(),
        localIp: String(payload.localIp || '').trim(),
      }),
    });
    if (!res.ok || !res.json?.success) {
      return { success: false, message: res.json?.message || res.error || 'Failed to register device.' };
    }
    return { success: true, device: res.json.device, alreadyRegistered: Boolean(res.json.alreadyRegistered) };
  });

  ipcMain.handle('run-diagnostics', async () => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
    const port = config.bridgePort || 8081;
    const adapters = networkUtils.detectNetworkAdapters();
    const lanAdapters = adapters.filter((a) => a.recommended);
    const selectedAdapter =
      adapters.find((a) => config.lastKnownIp && a.address === config.lastKnownIp) || lanAdapters[0] || adapters[0] || null;

    const results = [];

    // 1. Windows service running
    const svc = networkUtils.getWindowsServiceStatus('GymOSConnectBridge');
    const legacySvc = networkUtils.getWindowsServiceStatus('ManAndMachineADMSBridge');
    const serviceDiag = networkUtils.readServiceStartupDiagnostics(credentialStore.getPaths().logsDir);
    results.push({
      key: 'service',
      label: '1. Windows Service Running',
      status: !svc.supported
        ? 'NOT_APPLICABLE'
        : svc.running
          ? 'PASSED'
          : svc.installed
            ? 'FAILED'
            : 'REQUIRES_MANUAL_ACTION',
      evidence: svc.running
        ? svc.statusText
        : serviceDiag.lastError
          ? `${svc.statusText} — Last error (${serviceDiag.source}): ${serviceDiag.lastError}`
          : svc.statusText,
      action: !svc.supported || svc.running
        ? ''
        : serviceDiag.hint
          ? serviceDiag.hint
          : svc.installed
            ? 'Click "Restart Service" or start GymOSConnectBridge in Windows Services (services.msc).'
            : 'Re-run the GymOS Connect installer as Administrator to register the Windows Service.',
    });

    // 2. Local database writable
    const paths = credentialStore.getPaths();
    let dbWritable = false;
    let dbWriteErr = '';
    try {
      credentialStore.ensureDirectories();
      fs.accessSync(paths.dataDir, fs.constants.W_OK);
      dbWritable = true;
    } catch (err) {
      dbWriteErr = err.message;
    }
    const sqlite = readLocalSqliteSnapshot();
    const dbOk = dbWritable && (!sqlite.exists || sqlite.dbHealth.ok);
    results.push({
      key: 'sqlite',
      label: '2. Local Database Writable',
      status: dbOk ? 'PASSED' : 'FAILED',
      evidence: !dbWritable
        ? `Database directory not writable: ${dbWriteErr}`
        : sqlite.exists && !sqlite.dbHealth.ok
          ? `SQLite integrity check failed: ${sqlite.dbHealth.error}`
          : sqlite.dbHealth.diskLowWarning
            ? `Database writable, but low disk space (<100 MB free).`
            : `Writable (${paths.sqlitePath}). Pending: ${sqlite.queue.pending}, Delivered today: ${sqlite.todaySyncedCount}.`,
      action: dbOk ? '' : 'Re-run the installer as Administrator to repair ProgramData folder permissions.',
    });

    // 3. LAN network available
    results.push({
      key: 'lan',
      label: '3. LAN Network Available',
      status: lanAdapters.length > 0 ? 'PASSED' : adapters.length > 0 ? 'REQUIRES_MANUAL_ACTION' : 'FAILED',
      evidence:
        lanAdapters.length > 0
          ? `${lanAdapters.length} local LAN adapter(s) detected (${lanAdapters.map((a) => `${a.name}: ${a.address}`).join(', ')}).`
          : adapters.length > 0
            ? `Only virtual/VPN adapters detected (${adapters.map((a) => a.address).join(', ')}).`
            : 'No active IPv4 network adapters detected.',
      action:
        lanAdapters.length > 0
          ? ''
          : 'Connect this PC to the same Wi-Fi or Ethernet router as your biometric device and disable guest/client isolation.',
    });

    // 4. Correct local IP selected
    const ipValid = Boolean(selectedAdapter && !selectedAdapter.virtual);
    results.push({
      key: 'local_ip',
      label: '4. Correct Local IP Selected',
      status: !selectedAdapter ? 'FAILED' : ipValid ? 'PASSED' : 'REQUIRES_MANUAL_ACTION',
      evidence: selectedAdapter
        ? `Selected ${selectedAdapter.address} (${selectedAdapter.name})${selectedAdapter.virtual ? ' — Virtual/VPN adapter' : ''}.`
        : 'No local IPv4 address selected.',
      action: ipValid
        ? ''
        : 'Open Network Setup (or Overview) and select your physical Wi-Fi or Ethernet LAN adapter.',
    });

    // 5. ADMS port listening
    const localHealth = await getLocalBridgeHealth(port);
    const portCheck = !localHealth.reachable ? await networkUtils.checkPortAvailable(port) : { available: true };
    results.push({
      key: 'listener',
      label: `5. ADMS Port ${port} Listening`,
      status: localHealth.reachable ? 'PASSED' : !portCheck.available ? 'FAILED' : 'REQUIRES_MANUAL_ACTION',
      evidence: localHealth.reachable
        ? `ADMS listener active on 0.0.0.0:${port} (local health HTTP ${localHealth.statusCode}).`
        : !portCheck.available
          ? legacySvc.running
            ? `Port ${port} is occupied by legacy service ManAndMachineADMSBridge.`
            : `The configured ADMS port ${port} is already in use by another application.`
          : `ADMS listener is not responding on port ${port} (${localHealth.error || 'offline'}).`,
      action: localHealth.reachable
        ? ''
        : !portCheck.available
          ? legacySvc.running
            ? 'Stop and disable the legacy ManAndMachineADMSBridge service (or re-run the GymOS Connect installer).'
            : `Free port ${port} or change ADMS Listening Port in Settings.`
          : 'Start the GymOS Connect background service.',
    });

    // 6. Windows Firewall configuration
    const fw = networkUtils.getFirewallRuleStatus('GymOS Connect ADMS');
    results.push({
      key: 'firewall',
      label: '6. Windows Firewall Configuration',
      status: !fw.supported ? 'NOT_APPLICABLE' : fw.configured ? 'PASSED' : 'REQUIRES_MANUAL_ACTION',
      evidence: fw.details,
      action: !fw.supported || fw.configured
        ? ''
        : 'The Windows Firewall may be blocking device communication. Re-run the installer as Administrator to create the inbound LAN rule.',
    });

    // 7. Cloud API reachable
    const healthRes = await fetchJson(`${cloudUrl}/api/health`, { timeoutMs: 6000 });
    results.push({
      key: 'cloud',
      label: '7. Cloud API Reachable',
      status: healthRes.ok ? 'PASSED' : 'FAILED',
      evidence: healthRes.ok
        ? `GymOS Cloud API reachable (${cloudUrl}, HTTP ${healthRes.status}).`
        : `Cloud API unreachable (${healthRes.error || `HTTP ${healthRes.status || 0}`}).`,
      action: healthRes.ok ? '' : 'Verify internet connectivity and DNS access to GymOS Cloud.',
    });

    // 8. Gym workspace pairing valid
    let diagRes = null;
    if (config.paired && secret) {
      diagRes = await fetchJson(`${cloudUrl}/api/bridge/diagnostics`, {
        headers: { 'x-adms-secret': secret },
      });
    }
    results.push({
      key: 'pairing',
      label: '8. Gym Workspace Pairing Valid',
      status: !config.paired ? 'REQUIRES_MANUAL_ACTION' : diagRes?.ok ? 'PASSED' : 'FAILED',
      evidence: !config.paired
        ? 'GymOS Connect is not paired with a gym workspace yet.'
        : diagRes?.ok
          ? `Paired with ${diagRes.json?.tenant?.name || 'Gym'} — ${diagRes.json?.branch?.name || 'Branch'} (${diagRes.json?.bridge?.bridgeId}).`
          : diagRes?.json?.message || 'The GymOS workspace pairing has expired, been revoked, or is invalid.',
      action: !config.paired || !diagRes?.ok
        ? 'Generate a new pairing code in GymOS Web Dashboard → Biometric Devices and re-pair this computer.'
        : '',
    });

    // 9. Registered biometric device authorized
    const devices = diagRes?.json?.devices || [];
    const activeDevices = devices.filter((d) => d.isActive !== false);
    results.push({
      key: 'devices_auth',
      label: '9. Registered Biometric Device Authorized',
      status: !config.paired || !diagRes?.ok
        ? 'NOT_APPLICABLE'
        : activeDevices.length > 0
          ? 'PASSED'
          : 'REQUIRES_MANUAL_ACTION',
      evidence: !config.paired || !diagRes?.ok
        ? 'Requires valid workspace pairing.'
        : activeDevices.length > 0
          ? `${activeDevices.length} authorized biometric device(s) assigned to this branch.`
          : 'No biometric devices registered for this branch yet.',
      action: activeDevices.length === 0 && config.paired && diagRes?.ok
        ? 'Register your eSSL X2008 serial number in the Devices tab or GymOS Web Dashboard.'
        : '',
    });

    // 10. Biometric device heartbeat received
    const localMap = new Map((sqlite.devices || []).map((sd) => [String(sd.deviceSerial || '').toUpperCase(), sd]));
    const nowMs = Date.now();
    const evaluatedDevices = activeDevices.map((d) => {
      const local = localMap.get(String(d.serialNumber || '').toUpperCase()) || null;
      return {
        ...d,
        ...computeDeviceConnectivity(d, local, nowMs),
      };
    });
    const onlineDevices = evaluatedDevices.filter((d) => d.status === 'ONLINE');
    const staleDevices = evaluatedDevices.filter((d) => d.status === 'OFFLINE');
    const seenDevices = evaluatedDevices.filter((d) => d.status === 'ONLINE' || d.status === 'OFFLINE');

    results.push({
      key: 'heartbeat',
      label: '10. Biometric Device Heartbeat Received',
      status: activeDevices.length === 0
        ? 'NOT_APPLICABLE'
        : onlineDevices.length > 0
          ? 'PASSED'
          : staleDevices.length > 0
            ? 'FAILED'
            : 'WAITING_FOR_DEVICE',
      evidence: activeDevices.length === 0
        ? 'No registered devices to monitor.'
        : onlineDevices.length > 0
          ? `${onlineDevices.length}/${activeDevices.length} device(s) ONLINE (latest heartbeat ${onlineDevices[0].heartbeatAgeSeconds}s ago, threshold ${onlineDevices[0].heartbeatTimeoutSeconds}s, cloud sync: ${onlineDevices[0].cloudSyncStatus}).`
          : staleDevices.length > 0
            ? `${staleDevices.length}/${activeDevices.length} device(s) OFFLINE — last heartbeat ${staleDevices[0].heartbeatAgeSeconds}s ago (exceeds ${staleDevices[0].heartbeatTimeoutSeconds}s threshold).`
            : 'The biometric device has not communicated with this computer yet.',
      action: activeDevices.length > 0 && onlineDevices.length === 0
        ? `On the biometric terminal, set ADMS Server IP to ${selectedAdapter?.address || 'this PC LAN IP'} and Port to ${port}, and ensure both are on the same LAN.`
        : '',
    });

    // 11. Attendance synchronization operational
    const totalDelivered = Number(sqlite.queue.delivered || 0) + Number(sqlite.todaySyncedCount || 0);
    results.push({
      key: 'sync',
      label: '11. Attendance Synchronization Operational',
      status: !config.paired || !diagRes?.ok
        ? 'NOT_APPLICABLE'
        : sqlite.queue.failed > 0
          ? 'FAILED'
          : seenDevices.length === 0
            ? 'WAITING_FOR_DEVICE'
            : totalDelivered === 0
              ? 'READY_NO_EVENTS'
              : 'PASSED',
      evidence: !config.paired || !diagRes?.ok
        ? 'Requires valid workspace pairing.'
        : totalDelivered === 0 && sqlite.queue.failed === 0
          ? `Ready — No attendance events received yet (Pending: ${sqlite.queue.pending}, Failed: ${sqlite.queue.failed}).`
          : `Pending: ${sqlite.queue.pending}, Failed: ${sqlite.queue.failed}, Delivered today: ${sqlite.todaySyncedCount}.`,
      action: sqlite.queue.failed > 0
        ? 'Review failed events in the Activity tab and verify cloud subscription entitlement.'
        : '',
    });

    return {
      ranAt: new Date().toISOString(),
      results,
    };
  });

  ipcMain.handle('export-diagnostics', async () => {
    const config = credentialStore.loadConfig();
    const sqlite = readLocalSqliteSnapshot();
    const adapters = networkUtils.detectNetworkAdapters();
    const sanitized = {
      exportedAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      bridgeId: config.bridgeId || null,
      bridgeName: config.bridgeName || null,
      tenant: config.tenant || null,
      branch: config.branch || null,
      bridgePort: config.bridgePort,
      adapters: adapters.map((a) => ({ name: a.name, address: a.address, recommended: a.recommended })),
      serviceStatus: networkUtils.getWindowsServiceStatus('GymOSConnectBridge'),
      firewallStatus: networkUtils.getFirewallRuleStatus('GymOS Connect ADMS'),
      sqliteQueue: sqlite.queue,
      todaySyncedCount: sqlite.todaySyncedCount,
      dbHealth: sqlite.dbHealth,
      devices: (sqlite.devices || []).map((sd) => ({
        deviceSerial: sd.deviceSerial,
        ...computeDeviceConnectivity({ serialNumber: sd.deviceSerial }, sd),
      })),
      recentActivity: sqlite.activity.slice(0, 30),
    };

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Sanitized GymOS Connect Diagnostics',
      defaultPath: `gymos-connect-diagnostics-${Date.now()}.json`,
      filters: [{ name: 'JSON Files', extensions: ['json'] }],
    });

    if (canceled || !filePath) return { success: false, canceled: true };
    fs.writeFileSync(filePath, JSON.stringify(sanitized, null, 2), 'utf8');
    return { success: true, filePath };
  });

  ipcMain.handle('restart-service', async () => {
    const cfg = credentialStore.loadConfig();
    return restartWindowsService(cfg.bridgePort || 8081);
  });

  ipcMain.handle('complete-replacement', async (_event, revokeOldBridge = true) => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    if (!config.paired || !secret) return { success: false, message: 'Not paired.' };
    const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
    const res = await fetchJson(`${cloudUrl}/api/bridge/migration/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-adms-secret': secret },
      body: JSON.stringify({ revokeOldBridge: Boolean(revokeOldBridge) }),
    });
    if (res.ok && res.json?.success) {
      credentialStore.saveConfig({ replacesBridgeId: null });
    }
    return res.json || { success: false, message: res.error || 'Migration failed.' };
  });

  ipcMain.handle('disconnect-bridge', async () => {
    const config = credentialStore.loadConfig();
    const secret = credentialStore.loadCredential();
    if (config.paired && secret) {
      const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
      await fetchJson(`${cloudUrl}/api/bridge/disconnect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-adms-secret': secret },
        body: JSON.stringify({}),
      }).catch(() => {});
    }
    const cleared = credentialStore.clearPairing();
    return { success: true, config: cleared };
  });

  ipcMain.handle('check-updates', async () => {
    const config = credentialStore.loadConfig();
    const cloudUrl = config.cloudUrl.replace(/\/+$/, '');
    const res = await fetchJson(`${cloudUrl}/api/bridge/updates/latest`);
    if (!res.ok || !res.json?.release) {
      return { success: false, message: res.error || 'Unable to reach update server.' };
    }
    const rel = res.json.release;
    return {
      success: true,
      currentVersion: APP_VERSION,
      latestVersion: rel.version,
      updateAvailable: rel.version !== APP_VERSION,
      signed: Boolean(rel.signed),
      autoUpdateEnabled: Boolean(rel.autoUpdateEnabled),
      release: rel,
    };
  });

  ipcMain.handle('open-external', async (_event, targetUrl) => {
    try {
      const parsed = new URL(String(targetUrl || ''));
      if (!['https:', 'http:'].includes(parsed.protocol)) {
        return { success: false, message: 'Only HTTP/HTTPS URLs are allowed.' };
      }
      await shell.openExternal(parsed.toString());
      return { success: true };
    } catch {
      return { success: false, message: 'Invalid URL.' };
    }
  });
}

let lastNotifiedActivityId = 0;
let lastNotificationSentAt = 0;

function startNotificationWatcher() {
  if (!Notification.isSupported()) return;
  try {
    const snap = readLocalSqliteSnapshot();
    if (snap.activity?.length > 0) {
      lastNotifiedActivityId = Number(snap.activity[0].id || 0);
    }
  } catch {
    // ignore
  }

  const timer = setInterval(() => {
    try {
      const cfg = credentialStore.loadConfig();
      if (!cfg.paired || cfg.notificationsEnabled === false) return;
      const prefs = cfg.notificationPrefs || { checkIn: true, checkOut: true, deviceOffline: true, syncFailure: true };
      const snap = readLocalSqliteSnapshot();
      refreshTrayMenu(null, snap);
      const newest = (snap.activity || []).filter((a) => Number(a.id || 0) > lastNotifiedActivityId);
      if (newest.length === 0) return;

      lastNotifiedActivityId = Math.max(...newest.map((a) => Number(a.id || 0)));
      const now = Date.now();
      if (now - lastNotificationSentAt < 6000) return; // Prevent excessive notification stacking

      const item = newest[0];
      const msg = String(item.message || '');
      const cat = String(item.category || '').toUpperCase();
      const isCheckIn = msg.toLowerCase().includes('check-in') || msg.toLowerCase().includes('checkin');
      const isCheckOut = msg.toLowerCase().includes('check-out') || msg.toLowerCase().includes('checkout');
      const isError = String(item.level || '').toUpperCase() === 'ERROR';

      if ((isCheckIn && !prefs.checkIn) || (isCheckOut && !prefs.checkOut) || (isError && !prefs.syncFailure)) {
        return;
      }
      if (!isCheckIn && !isCheckOut && cat !== 'ATTLOG' && !isError) return;

      lastNotificationSentAt = now;
      const title = isCheckIn
        ? 'Member Check-In'
        : isCheckOut
          ? 'Member Check-Out'
          : isError
            ? 'GymOS Connect Alert'
            : 'Attendance Event';
      new Notification({ title, body: msg.slice(0, 180) }).show();
    } catch {
      // ignore transient SQLite read locks
    }
  }, 10000);
  if (typeof timer.unref === 'function') timer.unref();
}

app.whenReady().then(() => {
  registerIpcHandlers();
  setupTray();
  createWindow();
  startNotificationWatcher();
});

app.on('window-all-closed', () => {
  // Keep tray active; closing window never stops the Windows background service
  if (process.platform !== 'win32' && !tray) {
    app.quit();
  }
});
