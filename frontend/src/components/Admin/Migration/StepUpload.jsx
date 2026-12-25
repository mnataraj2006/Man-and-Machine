import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react';
import FileMappingWorkspace from './FileMappingWorkspace.jsx';
import { formatCategoryLabel } from '../../../utils/migrationDecisions.js';

const CATEGORY_OPTIONS = [
  { value: 'AUTO', label: 'Auto-detect from headers (Recommended)' },
  { value: 'MEMBERS', label: 'Members' },
  { value: 'ACTIVE_MEMBERS', label: 'Active Members' },
  { value: 'ALL_MEMBERS', label: 'All Members' },
  { value: 'MEMBERSHIPS', label: 'Memberships' },
  { value: 'MEMBERSHIP_PLANS', label: 'Membership Plans' },
  { value: 'EMPLOYEES', label: 'Employees' },
  { value: 'TRAINERS', label: 'Trainers' },
  { value: 'PAYMENTS', label: 'Payments' },
  { value: 'ATTENDANCE', label: 'Attendance' },
  { value: 'BIOMETRIC_MAPPINGS', label: 'Biometric Mappings' },
];

const OVERRIDE_CATEGORIES = CATEGORY_OPTIONS.filter((c) => c.value !== 'AUTO');

const SOURCE_PLATFORMS = [
  { value: 'GENERIC_SPREADSHEET', label: 'Generic Excel / CSV' },
  { value: 'GYM_PRO', label: 'GymPro / Legacy Gym Software' },
  { value: 'ESSL_BIOMETRIC', label: 'eSSL / ZKTeco Export' },
  { value: 'CUSTOM', label: 'Custom / Other Platform' },
];

