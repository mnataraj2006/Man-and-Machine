const mongoose = require('mongoose');
const InvoiceTemplate = require('../models/InvoiceTemplate');
const PrinterProfile = require('../models/PrinterProfile');

const getTenantId = (req) => req.user?.tenantId?._id || req.user?.tenantId || null;

const DEFAULT_SECTIONS = [
  { id: 'sec-header', type: 'GYM_HEADER', label: 'Gym Header', visible: true, align: 'center', spacingTopMm: 0, spacingBottomMm: 3 },
  { id: 'sec-div-1', type: 'DIVIDER', label: 'Divider', visible: true, align: 'center', spacingTopMm: 1, spacingBottomMm: 1 },
  { id: 'sec-meta', type: 'INVOICE_META', label: 'Invoice Details', visible: true, align: 'left', spacingTopMm: 2, spacingBottomMm: 2 },
  { id: 'sec-member', type: 'MEMBER_INFO', label: 'Member Details', visible: true, align: 'left', spacingTopMm: 2, spacingBottomMm: 2 },
  { id: 'sec-membership', type: 'MEMBERSHIP_INFO', label: 'Membership Info', visible: true, align: 'left', spacingTopMm: 1, spacingBottomMm: 2 },
  { id: 'sec-items', type: 'LINE_ITEMS', label: 'Line Items Table', visible: true, align: 'left', spacingTopMm: 2, spacingBottomMm: 2 },
  { id: 'sec-totals', type: 'TOTALS', label: 'Totals & Balance', visible: true, align: 'right', spacingTopMm: 2, spacingBottomMm: 2 },
  { id: 'sec-payment', type: 'PAYMENT_INFO', label: 'Payment Info', visible: true, align: 'left', spacingTopMm: 1, spacingBottomMm: 2 },
  { id: 'sec-notes', type: 'NOTES', label: 'Notes', visible: false, align: 'left', spacingTopMm: 1, spacingBottomMm: 1 },
  { id: 'sec-sign', type: 'SIGNATURE', label: 'Signature', visible: false, align: 'right', spacingTopMm: 6, spacingBottomMm: 2 },
  { id: 'sec-footer', type: 'FOOTER', label: 'Footer', visible: true, align: 'center', spacingTopMm: 3, spacingBottomMm: 0 },
];

