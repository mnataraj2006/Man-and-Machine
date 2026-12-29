const mongoose = require('mongoose');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Expense = require('../models/Expense');
const FinanceConfig = require('../models/FinanceConfig');
const FinanceCounter = require('../models/FinanceCounter');
const Branch = require('../models/Branch');
const Membership = require('../models/Membership');
const ClientProfile = require('../models/ClientProfile');
const TrainerBooking = require('../models/TrainerBooking');
const Notification = require('../models/Notification');
const { assertSameTenant } = require('../utils/tenantContext');

const IST_TIMEZONE = 'Asia/Kolkata';

// ==========================================
// 1. TIMEZONE-SAFE (Asia/Kolkata) DATE HELPERS
// ==========================================

const getKolkataParts = (input = new Date()) => {
  const date = input instanceof Date ? input : new Date(input);
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(safeDate); // YYYY-MM-DD
  const [year, month, day] = dateStr.split('-').map(Number);
  return { year, month, day, dateStr };
};

const getKolkataDayRange = (dateStrInput = null) => {
  const dateStr = dateStrInput || getKolkataParts().dateStr;
  return {
    dateStr,
    start: new Date(`${dateStr}T00:00:00+05:30`),
    end: new Date(`${dateStr}T23:59:59.999+05:30`),
  };
};

const addKolkataDays = (dateStr, deltaDays) => {
  const base = new Date(`${dateStr}T12:00:00+05:30`);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return getKolkataParts(base).dateStr;
};

const getKolkataMonthRange = (yearInput, monthInput) => {
  const nowParts = getKolkataParts();
  const year = yearInput || nowParts.year;
  const month = monthInput || nowParts.month;
  const mStr = String(month).padStart(2, '0');
  const start = new Date(`${year}-${mStr}-01T00:00:00+05:30`);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nmStr = String(nextMonth).padStart(2, '0');
  const nextStart = new Date(`${nextYear}-${nmStr}-01T00:00:00+05:30`);
  const end = new Date(nextStart.getTime() - 1);
  return { year, month, start, end };
};

const getKolkataYearRange = (yearInput) => {
  const year = yearInput || getKolkataParts().year;
  return {
    year,
    start: new Date(`${year}-01-01T00:00:00+05:30`),
    end: new Date(`${year}-12-31T23:59:59.999+05:30`),
  };
};

const resolveDailyRangeWindow = (range = 'last7days', startDate, endDate) => {
  const todayStr = getKolkataParts().dateStr;

  if (range === 'today') {
    return { ...getKolkataDayRange(todayStr), startDateStr: todayStr, endDateStr: todayStr };
  }
  if (range === 'yesterday') {
    const yStr = addKolkataDays(todayStr, -1);
    return { ...getKolkataDayRange(yStr), startDateStr: yStr, endDateStr: yStr };
  }
  if (range === 'last30days') {
    const startStr = addKolkataDays(todayStr, -29);
    return {
      start: new Date(`${startStr}T00:00:00+05:30`),
      end: new Date(`${todayStr}T23:59:59.999+05:30`),
      startDateStr: startStr,
      endDateStr: todayStr,
    };
  }
  if (range === 'custom' && startDate && endDate) {
    const startStr = startDate.slice(0, 10);
    const endStr = endDate.slice(0, 10);
    return {
      start: new Date(`${startStr}T00:00:00+05:30`),
      end: new Date(`${endStr}T23:59:59.999+05:30`),
      startDateStr: startStr,
      endDateStr: endStr,
    };
  }
  // Default: last7days
  const startStr = addKolkataDays(todayStr, -6);
  return {
    start: new Date(`${startStr}T00:00:00+05:30`),
    end: new Date(`${todayStr}T23:59:59.999+05:30`),
    startDateStr: startStr,
    endDateStr: todayStr,
  };
};

// ==========================================
// 2. BRANCH CODE & SEQUENTIAL NUMBERING
// ==========================================

const resolveBranchCode = async (branchId) => {
  if (!branchId) return 'GEN';
  const branch = await Branch.findById(branchId).select('code city name').lean();
  if (!branch) return 'GEN';
  if (branch.code && branch.code.trim()) {
    return branch.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  }
  const city = (branch.city || branch.name || 'GEN').toLowerCase();
  if (city.includes('kovilpatti')) return 'KVP';
  if (city.includes('karur')) return 'KAR';
  if (city.includes('sivakasi')) return 'SIV';
  return city.replace(/[^a-z0-9]/g, '').toUpperCase().slice(0, 3) || 'GEN';
};

const generateSequentialNumber = async ({
  kind = 'INVOICE',
  branchId,
  tenantId = null,
  date = new Date(),
  session = null,
}) => {
  let resolvedTenantId = tenantId || null;
  if (!resolvedTenantId && branchId && mongoose.Types.ObjectId.isValid(branchId)) {
    const brQuery = Branch.findById(branchId).select('tenantId');
    if (session) brQuery.session(session);
    const br = await brQuery.lean();
    resolvedTenantId = br?.tenantId || null;
  }

  const config = await FinanceConfig.getOrCreateConfig(resolvedTenantId);
  const branchCode = await resolveBranchCode(branchId);
  const { year } = getKolkataParts(date);

  let prefix = 'MM';
  if (kind === 'INVOICE') prefix = config.invoiceSettings?.prefix || 'MM';
  else if (kind === 'RECEIPT') prefix = config.invoiceSettings?.receiptPrefix || 'RCP';
  else if (kind === 'EXPENSE') prefix = config.invoiceSettings?.expensePrefix || 'EXP';

  const counterKey = `${kind}:${prefix}:${branchCode}:${year}`;
  let startSeed = Math.max(1, Number(config.invoiceSettings?.sequenceStart) || 1);
  const counterFilter = { tenantId: resolvedTenantId, key: counterKey };
  const opts = session ? { returnDocument: 'after', session } : { returnDocument: 'after' };

  let counter = await FinanceCounter.findOneAndUpdate(
    counterFilter,
    { $inc: { seq: 1 } },
    opts
  );

  if (!counter) {
    // Seed above any pre-existing/imported records for this tenant/prefix/branch/year
    const escapedPrefix = `${prefix}-${branchCode}-${year}-`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const numRegex = new RegExp(`^${escapedPrefix}(\\d+)$`);
    let existingMaxSeq = 0;
    if (kind === 'INVOICE') {
      const q = Invoice.findOne({ tenantId: resolvedTenantId, invoiceNumber: { $regex: numRegex } })
        .sort({ invoiceNumber: -1 })
        .select('invoiceNumber');
      if (session) q.session(session);
      const latest = await q.lean();
      const m = latest?.invoiceNumber?.match(numRegex);
      if (m) existingMaxSeq = parseInt(m[1], 10) || 0;
    } else if (kind === 'RECEIPT') {
      const q = Payment.findOne({ tenantId: resolvedTenantId, receiptNumber: { $regex: numRegex } })
        .sort({ receiptNumber: -1 })
        .select('receiptNumber');
      if (session) q.session(session);
      const latest = await q.lean();
      const m = latest?.receiptNumber?.match(numRegex);
      if (m) existingMaxSeq = parseInt(m[1], 10) || 0;
    }
    startSeed = Math.max(startSeed, existingMaxSeq + 1);

    try {
      const [created] = await FinanceCounter.create(
        [{ tenantId: resolvedTenantId, key: counterKey, seq: startSeed }],
        session ? { session } : {}
      );
      counter = created;
    } catch {
      counter = await FinanceCounter.findOneAndUpdate(
        counterFilter,
        { $inc: { seq: 1 } },
        opts
      );
    }
  }

  return `${prefix}-${branchCode}-${year}-${String(counter.seq).padStart(6, '0')}`;
};

