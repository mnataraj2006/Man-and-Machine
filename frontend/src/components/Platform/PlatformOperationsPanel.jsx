import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, CreditCard, Database, GitMerge, RefreshCw, RotateCcw, ShieldAlert } from 'lucide-react';
import platformService from '../../services/platformService';
import { Phase3OperationsPanel } from './PlatformPhase3Panels.jsx';

const OPS_TABS = [
  { id: 'incidents', label: 'Incidents & Alerts' },
  { id: 'outbox', label: 'Durable Outbox' },
  { id: 'migrations', label: 'Migrations' },
  { id: 'comms', label: 'Comms & Payments' },
  { id: 'history', label: 'Historical Metrics' },
];

export default function PlatformOperationsPanel({ onNotify, mode = 'all' }) {
  const visibleTabs =
    mode === 'incidents'
      ? OPS_TABS.filter((t) => t.id === 'incidents')
      : mode === 'operations'
        ? OPS_TABS.filter((t) => t.id !== 'incidents')
        : OPS_TABS;
  const [tab, setTab] = useState(mode === 'operations' ? 'outbox' : 'incidents');
  const [loading, setLoading] = useState(false);

  // Incidents & Alerts
  const [alerts, setAlerts] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [incForm, setIncForm] = useState({ title: '', severity: 'HIGH', affectedService: '', operationalImpact: '' });

  // Outbox
  const [outbox, setOutbox] = useState({ counts: {}, items: [] });
  const [outboxFilter, setOutboxFilter] = useState('ALL');

  // Migrations
  const [migrations, setMigrations] = useState([]);
  const [migFilter, setMigFilter] = useState('ALL');

  // Comms & Payments
  const [commHealth, setCommHealth] = useState(null);
  const [payHealth, setPayHealth] = useState(null);

  // Historical metrics
  const [range, setRange] = useState('24h');
  const [history, setHistory] = useState({ buckets: [] });

  const loadTab = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'incidents') {
        const [aRes, iRes] = await Promise.all([
          platformService.listOperationalAlerts({ limit: 20 }),
          platformService.listOperationalIncidents({ limit: 20 }),
        ]);
        setAlerts(aRes.items || []);
        setIncidents(iRes.items || []);
      } else if (tab === 'outbox') {
        const res = await platformService.listOutboxOperations({ status: outboxFilter, limit: 25 });
        setOutbox(res);
      } else if (tab === 'migrations') {
        const res = await platformService.listPlatformMigrations({ status: migFilter, limit: 25 });
        setMigrations(res.items || []);
      } else if (tab === 'comms') {
        const [cRes, pRes] = await Promise.all([
          platformService.getCommunicationHealth(7),
          platformService.getPaymentWebhookHealth({ limit: 15 }),
        ]);
        setCommHealth(cRes);
        setPayHealth(pRes);
      } else if (tab === 'history') {
        const res = await platformService.getHistoricalMetrics(range);
        setHistory(res);
      }
    } catch (err) {
      onNotify?.(err.message || 'Failed to load operational data', 'error');
    } finally {
      setLoading(false);
    }
  }, [tab, outboxFilter, migFilter, range, onNotify]);

  useEffect(() => {
    loadTab();
  }, [loadTab]);

  const handleCreateIncident = async (e) => {
    e.preventDefault();
    try {
      await platformService.createOperationalIncident(incForm);
      setIncForm({ title: '', severity: 'HIGH', affectedService: '', operationalImpact: '' });
      onNotify?.('Operational incident created.', 'success');
      loadTab();
    } catch (err) {
      onNotify?.(err.message || 'Failed to create incident', 'error');
    }
  };

  const handleResolveIncident = async (inc) => {
    const summary = window.prompt('Resolution summary (required):');
    if (!summary || !summary.trim()) return;
    try {
      await platformService.updateOperationalIncident(inc._id, { status: 'RESOLVED', resolutionSummary: summary.trim() });
      onNotify?.(`Incident ${inc.incidentNumber} resolved.`, 'success');
      loadTab();
    } catch (err) {
      onNotify?.(err.message || 'Failed to resolve incident', 'error');
    }
  };

  return (
    <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-[var(--text-primary)]">
            {mode === 'incidents' ? 'Incidents & Operational Alerts' : mode === 'operations' ? 'Operations & Recovery Center' : 'Operations, Recovery & Incident Center'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            {mode === 'incidents'
              ? 'Investigate active operational incidents, acknowledge deduplicated alerts, and record verified resolutions.'
              : 'Manage durable outbox dead-letters, platform-wide migrations, communication/payment health, and historical metrics.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {visibleTabs.length > 1 && (
            <div className="inline-flex flex-wrap rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-0.5 text-xs">
              {visibleTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-2.5 py-1.5 rounded-md font-semibold cursor-pointer ${tab === t.id ? 'bg-[#D62E1F] text-white' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={loadTab}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {tab === 'incidents' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateIncident} className="grid grid-cols-1 md:grid-cols-5 gap-2 text-xs rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3">
            <input required placeholder="Incident title" value={incForm.title} onChange={(e) => setIncForm((f) => ({ ...f, title: e.target.value }))} className="mm-input md:col-span-2" />
            <input required placeholder="Affected service (e.g. MongoDB)" value={incForm.affectedService} onChange={(e) => setIncForm((f) => ({ ...f, affectedService: e.target.value }))} className="mm-input" />
            <select value={incForm.severity} onChange={(e) => setIncForm((f) => ({ ...f, severity: e.target.value }))} className="mm-select">
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </select>
            <button type="submit" className="rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-3 py-2 font-semibold text-white cursor-pointer">
              Declare Incident
            </button>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5"><ShieldAlert className="h-3.5 w-3.5 text-[#F24B3D]" /> Active &amp; Recent Incidents</div>
              {incidents.length === 0 ? (
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 text-[var(--text-muted)]">No incidents recorded.</div>
              ) : (
                incidents.map((inc) => (
                  <div key={inc._id} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[var(--text-primary)]">{inc.incidentNumber} • {inc.title}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/35">{inc.status}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">Service: {inc.affectedService} • Severity: {inc.severity}</div>
                    {inc.status !== 'RESOLVED' && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => platformService.updateOperationalIncident(inc._id, { status: 'INVESTIGATING' }).then(loadTab)}
                          className="rounded border border-[var(--border-primary)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Investigate
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResolveIncident(inc)}
                          className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300 cursor-pointer"
                        >
                          Resolve
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5"><Bell className="h-3.5 w-3.5 text-amber-400" /> Deduplicated Alerts</div>
              {alerts.length === 0 ? (
                <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 text-[var(--text-muted)]">No operational alerts fired.</div>
              ) : (
                alerts.map((a) => (
                  <div key={a._id} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[var(--text-primary)]">{a.code} ({a.occurrenceCount}x)</div>
                      <div className="text-[11px] text-[var(--text-muted)]">{a.message}</div>
                    </div>
                    {a.status === 'FIRING' ? (
                      <button
                        type="button"
                        onClick={() => platformService.acknowledgeOperationalAlert(a._id).then(loadTab)}
                        className="rounded border border-[var(--border-primary)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                      >
                        Acknowledge
                      </button>
                    ) : (
                      <span className="text-[10px] text-emerald-300 font-semibold">{a.status}</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'outbox' && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-3 text-[var(--text-secondary)]">
              <span>Pending: <strong>{outbox.counts?.PENDING || 0}</strong></span>
              <span>Processing: <strong>{outbox.counts?.PROCESSING || 0}</strong></span>
              <span className="text-rose-300">Dead Letter: <strong>{outbox.counts?.DEAD_LETTER || 0}</strong></span>
            </div>
            <select value={outboxFilter} onChange={(e) => setOutboxFilter(e.target.value)} className="mm-select">
              <option value="ALL">All States</option>
              <option value="DEAD_LETTER">DEAD_LETTER</option>
              <option value="PENDING">PENDING</option>
              <option value="COMPLETED">COMPLETED</option>
            </select>
          </div>
          <div className="mm-table-wrap">
            <table className="mm-table">
              <thead>
                <tr><th>Event Type</th><th>Tenant</th><th>Status</th><th>Class</th><th>Error</th><th className="text-right">Recovery</th></tr>
              </thead>
              <tbody>
                {(outbox.items || []).length === 0 ? (
                  <tr><td colSpan={6} className="text-center text-[var(--text-muted)] py-6">No matching outbox events.</td></tr>
                ) : (
                  (outbox.items || []).map((ev) => (
                    <tr key={ev._id}>
                      <td className="font-mono text-[var(--text-primary)]">{ev.eventType}</td>
                      <td>{ev.tenantName}</td>
                      <td>{ev.status}</td>
                      <td className="text-[var(--text-muted)]">{ev.failureClass || '—'}</td>
                      <td className="max-w-xs truncate text-rose-300">{ev.lastError || '—'}</td>
                      <td className="text-right">
                        {ev.retryEligible ? (
                          <button
                            type="button"
                            onClick={async () => {
                              const reason = window.prompt('Reason for dead-letter retry:');
                              if (!reason) return;
                              await platformService.retryOutboxDeadLetter(ev._id, { reason });
                              onNotify?.('Outbox event re-queued.', 'success');
                              loadTab();
                            }}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border-primary)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" /> Retry
                          </button>
                        ) : (
                          <span className="text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'migrations' && (
        <div className="space-y-3 text-xs">
          <div className="flex justify-end">
            <select value={migFilter} onChange={(e) => setMigFilter(e.target.value)} className="mm-select">
              <option value="ALL">All Migrations</option>
              <option value="STALLED">STALLED</option>
              <option value="FAILED">FAILED</option>
              <option value="RUNNING">RUNNING</option>
              <option value="COMPLETED">COMPLETED</option>
            </select>
          </div>
          <div className="mm-table-wrap">
            <table className="mm-table">
              <thead>
                <tr><th>Gym / Branch</th><th>Title</th><th>Status</th><th>Progress</th><th className="text-right">Recovery</th></tr>
              </thead>
              <tbody>
                {migrations.length === 0 ? (
                  <tr><td colSpan={5} className="text-center text-[var(--text-muted)] py-6">No migration sessions found.</td></tr>
                ) : (
                  migrations.map((m) => (
                    <tr key={m._id}>
                      <td><div className="font-semibold text-[var(--text-primary)]">{m.tenantName}</div><div className="text-[11px] text-[var(--text-muted)]">{m.branchName}</div></td>
                      <td>{m.title}</td>
                      <td>{m.status} {m.isStalled && <span className="text-rose-300 font-bold">(STALLED)</span>}</td>
                      <td>{m.progressPct}% ({m.counts?.importedRows || 0}/{m.counts?.totalRows || 0})</td>
                      <td className="text-right space-x-1.5">
                        {['FAILED', 'PAUSED', 'PARTIALLY_COMPLETED', 'RUNNING'].includes(m.status) && (
                          <button
                            type="button"
                            onClick={async () => {
                              const reason = window.prompt('Reason for migration retry:');
                              if (!reason) return;
                              await platformService.retryMigrationSession(m._id, { reason });
                              onNotify?.('Migration re-queued.', 'success');
                              loadTab();
                            }}
                            className="rounded border border-[var(--border-primary)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            Retry
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'comms' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 space-y-2">
            <div className="font-semibold text-[var(--text-primary)]">Communication Channels (Last 7d)</div>
            <div className="text-[var(--text-secondary)] space-y-1">
              <div>In-App: <strong>{commHealth?.channelsConfigured?.inAppEnabled ? 'ENABLED' : 'DISABLED'}</strong></div>
              <div>Email (SMTP): <strong>{commHealth?.channelsConfigured?.emailEnabled ? 'CONFIGURED' : 'NOT_CONFIGURED'}</strong></div>
              <div>WhatsApp: <strong>{commHealth?.channelsConfigured?.whatsappEnabled ? 'CONFIGURED' : 'NOT_CONFIGURED'}</strong></div>
              <div>SMS: <strong>{commHealth?.channelsConfigured?.smsEnabled ? 'CONFIGURED' : 'NOT_CONFIGURED'}</strong></div>
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 space-y-2">
            <div className="font-semibold text-[var(--text-primary)]">Ambiguous Refunds &amp; Failed Webhooks</div>
            <div className="text-[var(--text-secondary)]">
              Pending/Failed Refunds: <strong>{payHealth?.pendingOrFailedRefunds?.length || 0}</strong> • Failed Webhooks: <strong>{payHealth?.failedWebhooks?.length || 0}</strong>
            </div>
            {(payHealth?.pendingOrFailedRefunds || []).map((r) => (
              <div key={r._id} className="flex items-center justify-between border-t border-[var(--border-primary)] pt-1.5">
                <span>{r.tenantName} • ₹{r.amount} ({r.refundStatus})</span>
                {r.refundStatus === 'REQUESTED' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const outcome = window.prompt('Verified gateway outcome (PROCESSED or FAILED):');
                      if (!outcome) return;
                      await platformService.reconcilePendingRefund(r._id, { verifiedOutcome: outcome, reason: 'Manual reconciliation' });
                      onNotify?.('Refund reconciled.', 'success');
                      loadTab();
                    }}
                    className="rounded border border-amber-500/40 px-2 py-0.5 text-[11px] text-amber-300 cursor-pointer"
                  >
                    Reconcile
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Scope: {history.scope || 'INSTANCE_LOCAL'} ({history.instanceId || 'local'})</span>
            <select value={range} onChange={(e) => setRange(e.target.value)} className="mm-select">
              <option value="1h">Last 1 Hour</option>
              <option value="24h">Last 24 Hours</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
            </select>
          </div>
          <div className="mm-table-wrap">
            <table className="mm-table">
              <thead>
                <tr><th>Bucket</th><th>Requests</th><th>5xx</th><th>p50 / p95 / p99 (ms)</th><th>RSS MB</th><th>DB Ping</th></tr>
              </thead>
              <tbody>
                {(history.buckets || []).length === 0 ? (
                  <tr><td colSpan={6} className="text-center text-[var(--text-muted)] py-6">No historical metric buckets recorded for this window yet.</td></tr>
                ) : (
                  (history.buckets || []).slice(-20).reverse().map((b) => (
                    <tr key={b._id || b.bucketStart}>
                      <td className="font-mono">{new Date(b.bucketStart).toLocaleString('en-IN')}</td>
                      <td>{b.requestCount}</td>
                      <td>{b.error5xxCount}</td>
                      <td className="font-mono">{b.p50Ms} / {b.p95Ms} / {b.p99Ms}</td>
                      <td>{b.rssMb} MB</td>
                      <td>{b.dbPingMs !== null ? `${b.dbPingMs} ms` : '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {mode !== 'incidents' && (
        <div className="pt-4 border-t border-[var(--border-secondary)]">
          <Phase3OperationsPanel />
        </div>
      )}
    </div>
  );
}
