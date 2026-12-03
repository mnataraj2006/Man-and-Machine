const platformService = require('../services/platformService');
const supportTicketService = require('../services/supportTicketService');
const { getPermissionsForRole } = require('../utils/platformPermissions');

const login = async (req, res, next) => {
  try {
    const result = await platformService.platformLogin({
      email: req.body?.email,
      password: req.body?.password,
      req,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const getMe = async (req, res) => {
  res.status(200).json({
    success: true,
    user: {
      _id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      permissions: getPermissionsForRole(req.user.role),
      lastLoginAt: req.user.lastLoginAt,
    },
  });
};

const getDashboard = async (req, res, next) => {
  try {
    const data = await platformService.getPlatformDashboard({ days: req.query?.days });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const listTenants = async (req, res, next) => {
  try {
    const data = await platformService.listTenants(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getTenantDetails = async (req, res, next) => {
  try {
    const data = await platformService.getTenantFullOverview(req.params.tenantId);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const updateTenantStatus = async (req, res, next) => {
  try {
    const tenant = await platformService.updateTenantStatus(
      req.params.tenantId,
      req.body || {},
      req.user,
      req
    );
    res.status(200).json({ success: true, tenant });
  } catch (err) {
    next(err);
  }
};

const listPayments = async (req, res, next) => {
  try {
    const data = await platformService.listPlatformBillingPayments(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const listInvoices = async (req, res, next) => {
  try {
    const data = await platformService.listPlatformBillingInvoices(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getRevenueReport = async (req, res, next) => {
  try {
    const data = await platformService.getRevenueReport();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const exportRevenueCsv = async (req, res, next) => {
  try {
    const csv = await platformService.exportRevenueCsv(req.user, req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="man-and-machine-saas-revenue.csv"');
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};

const listDeviceFleet = async (req, res, next) => {
  try {
    const data = await platformService.listGlobalDeviceFleet(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const disableDevice = async (req, res, next) => {
  try {
    const device = await platformService.disableFleetDevice(
      req.params.id,
      req.body?.reason,
      req.user,
      req
    );
    res.status(200).json({ success: true, device });
  } catch (err) {
    next(err);
  }
};

const revokeBridge = async (req, res, next) => {
  try {
    const bridge = await platformService.revokeFleetBridge(
      req.params.id,
      req.body?.reason,
      req.user,
      req
    );
    res.status(200).json({ success: true, bridge });
  } catch (err) {
    next(err);
  }
};

const listSupportTickets = async (req, res, next) => {
  try {
    const data = await supportTicketService.listAllTickets(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const replySupportTicket = async (req, res, next) => {
  try {
    const ticket = await supportTicketService.replyAsPlatform(
      req.params.id,
      req.user,
      req.body || {},
      req
    );
    res.status(200).json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
};

const updateSupportTicket = async (req, res, next) => {
  try {
    const ticket = await supportTicketService.updateTicketMeta(
      req.params.id,
      req.user,
      req.body || {},
      req
    );
    res.status(200).json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
};

const listPlatformUsers = async (req, res, next) => {
  try {
    const users = await platformService.listPlatformUsers();
    res.status(200).json({ success: true, users });
  } catch (err) {
    next(err);
  }
};

const createPlatformUser = async (req, res, next) => {
  try {
    const user = await platformService.createPlatformUser(req.body || {}, req.user, req);
    res.status(201).json({ success: true, user });
  } catch (err) {
    next(err);
  }
};

const updatePlatformUser = async (req, res, next) => {
  try {
    const user = await platformService.updatePlatformUser(req.params.id, req.body || {}, req.user, req);
    res.status(200).json({ success: true, user });
  } catch (err) {
    next(err);
  }
};

const getOnboardingOverview = async (req, res, next) => {
  try {
    const tenants = await platformService.getOnboardingOverview();
    res.status(200).json({ success: true, tenants });
  } catch (err) {
    next(err);
  }
};

const listAnnouncements = async (req, res, next) => {
  try {
    const announcements = await platformService.listAnnouncements();
    res.status(200).json({ success: true, announcements });
  } catch (err) {
    next(err);
  }
};

const sendAnnouncement = async (req, res, next) => {
  try {
    const announcement = await platformService.sendPlatformAnnouncement(req.body || {}, req.user, req);
    res.status(201).json({ success: true, announcement });
  } catch (err) {
    next(err);
  }
};

const listAuditLogs = async (req, res, next) => {
  try {
    const data = await platformService.listAuditLogs(req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getSystemHealth = async (req, res, next) => {
  try {
    const health = await platformService.getSystemHealth();
    res.status(200).json({ success: true, health });
  } catch (err) {
    next(err);
  }
};

const getPlatformSettings = async (req, res, next) => {
  try {
    const settings = await platformService.getPlatformSettings();
    res.status(200).json({ success: true, settings });
  } catch (err) {
    next(err);
  }
};

const updatePlatformSettings = async (req, res, next) => {
  try {
    const settings = await platformService.updatePlatformSettings(req.body || {}, req.user, req);
    res.status(200).json({ success: true, settings });
  } catch (err) {
    next(err);
  }
};

const startSupportAccess = async (req, res, next) => {
  try {
    const session = await platformService.startSupportAccess(req.body || {}, req.user, req);
    res.status(201).json({ success: true, session });
  } catch (err) {
    next(err);
  }
};

const revokeSupportAccess = async (req, res, next) => {
  try {
    const session = await platformService.revokeSupportAccess(req.params.id, req.user, req);
    res.status(200).json({ success: true, session });
  } catch (err) {
    next(err);
  }
};

const listActiveSupportAccess = async (req, res, next) => {
  try {
    const sessions = await platformService.listActiveSupportAccess(req.user);
    res.status(200).json({ success: true, sessions });
  } catch (err) {
    next(err);
  }
};

const getBackupStatus = async (req, res, next) => {
  try {
    const backupService = require('../services/backupService');
    const summary = await backupService.getBackupStatusSummary();
    res.status(200).json({ success: true, ...summary });
  } catch (err) {
    next(err);
  }
};

const runBackupNow = async (req, res, next) => {
  try {
    const backupService = require('../services/backupService');
    const backup = await backupService.createEncryptedBackup();
    await platformService.recordAuditLog({
      actorUserId: req.user._id,
      actorRole: req.user.role,
      action: 'PLATFORM_BACKUP_CREATED',
      targetEntity: 'BackupRecord',
      targetId: backup.backupId,
      reason: 'Manual encrypted backup triggered from Platform Control Center',
      req,
    });
    res.status(201).json({ success: true, backup });
  } catch (err) {
    next(err);
  }
};

const getFeatureCatalog = async (req, res) => {
  const { FEATURE_CATALOG } = require('../services/saasUsageEntitlementService');
  res.status(200).json({ success: true, features: FEATURE_CATALOG });
};

module.exports = {
  getFeatureCatalog,
  getBackupStatus,
  runBackupNow,
  login,
  getMe,
  getDashboard,
  listTenants,
  getTenantDetails,
  updateTenantStatus,
  listPayments,
  listInvoices,
  getRevenueReport,
  exportRevenueCsv,
  listDeviceFleet,
  disableDevice,
  revokeBridge,
  listSupportTickets,
  replySupportTicket,
  updateSupportTicket,
  listPlatformUsers,
  createPlatformUser,
  updatePlatformUser,
  getOnboardingOverview,
  listAnnouncements,
  sendAnnouncement,
  listAuditLogs,
  getSystemHealth,
  getPlatformSettings,
  updatePlatformSettings,
  startSupportAccess,
  revokeSupportAccess,
  listActiveSupportAccess,
};
