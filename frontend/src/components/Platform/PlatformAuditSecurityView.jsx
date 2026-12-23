import React, { useCallback, useEffect, useState } from 'react';
import { Download, Eye, RefreshCw, Search, Shield, X } from 'lucide-react';
import platformService from '../../services/platformService';

export default function PlatformAuditSecurityView({ onNotify }) {
  const [tab, setTab] = useState('audit'); // 'audit' | 'security'
  const [loading, setLoading] = useState(false);

  // Audit logs state
  const [auditFilters, setAuditFilters] = useState({ search: '', action: '', from: '', to: '', page: 1 });
  const [auditData, setAuditData] = useState({ items: [], pagination: { page: 1, totalPages: 1, total: 0 } });
  const [inspectLog, setInspectLog] = useState(null);

  // Security activity state
  const [secFilters, setSecFilters] = useState({ search: '', severity: 'ALL', category: 'ALL', from: '', to: '', page: 1 });
  const [secData, setSecData] = useState({ items: [], pagination: { page: 1, totalPages: 1, total: 0 } });

  const loadAudit = useCallback(async () => {
    setLoading(true);
    try {
      const res = await platformService.listAuditLogs({ ...auditFilters, limit: 25 });
      setAuditData({ items: res.items || [], pagination: res.pagination || { page: 1, totalPages: 1, total: 0 } });
    } catch (err) {
      onNotify?.(err.message || 'Failed to load audit logs', 'error');
    } finally {
      setLoading(false);
    }
  }, [auditFilters, onNotify]);

  const loadSecurity = useCallback(async () => {
    setLoading(true);
    try {
      const res = await platformService.listSecurityActivity({ ...secFilters, limit: 25 });
      setSecData({ items: res.items || [], pagination: res.pagination || { page: 1, totalPages: 1, total: 0 } });
    } catch (err) {
      onNotify?.(err.message || 'Failed to load security activity', 'error');
    } finally {
      setLoading(false);
    }
  }, [secFilters, onNotify]);

  useEffect(() => {
    if (tab === 'audit') loadAudit();
    else loadSecurity();
  }, [tab, loadAudit, loadSecurity]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="mm-page-title">Audit Logs &amp; Security Activity</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Sanitized administrative governance ledger and security event monitoring.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${tab === 'audit' ? 'bg-[#D62E1F] text-white' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
            >
              Audit Logs
            </button>
            <button
              type="button"
              onClick={() => setTab('security')}
              className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${tab === 'security' ? 'bg-[#D62E1F] text-white' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
            >
              Security Activity
            </button>
          </div>
          <button
            type="button"
            onClick={() => (tab === 'audit' ? platformService.exportAuditLogsCsv(auditFilters) : platformService.exportSecurityActivityCsv(secFilters))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={tab === 'audit' ? loadAudit : loadSecurity}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {tab === 'audit' ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
              <input
                placeholder="Search action, target, reason..."
                value={auditFilters.search}
                onChange={(e) => setAuditFilters((f) => ({ ...f, search: e.target.value, page: 1 }))}
                className="mm-input w-full pl-8"
              />
            </div>
            <input
              placeholder="Filter exact action (e.g. TENANT_CREATED)"
              value={auditFilters.action}
              onChange={(e) => setAuditFilters((f) => ({ ...f, action: e.target.value.toUpperCase(), page: 1 }))}
              className="mm-input"
            />
            <input type="date" value={auditFilters.from} onChange={(e) => setAuditFilters((f) => ({ ...f, from: e.target.value, page: 1 }))} className="mm-input" />
            <input type="date" value={auditFilters.to} onChange={(e) => setAuditFilters((f) => ({ ...f, to: e.target.value, page: 1 }))} className="mm-input" />
          </div>

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
            <div className="mm-table-wrap">
              <table className="mm-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Target</th>
                    <th>Reason</th>
                    <th className="text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody>
                  {auditData.items.length === 0 ? (
                    <tr><td colSpan={6} className="text-center text-xs text-[var(--text-muted)] py-8">No matching audit log events.</td></tr>
                  ) : (
                    auditData.items.map((log) => (
                      <tr key={log._id}>
                        <td className="font-mono text-xs text-[var(--text-muted)] whitespace-nowrap mm-tabular">
                          {new Date(log.createdAt).toLocaleString('en-IN')}
                        </td>
                        <td className="font-mono text-xs font-semibold text-[#F24B3D]">{log.action}</td>
                        <td className="text-xs text-[var(--text-secondary)]">
                          {log.actorUserId?.email || log.actorRole || 'System'}
                        </td>
                        <td className="text-xs text-[var(--text-primary)]">
                          {log.targetEntity || '—'} {log.tenantId?.name ? `(${log.tenantId.name})` : ''}
                        </td>
                        <td className="text-xs text-[var(--text-secondary)] max-w-xs truncate">{log.reason || '—'}</td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => setInspectLog(log)}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <Eye className="h-3 w-3" /> Diff
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Total: {auditData.pagination.total || 0} records</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={(auditFilters.page || 1) <= 1}
                onClick={() => setAuditFilters((f) => ({ ...f, page: Math.max(1, f.page - 1) }))}
                className="rounded border border-[var(--border-primary)] px-2.5 py-1 disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <span>Page {auditData.pagination.page || 1} / {auditData.pagination.totalPages || 1}</span>
              <button
                type="button"
                disabled={(auditFilters.page || 1) >= (auditData.pagination.totalPages || 1)}
                onClick={() => setAuditFilters((f) => ({ ...f, page: f.page + 1 }))}
                className="rounded border border-[var(--border-primary)] px-2.5 py-1 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 text-xs">
            <div className="relative md:col-span-2">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
              <input
                placeholder="Search event, summary, IP..."
                value={secFilters.search}
                onChange={(e) => setSecFilters((f) => ({ ...f, search: e.target.value, page: 1 }))}
                className="mm-input w-full pl-8"
              />
            </div>
            <select value={secFilters.severity} onChange={(e) => setSecFilters((f) => ({ ...f, severity: e.target.value, page: 1 }))} className="mm-select">
              <option value="ALL">All Severities</option>
              <option value="INFO">INFO</option>
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="CRITICAL">CRITICAL</option>
            </select>
            <select value={secFilters.category} onChange={(e) => setSecFilters((f) => ({ ...f, category: e.target.value, page: 1 }))} className="mm-select">
              <option value="ALL">All Categories</option>
              <option value="AUTH">AUTH</option>
              <option value="SESSION">SESSION</option>
              <option value="MFA">MFA</option>
              <option value="RBAC">RBAC</option>
              <option value="SUPPORT">SUPPORT</option>
              <option value="ADMIN">ADMIN</option>
            </select>
            <input type="date" value={secFilters.from} onChange={(e) => setSecFilters((f) => ({ ...f, from: e.target.value, page: 1 }))} className="mm-input" />
          </div>

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
            <div className="mm-table-wrap">
              <table className="mm-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Severity</th>
                    <th>Event</th>
                    <th>Account</th>
                    <th>Summary</th>
                    <th>IP</th>
                  </tr>
                </thead>
                <tbody>
                  {secData.items.length === 0 ? (
                    <tr><td colSpan={6} className="text-center text-xs text-[var(--text-muted)] py-8">No security activity events recorded.</td></tr>
                  ) : (
                    secData.items.map((ev) => (
                      <tr key={ev._id}>
                        <td className="font-mono text-xs text-[var(--text-muted)] whitespace-nowrap mm-tabular">
                          {new Date(ev.createdAt).toLocaleString('en-IN')}
                        </td>
                        <td>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                            ev.severity === 'CRITICAL' || ev.severity === 'HIGH'
                              ? 'bg-red-500/15 text-red-300 border-red-500/35'
                              : ev.severity === 'MEDIUM'
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
                          }`}>
                            {ev.severity || 'INFO'}
                          </span>
                        </td>
                        <td className="font-mono text-xs text-[var(--text-primary)]">{ev.eventType}</td>
                        <td className="text-xs text-[var(--text-secondary)]">{ev.userId?.email || '—'}</td>
                        <td className="text-xs text-[var(--text-secondary)]">{ev.summary}</td>
                        <td className="font-mono text-xs text-[var(--text-muted)]">{ev.ipAddress || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Audit Diff Modal */}
      {inspectLog && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2"><Shield className="h-4 w-4 text-[#F24B3D]" /> {inspectLog.action}</h3>
              <button type="button" onClick={() => setInspectLog(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[var(--text-muted)]">
              <div>Actor: <span className="text-[var(--text-primary)]">{inspectLog.actorUserId?.email || inspectLog.actorRole}</span></div>
              <div>IP: <span className="font-mono text-[var(--text-primary)]">{inspectLog.ipAddress || '—'}</span></div>
              <div className="col-span-2">Reason: <span className="text-[var(--text-primary)]">{inspectLog.reason || '—'}</span></div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <div className="text-[var(--text-muted)] mb-1 font-semibold">Previous State</div>
                <pre className="rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] p-2.5 max-h-56 overflow-auto text-[11px] text-[var(--text-secondary)]">
                  {JSON.stringify(inspectLog.previousState || {}, null, 2)}
                </pre>
              </div>
              <div>
                <div className="text-[var(--text-muted)] mb-1 font-semibold">New State</div>
                <pre className="rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] p-2.5 max-h-56 overflow-auto text-[11px] text-emerald-300">
                  {JSON.stringify(inspectLog.newState || {}, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