const ACCEPTED_EXTENSIONS = ['.xlsx', '.xls', '.csv'];

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default function StepUpload({
  session,
  branches = [],
  selectedBranchId,
  onBranchChange,
  sourcePlatform,
  onSourcePlatformChange,
  uploadFiles = [],
  onFilesChange,
  uploadCategory = 'AUTO',
  onCategoryChange,
  uploadSheetName = '',
  onSheetNameChange,
  uploadHeaderRow = '',
  onHeaderRowChange,
  uploadWarnings = [],
  onUploadAndAnalyze,
  onRemoveSource,
  onChangeSourceCategory,
  onSaveMappingAndRestage,
  onDownloadTemplate,
  onContinue,
  busy = false,
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [showAdvancedUpload, setShowAdvancedUpload] = useState(false);
  const [showAdvancedMapping, setShowAdvancedMapping] = useState(false);
  const [localError, setLocalError] = useState('');

  const sources = session?.sources || [];

  // Group uploaded files by category for clarity
  const groupedSources = useMemo(() => {
    const map = new Map();
    for (const src of sources) {
      const cat = String(src.category || 'MEMBERS').toUpperCase();
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat).push(src);
    }
    return [...map.entries()].map(([category, items]) => ({
      category,
      label: formatCategoryLabel(category),
      items,
      totalRows: items.reduce((s, x) => s + Number(x.rowCount || 0), 0),
      invalidRows: items.reduce((s, x) => s + Number(x.invalidCount || 0), 0),
    }));
  }, [sources]);

  const validateAndAddFiles = (pickedList) => {
    const incoming = Array.from(pickedList || []).filter(Boolean);
    if (incoming.length === 0) return;
    const valid = [];
    const rejected = [];
    for (const f of incoming) {
      const lower = String(f.name || '').toLowerCase();
      if (ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
        valid.push(f);
      } else {
        rejected.push(f.name);
      }
    }
    setLocalError(
      rejected.length > 0
        ? `Unsupported format: ${rejected.join(', ')}. Upload .xlsx, .xls, or .csv files.`
        : ''
    );
    if (valid.length > 0) {
      onFilesChange([...uploadFiles, ...valid]);
    }
  };

  const hasMappingWarning = sources.some((s) => Number(s.invalidCount || 0) > 0);

  return (
    <div className="space-y-5">
      {/* Compact Session Configuration Row */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
              Destination Branch
            </label>
            <select
              value={selectedBranchId}
              onChange={(e) => onBranchChange(e.target.value)}
              disabled={busy}
              className="w-full min-h-[38px] px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[13px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-solid)]"
            >
              {branches.length === 0 && <option value="">No branches available</option>}
              {branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name}{b.city ? ` — ${b.city}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
              Source System
            </label>
            <select
              value={sourcePlatform}
              onChange={(e) => onSourcePlatformChange(e.target.value)}
              disabled={busy}
              className="w-full min-h-[38px] px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[13px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-solid)]"
            >
              {SOURCE_PLATFORMS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
              File Detection Mode
            </label>
            <select
              value={uploadCategory}
              onChange={(e) => onCategoryChange(e.target.value)}
              disabled={busy}
              className="w-full min-h-[38px] px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[13px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-solid)]"
            >
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Dropzone */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Upload migration spreadsheets
            </h2>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
              Drop one or more Excel (.xlsx) or CSV (.csv) exports. Categories and column mappings are detected automatically.
            </p>
          </div>
          {onDownloadTemplate && (
            <button
              type="button"
              onClick={() => onDownloadTemplate(uploadCategory === 'AUTO' ? 'MEMBERS' : uploadCategory, 'xlsx')}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[12px] font-medium text-[var(--text-primary)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Download template
            </button>
          )}
        </div>

        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) validateAndAddFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragging(false);
            if (e.dataTransfer?.files?.length) validateAndAddFiles(e.dataTransfer.files);
          }}
          className={`rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors cursor-pointer ${
            dragging
              ? 'border-[var(--accent-solid)] bg-[var(--accent-soft)]/50'
              : 'border-[var(--border-primary)] bg-[var(--bg-secondary)] hover:border-[var(--text-muted)]'
          }`}
        >
          <Upload className="w-6 h-6 text-[var(--text-muted)] mx-auto mb-2" />
          <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
            Drop files here, or <span className="text-[var(--accent-primary)] underline">browse your computer</span>
          </div>
          <div className="text-[12px] text-[var(--text-muted)] mt-1">
            Supports .xlsx and .csv exports · Up to 25 MB each · Auto-detects Members, Memberships, Payments, Employees &amp; Attendance
          </div>
        </div>

        {/* Queued Files waiting to upload */}
        {uploadFiles.length > 0 && (
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] divide-y divide-[var(--border-secondary)]">
            {uploadFiles.map((file, idx) => (
              <div
                key={`${file.name}-${file.size}-${idx}`}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                      {file.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {formatFileSize(file.size)} · Ready to analyze
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onFilesChange(uploadFiles.filter((_, i) => i !== idx))}
                  aria-label={`Remove ${file.name}`}
                  className="p-1.5 rounded text-[var(--text-muted)] hover:text-red-600 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-card)]">
              <span className="text-[12px] text-[var(--text-secondary)]">
                {uploadFiles.length} file{uploadFiles.length === 1 ? '' : 's'} queued · Category will be auto-detected on upload
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => inputRef.current?.click()}
                  className="min-h-[34px] px-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[12px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                >
                  Add more
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onUploadAndAnalyze}
                  className="min-h-[34px] px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Uploading & detecting…' : 'Upload & Analyze Files'}
                </button>
              </div>
            </div>
          </div>
        )}

        {localError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 flex items-center gap-2 text-[12.5px] text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{localError}</span>
          </div>
        )}

        {uploadWarnings.length > 0 && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-1 text-[12px] text-amber-800">
            {uploadWarnings.map((w, i) => (
              <div key={i}>{w}</div>
            ))}
          </div>
        )}

        {/* Collapsible Advanced Parsing Options */}
        <div className="border-t border-[var(--border-secondary)] pt-3">
          <button
            type="button"
            onClick={() => setShowAdvancedUpload((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {showAdvancedUpload ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            Advanced parsing options (worksheet name, header row)
          </button>
          {showAdvancedUpload && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
              <div>
                <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">
                  Worksheet name (optional)
                </label>
                <input
                  type="text"
                  value={uploadSheetName}
                  onChange={(e) => onSheetNameChange(e.target.value)}
                  placeholder="Leave blank to auto-select"
                  className="w-full min-h-[34px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12.5px] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">
                  Header row number (optional)
                </label>
                <input
                  type="number"
                  min={1}
                  value={uploadHeaderRow}
                  onChange={(e) => onHeaderRowChange(e.target.value)}
                  placeholder="Auto-detect"
                  className="w-full min-h-[34px] px-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[12.5px] text-[var(--text-primary)]"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Uploaded Files Grouped by Detected Category */}
      {sources.length > 0 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-secondary)]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                Uploaded files by category ({sources.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAdvancedMapping((v) => !v)}
              className={`min-h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-md border text-[12px] font-medium cursor-pointer ${
                showAdvancedMapping || hasMappingWarning
                  ? 'border-[var(--accent-solid)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              {showAdvancedMapping ? 'Hide advanced column mapping' : 'Advanced column mapping'}
            </button>
          </div>

          <div className="divide-y divide-[var(--border-secondary)]">
            {groupedSources.map((group) => (
              <div key={group.category} className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {group.label}
                    </span>
                    <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                      {group.items.length} file{group.items.length === 1 ? '' : 's'} · {group.totalRows.toLocaleString()} rows
                    </span>
                    {group.invalidRows > 0 && (
                      <span className="text-[11px] font-medium text-red-600 tabular-nums">
                        · {group.invalidRows} invalid
                      </span>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12.5px]">
                    <tbody className="divide-y divide-[var(--border-secondary)]">
                      {group.items.map((src) => {
                        const mappedCount = Object.values(session?.columnMappings?.[src.sourceId] || {}).filter(
                          (v) => v && v !== '__IGNORE__'
                        ).length;
                        return (
                          <tr key={src.sourceId} className="hover:bg-[var(--bg-hover)]/60">
                            <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">
                              <div className="flex items-center gap-2 min-w-0">
                                <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                                <span className="truncate max-w-[300px]" title={src.fileName}>
                                  {src.fileName || src.sourceId}
                                </span>
                              </div>
                            </td>
                            <td className="py-2 px-3">
                              <select
                                value={String(src.category || 'MEMBERS').toUpperCase()}
                                disabled={busy}
                                aria-label={`Category for ${src.fileName}`}
                                onChange={(e) => onChangeSourceCategory(src.sourceId, e.target.value, src.fileName)}
                                className="min-h-[28px] px-2 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[11.5px] text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                              >
                                {OVERRIDE_CATEGORIES.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                              {Number(src.rowCount || 0).toLocaleString()} rows
                            </td>
                            <td className="py-2 px-3 text-right text-[11.5px] text-[var(--text-muted)] tabular-nums">
                              {mappedCount} cols mapped
                            </td>
                            <td className="py-2 pl-3 text-right">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onRemoveSource(src.sourceId, src.fileName)}
                                aria-label={`Remove ${src.fileName}`}
                                className="p-1 rounded text-[var(--text-muted)] hover:text-red-600 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>

          {showAdvancedMapping && (
            <div className="border-t border-[var(--border-primary)] p-4 bg-[var(--bg-secondary)]">
              <FileMappingWorkspace
                session={session}
                onAddMoreFiles={() => inputRef.current?.click()}
                onRemoveSource={onRemoveSource}
                onChangeSourceCategory={onChangeSourceCategory}
                onSaveMappingAndRestage={onSaveMappingAndRestage}
                busy={busy}
              />
            </div>
          )}

          <div className="px-4 py-3 border-t border-[var(--border-primary)] flex items-center justify-between gap-2 bg-[var(--bg-secondary)]">
            <span className="text-[12px] text-[var(--text-muted)]">
              Review matched records and validation decisions next.
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={onContinue}
              className="min-h-[36px] px-4 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              Continue to Match &amp; Validate →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