const generateTransactionRef = (tag = 'FIN') => {
  return `TXN-${tag}-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
};

// ==========================================
// 3. INVOICE <-> PAYMENT RECONCILIATION
// ==========================================

const roundMoney = (val) => Math.max(0, Math.round((Number(val) || 0) * 100) / 100);

const recalculateInvoiceFromPayments = async (invoiceId, actorId = null, reason = '', { session = null } = {}) => {
  const qInv = Invoice.findById(invoiceId);
  if (session) qInv.session(session);
  const invoice = await qInv;
  if (!invoice) return null;

  const qPay = Payment.find({ invoiceId: invoice._id }).sort({ date: 1, createdAt: 1 });
  if (session) qPay.session(session);
  const linkedPayments = await qPay;

  const paidAmount = roundMoney(
    linkedPayments
      .filter((p) => p.status === 'PAID')
      .reduce((sum, p) => sum + Math.max(0, (Number(p.amount) || 0) - (Number(p.refundedAmount) || 0)), 0)
  );
  const refundedAmount = roundMoney(
    linkedPayments.reduce((sum, p) => {
      if (p.status === 'REFUNDED') {
        return sum + (Number(p.refundedAmount) || Number(p.amount) || 0);
      }
      return sum + (Number(p.refundedAmount) || 0);
    }, 0)
  );

  const oldStatus = invoice.status;
  invoice.paidAmount = paidAmount;
  invoice.refundedAmount = refundedAmount;
  invoice.balanceAmount = roundMoney(Math.max(0, invoice.totalAmount - paidAmount));

  const latestPaid = [...linkedPayments].reverse().find((p) => p.status === 'PAID');
  if (latestPaid) {
    invoice.paymentMethod = latestPaid.paymentMethod;
  }

  if (invoice.status !== 'CANCELLED') {
    if (refundedAmount > 0 && paidAmount === 0) {
      invoice.status = 'REFUNDED';
    } else if (invoice.totalAmount > 0 && paidAmount >= invoice.totalAmount) {
      invoice.status = 'PAID';
      invoice.balanceAmount = 0;
    } else if (invoice.totalAmount === 0 && paidAmount === 0 && linkedPayments.some((p) => p.status === 'PAID')) {
      invoice.status = 'PAID';
    } else if (paidAmount > 0 && invoice.balanceAmount > 0) {
      invoice.status = 'PARTIALLY_PAID';
    } else {
      invoice.status = 'PENDING';
    }
  }

  if (actorId && (oldStatus !== invoice.status || reason)) {
    invoice.updatedBy = actorId;
    invoice.auditLogs.push({
      action: 'INVOICE_RECALCULATED',
      oldStatus,
      newStatus: invoice.status,
      oldAmount: invoice.totalAmount,
      newAmount: invoice.paidAmount,
      reason: reason || `Reconciled payments (Paid: ₹${paidAmount}, Balance: ₹${invoice.balanceAmount})`,
      userId: actorId,
      timestamp: new Date(),
    });
  }

  await invoice.save(session ? { session } : {});

  // Sync linked Membership if invoice settles it
  if (invoice.membershipId && invoice.status === 'PAID') {
    const qMem = Membership.findById(invoice.membershipId);
    if (session) qMem.session(session);
    const mem = await qMem;
    if (mem && (mem.status === 'PENDING' || mem.status === 'PENDING_PAYMENT')) {
      mem.status = 'ACTIVE';
      await mem.save();
      const { syncClientProfileMembership } = require('../utils/membershipSync');
      const synced = await syncClientProfileMembership({ userId: mem.userId, clientProfileId: mem.clientProfileId });
      if (synced?.profile) {
        const { syncBiometricAccessForClient } = require('./membershipEligibilityService');
        await syncBiometricAccessForClient(synced.profile).catch(() => {});
      }
    }
  }

  // Sync linked TrainerBooking if settled
  if (invoice.trainerBookingId && invoice.status === 'PAID') {
    const booking = await TrainerBooking.findById(invoice.trainerBookingId);
    if (booking && booking.paymentStatus !== 'PAID') {
      booking.paymentStatus = 'PAID';
      booking.bookingStatus = 'CONFIRMED';
      await booking.save();
    }
  }

  return invoice;
};

/**
 * Generates an Invoice for a real billable transaction.
 * Reuses `existingPayment` if already created by existing client/admin flows so no duplicate Payments occur.
 */
const createInvoiceAndOptionalPayment = async ({
  tenantId = null,
  clientId,
  clientProfileId = null,
  branchId,
  membershipId = null,
  trainerBookingId = null,
  category = 'MEMBERSHIP_PURCHASE',
  description,
  items = [],
  subtotal,
  joiningFee = 0,
  discount = 0,
  additionalCharges = 0,
  taxRate = 0,
  taxAmount = 0,
  totalAmount,
  paidAmount = 0,
  paymentMethod = 'UPI',
  invoiceDate = new Date(),
  dueDate = null,
  referenceNumber = '',
  notes = '',
  createdBy = null,
  existingPayment = null,
  pendingApproval = false,
  pendingAmount = 0,
  session = null,
}) => {
  const resolvedTenantId =
    tenantId ||
    (branchId
      ? (await (session ? Branch.findById(branchId).select('tenantId').session(session) : Branch.findById(branchId).select('tenantId')).lean())?.tenantId || null
      : null);
  const config = await FinanceConfig.getOrCreateConfig(resolvedTenantId);
  const safeDate = invoiceDate ? new Date(invoiceDate) : new Date();

  const resolvedSubtotal = roundMoney(subtotal !== undefined ? subtotal : totalAmount || 0);
  const resolvedJoiningFee = roundMoney(joiningFee);
  const resolvedDiscount = roundMoney(discount);
  const resolvedAdditional = roundMoney(additionalCharges);

  const taxableBase = Math.max(0, resolvedSubtotal + resolvedJoiningFee + resolvedAdditional - resolvedDiscount);
  const resolvedTaxRate = roundMoney(taxRate);
  const resolvedTaxAmount =
    taxAmount !== undefined && taxAmount !== null && Number(taxAmount) > 0
      ? roundMoney(taxAmount)
      : resolvedTaxRate > 0
      ? roundMoney((taxableBase * resolvedTaxRate) / 100)
      : 0;

  const computedTotal =
    totalAmount !== undefined && totalAmount !== null
      ? roundMoney(totalAmount)
      : roundMoney(taxableBase + resolvedTaxAmount);

  const normalizedMethod = (existingPayment?.paymentMethod || paymentMethod || 'UPI').toUpperCase().trim();
  const isCashPendingApproval = Boolean(pendingApproval && normalizedMethod === 'CASH' && !existingPayment);

  let initialPaid = 0;
  if (existingPayment) {
    initialPaid = existingPayment.status === 'PAID' ? roundMoney(existingPayment.amount) : 0;
  } else if (isCashPendingApproval) {
    initialPaid = 0;
  } else {
    initialPaid = roundMoney(paidAmount);
  }

  if (initialPaid > computedTotal) {
    const err = new Error('Initial paid amount cannot exceed invoice total.');
    err.statusCode = 400;
    throw err;
  }
  const invoiceNumber = await generateSequentialNumber({
    kind: 'INVOICE',
    branchId,
    tenantId: resolvedTenantId,
    date: safeDate,
    session,
  });

  const defaultDueDays = Number(config.invoiceSettings?.defaultDueDays ?? 7);
  const resolvedDueDate =
    dueDate
      ? new Date(dueDate)
      : new Date(safeDate.getTime() + defaultDueDays * 24 * 60 * 60 * 1000);

  let status = 'PENDING';
  if (existingPayment?.status === 'REFUNDED') status = 'REFUNDED';
  else if (computedTotal > 0 && initialPaid >= computedTotal) status = 'PAID';
  else if (computedTotal === 0 && existingPayment?.status === 'PAID') status = 'PAID';
  else if (initialPaid > 0 && initialPaid < computedTotal) status = 'PARTIALLY_PAID';

  const balanceAmount = status === 'PAID' ? 0 : roundMoney(Math.max(0, computedTotal - initialPaid));

  const builtItems =
    items && items.length > 0
      ? items
      : [
          {
            title: description || 'Gym Service',
            itemType: category === 'PERSONAL_TRAINING' ? 'PERSONAL_TRAINING' : 'MEMBERSHIP',
            quantity: 1,
            unitPrice: resolvedSubtotal,
            amount: resolvedSubtotal,
          },
          ...(resolvedJoiningFee > 0
            ? [
                {
                  title: 'Joining Fee',
                  itemType: 'JOINING_FEE',
                  quantity: 1,
                  unitPrice: resolvedJoiningFee,
                  amount: resolvedJoiningFee,
                },
              ]
            : []),
          ...(resolvedDiscount > 0
            ? [
                {
                  title: 'Discount',
                  itemType: 'DISCOUNT',
                  quantity: 1,
                  unitPrice: -resolvedDiscount,
                  amount: -resolvedDiscount,
                },
              ]
            : []),
          ...(resolvedTaxAmount > 0
            ? [
                {
                  title: `GST (${resolvedTaxRate}%)`,
                  itemType: 'TAX',
                  quantity: 1,
                  unitPrice: resolvedTaxAmount,
                  amount: resolvedTaxAmount,
                },
              ]
            : []),
        ];

  const createOpts = session ? { session } : {};
  // Build authoritative server-side customerSnapshot so historical invoices retain
  // member identity even if the member profile is renamed, archived, or deleted later.
  let customerSnapshot = { name: '', memberId: '', phone: '' };
  try {
    const ClientProfileModel = require('../models/ClientProfile');
    const UserModel = require('../models/User');
    if (clientProfileId) {
      const q = ClientProfileModel.findOne({ _id: clientProfileId, tenantId: resolvedTenantId }).select('name clientId phone').lean();
      const prof = session ? await q.session(session) : await q;
      if (prof) {
        customerSnapshot = {
          name: String(prof.name || '').trim(),
          memberId: String(prof.clientId || '').trim(),
          phone: String(prof.phone || '').trim(),
        };
      }
    }
    if (!customerSnapshot.name && clientId) {
      const q = UserModel.findOne({ _id: clientId, tenantId: resolvedTenantId }).select('name phone').lean();
      const usr = session ? await q.session(session) : await q;
      if (usr) {
        customerSnapshot = {
          name: String(usr.name || '').trim(),
          memberId: customerSnapshot.memberId || '',
          phone: String(usr.phone || '').trim(),
        };
      }
    }
  } catch {
    // Non-blocking snapshot lookup; never abort financial invoice creation
  }

  const [invoice] = await Invoice.create(
    [
      {
        tenantId: resolvedTenantId,
        invoiceNumber,
        clientId,
        clientProfileId,
        customerSnapshot,
        membershipId,
        trainerBookingId,
        branchId,
        category,
        description: description || 'Membership & Gym Services',
        items: builtItems,
        subtotal: resolvedSubtotal,
        joiningFee: resolvedJoiningFee,
        discount: resolvedDiscount,
        additionalCharges: resolvedAdditional,
        taxRate: resolvedTaxRate,
        taxAmount: resolvedTaxAmount,
        totalAmount: computedTotal,
        paidAmount: initialPaid,
        refundedAmount: existingPayment?.status === 'REFUNDED' ? roundMoney(existingPayment.amount) : 0,
        balanceAmount,
        status,
        paymentMethod: normalizedMethod,
        invoiceDate: safeDate,
        dueDate: resolvedDueDate,
        notes: notes || '',
        createdBy,
        auditLogs: [
          {
            action: 'INVOICE_CREATED',
            oldAmount: null,
            newAmount: computedTotal,
            oldStatus: null,
            newStatus: status,
            reason: `Invoice ${invoiceNumber} generated`,
            userId: createdBy,
            timestamp: new Date(),
          },
        ],
      },
    ],
    createOpts
  );

  let linkedPayment = existingPayment;
  if (existingPayment) {
    existingPayment.invoiceId = invoice._id;
    if (membershipId && !existingPayment.membershipId) {
      existingPayment.membershipId = membershipId;
    }
    if (existingPayment.status === 'PAID' && !existingPayment.receiptNumber) {
      existingPayment.receiptNumber = await generateSequentialNumber({
        kind: 'RECEIPT',
        branchId,
        tenantId: resolvedTenantId,
        date: existingPayment.date || safeDate,
        session,
      });
    }
    await existingPayment.save(createOpts);
  } else if (isCashPendingApproval && computedTotal > 0) {
    const submittedCashAmount = pendingAmount > 0 ? Math.min(computedTotal, roundMoney(pendingAmount)) : computedTotal;
    const [createdCash] = await Payment.create(
      [
        {
          tenantId: resolvedTenantId,
          userId: clientId,
          clientProfileId,
          branchId,
          invoiceId: invoice._id,
          membershipId,
          transactionId: generateTransactionRef('CSH'),
          referenceNumber: referenceNumber || '',
          description: `${invoice.description} (${invoice.invoiceNumber})`,
          amount: submittedCashAmount,
          paymentMethod: 'CASH',
          status: 'PENDING_APPROVAL',
          date: safeDate,
          notes: notes || '',
          createdBy,
          auditLogs: [
            {
              action: 'CASH_PAYMENT_SUBMITTED',
              oldAmount: 0,
              newAmount: submittedCashAmount,
              oldStatus: null,
              newStatus: 'PENDING_APPROVAL',
              reason: `Cash payment submitted at desk for ${invoice.invoiceNumber} — awaiting Admin approval`,
              userId: createdBy,
              timestamp: new Date(),
            },
          ],
        },
      ],
      createOpts
    );
    linkedPayment = createdCash;
  } else if (initialPaid > 0) {
    const receiptNumber = await generateSequentialNumber({
      kind: 'RECEIPT',
      branchId,
      tenantId: resolvedTenantId,
      date: safeDate,
      session,
    });
    const [createdPay] = await Payment.create(
      [
        {
          tenantId: resolvedTenantId,
          userId: clientId,
          clientProfileId,
          branchId,
          invoiceId: invoice._id,
          membershipId,
          transactionId: generateTransactionRef('INV'),
          receiptNumber,
          referenceNumber: referenceNumber || '',
          description: `${invoice.description} (${invoice.invoiceNumber})`,
          amount: initialPaid,
          paymentMethod: normalizedMethod,
          status: 'PAID',
          date: safeDate,
          notes: notes || '',
          createdBy,
          auditLogs: [
            {
              action: 'PAYMENT_RECORDED',
              oldAmount: 0,
              newAmount: initialPaid,
              oldStatus: null,
              newStatus: 'PAID',
              reason: `Payment against ${invoice.invoiceNumber}`,
              userId: createdBy,
              timestamp: new Date(),
            },
          ],
        },
      ],
      createOpts
    );
    linkedPayment = createdPay;
  }

  return { invoice, payment: linkedPayment };
};

const MAX_TX_RETRIES = 3;

const isRetryableTransactionError = (err) => {
  if (!err) return false;
  if (typeof err.hasErrorLabel === 'function' && err.hasErrorLabel('TransientTransactionError')) return true;
  if (err.code === 112 || err.codeName === 'WriteConflict') return true;
  return false;
};

/**
 * Records a partial or full payment against an existing Invoice and generates a Receipt.
 * Uses a MongoDB transaction with bounded transient-conflict retries to prevent overpayments
 * and lost updates under concurrent payment submissions.
 */
const recordPaymentOnInvoice = async (
  invoiceId,
  { amount, paymentMethod = 'UPI', paymentDate = new Date(), referenceNumber = '', notes = '', createdBy }
) => {
  const payAmount = roundMoney(amount);
  if (payAmount <= 0) {
    const err = new Error('Payment amount must be greater than zero.');
    err.statusCode = 400;
    throw err;
  }

  let lastError;
  for (let attempt = 1; attempt <= MAX_TX_RETRIES; attempt++) {
    const session = await mongoose.startSession();
    try {
      let txResult;
      await session.withTransaction(async () => {
        const invoice = await Invoice.findById(invoiceId).session(session);
        if (!invoice) {
          const err = new Error('Invoice not found.');
          err.statusCode = 404;
          throw err;
        }

        if (invoice.status === 'CANCELLED' || invoice.status === 'REFUNDED') {
          const err = new Error(`Cannot record payment on a ${invoice.status.toLowerCase()} invoice.`);
          err.statusCode = 400;
          throw err;
        }

        if (payAmount > roundMoney(invoice.balanceAmount)) {
          const err = new Error(
            `Payment amount (₹${payAmount}) cannot exceed outstanding balance (₹${invoice.balanceAmount}).`
          );
          err.statusCode = 409;
          err.code = 'PAYMENT_EXCEEDS_BALANCE';
          throw err;
        }

        const safeDate = paymentDate ? new Date(paymentDate) : new Date();
        const normalizedMethod = (paymentMethod || 'UPI').toUpperCase().trim();
        const receiptNumber = await generateSequentialNumber({
          kind: 'RECEIPT',
          branchId: invoice.branchId,
          date: safeDate,
          session,
        });

        const [payment] = await Payment.create(
          [
            {
              tenantId: invoice.tenantId,
              userId: invoice.clientId,
              clientProfileId: invoice.clientProfileId || null,
              branchId: invoice.branchId,
              invoiceId: invoice._id,
              membershipId: invoice.membershipId,
              transactionId: generateTransactionRef('RCP'),
              receiptNumber,
              referenceNumber: (referenceNumber || '').trim(),
              description: `Payment for ${invoice.invoiceNumber}: ${invoice.description}`,
              amount: payAmount,
              paymentMethod: normalizedMethod,
              status: 'PAID',
              date: safeDate,
              notes: (notes || '').trim(),
              createdBy,
              auditLogs: [
                {
                  action: 'PAYMENT_RECORDED',
                  oldAmount: 0,
                  newAmount: payAmount,
                  oldStatus: null,
                  newStatus: 'PAID',
                  reason: notes || `Settlement against ${invoice.invoiceNumber}`,
                  userId: createdBy,
                  timestamp: new Date(),
                },
              ],
            },
          ],
          { session }
        );

        if (payAmount >= invoice.balanceAmount) {
          await Payment.deleteMany(
            {
              invoiceId: invoice._id,
              status: 'PENDING',
              receiptNumber: { $in: [null, '', undefined] },
            },
            { session }
          );
        }

        const updatedInvoice = await recalculateInvoiceFromPayments(
          invoice._id,
          createdBy,
          `Recorded payment ₹${payAmount} via ${normalizedMethod} (${receiptNumber})`,
          { session }
        );

        txResult = { invoice: updatedInvoice, payment };
      });
      return txResult;
    } catch (err) {
      lastError = err;
      if (attempt < MAX_TX_RETRIES && isRetryableTransactionError(err)) {
        await new Promise((r) => setTimeout(r, 25 * attempt));
        continue;
      }
      throw err;
    } finally {
      await session.endSession().catch(() => {});
    }
  }
  throw lastError;
};

/**
 * Idempotent migration of legacy Payment records (that lack an invoiceId) and billable Memberships
 * so existing MongoDB records appear accurately inside Finance without duplicating anything.
 */
const syncPromisesByTenant = new Map();
const ensureLegacyInvoicesSynced = async (tenantId = null) => {
  if (!tenantId) {
    // Refuse unscoped cross-tenant legacy sync
    return;
  }
  const key = String(tenantId);
  if (syncPromisesByTenant.has(key)) return syncPromisesByTenant.get(key);

  const p = (async () => {
    try {
      const tenantFilter = { tenantId };
      // 1. Sync unlinked Payments -> Invoices (strictly tenant-scoped)
      const unlinkedPayments = await Payment.find({
        ...tenantFilter,
        invoiceId: null,
        status: { $in: ['PAID', 'PENDING', 'REFUNDED'] },
      }).sort({ date: 1, createdAt: 1 });

      for (const pay of unlinkedPayments) {
        const linkedMem = await Membership.findOne({ ...tenantFilter, paymentId: pay._id }).lean();
        const linkedBooking = await TrainerBooking.findOne({ ...tenantFilter, paymentId: pay._id }).lean();

        const total = roundMoney(linkedMem?.finalAmount || pay.amount || 0);
        const subtotal = roundMoney(linkedMem?.basePrice || total);
        const joiningFee = roundMoney(linkedMem?.joiningFee || 0);
        let discount = 0;
        if (linkedMem?.discountType === 'FIXED') discount = roundMoney(linkedMem.discountValue);
        else if (linkedMem?.discountType === 'PERCENTAGE') {
          discount = roundMoney(((subtotal + joiningFee) * (linkedMem.discountValue || 0)) / 100);
        }

        const category = linkedBooking
          ? 'PERSONAL_TRAINING'
          : linkedMem
          ? 'MEMBERSHIP_PURCHASE'
          : 'OTHER_SERVICE';

        await createInvoiceAndOptionalPayment({
          tenantId,
          clientId: pay.userId,
          clientProfileId: pay.clientProfileId || linkedMem?.clientProfileId || null,
          branchId: pay.branchId,
          membershipId: linkedMem?._id || null,
          trainerBookingId: linkedBooking?._id || null,
          category,
          description: pay.description,
          subtotal,
          joiningFee,
          discount,
          totalAmount: total || roundMoney(pay.amount),
          paymentMethod: pay.paymentMethod,
          invoiceDate: pay.date || pay.createdAt,
          existingPayment: pay,
        });
      }

      // 2. Sync historical paid/active Memberships (strictly tenant-scoped)
      const linkedMembershipIds = await Invoice.distinct('membershipId', {
        ...tenantFilter,
        membershipId: { $ne: null },
      });
      const legacyMemberships = await Membership.find({
        ...tenantFilter,
        _id: { $nin: linkedMembershipIds },
        paymentId: null,
        $or: [{ finalAmount: { $gt: 0 } }, { amount: { $gt: 0 } }],
      }).sort({ createdAt: 1 });

      for (const m of legacyMemberships) {
        const total = roundMoney(m.finalAmount || m.amount || 0);
        if (total <= 0) continue;

        const subtotal = roundMoney(m.basePrice || total);
        const joiningFee = roundMoney(m.joiningFee || 0);
        let discount = 0;
        if (m.discountType === 'FIXED') discount = roundMoney(m.discountValue);
        else if (m.discountType === 'PERCENTAGE') {
          discount = roundMoney(((subtotal + joiningFee) * (m.discountValue || 0)) / 100);
        }

        const isPaid = m.status === 'ACTIVE' || m.status === 'EXPIRED' || m.status === 'PAUSED';
        const { payment } = await createInvoiceAndOptionalPayment({
          tenantId,
          clientId: m.userId,
          clientProfileId: m.clientProfileId || null,
          branchId: m.branchId,
          membershipId: m._id,
          category: 'MEMBERSHIP_PURCHASE',
          description: `Membership: ${m.planName}`,
          subtotal,
          joiningFee,
          discount,
          totalAmount: total,
          paidAmount: isPaid ? total : 0,
          paymentMethod: m.paymentMethod || 'UPI',
          invoiceDate: m.startDate || m.createdAt,
          createdBy: m.assignedBy || null,
        });

        if (payment) {
          m.paymentId = payment._id;
          await m.save();
        }
      }
    } finally {
      syncPromisesByTenant.delete(key);
    }
  })();

  syncPromisesByTenant.set(key, p);
  return p;
};

// ==========================================
// 4. FINANCIAL CALCULATIONS & REPORTING
// ==========================================

const buildBranchFilter = (branchId) => {
  if (!branchId || branchId === 'ALL' || branchId === 'all') return {};
  if (mongoose.Types.ObjectId.isValid(branchId)) {
    return { branchId: new mongoose.Types.ObjectId(branchId) };
  }
  return {};
};

const computeFinanceSummary = async ({ tenantId = null, branchId = 'ALL', startDate = null, endDate = null, sourceOrigin = 'ALL' } = {}) => {
  if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId)) {
    const err = new Error('Tenant context is required for finance summary');
    err.statusCode = 403;
    throw err;
  }

  if (process.env.ENABLE_LEGACY_INVOICE_SYNC === 'true') {
    await ensureLegacyInvoicesSynced();
  }

  const tenantObjectId = new mongoose.Types.ObjectId(tenantId);
  const originUpper = String(sourceOrigin || 'ALL').toUpperCase();
  const originMatch =
    originUpper === 'MIGRATED'
      ? { sourceOrigin: 'MIGRATED' }
      : originUpper === 'GYMOS'
        ? { sourceOrigin: { $ne: 'MIGRATED' } }
        : {};
  const branchFilter = {
    tenantId: tenantObjectId,
    ...buildBranchFilter(branchId),
  };
  const financeEntityFilter = {
    ...branchFilter,
    ...originMatch,
  };
  const { dateStr: todayStr, year: currentYear, month: currentMonth } = getKolkataParts();
  const todayRange = getKolkataDayRange(todayStr);
  const monthRange = getKolkataMonthRange(currentYear, currentMonth);
  const yearRange = getKolkataYearRange(currentYear);

  const periodMatch = {};
  if (startDate || endDate) {
    periodMatch.$gte = startDate ? new Date(`${startDate.slice(0, 10)}T00:00:00+05:30`) : new Date(0);
    periodMatch.$lte = endDate ? new Date(`${endDate.slice(0, 10)}T23:59:59.999+05:30`) : new Date();
  }

  const paymentDateCond = Object.keys(periodMatch).length ? { date: periodMatch } : {};
  const invoiceDateCond = Object.keys(periodMatch).length ? { invoiceDate: periodMatch } : {};
  const expenseDateCond = Object.keys(periodMatch).length ? { expenseDate: periodMatch } : {};

  // Consolidated DB-side aggregations (zero full-collection JS reductions or N+1 branch loops)
  const [
    paymentAgg,
    invoiceAgg,
    expenseAgg,
    branches,
    config,
    outstandingList,
  ] = await Promise.all([
    Payment.aggregate([
      { $match: financeEntityFilter },
      { $project: { branchId: 1, status: 1, paymentMethod: 1, amount: 1, date: 1 } },
      {
        $facet: {
          todayCollection: [
            { $match: { status: 'PAID', date: { $gte: todayRange.start, $lte: todayRange.end } } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          thisMonthCollection: [
            { $match: { status: 'PAID', date: { $gte: monthRange.start, $lte: monthRange.end } } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          thisYearCollection: [
            { $match: { status: 'PAID', date: { $gte: yearRange.start, $lte: yearRange.end } } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          collectedRevenue: [
            { $match: { status: 'PAID', ...paymentDateCond } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          refunds: [
            { $match: { status: 'REFUNDED', ...paymentDateCond } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          todayRefunds: [
            { $match: { status: 'REFUNDED', date: { $gte: todayRange.start, $lte: todayRange.end } } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          thisMonthRefunds: [
            { $match: { status: 'REFUNDED', date: { $gte: monthRange.start, $lte: monthRange.end } } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          cashSummary: [
            { $match: { paymentMethod: 'CASH', status: { $in: ['PENDING_APPROVAL', 'PAID', 'REJECTED'] }, ...paymentDateCond } },
            { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          methodPeriod: [
            { $match: { status: 'PAID', ...paymentDateCond } },
            { $group: { _id: { $toUpper: { $ifNull: ['$paymentMethod', 'OTHER'] } }, count: { $sum: 1 }, amount: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          methodToday: [
            { $match: { status: 'PAID', date: { $gte: todayRange.start, $lte: todayRange.end } } },
            { $group: { _id: { $toUpper: { $ifNull: ['$paymentMethod', 'OTHER'] } }, todayAmount: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          branchPaid: [
            { $match: { status: 'PAID', ...paymentDateCond } },
            { $group: { _id: '$branchId', total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          branchRefunds: [
            { $match: { status: 'REFUNDED', ...paymentDateCond } },
            { $group: { _id: '$branchId', total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
        },
      },
    ]),
    Invoice.aggregate([
      { $match: financeEntityFilter },
      { $project: { branchId: 1, status: 1, totalAmount: 1, balanceAmount: 1, invoiceDate: 1 } },
      {
        $facet: {
          activeSummary: [
            { $match: { status: { $nin: ['CANCELLED', 'REFUNDED'] }, ...invoiceDateCond } },
            { $group: { _id: null, count: { $sum: 1 }, total: { $sum: { $ifNull: ['$totalAmount', 0] } } } },
          ],
          pendingSummary: [
            { $match: { status: { $in: ['PENDING', 'PARTIALLY_PAID'] }, balanceAmount: { $gt: 0 } } },
            { $group: { _id: null, count: { $sum: 1 }, total: { $sum: { $ifNull: ['$balanceAmount', 0] } } } },
          ],
          branchActive: [
            { $match: { status: { $nin: ['CANCELLED', 'REFUNDED'] }, ...invoiceDateCond } },
            { $group: { _id: '$branchId', count: { $sum: 1 }, total: { $sum: { $ifNull: ['$totalAmount', 0] } } } },
          ],
          branchPending: [
            { $match: { status: { $in: ['PENDING', 'PARTIALLY_PAID'] }, balanceAmount: { $gt: 0 } } },
            { $group: { _id: '$branchId', total: { $sum: { $ifNull: ['$balanceAmount', 0] } } } },
          ],
        },
      },
    ]),
    Expense.aggregate([
      { $match: { ...branchFilter, status: 'ACTIVE' } },
      { $project: { branchId: 1, amount: 1, expenseDate: 1 } },
      {
        $facet: {
          totalExpenses: [
            { $match: expenseDateCond },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          monthExpenses: [
            { $match: { expenseDate: { $gte: monthRange.start, $lte: monthRange.end } } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          yearExpenses: [
            { $match: { expenseDate: { $gte: yearRange.start, $lte: yearRange.end } } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          todayExpenses: [
            { $match: { expenseDate: { $gte: todayRange.start, $lte: todayRange.end } } },
            { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
          branchExpenses: [
            { $match: expenseDateCond },
            { $group: { _id: '$branchId', total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ],
        },
      },
    ]),
    Branch.find({
      tenantId: tenantObjectId,
      isActive: true,
      ...(branchFilter.branchId ? { _id: branchFilter.branchId } : {}),
    })
      .select('name city')
      .lean(),
    FinanceConfig.getOrCreateConfig(tenantObjectId),
    Invoice.find({
      ...branchFilter,
      status: { $in: ['PENDING', 'PARTIALLY_PAID'] },
      balanceAmount: { $gt: 0 },
    })
      .sort({ dueDate: 1, invoiceDate: -1 })
      .limit(50)
      .select('invoiceNumber clientId branchId totalAmount paidAmount balanceAmount status dueDate invoiceDate description')
      .populate('clientId', 'name email phone')
      .populate('branchId', 'name city code')
      .lean(),
  ]);

  const pF = paymentAgg[0] || {};
  const iF = invoiceAgg[0] || {};
  const eF = expenseAgg[0] || {};

  const todayCollection = roundMoney(pF.todayCollection?.[0]?.total || 0);
  const thisMonthCollection = roundMoney(pF.thisMonthCollection?.[0]?.total || 0);
  const thisYearCollection = roundMoney(pF.thisYearCollection?.[0]?.total || 0);
  const collectedRevenue = roundMoney(pF.collectedRevenue?.[0]?.total || 0);
  const refunds = roundMoney(pF.refunds?.[0]?.total || 0);
  const todayRefunds = roundMoney(pF.todayRefunds?.[0]?.total || 0);
  const thisMonthRefunds = roundMoney(pF.thisMonthRefunds?.[0]?.total || 0);
  const netCollections = roundMoney(collectedRevenue - refunds);

  const grossRevenue = roundMoney(iF.activeSummary?.[0]?.total || 0);
  const totalInvoices = iF.activeSummary?.[0]?.count || 0;
  const pendingBalance = roundMoney(iF.pendingSummary?.[0]?.total || 0);
  const pendingInvoicesCount = iF.pendingSummary?.[0]?.count || 0;

  const totalExpenses = roundMoney(eF.totalExpenses?.[0]?.total || 0);
  const monthExpenses = roundMoney(eF.monthExpenses?.[0]?.total || 0);
  const yearExpenses = roundMoney(eF.yearExpenses?.[0]?.total || 0);
  const todayExpenses = roundMoney(eF.todayExpenses?.[0]?.total || 0);

  const netRevenue = roundMoney(collectedRevenue - refunds - totalExpenses);
  const monthNetRevenue = roundMoney(thisMonthCollection - thisMonthRefunds - monthExpenses);
  const todayNetRevenue = roundMoney(todayCollection - todayRefunds - todayExpenses);

  const methodTotalsMap = {};
  for (const m of pF.methodPeriod || []) {
    methodTotalsMap[m._id] = { code: m._id, count: m.count || 0, amount: roundMoney(m.amount || 0), todayAmount: 0 };
  }
  for (const m of pF.methodToday || []) {
    if (!methodTotalsMap[m._id]) methodTotalsMap[m._id] = { code: m._id, count: 0, amount: 0, todayAmount: 0 };
    methodTotalsMap[m._id].todayAmount = roundMoney(m.todayAmount || 0);
  }
  const labelLookup = {};
  for (const pm of config.paymentMethods || []) {
    labelLookup[pm.code] = pm.label;
  }
  const paymentMethodBreakdown = Object.values(methodTotalsMap).map((m) => ({
    ...m,
    label: labelLookup[m.code] || m.code,
  }));

  const bPaidMap = new Map((pF.branchPaid || []).map((x) => [String(x._id), roundMoney(x.total || 0)]));
  const bRefMap = new Map((pF.branchRefunds || []).map((x) => [String(x._id), roundMoney(x.total || 0)]));
  const bActMap = new Map((iF.branchActive || []).map((x) => [String(x._id), x]));
  const bPendMap = new Map((iF.branchPending || []).map((x) => [String(x._id), roundMoney(x.total || 0)]));
  const bExpMap = new Map((eF.branchExpenses || []).map((x) => [String(x._id), roundMoney(x.total || 0)]));

  const branchBreakdown = branches.map((b) => {
    const bid = String(b._id);
    const bCollected = bPaidMap.get(bid) || 0;
    const bRefundAmt = bRefMap.get(bid) || 0;
    const bExpenseAmt = bExpMap.get(bid) || 0;
    const bAct = bActMap.get(bid);
    return {
      branchId: b._id,
      city: b.city,
      name: b.name,
      invoiceCount: bAct?.count || 0,
      grossRevenue: roundMoney(bAct?.total || 0),
      collectedRevenue: bCollected,
      refunds: bRefundAmt,
      outstanding: bPendMap.get(bid) || 0,
      expenses: bExpenseAmt,
      netRevenue: roundMoney(bCollected - bRefundAmt - bExpenseAmt),
    };
  });

  const cashByStatus = new Map((pF.cashSummary || []).map((c) => [c._id, c]));
  const pendCash = cashByStatus.get('PENDING_APPROVAL') || { count: 0, amount: 0 };
  const appCash = cashByStatus.get('PAID') || { count: 0, amount: 0 };
  const rejCash = cashByStatus.get('REJECTED') || { count: 0, amount: 0 };

  return {
    todayDate: todayStr,
    todayCollection,
    thisMonthCollection,
    thisYearCollection,
    grossRevenue,
    collectedRevenue,
    netCollections,
    pendingBalance,
    refunds,
    todayRefunds,
    thisMonthRefunds,
    totalExpenses,
    todayExpenses,
    monthExpenses,
    yearExpenses,
    netRevenue,
    monthNetRevenue,
    todayNetRevenue,
    totalInvoices,
    pendingInvoicesCount,
    paymentMethodBreakdown,
    branchBreakdown,
    outstandingInvoices: outstandingList,
    cashApprovalSummary: {
      pendingCashCount: pendCash.count,
      pendingCashAmount: roundMoney(pendCash.amount),
      approvedCashCount: appCash.count,
      approvedCashAmount: roundMoney(appCash.amount),
      rejectedCashCount: rejCash.count,
      rejectedCashAmount: roundMoney(rejCash.amount),
    },
  };
};

const enforceCashPaymentBranchAccess = (adminUser, paymentBranchId) => {
  const adminBranchId = adminUser?.branchId?._id || adminUser?.branchId || null;
  if (adminBranchId && paymentBranchId && String(adminBranchId) !== String(paymentBranchId)) {
    const err = new Error('Access denied: you are not authorized to approve or reject cash payments for another branch.');
    err.statusCode = 403;
    throw err;
  }
};

/**
 * Atomically approves a PENDING_APPROVAL cash payment, generates its official receipt,
 * finalizes its linked invoice, and activates the linked membership.
 */
const approveCashPayment = async (paymentId, adminUser, { notes = '' } = {}) => {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    const err = new Error('Invalid payment ID.');
    err.statusCode = 400;
    throw err;
  }

  const existing = await Payment.findById(paymentId);
  if (!existing) {
    const err = new Error('Cash payment record not found.');
    err.statusCode = 404;
    throw err;
  }

  if ((existing.paymentMethod || '').toUpperCase() !== 'CASH') {
    const err = new Error('Only CASH payments can be processed through the cash approval workflow.');
    err.statusCode = 400;
    throw err;
  }

  enforceCashPaymentBranchAccess(adminUser, existing.branchId);
  assertSameTenant(adminUser, existing.tenantId, 'Payment');

  if (existing.status !== 'PENDING_APPROVAL') {
    const err = new Error(`Cash payment has already been processed (current status: ${existing.status}).`);
    err.statusCode = 409;
    throw err;
  }

  if (Number(existing.amount) <= 0) {
    const err = new Error('Invalid cash payment amount.');
    err.statusCode = 400;
    throw err;
  }

  // Validate linked membership eligibility before transitioning
  let membership = null;
  if (existing.membershipId) {
    membership = await Membership.findById(existing.membershipId);
    if (!membership) {
      const err = new Error('Associated membership record no longer exists.');
      err.statusCode = 404;
      throw err;
    }
    if (!['PENDING_PAYMENT', 'PENDING'].includes(membership.status)) {
      const err = new Error(`Associated membership is not eligible for activation (status: ${membership.status}).`);
      err.statusCode = 409;
      throw err;
    }
  }

  const now = new Date();
  const receiptNumber =
    existing.receiptNumber ||
    (await generateSequentialNumber({
      kind: 'RECEIPT',
      branchId: existing.branchId,
      date: existing.date || now,
    }));

  // Atomic state transition: only one concurrent Admin approval can succeed
  const updatedPayment = await Payment.findOneAndUpdate(
    {
      _id: paymentId,
      status: 'PENDING_APPROVAL',
      paymentMethod: 'CASH',
    },
    {
      $set: {
        status: 'PAID',
        receiptNumber,
        approvedBy: adminUser?._id || null,
        approvedAt: now,
        updatedBy: adminUser?._id || null,
        ...(notes ? { notes: notes.trim() } : {}),
      },
      $push: {
        auditLogs: {
          action: 'CASH_PAYMENT_APPROVED',
          oldAmount: existing.amount,
          newAmount: existing.amount,
          oldStatus: 'PENDING_APPROVAL',
          newStatus: 'PAID',
          reason: notes?.trim() || 'Cash payment verified and approved by Admin',
          userId: adminUser?._id || null,
          timestamp: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updatedPayment) {
    const err = new Error('Cash payment was already approved or rejected by another administrator.');
    err.statusCode = 409;
    throw err;
  }

  let updatedInvoice = null;
  if (updatedPayment.invoiceId) {
    updatedInvoice = await recalculateInvoiceFromPayments(
      updatedPayment.invoiceId,
      adminUser?._id || null,
      `Cash payment ${updatedPayment.transactionId} approved by Admin`
    );
  }

  if (membership) {
    const refreshedMem = await Membership.findById(membership._id);
    if (refreshedMem && ['PENDING_PAYMENT', 'PENDING'].includes(refreshedMem.status)) {
      refreshedMem.status = 'ACTIVE';
      await refreshedMem.save();
    }
    const { syncClientProfileMembership } = require('../utils/membershipSync');
    const synced = await syncClientProfileMembership({
      userId: membership.userId || null,
      clientProfileId: membership.clientProfileId || null,
    });
    if (synced?.profile) {
      const { syncBiometricAccessForClient } = require('./membershipEligibilityService');
      await syncBiometricAccessForClient(synced.profile).catch(() => {});
    }
    membership = await Membership.findById(membership._id);
  }

  return {
    payment: updatedPayment,
    invoice: updatedInvoice,
    membership,
  };
};

/**
 * Atomically rejects a PENDING_APPROVAL cash payment while preserving the audit trail
 * and keeping the associated membership inactive.
 */
const rejectCashPayment = async (paymentId, adminUser, { reason = '' } = {}) => {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    const err = new Error('Invalid payment ID.');
    err.statusCode = 400;
    throw err;
  }

  const trimmedReason = String(reason || '').trim();
  if (!trimmedReason) {
    const err = new Error('A rejection reason is required when rejecting a cash payment.');
    err.statusCode = 400;
    throw err;
  }

  const existing = await Payment.findById(paymentId);
  if (!existing) {
    const err = new Error('Cash payment record not found.');
    err.statusCode = 404;
    throw err;
  }

  if ((existing.paymentMethod || '').toUpperCase() !== 'CASH') {
    const err = new Error('Only CASH payments can be processed through the cash approval workflow.');
    err.statusCode = 400;
    throw err;
  }

  enforceCashPaymentBranchAccess(adminUser, existing.branchId);
  assertSameTenant(adminUser, existing.tenantId, 'Payment');

  if (existing.status !== 'PENDING_APPROVAL') {
    const err = new Error(`Cash payment has already been processed (current status: ${existing.status}).`);
    err.statusCode = 409;
    throw err;
  }

  const now = new Date();
  const updatedPayment = await Payment.findOneAndUpdate(
    {
      _id: paymentId,
      status: 'PENDING_APPROVAL',
      paymentMethod: 'CASH',
    },
    {
      $set: {
        status: 'REJECTED',
        rejectedBy: adminUser?._id || null,
        rejectedAt: now,
        rejectionReason: trimmedReason,
        updatedBy: adminUser?._id || null,
      },
      $push: {
        auditLogs: {
          action: 'CASH_PAYMENT_REJECTED',
          oldAmount: existing.amount,
          newAmount: existing.amount,
          oldStatus: 'PENDING_APPROVAL',
          newStatus: 'REJECTED',
          reason: trimmedReason,
          userId: adminUser?._id || null,
          timestamp: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updatedPayment) {
    const err = new Error('Cash payment was already approved or rejected by another administrator.');
    err.statusCode = 409;
    throw err;
  }

  const membership = updatedPayment.membershipId
    ? await Membership.findById(updatedPayment.membershipId)
    : null;

  return {
    payment: updatedPayment,
    membership,
  };
};

module.exports = {
  IST_TIMEZONE,
  getKolkataParts,
  getKolkataDayRange,
  addKolkataDays,
  getKolkataMonthRange,
  getKolkataYearRange,
  resolveDailyRangeWindow,
  resolveBranchCode,
  generateSequentialNumber,
  generateTransactionRef,
  roundMoney,
  recalculateInvoiceFromPayments,
  createInvoiceAndOptionalPayment,
  recordPaymentOnInvoice,
  ensureLegacyInvoicesSynced,
  computeFinanceSummary,
  approveCashPayment,
  rejectCashPayment,
};
