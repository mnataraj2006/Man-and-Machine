import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  CreditCard,
  Database,
  GitBranch,
  HardDrive,
  Info,
  Layers,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import platformService from '../../services/platformService';
import { InfrastructureProvidersPanel } from './PlatformPhase3Panels.jsx';

const formatDateTime = (val) =>
  val
    ? new Date(val).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';

const formatBytes = (bytes) => {
  const n = Number(bytes || 0);
  if (n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
};

const formatDuration = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
};

function HealthStatusBadge({ status }) {
  const s = String(status || 'UNAVAILABLE').toUpperCase();
  const cls =
    s === 'HEALTHY' || s === 'CONNECTED' || s === 'VERIFIED' || s === 'PASSED' || s === 'UPLOADED'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
      : s === 'DEGRADED' || s === 'STALE' || s === 'SCHEDULED' || s === 'RUNNING' || s === 'NOT_CONFIGURED'
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
      : s === 'UNHEALTHY' || s === 'OFFLINE' || s === 'DISCONNECTED' || s === 'FAILED'
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
      : 'bg-zinc-500/15 text-zinc-300 border-zinc-500/35';

  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${cls}`}>
      {s.replace(/_/g, ' ')}
    </span>
  );
}

export default function PlatformHealthView({ onNotify, onNavigateSection }) {
  const [health, setHealth] = useState(null);
  const [backupsData, setBackupsData] = useState(null);
  const [failedJobsByQueue, setFailedJobsByQueue] = useState({});
  const [expandedQueue, setExpandedQueue] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastFetchedAt, setLastFetchedAt] = useState(null);
  const [isStale, setIsStale] = useState(false);
  const [runningBackup, setRunningBackup] = useState(false);
  const [verifyingBackupId, setVerifyingBackupId] = useState('');
  const inFlightRef = useRef(false);

  const loadHealth = useCallback(async ({ silent = false } = {}) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (!silent) setLoading(true);
    setError('');
    try {
      const [hRes, bRes] = await Promise.all([
        platformService.getSystemHealth(),
        platformService.getBackups({ limit: 10 }).catch(() => null),
      ]);
      setHealth(hRes.health || null);
      if (bRes) setBackupsData(bRes);
      setLastFetchedAt(Date.now());
      setIsStale(false);
    } catch (err) {
      setError(err.message || 'Unable to load system health telemetry.');
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = setInterval(() => {
      loadHealth({ silent: true });
    }, 30000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadHealth]);

  useEffect(() => {
    const staleTimer = setInterval(() => {
      if (lastFetchedAt && Date.now() - lastFetchedAt > 75000) {
        setIsStale(true);
      }
    }, 15000);
    return () => clearInterval(staleTimer);
  }, [lastFetchedAt]);

  const handleInspectFailedJobs = async (queueName) => {
    if (expandedQueue === queueName) {
      setExpandedQueue('');
      return;
    }
    setExpandedQueue(queueName);
    try {
      const res = await platformService.listQueueFailedJobs(queueName, 10);
      setFailedJobsByQueue((prev) => ({ ...prev, [queueName]: res.jobs || [] }));
    } catch (err) {
      onNotify?.('error', err.message || 'Failed to inspect queue jobs.');
    }
  };

  const handleRunBackup = async () => {
    if (runningBackup) return;
    setRunningBackup(true);
    try {
      const res = await platformService.runBackupNow();
      onNotify?.(
        'success',
        `Backup ${res.backup?.backupId || ''} completed (${res.backup?.storageTarget || 'LOCAL'}).`
      );
      await loadHealth({ silent: true });
    } catch (err) {
      onNotify?.('error', err.message || 'Backup execution failed.');
    } finally {
      setRunningBackup(false);
    }
  };

  const handleVerifyRestore = async (backupId) => {
    if (verifyingBackupId) return;
    setVerifyingBackupId(backupId);
    try {
      await platformService.verifyBackupRestore(backupId);
      onNotify?.('success', `Backup ${backupId} checksum & decryption verified.`);
      await loadHealth({ silent: true });
    } catch (err) {
      onNotify?.('error', err.message || 'Backup restore verification failed.');
    } finally {
      setVerifyingBackupId('');
    }
  };

  const monitoring = health?.monitoring || {};
  const requests = monitoring.requests || {};
  const release = monitoring.release || {};
  const db = health?.database || {};
  const redis = health?.redis || {};
  const queues = health?.queues || {};
  const queueEntries = Object.entries(queues.queues || {});
  const schedulers = health?.schedulerDetails || [];
  const biometric = health?.biometric || {};
  const webhooks = health?.webhooks || {};
  const backupSummary = backupsData || health?.backups || {};
  const backupItems = backupsData?.items || [];
  const alerts = monitoring.activeAlerts || [];
  const degradedReasons = health?.degradedReasons || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[var(--border-secondary)]">
        <div>
          <h1 className="mm-page-title">System Health &amp; Observability</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Evidence-based telemetry across API runtime, MongoDB, Redis, BullMQ workers, schedulers, and backups.
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] font-mono text-[var(--text-muted)]">
            <span>Last observed: {formatDateTime(health?.observedAt || health?.checkedAt)}</span>
            {isStale && (
              <span className="text-amber-300 font-semibold">
                STALE DATA (last refresh &gt; 75s ago)
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-[#D62E1F]"
            />
            Auto-refresh (30s)
          </label>
          <button
            type="button"
            onClick={() => loadHealth()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {/* External Uptime Monitoring Disclosure */}
      <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3 flex items-start gap-3 text-xs text-[var(--text-secondary)]">
        <Info className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <strong className="text-[var(--text-primary)]">Independent External Uptime Monitoring Required:</strong> Because this portal depends on the GymOS backend API, complete backend or network outages must be monitored externally via <code className="font-mono text-sky-300">GET /api/health</code> and <code className="font-mono text-sky-300">GET /api/health/ready</code>.
        </div>
      </div>

      {error && !health && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-5 flex items-center justify-between gap-4 text-xs">
          <div>
            <div className="font-bold uppercase text-rose-300">Health Telemetry Unavailable</div>
            <div className="text-rose-200/80 mt-0.5">{error}</div>
          </div>
          <button
            type="button"
            onClick={() => loadHealth()}
            className="rounded-lg bg-[#D62E1F] px-3.5 py-2 font-semibold text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !health && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-pulse">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-card)]" />
          ))}
        </div>
      )}

      {health && (
        <>
          {/* Overall System Status */}
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                Overall System Status
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <HealthStatusBadge status={health.overallStatus} />
                {health.maintenance?.active && <HealthStatusBadge status="MAINTENANCE_ACTIVE" />}
              </div>
              {degradedReasons.length > 0 && (
                <div className="text-xs text-amber-700 dark:text-amber-400 font-mono mt-1 break-all">
                  Reasons: {degradedReasons.join(' • ')}
                </div>
              )}
            </div>
            <div className="text-xs text-[var(--text-muted)] tabular-nums space-y-1">
              <div>Uptime: <span className="text-[var(--text-primary)] font-medium">{formatDuration(monitoring.uptimeSeconds)}</span></div>
              <div>Instance: <span className="text-[var(--text-primary)] font-mono">{monitoring.instanceId || 'UNAVAILABLE'}</span></div>
            </div>
          </div>

          {/* Application & API Performance (Instance-Local Scope) */}
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#D62E1F]" /> Application &amp; API Performance
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Scope: <strong className="text-amber-700 dark:text-amber-400">INSTANCE_LOCAL</strong> ({monitoring.instanceId || 'unknown'}) — Window: last {requests.sampleCount ?? 0} / {requests.maxSamples ?? 500} requests. Multi-instance percentiles are not averaged.
                </p>
              </div>
              <HealthStatusBadge status={health.overallStatus} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
                <div className="text-[var(--text-muted)]">p50 / p95 / p99</div>
                <div className="font-mono font-bold text-[var(--text-primary)] mt-1">
                  {requests.p50Ms ?? 0} / {requests.p95Ms ?? 0} / {requests.p99Ms ?? 0} ms
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
                <div className="text-[var(--text-muted)]">Total Requests</div>
                <div className="font-mono font-bold text-[var(--text-primary)] mt-1">{requests.total ?? 0}</div>
              </div>
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
                <div className="text-[var(--text-muted)]">HTTP 4xx / 5xx</div>
                <div className="font-mono font-bold text-[var(--text-primary)] mt-1">
                  {requests.error4xxCount ?? 0} /{' '}
                  <span className={(requests.error5xxCount ?? 0) > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                    {requests.error5xxCount ?? 0}
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
                <div className="text-[var(--text-muted)]">5xx Error Rate</div>
                <div className="font-mono font-bold text-[var(--text-primary)] mt-1">{requests.errorRatePct ?? 0}%</div>
              </div>
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
                <div className="text-[var(--text-muted)]">Memory (RSS / Heap)</div>
                <div className="font-mono font-bold text-[var(--text-primary)] mt-1">
                  {monitoring.memory?.rssMb ?? 0} / {monitoring.memory?.heapUsedMb ?? 0} MB
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
                <div className="text-[var(--text-muted)]">Event-Loop Lag</div>
                <div className="font-mono font-bold text-[var(--text-primary)] mt-1">
                  {monitoring.eventLoopLagMs !== null && monitoring.eventLoopLagMs !== undefined
                    ? `${monitoring.eventLoopLagMs} ms`
                    : 'UNAVAILABLE'}
                </div>
              </div>
            </div>
          </div>

          {/* 3. MongoDB and Redis */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Database className="h-4 w-4 text-[#D62E1F]" /> MongoDB
                </h2>
                <HealthStatusBadge status={db.status} />
              </div>
              <dl className="space-y-1.5 text-[var(--text-secondary)]">
                <div className="flex justify-between">
                  <dt className="text-[var(--text-muted)]">Connection State</dt>
                  <dd className="font-mono text-[var(--text-primary)]">{db.connectionState || 'DISCONNECTED'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--text-muted)]">Ping Latency</dt>
                  <dd className="font-mono text-[var(--text-primary)]">
                    {db.latencyMs !== null && db.latencyMs !== undefined ? `${db.latencyMs} ms` : 'UNAVAILABLE'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--text-muted)]">Last Checked</dt>
                  <dd className="font-mono">{formatDateTime(db.lastCheckedAt)}</dd>
                </div>
                {db.error && <div className="text-rose-400 font-mono pt-1">Error: {db.error}</div>}
              </dl>
            </div>

            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Server className="h-4 w-4 text-[#D62E1F]" /> Redis
                </h2>
                <HealthStatusBadge status={redis.status} />
              </div>
              <dl className="space-y-1.5 text-[var(--text-secondary)]">
                <div className="flex justify-between">
                  <dt className="text-[var(--text-muted)]">Raw State</dt>
                  <dd className="font-mono text-[var(--text-primary)]">{redis.rawState || 'DISABLED'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--text-muted)]">Ping Latency</dt>
                  <dd className="font-mono text-[var(--text-primary)]">
                    {redis.latencyMs !== null && redis.latencyMs !== undefined ? `${redis.latencyMs} ms` : 'UNAVAILABLE'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--text-muted)]">Mode</dt>
                  <dd className="font-mono text-[var(--text-primary)]">
                    {redis.fallbackMode ? 'DEGRADED / IN-MEMORY FALLBACK' : 'DISTRIBUTED'}
                  </dd>
                </div>
                {redis.lastError && <div className="text-rose-400 font-mono pt-1">Last Error: {redis.lastError}</div>}
              </dl>
            </div>
          </div>

          {/* 4. Workers & Background Queues */}
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#D62E1F]" /> Workers &amp; Background Queues
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Mode: <strong className="text-[var(--text-primary)]">{queues.mode || 'legacy'}</strong> • Distributed Workers:{' '}
                  <strong className="text-[var(--text-primary)]">{queues.totalDistributedWorkers ?? 0}</strong> • Outbox Pending:{' '}
                  <strong className="text-[var(--text-primary)]">{health.outbox?.pendingCount ?? 0}</strong> • Outbox Dead-Letter:{' '}
                  <strong className={(health.outbox?.deadLetterCount ?? 0) > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                    {health.outbox?.deadLetterCount ?? 0}
                  </strong>
                </p>
              </div>
              <HealthStatusBadge status={queues.enabled ? (queues.healthy ? 'HEALTHY' : 'DEGRADED') : 'NOT_CONFIGURED'} />
            </div>

            {!queues.enabled ? (
              <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-[var(--text-muted)]">
                BullMQ Queue Redis is disabled (<code className="font-mono">mode={queues.mode || 'legacy'}</code>). Background jobs execute via legacy in-process schedulers and durable MongoDB Outbox.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-[var(--border-primary)] text-left text-[var(--text-muted)] uppercase text-[11px]">
                      <th className="py-2 pr-3">Queue</th>
                      <th className="py-2 pr-3">Workers</th>
                      <th className="py-2 pr-3">Waiting</th>
                      <th className="py-2 pr-3">Active</th>
                      <th className="py-2 pr-3">Delayed</th>
                      <th className="py-2 pr-3">Failed</th>
                      <th className="py-2 pr-3">Oldest Age</th>
                      <th className="py-2 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queueEntries.map(([qName, qStats]) => (
                      <React.Fragment key={qName}>
                        <tr className="border-b border-[var(--border-secondary)]">
                          <td className="py-2.5 pr-3 font-mono font-semibold text-[var(--text-primary)]">{qName}</td>
                          <td className="py-2.5 pr-3 font-mono">{qStats.distributedWorkerCount ?? 0}</td>
                          <td className="py-2.5 pr-3 font-mono">{qStats.waiting ?? 0}</td>
                          <td className="py-2.5 pr-3 font-mono">{qStats.active ?? 0}</td>
                          <td className="py-2.5 pr-3 font-mono">{qStats.delayed ?? 0}</td>
                          <td className={`py-2.5 pr-3 font-mono ${(qStats.failed ?? 0) > 0 ? 'text-rose-400 font-bold' : ''}`}>
                            {qStats.failed ?? 0}
                          </td>
                          <td className="py-2.5 pr-3 font-mono">{qStats.oldestPendingAgeMs ? `${Math.round(qStats.oldestPendingAgeMs / 1000)}s` : '0s'}</td>
                          <td className="py-2.5 text-right">
                            {(qStats.failed ?? 0) > 0 ? (
                              <button
                                type="button"
                                onClick={() => handleInspectFailedJobs(qName)}
                                className="rounded-lg border border-[var(--border-primary)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:border-[#F24B3D] cursor-pointer"
                              >
                                {expandedQueue === qName ? 'Hide Failed' : 'View Failed'}
                              </button>
                            ) : (
                              <span className="text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                        </tr>
                        {expandedQueue === qName && (
                          <tr>
                            <td colSpan={8} className="bg-[var(--bg-secondary)] p-3">
                              {(failedJobsByQueue[qName] || []).length === 0 ? (
                                <span className="text-[var(--text-muted)]">No failed job records found.</span>
                              ) : (
                                <div className="space-y-1.5">
                                  {failedJobsByQueue[qName].map((fj) => (
                                    <div key={fj.id} className="border-b border-[var(--border-secondary)] pb-1.5 flex justify-between gap-2">
                                      <div>
                                        <span className="font-mono text-[var(--text-primary)]">#{fj.id} {fj.name}</span>
                                        <span className="text-rose-300 ml-2">{fj.failedReason}</span>
                                      </div>
                                      <span className="font-mono text-[var(--text-muted)]">{formatDateTime(fj.finishedOn)}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 5. Scheduler Health */}
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3 text-xs">
            <h2 className="text-sm font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#F24B3D]" /> 5. Scheduler Health (Heartbeat-Verified)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[var(--border-primary)] text-left text-[var(--text-muted)] uppercase text-[11px]">
                    <th className="py-2 pr-3">Scheduler</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Last Heartbeat</th>
                    <th className="py-2 pr-3">Last Success</th>
                    <th className="py-2 pr-3">Next Expected</th>
                    <th className="py-2">Notes / Last Error</th>
                  </tr>
                </thead>
                <tbody>
                  {schedulers.map((sc) => (
                    <tr key={sc.schedulerKey} className="border-b border-[var(--border-secondary)]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-[var(--text-primary)]">{sc.displayName}</div>
                        <div className="font-mono text-[11px] text-[var(--text-muted)]">{sc.schedulerKey} ({sc.mode})</div>
                      </td>
                      <td className="py-2.5 pr-3"><HealthStatusBadge status={sc.status} /></td>
                      <td className="py-2.5 pr-3 font-mono text-[var(--text-secondary)]">{formatDateTime(sc.lastHeartbeatAt)}</td>
                      <td className="py-2.5 pr-3 font-mono text-[var(--text-secondary)]">{formatDateTime(sc.lastSuccessAt)}</td>
                      <td className="py-2.5 pr-3 font-mono text-[var(--text-secondary)]">{formatDateTime(sc.nextExpectedAt)}</td>
                      <td className="py-2.5 text-[var(--text-muted)]">{sc.lastError || sc.reason || 'OK'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 6. Biometric & GymOS Connect + 7. Payment & Webhook Health */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-2.5">
              <h2 className="text-sm font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
                <Wifi className="h-4 w-4 text-[#F24B3D]" /> 6. Biometric &amp; GymOS Connect Health
              </h2>
              <div className="grid grid-cols-2 gap-2 text-[var(--text-secondary)]">
                <div>Active Bridges: <strong className="text-[var(--text-primary)] font-mono">{biometric.activeBridges ?? 0}</strong></div>
                <div>Offline Bridges (&gt;5m): <strong className="text-amber-300 font-mono">{biometric.offlineBridges ?? 0}</strong></div>
                <div>Online Devices: <strong className="text-emerald-400 font-mono">{biometric.onlineDevices ?? 0} / {biometric.totalDevices ?? 0}</strong></div>
                <div>Pending / Failed Cmds: <strong className="text-[var(--text-primary)] font-mono">{biometric.pendingCommands ?? 0} / <span className={(biometric.failedCommands ?? 0) > 0 ? 'text-rose-400' : ''}>{biometric.failedCommands ?? 0}</span></strong></div>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-2.5">
              <h2 className="text-sm font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-[#F24B3D]" /> 7. Payment &amp; Webhook Health
              </h2>
              <div className="grid grid-cols-2 gap-2 text-[var(--text-secondary)]">
                <div>Failed Webhooks: <strong className={`font-mono ${(webhooks.failedEvents ?? 0) > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>{webhooks.failedEvents ?? 0}</strong></div>
                <div>Failed Live Payments: <strong className={`font-mono ${(webhooks.failedSaasPayments ?? 0) > 0 ? 'text-amber-300' : 'text-[var(--text-primary)]'}`}>{webhooks.failedSaasPayments ?? 0}</strong></div>
              </div>
            </div>
          </div>

          {/* 8. Backup & Recovery Status */}
          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
                  <HardDrive className="h-4 w-4 text-[#F24B3D]" /> 8. Backup &amp; Recovery Status
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Storage Target: <strong className="text-[var(--text-primary)]">{backupSummary?.durableStorage?.configured ? `S3 (${backupSummary.durableStorage.bucket})` : 'LOCAL NON-DURABLE ARCHIVE'}</strong> •
                  Verified: <strong className="text-emerald-400">{backupSummary?.totalVerified ?? 0}</strong> • Failed: <strong className="text-rose-400">{backupSummary?.totalFailed ?? 0}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunBackup}
                disabled={runningBackup}
                className="rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-3.5 py-2 font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {runningBackup ? 'Running Backup...' : 'Run Encrypted Backup'}
              </button>
            </div>

            {backupSummary?.durableStorage && !backupSummary.durableStorage.configured && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">
                <strong>Non-Durable Backup Mode:</strong> S3 off-host storage is not configured (missing: {(backupSummary.durableStorage.missingVars || []).join(', ')}). Local encrypted archives do not survive ephemeral container restarts. Use MongoDB Atlas snapshots/PITR or configure S3 backup storage for production DR.
              </div>
            )}

            {backupItems.length === 0 ? (
              <div className="text-[var(--text-muted)] py-2">No backup executions recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-[var(--border-primary)] text-left text-[var(--text-muted)] uppercase text-[11px]">
                      <th className="py-2 pr-3">Backup ID</th>
                      <th className="py-2 pr-3">Created</th>
                      <th className="py-2 pr-3">Storage</th>
                      <th className="py-2 pr-3">Size</th>
                      <th className="py-2 pr-3">Status / Upload</th>
                      <th className="py-2 pr-3">Restore Check</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backupItems.map((b) => (
                      <tr key={b._id || b.backupId} className="border-b border-[var(--border-secondary)]">
                        <td className="py-2.5 pr-3 font-mono text-[var(--text-primary)]">{b.backupId}</td>
                        <td className="py-2.5 pr-3 font-mono text-[var(--text-secondary)]">{formatDateTime(b.createdAt)}</td>
                        <td className="py-2.5 pr-3 font-mono text-[var(--text-secondary)]">{b.storageTarget}</td>
                        <td className="py-2.5 pr-3 font-mono">{formatBytes(b.sizeBytes)}</td>
                        <td className="py-2.5 pr-3 space-x-1.5">
                          <HealthStatusBadge status={b.status} />
                          {b.uploadStatus && b.uploadStatus !== 'NOT_APPLICABLE' && (
                            <HealthStatusBadge status={b.uploadStatus} />
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          {b.lastRestoreTestStatus ? (
                            <HealthStatusBadge status={b.lastRestoreTestStatus} />
                          ) : (
                            <span className="text-[var(--text-muted)]">Not tested</span>
                          )}
                        </td>
                        <td className="py-2.5 text-right">
                          {b.status === 'VERIFIED' && (
                            <button
                              type="button"
                              disabled={verifyingBackupId === b.backupId}
                              onClick={() => handleVerifyRestore(b.backupId)}
                              className="rounded-lg border border-[var(--border-primary)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:border-[#F24B3D] cursor-pointer disabled:opacity-50"
                            >
                              {verifyingBackupId === b.backupId ? 'Verifying...' : 'Verify Integrity'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 9. Application Release Info + 10. Current Operational Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-2.5">
              <h2 className="text-sm font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-[#F24B3D]" /> 9. Application Release Information
              </h2>
              <dl className="space-y-1.5 text-[var(--text-secondary)]">
                <div className="flex justify-between"><dt className="text-[var(--text-muted)]">Version</dt><dd className="font-mono text-[var(--text-primary)]">{release.version || '1.0.0'}</dd></div>
                <div className="flex justify-between"><dt className="text-[var(--text-muted)]">Environment</dt><dd className="font-mono text-[var(--text-primary)]">{release.environment || 'development'}</dd></div>
                <div className="flex justify-between"><dt className="text-[var(--text-muted)]">Git Commit</dt><dd className="font-mono text-[var(--text-primary)]">{release.gitCommit || 'local'}</dd></div>
                <div className="flex justify-between"><dt className="text-[var(--text-muted)]">Started At</dt><dd className="font-mono text-[var(--text-primary)]">{formatDateTime(release.startedAt)}</dd></div>
                <div className="flex justify-between"><dt className="text-[var(--text-muted)]">Node.js</dt><dd className="font-mono text-[var(--text-primary)]">{release.nodeVersion || '—'}</dd></div>
              </dl>
            </div>

            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-2.5">
              <h2 className="text-sm font-bold uppercase text-[var(--text-primary)] flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-400" /> 10. Current Operational Alerts
              </h2>
              {alerts.length === 0 && degradedReasons.length === 0 ? (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center gap-2 text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>No active runtime alerts detected on this instance.</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {alerts.map((a, idx) => (
                    <div key={`${a.code}-${idx}`} className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-rose-200">
                      <span className="font-mono font-bold mr-2">[{a.severity}] {a.code}:</span>
                      {a.message}
                    </div>
                  ))}
                  {degradedReasons.map((r) => (
                    <div key={r} className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-200 font-mono">
                      [DEGRADED] {r}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-[var(--text-muted)]">Need deeper recovery tools or incident tracking?</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onNavigateSection?.('operations')} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
                Open Operations Center
              </button>
              <button type="button" onClick={() => onNavigateSection?.('incidents')} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
                View Incidents &amp; Alerts
              </button>
              <button type="button" onClick={() => onNavigateSection?.('backups')} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1.5 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
                Manage Backups
              </button>
            </div>
          </div>
        </>
      )}
      <div className="pt-4 border-t border-[var(--border-secondary)]">
        <InfrastructureProvidersPanel />
      </div>
    </div>
  );
}
