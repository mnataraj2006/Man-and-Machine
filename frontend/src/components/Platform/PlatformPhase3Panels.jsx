import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Database,
  Mail,
  Pause,
  Play,
  RefreshCw,
  Scale,
  Server,
} from 'lucide-react';
import p3 from '../../services/platformPhase3Service.js';

const STATUS_BADGE = {
  HEALTHY: 'bg-emerald-500/15 text-[var(--success)]',
  DEGRADED: 'bg-amber-500/15 text-[var(--warning)]',
  UNAVAILABLE: 'bg-red-500/15 text-[var(--danger)]',
  NOT_CONFIGURED: 'bg-[var(--bg-elevated)] text-[var(--text-muted)]',
  RATE_LIMITED: 'bg-amber-500/15 text-[var(--warning)]',
  STALE: 'bg-amber-500/15 text-[var(--warning)]',
};

/* -------------------------------------------------------------------------- */
/* 3A: INFRASTRUCTURE PROVIDERS PANEL (System Health)                         */
/* -------------------------------------------------------------------------- */
export function InfrastructureProvidersPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError('');
    try {
      const res = await p3.getAllProviders(refresh);
      setData(res);
    } catch (err) {
      setError(err.message || 'Unable to load provider status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const list = data?.providers ? Object.values(data.providers) : [];

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          <Server className="w-4 h-4 text-[var(--accent-primary)]" />
          <span>Infrastructure Providers (Read-Only)</span>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />Refresh
        </button>
      </div>
      {error && <div className="p-2.5 rounded bg-red-500/10 border border-red-500/30 text-[var(--danger)]">{error}</div>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {list.map((p) => (
          <div key={p.provider} className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)]">{p.provider}</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${STATUS_BADGE[p.status] || STATUS_BADGE.NOT_CONFIGURED}`}>
                {p.status}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Config: {p.configurationStatus} · Connection: {p.connectionStatus} · Freshness: {p.dataFreshness}
            </div>
            {p.sanitizedFailure && (
              <div className="text-[11px] text-[var(--warning)]">{p.sanitizedFailure}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3B/3C: QUEUES, FAILED JOBS, SCHEDULED TASKS, OUTBOX & COMMS (Operations)   */
/* -------------------------------------------------------------------------- */
export function Phase3OperationsPanel() {
  const [queuesData, setQueuesData] = useState(null);
  const [failedJobs, setFailedJobs] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [outbox, setOutbox] = useState(null);
  const [comms, setComms] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [q, f, t, o, c] = await Promise.all([
        p3.listQueues(),
        p3.listFailedJobs(),
        p3.listScheduledTasks(),
        p3.getOutboxOverview(),
        p3.getCommunicationOverview(),
      ]);
      setQueuesData(q);
      setFailedJobs(f.failedJobs || []);
      setTasks(t.tasks || []);
      setOutbox(o);
      setComms(c);
    } catch (err) {
      setError(err.message || 'Unable to load operations overview.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4 text-xs">
      {error && <div className="p-2.5 rounded bg-red-500/10 border border-red-500/30 text-[var(--danger)]">{error}</div>}
      {msg && <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[var(--success)]">{msg}</div>}

      {/* Registered Queues */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between">
          <span className="font-semibold uppercase text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5" /> Registered Queues ({queuesData?.queues?.length || 0})
          </span>
          <button type="button" onClick={load} className="text-[11px] text-[var(--accent-primary)] cursor-pointer">Refresh</button>
        </div>
        <div className="divide-y divide-[var(--border-secondary)]">
          {(queuesData?.queues || []).map((q) => (
            <div key={q.name} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono font-semibold text-[var(--text-primary)]">{q.name} · <span className="text-[10px] text-[var(--text-muted)]">{q.risk}</span></div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {q.description} · Wait: {q.waiting ?? 0} · Active: {q.active ?? 0} · Failed: {q.failed ?? 0}
                </div>
              </div>
              {q.canRoutinePause && queuesData?.queueRedisEnabled && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await p3.pauseQueue(q.name, 'Operator routine pause');
                        setMsg(`Paused queue ${q.name}. Active jobs continue running.`);
                        load();
                      } catch (err) {
                        setError(err.message);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] cursor-pointer"
                  >
                    <Pause className="w-3 h-3" />Pause
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await p3.resumeQueue(q.name, 'Operator resume');
                        setMsg(`Resumed queue ${q.name}.`);
                        load();
                      } catch (err) {
                        setError(err.message);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 text-white cursor-pointer"
                  >
                    <Play className="w-3 h-3" />Resume
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Scheduled Tasks */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] font-semibold uppercase text-[11px] text-[var(--text-muted)]">
          Scheduled Tasks ({tasks.length})
        </div>
        <div className="divide-y divide-[var(--border-secondary)]">
          {tasks.map((t) => (
            <div key={t.taskId} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-medium text-[var(--text-primary)]">{t.name} <span className="text-[11px] text-[var(--text-muted)]">· {t.schedule}</span></div>
                <div className="text-[11px] text-[var(--text-muted)]">{t.description}</div>
              </div>
              {t.manualSupported && (
                <div className="flex gap-1.5">
                  {t.dryRunSupported && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await p3.runScheduledTask(t.taskId, true);
                          setMsg(`Dry-run completed for ${t.name}.`);
                        } catch (err) {
                          setError(err.message);
                        }
                      }}
                      className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] cursor-pointer"
                    >
                      Dry Run
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await p3.runScheduledTask(t.taskId, false);
                        setMsg(`Executed ${t.name}.`);
                        load();
                      } catch (err) {
                        setError(err.message);
                      }
                    }}
                    className="px-2 py-1 rounded text-white font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--accent-solid)' }}
                  >
                    Run Now
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Outbox & Communications Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-1">
          <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5"><Database className="w-3.5 h-3.5" /> Durable Outbox</div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Pending: {outbox?.counts?.PENDING ?? 0} · Processing: {outbox?.counts?.PROCESSING ?? 0} · Completed: {outbox?.counts?.COMPLETED ?? 0} · Dead-Letter: {outbox?.counts?.DEAD_LETTER ?? 0}
          </div>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-1">
          <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" /> Communications</div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Dunning Sent: {comms?.dunning?.SENT ?? 0} · Failed: {comms?.dunning?.FAILED ?? 0} · Unconfigured: {comms?.dunning?.PROVIDER_NOT_CONFIGURED ?? 0} · Failed Jobs: {failedJobs.length}
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3D: FINANCIAL & REFUND RECONCILIATION + DRY-RUN INVOICE MAINTENANCE        */
/* -------------------------------------------------------------------------- */
export function FinancialReconciliationPanel() {
  const [envFilter, setEnvFilter] = useState('LIVE');
  const [recon, setRecon] = useState(null);
  const [refunds, setRefunds] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async (env) => {
    setError('');
    try {
      const [r, rf] = await Promise.all([
        p3.runFinancialReconciliation(env),
        p3.getRefundReconciliation(),
      ]);
      setRecon(r);
      setRefunds(rf);
    } catch (err) {
      setError(err.message || 'Unable to run reconciliation.');
    }
  }, []);

  useEffect(() => {
    load(envFilter);
  }, [envFilter, load]);

  return (
    <div className="space-y-4 text-xs">
      {error && <div className="p-2.5 rounded bg-red-500/10 border border-red-500/30 text-[var(--danger)]">{error}</div>}
      {msg && <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[var(--success)]">{msg}</div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
          <Scale className="w-4 h-4 text-[var(--accent-primary)]" />
          <span>Financial Reconciliation (Read-Only)</span>
          <select value={envFilter} onChange={(e) => setEnvFilter(e.target.value)} className="px-2 py-1 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)]">
            <option value="LIVE">LIVE</option>
            <option value="SANDBOX">SANDBOX</option>
          </select>
        </div>
        <button
          type="button"
          onClick={async () => {
            try {
              const res = await p3.previewInvoiceMaintenance();
              setPreview(res.preview);
              setMsg(`Dry-run preview generated: ${res.preview.affectedCount} invoice(s) flagged.`);
            } catch (err) {
              setError(err.message);
            }
          }}
          className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
        >
          Dry-Run Invoice Maintenance
        </button>
      </div>
      {recon && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-2">
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Inspected: {recon.inspected?.payments ?? 0} payments · {recon.inspected?.invoices ?? 0} invoices · {recon.inspected?.redeemedCoupons ?? 0} coupons · Discrepancies: {recon.discrepancyCount} · Refunds tracked: {refunds?.total ?? 0}
          </div>
          {recon.discrepancyCount > 0 && (
            <div className="divide-y divide-[var(--border-secondary)]">
              {recon.findings.map((f, idx) => (
                <div key={idx} className="py-1.5 flex items-center gap-2 text-[11px]">
                  <AlertTriangle className="w-3.5 h-3.5 text-[var(--warning)] shrink-0" />
                  <span className="font-mono font-semibold">{f.type}</span>
                  <span className="text-[var(--text-muted)]">{f.reference}: expected {String(f.expected)}, actual {String(f.actual)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {preview && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 text-[11px] space-y-1">
          <div className="font-semibold text-[var(--text-primary)]">Preview {preview.previewId}</div>
          <div className="text-[var(--text-muted)]">Inspected: {preview.inspectedCount} · Flagged: {preview.affectedCount} · Unchanged: {preview.unchangedCount}</div>
        </div>
      )}
    </div>
  );
}