const BUILT_IN_TEMPLATES = [
  {
    builtInKey: 'CLASSIC_INVOICE',
    name: 'Classic Invoice',
    description: 'Balanced, clean invoice layout ideal for custom 150×180 mm, A5, and A4 paper.',
    style: { logoWidthMm: 32, borderThicknessPx: 1, cellPaddingMm: 2, sectionGapMm: 3, dividerStyle: 'solid' },
    sections: DEFAULT_SECTIONS,
  },
  {
    builtInKey: 'MODERN_BUSINESS',
    name: 'Modern Business Invoice',
    description: 'Structured business header with crisp borders and prominent totals.',
    style: { logoWidthMm: 36, borderThicknessPx: 1.5, cellPaddingMm: 2.2, sectionGapMm: 3, dividerStyle: 'solid' },
    sections: DEFAULT_SECTIONS,
  },
  {
    builtInKey: 'COMPACT_RECEIPT',
    name: 'Compact Membership Receipt',
    description: 'Space-efficient layout for everyday membership billing and renewals.',
    style: { logoWidthMm: 26, borderThicknessPx: 1, cellPaddingMm: 1.5, sectionGapMm: 2, dividerStyle: 'dashed' },
    sections: DEFAULT_SECTIONS,
  },
  {
    builtInKey: 'DETAILED_MEMBERSHIP',
    name: 'Detailed Membership Invoice',
    description: 'Includes full membership dates, payment method, unit prices, and signature block.',
    style: { logoWidthMm: 34, borderThicknessPx: 1, cellPaddingMm: 2, sectionGapMm: 3, dividerStyle: 'solid' },
    tableColumns: { description: true, quantity: true, unitPrice: true, amount: true },
    sections: DEFAULT_SECTIONS.map((s) => (s.type === 'SIGNATURE' ? { ...s, visible: true } : s)),
  },
  {
    builtInKey: 'MINIMAL_THERMAL',
    name: 'Minimal Thermal Receipt',
    description: 'High-contrast monochrome layout optimized for 80 mm and 58 mm thermal printers.',
    style: { logoWidthMm: 28, borderThicknessPx: 1, cellPaddingMm: 1.2, sectionGapMm: 1.5, dividerStyle: 'dashed' },
    sections: DEFAULT_SECTIONS.map((s) => (s.type === 'GYM_HEADER' ? { ...s, align: 'center' } : s)),
  },
  {
    builtInKey: 'PREPRINTED_STATIONERY',
    name: 'Preprinted Stationery',
    description: 'Hides preprinted logo/address header so dynamic fields print onto existing letterhead.',
    style: { logoWidthMm: 30, borderThicknessPx: 0, cellPaddingMm: 2, sectionGapMm: 3, dividerStyle: 'none' },
    preprinted: { enabled: true, guideImageDataUrl: '', hideHeaderText: true },
    sections: DEFAULT_SECTIONS.map((s) => (s.type === 'GYM_HEADER' ? { ...s, visible: false } : s)),
  },
  {
    builtInKey: 'CUSTOM_BLANK',
    name: 'Custom Blank Template',
    description: 'Minimal starting point with core legal fields ready to customize.',
    style: { logoWidthMm: 30, borderThicknessPx: 1, cellPaddingMm: 2, sectionGapMm: 2.5, dividerStyle: 'dashed' },
    sections: DEFAULT_SECTIONS,
  },
];

