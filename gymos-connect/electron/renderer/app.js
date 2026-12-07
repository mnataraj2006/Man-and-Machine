const api = window.gymosConnect;

const state = {
  data: null,
  devices: [],
  pendingDevices: [],
  supportedModels: [],
  diagnostics: null,
  activeTab: 'overview',
  wizardStep: 1,
  pairingResult: null,
  networkCheck: null,
  busy: false,
  error: '',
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
    case 'PASSED':
      return 'Passed';
    case 'FAILED':
      return 'Failed';
    case 'WAITING_FOR_DEVICE':
      return 'Waiting for device';
    case 'REQUIRES_MANUAL_ACTION':
      return 'Requires manual action';
    case 'NOT_APPLICABLE':
      return 'Not applicable';
    default:
      return String(status || 'Unknown');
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

async function refreshState() {
  state.data = await api.getState();
  if (state.data?.config?.paired) {
    const devRes = await api.listDevices();
    state.devices = devRes.devices || [];
    state.pendingDevices = devRes.pendingDevices || [];
    state.supportedModels = devRes.supportedModels || [];
  }
  render();
}

function renderSidebarAndHeader() {
  const d = state.data;
  if (!d) return;
  el('sidebar-version').textContent = `v${d.appVersion}`;
  const isPaired = Boolean(d.config?.paired);

  const nav = el('sidebar-nav');
  const wiz = el('wizard-progress');
  if (isPaired && state.wizardStep <= 1) {
    nav.classList.remove('hidden');
    wiz.classList.add('hidden');
  } else if (!isPaired || state.wizardStep > 1) {
    // Allow wizard mode when unpaired or actively stepping through wizard
    if (!isPaired) {
      nav.classList.add('hidden');
      wiz.classList.remove('hidden');
    } else {
      nav.classList.remove('hidden');
      wiz.classList.add('hidden');
    }
  }

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });
  document.querySelectorAll('.wizard-step').forEach((stepEl) => {
    const s = Number(stepEl.dataset.step);
    stepEl.classList.toggle('active', s === state.wizardStep);
    stepEl.classList.toggle('done', s < state.wizardStep);
  });

  const pill = el('sidebar-status-pill');
  pill.className = 'status-pill';
  const cloudReachable = d.cloudHealth ? d.cloudHealth.reachable : d.localHealth?.data?.cloud?.reachable;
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

  const warnBox = el('banner-warning');
  if (d.ipChanged) {
    warnBox.textContent = `Local IP changed from ${d.config.lastKnownIp} to ${d.recommendedIp}. Update your biometric device ADMS Server IP or set a router DHCP reservation.`;
    warnBox.classList.remove('hidden');
  } else {
    warnBox.classList.add('hidden');
  }
}

