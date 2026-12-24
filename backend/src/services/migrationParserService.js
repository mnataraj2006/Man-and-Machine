const crypto = require('node:crypto');
const ExcelJS = require('exceljs');
const { FIELD_DEFINITIONS, scoreHeaderCells } = require('./migrationColumnMapperService');

/**
 * Universal, Security-Hardened Excel (.xlsx) & CSV Migration Parser + Template Generator.
 *
 * Security protections:
 * - File extension & magic-byte verification (PK\x03\x04 for XLSX, UTF-8 text without null bytes for CSV)
 * - Max file size (25 MB) and max row limit (120,000 rows) to prevent zip/decompression bombs
 * - Formula injection & DDE payload detection (never evaluates formulas)
 */

const MAX_FILE_BYTES = Number(process.env.MIGRATION_MAX_FILE_BYTES) || 25 * 1024 * 1024;
const MAX_FILES_PER_UPLOAD = Number(process.env.MIGRATION_MAX_FILES_PER_UPLOAD) || 10;
const MAX_FILES_PER_SESSION = Number(process.env.MIGRATION_MAX_FILES_PER_SESSION) || 50;
const MAX_ROWS_PER_FILE = Number(process.env.MIGRATION_MAX_ROWS_PER_FILE) || 120000;
const MAX_WORKSHEETS = 20;
const MAX_COLUMNS = 100;
const MAX_CELLS_PER_SHEET = 500000;
const MAX_CELL_CHARS = 10000;
const DANGEROUS_FORMULA_RE = /^[\s]*[=+\-@](?:cmd|powershell|mshta|wscript|cscript|rundll32|regsvr32|hyperlink|webservice|importxml|importhtml|importdata|dde)\b|\|['"]?\s*\/[ck]/i;
const FORMULA_PREFIX_RE = /^[\t\r ]*[=+\-@]/;

const sanitizeCellString = (val) => {
  if (val === null || val === undefined) return '';
  let str = '';
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'object') {
    if (val.formula !== undefined || val.sharedFormula !== undefined) {
      const fText = String(val.formula || '');
      if (DANGEROUS_FORMULA_RE.test(`=${fText}`)) {
        const err = new Error('Malicious spreadsheet formula payload detected and rejected.');
        err.statusCode = 400;
        err.code = 'MALICIOUS_SPREADSHEET_DETECTED';
        throw err;
      }
      str = val.result !== undefined && val.result !== null ? String(val.result) : '';
    } else if (Array.isArray(val.richText)) {
      str = val.richText.map((r) => r.text || '').join('');
    } else if (val.text !== undefined) {
      str = String(val.text);
    } else {
      str = String(val);
    }
  } else {
    str = String(val);
  }

  if (DANGEROUS_FORMULA_RE.test(str)) {
    const err = new Error('Malicious spreadsheet formula payload detected and rejected.');
    err.statusCode = 400;
    err.code = 'MALICIOUS_SPREADSHEET_DETECTED';
    throw err;
  }

  if (str.length > MAX_CELL_CHARS) {
    const err = new Error(`Cell content exceeds maximum allowed length (${MAX_CELL_CHARS} characters).`);
    err.statusCode = 400;
    err.code = 'OVERSIZED_CELL_DETECTED';
    throw err;
  }

  return str.replace(/\0/g, '').trim();
};

const neutralizeFormulaForExport = (val) => {
  const s = String(val ?? '');
  return FORMULA_PREFIX_RE.test(s) ? `'${s}` : s;
};

const normalizePhone = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('+')) {
    const intlDigits = s.replace(/\D/g, '');
    if (intlDigits.length === 12 && intlDigits.startsWith('91')) return intlDigits.slice(2);
    return intlDigits ? `+${intlDigits}` : '';
  }
  const digits = s.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
};

const normalizeIndianPhone = normalizePhone;

const normalizeGender = (raw) => {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'M' || s === 'MALE' || s === 'BOY' || s === 'MR') return 'MALE';
  if (s === 'F' || s === 'FEMALE' || s === 'GIRL' || s === 'MS' || s === 'MRS') return 'FEMALE';
  if (s === 'O' || s === 'OTHER' || s === 'NON-BINARY' || s === 'NONBINARY') return 'OTHER';
  return '';
};