const ensureTenantDefaults = async (tenantId, userId = null) => {
  let templates = await InvoiceTemplate.find({ tenantId, isArchived: { $ne: true } }).sort({ isDefault: -1, createdAt: 1 });
  if (templates.length === 0) {
    const docs = BUILT_IN_TEMPLATES.map((t, idx) => ({
      ...t,
      tenantId,
      isBuiltIn: true,
      isDefault: idx === 0,
      version: 1,
      createdBy: userId || null,
    }));
    await InvoiceTemplate.insertMany(docs, { ordered: false }).catch(() => {});
    templates = await InvoiceTemplate.find({ tenantId, isArchived: { $ne: true } }).sort({ isDefault: -1, createdAt: 1 });
  }

  let profiles = await PrinterProfile.find({ tenantId, isActive: true }).sort({ isDefault: -1, createdAt: 1 });
  if (profiles.length === 0) {
    const defaultTpl = templates.find((t) => t.isDefault) || templates[0] || null;
    const thermalTpl = templates.find((t) => t.builtInKey === 'MINIMAL_THERMAL') || defaultTpl;
    const preprintedTpl = templates.find((t) => t.builtInKey === 'PREPRINTED_STATIONERY') || defaultTpl;

    const presets = [
      {
        tenantId,
        branchId: null,
        name: 'Custom Membership Invoice',
        printerType: 'STANDARD',
        paper: { format: 'CUSTOM', widthMm: 150, heightMm: 180, heightMode: 'FIXED', orientation: 'PORTRAIT' },
        margins: { topMm: 8, bottomMm: 8, leftMm: 8, rightMm: 8, locked: true },
        offsets: { horizontalMm: 0, verticalMm: 0 },
        typography: {
          fontFamily: 'Arial',
          baseFontSizePt: 12,
          lineHeight: 1.38,
          textColor: '#000000',
          gymNamePt: 20,
          invoiceTitlePt: 18,
          memberNamePt: 13,
          infoPt: 12,
          tableHeaderPt: 11,
          tableBodyPt: 12,
          totalPt: 20,
          statusPt: 12,
          footerPt: 10,
        },
        printScale: 100,
        copies: 1,
        templateId: defaultTpl?._id || null,
        isDefault: true,
        isActive: true,
        isSystemPreset: true,
        createdBy: userId || null,
      },
      {
        tenantId,
        branchId: null,
        name: 'Front Desk Thermal — 80 mm',
        printerType: 'THERMAL',
        paper: { format: 'THERMAL_80', widthMm: 80, heightMm: 0, heightMode: 'AUTO', orientation: 'PORTRAIT' },
        margins: { topMm: 2, bottomMm: 2, leftMm: 3, rightMm: 3, locked: false },
        offsets: { horizontalMm: 0, verticalMm: 0 },
        typography: {
          fontFamily: 'Arial',
          baseFontSizePt: 10,
          lineHeight: 1.32,
          textColor: '#000000',
          gymNamePt: 14,
          invoiceTitlePt: 12,
          memberNamePt: 10.5,
          infoPt: 10,
          tableHeaderPt: 9,
          tableBodyPt: 10,
          totalPt: 15,
          statusPt: 9.5,
          footerPt: 9,
        },
        printScale: 100,
        copies: 1,
        templateId: thermalTpl?._id || null,
        isDefault: false,
        isActive: true,
        isSystemPreset: true,
        createdBy: userId || null,
      },
      {
        tenantId,
        branchId: null,
        name: 'Compact Receipt — 58 mm',
        printerType: 'THERMAL',
        paper: { format: 'THERMAL_58', widthMm: 58, heightMm: 0, heightMode: 'AUTO', orientation: 'PORTRAIT' },
        margins: { topMm: 2, bottomMm: 2, leftMm: 2, rightMm: 2, locked: true },
        offsets: { horizontalMm: 0, verticalMm: 0 },
        typography: {
          fontFamily: 'Arial',
          baseFontSizePt: 9.5,
          lineHeight: 1.3,
          textColor: '#000000',
          gymNamePt: 13,
          invoiceTitlePt: 11,
          memberNamePt: 10,
          infoPt: 9.5,
          tableHeaderPt: 8.5,
          tableBodyPt: 9.5,
          totalPt: 13.5,
          statusPt: 9,
          footerPt: 8.5,
        },
        printScale: 100,
        copies: 1,
        templateId: thermalTpl?._id || null,
        isDefault: false,
        isActive: true,
        isSystemPreset: true,
        createdBy: userId || null,
      },
      {
        tenantId,
        branchId: null,
        name: 'Reception Printer — A4',
        printerType: 'STANDARD',
        paper: { format: 'A4', widthMm: 210, heightMm: 297, heightMode: 'FIXED', orientation: 'PORTRAIT' },
        margins: { topMm: 12, bottomMm: 12, leftMm: 12, rightMm: 12, locked: true },
        offsets: { horizontalMm: 0, verticalMm: 0 },
        typography: {
          fontFamily: 'Arial',
          baseFontSizePt: 11,
          lineHeight: 1.4,
          textColor: '#000000',
          gymNamePt: 20,
          invoiceTitlePt: 16,
          memberNamePt: 12,
          infoPt: 11,
          tableHeaderPt: 10,
          tableBodyPt: 11,
          totalPt: 18,
          statusPt: 11,
          footerPt: 9.5,
        },
        printScale: 100,
        copies: 1,
        templateId: defaultTpl?._id || null,
        isDefault: false,
        isActive: true,
        isSystemPreset: true,
        createdBy: userId || null,
      },
      {
        tenantId,
        branchId: null,
        name: 'Preprinted Invoice Printer',
        printerType: 'PREPRINTED',
        paper: { format: 'A4', widthMm: 210, heightMm: 297, heightMode: 'FIXED', orientation: 'PORTRAIT' },
        margins: { topMm: 25, bottomMm: 15, leftMm: 12, rightMm: 12, locked: false },
        offsets: { horizontalMm: 0, verticalMm: 0 },
        typography: {
          fontFamily: 'Arial',
          baseFontSizePt: 11,
          lineHeight: 1.4,
          textColor: '#000000',
          gymNamePt: 18,
          invoiceTitlePt: 15,
          memberNamePt: 12,
          infoPt: 11,
          tableHeaderPt: 10,
          tableBodyPt: 11,
          totalPt: 16,
          statusPt: 10.5,
          footerPt: 9.5,
        },
        printScale: 100,
        copies: 1,
        templateId: preprintedTpl?._id || null,
        isDefault: false,
        isActive: true,
        isSystemPreset: true,
        createdBy: userId || null,
      },
    ];
    await PrinterProfile.insertMany(presets, { ordered: false }).catch(() => {});
    profiles = await PrinterProfile.find({ tenantId, isActive: true }).sort({ isDefault: -1, createdAt: 1 });
  }

  return { templates, profiles };
};