function renderWizard() {
  const d = state.data;
  const container = el('view-container');
  const step = state.wizardStep;
  el('page-title').textContent = 'GymOS Connect Setup';
  el('page-subtitle').textContent = `Step ${step} of 7`;

  if (step === 1) {
    container.innerHTML = `
      <div class="card">
        <h2>Welcome to GymOS Connect</h2>
        <p>GymOS Connect links your gym's local biometric attendance terminals (such as eSSL X2008) to your GymOS cloud account securely.</p>
        <ul>
          <li>Receives check-in and check-out scans on your local gym network.</li>
          <li>Stores attendance safely in a local queue if the internet drops, then syncs automatically.</li>
          <li>Runs continuously as a Windows background service even when you close this window.</li>
        </ul>
        <div class="row-actions">
          <button id="wiz-next-1" class="btn btn-primary">Get Started</button>
        </div>
      </div>`;
    el('wiz-next-1').onclick = () => { state.wizardStep = 2; render(); };
    return;
  }

  if (step === 2) {
    container.innerHTML = `
      <div class="card">
        <h2>Pair Your Gym</h2>
        <p>Open your <strong>GymOS Web Dashboard → Biometric Devices → GymOS Connect</strong>, select your branch, and click <strong>Generate Pairing Code</strong>.</p>
        <div class="form-group">
          <label for="pairing-code-input">8-Character Pairing Code</label>
          <input id="pairing-code-input" class="input input-code" maxlength="12" placeholder="XXXX-XXXX" />
        </div>
        <div class="form-group">
          <label for="computer-name-input">Computer Display Name</label>
          <input id="computer-name-input" class="input" placeholder="e.g. Reception Desk PC" />
        </div>
        <div class="row-actions">
          <button id="wiz-back-2" class="btn">Back</button>
          <button id="wiz-pair-btn" class="btn btn-primary">Pair This Computer</button>
        </div>
      </div>`;
    el('wiz-back-2').onclick = () => { state.wizardStep = 1; showError(''); render(); };
    el('wiz-pair-btn').onclick = async () => {
      showError('');
      const code = el('pairing-code-input').value.trim();
      const computerName = el('computer-name-input').value.trim();
      if (!code) return showError('Please enter the 8-character pairing code from GymOS.');
      el('wiz-pair-btn').disabled = true;
      el('wiz-pair-btn').textContent = 'Pairing...';
      const res = await api.pairGym({ pairingCode: code, computerName });
      if (!res.success) {
        el('wiz-pair-btn').disabled = false;
        el('wiz-pair-btn').textContent = 'Pair This Computer';
        return showError(res.message || 'Invalid or expired pairing code.');
      }
      state.pairingResult = res;
      state.wizardStep = 3;
      await refreshState();
    };
    return;
  }

  if (step === 3) {
    const cfg = d.config;
    container.innerHTML = `
      <div class="card">
        <h2>Confirm Gym & Branch</h2>
        <p>This computer is now securely paired with your GymOS account:</p>
        <div class="grid-3">
          <div class="stat-box"><div class="stat-label">Gym</div><div class="stat-value">${escapeHtml(cfg.tenant?.name || 'Gym')}</div></div>
          <div class="stat-box"><div class="stat-label">Branch</div><div class="stat-value">${escapeHtml(cfg.branch?.name || 'Branch')}</div></div>
          <div class="stat-box"><div class="stat-label">Computer Name</div><div class="stat-value">${escapeHtml(cfg.bridgeName || 'Reception PC')}</div></div>
        </div>
        ${cfg.replacesBridgeId ? `<div class="alert alert-warning" style="margin-top:14px;">This computer is replacing a previous bridge. Click "Complete Replacement" below after verifying devices.</div>` : ''}
        <div class="row-actions">
          <button id="wiz-next-3" class="btn btn-primary">Confirm & Continue to Network Setup</button>
        </div>
      </div>`;
    el('wiz-next-3').onclick = async () => {
      state.networkCheck = await api.detectNetwork(cfg.bridgePort || 8081);
      state.wizardStep = 4;
      render();
    };
    return;
  }

  if (step === 4) {
    const net = state.networkCheck || { adapters: d.adapters, portCheck: { available: true }, serviceStatus: d.serviceStatus, firewallStatus: d.firewallStatus };
    const preferredIp = d.selectedIp || d.recommendedIp;
    const options = (net.adapters || []).map((a) => `<option value="${escapeHtml(a.address)}" ${a.address === preferredIp ? 'selected' : ''}>${escapeHtml(a.name)} — ${escapeHtml(a.address)} ${a.virtual ? '(Virtual/VPN - Not Recommended)' : a.recommended ? '(Recommended LAN)' : ''}</option>`).join('');
    container.innerHTML = `
      <div class="card">
        <h2>Network Setup</h2>
        <p>Select the local network adapter connected to your biometric machines. Virtual/VPN adapters are filtered out automatically.</p>
        <div class="form-group">
          <label for="net-adapter">Local Network Adapter (ADMS Server IP)</label>
          <select id="net-adapter" class="select">${options || '<option value="127.0.0.1">127.0.0.1 (No LAN adapter detected)</option>'}</select>
        </div>
        <div class="grid-3">
          <div class="stat-box"><div class="stat-label">ADMS Listening Port</div><div class="stat-value">${escapeHtml(d.config.bridgePort || 8081)}</div><div class="stat-sub">${net.portCheck?.available ? 'Port ready' : 'Port in use'}</div></div>
          <div class="stat-box"><div class="stat-label">Background Service</div><div class="stat-value">${escapeHtml(net.serviceStatus?.statusText || 'Unknown')}</div></div>
          <div class="stat-box"><div class="stat-label">Windows Firewall</div><div class="stat-value">${net.firewallStatus?.configured ? 'Configured' : 'Check Rule'}</div></div>
        </div>
        <div class="alert alert-warning" style="margin-top:14px;">Tip: Reserve this computer's IP address (${escapeHtml(preferredIp)}) in your router's DHCP settings so biometric terminals never lose connection after a reboot.</div>
        <div class="row-actions">
          <button id="wiz-next-4" class="btn btn-primary">Save Network & Continue</button>
        </div>
      </div>`;
    el('wiz-next-4').onclick = async () => {
      const selectedIp = el('net-adapter').value;
      await api.saveSettings({ selectedAdapterIp: selectedIp });
      state.wizardStep = 5;
      await refreshState();
    };
    return;
  }

  if (step === 5) {
    const devRows = (state.devices || []).map((dev) => `<tr><td>${escapeHtml(dev.deviceName)}</td><td class="mono">${escapeHtml(dev.serialNumber)}</td><td>${escapeHtml(dev.devicePurpose)}</td><td><span class="badge ${escapeHtml(dev.status)}">${escapeHtml(dev.status)}</span></td></tr>`).join('');
    container.innerHTML = `
      <div class="card">
        <h2>Add Biometric Devices</h2>
        <p>Register your eSSL X2008 / ZKTeco ADMS terminal(s) for <strong>${escapeHtml(d.config.branch?.name || '')}</strong>, then set the terminal's ADMS Server IP to <strong class="mono">${escapeHtml(d.selectedIp || d.recommendedIp)}</strong> and Port to <strong class="mono">${escapeHtml(d.config.bridgePort || 8081)}</strong>.</p>
        <div class="grid-2">
          <div class="form-group"><label>Device Name</label><input id="dev-name" class="input" placeholder="e.g. Main Entrance X2008" /></div>
          <div class="form-group"><label>Serial Number</label><input id="dev-sn" class="input" placeholder="e.g. TDBD242100623" /></div>
          <div class="form-group"><label>Purpose</label><select id="dev-purpose" class="select"><option value="CHECK_IN">CHECK_IN (Entrance)</option><option value="CHECK_OUT">CHECK_OUT (Exit)</option></select></div>
          <div class="form-group"><label>Device LAN IP (Optional)</label><input id="dev-ip" class="input" placeholder="e.g. 192.168.1.201" /></div>
        </div>
        <div class="row-actions">
          <button id="wiz-add-dev" class="btn">Register Device</button>
          <button id="wiz-next-5" class="btn btn-primary">Run Connectivity Check</button>
        </div>
      </div>
      <div class="card">
        <h2>Registered Devices (${state.devices.length})</h2>
        ${state.devices.length === 0 ? '<p>No devices registered yet.</p>' : `<table class="table"><thead><tr><th>Name</th><th>Serial</th><th>Purpose</th><th>Status</th></tr></thead><tbody>${devRows}</tbody></table>`}
      </div>`;
    el('wiz-add-dev').onclick = async () => {
      showError('');
      const res = await api.registerDevice({
        deviceName: el('dev-name').value,
        serialNumber: el('dev-sn').value,
        devicePurpose: el('dev-purpose').value,
        localIp: el('dev-ip').value,
      });
      if (!res.success) return showError(res.message);
      await refreshState();
    };
    el('wiz-next-5').onclick = async () => {
      state.diagnostics = await api.runDiagnostics();
      state.wizardStep = 6;
      render();
    };
    return;
  }

  if (step === 6) {
    const rows = (state.diagnostics?.results || []).map((r) => `<tr><td><strong>${escapeHtml(r.label)}</strong></td><td><span class="badge ${escapeHtml(r.status)}">${escapeHtml(formatCheckStatus(r.status))}</span></td><td>${escapeHtml(r.evidence)} ${r.action ? `<div class="stat-sub">${escapeHtml(r.action)}</div>` : ''}</td></tr>`).join('');
    container.innerHTML = `
      <div class="card">
        <h2>Verify Connectivity</h2>
        <table class="table"><thead><tr><th>Check</th><th>Result</th><th>Details</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="row-actions">
          <button id="wiz-retest-6" class="btn">Re-run Diagnostics</button>
          <button id="wiz-next-6" class="btn btn-primary">Finish Setup</button>
        </div>
      </div>`;
    el('wiz-retest-6').onclick = async () => { state.diagnostics = await api.runDiagnostics(); render(); };
    el('wiz-next-6').onclick = async () => {
      if (d.config.replacesBridgeId) {
        await api.completeReplacement(true);
      }
      state.wizardStep = 7;
      await refreshState();
    };
    return;
  }

  container.innerHTML = `
    <div class="card">
      <h2>Setup Complete</h2>
      <div class="alert alert-ok">GymOS Connect is paired with <strong>${escapeHtml(d.config.tenant?.name || '')}</strong> (${escapeHtml(d.config.branch?.name || '')}).</div>
      <p>Closing this window will minimize GymOS Connect to the system tray. The background bridge service continues running automatically.</p>
      <div class="row-actions">
        <button id="wiz-finish" class="btn btn-primary">Open GymOS Connect Dashboard</button>
        <button id="wiz-web" class="btn">Open GymOS Web Dashboard</button>
      </div>
    </div>`;
  el('wiz-finish').onclick = () => { state.wizardStep = 1; state.activeTab = 'overview'; render(); };
  el('wiz-web').onclick = () => api.openExternal('https://manandmachine.in');
}

