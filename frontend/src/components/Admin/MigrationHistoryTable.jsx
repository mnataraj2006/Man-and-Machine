import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  formatBiometricSyncStatus,
  formatMigrationStatus,
  toneClasses,
} from '../../utils/migrationStatus';

export default function MigrationHistoryTable({
  sessions = [],
  branches = [],
  onOpenSession,
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL');

  const branchNameById = useMemo(() => {
    const map = new Map();
    for (const b of branches) {
      map.set(String(b._id), b.name);
    }
    return map;
  }, [branches]);

  const filtered = useMemo(() => {
    const now = Date.now();
    return sessions.filter((s) => {
      const isStaff =
        s.migrationType === 'STAFF' ||
        (s.sources || []).some((src) => src.category === 'EMPLOYEES');
      const isFinance = s.migrationType === 'FINANCE';
      if (typeFilter === 'MEMBERS' && (isStaff || isFinance)) return false;
      if (typeFilter === 'STAFF' && !isStaff) return false;
      if (typeFilter === 'FINANCE' && !isFinance) return false;

      const sBranchId = String(s.config?.destinationBranchId || s.branchId || '');
      if (branchFilter !== 'ALL' && sBranchId !== branchFilter) return false;

      if (statusFilter !== 'ALL') {
        if (statusFilter === 'DRAFT' && !['DRAFT', 'MAPPING', 'UPLOADING', 'VALIDATING', 'REVIEW_REQUIRED', 'READY', 'APPROVED'].includes(s.status)) {
          return false;
        }
        if (statusFilter === 'IN_PROGRESS' && !['RUNNING', 'PAUSED', 'DISCOVERING'].includes(s.status)) {
          return false;
        }
        if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK', 'CANCELLED'].includes(statusFilter) && s.status !== statusFilter) {
          return false;
        }
      }

      if (dateFilter !== 'ALL' && s.createdAt) {
        const ageMs = now - new Date(s.createdAt).getTime();
        if (dateFilter === 'TODAY' && ageMs > 86400000) return false;
        if (dateFilter === 'LAST_7_DAYS' && ageMs > 7 * 86400000) return false;
        if (dateFilter === 'LAST_30_DAYS' && ageMs > 30 * 86400000) return false;
      }

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const bName = (branchNameById.get(sBranchId) || '').toLowerCase();
        if (!String(s.name || '').toLowerCase().includes(q) && !bName.includes(q)) {
          return false;
        }
      }

      return true;
    });
  }, [sessions, typeFilter, branchFilter, statusFilter, dateFilter, search, branchNameById]);

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
      {/* Filter Bar */}
      <div className="p-4 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)]/60 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search migration name or branch..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)] placeholder-slate-400 focus:outline-none focus:border-[var(--accent-primary)]"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-secondary)]"
        >
          <option value="ALL">All Types</option>
          <option value="MEMBERS">Members</option>
          <option value="STAFF">Staff &amp; Employees</option>
          <option value="FINANCE">Payments &amp; Invoices</option>
        </select>

        <select
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-secondary)]"
        >
          <option value="ALL">All Dates</option>
          <option value="TODAY">Last 24 hours</option>
          <option value="LAST_7_DAYS">Last 7 days</option>
          <option value="LAST_30_DAYS">Last 30 days</option>
        </select>

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-secondary)]"
        >
          <option value="ALL">All Branches</option>
          {branches.map((b) => (
            <option key={b._id} value={String(b._id)}>
              {b.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-secondary)]"
        >
          <option value="ALL">All Statuses</option>
          <option value="COMPLETED">Completed</option>
          <option value="PARTIALLY_COMPLETED">Partially completed</option>
          <option value="FAILED">Failed</option>
          <option value="IN_PROGRESS">In progress</option>
          <option value="DRAFT">Draft / Mapping</option>
          <option value="ROLLED_BACK">Rolled back</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
            <tr>
              <th className="py-2.5 px-3 font-medium">Migration name</th>
              <th className="py-2.5 px-3 font-medium">Type</th>
              <th className="py-2.5 px-3 font-medium">Date and time</th>
              <th className="py-2.5 px-3 font-medium">Branch</th>
              <th className="py-2.5 px-3 font-medium text-right">Total</th>
              <th className="py-2.5 px-3 font-medium text-right">Successful</th>
              <th className="py-2.5 px-3 font-medium text-right">Failed</th>
              <th className="py-2.5 px-3 font-medium">Biometric sync</th>
              <th className="py-2.5 px-3 font-medium">Status</th>
              <th className="py-2.5 px-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-10 text-center text-[var(--text-muted)]">
                  No migration sessions match your filters.
                </td>
              </tr>
            ) : (
              filtered.map((s) => {
                const isStaff =
                  s.migrationType === 'STAFF' ||
                  (s.sources || []).some((src) => src.category === 'EMPLOYEES');
                const isFinance = s.migrationType === 'FINANCE';
                const sBranchId = String(s.config?.destinationBranchId || s.branchId || '');
                const branchLabel = branchNameById.get(sBranchId) || 'Default branch';
                const statusInfo = formatMigrationStatus(s);
                const syncInfo = formatBiometricSyncStatus(s.biometricSyncSummary);
                const isFinished = ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK'].includes(s.status);

                return (
                  <tr key={s._id} className="hover:bg-[var(--bg-hover)]">
                    <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">{s.name}</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                      {isFinance ? 'Payments & Invoices' : isStaff ? 'Staff & Employees' : 'Members'}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                      {new Date(s.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">{branchLabel}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-[var(--text-secondary)]">
                      {s.progress?.total || 0}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-medium">
                      {s.progress?.succeeded || 0}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-red-700 font-medium">
                      {s.progress?.failed || 0}
                    </td>
                    <td className="py-2.5 px-3">
                      {isFinance ? (
                        <span className="text-slate-400">N/A</span>
                      ) : (
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${toneClasses(
                            syncInfo.tone
                          )}`}
                        >
                          {syncInfo.label}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${toneClasses(
                          statusInfo.tone
                        )}`}
                      >
                        {statusInfo.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenSession(s, isStaff)}
                        className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                      >
                        {isFinished ? 'View report' : 'Resume'}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