const validatePaperAndMargins = (paper = {}, margins = {}) => {
  const w = Number(paper.widthMm);
  const h = Number(paper.heightMm || 0);
  if (!Number.isFinite(w) || w < 40 || w > 500) {
    return 'Paper width must be between 40 mm and 500 mm.';
  }
  if (paper.heightMode !== 'AUTO' && (!Number.isFinite(h) || h < 40 || h > 1000)) {
    return 'Fixed paper height must be between 40 mm and 1000 mm.';
  }
  const left = Math.max(0, Number(margins.leftMm ?? 0));
  const right = Math.max(0, Number(margins.rightMm ?? 0));
  const top = Math.max(0, Number(margins.topMm ?? 0));
  const bottom = Math.max(0, Number(margins.bottomMm ?? 0));
  if (w - left - right < 25) {
    return 'Printable width (paper width minus left and right margins) must be at least 25 mm.';
  }
  if (paper.heightMode !== 'AUTO' && h - top - bottom < 25) {
    return 'Printable height (paper height minus top and bottom margins) must be at least 25 mm.';
  }
  return null;
};

exports.getBootstrap = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const branchId = req.query.branchId && mongoose.Types.ObjectId.isValid(req.query.branchId) ? req.query.branchId : null;
    const { templates, profiles } = await ensureTenantDefaults(tenantId, req.user._id);
    const effectiveProfile =
      (branchId && profiles.find((p) => p.branchId && String(p.branchId) === String(branchId) && p.isDefault)) ||
      profiles.find((p) => !p.branchId && p.isDefault) ||
      profiles[0] ||
      null;
    res.json({ success: true, templates, profiles, effectiveProfile });
  } catch (err) {
    next(err);
  }
};

exports.listProfiles = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const { profiles } = await ensureTenantDefaults(tenantId, req.user._id);
    res.json({ success: true, profiles });
  } catch (err) {
    next(err);
  }
};

