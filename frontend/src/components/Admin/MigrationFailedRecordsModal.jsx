import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  RefreshCw,
  RotateCw,
  Search,
  X,
} from 'lucide-react';
import { migrationService } from '../../services/migrationService';

const TOKEN_KEY = 'mm_auth_token';

export default function MigrationFailedRecordsModal({
  open,
  sessionId,
  migrationType = 'MEMBERS',
  onClose,
  onCompleted,
}) {
  const [records, setRecords] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [limit] = useState(15);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState('success');

  const [selectedIds, setSelectedIds] = useState([]);
  const [allEligibleIds, setAllEligibleIds] = useState([]);
  const [editingRecord, setEditingRecord] = useState(null);
  const [editValues, setEditValues] = useState({});

  const loadFailed = useCallback(async () => {
    if (!open || !sessionId) return;
    setLoading(true);
    setError('');
    try {
      const res = await migrationService.listFailedRecords(sessionId, {
        page,
        limit,
        ...(appliedSearch ? { search: appliedSearch } : {}),
      });
      setRecords(res.records || []);
      setTotal(res.total || 0);
      setTotalPages(res.totalPages || 1);
      setAllEligibleIds(res.allEligibleIds || []);
    } catch (err) {
      setError(err.message || 'Failed to load failed records.');
    } finally {
      setLoading(false);
    }
  }, [open, sessionId, page, limit, appliedSearch]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setAppliedSearch(search.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    loadFailed();
  }, [loadFailed]);

  if (!open) return null;

  const isStaff = migrationType === 'STAFF';
  const eligibleOnPage = records.filter((r) => r.retryEligible).map((r) => r._id);
  const allPageSelected =
    eligibleOnPage.length > 0 && eligibleOnPage.every((id) => selectedIds.includes(id));

  const togglePageSelection = () => {
    if (allPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !eligibleOnPage.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...eligibleOnPage])));
    }
  };

  const toggleRow = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllAcrossPages = () => {
    setSelectedIds(allEligibleIds);
  };

  const handleRetrySelected = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await migrationService.retryFailedImports(sessionId, {
        recordIds: selectedIds,
      });
      const succeeded = Number(res.succeededCount ?? 0);
      setNoticeTone(succeeded > 0 ? 'success' : 'warning');
      setNotice(res.message || 'Selected records retried.');
      setSelectedIds([]);
      await loadFailed();
      if (onCompleted) await onCompleted();
    } catch (err) {
      setError(err.message || 'Failed to retry selected records.');
    } finally {
      setBusy(false);
    }
  };

  const handleRetryAllEligible = async () => {
    if (allEligibleIds.length === 0) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await migrationService.retryFailedImports(sessionId, {
        retryAllEligible: true,
      });
      const succeeded = Number(res.succeededCount ?? 0);
      setNoticeTone(succeeded > 0 ? 'success' : 'warning');
      setNotice(res.message || 'Retried all eligible failed records.');
      setSelectedIds([]);
      await loadFailed();
      if (onCompleted) await onCompleted();
    } catch (err) {
      setError(err.message || 'Failed to retry eligible records.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecoverFailedMigration = async () => {
    if (busy || total === 0) return;
    const confirmed = window.confirm(
      `Run dependency-aware recovery for all ${total} failed record(s)?\n\n` +
        'This will:\n' +
        '• Check missing parent members (including skipped shared-phone records with no existing profile)\n' +
        '• Recover verified parent identities first while preserving original Member IDs and PINs\n' +
        '• Re-run dependent memberships/payments afterward and recalculate retry eligibility\n' +
        '• Keep the biometric mutation queue paused'
    );
    if (!confirmed) return;

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await migrationService.retryFailedImports(sessionId, {
        retryAllEligible: true,
      });
      const succeeded = Number(res.succeededCount ?? 0);
      setNoticeTone(succeeded > 0 ? 'success' : 'warning');
      setNotice(res.message || 'Dependency-aware migration recovery completed.');
      setSelectedIds([]);
      await loadFailed();
      if (onCompleted) await onCompleted();
    } catch (err) {
      setError(err.message || 'Failed to run migration recovery.');
    } finally {
      setBusy(false);
    }
  };

  const handleRetrySingle = async (recordId) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await migrationService.retryFailedImports(sessionId, {
        recordIds: [recordId],
      });
      const succeeded = Number(res.succeededCount ?? 0);
      setNoticeTone(succeeded > 0 ? 'success' : 'warning');
      setNotice(res.message || 'Record retried.');
      await loadFailed();
      if (onCompleted) await onCompleted();
    } catch (err) {
      setError(err.message || 'Failed to retry record.');
    } finally {
      setBusy(false);
    }
  };

  const openEditor = (rec) => {
    const d = rec.normalizedData || {};
    setEditingRecord(rec);
    setEditValues({
      fullName: d.fullName || '',
      legacyMemberId: d.legacyMemberId || '',
      legacyEmployeeId: d.legacyEmployeeId || '',
      biometricPin: d.biometricPin || '',
      phone: d.phone || '',
      email: d.email || '',
      branchName: d.branchName || '',
      planName: d.planName || '',
      department: d.department || '',
      designation: d.designation || '',
      joiningDate: d.joiningDate ? String(d.joiningDate).slice(0, 10) : '',
      dateOfBirth: d.dateOfBirth ? String(d.dateOfBirth).slice(0, 10) : '',
      startDate: d.startDate ? String(d.startDate).slice(0, 10) : '',
      expiryDate: d.expiryDate ? String(d.expiryDate).slice(0, 10) : '',
    });
  };

  const handleSaveEdit = async (retryNow = false) => {
    if (!editingRecord) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await migrationService.updateFailedRecord(sessionId, editingRecord._id, {
        updates: editValues,
        retryNow,
      });
      setNotice(
        retryNow
          ? res.retryResult?.message || 'Record updated and retried.'
          : 'Record updated. You can now retry import.'
      );
      setEditingRecord(null);
      await loadFailed();
      if (onCompleted) await onCompleted();
    } catch (err) {
      setError(err.message || 'Failed to update record.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadFailedCsv = async () => {
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(migrationService.downloadErrorReportUrl(sessionId), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Failed to download failed records CSV.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `migration-failed-records-${sessionId}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Download failed.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-primary)] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Failed Import Records ({total})
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Inspect exact failure reasons, edit invalid fields inline, and retry only failed records without re-uploading.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Alerts */}
        {(error || notice) && (
          <div className="px-5 pt-3 space-y-2">
            {error && (
              <div className="px-3 py-2 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div
                className={`px-3 py-2 rounded-md border text-xs flex items-center gap-2 ${
                  noticeTone === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                }`}
              >
                {noticeTone === 'warning' ? (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{notice}</span>
              </div>
            )}
          </div>
        )}

        {/* Toolbar */}
        <div className="px-5 py-3 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-elevated)]">
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, PIN, phone, or reason..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)] placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[var(--accent-primary)] focus:border-[var(--accent-primary)]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {allEligibleIds.length > 0 && selectedIds.length < allEligibleIds.length && (
              <button
                type="button"
                onClick={handleSelectAllAcrossPages}
                className="px-2.5 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Select all {allEligibleIds.length} across pages
              </button>
            )}
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={handleRetrySelected}
              className="px-3 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Retry Selected ({selectedIds.length})</span>
            </button>
            <button
              type="button"
              disabled={busy || allEligibleIds.length === 0}
              onClick={handleRetryAllEligible}
              className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-50 text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry All Eligible ({allEligibleIds.length})</span>
            </button>
            <button
              type="button"
              disabled={busy || total === 0}
              onClick={handleRecoverFailedMigration}
              title="Runs full dependency-aware recovery including skipped shared-phone parents with no existing profile, even when retryEligible is 0"
              className="px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Recover Failed Migration ({total})</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadFailedCsv}
              className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Failed CSV</span>
            </button>
          </div>
        </div>

        {/* Inline Edit Drawer */}
        {editingRecord && (
          <div className="px-5 py-4 bg-amber-50/70 border-b border-amber-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Edit Row #{editingRecord.rowNumber} — {editingRecord.name}
              </div>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
              <strong>Failure reason:</strong> {editingRecord.failureReason}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">Full Name</span>
                <input
                  type="text"
                  value={editValues.fullName || ''}
                  onChange={(e) => setEditValues((v) => ({ ...v, fullName: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {isStaff ? 'Original Employee ID' : 'Original Member ID'}
                </span>
                <input
                  type="text"
                  value={isStaff ? editValues.legacyEmployeeId || '' : editValues.legacyMemberId || ''}
                  onChange={(e) =>
                    setEditValues((v) =>
                      isStaff
                        ? { ...v, legacyEmployeeId: e.target.value }
                        : { ...v, legacyMemberId: e.target.value }
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">Biometric PIN</span>
                <input
                  type="text"
                  value={editValues.biometricPin || ''}
                  onChange={(e) => setEditValues((v) => ({ ...v, biometricPin: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">Phone</span>
                <input
                  type="text"
                  value={editValues.phone || ''}
                  onChange={(e) => setEditValues((v) => ({ ...v, phone: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">Email</span>
                <input
                  type="email"
                  value={editValues.email || ''}
                  onChange={(e) => setEditValues((v) => ({ ...v, email: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">Branch</span>
                <input
                  type="text"
                  value={editValues.branchName || ''}
                  onChange={(e) => setEditValues((v) => ({ ...v, branchName: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                />
              </label>
              {isStaff ? (
                <>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--text-secondary)]">Department</span>
                    <input
                      type="text"
                      value={editValues.department || ''}
                      onChange={(e) => setEditValues((v) => ({ ...v, department: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--text-secondary)]">Designation</span>
                    <input
                      type="text"
                      value={editValues.designation || ''}
                      onChange={(e) => setEditValues((v) => ({ ...v, designation: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--text-secondary)]">Plan Name</span>
                    <input
                      type="text"
                      value={editValues.planName || ''}
                      onChange={(e) => setEditValues((v) => ({ ...v, planName: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--text-secondary)]">Joining Date</span>
                    <input
                      type="date"
                      value={editValues.joiningDate || ''}
                      onChange={(e) => setEditValues((v) => ({ ...v, joiningDate: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-md text-[var(--text-primary)]"
                    />
                  </label>
                </>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSaveEdit(false)}
                className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Save Changes
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSaveEdit(true)}
                className="px-3 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] cursor-pointer"
              >
                Save &amp; Retry Import
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)] sticky top-0">
              <tr>
                <th className="py-2.5 px-3 w-8">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={togglePageSelection}
                    aria-label="Select all on page"
                  />
                </th>
                <th className="py-2.5 px-3 font-medium">Row</th>
                <th className="py-2.5 px-3 font-medium">Name</th>
                <th className="py-2.5 px-3 font-medium">Original ID</th>
                <th className="py-2.5 px-3 font-medium">Biometric PIN</th>
                <th className="py-2.5 px-3 font-medium">Failure Reason</th>
                <th className="py-2.5 px-3 font-medium">Affected Field</th>
                <th className="py-2.5 px-3 font-medium">Suggested Resolution</th>
                <th className="py-2.5 px-3 font-medium">Retry Eligible</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-[var(--text-muted)]">
                    Loading failed records...
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-[var(--text-muted)]">
                    No failed records found.
                  </td>
                </tr>
              ) : (
                records.map((r) => (
                  <tr key={r._id} className="hover:bg-[var(--bg-elevated)] align-top">
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        disabled={!r.retryEligible}
                        checked={selectedIds.includes(r._id)}
                        onChange={() => toggleRow(r._id)}
                      />
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">#{r.rowNumber}</td>
                    <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">{r.name}</td>
                    <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">{r.originalId || '—'}</td>
                    <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">{r.biometricPin || '—'}</td>
                    <td className="py-2.5 px-3 text-red-700 max-w-xs">{r.failureReason}</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">{r.affectedField || 'record'}</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)] max-w-xs">{r.suggestedResolution}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${
                          r.retryEligible
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border-[var(--border-primary)]'
                        }`}
                      >
                        {r.retryEligible ? 'Yes' : 'No'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-medium bg-red-50 text-red-700 border border-red-200">
                        {r.executionStatus === 'FAILED' ? 'Import failed' : r.validationStatus}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openEditor(r)}
                        className="px-2 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy || !r.retryEligible}
                        onClick={() => handleRetrySingle(r._id)}
                        className="px-2 py-1 rounded bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[11px] font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCw className="w-3 h-3" />
                        <span>Retry</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3 border-t border-[var(--border-primary)] flex items-center justify-between text-xs text-[var(--text-secondary)] bg-[var(--bg-elevated)]">
          <div>
            Showing page {page} of {totalPages} ({total} failed records)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] disabled:opacity-50 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] disabled:opacity-50 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
