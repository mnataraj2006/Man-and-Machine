import authService from './auth.js';
import { DEFAULT_SAAS_BRAND, getTenantBrand } from '../config/branding.js';
import { getEffectivePrintConfigCache } from './invoicePrintService.js';
import { buildCustomInvoiceHtml } from './invoiceRenderer.js';

export const PAPER_SIZES = {
  THERMAL_80: {
    id: 'THERMAL_80',
    label: '80mm Thermal',
    pageRule: '80mm auto',
    margin: '0mm',
    width: '72mm',
    maxWidth: '72mm',
    pdfWidthPt: 226.77, // 80mm in points
    pdfCharsPerLine: 34,
    isThermal: true,
  },
  THERMAL_58: {
    id: 'THERMAL_58',
    label: '58mm Thermal',
    pageRule: '58mm auto',
    margin: '0mm',
    width: '48mm',
    maxWidth: '48mm',
    pdfWidthPt: 164.41, // 58mm in points
    pdfCharsPerLine: 24,
    isThermal: true,
  },
  A4: {
    id: 'A4',
    label: 'A4 Invoice',
    pageRule: 'A4 portrait',
    margin: '12mm',
    width: '100%',
    maxWidth: '720px',
    pdfWidthPt: 595.28,
    pdfCharsPerLine: 88,
    isThermal: false,
  },
};

export const THERMAL_PAPER_SIZES = [PAPER_SIZES.THERMAL_80, PAPER_SIZES.THERMAL_58, PAPER_SIZES.A4];

export const DEFAULT_PRINTER_SETTINGS = {
  defaultPaperWidth: '80mm',
  showLogo: true,
  showAddress: true,
  showContact: true,
  showMemberPhone: true,
  showMembershipValidity: true,
  showTaxBreakdown: true,
  showPaymentMethod: true,
  showOutstandingBalance: true,
  showPoweredBy: true,
  receiptFooter: 'Thank you for training with us!',
  termsAndConditions: '',
  copies: 1,
  branchOverrides: {},
};

const PRINTER_SETTINGS_KEY = 'gymos_thermal_printer_settings';

export const getCachedPrinterSettings = (branchId = null) => {
  try {
    const user = authService.getUser();
    const tenantKey = user?.tenantId?._id || user?.tenantId || 'default';
    const raw = localStorage.getItem(`${PRINTER_SETTINGS_KEY}:${tenantKey}`);
    const parsed = raw ? JSON.parse(raw) : {};
    const merged = { ...DEFAULT_PRINTER_SETTINGS, ...parsed };
    if (branchId && merged.branchOverrides && merged.branchOverrides[branchId]) {
      return { ...merged, ...merged.branchOverrides[branchId] };
    }
    return merged;
  } catch {
    return { ...DEFAULT_PRINTER_SETTINGS };
  }
};

export const saveCachedPrinterSettings = (settings = {}) => {
  try {
    const user = authService.getUser();
    const tenantKey = user?.tenantId?._id || user?.tenantId || 'default';
    const merged = { ...DEFAULT_PRINTER_SETTINGS, ...settings };
    localStorage.setItem(`${PRINTER_SETTINGS_KEY}:${tenantKey}`, JSON.stringify(merged));
    return merged;
  } catch {
    return { ...DEFAULT_PRINTER_SETTINGS, ...settings };
  }
};

export const paperSizeIdFromWidth = (width = '80mm') => {
  const s = String(width).toUpperCase();
  if (s === 'A4') return 'A4';
  if (s.includes('58')) return 'THERMAL_58';
  return 'THERMAL_80';
};

