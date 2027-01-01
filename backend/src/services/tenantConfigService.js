const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const FinanceConfig = require('../models/FinanceConfig');
const smsService = require('./smsService');
const dashboardCache = require('../utils/dashboardCache');
const { assertSameTenant } = require('../utils/tenantContext');

const ALLOWED_CURRENCIES = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  AED: 'د.إ',
  SGD: 'S$',
  AUD: 'A$',
  CAD: 'C$',
};

const ALLOWED_DATE_FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'];
const ALLOWED_TIME_FORMATS = ['12h', '24h'];
const ALLOWED_LANGUAGES = ['en', 'ta'];
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

const UPLOAD_ROOT = path.resolve(__dirname, '../../uploads/tenants');

const isValidTimezone = (tz) => {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
};

const pushAuditLog = (tenant, section, summary, actorUserId) => {
  if (!Array.isArray(tenant.auditLogs)) tenant.auditLogs = [];
  tenant.auditLogs.push({
    section,
    summary,
    actorUserId: actorUserId || null,
    timestamp: new Date(),
  });
  if (tenant.auditLogs.length > 50) {
    tenant.auditLogs = tenant.auditLogs.slice(-50);
  }
};

const sanitizeTenantForAdmin = (tenant) => {
  if (!tenant) return null;
  const obj = typeof tenant.toObject === 'function' ? tenant.toObject() : { ...tenant };
  if (obj.config) {
    delete obj.config.admsBridgeKey;
  }
  return obj;
};

const getTenantConfiguration = async (tenantId) => {
  if (!tenantId) {
    const err = new Error('Tenant context is required.');
    err.statusCode = 400;
    throw err;
  }

  const [tenant, branches, financeConfig, smsResult] = await Promise.all([
    Tenant.findById(tenantId).lean(),
    Branch.find({ tenantId }).sort({ city: 1 }).lean(),
    FinanceConfig.getOrCreateConfig(tenantId),
    smsService.getOrCreateSettings({ tenantId }),
  ]);

  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  return {
    tenant: sanitizeTenantForAdmin(tenant),
    branches,
    financeConfig,
    notificationSettings: smsResult.settings,
  };
};

