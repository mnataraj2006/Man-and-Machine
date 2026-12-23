import authService from './auth.js';
import { DEFAULT_SAAS_BRAND, getTenantBrand } from '../config/branding.js';

export const PAPER_SIZES = {
  A4: { id: 'A4', label: 'A4 Portrait', pageRule: 'A4 portrait', margin: '14mm', width: '100%', maxWidth: '720px' },
  A5: { id: 'A5', label: 'A5 Receipt', pageRule: 'A5 portrait', margin: '10mm', width: '100%', maxWidth: '520px' },
  THERMAL_80: { id: 'THERMAL_80', label: '80mm Thermal', pageRule: '80mm auto', margin: '4mm', width: '72mm', maxWidth: '72mm' },
};

const esc = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatINR = (amount, sym = '₹') => {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return `${sym}0.00`;
  return `${sym}${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatDate = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const formatDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const resolvePaper = (paperSize = 'A4') => PAPER_SIZES[paperSize] || PAPER_SIZES.A4;

const buildBaseStyles = (paperSize = 'A4') => {
  const paper = resolvePaper(paperSize);
  const isThermal = paper.id === 'THERMAL_80';
  return `
    @page { size: ${paper.pageRule}; margin: ${paper.margin}; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      font-size: ${isThermal ? '11px' : '12.5px'};
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .doc {
      width: ${paper.width};
      max-width: ${paper.maxWidth};
      margin: 0 auto;
      padding: ${isThermal ? '4px' : '20px 24px'};
    }
    .header {
      display: flex;
      flex-direction: ${isThermal ? 'column' : 'row'};
      justify-content: space-between;
      align-items: ${isThermal ? 'center' : 'flex-start'};
      text-align: ${isThermal ? 'center' : 'left'};
      gap: ${isThermal ? '6px' : '16px'};
      border-bottom: ${isThermal ? '1px dashed #111827' : '2px solid #111827'};
      padding-bottom: ${isThermal ? '8px' : '12px'};
      margin-bottom: ${isThermal ? '10px' : '16px'};
    }
    .brand {
      font-size: ${isThermal ? '15px' : '20px'};
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .brand-logo {
      max-height: ${isThermal ? '28px' : '38px'};
      max-width: 140px;
      object-fit: contain;
      display: block;
      margin-bottom: 4px;
    }
    .branch-info {
      font-size: ${isThermal ? '10px' : '11px'};
      color: #374151;
      margin-top: 3px;
    }
    .doc-kind {
      font-size: ${isThermal ? '10px' : '11px'};
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #111827;
    }
    .doc-ref {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: ${isThermal ? '11px' : '12px'};
      font-weight: 700;
      margin-top: 2px;
      word-break: break-word;
    }
    .status-badge {
      display: inline-block;
      margin-top: 5px;
      padding: 2px 8px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      border: 1px solid #111827;
      border-radius: 999px;
      color: #111827;
    }
    .meta-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: ${isThermal ? '8px' : '14px'};
    }
    .meta-table td {
      padding: ${isThermal ? '2px 0' : '3px 8px 3px 0'};
      vertical-align: top;
      font-size: ${isThermal ? '10.5px' : '12px'};
    }
    .meta-table td.label {
      color: #4b5563;
      width: ${isThermal ? '42%' : '34%'};
      white-space: nowrap;
    }
    .meta-table td.val {
      color: #111827;
      font-weight: 600;
      word-break: break-word;
      text-align: ${isThermal ? 'right' : 'left'};
    }
    .grid {
      width: 100%;
      border-collapse: collapse;
      margin: ${isThermal ? '8px 0' : '12px 0'};
    }
    .grid th, .grid td {
      border-top: 1px solid #d1d5db;
      border-bottom: 1px solid #d1d5db;
      padding: ${isThermal ? '4px 2px' : '7px 8px'};
      font-size: ${isThermal ? '10.5px' : '12px'};
      text-align: left;
      vertical-align: top;
    }
    .grid th {
      font-size: ${isThermal ? '9.5px' : '10.5px'};
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #374151;
      border-bottom: 1.5px solid #111827;
      background: #f9fafb;
    }
    .grid .right { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .totals {
      width: 100%;
      border-collapse: collapse;
      margin-top: ${isThermal ? '6px' : '12px'};
    }
    .totals td {
      padding: ${isThermal ? '3px 0' : '5px 8px'};
      font-size: ${isThermal ? '11px' : '12.5px'};
      border-bottom: 1px solid #e5e7eb;
    }
    .totals td.right { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .totals tr.grand td {
      font-weight: 800;
      font-size: ${isThermal ? '12.5px' : '13.5px'};
      border-top: 1.5px solid #111827;
      border-bottom: 1.5px solid #111827;
      background: #f9fafb;
    }
    .section-title {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #374151;
      margin: 12px 0 4px;
    }
    .footer {
      margin-top: ${isThermal ? '12px' : '24px'};
      padding-top: 10px;
      border-top: 1px dashed #6b7280;
      font-size: ${isThermal ? '9.5px' : '11px'};
      color: #4b5563;
      text-align: center;
      page-break-inside: avoid;
    }
    @media print {
      body { background: #ffffff !important; }
      .doc { padding: 0 !important; max-width: none !important; width: 100% !important; }
      tr { page-break-inside: avoid; }
    }
  `;
};

const getBrandHeaderHtml = (activeBrand) => {
  if (activeBrand?.logoUrl) {
    return `<img class="brand-logo" src="${esc(activeBrand.logoUrl)}" alt="${esc(activeBrand.appName)}" /><div class="brand">${esc(activeBrand.appName)}</div>`;
  }
  if (activeBrand?.isCustomTenant) {
    return `<div class="brand">${esc(activeBrand.appName)}</div>`;
  }
  return `<div class="brand"><span>${esc(DEFAULT_SAAS_BRAND.wordmarkLead)}</span><span style="border-bottom:2px solid #111827;padding-bottom:1px">${esc(DEFAULT_SAAS_BRAND.wordmarkAccent)}</span></div>`;
};

const buildBranchLine = (branch, showAddress = true) => {
  if (!branch) return '';
  const parts = [];
  if (branch.name) parts.push(branch.name);
  if (branch.city && !String(branch.name || '').toLowerCase().includes(String(branch.city).toLowerCase())) {
    parts.push(branch.city);
  }
  if (showAddress && branch.address) parts.push(branch.address);
  if (branch.phone) parts.push(`Ph: ${branch.phone}`);
  if (branch.email) parts.push(branch.email);
  return parts.join(' · ');
};

export const deriveReceiptStatusLabel = (status, balanceRemaining) => {
  const s = String(status || '').toUpperCase();
  if (s === 'REFUNDED') return 'REFUNDED';
  if (s === 'FAILED') return 'FAILED';
  if (s === 'REJECTED') return 'REJECTED';
  if (s === 'PENDING' || s === 'PENDING_APPROVAL') return 'PENDING VERIFICATION';
  if (Number(balanceRemaining) > 0) return 'PARTIALLY PAID';
  return 'PAID';
};

/**
 * Reusable Payment Receipt HTML template (A4 / A5 / 80mm Thermal).
 * Uses ONLY persisted transaction values; never fabricates missing fields or biometric PINs.
 */
export const buildPaymentReceiptHtml = (receipt = {}, { paperSize = 'A4' } = {}) => {
  const activeBrand = getTenantBrand(authService.getUser());
  const sym = receipt.currencySymbol || '₹';
  const branchLine = buildBranchLine(receipt.branch, receipt.showBranchAddress !== false);
  const statusLabel = deriveReceiptStatusLabel(receipt.status, receipt.balanceRemaining);
  const titleRef = receipt.receiptNumber || receipt.transactionId || 'Receipt';

  const metaRows = [
    ['Receipt No.', receipt.receiptNumber || '—'],
    ...(receipt.invoiceNumber && receipt.invoiceNumber !== 'N/A' ? [['Invoice Ref.', receipt.invoiceNumber]] : []),
    ...(receipt.transactionId && receipt.transactionId !== receipt.receiptNumber ? [['Transaction ID', receipt.transactionId]] : []),
    ['Date & Time (IST)', formatDateTime(receipt.date)],
    ['Member', [receipt.member?.name || 'Member', receipt.member?.clientId ? `(${receipt.member.clientId})` : ''].filter(Boolean).join(' ')],
    ...(receipt.member?.phone ? [['Phone', receipt.member.phone]] : []),
    ...(receipt.service ? [['Plan / Service', receipt.service]] : []),
    ...(receipt.membershipPeriod ? [['Validity', receipt.membershipPeriod]] : []),
    ['Payment Method', receipt.paymentMethod || '—'],
    ...(receipt.referenceNumber ? [['Payment Ref.', receipt.referenceNumber]] : []),
    ['Received By', receipt.receivedBy || 'System'],
  ];

  const hasSubtotal = receipt.originalAmount !== undefined && receipt.originalAmount !== null;
  const discountAmt = Number(receipt.discountAmount || 0);
  const taxAmt = Number(receipt.taxAmount || 0);
  const refundedAmt = Number(receipt.refundedAmount || 0);

  const totalRows = [
    ...(hasSubtotal ? [['Original Amount', formatINR(receipt.originalAmount, sym), false]] : []),
    ...(discountAmt > 0 ? [['Discount', `-${formatINR(discountAmt, sym)}`, false]] : []),
    ...(taxAmt > 0 ? [[`Tax / GST${receipt.taxRate ? ` (${receipt.taxRate}%)` : ''}`, formatINR(taxAmt, sym), false]] : []),
    ['Invoice / Plan Total', formatINR(receipt.invoiceTotal ?? receipt.amountPaidNow ?? 0, sym), false],
    ['Amount Paid (This Receipt)', formatINR(receipt.amountPaidNow ?? 0, sym), true],
    ...(receipt.totalPaidToDate !== undefined && receipt.totalPaidToDate !== null
      ? [['Total Paid to Date', formatINR(receipt.totalPaidToDate, sym), false]]
      : []),
    ...(refundedAmt > 0 ? [['Refunded Amount', `-${formatINR(refundedAmt, sym)}`, false]] : []),
    ['Outstanding Balance', formatINR(Math.max(0, Number(receipt.balanceRemaining ?? 0)), sym), true],
  ];

  const footerText =
    receipt.footer || `Thank you for training with ${activeBrand.appName}. Computer-generated receipt.`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Payment Receipt - ${esc(titleRef)}</title>
<style>${buildBaseStyles(paperSize)}</style>
</head>
<body>
  <main class="doc">
    <header class="header">
      <div>
        ${getBrandHeaderHtml(activeBrand)}
        ${branchLine ? `<div class="branch-info">${esc(branchLine)}</div>` : ''}
      </div>
      <div>
        <div class="doc-kind">Payment Receipt</div>
        <div class="doc-ref">${esc(titleRef)}</div>
        <div class="status-badge">${esc(statusLabel)}</div>
      </div>
    </header>

    <table class="meta-table">
      <tbody>
        ${metaRows
          .map(([label, val]) => `<tr><td class="label">${esc(label)}</td><td class="val">${esc(val)}</td></tr>`)
          .join('')}
      </tbody>
    </table>

    <table class="totals">
      <tbody>
        ${totalRows
          .map(
            ([label, val, isGrand]) =>
              `<tr class="${isGrand ? 'grand' : ''}"><td>${esc(label)}</td><td class="right">${esc(val)}</td></tr>`
          )
          .join('')}
      </tbody>
    </table>

    <footer class="footer">
      <div>${esc(footerText)}</div>
      <div style="margin-top:4px;font-size:10px;color:#6b7280;">Printed on ${esc(formatDateTime(new Date()))} IST</div>
    </footer>
  </main>
</body>
</html>`;
};

/**
 * Reusable Tax / Service Invoice HTML template (A4 / A5).
 */
export const buildInvoiceHtml = (invoice = {}, { paperSize = 'A4' } = {}) => {
  const activeBrand = getTenantBrand(authService.getUser());
  const sym = invoice.currencySymbol || '₹';
  const branchLine = buildBranchLine(invoice.branchId, true);
  const memberName = invoice.clientId?.name || invoice.clientProfileId?.name || 'Member';
  const memberContact = invoice.clientId?.phone || invoice.clientProfileId?.phone || invoice.clientId?.email || '';

  const metaRows = [
    ['Invoice Number', invoice.invoiceNumber || '—'],
    ['Invoice Date (IST)', formatDateTime(invoice.invoiceDate)],
    ...(invoice.dueDate ? [['Due Date', formatDate(invoice.dueDate)]] : []),
    ['Bill To', [memberName, memberContact ? `(${memberContact})` : ''].filter(Boolean).join(' ')],
    ...(invoice.paymentMethod ? [['Payment Method', invoice.paymentMethod]] : []),
  ];

  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const totalRows = [
    ['Subtotal', formatINR(invoice.subtotal, sym), false],
    ...(Number(invoice.joiningFee || 0) > 0 ? [['Joining Fee', formatINR(invoice.joiningFee, sym), false]] : []),
    ...(Number(invoice.additionalCharges || 0) > 0 ? [['Additional Charges', formatINR(invoice.additionalCharges, sym), false]] : []),
    ...(Number(invoice.discount || 0) > 0 ? [['Discount', `-${formatINR(invoice.discount, sym)}`, false]] : []),
    ...(Number(invoice.taxAmount || 0) > 0
      ? [[`Tax / GST (${invoice.taxRate || 0}%)`, formatINR(invoice.taxAmount, sym), false]]
      : []),
    ['Invoice Total', formatINR(invoice.totalAmount, sym), true],
    ['Paid Amount', formatINR(invoice.paidAmount, sym), false],
    ['Balance Due', formatINR(invoice.balanceAmount, sym), true],
  ];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Invoice - ${esc(invoice.invoiceNumber || 'Document')}</title>
<style>${buildBaseStyles(paperSize)}</style>
</head>
<body>
  <main class="doc">
    <header class="header">
      <div>
        ${getBrandHeaderHtml(activeBrand)}
        ${branchLine ? `<div class="branch-info">${esc(branchLine)}</div>` : ''}
      </div>
      <div>
        <div class="doc-kind">Tax / Service Invoice</div>
        <div class="doc-ref">${esc(invoice.invoiceNumber || '—')}</div>
        <div class="status-badge">${esc(invoice.status || 'PENDING')}</div>
      </div>
    </header>

    <table class="meta-table">
      <tbody>
        ${metaRows.map(([k, v]) => `<tr><td class="label">${esc(k)}</td><td class="val">${esc(v)}</td></tr>`).join('')}
      </tbody>
    </table>

    ${
      items.length > 0
        ? `<table class="grid">
      <thead><tr><th>Item / Description</th><th class="right">Qty</th><th class="right">Amount</th></tr></thead>
      <tbody>
        ${items
          .map(
            (item) =>
              `<tr><td>${esc(item.title || item.description || 'Item')}</td><td class="right">${esc(
                item.quantity || 1
              )}</td><td class="right">${esc(formatINR(item.amount, sym))}</td></tr>`
          )
          .join('')}
      </tbody>
    </table>`
        : ''
    }

    <table class="totals">
      <tbody>
        ${totalRows
          .map(([k, v, bold]) => `<tr class="${bold ? 'grand' : ''}"><td>${esc(k)}</td><td class="right">${esc(v)}</td></tr>`)
          .join('')}
      </tbody>
    </table>

    <footer class="footer">
      <div>${esc(`${activeBrand.appName} — Official System Generated Invoice`)}</div>
      <div style="margin-top:4px;font-size:10px;color:#6b7280;">Printed on ${esc(formatDateTime(new Date()))} IST</div>
    </footer>
  </main>
</body>
</html>`;
};

/**
 * Reusable Report HTML template (A4 portrait / landscape-safe tables).
 */
export const buildReportHtml = ({
  title = 'Report',
  subtitle = '',
  metaRows = [],
  columns = [],
  rows = [],
  summaryRows = [],
  footer = '',
  paperSize = 'A4',
} = {}) => {
  const activeBrand = getTenantBrand(authService.getUser());
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>${buildBaseStyles(paperSize)}</style>
</head>
<body>
  <main class="doc">
    <header class="header">
      <div>
        ${getBrandHeaderHtml(activeBrand)}
        ${subtitle ? `<div class="branch-info">${esc(subtitle)}</div>` : ''}
      </div>
      <div>
        <div class="doc-kind">${esc(title)}</div>
        <div class="branch-info">${esc(formatDateTime(new Date()))} IST</div>
      </div>
    </header>

    ${
      metaRows.length > 0
        ? `<table class="meta-table"><tbody>${metaRows
            .map(([k, v]) => `<tr><td class="label">${esc(k)}</td><td class="val">${esc(v)}</td></tr>`)
            .join('')}</tbody></table>`
        : ''
    }

    ${
      summaryRows.length > 0
        ? `<table class="totals"><tbody>${summaryRows
            .map(([k, v, bold]) => `<tr class="${bold ? 'grand' : ''}"><td>${esc(k)}</td><td class="right">${esc(v)}</td></tr>`)
            .join('')}</tbody></table>`
        : ''
    }

    ${
      columns.length > 0 && rows.length > 0
        ? `<table class="grid">
      <thead><tr>${columns.map((c) => `<th class="${c.align === 'right' ? 'right' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>
        ${rows
          .map(
            (r) =>
              `<tr>${columns
                .map((c) => `<td class="${c.align === 'right' ? 'right' : ''}">${esc(r[c.key] ?? '—')}</td>`)
                .join('')}</tr>`
          )
          .join('')}
      </tbody>
    </table>`
        : '<p style="font-size:12px;color:#6b7280;margin:16px 0;">No records available for this report.</p>'
    }

    <footer class="footer">
      <div>${esc(footer || `${activeBrand.appName} — Official System Generated Report`)}</div>
    </footer>
  </main>
</body>
</html>`;
};

// Prevent duplicate concurrent print dialogs
let isPrinting = false;

/**
 * Print an isolated HTML document using a hidden iframe.
 * Never prints the surrounding GymOS application shell and never relies on popups.
 */
export const printDocumentHtml = (html) => {
  if (!html || typeof document === 'undefined') return false;
  if (isPrinting) return false;
  isPrinting = true;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';

  const cleanup = () => {
    setTimeout(() => {
      try {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      } catch {
        // Ignore teardown race
      }
      isPrinting = false;
    }, 300);
  };

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        return;
      }
      win.onafterprint = cleanup;
      win.focus();
      win.print();
      // Fallback cleanup in case onafterprint doesn't fire (some browsers / cancelled dialogs)
      setTimeout(cleanup, 1500);
    } catch {
      cleanup();
    }
  };

  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    cleanup();
    return false;
  }
  doc.open();
  doc.write(html);
  doc.close();
  return true;
};

/**
 * Download printable HTML document directly.
 */
export const downloadDocumentHtml = (html, filename = 'document.html') => {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};
