const api = window.gymosConnect;

const state = {
  data: null,
  devices: [],
  pendingDevices: [],
  supportedModels: [],
  syncData: null,
  diagnostics: null,
  logsData: null,
  showAdvancedLogs: false,
  selectedDeviceDetail: null,
  discoveredUsers: [],
  discoveryDeviceId: '',
  discoveryStatusMsg: '',
  migrationSessions: [],
  activityFilter: { category: 'ALL', level: 'ALL', search: '', date: '' },
  activeTab: 'overview',
  wizardStep: 1,
  networkCheck: null,
  busy: false,
  error: '',
  notice: '',
};

const el = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtTime(val) {
  if (!val) return 'Never';
  try {
    return new Date(val).toLocaleString();
  } catch {
    return String(val);
  }
}

function formatCheckStatus(status) {
  switch (status) {
    case 'PASSED': return 'Passed';
    case 'READY_NO_EVENTS': return 'Ready — No attendance events';
    case 'FAILED': return 'Failed';
    case 'WAITING_FOR_DEVICE': return 'Waiting for device';
    case 'REQUIRES_MANUAL_ACTION': return 'Action required';
    case 'NOT_APPLICABLE': return 'Not applicable';
    default: return String(status || 'Unknown');
  }
}

function formatDeviceStatus(status) {
  switch (status) {
    case 'ONLINE': return 'ONLINE';
    case 'OFFLINE': return 'OFFLINE';
    case 'NEVER_CONNECTED': return 'NEVER CONNECTED';
    case 'CONFIGURATION_REQUIRED': return 'CONFIGURATION REQUIRED';
    case 'DISABLED': return 'DISABLED';
    case 'REPLACED': return 'REPLACED';
    default: return String(status || 'OFFLINE');
  }
}

function showError(msg) {
  state.error = msg || '';
  const box = el('banner-error');
  if (state.error) {
    box.textContent = state.error;
    box.classList.remove('hidden');
  } else {
    box.classList.add('hidden');
  }
}

function showNotice(msg) {
  state.notice = msg || '';
  const box = el('banner-notice');
  if (state.notice) {
    box.textContent = state.notice;
    box.classList.remove('hidden');
    setTimeout(() => {
      if (state.notice === msg) {
        state.notice = '';
        box.classList.add('hidden');
      }
    }, 3500);
  } else {
    box.classList.add('hidden');
  }
}

async function copyValue(val, label = 'Value') {
  await api.copyText(String(val || ''));
  showNotice(`${label} copied to clipboard.`);
}

let refreshInFlight = null;

async function refreshState() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    state.data = await api.getState();
    if (state.data?.config?.paired) {
      const [devRes, syncRes] = await Promise.all([
        api.listDevices().catch(() => ({ cloudOffline: true, devices: [], pendingDevices: [], supportedModels: [] })),
        api.getSyncStatus().catch(() => null),
      ]);
      if (Array.isArray(devRes.devices) && (devRes.devices.length > 0 || !devRes.cloudOffline)) {
        state.devices = devRes.devices;
      } else if (devRes.cloudOffline && state.devices.length > 0 && state.data?.sqlite?.devices) {
        const localMap = new Map(state.data.sqlite.devices.map((sd) => [String(sd.deviceSerial || '').toUpperCase(), sd]));
        const nowMs = Date.now();
        state.devices = state.devices.map((dev) => {
          const local = localMap.get(String(dev.serialNumber || '').toUpperCase());
          if (!local) return dev;
          const hb = local.lastHeartbeatAt || local.lastSeenAt;
          const timeoutMs = Math.max(Number(dev.heartbeatTimeoutSeconds) || 180, 300) * 1000;
          const isOnline = hb && (nowMs - Date.parse(hb)) <= timeoutMs;
          return {
            ...dev,
            status: isOnline ? 'ONLINE' : 'OFFLINE',
            effectiveStatus: isOnline ? 'ONLINE' : 'OFFLINE',
            localLastSeenAt: local.lastSeenAt || dev.localLastSeenAt,
            localLastHeartbeatAt: local.lastHeartbeatAt || dev.localLastHeartbeatAt,
            lastHeartbeatAt: hb || dev.lastHeartbeatAt,
            detectedIp: local.lastIp || dev.detectedIp || '',
            cloudSyncStatus: local.lastCloudError ? 'ERROR' : 'PENDING',
          };
        });
      }
      state.pendingDevices = devRes.pendingDevices || [];
      state.supportedModels = devRes.supportedModels || [];
      state.syncData = syncRes;
    }
    render();
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

function renderShellStatus() {
  const d = state.data;
  if (!d) return;
  el('sidebar-version').textContent = `v${d.appVersion}`;
  const isPaired = Boolean(d.config?.paired);

  const nav = el('sidebar-nav');
  const wiz = el('wizard-progress');
  if (!isPaired || state.wizardStep > 1) {
    if (!isPaired) {
      nav.classList.add('hidden');
      wiz.classList.remove('hidden');
    } else {
      nav.classList.remove('hidden');
      wiz.classList.add('hidden');
    }
  } else {
    nav.classList.remove('hidden');
    wiz.classList.add('hidden');
  }

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });
  document.querySelectorAll('.wizard-step').forEach((stepEl) => {
    const s = Number(stepEl.dataset.step);
    stepEl.classList.toggle('active', s === state.wizardStep);
    stepEl.classList.toggle('done', s < state.wizardStep);
  });

  const pairedSummary = el('sidebar-paired-summary');
  pairedSummary.textContent = isPaired
    ? `${d.config.tenant?.name || 'Gym'} — ${d.config.branch?.name || 'Branch'}`
    : 'Computer not paired';

  const cloudReachable = d.cloudHealth ? d.cloudHealth.reachable : d.localHealth?.data?.cloud?.reachable;
  const pill = el('sidebar-status-pill');
  pill.className = 'status-pill';
  if (!isPaired) {
    pill.textContent = 'Setup Required';
    pill.classList.add('warn');
  } else if (!d.localHealth?.reachable) {
    pill.textContent = 'Service Offline';
    pill.classList.add('err');
  } else if (cloudReachable === false) {
    pill.textContent = 'Cloud Offline';
    pill.classList.add('warn');
  } else {
    pill.textContent = 'Connected';
    pill.classList.add('ok');
  }

  // Persistent bottom status bar
  const dot = el('bar-service-dot');
  dot.className = 'status-dot';
  if (d.localHealth?.reachable) dot.classList.add('ok');
  else if (d.serviceStatus?.installed) dot.classList.add('err');
  else dot.classList.add('warn');

  el('bar-service-text').textContent = `Background Service: ${d.serviceStatus?.statusText || 'Unknown'}${d.localHealth?.reachable ? ' (Listening)' : ''}`;
  el('bar-cloud-text').textContent = `Cloud: ${cloudReachable === true ? 'Connected' : cloudReachable === false ? 'Offline' : 'Unknown'}`;
  el('bar-endpoint-text').textContent = `Listener: ${d.selectedIp || d.recommendedIp || '127.0.0.1'}:${d.config?.bridgePort || 8081}`;
  el('bar-gym-text').textContent = isPaired ? (d.config.bridgeName || 'GymOS Connect') : 'Not Paired';

  const warnBox = el('banner-warning');
  if (d.ipChanged) {
    warnBox.textContent = `Local IP changed from ${d.config.lastKnownIp} to ${d.recommendedIp}. Update your biometric device ADMS Server IP or reserve this IP in your router.`;
    warnBox.classList.remove('hidden');
  } else {
    warnBox.classList.add('hidden');
  }
}

