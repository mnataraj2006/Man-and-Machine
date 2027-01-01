const crypto = require('node:crypto');
const mongoose = require('mongoose');
const MigrationSession = require('../models/MigrationSession');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');
const ClientProfile = require('../models/ClientProfile');
const Branch = require('../models/Branch');
const Membership = require('../models/Membership');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const { normalizePhone } = require('./migrationParserService');

const FINANCIAL_CATEGORIES = ['PAYMENTS', 'INVOICES', 'REFUNDS', 'FINANCIAL_COMBINED'];

const toMinorUnits = (val) => {
  const n = Number(val);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
};

const fromMinorUnits = (minor) => {
  if (!Number.isFinite(minor)) return 0;
  return Math.round(minor) / 100;
};

/**
 * Parses monetary values including Indian formatting (1,25,000.50),
 * currency symbols (₹, $, €, £, INR, USD, AED), and parenthesized negatives ((500.00)).
 */
const parseMonetaryAmount = (raw, { allowEmpty = true } = {}) => {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return allowEmpty ? { ok: true, value: null, minor: 0, isEmpty: true } : { ok: false, error: 'Missing required monetary amount' };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { ok: false, error: 'Invalid numeric amount' };
    const minor = toMinorUnits(raw);
    return { ok: true, value: fromMinorUnits(minor), minor, isEmpty: false };
  }
  let s = String(raw).trim();
  let negative = false;
  if (/^\((.+)\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/^(INR|USD|EUR|GBP|AED|SGD|RS\.?)\s*/i, '');
  s = s.replace(/[₹$€£,\s]/g, '');
  if (!s || !/^[+-]?\d+(\.\d+)?$/.test(s)) {
    return { ok: false, error: `Invalid monetary value "${raw}"` };
  }
  let num = Number(s);
  if (!Number.isFinite(num)) return { ok: false, error: `Invalid monetary value "${raw}"` };
  if (negative && num > 0) num = -num;
  const minor = toMinorUnits(num);
  return { ok: true, value: fromMinorUnits(minor), minor, isEmpty: false };
};

const MONTH_NAMES = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9,
  nov: 10, november: 10, dec: 11, december: 11,
};

/**
 * Parses dates with explicit format enforcement and ambiguity detection.
 */
