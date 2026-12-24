import React, { useRef, useState } from 'react';
import {
  Upload,
  FileSpreadsheet,
  X,
  Download,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

const ACCEPTED_EXTENSIONS = ['.xlsx', '.xls', '.csv'];

export default function MigrationFileDropzone({
  file = null,
  files = null,
  multiple = false,
  onFileSelect,
  onFilesSelect = null,
  onRemoveFile,
  onRemoveFileAt = null,
  onDownloadTemplate = null,
  templateLabel = 'Download Template',
  accept = '.xlsx,.xls,.csv',
  uploading = false,
  uploadProgress = 0,
  error = '',
  title = 'Upload Spreadsheet File',
  description = 'Drag and drop your Excel (.xlsx, .xls) or CSV (.csv) export here, or browse from your computer.',
  advancedOptions = null,
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [localError, setLocalError] = useState('');

  const fileList = multiple ? (Array.isArray(files) ? files : []) : (file ? [file] : []);

  const validateAndEmitMany = (pickedList) => {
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

    if (rejected.length > 0) {
      setLocalError(
        `Unsupported file format (${rejected.join(', ')}). Please select .xlsx, .xls, or .csv files.`
      );
    } else {
      setLocalError('');
    }

    if (valid.length === 0) return;
    if (multiple && onFilesSelect) {
      onFilesSelect(valid);
    } else if (onFileSelect) {
      onFileSelect(valid[0]);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    const dropped = e.dataTransfer?.files;
    if (dropped?.length) validateAndEmitMany(dropped);
  };

  const duplicateNames = multiple
    ? fileList.reduce((acc, f, idx) => {
        if (fileList.findIndex((other) => other.name === f.name && other.size === f.size) !== idx) {
          acc.add(f.name);
        }
        return acc;
      }, new Set())
    : new Set();

  const displayError = error || localError;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
          <p className="text-[13px] text-slate-600 mt-0.5">{description}</p>
        </div>
        {onDownloadTemplate && (
          <button
            type="button"
            onClick={onDownloadTemplate}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            {templateLabel}
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) validateAndEmitMany(e.target.files);
          e.target.value = '';
        }}
      />

      {fileList.length === 0 ? (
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
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors cursor-pointer ${
            dragging
              ? 'border-[#D62E1F] bg-red-50/40'
              : 'border-slate-300 bg-slate-50/60 hover:bg-slate-50 hover:border-slate-400'
          }`}
        >
          <div className="w-11 h-11 rounded-lg bg-white border border-slate-200 flex items-center justify-center mx-auto mb-3 shadow-sm">
            <Upload className="w-5 h-5 text-[var(--accent-primary)]" />
          </div>
          <div className="text-[14px] font-semibold text-slate-900">
            Drop {multiple ? 'one or more files' : 'your file'} here, or <span className="text-[var(--accent-primary)] underline">browse</span>
          </div>
          <div className="text-[12px] text-slate-500 mt-1">
            Supported formats: .xlsx, .csv (legacy .xls rejected with guidance; up to 25 MB each{multiple ? ', multiple files allowed' : ''})
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
          <div className="space-y-2">
            {fileList.map((item, idx) => (
              <div
                key={`${item.name}-${item.size}-${idx}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-4 h-4 text-[var(--accent-primary)]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-slate-900 truncate">{item.name}</div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-2">
                      <span>{formatFileSize(item.size)}</span>
                      {duplicateNames.has(item.name) && (
                        <span className="text-amber-700 font-medium">Duplicate selected</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!multiple && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => inputRef.current?.click()}
                      className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[12px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Replace
                    </button>
                  )}
                  {(multiple ? onRemoveFileAt : onRemoveFile) && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => {
                        setLocalError('');
                        if (multiple && onRemoveFileAt) onRemoveFileAt(idx);
                        else if (onRemoveFile) onRemoveFile();
                      }}
                      aria-label={`Remove ${item.name}`}
                      className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[12px] font-medium text-slate-600 hover:text-red-600 hover:border-red-200 disabled:opacity-50 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {multiple && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-[12px] text-slate-600">
                {fileList.length} file{fileList.length === 1 ? '' : 's'} queued ·{' '}
                {formatFileSize(fileList.reduce((acc, f) => acc + Number(f.size || 0), 0))} total
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
                className="min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-slate-300 bg-white text-[12px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Add more files
              </button>
            </div>
          )}

          {uploading && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[12px] text-slate-600">
                <span>Uploading and parsing {fileList.length > 1 ? `${fileList.length} files` : 'file'}...</span>
                <span>{Math.min(100, Math.max(5, Math.round(uploadProgress || 60)))}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-[var(--accent-solid)] transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(10, Math.round(uploadProgress || 60)))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {displayError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 flex items-center gap-2 text-[13px] text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{displayError}</span>
        </div>
      )}

      {advancedOptions && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setShowAdvanced((p) => !p)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <span>Advanced Options (Worksheet, Header Row, Parsing)</span>
            {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {showAdvanced && (
            <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-100">
              {advancedOptions}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