function renderOnboarding() {
  const d = state.data;
  const container = el('view-container');
  const step = state.wizardStep;
  el('page-title').textContent = 'GymOS Connect Setup';
  el('page-subtitle').textContent = `Step ${step} of 4 — Guided configuration`;

  // Step 1: Welcome & Gym Pairing
  if (step === 1) {
    container.innerHTML = `
      <div class="card">
        <h2>Welcome to GymOS Connect</h2>
        <p>GymOS Connect links your local biometric attendance terminals (such as eSSL X2008 / ZKTeco ADMS) to your GymOS cloud account. Attendance continues saving locally even if the internet disconnects.</p>
        <div class="alert alert-info">Open your <strong>GymOS Web Dashboard &rarr; Biometric Devices &rarr; GymOS Connect</strong>, select your branch, and click <strong>Generate Pairing Code</strong>.</div>
        <div class="grid-2">
          <div class="form-group">
            <label for="pairing-code-input">8-Character Pairing Code</label>
            <input id="pairing-code-input" class="input input-code" maxlength="12" placeholder="XXXX-XXXX" />
          </div>
          <div class="form-group">
            <label for="computer-name-input">Computer Display Name</label>
            <input id="computer-name-input" class="input" placeholder="e.g. Reception Desk PC" />
          </div>
        </div>
        <div class="row-actions">
          <button id="wiz-pair-btn" class="btn btn-primary" type="button">Pair &amp; Continue</button>
        </div>
      </div>`;
    el('wiz-pair-btn').onclick = async () => {
      showError('');
      const code = el('pairing-code-input').value.trim();
      const computerName = el('computer-name-input').value.trim();
      if (!code) return showError('Enter the 8-character pairing code from GymOS.');
      el('wiz-pair-btn').disabled = true;
      el('wiz-pair-btn').textContent = 'Pairing...';
      const res = await api.pairGym({ pairingCode: code, computerName });
      if (!res.success) {
        el('wiz-pair-btn').disabled = false;
        el('wiz-pair-btn').textContent = 'Pair & Continue';
        return showError(res.message || 'Invalid or expired pairing code.');
      }
      state.networkCheck = await api.detectNetwork(d.config?.bridgePort || 8081);
      state.diagnostics = await api.runDiagnostics();
      state.wizardStep = 2;
      await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000);
    };
    return;
  }

  // Step 2: Automatic System Readiness Verification & Network
  if (step === 2) {
    const cfg = d.config;
    const net = state.networkCheck || { adapters: d.adapters, portCheck: { available: true }, serviceStatus: d.serviceStatus, firewallStatus: d.firewallStatus };
    const preferredIp = d.selectedIp || d.recommendedIp;
    const admsPort = cfg.bridgePort || 8081;
    const options = (net.adapters || []).map((a) =>
      `<option value="${escapeHtml(a.address)}" ${a.address === preferredIp ? 'selected' : ''}>${escapeHtml(a.name)} — ${escapeHtml(a.address)}${a.virtual ? ' (Virtual/VPN)' : a.recommended ? ' (Recommended LAN)' : ''}</option>`
    ).join('');
    const readinessRows = (state.diagnostics?.results || []).slice(0, 8).map((r) =>
      `<tr><td>${escapeHtml(r.label)}</td><td><span class="badge ${escapeHtml(r.status)}">${escapeHtml(formatCheckStatus(r.status))}</span></td><td>${escapeHtml(r.evidence)}</td></tr>`
    ).join('');

    container.innerHTML = `
      <div class="card">
        <h2>System Readiness &amp; Network Configuration</h2>
        <p>Paired with <strong>${escapeHtml(cfg.tenant?.name || 'Gym')}</strong> — <strong>${escapeHtml(cfg.branch?.name || 'Branch')}</strong>.</p>
        <div class="grid-2">
          <div class="form-group">
            <label for="net-adapter">Local Network Adapter</label>
            <select id="net-adapter" class="select">${options || '<option value="127.0.0.1">127.0.0.1 (No LAN adapter detected)</option>'}</select>
          </div>
          <div class="form-group">
            <label>ADMS Server Address (for biometric devices)</label>
            <div class="copy-box">
              <span class="mono" id="wiz-adms-addr">${escapeHtml(preferredIp)}:${escapeHtml(admsPort)}</span>
              <button id="wiz-copy-addr" class="btn btn-sm" type="button">Copy IP:Port</button>
            </div>
          </div>
        </div>
        ${readinessRows ? `<div class="table-wrap"><table class="table"><thead><tr><th>Check</th><th>Status</th><th>Details</th></tr></thead><tbody>${readinessRows}</tbody></table></div>` : ''}
        <div class="row-actions">
          <button id="wiz-recheck-2" class="btn" type="button">Re-check Readiness</button>
          <button id="wiz-next-2" class="btn btn-primary" type="button">Save &amp; Continue</button>
        </div>
      </div>`;
    el('wiz-copy-addr').onclick = () => copyValue(`${el('net-adapter').value}:${admsPort}`, 'ADMS address');
    el('wiz-recheck-2').onclick = async () => {
      state.networkCheck = await api.detectNetwork(admsPort);
      state.diagnostics = await api.runDiagnostics();
      render();
    };
    el('wiz-next-2').onclick = async () => {
      await api.saveSettings({ selectedAdapterIp: el('net-adapter').value });
      state.wizardStep = 3;
      await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000);
    };
    return;
  }

  // Step 3: Biometric Device Connection Instructions
  if (step === 3) {
    const admsIp = d.selectedIp || d.recommendedIp || '127.0.0.1';
    const admsPort = d.config?.bridgePort || 8081;
    const devRows = (state.devices || []).map((dev) =>
      `<tr><td>${escapeHtml(dev.deviceName)}</td><td class="mono">${escapeHtml(dev.serialNumber)}</td><td>${escapeHtml(dev.devicePurpose)}</td><td><span class="badge ${escapeHtml(dev.status)}">${escapeHtml(dev.status)}</span></td></tr>`
    ).join('');

    container.innerHTML = `
      <div class="card">
        <h2>Connect Your Biometric Devices</h2>
        <p>On your biometric terminal (e.g., eSSL X2008), open <strong>Comm. &rarr; Cloud Server Setting (ADMS)</strong> and enter:</p>
        <div class="grid-2" style="margin-bottom:14px;">
          <div class="copy-box">
            <div><div class="stat-label">Server Address</div><div class="mono">${escapeHtml(admsIp)}</div></div>
            <button id="copy-ip-btn" class="btn btn-sm" type="button">Copy IP</button>
          </div>
          <div class="copy-box">
            <div><div class="stat-label">Server Port</div><div class="mono">${escapeHtml(admsPort)}</div></div>
            <button id="copy-port-btn" class="btn btn-sm" type="button">Copy Port</button>
          </div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label>Device Name</label><input id="dev-name" class="input" placeholder="e.g. Main Entrance X2008" /></div>
          <div class="form-group"><label>Serial Number</label><input id="dev-sn" class="input" placeholder="e.g. TDBD242100623" /></div>
          <div class="form-group"><label>Direction</label><select id="dev-purpose" class="select"><option value="CHECK_IN">CHECK_IN (Entrance)</option><option value="CHECK_OUT">CHECK_OUT (Exit)</option></select></div>
          <div class="form-group"><label>Device LAN IP (Optional)</label><input id="dev-ip" class="input" placeholder="e.g. 192.168.1.201" /></div>
        </div>
        <div class="row-actions">
          <button id="wiz-add-dev" class="btn" type="button">Register Device</button>
          <button id="wiz-next-3" class="btn btn-primary" type="button">Finish Setup</button>
        </div>
      </div>
      <div class="card">
        <h2>Registered Devices (${state.devices.length})</h2>
        ${state.devices.length === 0 ? '<div class="empty-state">No devices registered yet. You can register devices now or later from the Devices tab.</div>' : `<div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Serial</th><th>Direction</th><th>Status</th></tr></thead><tbody>${devRows}</tbody></table></div>`}
      </div>`;
    el('copy-ip-btn').onclick = () => copyValue(admsIp, 'Server IP');
    el('copy-port-btn').onclick = () => copyValue(admsPort, 'Server Port');
    el('wiz-add-dev').onclick = async () => {
      showError('');
      const res = await api.registerDevice({
        deviceName: el('dev-name').value,
        serialNumber: el('dev-sn').value,
        devicePurpose: el('dev-purpose').value,
        localIp: el('dev-ip').value,
      });
      if (!res.success) return showError(res.message);
      showNotice('Device registered.');
      await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000);
    };
    el('wiz-next-3').onclick = async () => {
      if (d.config.replacesBridgeId) await api.completeReplacement(true);
      state.wizardStep = 4;
      render();
    };
    return;
  }

  // Step 4: Setup Complete
  container.innerHTML = `
    <div class="card">
      <h2>Setup Complete</h2>
      <div class="alert alert-ok">GymOS Connect is paired with <strong>${escapeHtml(d.config.tenant?.name || '')}</strong> (${escapeHtml(d.config.branch?.name || '')}).</div>
      <p>Your Windows background service runs automatically on startup and continues synchronizing attendance even when this window is closed.</p>
      <div class="row-actions">
        <button id="wiz-finish" class="btn btn-primary" type="button">Open Overview Dashboard</button>
        <button id="wiz-web" class="btn" type="button">Open GymOS Web Dashboard</button>
      </div>
    </div>`;
  el('wiz-finish').onclick = () => { state.wizardStep = 1; state.activeTab = 'overview'; render(); };
  el('wiz-web').onclick = () => api.openExternal('https://manandmachine.in');
}