const normalizePlanName = (raw) => String(raw || '').trim().replace(/\s+/g, ' ');

const normalizeCurrency = (raw) => {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : 0;
  const cleaned = String(raw).replace(/[₹$,\s]/g, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : NaN;
};

const MONTH_MAP = Object.freeze({
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
});

const parseFlexibleDate = (raw, preferredFormat = 'AUTO') => {
  if (raw === null || raw === undefined || raw === '') return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;

  // Excel serial date (days since 1899-12-30)
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 100000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(raw * 86400000));
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  const s = String(raw).trim();
  if (!s) return null;

  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 20000 && serial < 100000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000));
      if (!Number.isNaN(dt.getTime())) return dt;
    }
  }

  // DD-MMM-YYYY or DD MMM YYYY with optional time and AM/PM (e.g. 04-Dec-2026, 19-Jun-2025 07:52 AM)
  const dMonYMatch = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i);
  if (dMonYMatch) {
    const [, dStr, monStr, yStr, hh = '0', mm = '0', ss = '0', ampm = ''] = dMonYMatch;
    const month = MONTH_MAP[monStr.toLowerCase()];
    if (month !== undefined) {
      let year = Number(yStr);
      if (yStr.length === 2) year += year >= 70 ? 1900 : 2000;
      const day = Number(dStr);
      let hour = Number(hh);
      const meridiem = String(ampm || '').toUpperCase();
      if (meridiem === 'PM' && hour < 12) hour += 12;
      if (meridiem === 'AM' && hour === 12) hour = 0;
      if (day >= 1 && day <= 31) {
        const dt = new Date(Date.UTC(year, month, day, hour, Number(mm), Number(ss)) - 330 * 60000);
        return Number.isNaN(dt.getTime()) ? null : dt;
      }
    }
  }

  // ISO YYYY-MM-DD or YYYY-MM-DD HH:mm:ss
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?/i);
  if (isoMatch) {
    const [, y, m, d, hh = '0', mm = '0', ss = '0', ampm = ''] = isoMatch;
    let hour = Number(hh);
    const meridiem = String(ampm || '').toUpperCase();
    if (meridiem === 'PM' && hour < 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), hour, Number(mm), Number(ss)) - 330 * 60000);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  // DD/MM/YYYY or DD-MM-YYYY (Indian / regional default) or MM/DD/YYYY with optional AM/PM
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?/i);
  if (dmyMatch) {
    const [, p1, p2, y, hh = '0', mm = '0', ss = '0', ampm = ''] = dmyMatch;
    const useMdy = preferredFormat === 'MM/DD/YYYY' || (Number(p2) > 12 && Number(p1) <= 12);
    const day = useMdy ? Number(p2) : Number(p1);
    const month = useMdy ? Number(p1) : Number(p2);
    let hour = Number(hh);
    const meridiem = String(ampm || '').toUpperCase();
    if (meridiem === 'PM' && hour < 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const dt = new Date(Date.UTC(Number(y), month - 1, day, hour, Number(mm), Number(ss)) - 330 * 60000);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
  }

  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const parseCsvLine = (line) => {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
};

const SUMMARY_PREFIX_RE = /^(?:total|grand\s+total|sub\s*total|count|number\s+of\s+records|records\s+count|summary|generated\s+on|printed\s+on|page\s+\d+)/i;

const isSummaryOrBlankRow = (vals = [], headerCount = 0) => {
  const nonEmpty = vals.map((v) => String(v || '').trim()).filter(Boolean);
  if (nonEmpty.length === 0) return { skip: true, reason: 'BLANK' };
  if (headerCount >= 3 && nonEmpty.length === 1 && SUMMARY_PREFIX_RE.test(nonEmpty[0])) {
    return { skip: true, reason: 'SUMMARY', text: nonEmpty[0] };
  }
  if (headerCount >= 4 && nonEmpty.length <= 2 && SUMMARY_PREFIX_RE.test(nonEmpty.join(' '))) {
    return { skip: true, reason: 'SUMMARY', text: nonEmpty.join(' ') };
  }
  return { skip: false };
};

const deduplicateHeaders = (rawHeaders = []) => {
  const seen = new Map();
  return rawHeaders.map((h) => {
    const clean = String(h || '').trim().replace(/\s+/g, ' ');
    if (!clean) return '';
    const count = (seen.get(clean) || 0) + 1;
    seen.set(clean, count);
    return count === 1 ? clean : `${clean} (${count})`;
  });
};

const detectHeaderAndBuildRows = ({ matrix = [], requestedHeaderRow = null, category = 'ALL' }) => {
  if (matrix.length === 0) {
    const err = new Error('Uploaded file contains no non-empty rows.');
    err.statusCode = 400;
    throw err;
  }

  const scanLimit = Math.min(matrix.length, 25);
  const candidates = [];

  for (let i = 0; i < scanLimit; i += 1) {
    const entry = matrix[i];
    const scored = scoreHeaderCells(entry.cells, category);
    let totalScore = scored.score;

    // Bonus if the following row looks like multi-column data
    const nextEntry = matrix[i + 1];
    if (nextEntry) {
      const nextNonEmpty = nextEntry.cells.filter((c) => String(c || '').trim() !== '').length;
      if (nextNonEmpty >= Math.max(2, Math.floor(scored.nonEmptyCount * 0.6))) {
        totalScore += 10;
      }
    }

    candidates.push({
      rowNumber: entry.rowNumber,
      matrixIndex: i,
      score: totalScore,
      exactMatches: scored.exactMatches,
      nonEmptyCount: scored.nonEmptyCount,
      preview: entry.cells.filter(Boolean).slice(0, 8),
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.rowNumber - b.rowNumber);

  let chosen = candidates[0];
  if (requestedHeaderRow !== null && requestedHeaderRow !== undefined && Number(requestedHeaderRow) > 0) {
    const reqNum = Number(requestedHeaderRow);
    const foundIdx = matrix.findIndex((m) => m.rowNumber === reqNum);
    if (foundIdx >= 0) {
      chosen = {
        rowNumber: reqNum,
        matrixIndex: foundIdx,
        score: 999,
        exactMatches: 0,
        nonEmptyCount: matrix[foundIdx].cells.filter(Boolean).length,
      };
    }
  }

  const headerConfidence =
    chosen.exactMatches >= 3 || chosen.score >= 50
      ? 'HIGH'
      : chosen.exactMatches >= 1 || chosen.score >= 15
        ? 'MEDIUM'
        : 'LOW';

  const rawHeaders = deduplicateHeaders(matrix[chosen.matrixIndex].cells);
  const cleanHeaders = rawHeaders.filter(Boolean);
  if (cleanHeaders.length === 0) {
    const err = new Error('Detected header row is empty.');
    err.statusCode = 400;
    throw err;
  }

  const rows = [];
  const rowNumbers = [];
  const skippedSummaryRows = [];

  for (let i = chosen.matrixIndex + 1; i < matrix.length; i += 1) {
    const { rowNumber, cells } = matrix[i];
    const check = isSummaryOrBlankRow(cells, cleanHeaders.length);
    if (check.skip) {
      if (check.reason === 'SUMMARY') {
        skippedSummaryRows.push({ rowNumber, text: check.text });
      }
      continue;
    }

    const rowObj = {};
    let hasAnyValue = false;
    for (let c = 0; c < rawHeaders.length; c += 1) {
      const key = rawHeaders[c];
      if (!key) continue;
      const val = cells[c] !== undefined ? cells[c] : '';
      if (val !== '') hasAnyValue = true;
      rowObj[key] = val;
    }
    if (hasAnyValue) {
      rows.push(rowObj);
      rowNumbers.push(rowNumber);
    }
  }

  return {
    headers: cleanHeaders,
    rows,
    rowNumbers,
    detectedHeaderRow: chosen.rowNumber,
    headerConfidence,
    candidateHeaderRows: candidates.slice(0, 5).map((c) => ({
      rowNumber: c.rowNumber,
      score: c.score,
      exactMatches: c.exactMatches,
      preview: c.preview,
    })),
    skippedSummaryRows,
  };
};

const parseCsvBuffer = (buffer, { headerRow = null, category = 'ALL' } = {}) => {
  if (buffer.includes(0x00)) {
    const err = new Error('Invalid CSV file: binary null bytes detected.');
    err.statusCode = 400;
    throw err;
  }
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // Strip UTF-8 BOM

  const lines = text.split(/\r?\n/);
  const matrix = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim() === '') continue;
    const cells = parseCsvLine(lines[i]).map((c) => sanitizeCellString(c));
    if (cells.some(Boolean)) {
      matrix.push({ rowNumber: i + 1, cells });
    }
    if (matrix.length > MAX_ROWS_PER_FILE + 25) {
      const err = new Error(`File exceeds maximum allowed row limit (${MAX_ROWS_PER_FILE}).`);
      err.statusCode = 400;
      throw err;
    }
  }
  if (matrix.length === 0) {
    const err = new Error('Uploaded CSV file is empty.');
    err.statusCode = 400;
    throw err;
  }

  const detected = detectHeaderAndBuildRows({ matrix, requestedHeaderRow: headerRow, category });

  return {
    sourceType: 'CSV',
    sheetNames: ['CSV'],
    selectedSheet: 'CSV',
    ...detected,
  };
};

const parseXlsxBuffer = async (buffer, requestedSheet = '', { headerRow = null, category = 'ALL' } = {}) => {
  // Magic bytes check for ZIP/XLSX: PK\x03\x04
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    const err = new Error('Invalid Excel (.xlsx) file signature.');
    err.statusCode = 400;
    throw err;
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const sheetNames = workbook.worksheets.map((ws) => ws.name).filter(Boolean);
  if (sheetNames.length === 0) {
    const err = new Error('Excel workbook contains no worksheets.');
    err.statusCode = 400;
    throw err;
  }
  if (sheetNames.length > MAX_WORKSHEETS) {
    const err = new Error(`Workbook exceeds maximum allowed worksheet count (${MAX_WORKSHEETS}).`);
    err.statusCode = 400;
    throw err;
  }

  const targetSheet =
    (requestedSheet && workbook.getWorksheet(requestedSheet)) || workbook.worksheets[0];

  if (targetSheet.rowCount > MAX_ROWS_PER_FILE + 25) {
    const err = new Error(`Worksheet exceeds maximum allowed row limit (${MAX_ROWS_PER_FILE}).`);
    err.statusCode = 400;
    throw err;
  }
  if (targetSheet.columnCount > MAX_COLUMNS) {
    const err = new Error(`Worksheet exceeds maximum allowed column limit (${MAX_COLUMNS}).`);
    err.statusCode = 400;
    throw err;
  }

  const matrix = [];
  let totalCells = 0;

  targetSheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const vals = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      totalCells += 1;
      if (totalCells > MAX_CELLS_PER_SHEET) {
        const err = new Error(`Worksheet exceeds maximum allowed cell count (${MAX_CELLS_PER_SHEET}).`);
        err.statusCode = 400;
        throw err;
      }
      if (colNumber <= MAX_COLUMNS) {
        vals[colNumber - 1] = sanitizeCellString(cell.value);
      }
    });
    if (vals.some((v) => String(v || '').trim() !== '')) {
      matrix.push({ rowNumber, cells: vals });
    }
  });

  const detected = detectHeaderAndBuildRows({ matrix, requestedHeaderRow: headerRow, category });

  return {
    sourceType: 'XLSX',
    sheetNames,
    selectedSheet: targetSheet.name,
    ...detected,
  };
};

