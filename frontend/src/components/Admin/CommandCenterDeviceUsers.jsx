import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import biometricService from '../../services/biometricService';

const STATUS_FILTERS = [
  { id: 'ALL', label: 'All identities' },
  { id: 'MATCHED', label: 'Correctly matched' },
  { id: 'DEVICE_ONLY', label: 'Present only on device' },
  { id: 'GYMOS_ONLY', label: 'Present only in GymOS' },
  { id: 'ACCESS_MISMATCH', label: 'Access group mismatch' },
  { id: 'CONFLICT', label: 'Identity conflict' },
  { id: 'QUARANTINED', label: 'Quarantined' },
];

function namesShareToken(a, b) {
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2);
  const ta = norm(a);
  const tb = norm(b);
  if (ta.length === 0 || tb.length === 0) return true; // Do not flag when one side is blank
  const compactA = ta.join('');
  const compactB = tb.join('');
  if (compactA.includes(compactB) || compactB.includes(compactA)) return true;
  const setB = new Set(tb);
  return ta.some((t) => setB.has(t));
}

function formatAccessGroup(val) {
  if (val === null || val === undefined || val === '') return 'Unknown';
  const n = Number(val);
  if (n === 1) return 'VALID';
  if (n === 2) return 'INVALID';
  return String(val);
}

function formatEnrollmentStatus(status, supported = true) {
  if (!supported) return 'Unsupported';
  const s = String(status || '').toUpperCase();
  if (s === 'ENROLLED' || s === 'YES' || s === 'TRUE') return 'Enrolled';
  if (s === 'NOT_ENROLLED' || s === 'NO' || s === 'FALSE' || s === 'NONE') return 'Not Enrolled';
  return 'Unknown';
}

function classifyRow(u, quarantinedSet) {
  const pin = String(u.pin || u.biometricUserId || '').trim();
  if (quarantinedSet.has(pin)) return 'QUARANTINED';
  const raw = String(u.classification || u.reconciliationStatus || u.matchStatus || '').toUpperCase();
  if (raw === 'PIN_CONFLICT' || raw.includes('CONFLICT')) return 'CONFLICT';
  if (raw.includes('MISMATCH')) return 'ACCESS_MISMATCH';
  if (raw === 'LINKED_MEMBER' || raw === 'LINKED_EMPLOYEE' || raw === 'PROTECTED_ADMIN') {
    const devName = u.deviceUserName || u.nameOnDevice || u.name || '';
    const linkedName = u.linkedEntity?.name || u.memberName || u.employeeName || '';
    if (devName && linkedName && devName !== 'Unnamed Device User' && !namesShareToken(devName, linkedName)) {
      return 'CONFLICT';
    }
    return 'MATCHED';
  }
  if (raw === 'UNLINKED_DEVICE_USER' || raw === 'DELETED_OWNER' || raw.includes('DEVICE_ONLY') || raw.includes('ORPHAN')) {
    return 'DEVICE_ONLY';
  }
  if (raw.includes('GYMOS_ONLY') || raw.includes('MISSING_ON_DEVICE')) return 'GYMOS_ONLY';
  if (u.linkedEntity?.name) {
    const devName = u.deviceUserName || u.nameOnDevice || u.name || '';
    if (devName && devName !== 'Unnamed Device User' && !namesShareToken(devName, u.linkedEntity.name)) {
      return 'CONFLICT';
    }
    return 'MATCHED';
  }
  return 'DEVICE_ONLY';
}

const CLASS_BADGE = {
  MATCHED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  DEVICE_ONLY: 'bg-amber-50 text-amber-800 border-amber-200',
  GYMOS_ONLY: 'bg-slate-100 text-slate-700 border-slate-200',
  ACCESS_MISMATCH: 'bg-orange-50 text-orange-800 border-orange-200',
  CONFLICT: 'bg-red-50 text-red-700 border-red-200',
  QUARANTINED: 'bg-red-50 text-red-700 border-red-200',
};

