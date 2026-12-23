import authService from './auth.js';
import { getTenantBrand, DEFAULT_SAAS_BRAND } from '../config/branding.js';

export const MM_TO_PT = 72 / 25.4; // 2.8346456693

export const PAPER_FORMAT_PRESETS = {
  A4: { format: 'A4', label: 'A4 (210 × 297 mm)', widthMm: 210, heightMm: 297, heightMode: 'FIXED' },
  A5: { format: 'A5', label: 'A5 (148 × 210 mm)', widthMm: 148, heightMm: 210, heightMode: 'FIXED' },
  A6: { format: 'A6', label: 'A6 (105 × 148 mm)', widthMm: 105, heightMm: 148, heightMode: 'FIXED' },
  LETTER: { format: 'LETTER', label: 'Letter (215.9 × 279.4 mm)', widthMm: 215.9, heightMm: 279.4, heightMode: 'FIXED' },
  LEGAL: { format: 'LEGAL', label: 'Legal (215.9 × 355.6 mm)', widthMm: 215.9, heightMm: 355.6, heightMode: 'FIXED' },
  THERMAL_80: { format: 'THERMAL_80', label: 'Thermal 80 mm (Auto)', widthMm: 80, heightMm: 0, heightMode: 'AUTO' },
  THERMAL_58: { format: 'THERMAL_58', label: 'Thermal 58 mm (Auto)', widthMm: 58, heightMm: 0, heightMode: 'AUTO' },
  CUSTOM: { format: 'CUSTOM', label: 'Custom Membership (150 × 180 mm)', widthMm: 150, heightMm: 180, heightMode: 'FIXED' },
};

export const FONT_OPTIONS = ['Arial', 'Inter', 'Roboto', 'Helvetica', 'Times New Roman'];

export const convertMmToUnit = (mm, unit = 'mm') => {
  const n = Number(mm) || 0;
  if (unit === 'cm') return Number((n / 10).toFixed(2));
  if (unit === 'in') return Number((n / 25.4).toFixed(3));
  return Number(n.toFixed(1));
};

export const convertUnitToMm = (val, unit = 'mm') => {
  const n = Number(val) || 0;
  if (unit === 'cm') return Number((n * 10).toFixed(2));
  if (unit === 'in') return Number((n * 25.4).toFixed(2));
  return Number(n.toFixed(2));
};

export const getEffectiveDimensions = (paper = {}) => {
  const rawW = Math.max(40, Math.min(500, Number(paper.widthMm) || 150));
  const rawH = paper.heightMode === 'AUTO' ? 0 : Math.max(40, Math.min(1000, Number(paper.heightMm) || 180));
  if (paper.orientation === 'LANDSCAPE' && rawH > 0) {
    return { widthMm: rawH, heightMm: rawW, heightMode: paper.heightMode || 'FIXED' };
  }
  return { widthMm: rawW, heightMm: rawH, heightMode: paper.heightMode || 'FIXED' };
};

export const computePrintableArea = (profile = {}) => {
  const dim = getEffectiveDimensions(profile.paper);
  const m = profile.margins || { topMm: 8, bottomMm: 8, leftMm: 8, rightMm: 8 };
  const printableWidthMm = Math.max(0, Number((dim.widthMm - Number(m.leftMm || 0) - Number(m.rightMm || 0)).toFixed(2)));
  const printableHeightMm = dim.heightMode === 'AUTO'
    ? null
    : Math.max(0, Number((dim.heightMm - Number(m.topMm || 0) - Number(m.bottomMm || 0)).toFixed(2)));
  return { ...dim, printableWidthMm, printableHeightMm };
};