function renderMainTabs() {
  const d = state.data;
  const cfg = d.config;
  const container = el('view-container');
  const q = d.sqlite?.queue || { pending: 0, failed: 0, delivered: 0 };

  if (state.activeTab === 'overview') {
    el('page-title').textContent = 'Overview';
    el('page-subtitle').textContent = `${cfg.tenant?.name || 'Gym'} — ${cfg.branch?.name || 'Branch'}`;
    const localIp = d.selectedIp || d.recommendedIp;
    const adapterName = d.selectedAdapter?.name || 'No physical LAN adapter';
    const admsPort = cfg.bridgePort || 8081;
    const cloudInfo = d.localHealth?.data?.cloud || {};
    const heartbeatInfo = d.localHealth?.data?.heartbeat || {};
    const cloudReachable = d.cloudHealth ? d.cloudHealth.reachable : cloudInfo.reachable;
    const cloudStatusText = cloudReachable === true ? 'Reachable (HTTP 200)' : cloudReachable === false ? 'Unreachable' : 'Unknown';
    const heartbeatStatusText = !d.localHealth?.reachable
      ? 'Inactive (Service Offline)'
      : heartbeatInfo.lastSuccessAt
        ? `Active (${fmtTime(heartbeatInfo.lastSuccessAt)})`
        : heartbeatInfo.lastError
          ? `Failed (${heartbeatInfo.lastError})`
          : 'Pending';
    const lastDeviceComm = state.devices
      .map((dev) => dev.localLastSeenAt || dev.lastHeartbeatAt)
      .filter(Boolean)
      .sort()
      .pop();
    const configError = !d.localHealth?.reachable
      ? (d.serviceDiagnostics?.lastError
          ? `Background service is offline: ${d.serviceDiagnostics.lastError}${d.serviceDiagnostics.hint ? ` — ${d.serviceDiagnostics.hint}` : ''}`
          : 'Background service is not running or ADMS port is not listening. Check Diagnostics or Windows Services.')
      : cloudReachable === false
        ? `Cloud connectivity error: ${d.cloudHealth?.error || cloudInfo.lastError || 'GymOS Cloud unreachable'}`
        : !d.firewallStatus?.configured && d.firewallStatus?.supported
          ? 'Windows Firewall rule "GymOS Connect ADMS" is missing or disabled.'
          : '';
    container.innerHTML = `
      ${configError ? `<div class="alert alert-warning">${escapeHtml(configError)}</div>` : ''}
      <div class="grid-3" style="margin-bottom:14px;">
        <div class="stat-box"><div class="stat-label">Workspace Pairing</div><div class="stat-value">${cfg.paired ? 'Paired' : 'Not Paired'}</div><div class="stat-sub">${escapeHtml(cfg.bridgeName || cfg.tenant?.name || '')}</div></div>
        <div class="stat-box"><div class="stat-label">Background Service</div><div class="stat-value">${d.localHealth?.reachable ? 'Running & Listening' : escapeHtml(d.serviceStatus?.statusText || 'Offline')}</div><div class="stat-sub">Windows Service: ${escapeHtml(d.serviceStatus?.statusText || 'Unknown')}</div></div>
        <div class="stat-box"><div class="stat-label">Cloud & Heartbeat</div><div class="stat-value">${escapeHtml(cloudStatusText)}</div><div class="stat-sub">Heartbeat: ${escapeHtml(heartbeatStatusText)}</div></div>
      </div>
      <div class="grid-3" style="margin-bottom:14px;">
        <div class="stat-box"><div class="stat-label">Device Server Config</div><div class="stat-value mono">${escapeHtml(localIp)}:${escapeHtml(admsPort)}</div><div class="stat-sub">Adapter: ${escapeHtml(adapterName)}</div></div>
        <div class="stat-box"><div class="stat-label">Connected Devices</div><div class="stat-value">${state.devices.length}</div><div class="stat-sub">Last comm: ${fmtTime(lastDeviceComm)}</div></div>
        <div class="stat-box"><div class="stat-label">Offline Queue & Sync</div><div class="stat-value">${d.sqlite?.todaySyncedCount || 0} synced today</div><div class="stat-sub">Pending: ${q.pending} | Failed: ${q.failed}</div></div>
      </div>`;
    return;
  }

  if (state.activeTab === 'devices') {
    el('page-title').textContent = 'Biometric Devices';
    el('page-subtitle').textContent = 'Registered and pending terminals for this branch';
    const pendingRows = (state.pendingDevices || []).map((pd) => `<tr><td class="mono"><strong>${escapeHtml(pd.serialNumber)}</strong></td><td>${escapeHtml([pd.manufacturer, pd.model].filter(Boolean).join(' ') || 'Not available')}</td><td class="mono">${escapeHtml(pd.localIp || '—')}</td><td>${fmtTime(pd.lastSeenAt)}</td><td><span class="badge PENDING">Detected — awaiting approval</span></td></tr>`).join('');
    const rows = state.devices.map((dev) => `<tr><td><strong>${escapeHtml(dev.deviceName)}</strong></td><td class="mono">${escapeHtml(dev.serialNumber)}</td><td>${escapeHtml([dev.manufacturer, dev.model].filter(Boolean).join(' ') || '—')}</td><td>${escapeHtml(dev.devicePurpose)}</td><td><span class="badge ${escapeHtml(dev.status)}">${escapeHtml(dev.status)}</span></td><td>${fmtTime(dev.localLastSeenAt || dev.lastHeartbeatAt)}</td></tr>`).join('');
    container.innerHTML = `
      ${(state.pendingDevices || []).length > 0 ? `
      <div class="card">
        <h2>Pending Detected Devices (${state.pendingDevices.length})</h2>
        <p style="font-size:12px;opacity:0.8;margin-bottom:8px;">These machines communicated with GymOS Connect and are awaiting administrator approval in the web dashboard or below.</p>
        <table class="table"><thead><tr><th>Serial</th><th>Model</th><th>Local IP</th><th>Last Seen</th><th>Status</th></tr></thead><tbody>${pendingRows}</tbody></table>
      </div>` : ''}
      <div class="card">
        <h2>Register Device</h2>
        <div class="grid-2">
          <div class="form-group"><label>Device Name</label><input id="tab-dev-name" class="input" placeholder="e.g. Main entrance" /></div>
          <div class="form-group"><label>Serial Number</label><input id="tab-dev-sn" class="input" placeholder="Enter device serial number" /></div>
          <div class="form-group"><label>Purpose</label><select id="tab-dev-purpose" class="select"><option value="CHECK_IN">CHECK_IN</option><option value="CHECK_OUT">CHECK_OUT</option></select></div>
          <div class="form-group"><label>Local IP (Optional)</label><input id="tab-dev-ip" class="input" placeholder="Optional device IP" /></div>
        </div>
        <button id="tab-add-dev" class="btn btn-primary">Add Device</button>
      </div>
      <div class="card">
        <h2>Connected Devices (${state.devices.length})</h2>
        ${state.devices.length === 0 ? '<p>No devices registered yet.</p>' : `<table class="table"><thead><tr><th>Name</th><th>Serial</th><th>Model</th><th>Purpose</th><th>Status</th><th>Last Communication</th></tr></thead><tbody>${rows}</tbody></table>`}
      </div>
      ${state.devices.length > 0 ? `
      <div class="card">
        <h2>Read-Only Existing User Discovery (Migration)</h2>
        <p style="font-size:12px;opacity:0.8;margin-bottom:10px;">Safely query existing users on a compatible ADMS device without creating, modifying, or deleting any device records.</p>
        <div class="grid-2">
          <div class="form-group">
            <label>Select Device</label>
            <select id="disc-dev-select" class="select">
              ${state.devices.map((d) => `<option value="${escapeHtml(d._id)}" ${state.discoveryDeviceId === d._id ? 'selected' : ''}>${escapeHtml(d.deviceName)} (${escapeHtml(d.serialNumber)})</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Target Migration Session</label>
            <select id="disc-session-select" class="select">
              <option value="">Select active migration session</option>
              ${(state.migrationSessions || []).map((s) => `<option value="${escapeHtml(s._id)}">${escapeHtml(s.name)} (${escapeHtml(s.status)})</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="row-actions" style="margin-top:8px;">
          <button id="disc-trigger-btn" class="btn btn-primary">Discover Users (Read-Only)</button>
          <button id="disc-refresh-btn" class="btn">Refresh Retrieved Users</button>
          <button id="disc-submit-btn" class="btn" ${(state.discoveredUsers || []).length === 0 ? 'disabled' : ''}>Submit to Migration Session</button>
        </div>
        ${state.discoveryStatusMsg ? `<p style="font-size:12px;margin-top:8px;">${escapeHtml(state.discoveryStatusMsg)}</p>` : ''}
        ${(state.discoveredUsers || []).length > 0 ? `
        <table class="table" style="margin-top:12px;">
          <thead><tr><th>Biometric ID</th><th>Device Name</th><th>Face Status</th><th>Fingerprint Status</th></tr></thead>
          <tbody>
            ${state.discoveredUsers.map((u) => `<tr><td class="mono">${escapeHtml(u.biometricPin)}</td><td>${escapeHtml(u.fullName || '—')}</td><td>${escapeHtml(u.faceStatus || 'UNKNOWN')}</td><td>${escapeHtml(u.fingerprintStatus || 'UNKNOWN')}</td></tr>`).join('')}
          </tbody>
        </table>` : ''}
      </div>` : ''}`;
    el('tab-add-dev').onclick = async () => {
      showError('');
      const res = await api.registerDevice({
        deviceName: el('tab-dev-name').value,
        serialNumber: el('tab-dev-sn').value,
        devicePurpose: el('tab-dev-purpose').value,
        localIp: el('tab-dev-ip').value,
      });
      if (!res.success) return showError(res.message);
      await refreshState();
    };
    if (el('disc-trigger-btn')) {
      el('disc-trigger-btn').onclick = async () => {
        showError('');
        const devId = el('disc-dev-select').value;
        state.discoveryDeviceId = devId;
        const [discRes, sessRes] = await Promise.all([
          api.discoverDeviceUsers(devId),
          api.listMigrationSessions(),
        ]);
        state.migrationSessions = sessRes.sessions || [];
        if (!discRes.success) return showError(discRes.message);
        state.discoveryStatusMsg = discRes.queued
          ? `Read-only discovery command queued (Command ID: ${discRes.commandId}). Click Refresh Retrieved Users after device poll.`
          : (discRes.message || 'Device does not support remote ADMS user enumeration.');
        const fetched = await api.getDiscoveredUsers(devId);
        state.discoveredUsers = fetched.users || [];
        render();
      };
      el('disc-refresh-btn').onclick = async () => {
        showError('');
        const devId = el('disc-dev-select').value;
        state.discoveryDeviceId = devId;
        const [fetched, sessRes] = await Promise.all([
          api.getDiscoveredUsers(devId),
          api.listMigrationSessions(),
        ]);
        state.migrationSessions = sessRes.sessions || [];
        if (!fetched.success) return showError(fetched.message);
        state.discoveredUsers = fetched.users || [];
        state.discoveryStatusMsg = `Retrieved ${state.discoveredUsers.length} user(s) from device cache.`;
        render();
      };
      el('disc-submit-btn').onclick = async () => {
        showError('');
        const devId = el('disc-dev-select').value;
        const sessionId = el('disc-session-select').value;
        if (!sessionId) return showError('Please select a target Migration Session first.');
        const res = await api.submitDiscoveredUsers({
          sessionId,
          deviceId: devId,
          users: state.discoveredUsers || [],
        });
        if (!res.success) return showError(res.message);
        state.discoveryStatusMsg = `Submitted ${res.importedCount} discovered user(s) to migration session.`;
        render();
      };
    }
    return;
  }

  if (state.activeTab === 'activity') {
    el('page-title').textContent = 'Activity';
    el('page-subtitle').textContent = 'Sanitized synchronization and service lifecycle events';
    const actRows = (d.sqlite?.activity || []).map((a) => `<tr><td class="mono">${fmtTime(a.createdAt)}</td><td>${escapeHtml(a.category)}</td><td><span class="badge ${escapeHtml(a.level === 'ERROR' ? 'FAILED' : 'PASSED')}">${escapeHtml(a.level)}</span></td><td>${escapeHtml(a.message)}</td></tr>`).join('');
    container.innerHTML = `<div class="card"><h2>Recent Activity</h2>${actRows ? `<table class="table"><thead><tr><th>Time</th><th>Category</th><th>Level</th><th>Event</th></tr></thead><tbody>${actRows}</tbody></table>` : '<p>No activity recorded yet.</p>'}</div>`;
    return;
  }

  if (state.activeTab === 'diagnostics') {
    el('page-title').textContent = 'Diagnostics';
    el('page-subtitle').textContent = 'Real-time connectivity, firewall, service, and SQLite health';
    const rows = (state.diagnostics?.results || []).map((r) => `<tr><td><strong>${escapeHtml(r.label)}</strong></td><td><span class="badge ${escapeHtml(r.status)}">${escapeHtml(formatCheckStatus(r.status))}</span></td><td>${escapeHtml(r.evidence)} ${r.action ? `<div class="stat-sub">${escapeHtml(r.action)}</div>` : ''}</td></tr>`).join('');
    container.innerHTML = `
      <div class="card">
        <div class="row-actions" style="margin-top:0; margin-bottom:14px;">
          <button id="diag-run" class="btn btn-primary">Run All Diagnostics</button>
          <button id="diag-restart" class="btn">Restart Service</button>
          <button id="diag-export" class="btn">Export Sanitized Report</button>
        </div>
        ${rows ? `<table class="table"><thead><tr><th>Check</th><th>Status</th><th>Evidence</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>Click "Run All Diagnostics" to inspect all 11 connectivity checks.</p>'}
      </div>`;
    el('diag-run').onclick = async () => { state.diagnostics = await api.runDiagnostics(); render(); };
    el('diag-restart').onclick = async () => { const r = await api.restartService(); if (!r.ok) showError(r.message); await refreshState(); };
    el('diag-export').onclick = async () => { await api.exportDiagnostics(); };
    return;
  }

  if (state.activeTab === 'settings') {
    el('page-title').textContent = 'Settings';
    el('page-subtitle').textContent = 'Computer identity, network port, updates, and pairing';
    container.innerHTML = `
      <div class="card">
        <h2>Bridge Configuration</h2>
        <div class="grid-2">
          <div class="form-group"><label>Computer Display Name</label><input id="set-name" class="input" value="${escapeHtml(cfg.bridgeName || '')}" /></div>
          <div class="form-group"><label>ADMS Listening Port</label><input id="set-port" class="input" type="number" value="${escapeHtml(cfg.bridgePort || 8081)}" /></div>
        </div>
        <p><strong>Bridge ID:</strong> <span class="mono">${escapeHtml(cfg.bridgeId || '')}</span> | <strong>Paired:</strong> ${fmtTime(cfg.pairedAt)}</p>
        <div class="row-actions">
          <button id="set-save" class="btn btn-primary">Save Settings</button>
          <button id="set-updates" class="btn">Check for Updates</button>
          <button id="set-disconnect" class="btn btn-danger">Disconnect & Unpair</button>
        </div>
      </div>`;
    el('set-save').onclick = async () => {
      await api.saveSettings({ bridgeName: el('set-name').value, bridgePort: Number(el('set-port').value) });
      await refreshState();
    };
    el('set-updates').onclick = async () => {
      const u = await api.checkUpdates();
      if (!u.success) return showError(u.message);
      showError('');
      alert(`Current: v${u.currentVersion} | Latest: v${u.latestVersion} | Code Signed: ${u.signed ? 'Yes' : 'No (manual update only)'}`);
    };
    el('set-disconnect').onclick = async () => {
      await api.disconnectBridge();
      state.wizardStep = 1;
      await refreshState();
    };
  }
}

function render() {
  renderSidebarAndHeader();
  if (!state.data?.config?.paired || state.wizardStep > 1) {
    renderWizard();
  } else {
    renderMainTabs();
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
