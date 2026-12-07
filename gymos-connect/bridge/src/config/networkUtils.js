const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { execFileSync } = require('node:child_process');

const VIRTUAL_OR_VPN_KEYWORDS = [
  'vethernet',
  'hyper-v',
  'vmware',
  'virtualbox',
  'vbox',
  'wireguard',
  'tailscale',
  'openvpn',
  'zerotier',
  'docker',
  'wsl',
  'loopback',
  'teredo',
  'isatap',
  'tunnel',
  'hamachi',
  'nordlynx',
];

function isVirtualOrVpnAdapter(name = '') {
  const lower = String(name).toLowerCase();
  return VIRTUAL_OR_VPN_KEYWORDS.some((kw) => lower.includes(kw));
}

function detectNetworkAdapters() {
  const interfaces = os.networkInterfaces();
  const adapters = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (!entry.address || entry.address.startsWith('169.254.')) continue;

      const virtual = isVirtualOrVpnAdapter(name);
      const isPrivateLan =
        entry.address.startsWith('192.168.') ||
        entry.address.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(entry.address);

      adapters.push({
        name,
        address: entry.address,
        netmask: entry.netmask,
        mac: entry.mac,
        virtual,
        isPrivateLan,
        recommended: !virtual && isPrivateLan,
      });
    }
  }

  adapters.sort((a, b) => Number(b.recommended) - Number(a.recommended));
  return adapters;
}

function checkPortAvailable(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', (err) => {
      resolve({ available: false, code: err.code || 'EADDRINUSE', message: err.message });
    });
    tester.once('listening', () => {
      tester.close(() => resolve({ available: true, code: null, message: 'Port is available.' }));
    });
    tester.listen(Number(port), host);
  });
}

function getWindowsServiceStatus(serviceName = 'GymOSConnectBridge') {
  if (process.platform !== 'win32') {
    return { supported: false, installed: false, state: 'NOT_WINDOWS', statusText: 'Non-Windows environment' };
  }
  try {
    const out = execFileSync('sc.exe', ['query', serviceName], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    const running = /STATE\s*:\s*4\s+RUNNING/i.test(out);
    const stopped = /STATE\s*:\s*1\s+STOPPED/i.test(out);
    return {
      supported: true,
      installed: true,
      running,
      state: running ? 'RUNNING' : stopped ? 'STOPPED' : 'TRANSITIONING',
      statusText: running ? 'Running' : stopped ? 'Stopped' : 'Transitioning',
    };
  } catch {
    return {
      supported: true,
      installed: false,
      running: false,
      state: 'NOT_INSTALLED',
      statusText: 'Service not installed',
    };
  }
}

function getFirewallRuleStatus(ruleName = 'GymOS Connect ADMS') {
  if (process.platform !== 'win32') {
    return { supported: false, configured: false, details: 'Non-Windows environment' };
  }
  try {
    const out = execFileSync(
      'netsh',
      ['advfirewall', 'firewall', 'show', 'rule', `name=${ruleName}`],
      { encoding: 'utf8', windowsHide: true, timeout: 5000 }
    );
    const enabled = /Enabled:\s*Yes/i.test(out);
    return {
      supported: true,
      configured: enabled,
      details: enabled ? 'Inbound LAN ADMS rule active (Private/Domain)' : 'Rule exists but is disabled',
    };
  } catch {
    return {
      supported: true,
      configured: false,
      details: 'Firewall rule not found',
    };
  }
}

function readServiceStartupDiagnostics(logsDir) {
  const result = {
    lastError: '',
    hint: '',
    source: '',
    ts: null,
  };
  if (!logsDir || !fs.existsSync(logsDir)) return result;

  const startupLog = path.join(logsDir, 'startup-error.log');
  if (fs.existsSync(startupLog)) {
    try {
      const lines = fs.readFileSync(startupLog, 'utf8').trim().split(/\r?\n/).filter(Boolean);
      if (lines.length > 0) {
        const last = JSON.parse(lines[lines.length - 1]);
        result.lastError = last.message || '';
        result.hint = last.hint || '';
        result.source = 'startup-error.log';
        result.ts = last.ts || null;
        return result;
      }
    } catch {
      // fall through to wrapper log
    }
  }

  const wrapperLog = path.join(logsDir, 'GymOS-Connect-Service.wrapper.log');
  if (fs.existsSync(wrapperLog)) {
    try {
      const lines = fs.readFileSync(wrapperLog, 'utf8').trim().split(/\r?\n/);
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        if (lines[i].includes('ERROR -') || lines[i].includes('Win32Exception')) {
          result.lastError = lines.slice(i, Math.min(i + 2, lines.length)).join(' | ').trim();
          result.source = 'GymOS-Connect-Service.wrapper.log';
          result.hint = lines[i].includes('cannot find the file')
            ? 'Service executable path mismatch. Re-run the GymOS Connect v2.0.2+ installer as Administrator.'
            : 'Inspect GymOS-Connect-Service.wrapper.log in ProgramData\\GymOS Connect\\logs.';
          return result;
        }
      }
    } catch {
      // ignore
    }
  }

  return result;
}

module.exports = {
  detectNetworkAdapters,
  checkPortAvailable,
  getWindowsServiceStatus,
  getFirewallRuleStatus,
  isVirtualOrVpnAdapter,
  readServiceStartupDiagnostics,
};
