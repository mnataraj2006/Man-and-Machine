const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const DEFAULT_PRODUCTION_CLOUD_URL = 'https://man-and-machine-2we2.onrender.com';

function getDataRoot() {
  if (process.env.GYMOS_CONNECT_DATA_DIR) {
    return path.resolve(process.env.GYMOS_CONNECT_DATA_DIR);
  }
  if (process.platform === 'win32') {
    const programData = process.env.ProgramData || 'C:\\ProgramData';
    return path.join(programData, 'GymOS Connect');
  }
  return path.join(os.homedir(), '.gymos-connect');
}

function getPaths() {
  const root = getDataRoot();
  return {
    root,
    dataDir: path.join(root, 'data'),
    logsDir: path.join(root, 'logs'),
    configDir: path.join(root, 'config'),
    sqlitePath: path.join(root, 'data', 'bridge.sqlite'),
    configPath: path.join(root, 'config', 'bridge-config.json'),
    credentialPath: path.join(root, 'config', 'bridge-credential.dpapi'),
  };
}

function ensureDirectories() {
  const p = getPaths();
  fs.mkdirSync(p.dataDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(p.logsDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(p.configDir, { recursive: true, mode: 0o700 });
  return p;
}

function getFallbackKey() {
  const seed = `${os.hostname()}|${os.platform()}|${os.arch()}|gymos-connect-v2`;
  return crypto.createHash('sha256').update(seed).digest();
}

function protectSecret(plainText) {
  if (!plainText) return '';
  if (process.platform === 'win32' && process.env.GYMOS_CONNECT_DISABLE_DPAPI !== 'true') {
    try {
      const b64Plain = Buffer.from(String(plainText), 'utf8').toString('base64');
      // Pipe secret via stdin so it never appears in process command-line logs (EDR/Sysmon)
      const ps = 'Add-Type -AssemblyName System.Security; $in = [Console]::In.ReadToEnd().Trim(); $bytes = [Convert]::FromBase64String($in); $enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::LocalMachine); [Convert]::ToBase64String($enc)';
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
        input: b64Plain,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 8000,
      }).trim();
      if (out) {
        return JSON.stringify({ scheme: 'WIN_DPAPI_LOCAL_MACHINE', payload: out });
      }
    } catch {
      // Fall through to AES-256-GCM fallback if PowerShell DPAPI is unavailable
    }
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getFallbackKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    scheme: 'AES_256_GCM_FALLBACK',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    payload: encrypted.toString('base64'),
  });
}

function unprotectSecret(raw) {
  if (!raw) return '';
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return '';
  }

  if (parsed.scheme === 'WIN_DPAPI_LOCAL_MACHINE' && process.platform === 'win32') {
    const payloadStr = String(parsed.payload || '').trim();
    if (!payloadStr || !/^[A-Za-z0-9+/=]+$/.test(payloadStr)) {
      return '';
    }
    const ps = 'Add-Type -AssemblyName System.Security; $in = [Console]::In.ReadToEnd().Trim(); $enc = [Convert]::FromBase64String($in); $dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::LocalMachine); [System.Text.Encoding]::UTF8.GetString($dec)';
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      input: payloadStr,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000,
    }).trim();
  }

  if (parsed.scheme === 'AES_256_GCM_FALLBACK') {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getFallbackKey(),
      Buffer.from(parsed.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(parsed.payload, 'base64')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  }

  return '';
}

function getOrCreateInstallationId(existingConfig = {}) {
  if (existingConfig.installationId) return existingConfig.installationId;
  return `inst_${crypto.randomUUID()}`;
}

function loadConfig() {
  const p = getPaths();
  if (!fs.existsSync(p.configPath)) {
    return {
      paired: false,
      cloudUrl: process.env.GYMOS_CLOUD_URL || DEFAULT_PRODUCTION_CLOUD_URL,
      bridgePort: 8081,
      bridgeHost: '0.0.0.0',
      installationId: getOrCreateInstallationId(),
      notificationsEnabled: true,
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(p.configPath, 'utf8'));
    return {
      paired: Boolean(parsed.paired && parsed.bridgeId),
      cloudUrl: parsed.cloudUrl || process.env.GYMOS_CLOUD_URL || DEFAULT_PRODUCTION_CLOUD_URL,
      bridgePort: Number(parsed.bridgePort) || 8081,
      bridgeHost: parsed.bridgeHost || '0.0.0.0',
      installationId: getOrCreateInstallationId(parsed),
      notificationsEnabled: parsed.notificationsEnabled !== false,
      ...parsed,
    };
  } catch {
    return {
      paired: false,
      cloudUrl: process.env.GYMOS_CLOUD_URL || DEFAULT_PRODUCTION_CLOUD_URL,
      bridgePort: 8081,
      bridgeHost: '0.0.0.0',
      installationId: getOrCreateInstallationId(),
      notificationsEnabled: true,
    };
  }
}

function saveConfig(nextConfig) {
  const p = ensureDirectories();
  const current = loadConfig();
  const merged = {
    ...current,
    ...nextConfig,
    updatedAt: new Date().toISOString(),
  };
  // Never store raw credential inside config JSON
  delete merged.bridgeCredential;
  delete merged.bridgeSharedSecret;
  fs.writeFileSync(p.configPath, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

function saveCredential(secret) {
  const p = ensureDirectories();
  const protectedPayload = protectSecret(secret);
  fs.writeFileSync(p.credentialPath, protectedPayload, { encoding: 'utf8', mode: 0o600 });
}

function loadCredential() {
  const p = getPaths();
  if (!fs.existsSync(p.credentialPath)) return '';
  try {
    const raw = fs.readFileSync(p.credentialPath, 'utf8');
    return unprotectSecret(raw);
  } catch {
    return '';
  }
}

function clearPairing() {
  const p = getPaths();
  if (fs.existsSync(p.credentialPath)) {
    fs.unlinkSync(p.credentialPath);
  }
  const current = loadConfig();
  return saveConfig({
    paired: false,
    bridgeId: '',
    bridgeName: '',
    tenant: null,
    branch: null,
    replacesBridgeId: null,
    pairedAt: null,
    installationId: current.installationId,
  });
}

module.exports = {
  DEFAULT_PRODUCTION_CLOUD_URL,
  getDataRoot,
  getPaths,
  ensureDirectories,
  loadConfig,
  saveConfig,
  saveCredential,
  loadCredential,
  clearPairing,
  protectSecret,
  unprotectSecret,
};