export const resolveDefaultThermalPaperSize = (branchId = null) => {
  const s = getCachedPrinterSettings(branchId);
  return paperSizeIdFromWidth(s.defaultPaperWidth);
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

const formatAsciiINR = (amount) => {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return 'Rs.0.00';
  return `Rs.${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

const resolvePaper = (paperSize = null, branchId = null) => {
  if (paperSize && PAPER_SIZES[paperSize]) return PAPER_SIZES[paperSize];
  const fallbackId = resolveDefaultThermalPaperSize(branchId);
  return PAPER_SIZES[fallbackId] || PAPER_SIZES.THERMAL_80;
};

const buildThermalStyles = (paper) => {
  const is58 = paper.id === 'THERMAL_58';
  const isA4 = paper.id === 'A4';
  const gymNameSize = isA4 ? '18pt' : is58 ? '13pt' : '14.5pt';
  const headingSize = isA4 ? '13pt' : is58 ? '11.5pt' : '12.5pt';
  const bodySize = isA4 ? '10.5pt' : is58 ? '9.5pt' : '10.2pt';
  const subSize = isA4 ? '9.5pt' : is58 ? '8.5pt' : '9.2pt';
  const totalSize = isA4 ? '15pt' : is58 ? '13.5pt' : '15pt';
  const pageW = isA4 ? '210mm' : is58 ? '58mm' : '80mm';
  const contentW = isA4 ? '100%' : is58 ? '48mm' : '72mm';
  const innerPad = isA4 ? '10mm 12mm' : is58 ? '1.5mm 1.5mm' : '2mm 2mm';
  return `
    @page {
      size: ${paper.pageRule};
      margin: ${paper.margin};
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: ${isA4 ? '100%' : pageW};
      background: #ffffff !important;
      color: #000000 !important;
      font-family: Arial, Helvetica, 'Liberation Sans', sans-serif;
      font-size: ${bodySize};
      font-weight: 600;
      line-height: 1.32;
      -webkit-font-smoothing: none;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .receipt {
      width: ${contentW};
      max-width: ${isA4 ? '720px' : contentW};
      margin: 0 auto;
      padding: ${innerPad};
      background: #ffffff;
      color: #000000;
    }
    .center { text-align: center; }
    .right { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .left { text-align: left; }
    .bold { font-weight: 800; }
    .logo {
      display: block;
      margin: 0 auto 4px;
      max-height: ${isA4 ? '44px' : is58 ? '32px' : '40px'};
      max-width: ${isA4 ? '160px' : is58 ? '38mm' : '52mm'};
      object-fit: contain;
      filter: grayscale(100%) contrast(220%) brightness(85%);
    }
    .gym-name {
      font-size: ${gymNameSize};
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.01em;
      line-height: 1.18;
      color: #000000;
      word-break: break-word;
    }
    .sub-line {
      font-size: ${subSize};
      font-weight: 600;
      line-height: 1.28;
      margin-top: 1px;
      color: #000000;
      word-break: break-word;
    }
    .sep {
      border: 0;
      border-top: 1.5px dashed #000000;
      margin: 6px 0;
    }
    .sep-solid {
      border: 0;
      border-top: 1.5px solid #000000;
      margin: 6px 0;
    }
    .doc-title {
      font-size: ${headingSize};
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      text-align: center;
      color: #000000;
      margin: 3px 0 1px;
    }
    .status-line {
      text-align: center;
      font-size: ${subSize};
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #000000;
      margin: 2px 0;
    }
    .cancelled-banner {
      text-align: center;
      font-weight: 800;
      font-size: ${headingSize};
      border: 2px solid #000000;
      padding: 3px 4px;
      margin: 4px 0;
      letter-spacing: 0.08em;
      color: #000000;
    }
    table.kv {
      width: 100%;
      border-collapse: collapse;
    }
    table.kv td {
      padding: 2px 0;
      vertical-align: top;
      font-size: ${bodySize};
      font-weight: 600;
      color: #000000;
    }
    table.kv td.k {
      width: ${is58 ? '42%' : '38%'};
      padding-right: 4px;
      white-space: nowrap;
      font-weight: 700;
    }
    table.kv td.v {
      width: ${is58 ? '58%' : '62%'};
      text-align: right;
      word-break: break-word;
      font-weight: 700;
    }
    table.items {
      width: 100%;
      border-collapse: collapse;
    }
    table.items th {
      font-size: ${subSize};
      font-weight: 800;
      text-transform: uppercase;
      border-bottom: 1.5px solid #000000;
      padding: 3px 0;
      text-align: left;
      color: #000000;
    }
    table.items th.right, table.items td.right {
      text-align: right;
      white-space: nowrap;
    }
    table.items td {
      padding: 3px 0;
      vertical-align: top;
      font-size: ${bodySize};
      font-weight: 700;
      color: #000000;
      word-break: break-word;
    }
    table.items td.desc {
      padding-right: 4px;
    }
    table.totals {
      width: 100%;
      border-collapse: collapse;
    }
    table.totals td {
      padding: 2px 0;
      font-size: ${bodySize};
      font-weight: 700;
      color: #000000;
      vertical-align: top;
    }
    table.totals td.amt {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      font-weight: 700;
    }
    table.totals tr.grand td {
      font-size: ${totalSize};
      font-weight: 800;
      padding: 5px 0;
      border-top: 2px solid #000000;
      border-bottom: 2px solid #000000;
      color: #000000;
    }
    .footer {
      margin-top: 7px;
      text-align: center;
      font-size: ${subSize};
      font-weight: 600;
      line-height: 1.32;
      color: #000000;
      page-break-inside: avoid;
    }
    .powered {
      margin-top: 4px;
      font-size: ${is58 ? '8pt' : '8.5pt'};
      font-weight: 700;
      letter-spacing: 0.03em;
      color: #000000;
    }
    @media print {
      @page {
        size: ${paper.pageRule};
        margin: ${paper.margin};
      }
      html, body {
        width: ${isA4 ? '100%' : contentW} !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
      }
      .receipt {
        width: 100% !important;
        max-width: none !important;
        margin: 0 !important;
        padding: ${isA4 ? '0' : '0.5mm 1mm'} !important;
      }
      tr, .header, .footer {
        page-break-inside: avoid;
      }
    }
  `;
};

const buildReportStyles = (paper) => `
  @page { size: ${paper.pageRule}; margin: ${paper.margin}; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; background: #ffffff; color: #111827;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
    font-size: 12px; line-height: 1.45;
  }
  .doc { width: 100%; max-width: 720px; margin: 0 auto; padding: 20px 24px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111827; padding-bottom: 10px; margin-bottom: 14px; }
  .brand { font-size: 18px; font-weight: 800; }
  .branch-info { font-size: 11px; color: #374151; margin-top: 2px; }
  .doc-kind { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; }
  table.meta-table, table.totals, table.grid { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  table.meta-table td { padding: 3px 8px 3px 0; font-size: 12px; }
  table.meta-table td.label { color: #4b5563; width: 34%; }
  table.grid th, table.grid td { border-top: 1px solid #d1d5db; border-bottom: 1px solid #d1d5db; padding: 6px 8px; font-size: 11.5px; text-align: left; }
  table.grid th { background: #f9fafb; border-bottom: 1.5px solid #111827; text-transform: uppercase; font-size: 10px; }
  table.grid .right, table.totals .right { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  table.totals td { padding: 4px 8px; border-bottom: 1px solid #e5e7eb; }
  table.totals tr.grand td { font-weight: 800; border-top: 1.5px solid #111827; border-bottom: 1.5px solid #111827; }
  .footer { margin-top: 18px; padding-top: 8px; border-top: 1px dashed #6b7280; font-size: 10.5px; color: #4b5563; text-align: center; }
  @media print { .doc { padding: 0 !important; } tr { page-break-inside: avoid; } }
`;

export const deriveReceiptStatusLabel = (status, balanceRemaining) => {
  const s = String(status || '').toUpperCase();
  if (s === 'CANCELLED' || s === 'VOID') return 'CANCELLED';
  if (s === 'REFUNDED') return 'REFUNDED';
  if (s === 'FAILED') return 'FAILED';
  if (s === 'REJECTED') return 'REJECTED';
  if (s === 'PENDING' || s === 'PENDING_APPROVAL') return 'PENDING VERIFICATION';
  if (Number(balanceRemaining) > 0) return 'PARTIALLY PAID';
  return 'PAID';
};

/**
 * Normalizes either a Payment Receipt or Invoice object into a single canonical
 * thermal receipt view model so HTML printing and PDF generation share one source of truth.
 */
export const normalizeThermalDocument = (input = {}, kind = 'RECEIPT', options = {}) => {
  const activeBrand = getTenantBrand(authService.getUser());
  const branchId = input.branch?._id || input.branchId?._id || (typeof input.branchId === 'string' ? input.branchId : null);
  const prefs = { ...getCachedPrinterSettings(branchId), ...(options.settings || {}) };
  const sym = input.currencySymbol || '₹';
  const branch = input.branch || (input.branchId && typeof input.branchId === 'object' ? input.branchId : null) || null;
  const gstin = input.gstNumber || input.gstin || branch?.gstin || '';

  const isInvoice = kind === 'INVOICE';
  const rawStatus = input.status || (isInvoice ? 'PENDING' : 'PAID');
  const balance = isInvoice ? Number(input.balanceAmount ?? 0) : Number(input.balanceRemaining ?? 0);
  const statusLabel = deriveReceiptStatusLabel(rawStatus, balance);

  const memberName =
    input.member?.name ||
    input.clientId?.name ||
    input.clientProfileId?.name ||
    input.userId?.name ||
    '';
  const memberId =
    input.member?.clientId ||
    input.clientProfileId?.clientId ||
    input.clientId?.clientId ||
    '';
  const memberPhone =
    input.member?.phone ||
    input.clientId?.phone ||
    input.clientProfileId?.phone ||
    input.userId?.phone ||
    '';

  const items = isInvoice
    ? (Array.isArray(input.items) ? input.items : []).map((it) => ({
        desc: it.title || it.description || 'Service',
        qty: Number(it.quantity || 1),
        amount: Number(it.amount || 0),
      }))
    : input.service
      ? [{ desc: input.service, qty: 1, amount: Number(input.originalAmount ?? input.invoiceTotal ?? input.amountPaidNow ?? 0) }]
      : [];

  const subtotal = isInvoice
    ? Number(input.subtotal ?? 0)
    : input.originalAmount !== undefined && input.originalAmount !== null
      ? Number(input.originalAmount)
      : null;
  const joiningFee = Number(input.joiningFee || 0);
  const additionalCharges = Number(input.additionalCharges || 0);
  const discount = Number(isInvoice ? (input.discount || 0) : (input.discountAmount || 0));
  const taxRate = Number(input.taxRate || 0);
  const taxAmount = Number(input.taxAmount || 0);
  const grandTotal = Number(isInvoice ? (input.totalAmount ?? 0) : (input.invoiceTotal ?? input.amountPaidNow ?? 0));
  const paidNow = Number(isInvoice ? (input.paidAmount ?? 0) : (input.amountPaidNow ?? 0));
  const refundedAmount = Number(input.refundedAmount || 0);

  const docNumber = isInvoice
    ? (input.invoiceNumber || '—')
    : (input.receiptNumber || input.transactionId || '—');

  return {
    kind,
    title:
      statusLabel === 'REFUNDED'
        ? 'REFUND RECEIPT'
        : isInvoice
          ? (taxAmount > 0 ? 'TAX INVOICE' : 'INVOICE / BILL')
          : 'PAYMENT RECEIPT',
    statusLabel,
    isCancelled: statusLabel === 'CANCELLED',
    sym,
    gymName: activeBrand?.appName || DEFAULT_SAAS_BRAND.appName,
    logoUrl: prefs.showLogo && activeBrand?.logoUrl ? activeBrand.logoUrl : '',
    branchName: branch?.name || '',
    branchAddress: prefs.showAddress ? [branch?.address, branch?.city].filter(Boolean).join(', ') : '',
    branchContact: prefs.showContact ? [branch?.phone ? `Ph: ${branch.phone}` : '', branch?.email || ''].filter(Boolean).join(' | ') : '',
    gstin,
    docNumber,
    invoiceRef: !isInvoice && input.invoiceNumber && input.invoiceNumber !== 'N/A' ? input.invoiceNumber : '',
    transactionId: !isInvoice && input.transactionId && input.transactionId !== input.receiptNumber ? input.transactionId : '',
    dateLabel: formatDateTime(isInvoice ? input.invoiceDate : input.date),
    dueDateLabel: isInvoice && input.dueDate ? formatDate(input.dueDate) : '',
    memberName,
    memberId,
    memberPhone: prefs.showMemberPhone ? memberPhone : '',
    membershipPeriod: prefs.showMembershipValidity ? (input.membershipPeriod || '') : '',
    paymentMethod: prefs.showPaymentMethod ? (input.paymentMethod || '') : '',
    referenceNumber: input.referenceNumber || '',
    receivedBy: input.receivedBy || input.createdBy?.name || '',
    items,
    subtotal,
    joiningFee,
    additionalCharges,
    discount,
    taxRate,
    taxAmount,
    showTaxBreakdown: prefs.showTaxBreakdown || taxAmount > 0, // preserve legally required tax info
    grandTotal,
    paidLabel: isInvoice ? 'Amount Paid' : 'Paid (This Receipt)',
    paidNow,
    totalPaidToDate: !isInvoice && input.totalPaidToDate !== undefined && input.totalPaidToDate !== null
      ? Number(input.totalPaidToDate)
      : null,
    refundedAmount,
    balance: Math.max(0, balance),
    showBalance: prefs.showOutstandingBalance || balance > 0,
    footer: input.footer || prefs.receiptFooter || `Thank you for training with ${activeBrand?.appName || 'us'}!`,
    terms: prefs.termsAndConditions || '',
    showPoweredBy: prefs.showPoweredBy !== false,
    copies: Math.min(5, Math.max(1, Number(prefs.copies) || 1)),
    printedAt: formatDateTime(new Date()),
  };
};

const renderThermalHtml = (model, paper) => {
  const metaRows = [
    [model.kind === 'INVOICE' ? 'Invoice No' : 'Receipt No', model.docNumber],
    ...(model.invoiceRef ? [['Invoice Ref', model.invoiceRef]] : []),
    ...(model.transactionId ? [['Txn ID', model.transactionId]] : []),
    ['Date', model.dateLabel],
    ...(model.dueDateLabel ? [['Due Date', model.dueDateLabel]] : []),
    ...(model.memberName ? [['Member', model.memberId ? `${model.memberName} (${model.memberId})` : model.memberName]] : []),
    ...(model.memberPhone ? [['Phone', model.memberPhone]] : []),
    ...(model.membershipPeriod ? [['Validity', model.membershipPeriod]] : []),
    ...(model.paymentMethod ? [['Method', model.paymentMethod]] : []),
    ...(model.referenceNumber ? [['Ref No', model.referenceNumber]] : []),
    ...(model.receivedBy ? [['Received By', model.receivedBy]] : []),
  ];

  const totalRows = [
    ...(model.subtotal !== null ? [['Subtotal', formatINR(model.subtotal, model.sym), false]] : []),
    ...(model.joiningFee > 0 ? [['Joining Fee', formatINR(model.joiningFee, model.sym), false]] : []),
    ...(model.additionalCharges > 0 ? [['Other Charges', formatINR(model.additionalCharges, model.sym), false]] : []),
    ...(model.discount > 0 ? [['Discount', `-${formatINR(model.discount, model.sym)}`, false]] : []),
    ...(model.showTaxBreakdown && model.taxAmount > 0
      ? [[`GST / Tax${model.taxRate ? ` (${model.taxRate}%)` : ''}`, formatINR(model.taxAmount, model.sym), false]]
      : []),
    ['TOTAL', formatINR(model.grandTotal, model.sym), true],
    [model.paidLabel, formatINR(model.paidNow, model.sym), false],
    ...(model.totalPaidToDate !== null && model.totalPaidToDate !== model.paidNow
      ? [['Total Paid', formatINR(model.totalPaidToDate, model.sym), false]]
      : []),
    ...(model.refundedAmount > 0 ? [['Refunded', `-${formatINR(model.refundedAmount, model.sym)}`, false]] : []),
    ...(model.showBalance ? [['Balance Due', formatINR(model.balance, model.sym), false]] : []),
  ];

  const renderSingle = () => `
  <main class="receipt">
    <div class="center header">
      ${model.logoUrl ? `<img class="logo" src="${esc(model.logoUrl)}" alt="${esc(model.gymName)}" />` : ''}
      <div class="gym-name">${esc(model.gymName)}</div>
      ${model.branchName ? `<div class="sub-line bold">${esc(model.branchName)}</div>` : ''}
      ${model.branchAddress ? `<div class="sub-line">${esc(model.branchAddress)}</div>` : ''}
      ${model.branchContact ? `<div class="sub-line">${esc(model.branchContact)}</div>` : ''}
      ${model.gstin ? `<div class="sub-line">GSTIN: ${esc(model.gstin)}</div>` : ''}
    </div>
    <hr class="sep" />
    <div class="doc-title">${esc(model.title)}</div>
    ${model.isCancelled ? `<div class="cancelled-banner">*** CANCELLED ***</div>` : `<div class="status-line">[ ${esc(model.statusLabel)} ]</div>`}
    <hr class="sep" />

    <table class="kv">
      <tbody>
        ${metaRows.map(([k, v]) => `<tr><td class="k">${esc(k)}:</td><td class="v">${esc(v)}</td></tr>`).join('')}
      </tbody>
    </table>

    ${
      model.items.length > 0
        ? `<hr class="sep" />
    <table class="items">
      <thead>
        <tr>
          <th class="left">Item</th>
          <th class="right">Qty</th>
          <th class="right">Amt</th>
        </tr>
      </thead>
      <tbody>
        ${model.items
          .map(
            (it) =>
              `<tr><td class="desc">${esc(it.desc)}</td><td class="right">${esc(it.qty)}</td><td class="right">${esc(formatINR(it.amount, model.sym))}</td></tr>`
          )
          .join('')}
      </tbody>
    </table>`
        : ''
    }

    <hr class="sep" />
    <table class="totals">
      <tbody>
        ${totalRows
          .map(([k, v, bold]) => `<tr class="${bold ? 'grand' : ''}"><td>${esc(k)}</td><td class="amt">${esc(v)}</td></tr>`)
          .join('')}
      </tbody>
    </table>
    <hr class="sep" />

    <div class="footer">
      ${model.footer ? `<div>${esc(model.footer)}</div>` : ''}
      ${model.terms ? `<div style="margin-top:2px;">${esc(model.terms)}</div>` : ''}
      <div style="margin-top:2px;">Printed: ${esc(model.printedAt)} IST</div>
      ${model.showPoweredBy ? `<div class="powered">Powered by GymOS</div>` : ''}
    </div>
  </main>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(model.title)} - ${esc(model.docNumber)}</title>
<style>${buildThermalStyles(paper)}</style>
</head>
<body>${renderSingle()}</body>
</html>`;
};

/**
 * Universal Payment Receipt HTML generator.
 * Uses the tenant's saved PrinterProfile + InvoiceTemplate when no explicit paperSize override is supplied.
 */
export const buildPaymentReceiptHtml = (receipt = {}, options = {}) => {
  if (!options.paperSize && !options.settings) {
    const cached = getEffectivePrintConfigCache();
    if (cached?.profile && cached?.template) {
      return buildCustomInvoiceHtml({
        invoice: {
          invoiceNumber: receipt.invoiceNumber || receipt.receiptNumber || '—',
          receiptNumber: receipt.receiptNumber || receipt.transactionId || '—',
          invoiceDate: receipt.date,
          status: deriveReceiptStatusLabel(receipt.status, receipt.balanceRemaining),
          currencySymbol: receipt.currencySymbol || '₹',
          branchId: receipt.branch || {},
          gstNumber: receipt.gstNumber || receipt.gstin || '',
          clientId: receipt.member || {},
          membershipPlan: receipt.service || '',
          items: receipt.service
            ? [{ title: receipt.service, quantity: 1, amount: Number(receipt.originalAmount ?? receipt.invoiceTotal ?? receipt.amountPaidNow ?? 0) }]
            : [],
          subtotal: receipt.originalAmount ?? receipt.invoiceTotal ?? receipt.amountPaidNow ?? 0,
          discount: receipt.discountAmount || 0,
          taxRate: receipt.taxRate || 0,
          taxAmount: receipt.taxAmount || 0,
          totalAmount: receipt.invoiceTotal ?? receipt.amountPaidNow ?? 0,
          paidAmount: receipt.amountPaidNow ?? 0,
          balanceAmount: receipt.balanceRemaining ?? 0,
          paymentMethod: receipt.paymentMethod || '',
          referenceNumber: receipt.referenceNumber || '',
          receivedBy: receipt.receivedBy || '',
        },
        profile: cached.profile,
        template: cached.template,
      });
    }
  }
  const paper = resolvePaper(options.paperSize, receipt.branch?._id);
  const model = normalizeThermalDocument(receipt, 'RECEIPT', options);
  return renderThermalHtml(model, paper);
};

/**
 * Universal Tax / Service Invoice HTML generator.
 * Uses the tenant's saved PrinterProfile + InvoiceTemplate when no explicit paperSize override is supplied.
 */
export const buildInvoiceHtml = (invoice = {}, options = {}) => {
  if (!options.paperSize && !options.settings) {
    const cached = getEffectivePrintConfigCache();
    if (cached?.profile && cached?.template) {
      return buildCustomInvoiceHtml({
        invoice,
        profile: cached.profile,
        template: cached.template,
      });
    }
  }
  const paper = resolvePaper(options.paperSize, invoice.branchId?._id || invoice.branchId);
  const model = normalizeThermalDocument(invoice, 'INVOICE', options);
  return renderThermalHtml(model, paper);
};

/**
 * Generates a real, standards-compliant PDF 1.4 Blob using exact thermal dimensions
 * (80mm = 226.77pt or 58mm = 164.41pt) with automatic dynamic height and zero external dependencies.
 */
export const buildThermalPdfBlob = (input = {}, kind = 'RECEIPT', options = {}) => {
  const paper = resolvePaper(options.paperSize, input.branch?._id || input.branchId?._id);
  const model = normalizeThermalDocument(input, kind, options);
  const widthPt = paper.pdfWidthPt;
  const is58 = paper.id === 'THERMAL_58';
  const chars = paper.pdfCharsPerLine;
  const marginX = is58 ? 5 : 7;
  const lineH = is58 ? 12.2 : 13.8;
  const bodySize = is58 ? 8.8 : 9.8;
  const subSize = is58 ? 8.0 : 8.8;
  const gymSize = is58 ? 11.5 : 13.5;
  const headSize = is58 ? 10.2 : 11.5;
  const totalSize = is58 ? 11.2 : 13.0;

  const sanitizePdfText = (s) =>
    String(s ?? '')
      .replace(/₹/g, 'Rs.')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  const wrapLine = (text, maxLen = chars) => {
    const clean = String(text ?? '').replace(/₹/g, 'Rs.').trim();
    if (!clean) return [''];
    if (clean.length <= maxLen) return [clean];
    const words = clean.split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      if (!cur) cur = w;
      else if (`${cur} ${w}`.length <= maxLen) cur = `${cur} ${w}`;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  };

  const centerText = (t) => {
    const s = String(t ?? '').replace(/₹/g, 'Rs.').trim();
    if (s.length >= chars) return s.slice(0, chars);
    const pad = Math.floor((chars - s.length) / 2);
    return ' '.repeat(pad) + s;
  };

  const kvLine = (k, v) => {
    const left = String(k);
    const right = String(v ?? '').replace(/₹/g, 'Rs.');
    const avail = chars - left.length - 1;
    if (avail >= right.length) {
      return `${left}${' '.repeat(chars - left.length - right.length)}${right}`;
    }
    return `${left}: ${right}`.slice(0, chars);
  };

  const dash = '-'.repeat(chars);
  const rows = []; // { text, bold, size }
  const push = (t, bold = false, size = 8.2) => {
    for (const l of wrapLine(t)) rows.push({ text: l, bold, size });
  };

  rows.push({ text: centerText(model.gymName.toUpperCase()), bold: true, size: gymSize });
  if (model.branchName) rows.push({ text: centerText(model.branchName), bold: true, size: bodySize });
  if (model.branchAddress) push(model.branchAddress, true, subSize);
  if (model.branchContact) push(model.branchContact, true, subSize);
  if (model.gstin) rows.push({ text: centerText(`GSTIN: ${model.gstin}`), bold: true, size: subSize });

  rows.push({ text: dash, bold: true, size: subSize });
  rows.push({ text: centerText(model.title), bold: true, size: headSize });
  rows.push({ text: centerText(model.isCancelled ? '*** CANCELLED ***' : `[ ${model.statusLabel} ]`), bold: true, size: subSize });
  rows.push({ text: dash, bold: true, size: subSize });

  rows.push({ text: kvLine(model.kind === 'INVOICE' ? 'Invoice No:' : 'Receipt No:', model.docNumber), bold: true, size: bodySize });
  if (model.invoiceRef) rows.push({ text: kvLine('Invoice Ref:', model.invoiceRef), bold: true, size: bodySize });
  rows.push({ text: kvLine('Date:', model.dateLabel), bold: true, size: bodySize });
  if (model.memberName) push(kvLine('Member:', model.memberId ? `${model.memberName} (${model.memberId})` : model.memberName), true, bodySize);
  if (model.memberPhone) rows.push({ text: kvLine('Phone:', model.memberPhone), bold: true, size: bodySize });
  if (model.membershipPeriod) push(kvLine('Validity:', model.membershipPeriod), true, subSize);
  if (model.paymentMethod) rows.push({ text: kvLine('Method:', model.paymentMethod), bold: true, size: bodySize });
  if (model.referenceNumber) rows.push({ text: kvLine('Ref No:', model.referenceNumber), bold: true, size: subSize });
  if (model.receivedBy) rows.push({ text: kvLine('Received By:', model.receivedBy), bold: true, size: subSize });

  if (model.items.length > 0) {
    rows.push({ text: dash, bold: true, size: subSize });
    rows.push({ text: kvLine('ITEM (QTY)', 'AMOUNT'), bold: true, size: subSize });
    for (const it of model.items) {
      push(kvLine(`${it.desc} x${it.qty}`, formatAsciiINR(it.amount)), true, bodySize);
    }
  }

  rows.push({ text: dash, bold: true, size: subSize });
  if (model.subtotal !== null) rows.push({ text: kvLine('Subtotal', formatAsciiINR(model.subtotal)), bold: true, size: bodySize });
  if (model.joiningFee > 0) rows.push({ text: kvLine('Joining Fee', formatAsciiINR(model.joiningFee)), bold: true, size: bodySize });
  if (model.additionalCharges > 0) rows.push({ text: kvLine('Other Charges', formatAsciiINR(model.additionalCharges)), bold: true, size: bodySize });
  if (model.discount > 0) rows.push({ text: kvLine('Discount', `-${formatAsciiINR(model.discount)}`), bold: true, size: bodySize });
  if (model.showTaxBreakdown && model.taxAmount > 0) {
    rows.push({ text: kvLine(`GST/Tax${model.taxRate ? ` (${model.taxRate}%)` : ''}`, formatAsciiINR(model.taxAmount)), bold: true, size: bodySize });
  }
  rows.push({ text: kvLine('TOTAL', formatAsciiINR(model.grandTotal)), bold: true, size: totalSize });
  rows.push({ text: kvLine(model.paidLabel, formatAsciiINR(model.paidNow)), bold: true, size: bodySize });
  if (model.refundedAmount > 0) rows.push({ text: kvLine('Refunded', `-${formatAsciiINR(model.refundedAmount)}`), bold: true, size: bodySize });
  if (model.showBalance) rows.push({ text: kvLine('Balance Due', formatAsciiINR(model.balance)), bold: true, size: bodySize });
  rows.push({ text: dash, bold: true, size: subSize });

  if (model.footer) {
    for (const l of wrapLine(model.footer)) rows.push({ text: centerText(l), bold: false, size: subSize });
  }
  if (model.terms) {
    for (const l of wrapLine(model.terms)) rows.push({ text: centerText(l), bold: false, size: subSize });
  }
  rows.push({ text: centerText(`Printed: ${model.printedAt} IST`), bold: false, size: subSize });
  if (model.showPoweredBy) rows.push({ text: centerText('Powered by GymOS'), bold: true, size: subSize });

  const heightPt = Math.max(180, rows.length * lineH + 28);
  let stream = '';
  let y = heightPt - 18;
  for (const r of rows) {
    const fontKey = r.bold ? '/F2' : '/F1';
    stream += `BT ${fontKey} ${r.size} Tf 1 0 0 1 ${marginX} ${y.toFixed(2)} Tm (${sanitizePdfText(r.text)}) Tj ET\n`;
    y -= lineH;
  }

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt.toFixed(2)} ${heightPt.toFixed(2)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj`,
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    `6 0 obj << /Length ${stream.length} >> stream\n${stream}endstream endobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += `${obj}\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
};

export const downloadThermalPdf = (input = {}, kind = 'RECEIPT', options = {}) => {
  const blob = buildThermalPdfBlob(input, kind, options);
  const paper = resolvePaper(options.paperSize, input.branch?._id || input.branchId?._id);
  const baseName = String(input.invoiceNumber || input.receiptNumber || input.transactionId || kind.toLowerCase()).replace(/[^A-Za-z0-9_-]/g, '_');
  const filename = options.filename || `${baseName}-${paper.id === 'THERMAL_58' ? '58mm' : '80mm'}.pdf`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { filename, widthPt: paper.pdfWidthPt };
};

/**
 * Reusable Report HTML template (A4 portrait for full-size accounting/statutory reports).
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
  const paper = PAPER_SIZES[paperSize] || PAPER_SIZES.A4;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>${buildReportStyles(paper)}</style>
</head>
<body>
  <main class="doc">
    <header class="header">
      <div>
        <div class="brand">${esc(activeBrand?.appName || DEFAULT_SAAS_BRAND.appName)}</div>
        ${subtitle ? `<div class="branch-info">${esc(subtitle)}</div>` : ''}
      </div>
      <div>
        <div class="doc-kind">${esc(title)}</div>
        <div class="branch-info">${esc(formatDateTime(new Date()))} IST</div>
      </div>
    </header>
    ${metaRows.length > 0 ? `<table class="meta-table"><tbody>${metaRows.map(([k, v]) => `<tr><td class="label">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${summaryRows.length > 0 ? `<table class="totals"><tbody>${summaryRows.map(([k, v, bold]) => `<tr class="${bold ? 'grand' : ''}"><td>${esc(k)}</td><td class="right">${esc(v)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${
      columns.length > 0 && rows.length > 0
        ? `<table class="grid"><thead><tr>${columns.map((c) => `<th class="${c.align === 'right' ? 'right' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows
            .map((r) => `<tr>${columns.map((c) => `<td class="${c.align === 'right' ? 'right' : ''}">${esc(r[c.key] ?? '—')}</td>`).join('')}</tr>`)
            .join('')}</tbody></table>`
        : '<p style="font-size:12px;color:#6b7280;margin:16px 0;">No records available for this report.</p>'
    }
    <footer class="footer">${esc(footer || `${activeBrand?.appName || 'GymOS'} — Official System Generated Report`)}</footer>
  </main>
</body>
</html>`;
};

// Prevent duplicate concurrent print dialogs
let isPrinting = false;

/**
 * Print an isolated HTML document using a hidden iframe.
 * Guarantees exactly one print invocation per operation by ignoring the
 * initial empty about:blank load event and guarding print/cleanup lifecycle.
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

  let contentWritten = false;
  let hasPrinted = false;
  let cleanedUp = false;
  let imageFallbackTimer = null;
  let cleanupFallbackTimer = null;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (imageFallbackTimer) {
      clearTimeout(imageFallbackTimer);
      imageFallbackTimer = null;
    }
    if (cleanupFallbackTimer) {
      clearTimeout(cleanupFallbackTimer);
      cleanupFallbackTimer = null;
    }
    iframe.onload = null;
    setTimeout(() => {
      try {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      } catch {
        // ignore teardown race
      }
      isPrinting = false;
    }, 300);
  };

  const triggerPrintOnce = (win) => {
    if (hasPrinted || cleanedUp) return;
    hasPrinted = true;
    if (imageFallbackTimer) {
      clearTimeout(imageFallbackTimer);
      imageFallbackTimer = null;
    }
    try {
      win.onafterprint = cleanup;
      win.focus();
      win.print();
      cleanupFallbackTimer = setTimeout(cleanup, 1500);
    } catch {
      cleanup();
    }
  };

  const handleLoadedDocument = () => {
    // Ignore initial empty about:blank load fired when the iframe is appended
    if (!contentWritten || hasPrinted || cleanedUp) return;
    const win = iframe.contentWindow;
    const doc = iframe.contentDocument || win?.document;
    if (!win || !doc || !doc.body) {
      cleanup();
      return;
    }
    const hasContent = Boolean(doc.body.textContent?.trim() || doc.images?.length);
    if (!hasContent) return;

    iframe.onload = null;

    const imgs = Array.from(doc.images || []);
    let settled = false;
    const proceed = () => {
      if (settled || hasPrinted || cleanedUp) return;
      settled = true;
      triggerPrintOnce(win);
    };

    const waitForFontsAndProceed = () => {
      if (doc.fonts && typeof doc.fonts.ready?.then === 'function') {
        doc.fonts.ready.then(proceed, proceed);
      } else {
        proceed();
      }
    };

    if (imgs.length === 0) {
      waitForFontsAndProceed();
      return;
    }

    let pending = imgs.length;
    const onLoadOrErr = () => {
      pending -= 1;
      if (pending <= 0) waitForFontsAndProceed();
    };
    imgs.forEach((img) => {
      if (img.complete) onLoadOrErr();
      else {
        img.addEventListener('load', onLoadOrErr, { once: true });
        img.addEventListener('error', onLoadOrErr, { once: true });
      }
    });
    imageFallbackTimer = setTimeout(proceed, 1200);
  };

  iframe.onload = handleLoadedDocument;
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    cleanup();
    return false;
  }

  doc.open();
  doc.write(html);
  contentWritten = true;
  doc.close();

  // Handle browsers where doc.close() completes synchronously without re-firing onload
  if (doc.readyState === 'complete' && !hasPrinted && !cleanedUp) {
    setTimeout(handleLoadedDocument, 0);
  }
  return true;
};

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