const CLASS_LABEL = {
  MATCHED: 'Matched',
  DEVICE_ONLY: 'Device only',
  GYMOS_ONLY: 'GymOS only',
  ACCESS_MISMATCH: 'Access mismatch',
  CONFLICT: 'Needs Review',
  QUARANTINED: 'Quarantined',
};

function fmtTime(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function CommandCenterDeviceUsers({ devices = [], quarantinedItems = [], onRefreshParent }) {
  const [selectedDeviceId, setSelectedDeviceId] = useState(devices[0]?._id || '');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [rawUsers, setRawUsers] = useState([]);
  const [totalDeviceUsers, setTotalDeviceUsers] = useState(0);
  const [pendingQuery, setPendingQuery] = useState(false);
  const [lastVerifiedAt, setLastVerifiedAt] = useState(null);
  const [search, setSearch] = useState('');
  const [filterClass, setFilterClass] = useState('ALL');
  const [sortBy, setSortBy] = useState('pin'); // 'pin' | 'name' | 'group' | 'status'
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(1);
  const pageSize = 100;
  const [selectedPins, setSelectedPins] = useState([]);

  const [historyModal, setHistoryModal] = useState(null); // { pin, loading, commands }
  const [linkModal, setLinkModal] = useState(null); // { pin, userName, clientProfileId }

  useEffect(() => {
    if (!selectedDeviceId && devices.length > 0) {
      setSelectedDeviceId(devices[0]._id);
    }
  }, [devices, selectedDeviceId]);

  const activeDevice = useMemo(
    () => devices.find((d) => String(d._id) === String(selectedDeviceId)) || null,
    [devices, selectedDeviceId]
  );

  const quarantinedSet = useMemo(
    () => new Set((quarantinedItems || []).map((q) => String(q.numericId || '').trim()).filter(Boolean)),
    [quarantinedItems]
  );

  const loadInventory = useCallback(async (devId, { silent = false, targetPage = 1 } = {}) => {
    const id = devId || selectedDeviceId;
    if (!id) return;
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await biometricService.getDeviceUsers(id, {
        page: targetPage,
        limit: pageSize,
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const list = res.users || res.items || res.records || res.candidates || [];
      setRawUsers(Array.isArray(list) ? list : []);
      setTotalDeviceUsers(Number(res.total ?? list.length));
      setLastVerifiedAt(res.device?.lastInventoryFetchedAt || res.lastFetchedAt || res.lastVerifiedAt || res.fetchedAt || null);
      setPendingQuery(Boolean(res.device?.pendingQuery));
      if (!silent) setSelectedPins([]);
    } catch (err) {
      if (!silent) {
        setError(err.message || 'Could not load physical device user inventory.');
        setRawUsers([]);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedDeviceId, pageSize, search]);

  useEffect(() => {
    if (selectedDeviceId) loadInventory(selectedDeviceId, { targetPage: page });
  }, [selectedDeviceId, page, loadInventory]);

  // Auto-refresh while read-only DATA_QUERY_USERINFO fetch is awaiting device response
  useEffect(() => {
    if (!pendingQuery || !selectedDeviceId) return undefined;
    const timer = setInterval(() => {
      loadInventory(selectedDeviceId, { silent: true, targetPage: page });
    }, 5000);
    return () => clearInterval(timer);
  }, [pendingQuery, selectedDeviceId, page, loadInventory]);

  const enrichedRows = useMemo(() => {
    return rawUsers.map((u) => {
      const pin = String(u.pin || u.biometricUserId || '').trim();
      const cls = classifyRow(u, quarantinedSet);
      const linked = u.linkedEntity || null;
      return {
        ...u,
        _pin: pin,
        _class: cls,
        _deviceName: u.deviceUserName || u.nameOnDevice || u.name || '',
        _linkedName: linked?.name || u.memberName || u.employeeName || u.matchedName || '',
        _linkedType: linked?.type || '',
        _deviceGroup: u.deviceAccessGroup ?? u.accessGroup ?? u.group ?? null,
        _expectedGroup: u.expectedAccessGroup ?? u.desiredAccessGroup ?? null,
        _deviceGroupLabel: u.accessGroupLabel || null,
        _expectedGroupLabel: u.expectedAccessLabel || null,
      };
    });
  }, [rawUsers, quarantinedSet]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enrichedRows.filter((r) => {
      if (filterClass !== 'ALL' && r._class !== filterClass) return false;
      if (q) {
        const hay = `${r._pin} ${r._deviceName} ${r._linkedName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const mult = sortDir === 'desc' ? -1 : 1;
    return list.slice().sort((a, b) => {
      if (sortBy === 'name') return mult * String(a._deviceName || a._linkedName).localeCompare(String(b._deviceName || b._linkedName));
      if (sortBy === 'group') return mult * (Number(a._deviceGroup ?? -1) - Number(b._deviceGroup ?? -1));
      if (sortBy === 'status') return mult * String(a._class).localeCompare(String(b._class));
      return mult * (Number(a._pin) - Number(b._pin) || String(a._pin).localeCompare(String(b._pin)));
    });
  }, [enrichedRows, filterClass, search, sortBy, sortDir]);

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortBy(col); setSortDir('asc'); }
  };

  const totalPages = Math.max(1, Math.ceil((totalDeviceUsers || filteredRows.length) / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows;

  const allFilteredSelected = filteredRows.length > 0 && filteredRows.every((r) => !r._pin || selectedPins.includes(r._pin));

  const togglePin = (pin) => {
    if (!pin) return;
    setSelectedPins((prev) => (prev.includes(pin) ? prev.filter((p) => p !== pin) : [...prev, pin]));
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedPins([]);
    } else {
      setSelectedPins([...new Set(filteredRows.map((r) => r._pin).filter(Boolean))]);
    }
  };

  const handleFetchFresh = async () => {
    if (!selectedDeviceId) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await biometricService.fetchDeviceUsersFromDevice(selectedDeviceId);
      setNotice('Read-only device user fetch queued. Refresh after the device acknowledges the command.');
      await loadInventory(selectedDeviceId);
      onRefreshParent?.();
    } catch (err) {
      setError(err.message || 'Could not queue physical user fetch.');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkAction = async (action, pins) => {
    if (!selectedDeviceId || !Array.isArray(pins) || pins.length === 0) return;
    if (action === 'REVOKE_ACCESS' && !window.confirm(`Revoke access (assign INVALID group) for ${pins.length} PIN(s)? Fingerprints and GymOS profiles will be preserved.`)) {
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await biometricService.executeCommandCenterDeviceUsersAction(selectedDeviceId, { action, pins });
      setNotice(res.message || `Action ${action} queued for ${pins.length} PIN(s).`);
      setSelectedPins([]);
      onRefreshParent?.();
    } catch (err) {
      setError(err.message || `Action ${action} failed.`);
    } finally {
      setBusy(false);
    }
  };

  const handleLinkIdentity = async (e) => {
    e.preventDefault();
    if (!linkModal?.pin || !linkModal?.clientProfileId?.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await biometricService.mapUser({
        deviceId: selectedDeviceId,
        biometricUserId: linkModal.pin,
        clientProfileId: linkModal.clientProfileId.trim(),
      });
      setNotice(`Linked PIN ${linkModal.pin} to verified GymOS profile.`);
      setLinkModal(null);
      await loadInventory(selectedDeviceId);
      onRefreshParent?.();
    } catch (err) {
      setError(err.message || 'Could not link identity.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePhysical = async (pins) => {
    if (!selectedDeviceId || !Array.isArray(pins) || pins.length === 0) return;
    if (!window.confirm(`Queue deletion of ${pins.length} user(s) from the PHYSICAL device? Their GymOS cloud profiles will NOT be deleted.`)) {
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await biometricService.deletePhysicalDeviceUsers(selectedDeviceId, { pins, confirmed: true });
      setNotice(`Queued physical deletion for ${pins.length} PIN(s). GymOS profiles were preserved.`);
      setSelectedPins([]);
      await loadInventory(selectedDeviceId);
      onRefreshParent?.();
    } catch (err) {
      setError(err.message || 'Physical device deletion request failed.');
    } finally {
      setBusy(false);
    }
  };

  const openPinHistory = async (pin) => {
    setHistoryModal({ pin, loading: true, commands: [] });
    try {
      const res = await biometricService.listCommandCenterCommands({
        deviceId: selectedDeviceId,
        search: pin,
        queueScope: 'ALL',
        limit: 20,
      });
      setHistoryModal({ pin, loading: false, commands: res.commands || [] });
    } catch {
      setHistoryModal({ pin, loading: false, commands: [] });
    }
  };

  const isOffline = activeDevice && activeDevice.status !== 'ONLINE';

  return (
    <div className="space-y-3">
      {/* Device selector & actions */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedDeviceId}
            onChange={(e) => setSelectedDeviceId(e.target.value)}
            className="min-h-[34px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12.5px] font-medium"
          >
            {devices.length === 0 && <option value="">No devices registered</option>}
            {devices.map((d) => (
              <option key={d._id} value={d._id}>
                {d.name} ({d.status})
              </option>
            ))}
          </select>
          <span className="text-[11.5px] text-[var(--text-muted)]">
            <strong>{totalDeviceUsers.toLocaleString()}</strong> user(s) · Last verified:{' '}
            <strong>{fmtTime(lastVerifiedAt || activeDevice?.lastSyncedAt)}</strong>
            {pendingQuery && (
              <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700 text-[10.5px] font-medium">
                Receiving inventory…
              </span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedPins.length > 0 && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkAction('GRANT_ACCESS', selectedPins)}
                className="min-h-[32px] px-2.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
              >
                Grant ({selectedPins.length})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkAction('REVOKE_ACCESS', selectedPins)}
                className="min-h-[32px] px-2.5 rounded-md border border-amber-200 bg-amber-50 text-amber-800 text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
              >
                Revoke ({selectedPins.length})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkAction('SYNC_USER', selectedPins)}
                className="min-h-[32px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
              >
                Sync ({selectedPins.length})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkAction('RETRY_FAILED', selectedPins)}
                className="min-h-[32px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
              >
                Retry Failed ({selectedPins.length})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleDeletePhysical(selectedPins)}
                className="min-h-[32px] inline-flex items-center gap-1 px-2.5 rounded-md border border-red-200 bg-red-50 text-red-700 text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3 h-3" />
                Delete ({selectedPins.length})
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busy || !selectedDeviceId}
            onClick={handleFetchFresh}
            className="min-h-[32px] inline-flex items-center gap-1.5 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[12px] font-medium cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            Fetch Fresh Users
          </button>
          <button
            type="button"
            disabled={loading || !selectedDeviceId}
            onClick={() => loadInventory(selectedDeviceId)}
            className="min-h-[32px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[12px] cursor-pointer disabled:opacity-50"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Offline / stale warning */}
      {isOffline && (
        <div className="rounded-md border border-amber-200 bg-amber-50/80 px-3.5 py-2 flex items-center gap-2 text-[12px] text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>{activeDevice.name} is {activeDevice.status}.</strong> Showing last verified cached inventory from {fmtTime(lastVerifiedAt || activeDevice.lastSyncedAt)}. New operations will queue until the device reconnects.
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2 text-[12px] text-red-800">{error}</div>
      )}
      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-[12px] text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Search & Classification Filter */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
        <select
          value={filterClass}
          onChange={(e) => { setPage(1); setFilterClass(e.target.value); }}
          className="min-h-[34px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12px]"
        >
          {STATUS_FILTERS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
        <div className="relative sm:col-span-2">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setPage(1); setSearch(e.target.value); }}
            placeholder="Search by PIN, device user name, or linked GymOS member..."
            className="w-full min-h-[34px] pl-8 pr-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12px]"
          />
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] text-[10.5px] font-semibold uppercase text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 pl-3 pr-2 w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all filtered users"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                  />
                </th>
                <th className="py-2.5 px-3 cursor-pointer select-none" onClick={() => toggleSort('pin')}>PIN {sortBy === 'pin' ? (sortDir === 'asc' ? '↑' : '↓') : ''}</th>
                <th className="py-2.5 px-3 cursor-pointer select-none" onClick={() => toggleSort('name')}>Device User Name {sortBy === 'name' ? (sortDir === 'asc' ? '↑' : '↓') : ''}</th>
                <th className="py-2.5 px-3">Linked GymOS Profile</th>
                <th className="py-2.5 px-3 cursor-pointer select-none" onClick={() => toggleSort('group')}>Access (Dev / Exp) {sortBy === 'group' ? (sortDir === 'asc' ? '↑' : '↓') : ''}</th>
                <th className="py-2.5 px-3">Face Enrollment</th>
                <th className="py-2.5 px-3 cursor-pointer select-none" onClick={() => toggleSort('status')}>Status {sortBy === 'status' ? (sortDir === 'asc' ? '↑' : '↓') : ''}</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-secondary)]">
              {loading ? (
                <tr><td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">Loading physical device inventory…</td></tr>
              ) : pageRows.length === 0 ? (
                <tr><td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">No device users found for the current filter.</td></tr>
              ) : (
                pageRows.map((u, idx) => (
                  <tr key={`${u._pin || 'nop'}-${idx}`} className="hover:bg-[var(--bg-hover)]/50">
                    <td className="py-2 pl-3 pr-2">
                      <input
                        type="checkbox"
                        checked={Boolean(u._pin && selectedPins.includes(u._pin))}
                        disabled={!u._pin}
                        onChange={() => togglePin(u._pin)}
                      />
                    </td>
                    <td className="py-2 px-3 font-mono font-semibold">{u._pin || '—'}</td>
                    <td className="py-2 px-3">{u._deviceName || '—'}</td>
                    <td className="py-2 px-3">
                      {u._linkedName ? (
                        <div>
                          <div className="font-medium text-[var(--text-primary)]">{u._linkedName}</div>
                          {u._linkedType && <div className="text-[10.5px] text-[var(--text-muted)]">{u._linkedType}</div>}
                        </div>
                      ) : (
                        <span className="text-[var(--text-muted)]">Unlinked</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[11px] whitespace-nowrap">
                      {(() => {
                        const devLabel = u._deviceGroupLabel || formatAccessGroup(u._deviceGroup);
                        const expLabel = u._expectedGroupLabel || formatAccessGroup(u._expectedGroup);
                        const mismatch = Boolean(u.accessMismatch || (devLabel !== 'Unknown' && expLabel !== 'Unknown' && devLabel !== expLabel));
                        return (
                          <span className={mismatch ? 'text-amber-700 font-semibold' : 'text-[var(--text-secondary)]'}>
                            {devLabel} / {expLabel}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                      {formatEnrollmentStatus(u.faceStatus, true)}
                    </td>
                    <td className="py-2 px-3">
                      <span className={`inline-flex px-2 py-0.5 rounded border text-[10.5px] font-medium ${CLASS_BADGE[u._class] || CLASS_BADGE.MATCHED}`}>
                        {CLASS_LABEL[u._class] || u._class}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {u._pin && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleBulkAction('GRANT_ACCESS', [u._pin])}
                            className="px-1.5 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[10.5px] font-medium cursor-pointer mr-1 disabled:opacity-50"
                            title="Grant VALID access (preserves fingerprints)"
                          >
                            Grant
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleBulkAction('REVOKE_ACCESS', [u._pin])}
                            className="px-1.5 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[10.5px] font-medium cursor-pointer mr-1 disabled:opacity-50"
                            title="Revoke access (INVALID group, preserves fingerprints)"
                          >
                            Revoke
                          </button>
                          {!u._linkedName && (
                            <button
                              type="button"
                              onClick={() => setLinkModal({ pin: u._pin, userName: u._deviceName, clientProfileId: '' })}
                              className="px-1.5 py-1 rounded border border-[var(--border-primary)] text-[10.5px] hover:bg-[var(--bg-hover)] cursor-pointer mr-1"
                              title="Link to verified GymOS profile"
                            >
                              Link
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openPinHistory(u._pin)}
                            className="inline-flex items-center gap-1 px-1.5 py-1 rounded border border-[var(--border-primary)] text-[10.5px] hover:bg-[var(--bg-hover)] cursor-pointer mr-1"
                            title="View command history"
                          >
                            <History className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeletePhysical([u._pin])}
                            className="p-1 rounded border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-red-600 cursor-pointer disabled:opacity-50"
                            title="Delete user from physical device (preserves GymOS profile)"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--border-secondary)] flex items-center justify-between text-[12px] text-[var(--text-muted)]">
          <span>
            Page {safePage} of {totalPages} ({totalDeviceUsers.toLocaleString()} total{selectedPins.length > 0 ? ` · ${selectedPins.length} selected` : ''})
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Link Verified Identity Modal */}
      {linkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleLinkIdentity} className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-primary)] flex items-center justify-between bg-[var(--bg-secondary)]">
              <div className="font-semibold text-[13px]">Link Verified Identity — PIN {linkModal.pin}</div>
              <button type="button" onClick={() => setLinkModal(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 space-y-3 text-[12.5px]">
              <p className="text-[var(--text-muted)]">
                Device user: <strong>{linkModal.userName || 'Unnamed'}</strong>. Enter the verified GymOS Client Profile ID to link explicitly (PIN matching alone is never used automatically).
              </p>
              <input
                type="text"
                required
                value={linkModal.clientProfileId}
                onChange={(e) => setLinkModal((p) => ({ ...p, clientProfileId: e.target.value }))}
                placeholder="Client Profile ObjectId"
                className="w-full min-h-[36px] px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] font-mono text-[12px]"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setLinkModal(null)} className="px-3 py-1.5 rounded border border-[var(--border-primary)] text-[12px] cursor-pointer">Cancel</button>
                <button type="submit" disabled={busy} className="px-3.5 py-1.5 rounded bg-[var(--accent-solid)] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50">Link Identity</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Command History Modal per PIN */}
      {historyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-primary)] flex items-center justify-between bg-[var(--bg-secondary)]">
              <div className="font-semibold text-[13px]">Command History — PIN {historyModal.pin}</div>
              <button type="button" onClick={() => setHistoryModal(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-[65vh] overflow-y-auto text-[12px]">
              {historyModal.loading ? (
                <div className="py-6 text-center text-[var(--text-muted)]">Loading command history…</div>
              ) : historyModal.commands.length === 0 ? (
                <div className="py-6 text-center text-[var(--text-muted)]">No commands recorded for PIN {historyModal.pin}.</div>
              ) : (
                <div className="divide-y divide-[var(--border-secondary)]">
                  {historyModal.commands.map((c) => (
                    <div key={c._id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-mono text-[11.5px] font-medium">{c.commandId} · {c.accessControlAction || c.commandType}</div>
                        {c.error && <div className="text-[11px] text-red-600">{c.error}</div>}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-semibold text-[11px]">{c.status}</div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">{fmtTime(c.createdAt)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
