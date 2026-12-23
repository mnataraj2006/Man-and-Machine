import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  Fingerprint,
  GitMerge,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
} from 'lucide-react';
import p4 from '../../services/platformPhase4Service.js';

const BADGE_STYLE = {
  ONLINE: 'bg-emerald-500/15 text-[var(--success)]',
  CURRENT: 'bg-emerald-500/15 text-[var(--success)]',
  OFFLINE: 'bg-red-500/15 text-[var(--danger)]',
  DEGRADED: 'bg-amber-500/15 text-[var(--warning)]',
  REVOKED: 'bg-red-500/15 text-[var(--danger)]',
  UPDATE_AVAILABLE: 'bg-amber-500/15 text-[var(--warning)]',
  UNSUPPORTED_VERSION: 'bg-red-500/15 text-[var(--danger)]',
  VERSION_UNKNOWN: 'bg-[var(--bg-elevated)] text-[var(--text-muted)]',
};

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/* -------------------------------------------------------------------------- */
/* PHASE 4: DEVICE FLEET GOVERNANCE PANEL (Connect, Enrollments, Migrations)  */
/* -------------------------------------------------------------------------- */
export function BiometricFleetGovernancePanel() {
  const [fleet, setFleet] = useState(null);
  const [connect, setConnect] = useState(null);
  const [recon, setRecon] = useState(null);
  const [migrations, setMigrations] = useState(null);
  const [incidents, setIncidents] = useState(null);
  const [connectPage, setConnectPage] = useState(1);
  const [migPage, setMigPage] = useState(1);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const results = await Promise.allSettled([
      p4.getFleetOverview(),
      p4.getConnectOverview({ page: connectPage, limit: 25 }),
      p4.getEnrollmentReconciliation({ page: 1, limit: 25 }),
      p4.listMigrations({ page: migPage, limit: 10 }),
      p4.getIncidents(),
    ]);
    const errors = [];
    if (results[0].status === 'fulfilled') setFleet(results[0].value); else errors.push(results[0].reason?.message);
    if (results[1].status === 'fulfilled') setConnect(results[1].value); else errors.push(results[1].reason?.message);
    if (results[2].status === 'fulfilled') setRecon(results[2].value); else errors.push(results[2].reason?.message);
    if (results[3].status === 'fulfilled') setMigrations(results[3].value); else errors.push(results[3].reason?.message);
    if (results[4].status === 'fulfilled') setIncidents(results[4].value); else errors.push(results[4].reason?.message);
    if (errors.length) setError(errors.filter(Boolean).join(' · '));
  }, [connectPage, migPage]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
          <Server className="w-4 h-4 text-[var(--accent-primary)]" />
          <span>GymOS Connect &amp; Fleet Governance (Phase 4)</span>
          {fleet?.physicalHardwareAcceptance === 'PHYSICAL_ACCEPTANCE_REQUIRED' && (
            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-[var(--warning)] text-[10px] font-semibold">
              PHYSICAL ACCEPTANCE REQUIRED
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {connect?.governance?.installerDownloadUrl && (
            <a
              href={connect.governance.installerDownloadUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)]"
            >
              <Download className="w-3 h-3" />v{connect.governance.recommendedVersion}
            </a>
          )}
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />Refresh
          </button>
        </div>
      </div>

      {error && <div className="p-2.5 rounded bg-red-500/10 border border-red-500/30 text-[var(--danger)]">{error}</div>}

      {/* GymOS Connect Installations */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] flex items-center justify-between">
          <span className="font-semibold uppercase text-[11px] text-[var(--text-muted)]">
            GymOS Connect Installations ({connect?.totalBridges ?? 0}) · Recommended v{connect?.governance?.recommendedVersion || '—'}
          </span>
          {(connect?.associationIssues?.length || 0) > 0 && (
            <span className="text-[11px] font-semibold text-[var(--danger)]">
              {connect.associationIssues.length} association issue(s)
            </span>
          )}
        </div>
        {!(connect?.installations?.length) ? (
          <div className="p-4 text-[var(--text-muted)]">No GymOS Connect bridge installations registered.</div>
        ) : (
          <div className="divide-y divide-[var(--border-secondary)]">
            {connect.installations.map((b) => (
              <div key={b._id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {b.bridgeName} <span className="font-mono text-[11px] text-[var(--text-muted)]">({b.bridgeId})</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {b.tenantName} · {b.branchName} · v{b.softwareVersion || 'UNKNOWN'} · {b.assignedDeviceCount} device(s)
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${BADGE_STYLE[b.connectivityStatus] || BADGE_STYLE.VERSION_UNKNOWN}`}>
                    {b.connectivityStatus}
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${BADGE_STYLE[b.compatibilityStatus] || BADGE_STYLE.VERSION_UNKNOWN}`}>
                    {b.compatibilityStatus}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
        {(connect?.totalPages || 1) > 1 && (
          <div className="px-4 py-2 border-t border-[var(--border-secondary)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>Page {connectPage} of {connect.totalPages}</span>
            <div className="flex gap-1.5">
              <button type="button" disabled={connectPage <= 1} onClick={() => setConnectPage((p) => p - 1)} className="px-2 py-0.5 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer">Prev</button>
              <button type="button" disabled={connectPage >= connect.totalPages} onClick={() => setConnectPage((p) => p + 1)} className="px-2 py-0.5 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer">Next</button>
            </div>
          </div>
        )}
      </div>

      {/* Bridge Association Issues */}
      {(connect?.associationIssues?.length || 0) > 0 && (
        <div className="bg-[var(--bg-card)] border border-red-500/30 rounded-lg overflow-hidden">
          <div className="px-4 py-2 border-b border-[var(--border-secondary)] font-semibold uppercase text-[11px] text-[var(--danger)]">
            Bridge Association Issues ({connect.associationIssues.length})
          </div>
          <div className="divide-y divide-[var(--border-secondary)]">
            {connect.associationIssues.map((iss, idx) => (
              <div key={idx} className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div>
                  <span className="font-mono font-semibold text-[var(--danger)]">{iss.type}</span>
                  <span className="ml-2 font-medium text-[var(--text-primary)]">{iss.deviceName}</span>
                  <span className="ml-2 text-[var(--text-muted)]">{iss.detail}</span>
                </div>
                <span className="font-mono text-[10px] text-[var(--warning)]">{iss.severity}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Enrollments, Migrations & Incidents Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-1">
          <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <Fingerprint className="w-3.5 h-3.5" /> Enrollment Reconciliation
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Scanned: {recon?.totalEnrollmentsScanned ?? 0} · Pending: {recon?.pendingProvisioningCount ?? 0} · Failed: {recon?.failedProvisioningCount ?? 0} · PIN Conflicts: {recon?.pinConflictCount ?? 0}
          </div>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-1">
          <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <GitMerge className="w-3.5 h-3.5" /> Migration Sessions
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Total tracked: {migrations?.total ?? 0} · Showing latest {migrations?.items?.length ?? 0}
          </div>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 space-y-1">
          <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5" /> Fleet Incidents
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Active: {incidents?.incidentCount ?? 0}
          </div>
        </div>
      </div>

      {/* Enrollment PIN Conflicts Table */}
      {(recon?.discrepancies?.length || 0) > 0 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-2 border-b border-[var(--border-secondary)] font-semibold uppercase text-[11px] text-[var(--text-muted)]">
            Device PIN Conflicts ({recon.pinConflictCount})
          </div>
          <div className="divide-y divide-[var(--border-secondary)]">
            {recon.discrepancies.map((c, idx) => (
              <div key={idx} className="px-4 py-2 flex flex-wrap justify-between gap-2 text-[11px]">
                <span className="font-mono font-semibold text-[var(--text-primary)]">PIN {c.biometricUserId} ({c.duplicateCount}×)</span>
                <span className="text-[var(--text-muted)]">{c.note}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Migration Monitoring Table */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-secondary)] font-semibold uppercase text-[11px] text-[var(--text-muted)]">
          Recent Migrations ({migrations?.total ?? 0})
        </div>
        {!(migrations?.items?.length) ? (
          <div className="p-4 text-[var(--text-muted)]">No migration sessions recorded.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="border-b border-[var(--border-secondary)] text-[var(--text-muted)] uppercase">
                <tr>
                  <th className="py-2 px-3">Session</th>
                  <th className="py-2 px-3">Gym / Branch</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)]">
                {migrations.items.map((m) => (
                  <tr key={m._id}>
                    <td className="py-2 px-3 font-medium text-[var(--text-primary)]">{m.name}</td>
                    <td className="py-2 px-3 text-[var(--text-muted)]">{m.tenantId?.name || 'Gym'} · {m.branchId?.name || 'All'}</td>
                    <td className="py-2 px-3 font-mono">{m.migrationType}</td>
                    <td className="py-2 px-3 font-mono">{m.status}</td>
                    <td className="py-2 px-3 text-[var(--text-muted)]">{fmtDate(m.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(migrations?.totalPages || 1) > 1 && (
          <div className="px-4 py-2 border-t border-[var(--border-secondary)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>Page {migPage} of {migrations.totalPages}</span>
            <div className="flex gap-1.5">
              <button type="button" disabled={migPage <= 1} onClick={() => setMigPage((p) => p - 1)} className="px-2 py-0.5 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer">Prev</button>
              <button type="button" disabled={migPage >= migrations.totalPages} onClick={() => setMigPage((p) => p + 1)} className="px-2 py-0.5 rounded border border-[var(--border-primary)] disabled:opacity-40 cursor-pointer">Next</button>
            </div>
          </div>
        )}
      </div>

      {(incidents?.incidents?.length || 0) > 0 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg divide-y divide-[var(--border-secondary)]">
          <div className="px-4 py-2 font-semibold uppercase text-[11px] text-[var(--text-muted)]">
            Active Fleet Incident Signals (Read-Only)
          </div>
          {incidents.incidents.map((inc) => (
            <div key={inc.id} className="px-4 py-2.5 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--warning)] shrink-0 mt-0.5" />
              <div>
                <div className="font-medium text-[var(--text-primary)]">{inc.title}</div>
                <div className="text-[11px] text-[var(--text-muted)]">{inc.recommendedAction}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* PO-14: TENANT STORAGE & DATA LIFECYCLE PANEL (Gym Details)                 */
/* -------------------------------------------------------------------------- */
export function TenantStorageLifecyclePanel({ tenantId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!tenantId) return;
    p4.getTenantStorage(tenantId)
      .then(setData)
      .catch((err) => setError(err.message || 'Unable to load tenant storage summary.'));
  }, [tenantId]);

  if (error) {
    return <div className="p-2.5 rounded bg-red-500/10 border border-red-500/30 text-xs text-[var(--danger)]">{error}</div>;
  }
  if (!data) return null;

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
          <HardDrive className="w-4 h-4 text-[var(--accent-primary)]" />
          <span>Tenant Data &amp; Lifecycle (PO-14)</span>
        </div>
        <span className="text-[10px] font-mono text-[var(--text-muted)]">{data.measurementMethod}</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 tabular-nums text-[11px]">
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Members</div><div className="font-semibold">{data.counts.members}</div></div>
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Employees</div><div className="font-semibold">{data.counts.employees}</div></div>
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Memberships</div><div className="font-semibold">{data.counts.memberships}</div></div>
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Attendance</div><div className="font-semibold">{data.counts.attendance}</div></div>
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Payments/Inv</div><div className="font-semibold">{data.counts.payments + data.counts.invoices}</div></div>
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Enrollments</div><div className="font-semibold">{data.counts.enrollments}</div></div>
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Commands</div><div className="font-semibold">{data.counts.commands}</div></div>
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Migrations</div><div className="font-semibold">{data.counts.migrations}</div></div>
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Exports</div><div className="font-semibold">{data.counts.exports}</div></div>
        <div className="p-2 rounded bg-[var(--bg-secondary)]"><div className="text-[var(--text-muted)]">Total Docs</div><div className="font-semibold">{data.counts.totalRecords}</div></div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1"><Database className="w-3 h-3 shrink-0" />{data.note}</span>
        {data.retention?.retentionHoldActive && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-[var(--warning)] font-semibold">RETENTION HOLD ACTIVE</span>
        )}
        {data.retention?.offboardingStage && (
          <span>Offboarding: {data.retention.offboardingStage}</span>
        )}
        {data.retention?.retentionExpiresAt && (
          <span>Retention until: {fmtDate(data.retention.retentionExpiresAt)}</span>
        )}
        {Array.isArray(data.retention?.protectedCategories) && (
          <span>Protected: {data.retention.protectedCategories.join(', ')}</span>
        )}
      </div>
    </div>
  );
}
