import React from 'react';

export function resolveDeviceConnectivity(device) {
  if (!device) {
    return { state: 'UNKNOWN', label: 'Unknown', dotClass: 'bg-slate-400', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
  const rawState = String(
    device.connectivityState || device.effectiveStatus || device.connectionStatus || device.status || ''
  )
    .trim()
    .toUpperCase();

  if (device.isActive === false || rawState === 'DISABLED' || rawState === 'REPLACED' || rawState === 'DELETED') {
    return {
      state: 'DISABLED',
      label: rawState === 'REPLACED' ? 'Replaced' : 'Disabled',
      dotClass: 'bg-slate-400',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  }
  if (rawState === 'ONLINE') {
    return {
      state: 'ONLINE',
      label: 'Online',
      dotClass: 'bg-emerald-500',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (rawState === 'CONNECTING' || rawState === 'SYNCING') {
    return {
      state: 'CONNECTING',
      label: rawState === 'SYNCING' ? 'Syncing' : 'Connecting',
      dotClass: 'bg-amber-500',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    };
  }
  if (rawState === 'UNKNOWN') {
    return {
      state: 'UNKNOWN',
      label: 'Unknown',
      dotClass: 'bg-slate-400',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  }
  if (!device.lastHeartbeatAt && !device.lastSeenAt && !device.lastDeviceHeartbeatAt && rawState !== 'ERROR') {
    return {
      state: 'UNKNOWN',
      label: 'Unknown',
      dotClass: 'bg-slate-400',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  }
  return {
    state: 'OFFLINE',
    label: rawState === 'ERROR' ? 'Error (Offline)' : 'Offline',
    dotClass: 'bg-red-500',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  };
}

export default function DeviceConnectivityBadge({ device, showLastSeen = false, className = '' }) {
  const info = resolveDeviceConnectivity(device);
  const lastComm = device?.lastHeartbeatAt || device?.lastSeenAt || device?.lastDeviceHeartbeatAt || null;
  const titleText = lastComm
    ? `${info.label} • Last communication: ${new Date(lastComm).toLocaleString()}`
    : `${info.label} • No confirmed heartbeat yet`;

  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} title={titleText}>
      <span
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium border ${info.badgeClass}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${info.dotClass}`} />
        <span>{info.label}</span>
      </span>
      {showLastSeen && (
        <span className="text-[11px] text-slate-500">
          {lastComm ? new Date(lastComm).toLocaleString() : 'Never'}
        </span>
      )}
    </span>
  );
}
