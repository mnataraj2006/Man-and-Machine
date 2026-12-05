const os = require('node:os');

function getLocalLanIps() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    for (const addr of addrs || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        ips.push({ interface: name, address: addr.address });
      }
    }
  }
  return ips;
}

function buildDiagnosticsPayload({ settings, queue, renderClient, deviceRegistry, healthMonitor }) {
  const snapshot = healthMonitor.getStatusSnapshot();
  const lanIps = getLocalLanIps();
  const recentEvents = typeof queue.getRecentEventsSummary === 'function'
    ? queue.getRecentEventsSummary(10)
    : [];

  return {
    ...snapshot,
    network: {
      lanIps,
      bridgePort: settings.bridgePort,
      firewallNote: 'Inbound TCP port must be allowed on Private/Domain LAN profile only (never Public).',
    },
    recentEvents,
  };
}

function renderDashboardHtml(diagnostics) {
  const initialJson = JSON.stringify(diagnostics).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Man &amp; Machine — ADMS Bridge Diagnostics</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0d0d0d; color: #f5f5f5; margin: 0; padding: 24px; }
    .wrap { max-width: 1080px; margin: 0 auto; }
    h1 { margin: 0 0 4px; font-size: 22px; letter-spacing: 0.04em; text-transform: uppercase; }
    .sub { color: #9a9a9a; font-size: 13px; margin-bottom: 20px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .card { background: #181818; border: 1px solid #2b2b2b; border-radius: 12px; padding: 16px; }
    .label { font-size: 11px; text-transform: uppercase; color: #8c8c8c; margin-bottom: 6px; letter-spacing: 0.06em; }
    .val { font-size: 18px; font-weight: 700; font-family: ui-monospace, monospace; }
    .ok { color: #34d399; }
    .warn { color: #fbbf24; }
    .err { color: #f87171; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
    button { background: #222; color: #f5f5f5; border: 1px solid #3a3a3a; border-radius: 8px; padding: 9px 14px; font-size: 12px; font-weight: 600; cursor: pointer; text-transform: uppercase; }
    button:hover { border-color: #eb3e2e; }
    button.primary { background: #eb3e2e; border-color: #eb3e2e; color: #fff; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #262626; font-family: ui-monospace, monospace; }
    th { color: #8c8c8c; font-size: 11px; text-transform: uppercase; }
    .guide { font-size: 13px; line-height: 1.55; color: #cfcfcf; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; background: #242424; border: 1px solid #353535; }
    #toast { font-size: 12px; color: #34d399; margin-left: 8px; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Man &amp; Machine — ADMS Bridge</h1>
    <div class="sub">Localhost-only diagnostics &amp; control panel (secrets are never exposed)</div>

    <div class="actions">
      <button class="primary" onclick="refreshData()">Refresh</button>
      <button onclick="postAction('/api/control/flush', 'Queue flush triggered')">Flush Queue Now</button>
      <button onclick="postAction('/api/control/refresh-registry', 'Device registry refreshed')">Sync Device Registry</button>
      <span id="toast"></span>
    </div>

    <div class="grid" id="summaryCards"></div>

    <div class="card" style="margin-bottom: 16px;">
      <div class="label">X2008 Network Configuration (Manual Step on Device)</div>
      <div id="networkInfo" class="guide"></div>
    </div>

    <div class="card" style="margin-bottom: 16px;">
      <div class="label">Connected Biometric Devices</div>
      <table>
        <thead><tr><th>Serial</th><th>Last Seen</th><th>Last Attlog</th><th>Last IP</th><th>Cloud Error</th></tr></thead>
        <tbody id="devicesBody"></tbody>
      </table>
    </div>

    <div class="card" style="margin-bottom: 16px;">
      <div class="label">Recent ADMS Events (Outbox)</div>
      <table>
        <thead><tr><th>ID</th><th>Serial</th><th>Table</th><th>Lines</th><th>Status</th><th>Time</th></tr></thead>
        <tbody id="eventsBody"></tbody>
      </table>
    </div>

    <div class="card">
      <div class="label">Troubleshooting &amp; Service Control</div>
      <div class="guide">
        • <strong>Start / Stop / Restart Service:</strong> Use the Desktop shortcuts (<em>Start/Stop/Restart Bridge</em>) or run <code>net start ManAndMachineADMSBridge</code> as Administrator.<br/>
        • <strong>Device not appearing:</strong> Ensure X2008 Cloud Server Address matches the LAN IP above, Port is <code>8081</code>, and HTTPS is <code>OFF</code>.<br/>
        • <strong>Cloud unreachable:</strong> Events are safely queued in local SQLite and auto-deliver when internet/Render recovers.
      </div>
    </div>
  </div>

  <script>
    let data = ${initialJson};
    const fmt = (ts) => ts ? new Date(ts).toLocaleString() : '—';
    function render(d) {
      const cloudOk = d.cloud && d.cloud.reachable;
      const cards = [
        { label: 'Bridge Status', val: d.status.toUpperCase(), cls: d.status === 'healthy' ? 'ok' : 'warn' },
        { label: 'Render Backend', val: cloudOk === true ? 'CONNECTED' : cloudOk === false ? 'UNREACHABLE' : 'UNKNOWN', cls: cloudOk === true ? 'ok' : cloudOk === false ? 'err' : 'warn' },
        { label: 'Authorized Devices', val: (d.registry && d.registry.authorizedSerials ? d.registry.authorizedSerials.length : 0), cls: '' },
        { label: 'Outbox (Pending / Failed)', val: (d.queue.pending || 0) + ' / ' + (d.queue.failed || 0), cls: (d.queue.failed || 0) > 0 ? 'err' : '' },
      ];
      document.getElementById('summaryCards').innerHTML = cards.map(c =>
        '<div class="card"><div class="label">' + c.label + '</div><div class="val ' + c.cls + '">' + c.val + '</div></div>'
      ).join('');

      const ips = (d.network && d.network.lanIps) || [];
      const ipText = ips.length ? ips.map(i => '<span class="pill">' + i.address + ' (' + i.interface + ')</span>').join(' ') : 'No non-loopback IPv4 detected';
      document.getElementById('networkInfo').innerHTML =
        'Configure X2008 <strong>Server Address</strong> to this PC LAN IP: ' + ipText +
        ' &nbsp;|&nbsp; <strong>Port:</strong> <code>' + d.network.bridgePort + '</code> &nbsp;|&nbsp; <strong>HTTPS:</strong> OFF';

      const devs = d.devices || [];
      document.getElementById('devicesBody').innerHTML = devs.length
        ? devs.map(x => '<tr><td>' + x.deviceSerial + '</td><td>' + fmt(x.lastSeenAt) + '</td><td>' + fmt(x.lastAttlogAt) + '</td><td>' + (x.lastIp || '—') + '</td><td>' + (x.lastCloudError || 'None') + '</td></tr>').join('')
        : '<tr><td colspan="5">No device heartbeats recorded yet.</td></tr>';

      const evs = d.recentEvents || [];
      document.getElementById('eventsBody').innerHTML = evs.length
        ? evs.map(e => '<tr><td>' + e.id + '</td><td>' + e.deviceSerial + '</td><td>' + e.tableName + '</td><td>' + e.lineCount + '</td><td>' + e.status + '</td><td>' + fmt(e.createdAt) + '</td></tr>').join('')
        : '<tr><td colspan="6">No ADMS events queued yet.</td></tr>';
    }
    async function refreshData() {
      const r = await fetch('/api/diagnostics');
      data = await r.json();
      render(data);
    }
    async function postAction(url, msg) {
      await fetch(url, { method: 'POST' });
      document.getElementById('toast').textContent = msg;
      setTimeout(() => { document.getElementById('toast').textContent = ''; }, 3000);
      await refreshData();
    }
    render(data);
    setInterval(refreshData, 10000);
  </script>
</body>
</html>`;
}

module.exports = {
  getLocalLanIps,
  buildDiagnosticsPayload,
  renderDashboardHtml,
};
