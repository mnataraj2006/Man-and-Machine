import React, { useMemo, useState } from 'react';
import { Printer, Download, X } from 'lucide-react';
import {
  THERMAL_PAPER_SIZES,
  buildInvoiceHtml,
  buildPaymentReceiptHtml,
  downloadThermalPdf,
  printDocumentHtml,
  resolveDefaultThermalPaperSize,
} from '../../services/printService.js';

/**
 * Reusable, centralized Thermal Receipt Preview (80mm default, 58mm optional).
 * Renders the exact monochrome thermal receipt inside a scaled white-paper iframe
 * so screen preview matches physical thermal printer output across light & dark themes.
 */
export default function ThermalReceiptPreview({
  document: docData,
  kind = 'RECEIPT',
  title = '',
  settingsOverride = null,
  onClose,
  inline = false,
}) {
  const defaultSize = useMemo(() => {
    if (settingsOverride?.defaultPaperWidth) {
      const w = String(settingsOverride.defaultPaperWidth).toUpperCase();
      if (w === 'A4') return 'A4';
      return w.includes('58') ? 'THERMAL_58' : 'THERMAL_80';
    }
    const branchId = docData?.branch?._id || docData?.branchId?._id || null;
    return resolveDefaultThermalPaperSize(branchId);
  }, [settingsOverride?.defaultPaperWidth, docData?.branch?._id, docData?.branchId?._id]);

  const [paperSize, setPaperSize] = useState(defaultSize);
  const [printing, setPrinting] = useState(false);

  const html = useMemo(() => {
    if (!docData) return '';
    const opts = { paperSize, ...(settingsOverride ? { settings: settingsOverride } : {}) };
    return kind === 'INVOICE'
      ? buildInvoiceHtml(docData, opts)
      : buildPaymentReceiptHtml(docData, opts);
  }, [docData, kind, paperSize, settingsOverride]);

  if (!docData) return null;

  const is58 = paperSize === 'THERMAL_58';
  const isA4 = paperSize === 'A4';
  const previewWidthPx = isA4 ? 460 : is58 ? 228 : 318;
  const heading =
    title ||
    (kind === 'INVOICE'
      ? `Invoice Preview • ${docData.invoiceNumber || ''}`
      : `Receipt Preview • ${docData.receiptNumber || docData.transactionId || ''}`);

  const handlePrint = () => {
    if (printing) return;
    setPrinting(true);
    printDocumentHtml(html);
    setTimeout(() => setPrinting(false), 800);
  };

  const handleDownloadPdf = () => {
    downloadThermalPdf(docData, kind, {
      paperSize,
      ...(settingsOverride ? { settings: settingsOverride } : {}),
    });
  };

  const inner = (
    <div className={inline ? 'flex flex-col items-center gap-3' : 'w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl overflow-hidden shadow-2xl my-auto'}>
      {!inline && (
        <div className="px-4 py-3 bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">{heading}</h3>
            <p className="text-[11px] text-[var(--text-muted)] font-mono">
              {isA4 ? 'A4 Invoice Preview' : `${is58 ? '58mm' : '80mm'} Thermal Receipt Preview`}
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="p-1.5 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* White paper preview stage */}
      <div className={`w-full flex justify-center overflow-auto ${inline ? 'p-3 bg-[#0E0E12] rounded-lg border border-[var(--border-primary)]' : 'p-4 bg-[#0B0B0E] max-h-[65vh]'}`}>
        <div
          className="bg-white shadow-lg border border-neutral-300 shrink-0 transition-all duration-150"
          style={{ width: `${previewWidthPx}px` }}
        >
          <iframe
            title="Thermal Receipt Preview"
            srcDoc={html}
            style={{ width: '100%', height: '420px', border: '0', display: 'block', background: '#ffffff' }}
            sandbox="allow-same-origin"
          />
        </div>
      </div>

      {/* Controls */}
      <div className={`${inline ? 'w-full flex flex-wrap items-center justify-between gap-2' : 'px-4 py-3 bg-[var(--bg-secondary)] border-t border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2'}`}>
        <div className="inline-flex rounded-lg border border-[var(--border-primary)] overflow-hidden bg-[var(--bg-card)]">
          {THERMAL_PAPER_SIZES.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPaperSize(p.id)}
              className={`px-2.5 py-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
                paperSize === p.id
                  ? 'bg-[var(--accent-solid)] text-white'
                  : 'text-[var(--text-muted)] hover:text-white'
              }`}
            >
              {p.id === 'A4' ? 'A4' : p.id === 'THERMAL_58' ? '58mm' : '80mm'}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            disabled={printing}
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-solid)] hover:bg-[#E03929] text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{printing ? 'Printing…' : 'Print'}</span>
          </button>
          {!inline && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-primary)] text-xs text-[var(--text-muted)] hover:text-white cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (inline) return inner;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 overflow-y-auto">
      {inner}
    </div>
  );
}