const parseMigrationFile = async ({ buffer, originalName, sheetName = '', headerRow = null, category = 'ALL' }) => {
  if (!buffer || !Buffer.isBuffer(buffer)) {
    const err = new Error('File buffer is required.');
    err.statusCode = 400;
    throw err;
  }
  if (buffer.length > MAX_FILE_BYTES) {
    const err = new Error(`File size exceeds maximum limit of ${MAX_FILE_BYTES / (1024 * 1024)} MB.`);
    err.statusCode = 400;
    throw err;
  }

  const ext = String(originalName || '').toLowerCase().split('.').pop();
  const checksumSha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  let parsed;
  if (ext === 'csv') {
    parsed = parseCsvBuffer(buffer, { headerRow, category });
  } else if (ext === 'xlsx') {
    parsed = await parseXlsxBuffer(buffer, sheetName, { headerRow, category });
  } else if (ext === 'xls') {
    const err = new Error('Legacy binary .xls files are not supported by the ExcelJS parser. Please save the file as .xlsx or .csv and re-upload.');
    err.statusCode = 400;
    err.code = 'UNSUPPORTED_XLS_BINARY';
    throw err;
  } else {
    const err = new Error('Unsupported file format. Only .xlsx and .csv files are supported.');
    err.statusCode = 400;
    throw err;
  }

  return {
    ...parsed,
    fileName: originalName,
    fileSizeBytes: buffer.length,
    checksumSha256,
  };
};