const updateTenantSection = async (tenantId, section, payload = {}, adminUser = null) => {
  if (!tenantId) {
    const err = new Error('Tenant context is required.');
    err.statusCode = 400;
    throw err;
  }

  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  switch (section) {
    case 'general': {
      if (payload.name !== undefined) {
        const name = String(payload.name).trim();
        if (name.length < 2) {
          const err = new Error('Gym name must be at least 2 characters.');
          err.statusCode = 400;
          throw err;
        }
        tenant.name = name;
      }
      if (payload.legalName !== undefined) tenant.legalName = String(payload.legalName).trim().slice(0, 160);
      if (payload.businessRegistrationNumber !== undefined) {
        tenant.businessRegistrationNumber = String(payload.businessRegistrationNumber).trim().slice(0, 80);
      }
      if (payload.gstin !== undefined) tenant.gstin = String(payload.gstin).trim().toUpperCase().slice(0, 20);
      if (payload.contactEmail !== undefined) tenant.contactEmail = String(payload.contactEmail).trim().toLowerCase();
      if (payload.contactPhone !== undefined) tenant.contactPhone = String(payload.contactPhone).trim();
      if (payload.address !== undefined) tenant.address = String(payload.address).trim();
      if (payload.website !== undefined) tenant.website = String(payload.website).trim();
      if (payload.country !== undefined) tenant.country = String(payload.country).trim();
      if (payload.state !== undefined) tenant.state = String(payload.state).trim();
      if (payload.city !== undefined) tenant.city = String(payload.city).trim();
      if (payload.socialLinks && typeof payload.socialLinks === 'object') {
        tenant.socialLinks = {
          instagram: String(payload.socialLinks.instagram ?? tenant.socialLinks?.instagram ?? '').trim(),
          facebook: String(payload.socialLinks.facebook ?? tenant.socialLinks?.facebook ?? '').trim(),
          youtube: String(payload.socialLinks.youtube ?? tenant.socialLinks?.youtube ?? '').trim(),
          twitter: String(payload.socialLinks.twitter ?? tenant.socialLinks?.twitter ?? '').trim(),
        };
      }
      pushAuditLog(tenant, 'general', 'Updated general gym details', adminUser?._id);
      await tenant.save();
      break;
    }

    case 'branding': {
      if (!tenant.branding) tenant.branding = {};
      for (const colorKey of ['primaryColor', 'secondaryColor', 'accentColor']) {
        if (payload[colorKey] !== undefined) {
          const val = String(payload[colorKey]).trim();
          if (!HEX_COLOR_RE.test(val)) {
            const err = new Error(`Invalid hex color for ${colorKey}. Use #RRGGBB format.`);
            err.statusCode = 400;
            throw err;
          }
          tenant.branding[colorKey] = val;
        }
      }
      if (payload.logoUrl !== undefined) tenant.logoUrl = String(payload.logoUrl).trim();
      if (payload.faviconUrl !== undefined) tenant.faviconUrl = String(payload.faviconUrl).trim();
      if (payload.hidePlatformBranding !== undefined) {
        tenant.branding.hidePlatformBranding = Boolean(payload.hidePlatformBranding);
      }
      pushAuditLog(tenant, 'branding', 'Updated white-label branding colors/assets', adminUser?._id);
      await tenant.save();
      break;
    }

    case 'localization': {
      if (payload.country !== undefined) tenant.country = String(payload.country).trim();
      if (payload.currency !== undefined) {
        const cur = String(payload.currency).trim().toUpperCase();
        if (!ALLOWED_CURRENCIES[cur]) {
          const err = new Error(`Unsupported currency "${cur}". Allowed: ${Object.keys(ALLOWED_CURRENCIES).join(', ')}.`);
          err.statusCode = 400;
          throw err;
        }
        tenant.config.currency = cur;
        tenant.config.currencySymbol = payload.currencySymbol
          ? String(payload.currencySymbol).trim().slice(0, 6)
          : ALLOWED_CURRENCIES[cur];
      } else if (payload.currencySymbol !== undefined) {
        tenant.config.currencySymbol = String(payload.currencySymbol).trim().slice(0, 6);
      }

      if (payload.timezone !== undefined) {
        const tz = String(payload.timezone).trim();
        if (!isValidTimezone(tz)) {
          const err = new Error(`Invalid IANA timezone "${tz}".`);
          err.statusCode = 400;
          throw err;
        }
        tenant.config.timezone = tz;
      }
      if (payload.dateFormat !== undefined) {
        if (!ALLOWED_DATE_FORMATS.includes(payload.dateFormat)) {
          const err = new Error(`Invalid dateFormat. Allowed: ${ALLOWED_DATE_FORMATS.join(', ')}.`);
          err.statusCode = 400;
          throw err;
        }
        tenant.config.dateFormat = payload.dateFormat;
      }
      if (payload.timeFormat !== undefined) {
        if (!ALLOWED_TIME_FORMATS.includes(payload.timeFormat)) {
          const err = new Error(`Invalid timeFormat. Allowed: ${ALLOWED_TIME_FORMATS.join(', ')}.`);
          err.statusCode = 400;
          throw err;
        }
        tenant.config.timeFormat = payload.timeFormat;
      }
      if (payload.language !== undefined) {
        if (!ALLOWED_LANGUAGES.includes(payload.language)) {
          const err = new Error(`Unsupported language "${payload.language}". Allowed: ${ALLOWED_LANGUAGES.join(', ')}.`);
          err.statusCode = 400;
          throw err;
        }
        tenant.config.language = payload.language;
      }
      if (payload.financialYearStartMonth !== undefined) {
        const m = Number(payload.financialYearStartMonth);
        if (!Number.isInteger(m) || m < 1 || m > 12) {
          const err = new Error('financialYearStartMonth must be between 1 and 12.');
          err.statusCode = 400;
          throw err;
        }
        tenant.config.financialYearStartMonth = m;
      }
      if (payload.weekStartDay !== undefined) {
        const wd = String(payload.weekStartDay).trim().toLowerCase();
        if (!['monday', 'sunday'].includes(wd)) {
          const err = new Error('weekStartDay must be monday or sunday.');
          err.statusCode = 400;
          throw err;
        }
        tenant.config.weekStartDay = wd;
      }
      pushAuditLog(tenant, 'localization', `Updated localization (${tenant.config.currency}, ${tenant.config.timezone}, ${tenant.config.language})`, adminUser?._id);
      await tenant.save();
      break;
    }

    case 'membership': {
      if (!tenant.membershipSettings) tenant.membershipSettings = {};
      if (payload.defaultDurationDays !== undefined) {
        const days = Number(payload.defaultDurationDays);
        if (!Number.isFinite(days) || days < 1 || days > 3650) {
          const err = new Error('defaultDurationDays must be between 1 and 3650.');
          err.statusCode = 400;
          throw err;
        }
        tenant.membershipSettings.defaultDurationDays = days;
      }
      if (payload.gracePeriodDays !== undefined) {
        const gp = Number(payload.gracePeriodDays);
        if (!Number.isFinite(gp) || gp < 0 || gp > 60) {
          const err = new Error('gracePeriodDays must be between 0 and 60.');
          err.statusCode = 400;
          throw err;
        }
        tenant.membershipSettings.gracePeriodDays = gp;
      }
      if (payload.autoRenewalReminderDays !== undefined) {
        const rd = Number(payload.autoRenewalReminderDays);
        if (!Number.isFinite(rd) || rd < 1 || rd > 60) {
          const err = new Error('autoRenewalReminderDays must be between 1 and 60.');
          err.statusCode = 400;
          throw err;
        }
        tenant.membershipSettings.autoRenewalReminderDays = rd;
      }
      if (payload.allowSelfRenewal !== undefined) {
        tenant.membershipSettings.allowSelfRenewal = Boolean(payload.allowSelfRenewal);
      }
      if (payload.defaultStartDateMode !== undefined) {
        const mode = String(payload.defaultStartDateMode).toUpperCase();
        if (!['PURCHASE_DATE', 'FIRST_CHECKIN', 'CUSTOM'].includes(mode)) {
          const err = new Error('Invalid defaultStartDateMode.');
          err.statusCode = 400;
          throw err;
        }
        tenant.membershipSettings.defaultStartDateMode = mode;
      }
      if (payload.expiredAccessRule !== undefined) {
        const rule = String(payload.expiredAccessRule).toUpperCase();
        if (!['BLOCK_IMMEDIATELY', 'ALLOW_GRACE_PERIOD'].includes(rule)) {
          const err = new Error('Invalid expiredAccessRule.');
          err.statusCode = 400;
          throw err;
        }
        tenant.membershipSettings.expiredAccessRule = rule;
      }
      if (payload.allowMembershipFreeze !== undefined) {
        tenant.membershipSettings.allowMembershipFreeze = Boolean(payload.allowMembershipFreeze);
      }
      if (payload.maxFreezeDaysPerYear !== undefined) {
        const maxFreeze = Number(payload.maxFreezeDaysPerYear);
        if (!Number.isFinite(maxFreeze) || maxFreeze < 0 || maxFreeze > 365) {
          const err = new Error('maxFreezeDaysPerYear must be between 0 and 365.');
          err.statusCode = 400;
          throw err;
        }
        tenant.membershipSettings.maxFreezeDaysPerYear = maxFreeze;
      }
      if (payload.allowCancellation !== undefined) {
        tenant.membershipSettings.allowCancellation = Boolean(payload.allowCancellation);
      }
      if (payload.termsAndConditions !== undefined) {
        tenant.membershipSettings.termsAndConditions = String(payload.termsAndConditions).trim().slice(0, 5000);
      }
      if (payload.memberRegistrationSettings && typeof payload.memberRegistrationSettings === 'object') {
        if (!tenant.memberRegistrationSettings) tenant.memberRegistrationSettings = {};
        const mrs = payload.memberRegistrationSettings;
        if (mrs.isPubliclyListed !== undefined) {
          tenant.memberRegistrationSettings.isPubliclyListed = Boolean(mrs.isPubliclyListed);
        }
        if (mrs.allowPublicSelfRegistration !== undefined) {
          tenant.memberRegistrationSettings.allowPublicSelfRegistration = Boolean(mrs.allowPublicSelfRegistration);
        }
        if (mrs.approvalPolicy !== undefined) {
          const policy = String(mrs.approvalPolicy).toUpperCase();
          if (!['AUTO_APPROVE', 'ADMIN_APPROVAL'].includes(policy)) {
            const err = new Error('approvalPolicy must be AUTO_APPROVE or ADMIN_APPROVAL.');
            err.statusCode = 400;
            throw err;
          }
          tenant.memberRegistrationSettings.approvalPolicy = policy;
        }
        if (mrs.publicRegistrationNote !== undefined) {
          tenant.memberRegistrationSettings.publicRegistrationNote = String(mrs.publicRegistrationNote).trim().slice(0, 300);
        }
      }
      pushAuditLog(tenant, 'membership', 'Updated membership preferences', adminUser?._id);
      await tenant.save();
      break;
    }

    case 'documents': {
      if (!tenant.documentBranding) tenant.documentBranding = {};
      if (payload.headerTagline !== undefined) tenant.documentBranding.headerTagline = String(payload.headerTagline).trim();
      if (payload.showLogoOnInvoices !== undefined) tenant.documentBranding.showLogoOnInvoices = Boolean(payload.showLogoOnInvoices);
      if (payload.showBranchAddress !== undefined) tenant.documentBranding.showBranchAddress = Boolean(payload.showBranchAddress);
      if (payload.invoiceFooter !== undefined) tenant.documentBranding.invoiceFooter = String(payload.invoiceFooter).trim();
      if (payload.receiptFooter !== undefined) tenant.documentBranding.receiptFooter = String(payload.receiptFooter).trim();
      pushAuditLog(tenant, 'documents', 'Updated document branding settings', adminUser?._id);
      await tenant.save();
      break;
    }

    case 'finance': {
      const cfg = await FinanceConfig.getOrCreateConfig(tenantId);
      if (Array.isArray(payload.paymentMethods) && payload.paymentMethods.length > 0) {
        cfg.paymentMethods = payload.paymentMethods
          .filter((m) => m && m.label && String(m.label).trim())
          .map((m) => ({
            code: String(m.code || m.label).toUpperCase().trim().replace(/[^A-Z0-9]+/g, '_'),
            label: String(m.label).trim(),
            isActive: m.isActive !== false,
          }));
      }
      if (payload.invoiceSettings && typeof payload.invoiceSettings === 'object') {
        const inv = payload.invoiceSettings;
        if (inv.prefix) cfg.invoiceSettings.prefix = String(inv.prefix).toUpperCase().trim().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'MM';
        if (inv.receiptPrefix) cfg.invoiceSettings.receiptPrefix = String(inv.receiptPrefix).toUpperCase().trim().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'RCP';
        if (inv.expensePrefix) cfg.invoiceSettings.expensePrefix = String(inv.expensePrefix).toUpperCase().trim().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'EXP';
        if (inv.sequenceStart !== undefined) cfg.invoiceSettings.sequenceStart = Math.max(1, parseInt(inv.sequenceStart, 10) || 1);
        if (inv.gstEnabled !== undefined) cfg.invoiceSettings.gstEnabled = Boolean(inv.gstEnabled);
        if (inv.gstRate !== undefined) cfg.invoiceSettings.gstRate = Math.min(100, Math.max(0, Number(inv.gstRate) || 0));
        if (inv.gstNumber !== undefined) cfg.invoiceSettings.gstNumber = String(inv.gstNumber).trim();
        if (inv.receiptFooter !== undefined) cfg.invoiceSettings.receiptFooter = String(inv.receiptFooter).trim();
      }
      cfg.updatedBy = adminUser?._id || null;
      await cfg.save();
      pushAuditLog(tenant, 'finance', 'Updated finance configuration', adminUser?._id);
      await tenant.save();
      break;
    }

    case 'notifications': {
      await smsService.updateSettings(payload, { ...adminUser, tenantId });
      pushAuditLog(tenant, 'notifications', 'Updated notification preferences', adminUser?._id);
      await tenant.save();
      break;
    }

    case 'attendance': {
      if (!tenant.attendanceSettings) tenant.attendanceSettings = {};
      const a = payload || {};
      if (a.allowMemberCheckIn !== undefined) tenant.attendanceSettings.allowMemberCheckIn = Boolean(a.allowMemberCheckIn);
      if (a.duplicatePunchWindowSeconds !== undefined) {
        const sec = Number(a.duplicatePunchWindowSeconds);
        if (!Number.isFinite(sec) || sec < 10 || sec > 3600) {
          const err = new Error('duplicatePunchWindowSeconds must be between 10 and 3600.');
          err.statusCode = 400;
          throw err;
        }
        tenant.attendanceSettings.duplicatePunchWindowSeconds = Math.round(sec);
      }
      if (a.defaultStaffShiftStart !== undefined) tenant.attendanceSettings.defaultStaffShiftStart = String(a.defaultStaffShiftStart).trim().slice(0, 10);
      if (a.defaultStaffShiftEnd !== undefined) tenant.attendanceSettings.defaultStaffShiftEnd = String(a.defaultStaffShiftEnd).trim().slice(0, 10);
      if (a.lateArrivalGraceMinutes !== undefined) {
        const m = Number(a.lateArrivalGraceMinutes);
        if (!Number.isFinite(m) || m < 0 || m > 180) {
          const err = new Error('lateArrivalGraceMinutes must be between 0 and 180.');
          err.statusCode = 400;
          throw err;
        }
        tenant.attendanceSettings.lateArrivalGraceMinutes = Math.round(m);
      }
      if (a.earlyDepartureGraceMinutes !== undefined) {
        const m = Number(a.earlyDepartureGraceMinutes);
        if (!Number.isFinite(m) || m < 0 || m > 180) {
          const err = new Error('earlyDepartureGraceMinutes must be between 0 and 180.');
          err.statusCode = 400;
          throw err;
        }
        tenant.attendanceSettings.earlyDepartureGraceMinutes = Math.round(m);
      }
      if (a.autoMarkCheckoutAfterHours !== undefined) {
        const h = Number(a.autoMarkCheckoutAfterHours);
        if (!Number.isFinite(h) || h < 1 || h > 24) {
          const err = new Error('autoMarkCheckoutAfterHours must be between 1 and 24.');
          err.statusCode = 400;
          throw err;
        }
        tenant.attendanceSettings.autoMarkCheckoutAfterHours = Math.round(h);
      }
      if (a.notifyOnEmployeePunch !== undefined) tenant.attendanceSettings.notifyOnEmployeePunch = Boolean(a.notifyOnEmployeePunch);
      if (a.notifyOnMemberCheckIn !== undefined) tenant.attendanceSettings.notifyOnMemberCheckIn = Boolean(a.notifyOnMemberCheckIn);
      pushAuditLog(tenant, 'attendance', 'Updated attendance settings', adminUser?._id);
      await tenant.save();
      break;
    }

    case 'biometric': {
      if (!tenant.biometricSettings) tenant.biometricSettings = {};
      const b = payload || {};
      if (b.defaultDeviceId !== undefined) {
        tenant.biometricSettings.defaultDeviceId = b.defaultDeviceId || null;
      }
      if (b.branchDefaultDevices && typeof b.branchDefaultDevices === 'object') {
        tenant.biometricSettings.branchDefaultDevices = b.branchDefaultDevices;
      }
      if (b.autoSyncOnCreate !== undefined) tenant.biometricSettings.autoSyncOnCreate = Boolean(b.autoSyncOnCreate);
      if (b.autoRetryFailedSync !== undefined) tenant.biometricSettings.autoRetryFailedSync = Boolean(b.autoRetryFailedSync);
      if (b.maxSyncRetries !== undefined) {
        const r = Number(b.maxSyncRetries);
        if (!Number.isFinite(r) || r < 0 || r > 10) {
          const err = new Error('maxSyncRetries must be between 0 and 10.');
          err.statusCode = 400;
          throw err;
        }
        tenant.biometricSettings.maxSyncRetries = Math.round(r);
      }
      if (b.notifyOnDeviceOffline !== undefined) tenant.biometricSettings.notifyOnDeviceOffline = Boolean(b.notifyOnDeviceOffline);
      if (b.notifyOnSyncFailure !== undefined) tenant.biometricSettings.notifyOnSyncFailure = Boolean(b.notifyOnSyncFailure);
      pushAuditLog(tenant, 'biometric', 'Updated biometric preferences', adminUser?._id);
      await tenant.save();
      break;
    }

    case 'workspace-appearance': {
      if (!['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'].includes(adminUser?.role)) {
        const err = new Error('Only gym owners or administrators can update gym-wide default appearance.');
        err.statusCode = 403;
        throw err;
      }
      const p = payload || {};
      const ALLOWED_THEMES = ['dark', 'light', 'system'];
      const ALLOWED_PRESETS = ['classic', 'executive-blue', 'forest-green', 'midnight', 'graphite', 'copper', 'royal-violet'];
      const ALLOWED_SIDEBAR = ['match', 'light', 'dark'];
      const prev = tenant.defaultAppearance || {};
      const next = {
        theme: ALLOWED_THEMES.includes(p.theme) ? p.theme : prev.theme || 'dark',
        preset: ALLOWED_PRESETS.includes(p.preset) ? p.preset : prev.preset || 'classic',
        customAccentColor:
          p.customAccentColor !== undefined
            ? HEX_COLOR_RE.test(String(p.customAccentColor || '').trim())
              ? String(p.customAccentColor).trim().toUpperCase()
              : ''
            : prev.customAccentColor || '',
        sidebarAppearance: ALLOWED_SIDEBAR.includes(p.sidebarAppearance)
          ? p.sidebarAppearance
          : prev.sidebarAppearance || 'match',
        density: ['comfortable', 'compact'].includes(p.density) ? p.density : prev.density || 'comfortable',
        fontSize: ['small', 'default', 'large'].includes(p.fontSize) ? p.fontSize : prev.fontSize || 'default',
      };
      tenant.defaultAppearance = next;
      pushAuditLog(tenant, 'workspace-appearance', `Updated gym default appearance (${next.preset}, ${next.theme})`, adminUser?._id);
      await tenant.save();
      break;
    }

    default: {
      const err = new Error(`Unknown configuration section "${section}".`);
      err.statusCode = 400;
      throw err;
    }
  }

  dashboardCache.invalidateAdminDashboards();
  return getTenantConfiguration(tenantId);
};