exports.createProfile = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const body = req.body || {};
    const validationError = validatePaperAndMargins(body.paper, body.margins);
    if (validationError) return res.status(400).json({ success: false, message: validationError });
    if (!body.name || !String(body.name).trim()) {
      return res.status(400).json({ success: false, message: 'Profile name is required.' });
    }
    const branchId = body.branchId && mongoose.Types.ObjectId.isValid(body.branchId) ? body.branchId : null;
    if (body.isDefault) {
      await PrinterProfile.updateMany({ tenantId, branchId, isDefault: true }, { $set: { isDefault: false } });
    }
    const profile = await PrinterProfile.create({
      tenantId,
      branchId,
      name: String(body.name).trim().slice(0, 100),
      printerType: body.printerType || 'STANDARD',
      printerLabel: String(body.printerLabel || '').trim().slice(0, 100),
      paper: body.paper,
      margins: body.margins || { topMm: 8, bottomMm: 8, leftMm: 8, rightMm: 8, locked: true },
      offsets: body.offsets || { horizontalMm: 0, verticalMm: 0 },
      typography: body.typography || {},
      printScale: Math.min(150, Math.max(50, Number(body.printScale) || 100)),
      copies: Math.min(5, Math.max(1, Number(body.copies) || 1)),
      templateId: body.templateId && mongoose.Types.ObjectId.isValid(body.templateId) ? body.templateId : null,
      isDefault: Boolean(body.isDefault),
      isActive: true,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });
    res.status(201).json({ success: true, profile });
  } catch (err) {
    next(err);
  }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const profile = await PrinterProfile.findOne({ _id: req.params.id, tenantId, isActive: true });
    if (!profile) return res.status(404).json({ success: false, message: 'Printer profile not found.' });
    const body = req.body || {};
    const nextPaper = body.paper || profile.paper;
    const nextMargins = body.margins || profile.margins;
    const validationError = validatePaperAndMargins(nextPaper, nextMargins);
    if (validationError) return res.status(400).json({ success: false, message: validationError });

    if (body.name !== undefined) profile.name = String(body.name).trim().slice(0, 100) || profile.name;
    if (body.printerType) profile.printerType = body.printerType;
    if (body.printerLabel !== undefined) profile.printerLabel = String(body.printerLabel).trim().slice(0, 100);
    if (body.paper) profile.paper = { ...profile.paper?.toObject?.(), ...body.paper };
    if (body.margins) profile.margins = { ...profile.margins?.toObject?.(), ...body.margins };
    if (body.offsets) profile.offsets = { ...profile.offsets?.toObject?.(), ...body.offsets };
    if (body.typography) profile.typography = { ...profile.typography?.toObject?.(), ...body.typography };
    if (body.printScale !== undefined) profile.printScale = Math.min(150, Math.max(50, Number(body.printScale) || 100));
    if (body.copies !== undefined) profile.copies = Math.min(5, Math.max(1, Number(body.copies) || 1));
    if (body.templateId !== undefined) {
      profile.templateId = body.templateId && mongoose.Types.ObjectId.isValid(body.templateId) ? body.templateId : null;
    }
    if (body.isDefault === true && !profile.isDefault) {
      await PrinterProfile.updateMany({ tenantId, branchId: profile.branchId || null, isDefault: true }, { $set: { isDefault: false } });
      profile.isDefault = true;
    }
    profile.updatedBy = req.user._id;
    await profile.save();
    res.json({ success: true, profile });
  } catch (err) {
    next(err);
  }
};

exports.setDefaultProfile = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const profile = await PrinterProfile.findOne({ _id: req.params.id, tenantId, isActive: true });
    if (!profile) return res.status(404).json({ success: false, message: 'Printer profile not found.' });
    await PrinterProfile.updateMany(
      { tenantId, branchId: profile.branchId || null, isDefault: true },
      { $set: { isDefault: false } }
    );
    profile.isDefault = true;
    profile.updatedBy = req.user._id;
    await profile.save();
    res.json({ success: true, profile });
  } catch (err) {
    next(err);
  }
};

exports.duplicateProfile = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const src = await PrinterProfile.findOne({ _id: req.params.id, tenantId, isActive: true }).lean();
    if (!src) return res.status(404).json({ success: false, message: 'Printer profile not found.' });
    const clone = await PrinterProfile.create({
      ...src,
      _id: undefined,
      name: `${src.name} (Copy)`.slice(0, 100),
      isDefault: false,
      isSystemPreset: false,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });
    res.status(201).json({ success: true, profile: clone });
  } catch (err) {
    next(err);
  }
};

exports.archiveProfile = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const profile = await PrinterProfile.findOne({ _id: req.params.id, tenantId, isActive: true });
    if (!profile) return res.status(404).json({ success: false, message: 'Printer profile not found.' });
    if (profile.isDefault) {
      return res.status(409).json({ success: false, message: 'Cannot archive the default profile. Select another default first.' });
    }
    profile.isActive = false;
    profile.updatedBy = req.user._id;
    await profile.save();
    res.json({ success: true, archivedId: String(profile._id) });
  } catch (err) {
    next(err);
  }
};