function renderOverview() {
  const d = state.data;
  const cfg = d.config;
  const container = el('view-container');
  const q = d.sqlite?.queue || { pending: 0, failed: 0, delivered: 0 };
  const cloudInfo = d.localHealth?.data?.cloud || {};
  const hbInfo = d.localHealth?.data?.heartbeat || {};
  const cloudReachable = d.cloudHealth ? d.cloudHealth.reachable : cloudInfo.reachable;
  const localIp = d.selectedIp || d.recommendedIp || '127.0.0.1';
  const admsPort = cfg.bridgePort || 8081;

  const onlineDevices = state.devices.filter((dev) => dev.status === 'ONLINE').length;
  const recentDevices = state.devices.slice(0, 5);
  const recentActivity = (d.sqlite?.activity || []).slice(0, 6);
  const lastDeviceComm = state.devices.map((dev) => dev.lastHeartbeatAt || dev.localLastSeenAt).filter(Boolean).sort().pop();

  el('page-title').textContent = 'Overview';
  el('page-subtitle').textContent = `${cfg.tenant?.name || 'Gym'} — ${cfg.branch?.name || 'Branch'}`;

  const bannerMsg = !d.localHealth?.reachable
    ? (d.serviceDiagnostics?.lastError
        ? `Background service is offline: ${d.serviceDiagnostics.lastError}${d.serviceDiagnostics.hint ? ` — ${d.serviceDiagnostics.hint}` : ''}`
        : 'Local bridge listener is offline. Check Diagnostics or start GymOSConnectBridge in Windows Services.')
    : cloudReachable === false
      ? `Cloud API is currently unreachable (${d.cloudHealth?.error || cloudInfo.lastError || 'offline'}). Attendance is safely queued locally.`
      : !d.firewallStatus?.configured && d.firewallStatus?.supported
        ? 'Windows Firewall rule "GymOS Connect ADMS" is missing or disabled.'
        : '';

  container.innerHTML = `
    ${bannerMsg ? `<div class="alert alert-warning">${escapeHtml(bannerMsg)}</div>` : ''}

    <div class="grid-3" style="margin-bottom:12px;">
      <div class="stat-box">
        <div class="stat-label">Windows Background Service</div>
        <div class="stat-value"><span class="badge ${d.serviceStatus?.running ? 'PASSED' : 'FAILED'}">${escapeHtml(d.serviceStatus?.statusText || 'Unknown')}</span></div>
        <div class="stat-sub">Local Bridge: ${d.localHealth?.reachable ? `Listening on ${escapeHtml(localIp)}:${escapeHtml(admsPort)}` : 'Not listening'}</div>
      </div>
      <div class="stat-box">
        <div class="stat-label">Cloud Connectivity &amp; Pairing</div>
        <div class="stat-value"><span class="badge ${cloudReachable === true ? 'PASSED' : cloudReachable === false ? 'FAILED' : 'NOT_APPLICABLE'}">${cloudReachable === true ? 'Connected' : cloudReachable === false ? 'Offline' : 'Unknown'}</span></div>
        <div class="stat-sub">Pairing: ${cfg.paired ? escapeHtml(cfg.bridgeName || 'Paired') : 'Not Paired'}</div>
      </div>
      <div class="stat-box">
        <div class="stat-label">Cloud Heartbeat &amp; Device Comm</div>
        <div class="stat-value">${!d.localHealth?.reachable ? 'Inactive' : hbInfo.lastSuccessAt ? 'Active' : hbInfo.lastError ? 'Failed' : 'Pending'}</div>
        <div class="stat-sub">Last heartbeat: ${hbInfo.lastSuccessAt ? fmtTime(hbInfo.lastSuccessAt) : '—'} • Last device: ${lastDeviceComm ? fmtTime(lastDeviceComm) : '—'}</div>
      </div>
    </div>

    <div class="grid-4" style="margin-bottom:14px;">
      <div class="stat-box"><div class="stat-label">Registered Devices</div><div class="stat-value">${state.devices.length}</div><div class="stat-sub">Online: ${onlineDevices}</div></div>
      <div class="stat-box"><div class="stat-label">Pending Sync / Attendance</div><div class="stat-value">${q.pending}</div><div class="stat-sub">Failed events: ${q.failed}</div></div>
      <div class="stat-box"><div class="stat-label">Today's Synced Attendance</div><div class="stat-value">${d.sqlite?.exists ? (d.sqlite.todaySyncedCount ?? 0) : '—'}</div><div class="stat-sub">Last sync: ${q.lastDeliveredAt ? fmtTime(q.lastDeliveredAt) : '—'}</div></div>
      <div class="stat-box">
        <div class="stat-label">ADMS Server Endpoint</div>
        <div class="stat-value mono">${escapeHtml(localIp)}:${escapeHtml(admsPort)}</div>
        <div class="stat-sub"><button id="ov-copy-endpoint" class="btn btn-sm" type="button" style="margin-top:4px;">Copy IP:Port</button></div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h2>Connected Devices</h2>
          <button id="ov-goto-devices" class="btn btn-sm" type="button">Manage Devices</button>
        </div>
        ${recentDevices.length === 0
          ? '<div class="empty-state">No biometric devices registered yet.</div>'
          : `<div class="table-wrap"><table class="table"><thead><tr><th>Device</th><th>Serial</th><th>Status</th><th>Last Seen</th></tr></thead><tbody>${recentDevices.map((dev) => `<tr><td>${escapeHtml(dev.deviceName)}</td><td class="mono">${escapeHtml(dev.serialNumber)}</td><td><span class="badge ${escapeHtml(dev.status)}">${escapeHtml(formatDeviceStatus(dev.status))}</span></td><td>${fmtTime(dev.lastHeartbeatAt || dev.localLastSeenAt)}</td></tr>`).join('')}</tbody></table></div>`}
      </div>
      <div class="card">
        <div class="card-header">
          <h2>Recent Activity</h2>
          <button id="ov-goto-activity" class="btn btn-sm" type="button">View All</button>
        </div>
        ${recentActivity.length === 0
          ? '<div class="empty-state">No recent attendance or synchronization events.</div>'
          : `<div class="table-wrap"><table class="table"><thead><tr><th>Time</th><th>Category</th><th>Event</th></tr></thead><tbody>${recentActivity.map((a) => `<tr><td class="mono">${fmtTime(a.createdAt)}</td><td><span class="badge ${escapeHtml(a.level === 'ERROR' ? 'FAILED' : 'INFO')}">${escapeHtml(a.category)}</span></td><td>${escapeHtml(a.message)}</td></tr>`).join('')}</tbody></table></div>`}
      </div>
    </div>`;

  el('ov-copy-endpoint').onclick = () => copyValue(`${localIp}:${admsPort}`, 'ADMS Endpoint');
  el('ov-goto-devices').onclick = () => { state.activeTab = 'devices'; render(); };
  el('ov-goto-activity').onclick = () => { state.activeTab = 'activity'; render(); };
}