const updateBranchConfiguration = async (tenantId, branchId, payload = {}, adminUser = null) => {
  const branch = await Branch.findById(branchId);
  if (!branch) {
    const err = new Error('Branch not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(tenantId, branch.tenantId, 'Branch');

  if (payload.name !== undefined && String(payload.name).trim()) branch.name = String(payload.name).trim();
  if (payload.address !== undefined) branch.address = String(payload.address).trim();
  if (payload.phone !== undefined) branch.phone = String(payload.phone).trim();
  if (payload.email !== undefined) branch.email = String(payload.email).trim().toLowerCase();
  if (payload.openingHours !== undefined) branch.openingHours = String(payload.openingHours).trim();
  if (Array.isArray(payload.weeklyHolidays)) {
    branch.weeklyHolidays = payload.weeklyHolidays.map((d) => String(d).trim()).filter(Boolean);
  }
  if (payload.timezone !== undefined) {
    const tz = String(payload.timezone).trim();
    if (tz && !isValidTimezone(tz)) {
      const err = new Error(`Invalid IANA timezone "${tz}".`);
      err.statusCode = 400;
      throw err;
    }
    branch.timezone = tz;
  }
  if (payload.operationalSettings && typeof payload.operationalSettings === 'object') {
    branch.operationalSettings = {
      allowWalkIns: payload.operationalSettings.allowWalkIns !== undefined
        ? Boolean(payload.operationalSettings.allowWalkIns)
        : branch.operationalSettings?.allowWalkIns !== false,
      requireBiometricCheckIn: payload.operationalSettings.requireBiometricCheckIn !== undefined
        ? Boolean(payload.operationalSettings.requireBiometricCheckIn)
        : Boolean(branch.operationalSettings?.requireBiometricCheckIn),
      notes: String(payload.operationalSettings.notes ?? branch.operationalSettings?.notes ?? '').trim(),
    };
  }

  await branch.save();
  const tenant = await Tenant.findById(tenantId);
  if (tenant) {
    pushAuditLog(tenant, 'branches', `Updated branch configuration (${branch.name})`, adminUser?._id);
    await tenant.save();
  }
  return branch.toObject();
};

const saveTenantBrandAsset = async (tenantId, assetType, fileBuffer, adminUser = null) => {
  if (!['logo', 'favicon'].includes(assetType)) {
    const err = new Error('Invalid asset type. Allowed: logo, favicon.');
    err.statusCode = 400;
    throw err;
  }
  if (!fileBuffer || !Buffer.isBuffer(fileBuffer)) {
    const err = new Error('A valid image file is required.');
    err.statusCode = 400;
    throw err;
  }

  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  const size = assetType === 'favicon' ? { width: 64, height: 64 } : { width: 512, height: 512 };
  const processed = await sharp(fileBuffer)
    .rotate()
    .resize(size.width, size.height, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 88 })
    .toBuffer();

  const tenantDir = path.join(UPLOAD_ROOT, String(tenant._id));
  fs.mkdirSync(tenantDir, { recursive: true });
  const filename = `${assetType}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.webp`;
  const targetPath = path.join(tenantDir, filename);

  const tenantStorageService = require('./tenantStorageService');
  const reservedBytes = processed.length;
  await tenantStorageService.reserveTenantStorageBytes(tenant._id, reservedBytes);
  try {
    fs.writeFileSync(targetPath, processed);
  } catch (writeErr) {
    await tenantStorageService.releaseTenantStorageBytes(tenant._id, reservedBytes).catch(() => {});
    throw writeErr;
  }

  const publicUrl = `/api/auth/tenant-asset/${tenant.slug}/${filename}`;
  if (assetType === 'logo') tenant.logoUrl = publicUrl;
  else tenant.faviconUrl = publicUrl;

  pushAuditLog(tenant, 'branding', `Uploaded tenant ${assetType}`, adminUser?._id);
  try {
    await tenant.save();
  } catch (saveErr) {
    try { fs.unlinkSync(targetPath); } catch { /* ignore */ }
    await tenantStorageService.releaseTenantStorageBytes(tenant._id, reservedBytes).catch(() => {});
    throw saveErr;
  }

  return { assetUrl: publicUrl, tenant: sanitizeTenantForAdmin(tenant) };
};

const resolveTenantAssetPath = async (slug, filename) => {
  const cleanSlug = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  const cleanFile = path.basename(String(filename || ''));
  if (!/^[a-z0-9-]+$/.test(cleanSlug) || !/^(?:logo|favicon)-[a-z0-9-]+\.webp$/i.test(cleanFile)) {
    const err = new Error('Invalid asset path.');
    err.statusCode = 400;
    throw err;
  }
  const tenant = await Tenant.findOne({ slug: cleanSlug, status: 'ACTIVE' }).select('_id logoUrl faviconUrl').lean();
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }
  const expectedPrefix = `/api/auth/tenant-asset/${cleanSlug}/${cleanFile}`;
  if (tenant.logoUrl !== expectedPrefix && tenant.faviconUrl !== expectedPrefix) {
    const err = new Error('Asset not found for this gym.');
    err.statusCode = 404;
    throw err;
  }
  const fullPath = path.resolve(UPLOAD_ROOT, String(tenant._id), cleanFile);
  if (!fullPath.startsWith(path.resolve(UPLOAD_ROOT, String(tenant._id))) || !fs.existsSync(fullPath)) {
    const err = new Error('Asset file not found.');
    err.statusCode = 404;
    throw err;
  }
  return fullPath;
};

module.exports = {
  getTenantConfiguration,
  updateTenantSection,
  updateBranchConfiguration,
  saveTenantBrandAsset,
  resolveTenantAssetPath,
  ALLOWED_CURRENCIES,
};