exports.listTemplates = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const { templates } = await ensureTenantDefaults(tenantId, req.user._id);
    res.json({ success: true, templates });
  } catch (err) {
    next(err);
  }
};

exports.saveTemplate = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const body = req.body || {};
    if (body._id && mongoose.Types.ObjectId.isValid(body._id)) {
      const tpl = await InvoiceTemplate.findOne({ _id: body._id, tenantId, isArchived: { $ne: true } });
      if (!tpl) return res.status(404).json({ success: false, message: 'Template not found.' });
      if (body.name) tpl.name = String(body.name).trim().slice(0, 100);
      if (body.description !== undefined) tpl.description = String(body.description).trim().slice(0, 300);
      if (Array.isArray(body.sections)) tpl.sections = body.sections;
      if (body.tableColumns) tpl.tableColumns = { ...tpl.tableColumns, ...body.tableColumns };
      if (body.style) tpl.style = { ...tpl.style, ...body.style };
      if (body.content) tpl.content = { ...tpl.content, ...body.content };
      if (body.preprinted) tpl.preprinted = { ...tpl.preprinted, ...body.preprinted };
      if (body.isDefault) {
        await InvoiceTemplate.updateMany({ tenantId, isDefault: true }, { $set: { isDefault: false } });
        tpl.isDefault = true;
      }
      tpl.version = (tpl.version || 1) + 1;
      tpl.updatedBy = req.user._id;
      await tpl.save();
      return res.json({ success: true, template: tpl });
    }
    const created = await InvoiceTemplate.create({
      tenantId,
      name: String(body.name || 'Custom Template').trim().slice(0, 100),
      description: String(body.description || '').trim().slice(0, 300),
      sections: Array.isArray(body.sections) && body.sections.length > 0 ? body.sections : DEFAULT_SECTIONS,
      tableColumns: body.tableColumns || { description: true, quantity: true, unitPrice: false, amount: true },
      style: body.style || { logoWidthMm: 32, borderThicknessPx: 1, cellPaddingMm: 2, sectionGapMm: 3, dividerStyle: 'solid' },
      content: body.content || {},
      preprinted: body.preprinted || { enabled: false, guideImageDataUrl: '', hideHeaderText: false },
      isBuiltIn: false,
      isDefault: Boolean(body.isDefault),
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });
    res.status(201).json({ success: true, template: created });
  } catch (err) {
    next(err);
  }
};

exports.duplicateTemplate = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const src = await InvoiceTemplate.findOne({ _id: req.params.id, tenantId, isArchived: { $ne: true } }).lean();
    if (!src) return res.status(404).json({ success: false, message: 'Template not found.' });
    const clone = await InvoiceTemplate.create({
      ...src,
      _id: undefined,
      name: `${src.name} (Copy)`.slice(0, 100),
      builtInKey: '',
      isBuiltIn: false,
      isDefault: false,
      version: 1,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });
    res.status(201).json({ success: true, template: clone });
  } catch (err) {
    next(err);
  }
};

exports.restoreBuiltInTemplates = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    for (const bt of BUILT_IN_TEMPLATES) {
      await InvoiceTemplate.findOneAndUpdate(
        { tenantId, builtInKey: bt.builtInKey },
        {
          $setOnInsert: {
            ...bt,
            tenantId,
            isBuiltIn: true,
            createdBy: req.user._id,
          },
          $set: { isArchived: false },
        },
        { upsert: true }
      );
    }
    const templates = await InvoiceTemplate.find({ tenantId, isArchived: { $ne: true } }).sort({ isDefault: -1, createdAt: 1 });
    res.json({ success: true, templates });
  } catch (err) {
    next(err);
  }
};