function renderDevices() {
  const d = state.data;
  const container = el('view-container');
  const localIp = d.selectedIp || d.recommendedIp || '127.0.0.1';
  const admsPort = d.config?.bridgePort || 8081;

  el('page-title').textContent = 'Devices';
  el('page-subtitle').textContent = 'Registered biometric terminals and local ADMS communication';

  const rows = state.devices.map((dev) => {
    const syncText = dev.cloudSyncStatus === 'SYNCED'
      ? 'Cloud: Synced'
      : dev.cloudSyncStatus === 'PENDING'
        ? 'Cloud: Pending sync'
        : dev.cloudSyncStatus === 'ERROR'
          ? 'Cloud: Sync error'
          : 'Cloud: —';
    const ipText = dev.detectedIp || dev.localLastIp || dev.configuredIp || dev.localIp || '—';
    const ipSub = dev.configuredIp && dev.detectedIp && dev.configuredIp !== dev.detectedIp
      ? `<div class="stat-sub">Configured: ${escapeHtml(dev.configuredIp)}</div>`
      : '';
    return `
    <tr>
      <td><strong>${escapeHtml(dev.deviceName)}</strong><div class="stat-sub">${escapeHtml([dev.manufacturer, dev.model].filter(Boolean).join(' ') || '—')}</div></td>
      <td class="mono">${escapeHtml(dev.serialNumber)}</td>
      <td class="mono">${escapeHtml(ipText)}${ipSub}</td>
      <td>${escapeHtml(dev.devicePurpose || 'CHECK_IN')}</td>
      <td><span class="badge ${escapeHtml(dev.status)}">${escapeHtml(formatDeviceStatus(dev.status))}</span><div class="stat-sub">${escapeHtml(syncText)}</div></td>
      <td>${fmtTime(dev.lastHeartbeatAt || dev.localLastSeenAt)}</td>
      <td>
        <div class="row-actions" style="margin-top:0;">
          <button class="btn btn-sm dev-detail-btn" data-id="${escapeHtml(dev._id)}" type="button">Details</button>
          <button class="btn btn-sm dev-copy-btn" type="button">Copy Config</button>
        </div>
      </td>
    </tr>`;
  }).join('');

  const detail = state.selectedDeviceDetail;
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h2>Authorized Devices (${state.devices.length})</h2>
        <button id="dev-refresh-btn" class="btn btn-sm" type="button">Test Communication</button>
      </div>
      ${state.devices.length === 0
        ? '<div class="empty-state">No biometric devices registered for this branch. Register a device below or in the GymOS Web Dashboard.</div>'
        : `<div class="table-wrap"><table class="table"><thead><tr><th>Device</th><th>Serial</th><th>Local IP</th><th>Direction</th><th>Status</th><th>Last Heartbeat</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`}
    </div>

    ${detail ? `
    <div class="card">
      <div class="card-header">
        <h2>Device Details: ${escapeHtml(detail.deviceName)} (${escapeHtml(detail.serialNumber)})</h2>
        <button id="dev-close-detail" class="btn btn-sm" type="button">Close</button>
      </div>
      <div class="grid-3" style="margin-bottom:12px;">
        <div class="stat-box"><div class="stat-label">Direction &amp; Model</div><div class="stat-value">${escapeHtml(detail.devicePurpose || 'CHECK_IN')}</div><div class="stat-sub">${escapeHtml([detail.manufacturer, detail.model].filter(Boolean).join(' '))}</div></div>
        <div class="stat-box"><div class="stat-label">Connection Status</div><div class="stat-value">${escapeHtml(formatDeviceStatus(detail.status))}</div><div class="stat-sub">Last heartbeat: ${fmtTime(detail.lastHeartbeatAt || detail.localLastSeenAt)}</div></div>
        <div class="stat-box"><div class="stat-label">ADMS Server Config</div><div class="stat-value mono">${escapeHtml(localIp)}:${escapeHtml(admsPort)}</div><div class="stat-sub">Detected IP: ${escapeHtml(detail.detectedIp || detail.localLastIp || '—')} • Configured: ${escapeHtml(detail.configuredIp || detail.localIp || 'Auto')}</div></div>
      </div>
      <div class="row-actions">
        <button id="dev-discover-btn" class="btn btn-primary" type="button">Discover Existing Users (Read-Only)</button>
        <button id="dev-goto-sync" class="btn" type="button">View Synchronization Status</button>
      </div>
      ${state.discoveryStatusMsg ? `<div class="alert alert-info" style="margin-top:10px;">${escapeHtml(state.discoveryStatusMsg)}</div>` : ''}
      ${state.discoveredUsers.length > 0 ? `<div class="table-wrap" style="margin-top:10px;"><table class="table"><thead><tr><th>Biometric PIN</th><th>Name</th><th>Face</th><th>Fingerprint</th></tr></thead><tbody>${state.discoveredUsers.slice(0, 30).map((u) => `<tr><td class="mono">${escapeHtml(u.biometricPin)}</td><td>${escapeHtml(u.fullName || '—')}</td><td>${escapeHtml(u.faceStatus || 'UNKNOWN')}</td><td>${escapeHtml(u.fingerprintStatus || 'UNKNOWN')}</td></tr>`).join('')}</tbody></table></div>` : ''}
    </div>` : ''}

    <div class="card">
      <h2>Register New Device</h2>
      <div class="grid-4">
        <div class="form-group"><label>Device Name</label><input id="tab-dev-name" class="input" placeholder="e.g. Main Entrance" /></div>
        <div class="form-group"><label>Serial Number</label><input id="tab-dev-sn" class="input" placeholder="Device serial" /></div>
        <div class="form-group"><label>Direction</label><select id="tab-dev-purpose" class="select"><option value="CHECK_IN">CHECK_IN</option><option value="CHECK_OUT">CHECK_OUT</option></select></div>
        <div class="form-group"><label>Device IP (Optional)</label><input id="tab-dev-ip" class="input" placeholder="192.168.1.201" /></div>
      </div>
      <button id="tab-add-dev" class="btn btn-primary" type="button">Register Device</button>
    </div>`;

  el('dev-refresh-btn').onclick = async () => { await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000); showNotice('Device communication status refreshed.'); };
  document.querySelectorAll('.dev-copy-btn').forEach((btn) => {
    btn.onclick = () => copyValue(`ADMS Server IP: ${localIp} | Port: ${admsPort}`, 'Device ADMS configuration');
  });
  document.querySelectorAll('.dev-detail-btn').forEach((btn) => {
    btn.onclick = async () => {
      const found = state.devices.find((x) => x._id === btn.dataset.id);
      state.selectedDeviceDetail = found || null;
      state.discoveredUsers = [];
      state.discoveryStatusMsg = '';
      render();
    };
  });
  if (el('dev-close-detail')) el('dev-close-detail').onclick = () => { state.selectedDeviceDetail = null; render(); };
  if (el('dev-goto-sync')) el('dev-goto-sync').onclick = () => { state.activeTab = 'sync'; render(); };
  if (el('dev-discover-btn') && detail) {
    el('dev-discover-btn').onclick = async () => {
      showError('');
      const disc = await api.discoverDeviceUsers(detail._id);
      if (!disc.success) return showError(disc.message);
      state.discoveryStatusMsg = disc.queued
        ? `Read-only discovery queued (Command ${disc.commandId}). Waiting for device poll...`
        : (disc.message || 'Remote user enumeration is not supported on this device.');
      const fetched = await api.getDiscoveredUsers(detail._id);
      state.discoveredUsers = fetched.users || [];
      render();
    };
  }
  el('tab-add-dev').onclick = async () => {
    showError('');
    const res = await api.registerDevice({
      deviceName: el('tab-dev-name').value,
      serialNumber: el('tab-dev-sn').value,
      devicePurpose: el('tab-dev-purpose').value,
      localIp: el('tab-dev-ip').value,
    });
    if (!res.success) return showError(res.message);
    showNotice('Device registered.');
    await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000);
  };
}

function renderSynchronization() {
  const d = state.data;
  const sync = state.syncData || {};
  const q = d.sqlite?.queue || { pending: 0, processing: 0, delivered: 0, failed: 0, lastDeliveredAt: null };
  const sessions = sync.migrationSessions || [];
  const devices = sync.devices?.length ? sync.devices : state.devices;
  const container = el('view-container');

  el('page-title').textContent = 'Synchronization';
  el('page-subtitle').textContent = 'Offline attendance queue, migration sync jobs, and per-device command progress';

  const sessionRows = sessions.map((s) => {
    const bio = s.biometricSyncSummary || {};
    return `
      <tr>
        <td><strong>${escapeHtml(s.name)}</strong><div class="stat-sub">${escapeHtml(s.status)}</div></td>
        <td>${bio.totalAssociations ?? '—'}</td>
        <td>${bio.queued ?? 0}</td>
        <td>${bio.synchronizing ?? 0}</td>
        <td>${bio.acknowledged ?? 0}</td>
        <td>${bio.failed ?? 0}</td>
        <td>${bio.existingRetained ?? 0} retained / ${bio.physicalEnrollmentRequired ?? 0} enroll pending</td>
      </tr>`;
  }).join('');

  const deviceRows = devices.map((dev) => `
    <tr>
      <td><strong>${escapeHtml(dev.deviceName)}</strong></td>
      <td class="mono">${escapeHtml(dev.serialNumber)}</td>
      <td><span class="badge ${escapeHtml(dev.status)}">${escapeHtml(formatDeviceStatus(dev.status))}</span></td>
      <td>${fmtTime(dev.lastHeartbeatAt || dev.localLastSeenAt)}</td>
      <td>${dev.status === 'ONLINE' ? 'Ready for ADMS command delivery' : 'Offline — commands queued until reconnect'}</td>
    </tr>`).join('');

  container.innerHTML = `
    <div class="grid-4" style="margin-bottom:14px;">
      <div class="stat-box"><div class="stat-label">Offline Attendance Pending</div><div class="stat-value">${q.pending}</div><div class="stat-sub">Processing: ${q.processing || 0}</div></div>
      <div class="stat-box"><div class="stat-label">Attendance Synced Today</div><div class="stat-value">${d.sqlite?.exists ? (d.sqlite.todaySyncedCount ?? 0) : '—'}</div><div class="stat-sub">Last sync: ${q.lastDeliveredAt ? fmtTime(q.lastDeliveredAt) : '—'}</div></div>
      <div class="stat-box"><div class="stat-label">Failed Attendance Events</div><div class="stat-value">${q.failed}</div><div class="stat-sub">Auto-retry active</div></div>
      <div class="stat-box"><div class="stat-label">Migration Sessions</div><div class="stat-value">${sessions.length}</div><div class="stat-sub">Cloud-managed sync</div></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2>Member &amp; Migration Synchronization Jobs</h2>
        <button id="sync-refresh-btn" class="btn btn-sm" type="button">Refresh Sync Status</button>
      </div>
      ${sessions.length === 0
        ? '<div class="empty-state">No active migration synchronization jobs for this branch.</div>'
        : `<div class="table-wrap"><table class="table"><thead><tr><th>Session</th><th>Associations</th><th>Pending</th><th>In Progress</th><th>Acknowledged</th><th>Failed</th><th>Enrollments</th></tr></thead><tbody>${sessionRows}</tbody></table></div>`}
    </div>

    <div class="card">
      <h2>Per-Device Synchronization Readiness</h2>
      ${devices.length === 0
        ? '<div class="empty-state">No target devices configured.</div>'
        : `<div class="table-wrap"><table class="table"><thead><tr><th>Device</th><th>Serial</th><th>Status</th><th>Last Heartbeat</th><th>Sync State</th></tr></thead><tbody>${deviceRows}</tbody></table></div>`}
    </div>`;

  el('sync-refresh-btn').onclick = async () => { await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000); showNotice('Synchronization status updated.'); };
}

function renderActivity() {
  const d = state.data;
  const all = d.sqlite?.activity || [];
  const f = state.activityFilter;
  const container = el('view-container');

  el('page-title').textContent = 'Activity';
  el('page-subtitle').textContent = 'Sanitized operational events (credentials and biometric templates are never shown)';

  const filtered = all.filter((a) => {
    if (f.category !== 'ALL' && a.category !== f.category) return false;
    if (f.level !== 'ALL' && a.level !== f.level) return false;
    if (f.date && a.createdAt && !new Date(a.createdAt).toISOString().startsWith(f.date)) return false;
    if (f.search) {
      const q = f.search.toLowerCase();
      if (!String(a.message || '').toLowerCase().includes(q) && !String(a.deviceSerial || '').toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const categories = ['ALL', ...new Set(all.map((a) => a.category).filter(Boolean))];
  const rows = filtered.map((a) => `
    <tr>
      <td class="mono">${fmtTime(a.createdAt)}</td>
      <td><span class="badge INFO">${escapeHtml(a.category)}</span></td>
      <td><span class="badge ${escapeHtml(a.level === 'ERROR' ? 'FAILED' : a.level === 'WARN' ? 'WARNING' : 'PASSED')}">${escapeHtml(a.level)}</span></td>
      <td class="mono">${escapeHtml(a.deviceSerial || '—')}</td>
      <td>${escapeHtml(a.message)}</td>
    </tr>`).join('');

  container.innerHTML = `
    <div class="card">
      <div class="filter-bar">
        <select id="act-cat" class="select">${categories.map((c) => `<option value="${escapeHtml(c)}" ${f.category === c ? 'selected' : ''}>Type: ${escapeHtml(c)}</option>`).join('')}</select>
        <select id="act-lvl" class="select">
          <option value="ALL" ${f.level === 'ALL' ? 'selected' : ''}>Status: All</option>
          <option value="INFO" ${f.level === 'INFO' ? 'selected' : ''}>Info</option>
          <option value="WARN" ${f.level === 'WARN' ? 'selected' : ''}>Warning</option>
          <option value="ERROR" ${f.level === 'ERROR' ? 'selected' : ''}>Error</option>
        </select>
        <input id="act-date" type="date" class="input" value="${escapeHtml(f.date)}" />
        <input id="act-search" type="text" class="input" placeholder="Search event or device..." value="${escapeHtml(f.search)}" />
      </div>
      ${filtered.length === 0
        ? '<div class="empty-state">No operational events match the selected filters.</div>'
        : `<div class="table-wrap"><table class="table"><thead><tr><th>Time</th><th>Category</th><th>Level</th><th>Device</th><th>Event</th></tr></thead><tbody>${rows}</tbody></table></div>`}
    </div>`;

  el('act-cat').onchange = (e) => { state.activityFilter.category = e.target.value; render(); };
  el('act-lvl').onchange = (e) => { state.activityFilter.level = e.target.value; render(); };
  el('act-date').onchange = (e) => { state.activityFilter.date = e.target.value; render(); };
  el('act-search').oninput = (e) => { state.activityFilter.search = e.target.value; render(); };
}

function renderDiagnostics() {
  const container = el('view-container');
  el('page-title').textContent = 'Diagnostics';
  el('page-subtitle').textContent = 'Independently verified service, network, firewall, SQLite, and cloud health';

  const ranAt = state.diagnostics?.ranAt ? fmtTime(state.diagnostics.ranAt) : 'Not run yet';
  const rows = (state.diagnostics?.results || []).map((r) => `
    <tr>
      <td><strong>${escapeHtml(r.label)}</strong></td>
      <td><span class="badge ${escapeHtml(r.status)}">${escapeHtml(formatCheckStatus(r.status))}</span></td>
      <td>${escapeHtml(r.evidence)}${r.action ? `<div class="stat-sub" style="color:var(--warn-text);">${escapeHtml(r.action)}</div>` : ''}</td>
    </tr>`).join('');

  const logs = state.logsData;
  const combinedLogs = logs
    ? [
        '--- Startup Errors ---',
        ...(logs.startupErrors.length ? logs.startupErrors : ['None']),
        '',
        '--- Service Wrapper Log (tail) ---',
        ...(logs.wrapperLog.length ? logs.wrapperLog : ['Empty']),
        '',
        '--- Bridge Log (today, tail) ---',
        ...(logs.bridgeLog.length ? logs.bridgeLog : ['Empty']),
      ].join('\n')
    : 'Click "Load Technical Logs" to inspect sanitized service logs.';

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2>System Health Checks</h2>
          <div class="stat-sub">Last checked: ${escapeHtml(ranAt)}</div>
        </div>
        <div class="row-actions" style="margin-top:0;">
          <button id="diag-run" class="btn btn-primary" type="button">Run Diagnostics</button>
          <button id="diag-restart" class="btn" type="button">Restart Background Service</button>
          <button id="diag-export" class="btn" type="button">Export Sanitized Report</button>
        </div>
      </div>
      ${rows ? `<div class="table-wrap"><table class="table"><thead><tr><th>Check</th><th>Status</th><th>Details &amp; Recommended Action</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty-state">Click "Run Diagnostics" to verify Windows service, port 8081, firewall, SQLite, and cloud connectivity.</div>'}
    </div>

    <div class="card">
      <div class="card-header">
        <h2>Advanced Diagnostics (Redacted Technical Logs)</h2>
        <button id="diag-toggle-logs" class="btn btn-sm" type="button">${state.showAdvancedLogs ? 'Hide Logs' : 'Show Logs'}</button>
      </div>
      ${state.showAdvancedLogs ? `<div class="log-box">${escapeHtml(combinedLogs)}</div>` : '<p>Technical logs have credentials and secrets automatically redacted.</p>'}
    </div>`;

  el('diag-run').onclick = async () => { state.diagnostics = await api.runDiagnostics(); render(); };
  el('diag-restart').onclick = async () => {
    showError('');
    const r = await api.restartService();
    if (!r.ok) showError(r.message);
    else showNotice(r.message);
    await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000);
  };
  el('diag-export').onclick = async () => {
    const res = await api.exportDiagnostics();
    if (res.success) showNotice(`Sanitized report saved to ${res.filePath}`);
  };
  el('diag-toggle-logs').onclick = async () => {
    state.showAdvancedLogs = !state.showAdvancedLogs;
    if (state.showAdvancedLogs && !state.logsData) {
      state.logsData = await api.getLogs();
    }
    render();
  };
}

function renderSettings() {
  const d = state.data;
  const cfg = d.config;
  const prefs = cfg.notificationPrefs || { checkIn: true, checkOut: true, deviceOffline: true, syncFailure: true };
  const container = el('view-container');

  el('page-title').textContent = 'Settings';
  el('page-subtitle').textContent = 'General preferences, notifications, connection, updates, and recovery';

  container.innerHTML = `
    <div class="card">
      <h2>General</h2>
      <div class="grid-3">
        <div class="form-group"><label>Computer Display Name</label><input id="set-name" class="input" value="${escapeHtml(cfg.bridgeName || '')}" /></div>
        <div class="form-group"><label>Paired Gym &amp; Branch</label><input class="input" disabled value="${escapeHtml(`${cfg.tenant?.name || '—'} — ${cfg.branch?.name || '—'}`)}" /></div>
        <div class="form-group"><label>Application Version</label><input class="input" disabled value="v${escapeHtml(d.appVersion)}" /></div>
      </div>
      <div class="check-row">
        <span>Launch desktop interface automatically on Windows sign-in (background service always starts automatically)</span>
        <input id="set-startup" type="checkbox" ${cfg.launchAtStartup ? 'checked' : ''} />
      </div>
    </div>

    <div class="card">
      <h2>Notifications</h2>
      <div class="check-row"><span>Enable desktop notifications</span><input id="set-notif-all" type="checkbox" ${cfg.notificationsEnabled !== false ? 'checked' : ''} /></div>
      <div class="check-row"><span>Member check-in notifications</span><input id="set-notif-in" type="checkbox" ${prefs.checkIn !== false ? 'checked' : ''} /></div>
      <div class="check-row"><span>Member check-out notifications</span><input id="set-notif-out" type="checkbox" ${prefs.checkOut !== false ? 'checked' : ''} /></div>
      <div class="check-row"><span>Device disconnection alerts</span><input id="set-notif-dev" type="checkbox" ${prefs.deviceOffline !== false ? 'checked' : ''} /></div>
      <div class="check-row"><span>Synchronization failure alerts</span><input id="set-notif-sync" type="checkbox" ${prefs.syncFailure !== false ? 'checked' : ''} /></div>
    </div>

    <div class="card">
      <h2>Connection &amp; Updates</h2>
      <div class="grid-3">
        <div class="form-group"><label>Local ADMS IP Address</label><input id="set-ip" class="input mono" value="${escapeHtml(d.selectedIp || d.recommendedIp || '')}" /></div>
        <div class="form-group"><label>ADMS Listening Port</label><input id="set-port" class="input mono" type="number" value="${escapeHtml(cfg.bridgePort || 8081)}" /></div>
        <div class="form-group"><label>Bridge ID</label><input class="input mono" disabled value="${escapeHtml(cfg.bridgeId || '—')}" /></div>
      </div>
      <div class="row-actions">
        <button id="set-save" class="btn btn-primary" type="button">Save Settings</button>
        <button id="set-updates" class="btn" type="button">Check for Updates</button>
        <button id="set-diag" class="btn" type="button">Connection Diagnostics</button>
      </div>
    </div>

    <div class="card">
      <h2>Advanced &amp; Support</h2>
      <p>Disconnecting removes this computer's pairing with GymOS Cloud. Existing local attendance logs remain preserved until re-paired.</p>
      <div class="row-actions">
        <button id="set-restart" class="btn" type="button">Restart Background Service</button>
        <button id="set-disconnect" class="btn btn-danger" type="button">Disconnect &amp; Unpair Computer</button>
      </div>
    </div>`;

  el('set-save').onclick = async () => {
    await api.saveSettings({
      bridgeName: el('set-name').value,
      bridgePort: Number(el('set-port').value),
      selectedAdapterIp: el('set-ip').value,
      launchAtStartup: el('set-startup').checked,
      notificationsEnabled: el('set-notif-all').checked,
      notificationPrefs: {
        checkIn: el('set-notif-in').checked,
        checkOut: el('set-notif-out').checked,
        deviceOffline: el('set-notif-dev').checked,
        syncFailure: el('set-notif-sync').checked,
      },
    });
    showNotice('Settings saved.');
    await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000);
  };
  el('set-updates').onclick = async () => {
    const u = await api.checkUpdates();
    if (!u.success) return showError(u.message);
    showError('');
    if (u.updateAvailable && u.release?.externalDownloadUrl) {
      if (confirm(`GymOS Connect v${u.latestVersion} is available (installed: v${u.currentVersion}). Open official download page?`)) {
        api.openExternal(u.release.externalDownloadUrl);
      }
    } else {
      showNotice(`You are running the latest version (v${u.currentVersion}).`);
    }
  };
  el('set-diag').onclick = () => { state.activeTab = 'diagnostics'; render(); };
  el('set-restart').onclick = async () => {
    const r = await api.restartService();
    if (!r.ok) showError(r.message);
    else showNotice(r.message);
    await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000);
  };
  el('set-disconnect').onclick = async () => {
    if (!confirm('Are you sure you want to disconnect and unpair this computer from GymOS Cloud?')) return;
    await api.disconnectBridge();
    state.wizardStep = 1;
    await refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000);
  };
}

function render() {
  renderShellStatus();
  if (!state.data?.config?.paired || state.wizardStep > 1) {
    renderOnboarding();
    return;
  }
  switch (state.activeTab) {
    case 'devices': renderDevices(); break;
    case 'sync': renderSynchronization(); break;
    case 'activity': renderActivity(); break;
    case 'diagnostics': renderDiagnostics(); break;
    case 'settings': renderSettings(); break;
    default: renderOverview(); break;
  }
}

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeTab = btn.dataset.tab;
    render();
  });
});

el('btn-refresh').addEventListener('click', refreshState);
el('btn-open-dashboard').addEventListener('click', () => api.openExternal('https://manandmachine.in'));
api.onNavigateTab((tab) => {
  state.activeTab = tab;
  render();
});

refreshState();

setInterval(() => {
  if (document.hidden || state.busy) return;
  if (!state.data?.config?.paired || state.wizardStep > 1) return;
  if (!['overview', 'devices', 'sync', 'activity'].includes(state.activeTab)) return;
  refreshState().catch(() => {});
}, 12000);