const TEMPLATE_EXAMPLES = {
  MEMBERS: {
    fullName: 'Arun Kumar',
    phone: '9876543210',
    email: 'arun.example@gymos.local',
    biometricPin: '1025',
    legacyMemberId: 'M-001',
    gender: 'Male',
    dateOfBirth: '1995-05-14',
    joiningDate: '2025-01-10',
    address: 'Kovilpatti',
    emergencyContact: '9876500000',
    status: 'ACTIVE',
  },
  MEMBERSHIP_PLANS: {
    sourcePlanId: 'PLAN-ANNUAL-01',
    planName: 'Annual Transformation',
    description: '12-month full gym access plan',
    durationDays: '365',
    durationUnit: 'DAYS',
    price: '12000',
    joiningFee: '500',
    taxRatePercent: '18',
    discountAmount: '0',
    status: 'ACTIVE',
    branchName: 'Main Branch',
    accessType: 'SINGLE_BRANCH',
    biometricAccessEligible: 'YES',
  },
  MEMBERSHIPS: {
    memberRef: '1025',
    planName: 'Monthly Plan',
    startDate: '2026-11-01',
    expiryDate: '2026-12-01',
    status: 'ACTIVE',
    amount: '1500',
    discountAmount: '0',
    paidAmount: '1500',
    outstandingAmount: '0',
  },
  PAYMENTS: {
    sourcePaymentId: 'PAY-00041',
    transactionRef: 'LEG-REC-1001',
    legacyMemberId: 'M-001',
    memberName: 'Arun Kumar',
    biometricPin: '01025',
    phone: '9876543210',
    amount: '1500.00',
    paymentDate: '2026-11-01',
    paymentMethod: 'UPI',
    status: 'PAID',
    sourceInvoiceNumber: 'OLD-INV-00125',
    membershipRef: 'Monthly Plan',
    branchName: 'Main Branch',
    currency: 'INR',
    refundedAmount: '0',
    description: 'Historical membership payment',
  },
  INVOICES: {
    sourceInvoiceId: 'INV-ID-00125',
    sourceInvoiceNumber: 'OLD-INV-00125',
    legacyMemberId: 'M-001',
    memberName: 'Arun Kumar',
    biometricPin: '01025',
    phone: '9876543210',
    invoiceDate: '2026-11-01',
    dueDate: '2026-11-08',
    description: 'Annual Transformation Membership',
    subtotal: '12000.00',
    discountAmount: '1000.00',
    taxAmount: '1980.00',
    totalAmount: '12980.00',
    paidAmount: '8000.00',
    outstandingAmount: '4980.00',
    status: 'PARTIALLY_PAID',
    paymentMethod: 'UPI',
    currency: 'INR',
    branchName: 'Main Branch',
    notes: 'Migrated partial balance invoice',
  },
  REFUNDS: {
    sourceRefundRef: 'REF-00012',
    associatedPaymentRef: 'LEG-REC-1001',
    sourceInvoiceNumber: 'OLD-INV-00125',
    legacyMemberId: 'M-001',
    memberName: 'Arun Kumar',
    biometricPin: '01025',
    phone: '9876543210',
    refundAmount: '500.00',
    refundDate: '2026-11-05',
    refundReason: 'Plan downgrade adjustment',
    status: 'REFUNDED',
    branchName: 'Main Branch',
    currency: 'INR',
  },
  FINANCIAL_COMBINED: {
    sourceInvoiceNumber: 'OLD-INV-00125',
    sourceInvoiceId: 'INV-ID-00125',
    sourcePaymentId: 'PAY-00041',
    transactionRef: 'LEG-REC-1001',
    legacyMemberId: 'M-001',
    memberName: 'Arun Kumar',
    biometricPin: '01025',
    phone: '9876543210',
    invoiceDate: '2026-11-01',
    dueDate: '2026-11-08',
    paymentDate: '2026-11-01',
    description: 'Annual Transformation Membership',
    subtotal: '12000.00',
    discountAmount: '1000.00',
    taxAmount: '1980.00',
    totalAmount: '12980.00',
    paidAmount: '8000.00',
    outstandingAmount: '4980.00',
    refundedAmount: '0',
    paymentMethod: 'UPI',
    status: 'PARTIALLY_PAID',
    currency: 'INR',
    branchName: 'Main Branch',
    notes: 'Combined historical invoice + payment record',
  },
  ATTENDANCE: {
    memberRef: '1025',
    eventTime: '2026-11-15 07:30:00',
    eventDate: '2026-11-15',
    eventType: 'CHECK_IN',
    verificationMethod: 'FACE',
    deviceSerial: 'ESSL-X2008-01',
  },
  TRAINERS: {
    fullName: 'Vikram Coach',
    phone: '9876511111',
    email: 'vikram.coach@gymos.local',
    biometricPin: '2001',
    employmentStatus: 'FULL_TIME',
  },
  EMPLOYEES: {
    fullName: 'Karthik Desk',
    legacyEmployeeId: 'EXT-EMP-01',
    phone: '9876522222',
    email: 'karthik.desk@gymos.local',
    gender: 'MALE',
    dateOfBirth: '1996-05-14',
    address: '12 Anna Salai, Chennai',
    branchName: 'Main Branch',
    department: 'Front Desk',
    designation: 'Receptionist',
    joiningDate: '2025-02-01',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    exitDate: '',
    biometricPin: '00101',
    deviceSerial: 'ESSL-X2008-01',
    deviceName: 'Front Gate Terminal',
  },
  BIOMETRIC_MAPPINGS: {
    biometricPin: '1025',
    fullName: 'Arun Kumar',
    memberRef: 'M-001',
    deviceSerial: 'ESSL-X2008-01',
    faceStatus: 'ENROLLED',
    fingerprintStatus: 'UNKNOWN',
  },
};

