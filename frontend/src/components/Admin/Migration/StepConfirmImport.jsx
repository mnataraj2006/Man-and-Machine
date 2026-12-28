import React from 'react';
import {
  AlertTriangle,
  Fingerprint,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { DECISIONS, formatCurrency } from '../../../utils/migrationDecisions.js';

export default function StepConfirmImport({
  session,
  reconciliationSummary,
  branches = [],
  devices = [],
  selectedBranchId,
  onBranchChange,
  selectedDeviceIds = [],
  onToggleDevice,
  syncBiometrics = true,
  onSyncBiometricsChange,
  onBack,
  onConfirmAndImport,
  busy = false,
}) {
  const preview = session?.previewSummary || {};
  const dc = reconciliationSummary?.decisionCounts || {
    createNew: preview.newMembers ?? reconciliationSummary?.newMembers ?? 0,
    updateExisting: preview.existingMembers ?? reconciliationSummary?.existingMembers ?? 0,
    keepExisting: preview.recordsToSkip ?? reconciliationSummary?.recordsToSkip ?? 0,
    skipDuplicate: preview.duplicateRecords ?? reconciliationSummary?.duplicateRows ?? 0,
    requiresReview: preview.recordsRequiringReview ?? reconciliationSummary?.needsReview ?? 0,
    invalidBlocked: preview.invalidRecords ?? reconciliationSummary?.invalidRecords ?? 0,
  };

  const fin = preview.financialTotals || {
    sourcePaymentTotal: 0,
    sourceRefundTotal: 0,
    sourceOutstandingTotal: 0,
    expectedDestinationTotal: 0,
  };

  const blockedCount = Number(dc.requiresReview || 0) + Number(dc.invalidBlocked || 0);
  const totalCount =
    Number(dc.createNew || 0) +
    Number(dc.updateExisting || 0) +
    Number(dc.keepExisting || 0) +
    Number(dc.skipDuplicate || 0) +
    blockedCount;

  const branchDevices = devices.filter(
    (d) => !selectedBranchId || String(d.branchId) === String(selectedBranchId)
  );

  const summaryItems = [
    { key: 'CREATE_NEW', label: DECISIONS.CREATE_NEW.label, count: dc.createNew || 0, dot: DECISIONS.CREATE_NEW.dotClass },
    { key: 'UPDATE_EXISTING', label: DECISIONS.UPDATE_EXISTING.label, count: dc.updateExisting || 0, dot: DECISIONS.UPDATE_EXISTING.dotClass },
    { key: 'KEEP_EXISTING', label: DECISIONS.KEEP_EXISTING.label, count: dc.keepExisting || 0, dot: DECISIONS.KEEP_EXISTING.dotClass },
    { key: 'SKIP_DUPLICATE', label: DECISIONS.SKIP_DUPLICATE.label, count: dc.skipDuplicate || 0, dot: DECISIONS.SKIP_DUPLICATE.dotClass },
    { key: 'INVALID_BLOCKED', label: 'Blocked or requiring review', count: blockedCount, dot: DECISIONS.INVALID_BLOCKED.dotClass },
  ];

  return (
    <div className="space-y-5">
      {/* Execution Summary */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)]" />
            <h2 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
              Pre-import execution summary
            </h2>
          </div>
          <span className="text-[12px] text-[var(--text-muted)] tabular-nums">
            {totalCount.toLocaleString()} total staged record(s)
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-secondary)]">
          {summaryItems.map((item) => (
            <div key={item.key} className="p-4">
              <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
                <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />
                <span className="truncate">{item.label}</span>
              </div>
              <div className="text-[22px] font-semibold tabular-nums text-[var(--text-primary)] mt-1">
                {Number(item.count).toLocaleString()}
              </div>
            </div>
          ))}
        </div>

        {/* Financial Totals */}
        <div className="px-5 py-3.5 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)]/60">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-2.5">
            Financial totals (from staged records)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-[13px]">
            <div>
              <div className="text-[11.5px] text-[var(--text-muted)]">Source payments</div>
              <div className="text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                {formatCurrency(fin.sourcePaymentTotal)}
              </div>
            </div>
            <div>
              <div className="text-[11.5px] text-[var(--text-muted)]">Refunds</div>
              <div className="text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                {formatCurrency(fin.sourceRefundTotal)}
              </div>
            </div>
            <div>
              <div className="text-[11.5px] text-[var(--text-muted)]">Outstanding balance</div>
              <div className="text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                {formatCurrency(fin.sourceOutstandingTotal)}
              </div>
            </div>
            <div>
              <div className="text-[11.5px] text-[var(--text-muted)]">Expected net total</div>
              <div className="text-[16px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatCurrency(fin.expectedDestinationTotal)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Warning if any records remain blocked */}
      {blockedCount > 0 && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 flex items-start gap-2.5 text-[12.5px] text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>{blockedCount.toLocaleString()} record(s) are blocked or still require review.</strong>{' '}
            Go back to Review Issues to resolve or skip them before executing a clean import. Original IDs, existing fingerprints, and financial records will be preserved strictly.
          </div>
        </div>
      )}

      {/* Destination Branch (Database-only import; biometric sync runs in Command Center) */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
              Destination branch
            </h3>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
            Database import only
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <div>
            <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
              Target branch
            </label>
            <select
              value={selectedBranchId}
              onChange={(e) => onBranchChange(e.target.value)}
              disabled={busy}
              className="w-full min-h-[38px] px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[13px] text-[var(--text-primary)]"
            >
              {branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name}{b.city ? ` — ${b.city}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)]/60 p-3 flex items-start gap-2.5 text-[12px] text-[var(--text-secondary)]">
            <Fingerprint className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">
                Biometric device sync runs separately in Command Center
              </div>
              <p className="text-[var(--text-muted)] leading-relaxed">
                Original Member IDs and Biometric PINs are preserved and mapped in the database during this import. No commands are sent to physical terminals here. After import completes, open{' '}
                <strong className="text-[var(--text-primary)]">Biometric Devices → Command Center → Preview Full Sync</strong>{' '}
                to verify device capacity, review the 90-day retention plan, run a pilot batch, and sync safely.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          className="min-h-[38px] px-4 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
        >
          ← Back to Review Issues
        </button>
        <button
          type="button"
          onClick={onConfirmAndImport}
          disabled={busy || !selectedBranchId}
          className="min-h-[40px] inline-flex items-center gap-2 px-5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13.5px] font-semibold cursor-pointer disabled:opacity-50"
        >
          <Play className="w-4 h-4" />
          {busy ? 'Starting import…' : 'Confirm & Start Import'}
        </button>
      </div>
    </div>
  );
}
