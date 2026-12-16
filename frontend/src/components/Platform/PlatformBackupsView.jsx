import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, HardDrive, RefreshCw, ShieldCheck, ShieldAlert } from 'lucide-react';
import platformService from '../../services/platformService';

const formatBytes = (bytes) => {
  const n = Number(bytes || 0);
  if (n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
};

export default function PlatformBackupsView({ onNotify }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [verifyingId, setVerifyingId] = useState('');

  const loadBackups = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await platformService.getBackups({ limit: 25 });
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load backup status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const handleRunBackup = async () => {
    setRunning(true);
    try {
      const res = await platformService.runBackupNow();
      onNotify?.(`Backup ${res.backup?.backupId || ''} completed (${res.backup?.storageTarget || 'LOCAL'}).`, 'success');
      await loadBackups();
    } catch (err) {
      onNotify?.(err.message || 'Backup execution failed', 'error');
    } finally {
      setRunning(false);
    }
  };

  const handleVerifyRestore = async (backupId) => {
    setVerifyingId(backupId);
    try {
      const res = await platformService.verifyBackupRestore(backupId);
      onNotify?.(`Isolated restore verification ${res.restoreVerification?.status || 'PASSED'} for ${backupId}.`, 'success');
      await loadBackups();
    } catch (err) {
      onNotify?.(err.message || 'Restore verification failed', 'error');
    } finally {
      setVerifyingId('');
    }
  };

  const lastDurable = data?.lastDurableBackup || data?.latestBackup || data?.lastBackup || null;
  const backups = data?.backups || data?.items || [];
  const isDurableS3 = data?.storageConfigured && data?.storageTarget === 'S3_OBJECT_STORAGE';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="mm-page-title">Backups &amp; Disaster Recovery</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Encrypted logical snapshots, off-host S3 persistence status, and isolated restore verification. Direct production DB restore is intentionally disabled.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadBackups}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            disabled={running}
            onClick={handleRunBackup}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <HardDrive className="h-3.5 w-3.5" /> {running ? 'Running Backup...' : 'Run Encrypted Backup'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadBackups} className="underline cursor-pointer">Retry</button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-1">
          <div className="text-[var(--text-muted)] uppercase text-[11px] font-semibold">Storage Durability</div>
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
            {isDurableS3 ? <ShieldCheck className="h-4 w-4 text-emerald-400" /> : <ShieldAlert className="h-4 w-4 text-amber-400" />}
            <span>{isDurableS3 ? 'S3 Off-Host Storage' : 'Local Non-Durable Archive'}</span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {isDurableS3 ? 'Remote persistence verified.' : 'Configure S3 credentials for durable off-host backups.'}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-1">
          <div className="text-[var(--text-muted)] uppercase text-[11px] font-semibold">Latest Backup</div>
          <div className="text-sm font-bold text-[var(--text-primary)] font-mono">
            {lastDurable?.backupId || 'None recorded'}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {lastDurable?.createdAt ? `${new Date(lastDurable.createdAt).toLocaleString('en-IN')} (${formatBytes(lastDurable.sizeBytes)})` : 'Run a backup to create the first snapshot.'}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-1">
          <div className="text-[var(--text-muted)] uppercase text-[11px] font-semibold">Latest Restore Verification</div>
          <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
            {lastDurable?.restoreVerification?.status === 'PASSED' ? (
              <><CheckCircle2 className="h-4 w-4 text-emerald-400" /> PASSED (Isolated DB)</>
            ) : (
              <><AlertTriangle className="h-4 w-4 text-amber-400" /> {lastDurable?.restoreVerification?.status || 'NOT_VERIFIED'}</>
            )}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {lastDurable?.restoreVerification?.verifiedAt ? new Date(lastDurable.restoreVerification.verifiedAt).toLocaleString('en-IN') : 'Verify restore in an isolated database.'}
          </div>
        </div>
      </div>

      {/* Backup History Table */}
      <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
        <div className="mm-table-wrap">
          <table className="mm-table">
            <thead>
              <tr>
                <th>Backup ID</th>
                <th>Created</th>
                <th>Storage &amp; Upload</th>
                <th>Size</th>
                <th>Status</th>
                <th>Restore Verification</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && backups.length === 0 ? (
                <tr><td colSpan={7} className="text-center text-xs text-[var(--text-muted)] py-8">Loading backup history...</td></tr>
              ) : backups.length === 0 ? (
                <tr><td colSpan={7} className="text-center text-xs text-[var(--text-muted)] py-8">No backup records found.</td></tr>
              ) : (
                backups.map((b) => (
                  <tr key={b._id || b.backupId}>
                    <td className="font-mono text-xs text-[var(--text-primary)]">{b.backupId}</td>
                    <td className="text-xs text-[var(--text-muted)] mm-tabular">{new Date(b.createdAt).toLocaleString('en-IN')}</td>
                    <td className="text-xs text-[var(--text-secondary)]">
                      {b.storageTarget} • {b.uploadStatus || 'NOT_APPLICABLE'}
                    </td>
                    <td className="text-xs text-[var(--text-secondary)] mm-tabular">{formatBytes(b.sizeBytes)}</td>
                    <td>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                        b.status === 'VERIFIED'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          : b.status === 'FAILED'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      }`}>
                        {b.status}
                      </span>
                    </td>
                    <td className="text-xs text-[var(--text-secondary)]">
                      {b.restoreVerification?.status || 'PENDING'}
                    </td>
                    <td className="text-right">
                      {b.status === 'VERIFIED' && (
                        <button
                          type="button"
                          disabled={verifyingId === b.backupId}
                          onClick={() => handleVerifyRestore(b.backupId)}
                          className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {verifyingId === b.backupId ? 'Verifying...' : 'Verify Restore'}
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
    </div>
  );
}
