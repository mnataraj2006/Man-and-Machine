import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { migrationService } from '../../../services/migrationService';

const fieldCache = new Map();

const CATEGORY_OPTIONS = [
  { value: 'MEMBERS', label: 'Members' },
  { value: 'ACTIVE_MEMBERS', label: 'Active Members' },
  { value: 'ALL_MEMBERS', label: 'All Members' },
  { value: 'MEMBERSHIPS', label: 'Memberships' },
  { value: 'MEMBERSHIP_PLANS', label: 'Membership Plans' },
  { value: 'EMPLOYEES', label: 'Employees' },
  { value: 'TRAINERS', label: 'Trainers' },
  { value: 'PAYMENTS', label: 'Payments' },
  { value: 'INVOICES', label: 'Invoices' },
  { value: 'REFUNDS', label: 'Refunds' },
  { value: 'FINANCIAL_COMBINED', label: 'Financial (Combined)' },
  { value: 'ATTENDANCE', label: 'Attendance' },
  { value: 'BIOMETRIC_MAPPINGS', label: 'Biometric Mappings' },
];

export default function FileMappingWorkspace({
  session,
  onAddMoreFiles,
  onRemoveSource,
  onChangeSourceCategory,
  onSaveMappingAndRestage,
  busy = false,
}) {
  const sources = session?.sources || [];
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [fieldDefs, setFieldDefs] = useState([]);
  const [loadingFields, setLoadingFields] = useState(false);
  const [draftMap, setDraftMap] = useState({});
  const [dirty, setDirty] = useState(false);
  const [fieldSearch, setFieldSearch] = useState('');

  const activeSource = useMemo(
    () => sources.find((s) => s.sourceId === selectedSourceId) || null,
    [sources, selectedSourceId]
  );

  // Sync draft mapping whenever selected file changes
  useEffect(() => {
    if (!activeSource) {
      setDraftMap({});
      setDirty(false);
      return;
    }
    const saved = (session?.columnMappings && session.columnMappings[activeSource.sourceId]) || {};
    setDraftMap({ ...saved });
    setDirty(false);
    setFieldSearch('');

    const cat = String(activeSource.category || 'MEMBERS').toUpperCase();
    if (fieldCache.has(cat)) {
      setFieldDefs(fieldCache.get(cat));
      return;
    }
    let cancelled = false;
    setLoadingFields(true);
    migrationService
      .getFieldDefinitions(cat)
      .then((res) => {
        const list = res?.fields || [];
        fieldCache.set(cat, list);
        if (!cancelled) setFieldDefs(list);
      })
      .catch(() => {
        if (!cancelled) setFieldDefs([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingFields(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSource?.sourceId, activeSource?.category, session?.columnMappings]);

  const groupedFields = useMemo(() => {
    const q = fieldSearch.trim().toLowerCase();
    const groups = {};
    for (const f of fieldDefs) {
      if (q && !String(f.label || '').toLowerCase().includes(q) && !String(f.key || '').toLowerCase().includes(q)) {
        continue;
      }
      const g = f.group || 'Other';
      if (!groups[g]) groups[g] = [];
      groups[g].push(f);
    }
    return groups;
  }, [fieldDefs, fieldSearch]);

  const compatiblePeers = useMemo(() => {
    if (!activeSource) return [];
    const key = (activeSource.headers || []).join('|').toLowerCase();
    return sources.filter(
      (s) =>
        s.sourceId !== activeSource.sourceId &&
        s.category === activeSource.category &&
        (s.headers || []).join('|').toLowerCase() === key
    );
  }, [activeSource, sources]);

  const handleFieldChange = (sourceCol, targetVal) => {
    setDraftMap((prev) => ({ ...prev, [sourceCol]: targetVal }));
    setDirty(true);
  };

  const handleSave = async (applyToCompatible = false) => {
    if (!activeSource) return;
    const targets = applyToCompatible
      ? [activeSource.sourceId, ...compatiblePeers.map((p) => p.sourceId)]
      : [activeSource.sourceId];
    const nextMappings = {};
    for (const sid of targets) {
      nextMappings[sid] = { ...draftMap };
    }
    await onSaveMappingAndRestage({ nextMappings, sourceIds: targets });
    setDirty(false);
  };

  const handleReset = () => {
    if (!activeSource) return;
    const saved = (session?.columnMappings && session.columnMappings[activeSource.sourceId]) || {};
    setDraftMap({ ...saved });
    setDirty(false);
  };

  const totalRows = sources.reduce((a, s) => a + Number(s.rowCount || 0), 0);
  const totalInvalid = sources.reduce((a, s) => a + Number(s.invalidCount || 0), 0);
  const totalDup = sources.reduce((a, s) => a + Number(s.duplicateCount || 0), 0);

  if (sources.length === 0) return null;

  return (
    <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border-secondary)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-secondary)]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">
            Uploaded Files ({sources.length})
          </span>
          <span className="text-[var(--text-muted)]">·</span>
          <span className="text-[var(--text-secondary)] tabular-nums">
            <strong className="text-[var(--text-primary)]">{totalRows.toLocaleString()}</strong> total rows
          </span>
          {totalInvalid > 0 && (
            <>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="text-red-600 dark:text-red-400 font-medium tabular-nums">
                {totalInvalid.toLocaleString()} invalid
              </span>
            </>
          )}
          {totalDup > 0 && (
            <>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="text-amber-600 dark:text-amber-400 font-medium tabular-nums">
                {totalDup.toLocaleString()} duplicate
              </span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onAddMoreFiles}
          className="min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          Add more files
        </button>
      </div>

      {/* Structured Files Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border-secondary)] bg-[var(--bg-card)] text-[10px] font-mono uppercase text-[var(--text-muted)]">
            <tr>
              <th className="py-2 px-3.5">Filename</th>
              <th className="py-2 px-3">Category</th>
              <th className="py-2 px-3 text-right">Rows</th>
              <th className="py-2 px-3 text-right">Valid</th>
              <th className="py-2 px-3 text-right">Invalid</th>
              <th className="py-2 px-3 text-right">Duplicates</th>
              <th className="py-2 px-3">Status</th>
              <th className="py-2 px-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-secondary)]">
            {sources.map((src) => {
              const isSelected = selectedSourceId === src.sourceId;
              const mappedCount = Object.values(session?.columnMappings?.[src.sourceId] || {}).filter(
                (v) => v && v !== '__IGNORE__'
              ).length;
              return (
                <tr
                  key={src.sourceId}
                  className={isSelected ? 'bg-[var(--accent-soft)]/50' : 'hover:bg-[var(--bg-hover)]'}
                >
                  <td className="py-2 px-3.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                      <span className="font-medium text-[var(--text-primary)] truncate max-w-[240px]" title={src.fileName}>
                        {src.fileName || src.sourceId}
                      </span>
                    </div>
                  </td>
                  <td className="py-2 px-3">
                    {onChangeSourceCategory && !['RUNNING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'ROLLED_BACK'].includes(session?.status) ? (
                      <select
                        value={String(src.category || 'MEMBERS').toUpperCase()}
                        disabled={busy}
                        aria-label={`Category for ${src.fileName || src.sourceId}`}
                        onChange={(e) => onChangeSourceCategory(src.sourceId, e.target.value, src.fileName)}
                        className="min-h-[26px] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[10px] font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-60"
                      >
                        {CATEGORY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[10px] font-semibold text-[var(--text-secondary)]">
                        {String(src.category || 'MEMBERS').replace(/_/g, ' ')}
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-[var(--text-primary)]">
                    {Number(src.rowCount || 0).toLocaleString()}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                    {Number(src.validCount ?? src.rowCount ?? 0).toLocaleString()}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums">
                    <span className={Number(src.invalidCount || 0) > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-[var(--text-muted)]'}>
                      {Number(src.invalidCount || 0).toLocaleString()}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums">
                    <span className={Number(src.duplicateCount || 0) > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-[var(--text-muted)]'}>
                      {Number(src.duplicateCount || 0).toLocaleString()}
                    </span>
                  </td>
                  <td className="py-2 px-3">
                    {src.validationStatus === 'DUPLICATE' ? (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                        Duplicate File
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        {mappedCount} mapped
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedSourceId(isSelected ? '' : src.sourceId)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--accent-solid)] border-[var(--accent-solid)] text-white'
                            : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <Settings2 className="w-3 h-3" />
                        {isSelected ? 'Close Mapping' : 'Map Columns'}
                      </button>
                      {session?.status !== 'RUNNING' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRemoveSource(src.sourceId, src.fileName)}
                          aria-label={`Remove ${src.fileName}`}
                          className="p-1 rounded border border-[var(--border-primary)] text-[var(--text-muted)] hover:text-red-600 hover:border-red-300 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Dedicated Per-File Column Mapping Panel */}
      {activeSource && (
        <div className="border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                Column Mapping — {activeSource.fileName}
                <span className="ml-2 text-[11px] font-normal text-[var(--text-muted)]">
                  ({String(activeSource.category || 'MEMBERS').replace(/_/g, ' ')} · {activeSource.headers?.length || 0} columns)
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Change any destination field freely. Click &ldquo;Save Mapping &amp; Revalidate&rdquo; when finished to apply safely without duplicating records.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Filter GymOS fields..."
                value={fieldSearch}
                onChange={(e) => setFieldSearch(e.target.value)}
                className="min-h-[30px] px-2.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
              />
              <button
                type="button"
                onClick={() => setSelectedSourceId('')}
                className="p-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Close mapping panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {loadingFields ? (
            <div className="py-6 text-center text-xs text-[var(--text-muted)]">Loading destination fields...</div>
          ) : (
            <div className="overflow-x-auto max-h-80 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[var(--bg-card)] border-b border-[var(--border-secondary)] text-[10px] font-mono uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2 px-3">Source Column</th>
                    <th className="py-2 px-3">Sample Values</th>
                    <th className="py-2 px-3">GymOS Destination Field</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {(activeSource.headers || []).map((col) => {
                    const currentVal = draftMap[col] ?? '__IGNORE__';
                    const samples = (activeSource.sampleRows || [])
                      .slice(0, 3)
                      .map((r) => (r && r[col] !== undefined && r[col] !== '' ? String(r[col]) : ''))
                      .filter(Boolean);
                    return (
                      <tr key={col}>
                        <td className="py-1.5 px-3 font-mono font-medium text-[var(--text-primary)] whitespace-nowrap">
                          {col}
                        </td>
                        <td className="py-1.5 px-3 text-[var(--text-muted)] max-w-[260px] truncate" title={samples.join(' | ')}>
                          {samples.slice(0, 2).join(', ') || '—'}
                        </td>
                        <td className="py-1.5 px-3">
                          <select
                            value={currentVal}
                            disabled={busy}
                            onChange={(e) => handleFieldChange(col, e.target.value)}
                            className="w-full max-w-[280px] min-h-[32px] px-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] cursor-pointer disabled:opacity-60"
                          >
                            <option value="__IGNORE__">— Ignore column —</option>
                            <option value="__STAGED_METADATA__">Preserve as Staged Metadata</option>
                            {Object.entries(groupedFields).map(([gName, fields]) => (
                              <optgroup key={gName} label={gName}>
                                {fields.map((f) => (
                                  <option key={f.key} value={f.key}>
                                    {f.label}
                                    {f.required ? ' *' : ''}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-[11px] text-[var(--text-muted)]">
              {dirty ? (
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  Unsaved mapping changes — click Save Mapping &amp; Revalidate to apply.
                </span>
              ) : (
                <span>Mapping saved for this file.</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {dirty && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleReset}
                  className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
              {compatiblePeers.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSave(true)}
                  className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
                >
                  <Copy className="w-3 h-3" />
                  Save &amp; Apply to {compatiblePeers.length} Compatible File{compatiblePeers.length === 1 ? '' : 's'}
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSave(false)}
                className="min-h-[32px] inline-flex items-center gap-1.5 px-3.5 py-1 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {busy ? 'Revalidating...' : 'Save Mapping & Revalidate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
