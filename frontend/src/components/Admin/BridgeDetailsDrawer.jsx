import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Computer,
  Copy,
  Download,
  KeyRound,
  Network,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

const formatGymTime = (ts) => {
  if (!ts) return 'Not available';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Not available';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const isWildcardIp = (ip) => {
  const s = String(ip || '').trim().toLowerCase();
  return !s || s === '0.0.0.0' || s === '::' || s === '::1' || s === '127.0.0.1' || s === 'localhost';
};

export default function BridgeDetailsDrawer({
  bridge,
  devices = [],
  onClose,
  onTroubleshoot,
  onDownloadBundle,
  onReplace,
  onRotateKey,
  onRevoke,
  showToast,
}) {
  const [tab, setTab] = useState('overview'); // 'overview' | 'errors' | 'advanced'
  const [selectedAdapterIp, setSelectedAdapterIp] = useState('');

  const assignedDevices = useMemo(() => {
    if (!bridge) return [];
    const assignedIds = new Set(
      (bridge.assignedDeviceIds || []).map((d) => String(d?._id || d || '')).filter(Boolean)
    );
    if (assignedIds.size === 0) return [];
    return devices.filter((d) => assignedIds.has(String(d._id)));
  }, [bridge, devices]);

  const adapters = useMemo(() => {
    const list = Array.isArray(bridge?.networkAdapters) ? bridge.networkAdapters : [];
    return list.filter((a) => a && a.address && !isWildcardIp(a.address));
  }, [bridge]);

  const verifiedLanIp = useMemo(() => {
    if (selectedAdapterIp && !isWildcardIp(selectedAdapterIp)) return selectedAdapterIp;
    if (bridge?.lanIp && !isWildcardIp(bridge.lanIp)) return bridge.lanIp;
    const rec = adapters.find((a) => a.recommended) || adapters[0];
    return rec?.address || null;
  }, [selectedAdapterIp, bridge, adapters]);

  if (!bridge) return null;

  const port = bridge.bridgePort || 8081;
  const bindAddress = bridge.bindAddress || null;
  const healthStatus = bridge.healthStatus || (bridge.connected ? 'CONNECTED' : 'CONNECTION_LOST');
  const healthLabel = bridge.healthLabel || (bridge.connected ? 'Connected' : 'Connection Lost');
  const badgeCls =
    healthStatus === 'CONNECTED'
      ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
      : healthStatus === 'ATTENTION_REQUIRED' || healthStatus === 'SYNCHRONIZING' || healthStatus === 'SETUP_REQUIRED'
        ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
        : 'bg-rose-500/10 text-rose-500 border-rose-500/30';

  const copyValue = async (val, label) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(String(val));
      showToast?.('success', `${label} copied to clipboard.`);
    } catch {
      showToast?.('error', `Could not copy ${label}.`);
    }
  };

  const recentErrors = Array.isArray(bridge.recentErrors) ? [...bridge.recentErrors].reverse() : [];
  if (bridge.lastError && !recentErrors.some((e) => e.message === bridge.lastError)) {
    recentErrors.unshift({ message: bridge.lastError, timestamp: bridge.lastHeartbeatAt || bridge.updatedAt });
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55" role="dialog" aria-modal="true" aria-label="Computer details">
      <div className="w-full max-w-xl h-full bg-[var(--bg-card)] border-l border-[var(--border-primary)] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-primary)]/25 flex items-center justify-center shrink-0 mt-0.5">
              <Computer className="w-4 h-4 text-[var(--accent-primary)]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  {bridge.bridgeName || bridge.hostName || 'Reception Computer'}
                </h2>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${badgeCls}`}>
                  {bridge.connected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                  {healthLabel}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {bridge.branchId?.name || 'Branch unavailable'}
                {bridge.branchId?.city ? ` (${bridge.branchId.city})` : ''}
                {bridge.softwareVersion ? ` · GymOS Connect v${bridge.softwareVersion}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Tabs */}
        <div className="px-5 border-b border-[var(--border-primary)] flex items-center gap-4 text-xs">
          {[
            { key: 'overview', label: 'Overview' },
            { key: 'errors', label: `Recent Errors${recentErrors.length > 0 ? ` (${recentErrors.length})` : ''}` },
            { key: 'advanced', label: 'Advanced' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`py-2.5 font-medium border-b-2 transition-colors cursor-pointer ${
                tab === t.key
                  ? 'border-[var(--accent-solid)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {tab === 'overview' && (
            <>
              {/* Connection info */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Connection Information
                </h3>
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] grid grid-cols-2 divide-y divide-[var(--border-secondary)] text-xs">
                  <div className="px-3.5 py-2.5">
                    <span className="text-[11px] text-[var(--text-muted)] block">Connectivity</span>
                    <span className={`font-medium ${bridge.connected ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {bridge.connected ? 'Connected' : bridge.hasHeartbeat ? 'Connection Lost' : 'Setup Required'}
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 border-l border-[var(--border-secondary)]">
                    <span className="text-[11px] text-[var(--text-muted)] block">Operational Health</span>
                    <span
                      className={`font-medium ${
                        bridge.operationalStatus === 'HEALTHY'
                          ? 'text-emerald-500'
                          : bridge.operationalStatus === 'ATTENTION_REQUIRED' || bridge.operationalStatus === 'SYNCHRONIZING'
                            ? 'text-amber-500'
                            : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {bridge.operationalStatus === 'HEALTHY'
                        ? 'Healthy'
                        : bridge.operationalStatus === 'ATTENTION_REQUIRED'
                          ? 'Attention Required'
                          : bridge.operationalStatus === 'SYNCHRONIZING'
                            ? 'Synchronizing'
                            : 'Unavailable'}
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5">
                    <span className="text-[11px] text-[var(--text-muted)] block">Last Heartbeat</span>
                    <span className="text-[var(--text-primary)]">{formatGymTime(bridge.lastHeartbeatAt)}</span>
                  </div>
                  <div className="px-3.5 py-2.5 border-l border-[var(--border-secondary)]">
                    <span className="text-[11px] text-[var(--text-muted)] block">Last Successful Sync</span>
                    <span className="text-[var(--text-primary)]">{formatGymTime(bridge.lastSyncAt)}</span>
                  </div>
                  <div className="px-3.5 py-2.5">
                    <span className="text-[11px] text-[var(--text-muted)] block">Software Version</span>
                    <span className="text-[var(--text-primary)]">
                      {bridge.softwareVersion ? `v${bridge.softwareVersion}` : 'Not reported'}
                      {bridge.installerVersion && bridge.installerVersion !== bridge.softwareVersion
                        ? ` (Installer v${bridge.installerVersion})`
                        : ''}
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 border-l border-[var(--border-secondary)]">
                    <span className="text-[11px] text-[var(--text-muted)] block">Computer Host</span>
                    <span className="text-[var(--text-primary)]">{bridge.hostName || 'Not reported'}</span>
                  </div>
                </div>
              </section>

              {/* Network Configuration */}
              <section className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <Network className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Network Configuration
                  </h3>
                </div>
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3.5 space-y-3 text-xs">
                  {adapters.length > 1 && (
                    <div>
                      <label className="text-[11px] text-[var(--text-muted)] block mb-1">Network Adapter</label>
                      <select
                        value={verifiedLanIp || ''}
                        onChange={(e) => setSelectedAdapterIp(e.target.value)}
                        className="w-full h-8 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] px-2 text-xs text-[var(--text-primary)]"
                      >
                        {adapters.map((a) => (
                          <option key={`${a.name}-${a.address}`} value={a.address}>
                            {a.name} — {a.address}{a.recommended ? ' (Recommended)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Computer LAN IPv4</span>
                      {verifiedLanIp ? (
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="font-medium text-[var(--text-primary)]">{verifiedLanIp}</span>
                          <button
                            type="button"
                            onClick={() => copyValue(verifiedLanIp, 'LAN IPv4')}
                            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            title="Copy LAN IPv4"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-amber-500 mt-0.5 block">Not reported by PC yet</span>
                      )}
                    </div>

                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Bridge Listening Port</span>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="font-medium text-[var(--text-primary)]">{port}</span>
                        <button
                          type="button"
                          onClick={() => copyValue(port, 'Bridge Port')}
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                          title="Copy Bridge Port"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {!verifiedLanIp && (
                    <div className="rounded border border-amber-500/30 bg-amber-500/5 px-2.5 py-2 text-[11px] text-[var(--text-secondary)]">
                      Do <strong>not</strong> enter <code className="font-mono">0.0.0.0</code> into your biometric machine.
                      On the reception PC, open <strong>GymOS Connect</strong> or run <code className="font-mono">ipconfig</code> to find its real IPv4 address (e.g. <code className="font-mono">192.168.1.x</code>).
                    </div>
                  )}

                  {verifiedLanIp && (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Enter <strong>{verifiedLanIp}</strong> as the Server Address and <strong>{port}</strong> as the Server Port in your biometric machine&apos;s Cloud Server / ADMS menu.
                    </p>
                  )}

                  <div className="pt-2 border-t border-[var(--border-secondary)] flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">Backend Connectivity</span>
                    <span className="text-[var(--text-primary)] font-medium">
                      {bridge.backendUrl ? (bridge.connected ? 'Reachable' : 'Last seen ' + formatGymTime(bridge.lastHeartbeatAt)) : 'Not available'}
                    </span>
                  </div>
                </div>
              </section>

              {/* Queue Information */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Command &amp; Sync Queues
                </h3>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 space-y-1.5">
                    <span className="font-medium text-[var(--text-primary)] block">Bridge Outbox Queue</span>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Pending upload</span>
                      <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                        {typeof bridge.queuePending === 'number' ? bridge.queuePending : 'Unavailable'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Failed upload</span>
                      <span className={`font-semibold tabular-nums ${(bridge.queueFailed || 0) > 0 ? 'text-amber-500' : 'text-[var(--text-primary)]'}`}>
                        {typeof bridge.queueFailed === 'number' ? bridge.queueFailed : 'Unavailable'}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 space-y-1.5">
                    <span className="font-medium text-[var(--text-primary)] block">Cloud Device Commands</span>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Pending</span>
                      <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                        {typeof bridge.cloudCommands?.pending === 'number' ? bridge.cloudCommands.pending : 'Unavailable'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Failed</span>
                      <span className={`font-semibold tabular-nums ${(bridge.cloudCommands?.failed || 0) > 0 ? 'text-amber-500' : 'text-[var(--text-primary)]'}`}>
                        {typeof bridge.cloudCommands?.failed === 'number' ? bridge.cloudCommands.failed : 'Unavailable'}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Assigned Devices */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Assigned Biometric Devices ({assignedDevices.length})
                </h3>
                {assignedDevices.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--border-primary)] p-4 text-center text-xs text-[var(--text-muted)]">
                    No biometric devices assigned to this computer yet.
                  </div>
                ) : (
                  <div className="rounded-lg border border-[var(--border-primary)] divide-y divide-[var(--border-secondary)] overflow-hidden">
                    {assignedDevices.map((d) => {
                      const online = d.effectiveStatus === 'ONLINE' || d.status === 'ONLINE';
                      return (
                        <div key={d._id} className="px-3.5 py-2.5 bg-[var(--bg-secondary)] flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-medium text-[var(--text-primary)] truncate">{d.deviceName}</div>
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
                              SN: {d.serialNumber}
                              {d.lastKnownNetworkAddress || d.localIp
                                ? ` · Device IP: ${d.lastKnownNetworkAddress || d.localIp}`
                                : ''}
                            </div>
                          </div>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${online ? 'bg-emerald-500/10 text-emerald-500' : 'bg-rose-500/10 text-rose-500'}`}>
                            {online ? 'Online' : 'Offline'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'errors' && (
            <section className="space-y-3">
              {recentErrors.length === 0 ? (
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-6 text-center space-y-1.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto" />
                  <p className="text-xs font-medium text-[var(--text-primary)]">No recent bridge errors reported</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Any connectivity or sync errors reported by GymOS Connect will appear here.
                  </p>
                </div>
              ) : (
                recentErrors.map((err, idx) => (
                  <div key={idx} className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-3 text-xs space-y-1">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[var(--text-primary)] font-medium break-words">{err.message}</p>
                        {err.timestamp && (
                          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{formatGymTime(err.timestamp)}</p>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}

              {(bridge.queueFailed || 0) > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-[var(--text-secondary)]">
                  <strong className="text-amber-500 block mb-0.5">
                    {bridge.queueFailed} failed item(s) in local bridge queue
                  </strong>
                  These are historical or pending upload failures stored on the reception PC&apos;s local SQLite outbox. Open GymOS Connect on the reception PC to inspect or retry them safely.
                </div>
              )}
            </section>
          )}

          {tab === 'advanced' && (
            <section className="space-y-3 text-xs">
              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] divide-y divide-[var(--border-secondary)]">
                {[
                  ['Bridge ID', bridge.bridgeId],
                  ['Masked Security Key', bridge.credentialPrefix ? `${bridge.credentialPrefix}••••••••` : 'Not available'],
                  ['Backend Endpoint', bridge.backendUrl || 'Not available'],
                  ['Server Bind Address', bindAddress || 'Not reported'],
                  ['Listening Port', String(port)],
                  ['Operating System', bridge.osInfo || 'Not reported'],
                  ['Pairing Method', bridge.pairingMethod || 'Unknown'],
                  ['Installation ID', bridge.installationId || 'Not reported'],
                ].map(([label, value]) => (
                  <div key={label} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[var(--text-muted)] shrink-0">{label}</span>
                    <span className="text-[var(--text-primary)] font-mono text-[11px] truncate text-right">{value}</span>
                  </div>
                ))}
              </div>

              {Array.isArray(bridge.capabilities) && bridge.capabilities.length > 0 && (
                <div>
                  <span className="text-[11px] text-[var(--text-muted)] block mb-1.5">Capabilities</span>
                  <div className="flex flex-wrap gap-1.5">
                    {bridge.capabilities.map((c) => (
                      <span key={c} className="px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[11px] text-[var(--text-secondary)]">
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-[11px] text-[var(--text-muted)]">
                Security keys are hashed on the server and cannot be viewed after creation. Use <strong>Rotate Security Key</strong> if you suspect a key was exposed.
              </div>
            </section>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onTroubleshoot?.(bridge)}
              className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" /> Troubleshoot
            </button>
            <button
              type="button"
              onClick={() => onDownloadBundle?.(bridge)}
              className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Setup Bundle
            </button>
          </div>
          {bridge.status !== 'REVOKED' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onReplace?.(bridge)}
                className="h-8 px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
                title="Replace Computer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Replace
              </button>
              <button
                type="button"
                onClick={() => onRotateKey?.(bridge)}
                className="h-8 px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs text-amber-500 inline-flex items-center gap-1 cursor-pointer"
                title="Rotate Security Key"
              >
                <KeyRound className="w-3.5 h-3.5" /> Rotate
              </button>
              <button
                type="button"
                onClick={() => onRevoke?.(bridge)}
                className="h-8 px-2.5 rounded-md border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-xs text-rose-500 inline-flex items-center gap-1 cursor-pointer"
                title="Revoke Connection"
              >
                <Trash2 className="w-3.5 h-3.5" /> Revoke
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