const generateImportTemplate = async ({ category = 'MEMBERS', format = 'xlsx' }) => {
  const defs = FIELD_DEFINITIONS[category];
  if (!defs) {
    const err = new Error(`Unknown template category: ${category}`);
    err.statusCode = 400;
    throw err;
  }

  const headers = defs.map((d) => d.key);
  const example = TEMPLATE_EXAMPLES[category] || {};
  const exampleRow = headers.map((h) => neutralizeFormulaForExport(example[h] ?? ''));

  if (format === 'csv') {
    const csv = [headers.join(','), exampleRow.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')].join('\n');
    return {
      contentType: 'text/csv; charset=utf-8',
      fileName: `gymos-template-${category.toLowerCase()}.csv`,
      buffer: Buffer.from(csv, 'utf8'),
    };
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(category);
  ws.addRow(headers);
  const exRow = ws.addRow(exampleRow);

  // Format biometricPin, phone, and legacy ID columns as Text (@) so Excel preserves leading zeros
  headers.forEach((h, idx) => {
    if ([
      'biometricPin',
      'phone',
      'legacyEmployeeId',
      'legacyMemberId',
      'sourcePaymentId',
      'sourceInvoiceId',
      'sourceInvoiceNumber',
      'transactionRef',
      'sourceRefundRef',
      'associatedPaymentRef',
    ].includes(h)) {
      const col = ws.getColumn(idx + 1);
      col.numFmt = '@';
      const cell = exRow.getCell(idx + 1);
      cell.numFmt = '@';
      cell.value = example[h] !== undefined && example[h] !== null ? String(example[h]) : '';
    }
  });

  const guide = wb.addWorksheet('Field_Guide');
  guide.addRow(['Column', 'Label', 'Required', 'Notes']);
  for (const d of defs) {
    const note =
      d.key === 'biometricPin'
        ? 'Keep as Text to preserve leading zeros (e.g. 00101).'
        : d.key === 'employmentType'
          ? 'FULL_TIME, PART_TIME, CONTRACT, TEMPORARY, INTERN'
          : d.key === 'employmentStatus'
            ? 'ACTIVE, ON_LEAVE, INACTIVE, RESIGNED, TERMINATED'
            : 'Dates: YYYY-MM-DD or DD/MM/YYYY';
    guide.addRow([d.key, d.label, d.required ? 'YES' : 'NO', note]);
  }

  const buffer = await wb.xlsx.writeBuffer();
  return {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    fileName: `gymos-template-${category.toLowerCase()}.xlsx`,
    buffer: Buffer.from(buffer),
  };
};

const detectSheetFinancialCategory = (sheetName = '', headers = []) => {
  const s = String(sheetName || '').toLowerCase();
  const hJoined = headers.map((h) => String(h || '').toLowerCase()).join(' ');
  if (s.includes('refund') || s.includes('credit')) return 'REFUNDS';
  if (s.includes('invoice') || s.includes('bill')) return 'INVOICES';
  if (s.includes('payment') || s.includes('receipt') || s.includes('collection')) return 'PAYMENTS';
  if (/(refund_amount|refund_date|refund_reason|credit_note)/.test(hJoined)) return 'REFUNDS';
  if (/(invoice_no|invoice_number|subtotal|due_date|outstanding)/.test(hJoined) && /(payment_date|receipt_no|paid_amount)/.test(hJoined)) {
    return 'FINANCIAL_COMBINED';
  }
  if (/(invoice_no|invoice_number|subtotal|due_date|outstanding)/.test(hJoined)) return 'INVOICES';
  return 'PAYMENTS';
};

const inspectFinancialWorkbook = async ({ buffer, originalName, headerRow = null }) => {
  const ext = String(originalName || '').toLowerCase().split('.').pop();
  if (ext === 'csv') {
    const parsed = parseCsvBuffer(buffer, { headerRow, category: 'FINANCIAL_COMBINED' });
    return {
      sourceType: 'CSV',
      fileName: originalName,
      checksumSha256: crypto.createHash('sha256').update(buffer).digest('hex'),
      sheets: [
        {
          sheetName: 'CSV',
          detectedCategory: detectSheetFinancialCategory('CSV', parsed.headers),
          rowCount: parsed.rows.length,
          headers: parsed.headers,
        },
      ],
    };
  }
  if (ext === 'xls') {
    const err = new Error('Legacy binary .xls files are not supported by the ExcelJS parser. Please save as .xlsx or .csv.');
    err.statusCode = 400;
    err.code = 'UNSUPPORTED_XLS_BINARY';
    throw err;
  }
  if (ext !== 'xlsx') {
    const err = new Error('Unsupported file format. Only .xlsx and .csv files are supported.');
    err.statusCode = 400;
    throw err;
  }
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    const err = new Error('Invalid Excel (.xlsx) file signature.');
    err.statusCode = 400;
    throw err;
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheetNames = workbook.worksheets.map((ws) => ws.name).filter(Boolean);
  const sheets = [];
  for (const name of sheetNames) {
    try {
      const parsed = await parseXlsxBuffer(buffer, name, { headerRow, category: 'FINANCIAL_COMBINED' });
      sheets.push({
        sheetName: name,
        detectedCategory: detectSheetFinancialCategory(name, parsed.headers),
        rowCount: parsed.rows.length,
        headers: parsed.headers,
      });
    } catch {
      // Skip empty/non-data sheets like Field_Guide if empty
    }
  }
  return {
    sourceType: 'XLSX',
    fileName: originalName,
    checksumSha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    sheets,
  };
};

module.exports = {
  MAX_FILE_BYTES,
  MAX_FILES_PER_UPLOAD,
  MAX_FILES_PER_SESSION,
  MAX_ROWS_PER_FILE,
  parseMigrationFile,
  inspectFinancialWorkbook,
  detectSheetFinancialCategory,
  detectHeaderAndBuildRows,
  normalizePhone,
  normalizeIndianPhone,
  normalizeGender,
  normalizePlanName,
  normalizeCurrency,
  parseFlexibleDate,
  neutralizeFormulaForExport,
  generateImportTemplate,
};
