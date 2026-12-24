import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';

export default function TroubleshootingDrawer({
  isOpen,
  onClose,
  bridges = [],
  devices = [],
  targetBridge = null,
  releaseInfo = null,
  failedDeletionsCount = 0,
  onRefresh,
  onDownloadInstaller,
  onOpenConnectWizard,
  onOpenFailedDeletions,
  onViewBridge,
}) {
  const issues = useMemo(() => {
    const list = [];
    const scopedBridges = targetBridge ? [targetBridge] : bridges.filter((b) => b.status !== 'REVOKED');
    const latestVersion = releaseInfo?.version || null;

    if (scopedBridges.length === 0) {
      list.push({
        id: 'no-bridge',
        severity: 'warning',
        title: 'No reception computer connected',
        what: 'No active GymOS Connect installation is paired with this branch.',
        why: 'Physical biometric machines need GymOS Connect running on a reception PC to forward check-ins securely.',
        cause: 'GymOS Connect has not been installed or paired yet.',
        action: 'Use Connect Computer to download the installer and pair your reception PC.',
        cta: { label: 'Connect Computer', onClick: onOpenConnectWizard },
      });
    }

    for (const b of scopedBridges) {
      const name = b.bridgeName || b.hostName || 'Reception Computer';

      if (!b.hasHeartbeat) {
        list.push({
          id: `no-hb-${b._id}`,
          severity: 'warning',
          title: `${name}: Waiting for first heartbeat`,
          what: 'This computer is registered, but GymOS has not received a heartbeat yet.',
          why: 'Until the first heartbeat arrives, attendance syncing is inactive.',
          cause: 'Pairing may not be finished, or the Windows service is stopped.',
          action: 'Open GymOS Connect on the reception PC and verify it shows Connected.',
          cta: { label: 'View Details', onClick: () => onViewBridge?.(b) },
        });
      } else if (!b.connected) {
        list.push({
          id: `offline-${b._id}`,
          severity: 'error',
          title: `${name}: Connection lost`,
          what: 'No heartbeat has been received from this computer in the last 3 minutes.',
          why: 'Live attendance punches and remote user changes are paused until the computer reconnects.',
          cause: 'The PC may be turned off, asleep, offline, or the GymOS Connect service stopped.',
          action: 'Turn on the reception PC, check its internet connection, and confirm GymOS Connect is running.',
          cta: { label: 'Refresh Status', onClick: onRefresh },
        });
      }

      if (b.lastError) {
        list.push({
          id: `err-${b._id}`,
          severity: 'error',
          title: `${name}: Backend communication error`,
          what: b.lastError,
          why: 'Errors talking to GymOS can delay attendance uploads and device commands.',
          cause: 'Temporary internet disruption, firewall blocking outbound HTTPS, or invalid security key.',
          action: 'Check internet connectivity on the PC. If you see 401/Unauthorized errors, replace or rotate the key.',
          cta: { label: 'View Details', onClick: () => onViewBridge?.(b) },
        });
      }

      if (!b.lanIp && b.connected) {
        list.push({
          id: `lan-ip-${b._id}`,
          severity: 'info',
          title: `${name}: Computer LAN IP not reported`,
          what: 'This version of GymOS Connect reports its bind address (0.0.0.0) instead of a LAN IPv4 address.',
          why: '0.0.0.0 cannot be entered into a physical biometric machine’s server address setting.',
          cause: 'An older GymOS Connect build is running on the reception PC.',
          action: 'Check the PC’s local IPv4 address inside GymOS Connect or via ipconfig (e.g. 192.168.1.x), or update GymOS Connect when available.',
          cta: releaseInfo?.installerAvailable
            ? { label: 'Download Update', onClick: onDownloadInstaller }
            : null,
        });
      }

      if ((b.queueFailed || 0) > 0) {
        list.push({
          id: `qfail-${b._id}`,
          severity: 'warning',
          title: `${name}: ${b.queueFailed} failed item(s) in local bridge queue`,
          what: 'GymOS Connect reported failed upload items in its local SQLite outbox queue.',
          why: 'Even though the computer is connected, these earlier events could not be delivered.',
          cause: 'Past network outages, malformed payloads, or rejected device serial numbers.',
          action: 'Open GymOS Connect on the reception PC to review failed outbox logs. Do not blindly clear records until reviewed.',
          cta: { label: 'View Details', onClick: () => onViewBridge?.(b) },
        });
      }

      if ((b.queuePending || 0) > 0) {
        list.push({
          id: `qpend-${b._id}`,
          severity: 'info',
          title: `${name}: ${b.queuePending} item(s) waiting to sync`,
          what: 'Events are queued locally and waiting to upload to GymOS.',
          why: 'Normal during brief spikes, or if the internet was recently restored.',
          cause: 'Active synchronization or temporary slow connectivity.',
          action: 'Wait a minute and refresh to confirm the queue drains to zero.',
          cta: { label: 'Refresh Status', onClick: onRefresh },
        });
      }

      if ((b.cloudCommands?.failed || 0) > 0) {
        list.push({
          id: `cmdfail-${b._id}`,
          severity: 'warning',
          title: `${name}: ${b.cloudCommands.failed} failed device command(s)`,
          what: 'Commands sent from GymOS to assigned biometric device(s) timed out or failed.',
          why: 'User profile updates or deletions may not have reached the physical machine.',
          cause: 'Device was offline or unresponsive when the command expired.',
          action: 'Ensure the physical device is online, then inspect Failed Deletions or the device command log.',
          cta: failedDeletionsCount > 0 ? { label: 'Open Failed Deletions', onClick: onOpenFailedDeletions } : null,
        });
      }

      if (latestVersion && b.softwareVersion && b.softwareVersion !== latestVersion) {
        list.push({
          id: `outdated-${b._id}`,
          severity: 'info',
          title: `${name}: Update available (v${b.softwareVersion} → v${latestVersion})`,
          what: `A newer version of GymOS Connect (v${latestVersion}) is available.`,
          why: 'Updates include diagnostic improvements, bug fixes, and network detection.',
          cause: 'The reception PC is running an earlier installed version.',
          action: 'Download and run the latest installer on the reception PC to upgrade in place without losing configuration.',
          cta: releaseInfo?.installerAvailable
            ? { label: 'Download Update', onClick: onDownloadInstaller }
            : null,
        });
      }
    }

    const offlineDevices = devices.filter((d) => {
      if (!d.isActive) return false;
      const status = d.effectiveStatus || d.status;
      return status === 'OFFLINE' || status === 'ERROR' || status === 'DISCONNECTED';
    });
    if (offlineDevices.length > 0 && !targetBridge) {
      list.push({
        id: 'offline-devices',
        severity: 'warning',
        title: `${offlineDevices.length} biometric device(s) offline`,
        what: `Offline: ${offlineDevices.map((d) => d.deviceName).join(', ')}`,
        why: 'Members cannot check in via offline devices.',
        cause: 'Device powered off, unplugged Ethernet/Wi-Fi, wrong LAN IP, or bridge port 8081 blocked by firewall.',
        action: 'Check power and LAN cable on the device, confirm its Cloud Server address matches the reception PC LAN IPv4 and port 8081.',
        cta: { label: 'Refresh Status', onClick: onRefresh },
      });
    }

    return list;
  }, [
    targetBridge,
    bridges,
    devices,
    releaseInfo,
    failedDeletionsCount,
    onRefresh,
    onDownloadInstaller,
    onOpenConnectWizard,
    onOpenFailedDeletions,
    onViewBridge,
  ]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55" role="dialog" aria-modal="true" aria-label="Troubleshooting">
      <div className="w-full max-w-lg h-full bg-[var(--bg-card)] border-l border-[var(--border-primary)] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-primary)]/25 flex items-center justify-center">
              <Wrench className="w-4 h-4 text-[var(--accent-primary)]" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Troubleshooting{targetBridge ? ` — ${targetBridge.bridgeName}` : ''}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Actionable checks based on live diagnostic telemetry
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close troubleshooting"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {issues.length === 0 ? (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-6 text-center space-y-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">All systems look healthy</h3>
              <p className="text-xs text-[var(--text-muted)]">
                Connected computers, heartbeats, queues, and assigned biometric devices show no active issues.
              </p>
            </div>
          ) : (
            issues.map((issue) => {
              const cls =
                issue.severity === 'error'
                  ? 'border-rose-500/30 bg-rose-500/5'
                  : issue.severity === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/5'
                    : 'border-[var(--border-primary)] bg-[var(--bg-secondary)]';
              const iconCls =
                issue.severity === 'error'
                  ? 'text-rose-500'
                  : issue.severity === 'warning'
                    ? 'text-amber-500'
                    : 'text-sky-500';
              return (
                <div key={issue.id} className={`rounded-lg border p-3.5 space-y-2 text-xs ${cls}`}>
                  <div className="flex items-start gap-2">
                    {issue.severity === 'error' ? (
                      <ShieldAlert className={`w-4 h-4 shrink-0 mt-0.5 ${iconCls}`} />
                    ) : (
                      <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${iconCls}`} />
                    )}
                    <h3 className="font-semibold text-[var(--text-primary)]">{issue.title}</h3>
                  </div>
                  <div className="pl-6 space-y-1 text-[var(--text-secondary)]">
                    <p><strong className="text-[var(--text-primary)]">What happened:</strong> {issue.what}</p>
                    <p><strong className="text-[var(--text-primary)]">Why it matters:</strong> {issue.why}</p>
                    <p><strong className="text-[var(--text-primary)]">Possible cause:</strong> {issue.cause}</p>
                    <p><strong className="text-[var(--text-primary)]">Recommended action:</strong> {issue.action}</p>
                  </div>
                  {issue.cta && (
                    <div className="pl-6 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          issue.cta.onClick?.();
                        }}
                        className="h-7 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {issue.cta.label === 'Download Update' && <Download className="w-3 h-3" />}
                        {issue.cta.label === 'Refresh Status' && <RefreshCw className="w-3 h-3" />}
                        {issue.cta.label}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-center justify-between">
          <button
            type="button"
            onClick={onRefresh}
            className="h-8 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Re-check Now
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