const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const fmtINR = (val, sym = '₹') => {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return `${sym}0.00`;
  return `${sym}${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const fmtDate = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
};

export const SAMPLE_INVOICE_DATA = {
  invoiceNumber: 'INV-000123',
  receiptNumber: 'RCP-000123',
  invoiceDate: new Date().toISOString(),
  status: 'PAID',
  currencySymbol: '₹',
  branchId: {
    name: 'Main Branch',
    city: 'Chennai',
    address: '42 Mount Road, T. Nagar',
    phone: '9876543210',
    email: 'billing@gymos.example',
  },
  gstNumber: '33ABCDE1234F1Z5',
  clientId: {
    name: 'Arun Kumar (அருண்)',
    clientId: '1042',
    phone: '9876500001',
  },
  membershipPlan: 'Strength & Cardio — 3 Months',
  startDate: '2026-12-01',
  expiryDate: '2027-02-28',
  items: [
    { title: 'Strength & Cardio — 3 Months', quantity: 1, unitPrice: 3000, amount: 3000 },
    { title: 'Locker Facility', quantity: 1, unitPrice: 300, amount: 300 },
  ],
  subtotal: 3300,
  discount: 300,
  taxRate: 18,
  taxAmount: 540,
  totalAmount: 3540,
  paidAmount: 2540,
  balanceAmount: 1000,
  paymentMethod: 'UPI',
  referenceNumber: 'UPI987654321',
  receivedBy: 'Front Desk',
};

/**
 * Single canonical HTML invoice renderer shared by Live Preview, Browser Print,
 * and Calibration Test Print. Uses exact physical mm & pt units (no shrink-to-fit zoom).
 */
export const buildCustomInvoiceHtml = ({
  invoice = SAMPLE_INVOICE_DATA,
  profile,
  template,
  showGuides = false,
  isTestPrint = false,
} = {}) => {
  const brand = getTenantBrand(authService.getUser());
  const p = profile || {};
  const t = template || {};
  const area = computePrintableArea(p);
  const m = p.margins || { topMm: 8, bottomMm: 8, leftMm: 8, rightMm: 8 };
  const off = p.offsets || { horizontalMm: 0, verticalMm: 0 };
  const ty = p.typography || {};
  const st = t.style || { logoWidthMm: 32, borderThicknessPx: 1, cellPaddingMm: 2, sectionGapMm: 3, dividerStyle: 'solid' };
  const c = t.content || {};
  const cols = t.tableColumns || { description: true, quantity: true, unitPrice: false, amount: true };
  const sections = Array.isArray(t.sections) && t.sections.length > 0 ? t.sections : [];
  const sym = invoice.currencySymbol || '₹';
  const branch = invoice.branchId || invoice.branch || {};
  const member = invoice.clientId || invoice.member || {};
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const isPreprinted = Boolean(t.preprinted?.enabled);
  const fontFamily = ty.fontFamily || 'Arial';
  const textColor = ty.textColor || '#000000';
  const dividerCss =
    st.dividerStyle === 'none'
      ? 'border-top: none;'
      : `border-top: ${Math.max(1, Number(st.borderThicknessPx) || 1)}px ${st.dividerStyle === 'dashed' ? 'dashed' : 'solid'} ${textColor};`;

  const pageSizeCss =
    area.heightMode === 'AUTO'
      ? `${area.widthMm}mm auto`
      : `${area.widthMm}mm ${area.heightMm}mm`;

  const renderSection = (sec) => {
    if (sec.visible === false) return '';
    const sStyle = `text-align:${sec.align || 'left'};margin-top:${sec.spacingTopMm || 0}mm;margin-bottom:${sec.spacingBottomMm || 0}mm;`;
    switch (sec.type) {
      case 'GYM_HEADER':
        if (isPreprinted && t.preprinted?.hideHeaderText) return '';
        return `<div class="sec-block" style="${sStyle}">
          ${c.showLogo !== false && brand?.logoUrl ? `<img class="logo" src="${esc(brand.logoUrl)}" alt="${esc(brand.appName)}" style="width:${st.logoWidthMm || 32}mm;display:inline-block;" />` : ''}
          ${c.showGymName !== false ? `<div style="font-size:${ty.gymNamePt || 20}pt;font-weight:800;line-height:1.15;">${esc(brand?.appName || DEFAULT_SAAS_BRAND.appName)}</div>` : ''}
          ${c.showBranchName !== false && branch.name ? `<div style="font-size:${ty.infoPt || 12}pt;font-weight:700;">${esc(branch.name)}</div>` : ''}
          ${c.showAddress !== false && branch.address ? `<div style="font-size:${ty.footerPt || 10}pt;">${esc([branch.address, branch.city].filter(Boolean).join(', '))}</div>` : ''}
          ${(c.showPhone !== false && branch.phone) || (c.showEmail !== false && branch.email)
            ? `<div style="font-size:${ty.footerPt || 10}pt;">${esc([c.showPhone !== false && branch.phone ? `Ph: ${branch.phone}` : '', c.showEmail !== false ? branch.email : ''].filter(Boolean).join(' · '))}</div>` : ''}
          ${c.showGstin !== false && (invoice.gstNumber || invoice.gstin) ? `<div style="font-size:${ty.footerPt || 10}pt;">GSTIN: ${esc(invoice.gstNumber || invoice.gstin)}</div>` : ''}
        </div>`;
      case 'DIVIDER':
        return `<hr style="border:0;${dividerCss}margin:${sec.spacingTopMm || 1}mm 0 ${sec.spacingBottomMm || 1}mm;" />`;
      case 'INVOICE_META':
        return `<div class="sec-block" style="${sStyle}">
          <div style="font-size:${ty.invoiceTitlePt || 18}pt;font-weight:800;letter-spacing:0.02em;margin-bottom:1.5mm;">
            ${Number(invoice.taxAmount || 0) > 0 ? 'TAX INVOICE' : 'INVOICE'}
          </div>
          <table class="kv">
            ${c.showInvoiceNumber !== false ? `<tr><td class="k">Invoice No:</td><td class="v">${esc(invoice.invoiceNumber || '—')}</td></tr>` : ''}
            ${c.showInvoiceDate !== false ? `<tr><td class="k">Date:</td><td class="v">${esc(fmtDate(invoice.invoiceDate || invoice.date))}</td></tr>` : ''}
            ${c.showInvoiceStatus !== false ? `<tr><td class="k">Status:</td><td class="v" style="font-size:${ty.statusPt || 12}pt;font-weight:800;">${esc(String(invoice.status || 'PAID').replace(/_/g, ' '))}</td></tr>` : ''}
          </table>
        </div>`;
      case 'MEMBER_INFO':
        return `<div class="sec-block" style="${sStyle}">
          <div style="font-size:${ty.memberNamePt || 13}pt;font-weight:700;">${esc(member.name || 'Member')}</div>
          ${c.showMemberId !== false && member.clientId ? `<div style="font-size:${ty.infoPt || 12}pt;">Member ID: <strong>${esc(member.clientId)}</strong></div>` : ''}
          ${c.showMemberPhone !== false && member.phone ? `<div style="font-size:${ty.infoPt || 12}pt;">Phone: ${esc(member.phone)}</div>` : ''}
        </div>`;
      case 'MEMBERSHIP_INFO':
        if (!invoice.membershipPlan && !invoice.startDate && !invoice.expiryDate) return '';
        return `<div class="sec-block" style="${sStyle};font-size:${ty.infoPt || 12}pt;">
          ${invoice.membershipPlan ? `<div><strong>Plan:</strong> ${esc(invoice.membershipPlan)}</div>` : ''}
          ${c.showMembershipDates !== false && (invoice.startDate || invoice.expiryDate)
            ? `<div><strong>Validity:</strong> ${esc(fmtDate(invoice.startDate))} – ${esc(fmtDate(invoice.expiryDate))}</div>` : ''}
        </div>`;
      case 'LINE_ITEMS':
        if (items.length === 0) return '';
        return `<div class="sec-block" style="${sStyle}">
          <table class="items">
            <thead>
              <tr>
                ${cols.description !== false ? '<th class="l">Description</th>' : ''}
                ${cols.quantity !== false ? '<th class="r">Qty</th>' : ''}
                ${cols.unitPrice ? '<th class="r">Rate</th>' : ''}
                ${cols.amount !== false ? '<th class="r">Amount</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${items.map((it) => `<tr>
                ${cols.description !== false ? `<td class="l">${esc(it.title || it.description || 'Item')}</td>` : ''}
                ${cols.quantity !== false ? `<td class="r">${esc(it.quantity || 1)}</td>` : ''}
                ${cols.unitPrice ? `<td class="r">${esc(fmtINR(it.unitPrice ?? it.amount, sym))}</td>` : ''}
                ${cols.amount !== false ? `<td class="r">${esc(fmtINR(it.amount, sym))}</td>` : ''}
              </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
      case 'TOTALS':
        return `<div class="sec-block" style="${sStyle}">
          <table class="totals">
            ${invoice.subtotal !== undefined ? `<tr><td class="k">Subtotal</td><td class="v">${esc(fmtINR(invoice.subtotal, sym))}</td></tr>` : ''}
            ${Number(invoice.discount || 0) > 0 ? `<tr><td class="k">Discount</td><td class="v">-${esc(fmtINR(invoice.discount, sym))}</td></tr>` : ''}
            ${(c.showTaxBreakdown !== false || Number(invoice.taxAmount || 0) > 0) && Number(invoice.taxAmount || 0) > 0
              ? `<tr><td class="k">Tax / GST${invoice.taxRate ? ` (${invoice.taxRate}%)` : ''}</td><td class="v">${esc(fmtINR(invoice.taxAmount, sym))}</td></tr>` : ''}
            <tr class="grand"><td class="k">TOTAL</td><td class="v" style="font-size:${ty.totalPt || 20}pt;">${esc(fmtINR(invoice.totalAmount, sym))}</td></tr>
            <tr><td class="k">Amount Paid</td><td class="v">${esc(fmtINR(invoice.paidAmount, sym))}</td></tr>
            ${(c.showOutstandingBalance !== false || Number(invoice.balanceAmount || 0) > 0)
              ? `<tr><td class="k">Balance Due</td><td class="v">${esc(fmtINR(Math.max(0, Number(invoice.balanceAmount || 0)), sym))}</td></tr>` : ''}
          </table>
        </div>`;
      case 'PAYMENT_INFO':
        return `<div class="sec-block" style="${sStyle};font-size:${ty.infoPt || 12}pt;">
          ${c.showPaymentMethod !== false && invoice.paymentMethod ? `<div><strong>Payment Method:</strong> ${esc(invoice.paymentMethod)}</div>` : ''}
          ${c.showReferenceNumber !== false && invoice.referenceNumber ? `<div><strong>Ref:</strong> ${esc(invoice.referenceNumber)}</div>` : ''}
          ${c.showReceivedBy !== false && invoice.receivedBy ? `<div><strong>Received By:</strong> ${esc(invoice.receivedBy)}</div>` : ''}
        </div>`;
      case 'NOTES':
        if (!c.notes) return '';
        return `<div class="sec-block" style="${sStyle};font-size:${ty.footerPt || 10}pt;">${esc(c.notes)}</div>`;
      case 'SIGNATURE':
        if (!c.showSignature && !sec.visible) return '';
        return `<div class="sec-block" style="${sStyle};padding-top:8mm;">
          <div style="display:inline-block;border-top:1px solid ${textColor};padding-top:1mm;font-size:${ty.footerPt || 10}pt;min-width:35mm;text-align:center;">
            Authorized Signature
          </div>
        </div>`;
      case 'CUSTOM_TEXT':
        return `<div class="sec-block" style="${sStyle};font-size:${ty.infoPt || 12}pt;">${esc(sec.customText || '')}</div>`;
      case 'FOOTER':
        return `<div class="sec-block" style="${sStyle};font-size:${ty.footerPt || 10}pt;">
          ${c.thankYouMessage ? `<div style="font-weight:700;">${esc(c.thankYouMessage)}</div>` : ''}
          ${c.termsAndConditions ? `<div style="margin-top:1mm;">${esc(c.termsAndConditions)}</div>` : ''}
          ${c.showPoweredBy !== false ? `<div style="margin-top:1.5mm;font-size:${Math.max(7, (ty.footerPt || 10) - 1)}pt;">Powered by GymOS</div>` : ''}
        </div>`;
      default:
        return '';
    }
  };

  const calibrationHtml = isTestPrint
    ? `<div style="border:1.5px dashed #000;padding:3mm;margin-bottom:3mm;font-size:9pt;">
        <div style="font-weight:800;">TEST PRINT / CALIBRATION — ${esc(p.name || 'Profile')}</div>
        <div>Paper: ${area.widthMm} × ${area.heightMode === 'AUTO' ? 'AUTO' : area.heightMm} mm · Margins: ${m.topMm}/${m.rightMm}/${m.bottomMm}/${m.leftMm} mm · Printable: ${area.printableWidthMm} × ${area.printableHeightMm ?? 'AUTO'} mm · Scale: ${p.printScale || 100}%</div>
        ${area.printableWidthMm >= 52 ? `<div style="width:50mm;height:50mm;border:1.5px solid #000;margin:3mm auto;display:flex;align-items:center;justify-content:center;font-weight:700;">50 × 50 mm</div>` : ''}
      </div>`
    : '';

  const guideBgCss =
    showGuides && isPreprinted && t.preprinted?.guideImageDataUrl
      ? `background-image:url('${t.preprinted.guideImageDataUrl}');background-size:100% 100%;background-repeat:no-repeat;`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Invoice - ${esc(invoice.invoiceNumber || 'Document')}</title>