const parseFinancialDate = (raw, dateFormat = 'AUTO') => {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return { ok: true, date: null, isEmpty: true };
  }
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { ok: false, error: 'Invalid date object' };
    return { ok: true, date: raw, isEmpty: false };
  }
  const s = String(raw).trim();

  // Excel serial number (e.g., 45000..60000)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 20000 && serial < 90000) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      return { ok: true, date: new Date(utcMs), isEmpty: false };
    }
  }

  // ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(s)) {
    const d = new Date(s.includes('T') ? s : `${s.slice(0, 10)}T12:00:00+05:30`);
    if (!Number.isNaN(d.getTime())) return { ok: true, date: d, isEmpty: false };
  }

  // Named month e.g. 12-Nov-2026 or 12 Nov 2026
  const namedMatch = s.match(/^(\d{1,2})[\s-/]([a-zA-Z]{3,9})[\s-/](\d{2,4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?$/);
  if (namedMatch) {
    const day = Number(namedMatch[1]);
    const mon = MONTH_NAMES[namedMatch[2].toLowerCase()];
    let year = Number(namedMatch[3]);
    if (year < 100) year += 2000;
    if (mon !== undefined && day >= 1 && day <= 31) {
      const time = namedMatch[4] || '12:00:00';
      const iso = `${year}-${String(mon + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}T${time.length === 5 ? `${time}:00` : time}+05:30`;
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) return { ok: true, date: d, isEmpty: false };
    }
  }

  // Numeric slash/dash: A/B/YYYY [HH:mm[:ss]]
  const numMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?$/);
  if (numMatch) {
    const p1 = Number(numMatch[1]);
    const p2 = Number(numMatch[2]);
    let year = Number(numMatch[3]);
    if (year < 100) year += 2000;
    const time = numMatch[4] || '12:00:00';

    let day;
    let month;
    if (dateFormat === 'MM/DD/YYYY' || dateFormat === 'US') {
      month = p1;
      day = p2;
    } else if (dateFormat === 'DD/MM/YYYY' || dateFormat === 'IN' || dateFormat === 'UK') {
      day = p1;
      month = p2;
    } else {
      // AUTO mode: reject ambiguous dates where both parts <= 12 and different
      if (p1 <= 12 && p2 <= 12 && p1 !== p2) {
        return {
          ok: false,
          ambiguous: true,
          error: `Ambiguous date "${s}": select DD/MM/YYYY or MM/DD/YYYY in Date Format settings.`,
        };
      }
      if (p1 > 12) {
        day = p1;
        month = p2;
      } else {
        month = p1;
        day = p2;
      }
    }

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${time.length === 5 ? `${time}:00` : time}+05:30`;
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) return { ok: true, date: d, isEmpty: false };
    }
  }

  const fallback = new Date(s);
  if (!Number.isNaN(fallback.getTime())) {
    return { ok: true, date: fallback, isEmpty: false };
  }
  return { ok: false, error: `Unrecognized date "${s}"` };
};

const normalizePaymentMethod = (raw) => {
  const label = String(raw || '').trim();
  if (!label) return { method: 'OTHER', label: '', isUnknown: false };
  const u = label.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  if (['CASH', 'CASH_DESK', 'PHYSICAL_CASH'].includes(u)) return { method: 'CASH', label, isUnknown: false };
  if (['UPI', 'GPAY', 'GOOGLE_PAY', 'PHONEPE', 'PAYTM', 'BHIM', 'QR', 'UPI_QR'].includes(u)) return { method: 'UPI', label, isUnknown: false };
  if (['CARD', 'CREDIT_CARD', 'DEBIT_CARD', 'CC', 'DC', 'POS', 'VISA', 'MASTERCARD', 'RUPAY', 'SWIPE'].includes(u)) return { method: 'CARD', label, isUnknown: false };
  if (['BANK_TRANSFER', 'NEFT', 'IMPS', 'RTGS', 'WIRE', 'BANK', 'DIRECT_DEPOSIT', 'ACH'].includes(u)) return { method: 'BANK_TRANSFER', label, isUnknown: false };
  if (['ONLINE', 'RAZORPAY', 'STRIPE', 'NETBANKING', 'PAYMENT_GATEWAY', 'WEB', 'APP'].includes(u)) return { method: 'ONLINE', label, isUnknown: false };
  if (['CHEQUE', 'CHECK', 'DD', 'DEMAND_DRAFT', 'OTHER', 'WALLET', 'ADJUSTMENT'].includes(u)) return { method: 'OTHER', label, isUnknown: false };
  return { method: 'OTHER', label, isUnknown: true };
};

const normalizePaymentStatus = (raw) => {
  const s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  if (!s || ['PAID', 'SETTLED', 'SUCCESS', 'COMPLETED', 'CAPTURED', 'CLEARED'].includes(s)) return 'PAID';
  if (['REFUNDED', 'REFUND', 'REVERSED'].includes(s)) return 'REFUNDED';
  if (['FAILED', 'DECLINED', 'BOUNCED', 'ERROR'].includes(s)) return 'FAILED';
  if (['CANCELLED', 'VOID', 'REJECTED'].includes(s)) return 'REJECTED';
  if (['PENDING', 'UNPAID', 'DUE', 'OPEN'].includes(s)) return 'PENDING';
  if (['PENDING_APPROVAL'].includes(s)) return 'PENDING_APPROVAL';
  return 'PAID';
};

const normalizeInvoiceStatus = (raw, { totalMinor, paidMinor, refundedMinor }) => {
  const s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  if (['CANCELLED', 'VOID', 'WRITTEN_OFF'].includes(s)) return 'CANCELLED';
  if (['REFUNDED'].includes(s)) return 'REFUNDED';
  if (refundedMinor > 0 && paidMinor === 0) return 'REFUNDED';
  if (totalMinor > 0 && paidMinor >= totalMinor) return 'PAID';
  if (paidMinor > 0 && paidMinor < totalMinor) return 'PARTIALLY_PAID';
  if (['PAID', 'SETTLED'].includes(s) && totalMinor === 0) return 'PAID';
  if (['PARTIAL', 'PARTIALLY_PAID'].includes(s)) return 'PARTIALLY_PAID';
  return 'PENDING';
};

const extractMappedRow = (rawRow = {}, mapping = {}) => {
  const out = {};
  const extraMetadata = {};
  for (const [srcCol, destKey] of Object.entries(mapping || {})) {
    const val = rawRow[srcCol];
    if (destKey === '__IGNORE__') continue;
    if (destKey === '__STAGED_METADATA__' || !destKey) {
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        extraMetadata[srcCol] = String(val).trim();
      }
      continue;
    }
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      out[destKey] = String(val).trim();
    }
  }
  // Preserve unmapped columns as source metadata if non-empty
  for (const [srcCol, val] of Object.entries(rawRow || {})) {
    if (!(srcCol in (mapping || {})) && val !== undefined && val !== null && String(val).trim() !== '') {
      extraMetadata[srcCol] = String(val).trim();
    }
  }
  out.extraMetadata = extraMetadata;
  return out;
};

const buildFinancialFingerprint = (sessionId, sourceId, category, rowIndex, d) => {
  const key = [
    String(sessionId),
    String(sourceId || ''),
    category,
    rowIndex,
    d.sourcePaymentId || '',
    d.transactionRef || '',
    d.sourceInvoiceId || '',
    d.sourceInvoiceNumber || '',
    d.sourceRefundRef || '',
    d.legacyMemberId || '',
    d.amount || d.totalAmount || d.refundAmount || '',
  ].join('|');
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
};

/**
 * Stages, validates, matches members (never by name alone), checks duplicates,
 * and evaluates reconciliation for financial migration rows.
 */
const stageAndReconcileFinancialRows = async ({ session, sourceId, category, rows = [], mapping = {} }) => {
  const tenantId = session.tenantId;
  const dateFormat = session.config?.dateFormat || 'AUTO';
  const defaultCurrency = (session.config?.currency || 'INR').toUpperCase();
  const defaultBranchId = session.config?.destinationBranchId || session.branchId || null;

  await MigrationStagingRecord.deleteMany({ sessionId: session._id, sourceId });

  const [profiles, enrollments, branches, existingInvoices, existingPayments] = await Promise.all([
    ClientProfile.find({ tenantId })
      .select('_id userId branchId clientId legacyMemberId fullName phone email status isDeleted')
      .lean(),
    BiometricEnrollment.find({ tenantId, subjectType: { $ne: 'STAFF' } })
      .select('clientProfileId biometricUserId branchId')
      .lean(),
    Branch.find({ tenantId }).select('_id name code').lean(),
    Invoice.find({ tenantId })
      .select('_id invoiceNumber sourceInvoiceId sourceInvoiceNumber clientProfileId totalAmount paidAmount balanceAmount status invoiceDate')
      .lean(),
    Payment.find({ tenantId })
      .select('_id transactionId sourcePaymentId referenceNumber idempotencyKey clientProfileId amount date status invoiceId')
      .lean(),
  ]);

  // Build strict lookup indexes (never name-only!)
  const profileById = new Map();
  const byLegacyId = new Map();
  const byClientId = new Map();
  const byPin = new Map();
  const byPhone = new Map();
  const byEmail = new Map();

  for (const p of profiles) {
    profileById.set(String(p._id), p);
    if (p.legacyMemberId) {
      const k = String(p.legacyMemberId).trim().toLowerCase();
      if (!byLegacyId.has(k)) byLegacyId.set(k, []);
      byLegacyId.get(k).push(p);
    }
    if (p.clientId) {
      const k = String(p.clientId).trim().toLowerCase();
      if (!byClientId.has(k)) byClientId.set(k, []);
      byClientId.get(k).push(p);
    }
    const ph = normalizePhone(p.phone);
    if (ph) {
      if (!byPhone.has(ph)) byPhone.set(ph, []);
      byPhone.get(ph).push(p);
    }
    if (p.email) {
      const em = String(p.email).trim().toLowerCase();
      if (!byEmail.has(em)) byEmail.set(em, []);
      byEmail.get(em).push(p);
    }
  }

  for (const enr of enrollments) {
    if (!enr.biometricUserId || !enr.clientProfileId) continue;
    const p = profileById.get(String(enr.clientProfileId));
    if (!p) continue;
    const k = String(enr.biometricUserId).trim();
    if (!byPin.has(k)) byPin.set(k, []);
    if (!byPin.get(k).some((x) => String(x._id) === String(p._id))) {
      byPin.get(k).push(p);
    }
  }

  const branchByName = new Map();
  for (const b of branches) {
    if (b.name) branchByName.set(b.name.trim().toLowerCase(), b._id);
    if (b.code) branchByName.set(b.code.trim().toLowerCase(), b._id);
  }

  const invBySourceId = new Map();
  const invBySourceNo = new Map();
  for (const inv of existingInvoices) {
    if (inv.sourceInvoiceId) invBySourceId.set(String(inv.sourceInvoiceId).trim().toLowerCase(), inv);
    if (inv.sourceInvoiceNumber) invBySourceNo.set(String(inv.sourceInvoiceNumber).trim().toLowerCase(), inv);
    if (inv.invoiceNumber) invBySourceNo.set(String(inv.invoiceNumber).trim().toLowerCase(), inv);
  }

  const payBySourceId = new Map();
  const payByRef = new Map();
  const payByIdempotency = new Map();
  for (const pay of existingPayments) {
    if (pay.sourcePaymentId) payBySourceId.set(String(pay.sourcePaymentId).trim().toLowerCase(), pay);
    if (pay.referenceNumber) payByRef.set(String(pay.referenceNumber).trim().toLowerCase(), pay);
    if (pay.idempotencyKey) payByIdempotency.set(pay.idempotencyKey, pay);
  }

  const seenSourceKeys = new Set();
  const stagingDocs = [];
  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;
  let unmatchedCount = 0;

  for (let idx = 0; idx < rows.length; idx += 1) {
    const rawRow = rows[idx];
    const d = extractMappedRow(rawRow, mapping);
    const errors = [];
    const warnings = [];
    const matchEvidence = [];

    // Resolve Branch
    let resolvedBranchId = defaultBranchId;
    if (d.branchName) {
      const foundB = branchByName.get(d.branchName.trim().toLowerCase());
      if (foundB) {
        resolvedBranchId = foundB;
      } else {
        warnings.push(`Branch "${d.branchName}" not found; will use session destination branch.`);
      }
    }
    if (!resolvedBranchId && branches.length > 0) {
      resolvedBranchId = branches[0]._id;
    }

    // Strict Member Matching (NEVER name-only)
    let matchedProfile = null;
    let matchStatus = 'UNMATCHED_MEMBER';
    const candidates = [];

    const tryMatchList = (list, evidenceLabel) => {
      if (!list || list.length === 0) return false;
      const activeList = list.filter((p) => !p.isDeleted);
      const branchFiltered = resolvedBranchId
        ? activeList.filter((p) => String(p.branchId) === String(resolvedBranchId))
        : activeList;

      if (branchFiltered.length === 1) {
        matchedProfile = branchFiltered[0];
        matchEvidence.push(evidenceLabel);
        matchStatus = 'VERIFIED_MATCH';
        return true;
      }
      if (activeList.length === 1) {
        matchedProfile = activeList[0];
        matchEvidence.push(`${evidenceLabel} (cross-branch)`);
        matchStatus = 'VERIFIED_MATCH';
        return true;
      }
      if (activeList.length > 1) {
        for (const c of activeList.slice(0, 5)) candidates.push(c);
        matchEvidence.push(`Ambiguous ${evidenceLabel}: ${activeList.length} matches`);
        matchStatus = 'MANUAL_REVIEW';
        return true;
      }
      const deletedList = list.filter((p) => p.isDeleted);
      if (deletedList.length === 1) {
        matchedProfile = deletedList[0];
        matchEvidence.push(`${evidenceLabel} (archived/deleted member)`);
        matchStatus = 'ARCHIVED_MATCH';
        return true;
      }
      return false;
    };

    const legId = d.legacyMemberId ? String(d.legacyMemberId).trim().toLowerCase() : '';
    const pin = d.biometricPin ? String(d.biometricPin).trim() : '';
    const ph = normalizePhone(d.phone);
    const em = d.email ? String(d.email).trim().toLowerCase() : '';

    if (legId && (tryMatchList(byLegacyId.get(legId), 'Matched by Source Member ID') || tryMatchList(byClientId.get(legId), 'Matched by GymOS Member ID'))) {
      // matched
    } else if (pin && tryMatchList(byPin.get(pin), 'Matched by Biometric PIN')) {
      // matched
    } else if (ph && tryMatchList(byPhone.get(ph), 'Matched by Verified Phone')) {
      // matched
    } else if (em && tryMatchList(byEmail.get(em), 'Matched by Verified Email')) {
      // matched
    } else {
      // Provide name-based suggestions ONLY as candidates for manual selection, NEVER auto-link
      if (d.memberName) {
        const needle = d.memberName.trim().toLowerCase();
        for (const p of profiles) {
          if (p.fullName && p.fullName.toLowerCase().includes(needle)) {
            candidates.push({
              _id: p._id,
              fullName: p.fullName,
              clientId: p.clientId,
              legacyMemberId: p.legacyMemberId,
              biometricUserId: p.biometricUserId,
              phone: p.phone,
              isDeleted: p.isDeleted,
            });
            if (candidates.length >= 5) break;
          }
        }
      }
      matchEvidence.push('No deterministic ID, PIN, phone, or email match found (name-only auto-linking disabled).');
      matchStatus = 'UNMATCHED_MEMBER';
      unmatchedCount += 1;
    }

    // Parse monetary & date fields depending on category
    const currency = (d.currency || defaultCurrency || 'INR').toUpperCase();
    const pmInfo = normalizePaymentMethod(d.paymentMethod);
    if (pmInfo.isUnknown) {
      warnings.push(`Unknown payment method "${pmInfo.label}" mapped to OTHER.`);
    }

    const parsedPayDate = parseFinancialDate(d.paymentDate, dateFormat);
    const parsedInvDate = parseFinancialDate(d.invoiceDate, dateFormat);
    const parsedDueDate = parseFinancialDate(d.dueDate, dateFormat);
    const parsedRefDate = parseFinancialDate(d.refundDate, dateFormat);

    if (d.paymentDate && !parsedPayDate.ok) errors.push(parsedPayDate.error);
    if (d.invoiceDate && !parsedInvDate.ok) errors.push(parsedInvDate.error);
    if (d.dueDate && !parsedDueDate.ok) errors.push(parsedDueDate.error);
    if (d.refundDate && !parsedRefDate.ok) errors.push(parsedRefDate.error);

    const amtRes = parseMonetaryAmount(d.amount, { allowEmpty: category !== 'PAYMENTS' });
    const subRes = parseMonetaryAmount(d.subtotal, { allowEmpty: true });
    const discRes = parseMonetaryAmount(d.discountAmount, { allowEmpty: true });
    const taxRes = parseMonetaryAmount(d.taxAmount, { allowEmpty: true });
    const totRes = parseMonetaryAmount(d.totalAmount, { allowEmpty: category !== 'INVOICES' });
    const paidRes = parseMonetaryAmount(d.paidAmount, { allowEmpty: true });
    const outRes = parseMonetaryAmount(d.outstandingAmount, { allowEmpty: true });
    const refRes = parseMonetaryAmount(d.refundAmount || d.refundedAmount, { allowEmpty: category !== 'REFUNDS' });

    for (const r of [amtRes, subRes, discRes, taxRes, totRes, paidRes, outRes, refRes]) {
      if (!r.ok) errors.push(r.error);
    }

    if (category === 'PAYMENTS') {
      if (!d.paymentDate) errors.push('Payment date is required.');
      if (amtRes.ok && (amtRes.isEmpty || amtRes.minor < 0)) {
        errors.push('Payment amount must be a valid non-negative number.');
      }
    } else if (category === 'INVOICES') {
      if (!d.invoiceDate) errors.push('Invoice date is required.');
      if (!d.sourceInvoiceNumber && !d.sourceInvoiceId) errors.push('Original invoice number or ID is required.');
      if (totRes.ok && (totRes.isEmpty || totRes.minor < 0)) {
        errors.push('Total invoice amount must be a valid non-negative number.');
      }
    } else if (category === 'REFUNDS') {
      if (!d.refundDate) errors.push('Refund date is required.');
      if (refRes.ok && (refRes.isEmpty || refRes.minor <= 0)) {
        errors.push('Refund amount must be greater than zero.');
      }
    } else if (category === 'FINANCIAL_COMBINED') {
      if (!d.invoiceDate && !d.paymentDate) errors.push('Either invoice date or payment date is required.');
      if (totRes.isEmpty && amtRes.isEmpty && paidRes.isEmpty) {
        errors.push('At least one monetary total or payment amount is required.');
      }
    }

    // Reconciliation calculations in minor units
    let subtotalMinor = !subRes.isEmpty ? subRes.minor : 0;
    const discountMinor = !discRes.isEmpty ? Math.max(0, discRes.minor) : 0;
    const taxMinor = !taxRes.isEmpty ? Math.max(0, taxRes.minor) : 0;
    let totalMinor = !totRes.isEmpty ? totRes.minor : 0;
    let paidMinor = !paidRes.isEmpty ? paidRes.minor : (!amtRes.isEmpty ? amtRes.minor : 0);
    const refundedMinor = !refRes.isEmpty ? Math.max(0, refRes.minor) : 0;

    if (category === 'INVOICES' || category === 'FINANCIAL_COMBINED') {
      if (subRes.isEmpty && !totRes.isEmpty) {
        subtotalMinor = Math.max(0, totalMinor + discountMinor - taxMinor);
      } else if (!subRes.isEmpty && totRes.isEmpty) {
        totalMinor = Math.max(0, subtotalMinor - discountMinor + taxMinor);
      } else if (!subRes.isEmpty && !totRes.isEmpty) {
        const expectedNet = subtotalMinor - discountMinor + taxMinor;
        if (Math.abs(expectedNet - totalMinor) > 1) {
          warnings.push(
            `Reconciliation mismatch: Subtotal (${fromMinorUnits(subtotalMinor)}) - Discount (${fromMinorUnits(discountMinor)}) + Tax (${fromMinorUnits(taxMinor)}) = ${fromMinorUnits(expectedNet)}, but source total is ${fromMinorUnits(totalMinor)}.`
          );
          if (matchStatus === 'VERIFIED_MATCH') matchStatus = 'RECONCILIATION_MISMATCH';
        }
      }

      if (!outRes.isEmpty) {
        const expectedBalance = Math.max(0, totalMinor - paidMinor);
        if (Math.abs(expectedBalance - outRes.minor) > 1 && String(d.status || '').toUpperCase() !== 'CANCELLED') {
          warnings.push(
            `Balance discrepancy: Total (${fromMinorUnits(totalMinor)}) - Paid (${fromMinorUnits(paidMinor)}) = ${fromMinorUnits(expectedBalance)}, source balance is ${fromMinorUnits(outRes.minor)}.`
          );
          if (matchStatus === 'VERIFIED_MATCH') matchStatus = 'RECONCILIATION_MISMATCH';
        }
      }
    }

    const paymentStatus = normalizePaymentStatus(d.status);
    const invoiceStatus = normalizeInvoiceStatus(d.status, {
      totalMinor,
      paidMinor: paymentStatus === 'PAID' ? paidMinor : 0,
      refundedMinor,
    });

    // Duplicate Detection
    let validationStatus = errors.length > 0 ? 'INVALID' : 'VALID';
    let resolutionAction = errors.length > 0 ? 'PENDING' : (matchedProfile ? 'CREATE_NEW' : 'PENDING');

    const sourceKeyParts = [
      category,
      d.sourcePaymentId || d.transactionRef || '',
      d.sourceInvoiceId || d.sourceInvoiceNumber || '',
      d.sourceRefundRef || '',
    ].filter(Boolean);
    const sourceKey = sourceKeyParts.join('::').toLowerCase();

    let isDuplicate = false;
    if (category === 'PAYMENTS') {
      const idempKey = d.sourcePaymentId || d.transactionRef
        ? `mig:${tenantId}:PAY:${(d.sourcePaymentId || d.transactionRef).trim().toLowerCase()}`
        : '';
      if (
        (d.sourcePaymentId && payBySourceId.has(d.sourcePaymentId.trim().toLowerCase())) ||
        (d.transactionRef && payByRef.has(d.transactionRef.trim().toLowerCase())) ||
        (idempKey && payByIdempotency.has(idempKey))
      ) {
        isDuplicate = true;
        warnings.push('Exact payment reference already exists in GymOS.');
      }
    } else if (category === 'INVOICES') {
      if (
        (d.sourceInvoiceId && invBySourceId.has(d.sourceInvoiceId.trim().toLowerCase())) ||
        (d.sourceInvoiceNumber && invBySourceNo.has(d.sourceInvoiceNumber.trim().toLowerCase()))
      ) {
        isDuplicate = true;
        warnings.push('Exact invoice reference already exists in GymOS.');
      }
    }

    if (sourceKey && seenSourceKeys.has(`${category}:${sourceKey}`)) {
      isDuplicate = true;
      warnings.push('Duplicate source reference within uploaded file.');
    }
    if (sourceKey) seenSourceKeys.add(`${category}:${sourceKey}`);

    if (isDuplicate && validationStatus === 'VALID') {
      validationStatus = 'DUPLICATE';
      resolutionAction = 'SKIP';
      duplicateCount += 1;
    } else if (validationStatus === 'VALID') {
      validCount += 1;
    } else {
      invalidCount += 1;
    }

    const normalizedData = {
      ...d,
      currency,
      resolvedBranchId: resolvedBranchId ? String(resolvedBranchId) : null,
      paymentMethod: pmInfo.method,
      sourcePaymentMethodLabel: pmInfo.label,
      paymentStatus,
      invoiceStatus,
      amount: amtRes.ok && !amtRes.isEmpty ? amtRes.value : null,
      subtotal: fromMinorUnits(subtotalMinor),
      discountAmount: fromMinorUnits(discountMinor),
      taxAmount: fromMinorUnits(taxMinor),
      totalAmount: fromMinorUnits(totalMinor),
      paidAmount: fromMinorUnits(paidMinor),
      outstandingAmount: !outRes.isEmpty ? outRes.value : fromMinorUnits(Math.max(0, totalMinor - (paymentStatus === 'PAID' ? paidMinor : 0))),
      refundAmount: fromMinorUnits(refundedMinor),
      paymentDate: parsedPayDate.ok && parsedPayDate.date ? parsedPayDate.date.toISOString() : null,
      invoiceDate: parsedInvDate.ok && parsedInvDate.date ? parsedInvDate.date.toISOString() : null,
      dueDate: parsedDueDate.ok && parsedDueDate.date ? parsedDueDate.date.toISOString() : null,
      refundDate: parsedRefDate.ok && parsedRefDate.date ? parsedRefDate.date.toISOString() : null,
      warnings,
      memberMatchCandidates: candidates,
      isDuplicate,
    };

    const fingerprint = buildFinancialFingerprint(session._id, sourceId, category, idx, d);
    stagingDocs.push({
      tenantId,
      sessionId: session._id,
      sourceId,
      category,
      rowIndex: idx,
      fingerprint,
      sourceIdentityKey: sourceKey,
      rawRow,
      normalizedData,
      validationStatus,
      validationErrors: errors,
      matchStatus,
      matchEvidence,
      matchedClientProfileId: matchedProfile ? matchedProfile._id : null,
      matchedBiometricPin: matchedProfile?.biometricUserId || '',
      resolutionAction,
    });
  }

  if (stagingDocs.length > 0) {
    await MigrationStagingRecord.insertMany(stagingDocs, { ordered: false });
  }

  return {
    total: stagingDocs.length,
    valid: validCount,
    invalid: invalidCount,
    duplicate: duplicateCount,
    unmatched: unmatchedCount,
  };
};

/**
 * Computes financial preview & reconciliation report for a FINANCE session.
 */
const buildFinancialPreviewSummary = async (session) => {
  const records = await MigrationStagingRecord.find({
    sessionId: session._id,
    tenantId: session.tenantId,
    category: { $in: FINANCIAL_CATEGORIES },
  }).lean();

  let totalInvoices = 0;
  let totalPayments = 0;
  let totalRefunds = 0;
  let grossInvoiceMinor = 0;
  let discountMinor = 0;
  let taxMinor = 0;
  let settledPaymentsMinor = 0;
  let refundsMinor = 0;
  let outstandingMinor = 0;
  let duplicateRecords = 0;
  let unmatchedMembers = 0;
  let recordsRequiringCorrection = 0;
  let selectedForImportCount = 0;
  let selectedInvoiceMinor = 0;
  let selectedPaymentMinor = 0;
  let skippedMinor = 0;
  let discrepancyCount = 0;
  const byCurrency = {};

  for (const r of records) {
    const d = r.normalizedData || {};
    const cur = d.currency || 'INR';
    if (!byCurrency[cur]) {
      byCurrency[cur] = {
        currency: cur,
        grossInvoiceValue: 0,
        totalDiscounts: 0,
        totalTaxes: 0,
        totalSettledPayments: 0,
        totalRefunds: 0,
        totalOutstandingBalance: 0,
      };
    }

    const isInv = r.category === 'INVOICES' || r.category === 'FINANCIAL_COMBINED';
    const isPay = r.category === 'PAYMENTS' || (r.category === 'FINANCIAL_COMBINED' && Number(d.paidAmount || 0) > 0);
    const isRef = r.category === 'REFUNDS';

    if (isInv) totalInvoices += 1;
    if (isPay) totalPayments += 1;
    if (isRef) totalRefunds += 1;

    const invTotM = toMinorUnits(d.totalAmount || 0) || 0;
    const discM = toMinorUnits(d.discountAmount || 0) || 0;
    const taxM = toMinorUnits(d.taxAmount || 0) || 0;
    const payM = toMinorUnits(r.category === 'PAYMENTS' ? (d.amount || 0) : (d.paidAmount || 0)) || 0;
    const refM = toMinorUnits(d.refundAmount || 0) || 0;
    const outM = toMinorUnits(d.outstandingAmount || 0) || 0;

    if (isInv) {
      grossInvoiceMinor += invTotM;
      discountMinor += discM;
      taxMinor += taxM;
      outstandingMinor += outM;
      byCurrency[cur].grossInvoiceValue += invTotM;
      byCurrency[cur].totalDiscounts += discM;
      byCurrency[cur].totalTaxes += taxM;
      byCurrency[cur].totalOutstandingBalance += outM;
    }
    if (isPay && d.paymentStatus === 'PAID') {
      settledPaymentsMinor += payM;
      byCurrency[cur].totalSettledPayments += payM;
    }
    if (isRef || (d.paymentStatus === 'REFUNDED' && refM > 0)) {
      refundsMinor += refM;
      byCurrency[cur].totalRefunds += refM;
    }

    if (r.validationStatus === 'DUPLICATE') duplicateRecords += 1;
    if (r.matchStatus === 'UNMATCHED_MEMBER' || r.matchStatus === 'MANUAL_REVIEW') unmatchedMembers += 1;
    if (r.matchStatus === 'RECONCILIATION_MISMATCH') discrepancyCount += 1;
    if (r.validationStatus === 'INVALID' || !r.matchedClientProfileId) recordsRequiringCorrection += 1;

    const willImport =
      r.validationStatus === 'VALID' &&
      r.matchedClientProfileId &&
      r.resolutionAction !== 'SKIP' &&
      r.resolutionAction !== 'DEFER';
    if (willImport) {
      selectedForImportCount += 1;
      if (isInv) selectedInvoiceMinor += invTotM;
      if (isPay && d.paymentStatus === 'PAID') selectedPaymentMinor += payM;
    } else {
      skippedMinor += isInv ? invTotM : payM;
    }
  }

  const formattedCurrencies = Object.values(byCurrency).map((c) => ({
    currency: c.currency,
    grossInvoiceValue: fromMinorUnits(c.grossInvoiceValue),
    totalDiscounts: fromMinorUnits(c.totalDiscounts),
    totalTaxes: fromMinorUnits(c.totalTaxes),
    totalSettledPayments: fromMinorUnits(c.totalSettledPayments),
    totalRefunds: fromMinorUnits(c.totalRefunds),
    netCollections: fromMinorUnits(c.totalSettledPayments - c.totalRefunds),
    totalOutstandingBalance: fromMinorUnits(c.totalOutstandingBalance),
  }));

  return {
    totalRecords: records.length,
    totalInvoices,
    totalPayments,
    totalRefunds,
    grossInvoiceValue: fromMinorUnits(grossInvoiceMinor),
    totalDiscounts: fromMinorUnits(discountMinor),
    totalTaxes: fromMinorUnits(taxMinor),
    totalSettledPayments: fromMinorUnits(settledPaymentsMinor),
    totalRefundsAmount: fromMinorUnits(refundsMinor),
    netCollections: fromMinorUnits(settledPaymentsMinor - refundsMinor),
    totalOutstandingBalance: fromMinorUnits(outstandingMinor),
    duplicateRecords,
    unmatchedMembers,
    recordsRequiringCorrection,
    discrepancyCount,
    selectedForImportCount,
    byCurrency: formattedCurrencies,
    reconciliationTable: {
      sourceInvoiceTotal: fromMinorUnits(grossInvoiceMinor),
      sourcePaymentTotal: fromMinorUnits(settledPaymentsMinor),
      skippedOrDuplicateAmount: fromMinorUnits(skippedMinor),
      selectedInvoiceTotal: fromMinorUnits(selectedInvoiceMinor),
      selectedPaymentTotal: fromMinorUnits(selectedPaymentMinor),
      expectedImportedOutstanding: fromMinorUnits(outstandingMinor),
      unresolvedDiscrepancies: discrepancyCount,
    },
  };
};

/**
 * Recalculates an Invoice from its linked Payments WITHOUT triggering membership/biometric side effects.
 */
const recalculateMigratedInvoice = async (invoiceId) => {
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) return null;
  const linkedPayments = await Payment.find({ invoiceId: invoice._id }).sort({ date: 1, createdAt: 1 }).lean();

  const paidMinor = linkedPayments
    .filter((p) => p.status === 'PAID')
    .reduce((sum, p) => sum + (toMinorUnits(p.amount) || 0), 0);
  const refundedMinor = linkedPayments
    .filter((p) => p.status === 'REFUNDED')
    .reduce((sum, p) => sum + (toMinorUnits(p.refundedAmount || p.amount) || 0), 0);

  const totalMinor = toMinorUnits(invoice.totalAmount) || 0;
  const paidAmount = fromMinorUnits(paidMinor);
  const refundedAmount = fromMinorUnits(refundedMinor);
  const balanceAmount = fromMinorUnits(Math.max(0, totalMinor - paidMinor));

  invoice.paidAmount = paidAmount;
  invoice.refundedAmount = refundedAmount;
  invoice.balanceAmount = balanceAmount;

  if (invoice.status !== 'CANCELLED') {
    if (refundedMinor > 0 && paidMinor === 0) {
      invoice.status = 'REFUNDED';
    } else if (totalMinor > 0 && paidMinor >= totalMinor) {
      invoice.status = 'PAID';
      invoice.balanceAmount = 0;
    } else if (paidMinor > 0 && balanceAmount > 0) {
      invoice.status = 'PARTIALLY_PAID';
    } else {
      invoice.status = 'PENDING';
    }
  }
  await invoice.save();
  return invoice;
};

/**
 * Executes a FINANCE migration session in strict dependency order:
 * INVOICES -> FINANCIAL_COMBINED -> PAYMENTS -> REFUNDS.
 * Zero side effects: never charges cards, never sends notifications, never changes memberships/biometrics.
 */
const executeFinancialSession = async ({ session, actorUserId }) => {
  const tenantId = session.tenantId;
  const sourcePlatform = session.config?.sourcePlatform || 'GENERIC_SPREADSHEET';

  const ORDER = ['INVOICES', 'FINANCIAL_COMBINED', 'PAYMENTS', 'REFUNDS'];
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  const recentErrors = [];

  const invoiceMapBySourceNo = new Map();
  const existingInvs = await Invoice.find({ tenantId }).select('_id invoiceNumber sourceInvoiceNumber sourceInvoiceId').lean();
  for (const inv of existingInvs) {
    if (inv.sourceInvoiceNumber) invoiceMapBySourceNo.set(inv.sourceInvoiceNumber.trim().toLowerCase(), inv._id);
    if (inv.sourceInvoiceId) invoiceMapBySourceNo.set(inv.sourceInvoiceId.trim().toLowerCase(), inv._id);
    if (inv.invoiceNumber) invoiceMapBySourceNo.set(inv.invoiceNumber.trim().toLowerCase(), inv._id);
  }

  for (const category of ORDER) {
    const records = await MigrationStagingRecord.find({
      sessionId: session._id,
      tenantId,
      category,
      executionStatus: { $in: ['PENDING', 'FAILED'] },
    }).sort({ rowIndex: 1 });

    for (const rec of records) {
      const d = rec.normalizedData || {};
      if (rec.resolutionAction === 'SKIP' || rec.resolutionAction === 'DEFER' || rec.validationStatus === 'DUPLICATE') {
        rec.executionStatus = 'SKIPPED';
        await rec.save();
        skipped += 1;
        continue;
      }
      if (rec.validationStatus === 'INVALID' || !rec.matchedClientProfileId) {
        rec.executionStatus = 'FAILED';
        rec.executionError = rec.validationErrors?.[0] || 'Member must be matched and validation errors resolved before import.';
        await rec.save();
        failed += 1;
        if (recentErrors.length < 20) recentErrors.push(`Row ${rec.rowIndex + 1}: ${rec.executionError}`);
        continue;
      }

      try {
        const profile = await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId }).lean();
        if (!profile) throw new Error('Matched member profile no longer exists.');
        const branchId = d.resolvedBranchId || profile.branchId || session.config?.destinationBranchId || session.branchId;
        if (!branchId) throw new Error('Branch is required for financial record.');

        if (category === 'INVOICES' || category === 'FINANCIAL_COMBINED') {
          const srcInvNo = d.sourceInvoiceNumber ? String(d.sourceInvoiceNumber).trim() : '';
          const srcInvId = d.sourceInvoiceId ? String(d.sourceInvoiceId).trim() : '';
          const invDate = d.invoiceDate ? new Date(d.invoiceDate) : (d.paymentDate ? new Date(d.paymentDate) : new Date());
          const dueDate = d.dueDate ? new Date(d.dueDate) : null;
          const totalAmount = Number(d.totalAmount || 0);
          const subtotal = Number(d.subtotal ?? totalAmount);
          const discount = Number(d.discountAmount || 0);
          const taxAmount = Number(d.taxAmount || 0);
          const paidAmount = category === 'INVOICES' ? Number(d.paidAmount || 0) : Number(d.paidAmount || d.amount || 0);
          const balanceAmount = fromMinorUnits(Math.max(0, (toMinorUnits(totalAmount) || 0) - (toMinorUnits(paidAmount) || 0)));

          const gymosInvNumber = `MIG-INV-${String(session._id).slice(-6).toUpperCase()}-${String(rec.rowIndex + 1).padStart(4, '0')}`;
          const createdInv = await Invoice.create({
            tenantId,
            invoiceNumber: gymosInvNumber,
            clientProfileId: profile._id,
            customerSnapshot: {
              name: String(profile.name || '').trim(),
              memberId: String(profile.clientId || '').trim(),
              phone: String(profile.phone || '').trim(),
            },
            clientId: profile.userId || null,
            branchId,
            category: 'OTHER_SERVICE',
            description: d.description || `Historical Invoice (${srcInvNo || gymosInvNumber})`,
            subtotal,
            discount,
            taxAmount,
            totalAmount,
            paidAmount: category === 'INVOICES' ? paidAmount : 0,
            balanceAmount: category === 'INVOICES' ? balanceAmount : totalAmount,
            status: d.invoiceStatus || 'PENDING',
            paymentMethod: d.paymentMethod || 'OTHER',
            invoiceDate: invDate,
            dueDate,
            notes: d.notes || '',
            createdBy: actorUserId,
            sourceOrigin: 'MIGRATED',
            migrationSessionId: session._id,
            sourceInvoiceId: srcInvId,
            sourceInvoiceNumber: srcInvNo,
            sourcePlatform,
            currency: d.currency || 'INR',
            migrationMetadata: {
              ...d.extraMetadata,
              stagingRecordId: rec._id,
              importedAt: new Date().toISOString(),
            },
            auditLogs: [
              {
                action: 'MIGRATED_INVOICE_IMPORTED',
                newAmount: totalAmount,
                newStatus: d.invoiceStatus || 'PENDING',
                reason: `Imported from ${sourcePlatform} (Source Ref: ${srcInvNo || srcInvId || 'N/A'})`,
                userId: actorUserId,
                timestamp: new Date(),
              },
            ],
          });

          if (srcInvNo) invoiceMapBySourceNo.set(srcInvNo.toLowerCase(), createdInv._id);
          if (srcInvId) invoiceMapBySourceNo.set(srcInvId.toLowerCase(), createdInv._id);

          // If FINANCIAL_COMBINED also has a payment amount, create the linked Payment record (idempotent)
          if (category === 'FINANCIAL_COMBINED' && Number(d.paidAmount || d.amount || 0) > 0) {
            const payAmt = Number(d.paidAmount || d.amount || 0);
            const payDate = d.paymentDate ? new Date(d.paymentDate) : invDate;
            const txId = `MIG-PAY-${String(session._id).slice(-6).toUpperCase()}-${String(rec.rowIndex + 1).padStart(4, '0')}`;
            const platformKey = String(sourcePlatform || 'GENERIC_SPREADSHEET').trim().toUpperCase();
            const idempKey = `mig:${tenantId}:${platformKey}:COMB:${d.sourcePaymentId || d.transactionRef || `${session._id}:${rec.rowIndex}`}`;

            const existingCombinedPay = await Payment.findOne({
              tenantId,
              $or: [
                { idempotencyKey: idempKey },
                ...(d.sourcePaymentId ? [{ sourcePaymentId: d.sourcePaymentId, sourcePlatform }] : []),
              ],
            }).lean();

            if (!existingCombinedPay) {
              await Payment.create({
                tenantId,
                userId: profile.userId || null,
                clientProfileId: profile._id,
                branchId,
                invoiceId: createdInv._id,
                transactionId: txId,
                referenceNumber: d.transactionRef || '',
                idempotencyKey: idempKey,
                description: d.description || `Historical payment (${d.transactionRef || srcInvNo || txId})`,
                amount: payAmt,
                paymentMethod: d.paymentMethod || 'OTHER',
                status: d.paymentStatus || 'PAID',
                date: payDate,
                notes: d.notes || '',
                createdBy: actorUserId,
                sourceOrigin: 'MIGRATED',
                migrationSessionId: session._id,
                sourcePaymentId: d.sourcePaymentId || d.transactionRef || '',
                sourcePlatform,
                sourcePaymentMethodLabel: d.sourcePaymentMethodLabel || '',
                currency: d.currency || 'INR',
                migrationMetadata: d.extraMetadata || null,
              });
              await recalculateMigratedInvoice(createdInv._id);
            }
          }

          rec.createdTargetModel = 'Invoice';
          rec.createdTargetId = createdInv._id;
          rec.executionStatus = 'PROCESSED';
          await rec.save();
          succeeded += 1;
        } else if (category === 'PAYMENTS') {
          const payAmt = Number(d.amount || 0);
          const payDate = d.paymentDate ? new Date(d.paymentDate) : new Date();
          const txId = `MIG-PAY-${String(session._id).slice(-6).toUpperCase()}-${String(rec.rowIndex + 1).padStart(4, '0')}`;
          const srcRef = d.sourcePaymentId || d.transactionRef || `${session._id}:${rec.rowIndex}`;
          const idempKey = `mig:${tenantId}:PAY:${String(srcRef).trim().toLowerCase()}`;

          const linkedInvoiceId = d.sourceInvoiceNumber
            ? invoiceMapBySourceNo.get(String(d.sourceInvoiceNumber).trim().toLowerCase()) || null
            : null;

          const createdPay = await Payment.create({
            tenantId,
            userId: profile.userId || null,
            clientProfileId: profile._id,
            branchId,
            invoiceId: linkedInvoiceId,
            transactionId: txId,
            referenceNumber: d.transactionRef || '',
            idempotencyKey: idempKey,
            description: d.description || `Historical payment (${d.transactionRef || d.sourcePaymentId || txId})`,
            amount: payAmt,
            paymentMethod: d.paymentMethod || 'OTHER',
            status: d.paymentStatus || 'PAID',
            date: payDate,
            notes: d.notes || '',
            refundedAmount: Number(d.refundAmount || 0),
            createdBy: actorUserId,
            sourceOrigin: 'MIGRATED',
            migrationSessionId: session._id,
            sourcePaymentId: d.sourcePaymentId || d.transactionRef || '',
            sourcePlatform,
            sourcePaymentMethodLabel: d.sourcePaymentMethodLabel || '',
            currency: d.currency || 'INR',
            migrationMetadata: {
              ...d.extraMetadata,
              stagingRecordId: rec._id,
              membershipRef: d.membershipRef || '',
              sourceInvoiceNumber: d.sourceInvoiceNumber || '',
            },
          });

          if (linkedInvoiceId) {
            await recalculateMigratedInvoice(linkedInvoiceId);
          }

          rec.createdTargetModel = 'Payment';
          rec.createdTargetId = createdPay._id;
          rec.executionStatus = 'PROCESSED';
          await rec.save();
          succeeded += 1;
        } else if (category === 'REFUNDS') {
          const refAmt = Number(d.refundAmount || 0);
          const refDate = d.refundDate ? new Date(d.refundDate) : new Date();
          let matchedPay = null;
          if (d.associatedPaymentRef) {
            matchedPay = await Payment.findOne({
              tenantId,
              $or: [
                { sourcePaymentId: d.associatedPaymentRef },
                { referenceNumber: d.associatedPaymentRef },
                { transactionId: d.associatedPaymentRef },
              ],
            });
          }

          if (matchedPay) {
            const refundIdemKey = `mig-ref:${session._id}:${d.sourceRefundRef || rec.rowIndex}`;
            const alreadyApplied = Array.isArray(matchedPay.auditLogs) && matchedPay.auditLogs.some((a) => a.reason === refundIdemKey);
            if (!alreadyApplied) {
              const newRefunded = fromMinorUnits((toMinorUnits(matchedPay.refundedAmount || 0) || 0) + (toMinorUnits(refAmt) || 0));
              matchedPay.refundedAmount = Math.min(matchedPay.amount, newRefunded);
              if (matchedPay.refundedAmount >= matchedPay.amount) {
                matchedPay.status = 'REFUNDED';
              }
              matchedPay.refundReason = d.refundReason || matchedPay.refundReason || 'Migrated refund';
              matchedPay.refundedAt = refDate;
              if (!Array.isArray(matchedPay.auditLogs)) matchedPay.auditLogs = [];
              matchedPay.auditLogs.push({
                action: 'PAYMENT_REFUNDED',
                oldStatus: 'PAID',
                newStatus: matchedPay.status,
                oldAmount: matchedPay.amount,
                newAmount: matchedPay.refundedAmount,
                reason: refundIdemKey,
                userId: actorUserId || null,
                timestamp: refDate,
              });
              await matchedPay.save();
              if (matchedPay.invoiceId) {
                await recalculateMigratedInvoice(matchedPay.invoiceId, tenantId);
              }
            }
            rec.createdTargetModel = 'Payment';
            rec.createdTargetId = matchedPay._id;
          } else {
            const txId = `MIG-REF-${String(session._id).slice(-6).toUpperCase()}-${String(rec.rowIndex + 1).padStart(4, '0')}`;
            const linkedInvoiceId = d.sourceInvoiceNumber
              ? invoiceMapBySourceNo.get(String(d.sourceInvoiceNumber).trim().toLowerCase()) || null
              : null;
            const createdRefPay = await Payment.create({
              tenantId,
              userId: profile.userId || null,
              clientProfileId: profile._id,
              branchId,
              invoiceId: linkedInvoiceId,
              transactionId: txId,
              referenceNumber: d.sourceRefundRef || '',
              idempotencyKey: `mig:${tenantId}:REF:${d.sourceRefundRef || `${session._id}:${rec.rowIndex}`}`,
              description: d.refundReason || `Historical refund (${d.sourceRefundRef || txId})`,
              amount: refAmt,
              refundedAmount: refAmt,
              refundReason: d.refundReason || '',
              refundedAt: refDate,
              paymentMethod: 'OTHER',
              status: 'REFUNDED',
              date: refDate,
              createdBy: actorUserId,
              sourceOrigin: 'MIGRATED',
              migrationSessionId: session._id,
              sourcePaymentId: d.sourceRefundRef || '',
              sourcePlatform,
              currency: d.currency || 'INR',
              migrationMetadata: d.extraMetadata || null,
            });
            if (linkedInvoiceId) {
              await recalculateMigratedInvoice(linkedInvoiceId, tenantId);
            }
            rec.createdTargetModel = 'Payment';
            rec.createdTargetId = createdRefPay._id;
          }
          rec.executionStatus = 'PROCESSED';
          await rec.save();
          succeeded += 1;
        }
      } catch (err) {
        rec.executionStatus = 'FAILED';
        rec.executionError = err.message || 'Execution error';
        await rec.save();
        failed += 1;
        if (recentErrors.length < 20) recentErrors.push(`Row ${rec.rowIndex + 1}: ${rec.executionError}`);
      }
    }
  }

  // Compute post-execution reconciliation report
  const [importedInvoices, importedPayments] = await Promise.all([
    Invoice.find({ tenantId, migrationSessionId: session._id }).lean(),
    Payment.find({ tenantId, migrationSessionId: session._id }).lean(),
  ]);

  const importedInvoiceTotal = fromMinorUnits(
    importedInvoices.reduce((s, i) => s + (toMinorUnits(i.totalAmount) || 0), 0)
  );
  const importedOutstandingTotal = fromMinorUnits(
    importedInvoices.reduce((s, i) => s + (toMinorUnits(i.balanceAmount) || 0), 0)
  );
  const importedPaymentTotal = fromMinorUnits(
    importedPayments.filter((p) => p.status === 'PAID').reduce((s, p) => s + (toMinorUnits(p.amount) || 0), 0)
  );
  const importedRefundTotal = fromMinorUnits(
    importedPayments.filter((p) => p.status === 'REFUNDED').reduce((s, p) => s + (toMinorUnits(p.refundedAmount || p.amount) || 0), 0)
  );

  session.progress = {
    stage: 'COMPLETED',
    total: succeeded + failed + skipped,
    processed: succeeded + failed + skipped,
    succeeded,
    failed,
    skipped,
    lastCheckpointBatch: 1,
    startedAt: session.progress?.startedAt || new Date(),
    completedAt: new Date(),
    estimatedSecondsRemaining: 0,
    recentErrors,
  };
  session.reconciliationReport = {
    ...(session.reconciliationReport || {}),
    importedInvoicesCount: importedInvoices.length,
    importedPaymentsCount: importedPayments.filter((p) => p.status !== 'REFUNDED').length,
    importedRefundsCount: importedPayments.filter((p) => p.status === 'REFUNDED').length,
    importedInvoiceTotal,
    importedPaymentTotal,
    importedRefundTotal,
    importedOutstandingTotal,
    completedAt: new Date().toISOString(),
  };
  session.status = failed > 0 && succeeded > 0 ? 'PARTIALLY_COMPLETED' : failed > 0 ? 'FAILED' : 'COMPLETED';
  session.currentStep = 7;
  session.auditLogs.push({
    action: 'FINANCIAL_MIGRATION_EXECUTED',
    actorUserId,
    timestamp: new Date(),
    details: { succeeded, failed, skipped, importedInvoiceTotal, importedPaymentTotal, importedOutstandingTotal },
  });
  await session.save();
  return session;
};

/**
 * Checks if migrated invoices/payments have downstream non-migrated dependencies before rollback.
 */
const previewFinancialRollback = async ({ session }) => {
  const tenantId = session.tenantId;
  const [invoices, payments] = await Promise.all([
    Invoice.find({ tenantId, migrationSessionId: session._id }).lean(),
    Payment.find({ tenantId, migrationSessionId: session._id }).lean(),
  ]);

  const invIds = invoices.map((i) => i._id);
  const downstreamPayments = invIds.length > 0
    ? await Payment.find({
        tenantId,
        invoiceId: { $in: invIds },
        migrationSessionId: { $ne: session._id },
      }).lean()
    : [];

  const blockedInvoiceIds = new Set(downstreamPayments.map((p) => String(p.invoiceId)));
  const reversibleInvoices = invoices.filter((i) => !blockedInvoiceIds.has(String(i._id)));
  const blockedInvoices = invoices.filter((i) => blockedInvoiceIds.has(String(i._id)));

  return {
    sessionId: session._id,
    canFullyRollback: blockedInvoices.length === 0,
    reversibleInvoicesCount: reversibleInvoices.length,
    reversiblePaymentsCount: payments.length,
    blockedInvoicesCount: blockedInvoices.length,
    blockedReason:
      blockedInvoices.length > 0
        ? `${blockedInvoices.length} imported invoice(s) have subsequent GymOS payments or adjustments and cannot be deleted.`
        : '',
    reversibleInvoiceAmount: fromMinorUnits(reversibleInvoices.reduce((s, i) => s + (toMinorUnits(i.totalAmount) || 0), 0)),
    reversiblePaymentAmount: fromMinorUnits(payments.reduce((s, p) => s + (toMinorUnits(p.amount) || 0), 0)),
  };
};

const executeFinancialRollback = async ({ session, actorUserId }) => {
  const preview = await previewFinancialRollback({ session });
  if (!preview.canFullyRollback) {
    const err = new Error(preview.blockedReason);
    err.statusCode = 409;
    throw err;
  }
  const tenantId = session.tenantId;
  const [payRes, invRes] = await Promise.all([
    Payment.deleteMany({ tenantId, migrationSessionId: session._id }),
    Invoice.deleteMany({ tenantId, migrationSessionId: session._id }),
  ]);

  await MigrationStagingRecord.updateMany(
    { sessionId: session._id, tenantId, executionStatus: 'PROCESSED' },
    { $set: { executionStatus: 'ROLLED_BACK' } }
  );

  session.status = 'ROLLED_BACK';
  session.rollback = {
    rolledBackBy: actorUserId,
    rolledBackAt: new Date(),
    summary: {
      deletedPayments: payRes.deletedCount || 0,
      deletedInvoices: invRes.deletedCount || 0,
    },
  };
  session.auditLogs.push({
    action: 'FINANCIAL_MIGRATION_ROLLED_BACK',
    actorUserId,
    timestamp: new Date(),
    details: session.rollback.summary,
  });
  await session.save();
  return session;
};

module.exports = {
  FINANCIAL_CATEGORIES,
  parseMonetaryAmount,
  parseFinancialDate,
  normalizePaymentMethod,
  stageAndReconcileFinancialRows,
  buildFinancialPreviewSummary,
  executeFinancialSession,
  previewFinancialRollback,
  executeFinancialRollback,
};
