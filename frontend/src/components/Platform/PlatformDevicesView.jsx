import React, { useState } from 'react';
import platformService from '../../services/platformService';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldAlert,
  Terminal,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

const formatDateTime = (val) =>
  val ? new Date(val).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

function DeviceStatusBadge({ status }) {
  const s = String(status || 'OFFLINE').toUpperCase();
  const cls =
    s === 'ONLINE'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : s === 'DISABLED' || s === 'ERROR'
      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
      : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase ${cls}`}>
      {s === 'ONLINE' ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
      {s}
    </span>
  );
}

function SyncBadge({ syncHealth }) {
  const s = String(syncHealth || 'UNKNOWN').toUpperCase();
  const cls =
    s === 'HEALTHY'
      ? 'text-emerald-400'
      : s === 'DELAYED'
      ? 'text-amber-400'
      : s === 'FAILED'
      ? 'text-rose-400'
      : 'text-[#9CA0A8]';
  return <span className={`font-mono text-[11px] font-semibold ${cls}`}>{s}</span>;
}

function DevicesSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-24 rounded-lg border border-[#202027] bg-[#16161A]" />
        ))}
      </div>
      <div className="h-64 rounded-lg border border-[#202027] bg-[#16161A]" />
    </div>
  );
}

export default function PlatformDevicesView({
  devicesData,
  loading,
  error,
  lastRefreshedAt,
  filters,
  onChangeFilter,
  onResetFilters,
  onRefresh,
  onOpenDeviceDetail,
  deviceDetail,
  detailLoading,
  onCloseDeviceDetail,
  onQueueCommand,
  onRetryCommand,
  onDisableDevice,
  onEnableDevice,
  onRevokeBridge,
  onOpenTenant,
}) {
  const [disablePrompt, setDisablePrompt] = useState(null);
  const [disableReason, setDisableReason] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [diagData, setDiagData] = useState(null);
  const [diagLoading, setDiagLoading] = useState(false);

  const items = devicesData?.items || [];
  const summary = devicesData?.summary || {};
  const alerts = devicesData?.alerts || [];
  const bridges = devicesData?.bridges || [];
  const commands = devicesData?.commands || [];
  const recentEvents = devicesData?.recentEvents || [];
  const filterOptions = devicesData?.filterOptions || { tenants: [], branches: [], models: [], protocols: ['ADMS', 'TCP'] };
  const pagination = devicesData?.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 };

  const hasActiveFilters =
    Boolean(String(filters.search || '').trim()) ||
    filters.status !== 'ALL' ||
    Boolean(filters.tenantId) ||
    Boolean(filters.branchId) ||
    filters.model !== 'ALL' ||
    filters.protocol !== 'ALL' ||
    filters.syncStatus !== 'ALL';

  const handleExportCsv = () => {
    const header = 'DeviceName,SerialNumber,Model,Manufacturer,Tenant,Branch,Protocol,EffectiveStatus,SyncHealth,LastSeen,PendingCommands\n';
    const rows = items
      .map((d) =>
        [
          `"${String(d.deviceName || '').replace(/"/g, '""')}"`,
          d.serialNumber || '',
          d.model || '',
          d.manufacturer || '',
          `"${String(d.tenantId?.name || 'Legacy').replace(/"/g, '""')}"`,
          `"${String(d.branchId?.name || '').replace(/"/g, '""')}"`,
          d.communicationProtocol || 'ADMS',
          d.effectiveStatus || d.status,
          d.syncHealth || 'UNKNOWN',
          d.lastSeenAt ? new Date(d.lastSeenAt).toISOString() : '',
          d.pendingCommands || 0,
        ].join(',')
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.setAttribute('download', 'platform-biometric-devices.csv');
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  };

  const handleConfirmToggle = async (e) => {
    e.preventDefault();
    if (!disablePrompt) return;
    setBusyAction(true);
    try {
      if (disablePrompt.action === 'DISABLE') {
        await onDisableDevice(disablePrompt.device._id, disableReason || 'Disabled from Platform Device Management');
      } else {
        await onEnableDevice(disablePrompt.device._id, disableReason || 'Re-enabled from Platform Device Management');
      }
      setDisablePrompt(null);
      setDisableReason('');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold uppercase tracking-wider text-white">Device Management</h1>
          <p className="text-xs text-[#9CA0A8] mt-0.5">
            Monitor biometric devices, connectivity, synchronization, and device health across all branches.
          </p>
          {lastRefreshedAt && (
            <div className="text-[11px] font-mono text-[#9CA0A8] mt-1">
              Last refreshed: {formatDateTime(lastRefreshedAt)}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {items.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2 text-xs font-semibold text-[#D0D0D0] hover:border-[#F24B3D] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Export Device List
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-3.5 py-2 text-xs font-bold uppercase text-white cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* Loading */}
      {loading && !devicesData && !error && <DevicesSkeleton />}

      {/* Error */}
      {!loading && error && !devicesData && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold uppercase text-rose-300">Unable to load device information</h2>
            <p className="text-xs text-rose-200/80 mt-0.5">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {(devicesData || !loading) && !error && (
        <>
          {/* Top 6 KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-[#F24B3D]" /> Total Devices
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-white">{summary.totalDevices ?? 0}</div>
            </div>
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <Wifi className="h-3.5 w-3.5 text-emerald-400" /> Online Devices
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-emerald-400">{summary.onlineDevices ?? 0}</div>
            </div>
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <WifiOff className="h-3.5 w-3.5 text-amber-400" /> Offline Devices
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-amber-400">{summary.offlineDevices ?? 0}</div>
            </div>
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-sky-400" /> Pending Commands
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-white">{summary.pendingCommands ?? 0}</div>
            </div>
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-rose-400" /> Sync Issues
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-rose-400">{summary.syncIssues ?? 0}</div>
            </div>
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4">
              <span className="text-[11px] uppercase text-[#9CA0A8] flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-[#F24B3D]" /> Active Branches
              </span>
              <div className="mt-1 text-2xl font-bold font-mono text-white">{summary.activeBranches ?? 0}</div>
            </div>
          </div>

          {/* Device Alerts */}
          <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-bold uppercase text-white">Device Alerts</h2>
            </div>
            {alerts.length === 0 ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center gap-2 text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>All registered devices are operating normally.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {alerts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => a.deviceId && onOpenDeviceDetail(a.deviceId)}
                    className="text-left rounded-xl border border-[#2A2A2A] bg-[#16161A] px-3 py-2 flex items-center justify-between gap-2 hover:border-[#F24B3D]/60 cursor-pointer"
                  >
                    <span className="text-white">{a.title}</span>
                    <span className={`font-mono text-[11px] uppercase ${a.severity === 'danger' ? 'text-rose-400' : 'text-amber-400'}`}>
                      Inspect →
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 rounded-lg border border-[#2A2A32] bg-[#16161A] p-3.5 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-[#9CA0A8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={filters.search}
                onChange={(e) => onChangeFilter({ search: e.target.value, page: 1 })}
                placeholder="Search device name, serial number, ID, branch, model..."
                className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] pl-8 pr-8 py-2 text-white"
              />
              {filters.search && (
                <button
                  type="button"
                  aria-label="Clear device search"
                  onClick={() => onChangeFilter({ search: '', page: 1 })}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA0A8] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter devices by status"
              value={filters.status}
              onChange={(e) => onChangeFilter({ status: e.target.value, page: 1 })}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="ONLINE">Online</option>
              <option value="OFFLINE">Offline</option>
              <option value="DISABLED">Disabled</option>
              <option value="ERROR">Error</option>
            </select>

            <select
              aria-label="Filter devices by tenant"
              value={filters.tenantId}
              onChange={(e) => onChangeFilter({ tenantId: e.target.value, page: 1 })}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
            >
              <option value="">All Tenants</option>
              {(filterOptions.tenants || []).map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter devices by model"
              value={filters.model}
              onChange={(e) => onChangeFilter({ model: e.target.value, page: 1 })}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
            >
              <option value="ALL">All Models</option>
              {(filterOptions.models || []).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter devices by sync status"
              value={filters.syncStatus}
              onChange={(e) => onChangeFilter({ syncStatus: e.target.value, page: 1 })}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
            >
              <option value="ALL">All Sync States</option>
              <option value="HEALTHY">Healthy</option>
              <option value="DELAYED">Delayed</option>
              <option value="FAILED">Failed</option>
            </select>

            <select
              aria-label="Filter devices by protocol"
              value={filters.protocol}
              onChange={(e) => onChangeFilter({ protocol: e.target.value, page: 1 })}
              className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
            >
              <option value="ALL">All Protocols</option>
              {(filterOptions.protocols || ['ADMS', 'TCP']).map((pr) => (
                <option key={pr} value={pr}>
                  {pr}
                </option>
              ))}
            </select>
          </div>

          {/* Empty / No Match States */}
          {items.length === 0 ? (
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-8 text-center space-y-3 text-xs">
              {hasActiveFilters ? (
                <>
                  <p className="text-sm font-bold text-white">No devices match your search.</p>
                  <button
                    type="button"
                    onClick={onResetFilters}
                    className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-4 py-2 font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
                  >
                    Reset search
                  </button>
                </>
              ) : (
                <p className="text-sm font-bold text-white">No biometric devices registered yet.</p>
              )}
            </div>
          ) : (
            <>
              {/* Desktop Inventory Table */}
              <div className="hidden lg:block rounded-lg border border-[#2A2A32] bg-[#16161A] p-4 overflow-x-auto text-xs">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-[#2A2A32] text-left text-[#9CA0A8] uppercase text-[11px]">
                      <th className="py-2.5 pr-3">Device</th>
                      <th className="py-2.5 pr-3">Model / Protocol</th>
                      <th className="py-2.5 pr-3">Tenant / Branch</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 pr-3">Last Seen</th>
                      <th className="py-2.5 pr-3">Sync</th>
                      <th className="py-2.5 pr-3">Cmds (P/F)</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((d) => (
                      <tr key={d._id} className="border-b border-[#1E1E24] hover:bg-[#1E1E24] transition-colors">
                        <td className="py-3 pr-3">
                          <button
                            type="button"
                            onClick={() => onOpenDeviceDetail(d._id)}
                            className="text-left font-bold text-white hover:text-[#F24B3D] cursor-pointer"
                          >
                            {d.deviceName}
                          </button>
                          <div className="font-mono text-[11px] text-[#9CA0A8]">
                            SN: {d.serialNumber} • ID #{d.deviceId}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="text-white">{d.manufacturer} {d.model}</div>
                          <div className="text-[11px] font-mono text-[#9CA0A8]">
                            {d.communicationProtocol || 'ADMS'} {d.firmwareVersion ? `• v${d.firmwareVersion}` : ''}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          {d.tenantId?._id ? (
                            <button
                              type="button"
                              onClick={() => onOpenTenant(d.tenantId._id)}
                              className="text-left font-semibold text-white hover:text-[#F24B3D] cursor-pointer"
                            >
                              {d.tenantId.name}
                            </button>
                          ) : (
                            <span className="text-[#C2C5CC]">Legacy</span>
                          )}
                          <div className="text-[11px] text-[#9CA0A8]">{d.branchId?.name || '—'}</div>
                        </td>
                        <td className="py-3 pr-3">
                          <DeviceStatusBadge status={d.effectiveStatus || d.status} />
                        </td>
                        <td className="py-3 pr-3 text-[#9CA0A8]">{formatDateTime(d.lastSeenAt || d.lastDeviceHeartbeatAt)}</td>
                        <td className="py-3 pr-3">
                          <SyncBadge syncHealth={d.syncHealth} />
                        </td>
                        <td className="py-3 pr-3 font-mono">
                          {d.pendingCommands || 0} / {d.failedCommands || 0}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenDeviceDetail(d._id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#343434] px-2.5 py-1 text-[11px] text-white hover:border-[#F24B3D] cursor-pointer"
                          >
                            <Eye className="h-3 w-3" /> View
                          </button>
                          {d.status === 'DISABLED' || d.isActive === false ? (
                            <button
                              type="button"
                              onClick={() => setDisablePrompt({ device: d, action: 'ENABLE' })}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[11px] text-emerald-400 cursor-pointer"
                            >
                              <Power className="h-3 w-3" /> Enable
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDisablePrompt({ device: d, action: 'DISABLE' })}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-400 cursor-pointer"
                            >
                              <Power className="h-3 w-3" /> Disable
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Tablet Inventory Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden text-xs">
                {items.map((d) => (
                  <div key={d._id} className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-white">{d.deviceName}</div>
                        <div className="font-mono text-[11px] text-[#9CA0A8]">
                          {d.serialNumber} • {d.branchId?.name || '—'}
                        </div>
                      </div>
                      <DeviceStatusBadge status={d.effectiveStatus || d.status} />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#9CA0A8]">
                      <span>{d.manufacturer} {d.model}</span>
                      <SyncBadge syncHealth={d.syncHealth} />
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenDeviceDetail(d._id)}
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 font-semibold text-white cursor-pointer"
                      >
                        View Details
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDisablePrompt({
                            device: d,
                            action: d.status === 'DISABLED' || d.isActive === false ? 'ENABLE' : 'DISABLE',
                          })
                        }
                        className="flex-1 rounded-lg border border-[#343434] py-1.5 font-semibold text-[#F24B3D] cursor-pointer"
                      >
                        {d.status === 'DISABLED' || d.isActive === false ? 'Enable' : 'Disable'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between text-xs text-[#9CA0A8]">
                <span>
                  Page {pagination.page} of {pagination.totalPages || 1} ({pagination.total ?? items.length} devices)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={filters.page <= 1}
                    onClick={() => onChangeFilter({ page: filters.page - 1 })}
                    className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={filters.page >= (pagination.totalPages || 1)}
                    onClick={() => onChangeFilter({ page: filters.page + 1 })}
                    className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Local Bridges + Command Center + Recent Events */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            {/* Local Bridge Monitoring */}
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server className="h-4 w-4 text-[#F24B3D]" />
                  <h2 className="text-sm font-bold uppercase text-white">GymOS Connect Bridges ({bridges.length})</h2>
                </div>
                {devicesData?.bridgeTotals && (
                  <div className="flex flex-wrap gap-2 text-[11px] font-mono text-[#9CA0A8]">
                    <span className="text-emerald-400">Online: {devicesData.bridgeTotals.onlineBridges || 0}</span>
                    <span className="text-amber-300">Offline: {devicesData.bridgeTotals.offlineBridges || 0}</span>
                    <span className="text-rose-400">Revoked: {devicesData.bridgeTotals.revokedBridges || 0}</span>
                    <span>Pending: {devicesData.bridgeTotals.totalPendingEvents || 0}</span>
                  </div>
                )}
              </div>
              {bridges.length === 0 ? (
                <p className="text-[#9CA0A8]">No GymOS Connect bridges registered.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {bridges.map((b) => (
                    <div key={b._id} className="rounded-xl border border-[#202027] bg-[#16161A] p-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-white">
                          {b.bridgeName} ({b.bridgeId})
                          {b.isOutdated && <span className="ml-2 text-[10px] text-amber-400 font-mono">OUTDATED</span>}
                        </div>
                        <div className="text-[11px] text-[#9CA0A8]">
                          {b.tenantId?.name || '—'} • {b.branchId?.name || '—'} • v{b.softwareVersion || '2.0.0'} • Pending: {b.queuePending || 0} • Heartbeat: {formatDateTime(b.lastHeartbeatAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`font-mono text-[11px] ${b.status === 'ACTIVE' ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {b.status}
                        </span>
                        {b.status === 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={() => onRevokeBridge(b._id)}
                            className="rounded-lg border border-rose-500/30 px-2 py-1 text-[11px] text-rose-400 cursor-pointer"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Device Command Center */}
            <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[#F24B3D]" />
                <h2 className="text-sm font-bold uppercase text-white">Device Command Center ({commands.length})</h2>
              </div>
              {commands.length === 0 ? (
                <p className="text-[#9CA0A8]">No device commands in queue.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {commands.map((c) => (
                    <div key={c._id} className="rounded-xl border border-[#202027] bg-[#16161A] p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {c.commandType} • {c.deviceId?.deviceName || 'Device'}
                        </div>
                        <div className="text-[11px] font-mono text-[#9CA0A8] truncate">
                          {c.commandId} • {formatDateTime(c.createdAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-[#F24B3D]">{c.status}</span>
                        {c.status === 'FAILED' && (
                          <button
                            type="button"
                            onClick={() => onRetryCommand(c._id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#343434] px-2 py-1 text-[11px] text-white hover:border-[#F24B3D] cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" /> Retry
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Device Events */}
          <div className="rounded-lg border border-[#2A2A32] bg-[#16161A] p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#F24B3D]" />
              <h2 className="text-sm font-bold uppercase text-white">Recent Device Events ({recentEvents.length})</h2>
            </div>
            {recentEvents.length === 0 ? (
              <p className="text-[#9CA0A8]">No device events logged yet.</p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {recentEvents.map((ev) => (
                  <div key={ev._id} className="flex items-center justify-between border-b border-[#222] py-2 gap-3">
                    <div className="min-w-0">
                      <span className="font-semibold text-white">{ev.category}</span>
                      <span className="text-[#9CA0A8]"> • {ev.deviceId?.deviceName || 'Device'} • {ev.message}</span>
                    </div>
                    <span className="font-mono text-[11px] text-[#9CA0A8] shrink-0">{formatDateTime(ev.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Device Detail Modal */}
      {(deviceDetail || detailLoading) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-lg border border-[#2B2B2B] bg-[#16161A] p-6 space-y-5 text-xs my-8">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold uppercase text-white">
                  {deviceDetail?.device?.deviceName || 'Loading Device...'}
                </h3>
                {deviceDetail?.device && (
                  <div className="font-mono text-[11px] text-[#9CA0A8]">
                    SN: {deviceDetail.device.serialNumber} • {deviceDetail.device.manufacturer} {deviceDetail.device.model}
                  </div>
                )}
              </div>
              <button type="button" onClick={onCloseDeviceDetail} className="text-[#9CA0A8] hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading && !deviceDetail ? (
              <div className="h-40 rounded-xl bg-[#16161A] animate-pulse" />
            ) : (
              deviceDetail?.device && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3 space-y-1">
                      <div className="text-[11px] uppercase text-[#9CA0A8]">Connectivity &amp; ADMS</div>
                      <DeviceStatusBadge status={deviceDetail.device.effectiveStatus || deviceDetail.device.status} />
                      <div className="text-[#9CA0A8]">Protocol: {deviceDetail.device.communicationProtocol || 'ADMS'}</div>
                      <div className="text-[#9CA0A8]">Last Seen: {formatDateTime(deviceDetail.device.lastSeenAt)}</div>
                      {deviceDetail.device.lastAdmsError && (
                        <div className="text-rose-400 text-[11px]">Error: {deviceDetail.device.lastAdmsError}</div>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3 space-y-1">
                      <div className="text-[11px] uppercase text-[#9CA0A8]">Sync &amp; User Mappings</div>
                      <SyncBadge syncHealth={deviceDetail.device.syncHealth} />
                      <div className="text-[#9CA0A8]">
                        Mapped Users: {deviceDetail.userSync?.activeMapped ?? 0} / {deviceDetail.userSync?.totalMapped ?? 0}
                      </div>
                      <div className="text-[#9CA0A8]">Last Sync: {formatDateTime(deviceDetail.device.lastSyncAt)}</div>
                    </div>

                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3 space-y-1">
                      <div className="text-[11px] uppercase text-[#9CA0A8]">Capabilities</div>
                      <div className="text-[#D0D0D0]">
                        Remote Enroll: {deviceDetail.device.supportsRemoteEnrollment ? 'Yes' : 'No'}
                      </div>
                      <div className="text-[#D0D0D0]">
                        Access Control Sync: {deviceDetail.device.accessControlSyncEnabled ? 'Yes' : 'No'}
                      </div>
                      <div className="text-[#D0D0D0]">
                        Relay Verified: {deviceDetail.device.hardwareRelayVerified ? 'Yes' : 'No'}
                      </div>
                    </div>
                  </div>

                  {/* Safe Platform Device Operations */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onQueueCommand(deviceDetail.device._id, 'INFO')}
                      className="rounded-xl border border-[#343434] bg-[#16161A] px-3 py-2 font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
                    >
                      Request Device Info
                    </button>
                    <button
                      type="button"
                      onClick={() => onQueueCommand(deviceDetail.device._id, 'CHECK')}
                      className="rounded-xl border border-[#343434] bg-[#16161A] px-3 py-2 font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
                    >
                      Queue Attendance Check
                    </button>
                    <button
                      type="button"
                      onClick={() => onQueueCommand(deviceDetail.device._id, 'DATA_QUERY_USERINFO')}
                      className="rounded-xl border border-[#343434] bg-[#16161A] px-3 py-2 font-semibold text-white hover:border-[#F24B3D] cursor-pointer"
                    >
                      Query Device Users
                    </button>
                    <button
                      type="button"
                      disabled={diagLoading}
                      onClick={async () => {
                        setDiagLoading(true);
                        try {
                          const res = await platformService.getDeviceDiagnostics(deviceDetail.device._id);
                          setDiagData(res);
                        } catch {
                          setDiagData({ diagnosedStage: 'UNAVAILABLE', timeline: [] });
                        } finally {
                          setDiagLoading(false);
                        }
                      }}
                      className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 font-semibold text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                    >
                      {diagLoading ? 'Diagnosing...' : 'Run Diagnostic Timeline'}
                    </button>
                  </div>

                  {diagData && (
                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold uppercase text-white text-[11px]">Diagnostic Stage</span>
                        <span className="font-mono font-bold text-amber-300">{diagData.diagnosedStage}</span>
                      </div>
                      <div className="text-[11px] text-[#9CA0A8]">
                        Pipeline: Request Created → Queued → Bridge/Device Delivery → Acknowledged → Reconciled
                      </div>
                      {(diagData.timeline || []).slice(0, 5).map((t) => (
                        <div key={t._id} className="flex justify-between border-t border-[#202027] pt-1 text-[11px]">
                          <span className="font-mono text-white">{t.commandType} ({t.status})</span>
                          <span className="text-rose-300 truncate max-w-xs">{t.failureReason || 'OK'}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Device Commands & Logs */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3 space-y-2">
                      <div className="font-bold uppercase text-white text-[11px]">
                        Command Queue ({deviceDetail.commands?.length || 0})
                      </div>
                      {(deviceDetail.commands || []).slice(0, 6).map((c) => (
                        <div key={c._id} className="flex justify-between border-b border-[#202027] py-1">
                          <span className="font-mono">{c.commandType}</span>
                          <span className="font-mono text-[#F24B3D]">{c.status}</span>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-3 space-y-2">
                      <div className="font-bold uppercase text-white text-[11px]">
                        Recent Events ({deviceDetail.logs?.length || 0})
                      </div>
                      {(deviceDetail.logs || []).slice(0, 6).map((l) => (
                        <div key={l._id} className="border-b border-[#202027] py-1">
                          <span className="font-semibold text-white">{l.category}: </span>
                          <span className="text-[#9CA0A8]">{l.message}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}

      {/* Disable / Enable Confirmation */}
      {disablePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <form
            onSubmit={handleConfirmToggle}
            className="w-full max-w-md rounded-lg border border-[#2A2A32] bg-[#16161A] p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold uppercase text-white">
              {disablePrompt.action === 'DISABLE' ? 'Disable' : 'Enable'} {disablePrompt.device.deviceName}?
            </h3>
            <p className="text-[#9CA0A8]">
              {disablePrompt.action === 'DISABLE'
                ? 'Disabling stops command dispatch for this device while preserving all historical attendance logs and biometric user mappings.'
                : 'Re-enabling allows the device to resume ADMS heartbeats and command synchronization.'}
            </p>
            <input
              required
              placeholder="Reason *"
              value={disableReason}
              onChange={(e) => setDisableReason(e.target.value)}
              className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2 text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisablePrompt(null)}
                className="rounded-xl border border-[#2A2A32] px-4 py-2 text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="rounded-xl bg-[#D62E1F] px-4 py-2 font-bold uppercase text-white cursor-pointer disabled:opacity-50"
              >
                {busyAction ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