<style>
  @page {
    size: ${pageSizeCss};
    margin: ${m.topMm}mm ${m.rightMm}mm ${m.bottomMm}mm ${m.leftMm}mm;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: ${textColor};
    font-family: '${esc(fontFamily)}', Arial, Helvetica, sans-serif;
    font-size: ${ty.baseFontSizePt || 12}pt;
    line-height: ${ty.lineHeight || 1.38};
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .page {
    width: ${area.widthMm}mm;
    ${area.heightMode === 'FIXED' ? `min-height:${area.heightMm}mm;` : ''}
    padding: ${m.topMm}mm ${m.rightMm}mm ${m.bottomMm}mm ${m.leftMm}mm;
    position: relative;
    background: #ffffff;
    ${guideBgCss}
  }
  .invoice-print-root {
    width: 100%;
    max-width: none;
    min-width: 0;
    margin: 0;
    padding: 0;
    transform: translate(${off.horizontalMm || 0}mm, ${off.verticalMm || 0}mm);
    ${showGuides ? 'outline: 1px dashed #2563eb; outline-offset: 0;' : ''}
  }
  .logo { object-fit: contain; height: auto; filter: grayscale(100%) contrast(180%); }
  table.kv, table.items, table.totals { width: 100%; border-collapse: collapse; }
  table.kv td { padding: 0.7mm 0; font-size: ${ty.infoPt || 12}pt; vertical-align: top; }
  table.kv td.k { font-weight: 700; width: 38%; }
  table.kv td.v { text-align: right; word-break: break-word; }
  table.items th {
    font-size: ${ty.tableHeaderPt || 11}pt; font-weight: 800; text-transform: uppercase;
    padding: ${st.cellPaddingMm || 2}mm 1mm;
    border-top: ${st.borderThicknessPx || 1}px solid ${textColor};
    border-bottom: ${st.borderThicknessPx || 1}px solid ${textColor};
  }
  table.items td {
    font-size: ${ty.tableBodyPt || 12}pt;
    padding: ${st.cellPaddingMm || 2}mm 1mm;
    border-bottom: 1px dashed ${textColor};
    vertical-align: top;
    word-break: break-word;
  }
  table.items .l { text-align: left; }
  table.items .r { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  table.totals td { padding: 0.9mm 0; font-size: ${ty.infoPt || 12}pt; }
  table.totals td.k { font-weight: 700; }
  table.totals td.v { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; font-weight: 700; }
  table.totals tr.grand td {
    border-top: 2px solid ${textColor};
    border-bottom: 2px solid ${textColor};
    padding: 2mm 0;
    font-weight: 800;
  }
  .sec-block { page-break-inside: avoid; }
  @media print {
    .page {
      width: 100% !important;
      min-height: 0 !important;
      padding: 0 !important;
      background-image: none !important;
    }
    .invoice-print-root {
      outline: none !important;
      zoom: 1 !important;
    }
    .no-print { display: none !important; }
  }
</style>
</head>
<body>
  <div class="page">
    <div class="invoice-print-root">
      ${calibrationHtml}
      ${sections.map(renderSection).join('\n')}
    </div>
  </div>
</body>
</html>`;
};

/**
 * Generates a PDF 1.4 Blob using EXACT physical paper dimensions in PDF points
 * (e.g., 150×180 mm = 425.20 × 510.24 pt), honoring margins, typography, and content.
 */
export const buildCustomInvoicePdfBlob = ({ invoice = SAMPLE_INVOICE_DATA, profile, template } = {}) => {
  const area = computePrintableArea(profile);
  const m = profile?.margins || { topMm: 8, bottomMm: 8, leftMm: 8, rightMm: 8 };
  const ty = profile?.typography || {};
  const brand = getTenantBrand(authService.getUser());
  const branch = invoice.branchId || invoice.branch || {};
  const member = invoice.clientId || invoice.member || {};
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const basePt = Math.max(7, Number(ty.baseFontSizePt) || 12);

  const widthPt = Number((area.widthMm * MM_TO_PT).toFixed(2));
  const leftPt = Number((Number(m.leftMm || 0) * MM_TO_PT).toFixed(2));
  const rightPt = Number((Number(m.rightMm || 0) * MM_TO_PT).toFixed(2));
  const topPt = Number((Number(m.topMm || 0) * MM_TO_PT).toFixed(2));
  const bottomPt = Number((Number(m.bottomMm || 0) * MM_TO_PT).toFixed(2));
  const lineH = Number((basePt * (Number(ty.lineHeight) || 1.38)).toFixed(2));

  const escPdf = (s) =>
    String(s ?? '')
      .replace(/₹/g, 'Rs.')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  const fmtAscii = (v) => `Rs.${Number(v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const lines = [];
  lines.push({ t: brand?.appName || DEFAULT_SAAS_BRAND.appName, b: true, s: Number(ty.gymNamePt || 20) });
  if (branch.name) lines.push({ t: branch.name, b: true, s: basePt });
  if (branch.address) lines.push({ t: `${branch.address}${branch.city ? `, ${branch.city}` : ''}`, b: false, s: Number(ty.footerPt || 10) });
  if (branch.phone) lines.push({ t: `Ph: ${branch.phone}`, b: false, s: Number(ty.footerPt || 10) });
  if (invoice.gstNumber) lines.push({ t: `GSTIN: ${invoice.gstNumber}`, b: false, s: Number(ty.footerPt || 10) });
  lines.push({ t: '-----------------------------------------', b: false, s: basePt });
  lines.push({ t: `${Number(invoice.taxAmount || 0) > 0 ? 'TAX INVOICE' : 'INVOICE'}: ${invoice.invoiceNumber || ''}`, b: true, s: Number(ty.invoiceTitlePt || 16) });
  lines.push({ t: `Date: ${fmtDate(invoice.invoiceDate || invoice.date)}   Status: ${invoice.status || 'PAID'}`, b: false, s: basePt });
  lines.push({ t: `Member: ${member.name || 'Member'}${member.clientId ? ` (${member.clientId})` : ''}`, b: true, s: Number(ty.memberNamePt || 13) });
  if (member.phone) lines.push({ t: `Phone: ${member.phone}`, b: false, s: basePt });
  lines.push({ t: '-----------------------------------------', b: false, s: basePt });
  for (const it of items) {
    lines.push({ t: `${it.title || it.description || 'Item'} x${it.quantity || 1}   ${fmtAscii(it.amount)}`, b: false, s: Number(ty.tableBodyPt || 12) });
  }
  lines.push({ t: '-----------------------------------------', b: false, s: basePt });
  if (invoice.subtotal !== undefined) lines.push({ t: `Subtotal: ${fmtAscii(invoice.subtotal)}`, b: false, s: basePt });
  if (Number(invoice.discount || 0) > 0) lines.push({ t: `Discount: -${fmtAscii(invoice.discount)}`, b: false, s: basePt });
  if (Number(invoice.taxAmount || 0) > 0) lines.push({ t: `Tax/GST (${invoice.taxRate || 0}%): ${fmtAscii(invoice.taxAmount)}`, b: false, s: basePt });
  lines.push({ t: `TOTAL: ${fmtAscii(invoice.totalAmount)}`, b: true, s: Number(ty.totalPt || 18) });
  lines.push({ t: `Paid: ${fmtAscii(invoice.paidAmount)}   Balance: ${fmtAscii(Math.max(0, Number(invoice.balanceAmount || 0)))}`, b: true, s: basePt });
  if (invoice.paymentMethod) lines.push({ t: `Payment Method: ${invoice.paymentMethod}`, b: false, s: basePt });
  lines.push({ t: '-----------------------------------------', b: false, s: basePt });
  lines.push({ t: template?.content?.thankYouMessage || 'Thank you for training with us!', b: true, s: Number(ty.footerPt || 10) });
  if (template?.content?.showPoweredBy !== false) lines.push({ t: 'Powered by GymOS', b: false, s: Number(ty.footerPt || 9) });

  const contentHeightPt = lines.reduce((sum, l) => sum + Math.max(lineH, l.s * 1.28), 0);
  const heightPt =
    area.heightMode === 'AUTO'
      ? Number((topPt + bottomPt + contentHeightPt + 12).toFixed(2))
      : Number((area.heightMm * MM_TO_PT).toFixed(2));

  let stream = '';
  let y = heightPt - topPt - 14;
  for (const l of lines) {
    if (y < bottomPt) break;
    stream += `BT ${l.b ? '/F2' : '/F1'} ${l.s} Tf 1 0 0 1 ${leftPt} ${y.toFixed(2)} Tm (${escPdf(l.t)}) Tj ET\n`;
    y -= Math.max(lineH, l.s * 1.28);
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
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;

  return {
    blob: new Blob([pdf], { type: 'application/pdf' }),
    widthPt,
    heightPt,
    leftPt,
    rightPt,
    topPt,
    bottomPt,
  };
};

export const downloadCustomInvoicePdf = ({ invoice = SAMPLE_INVOICE_DATA, profile, template } = {}) => {
  const { blob, widthPt, heightPt } = buildCustomInvoicePdfBlob({ invoice, profile, template });
  const filename = `Invoice-${String(invoice.invoiceNumber || 'document').replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { filename, widthPt, heightPt };
};
