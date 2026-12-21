const reportService = require('../services/reportService');
const employeeAuditService = require('../services/employeeAuditService');
const membershipUpgradeService = require('../services/membershipUpgradeService');

const makeHandler = (serviceFn) => async (req, res, next) => {
  try {
    const data = await serviceFn(req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getAuditFacets = async (req, res, next) => {
  try {
    const facets = await employeeAuditService.getAuditReportFacets(req.user);
    res.status(200).json({ success: true, ...facets });
  } catch (err) {
    next(err);
  }
};

const logAuditExport = async (req, res, next) => {
  try {
    const { reportKey = 'audit', format = 'CSV', rowCount = 0, filters = {} } = req.body || {};
    await employeeAuditService.recordAuditEvent({
      tenantId: req.user?.tenantId || null,
      branchId: req.user?.branchId || null,
      actor: req.user,
      module: 'AUDIT',
      action: 'AUDIT_EXPORTED',
      targetEntity: 'ReportExport',
      targetId: String(reportKey),
      entityName: `${reportKey} (${String(format).toUpperCase()})`,
      newState: { reportKey, format: String(format).toUpperCase(), rowCount: Number(rowCount) || 0, filters },
      reason: `Exported ${reportKey} report as ${String(format).toUpperCase()}`,
      severity: 'SENSITIVE',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getSummary: makeHandler(reportService.getReportsSummary),
  getMembers: makeHandler(reportService.getMemberReport),
  getMemberships: makeHandler(reportService.getMembershipReport),
  getAttendance: makeHandler(reportService.getAttendanceReport),
  getRevenue: makeHandler(reportService.getRevenueReport),
  getPayments: makeHandler(reportService.getPaymentReport),
  getExpenses: makeHandler(reportService.getExpenseReport),
  getTrainers: makeHandler(reportService.getTrainerReport),
  getLeads: makeHandler(reportService.getLeadReport),
  getBranches: makeHandler(reportService.getBranchReport),
  // Centralized Employee Activity & Audit Reports
  getAuditEvents: makeHandler(employeeAuditService.getAuditEvents),
  getAuditFacets,
  getMemberModifications: makeHandler(employeeAuditService.getMemberModificationReport),
  getMembershipModifications: makeHandler(employeeAuditService.getMembershipModificationReport),
  getMembershipExtensions: makeHandler(employeeAuditService.getMembershipExtensionReport),
  getMemberDeletions: makeHandler(employeeAuditService.getMemberDeletionReport),
  getMembershipPlanChanges: makeHandler(employeeAuditService.getMembershipPlanChangeReport),
  getMembershipUpgrades: makeHandler(membershipUpgradeService.getUpgradeReport),
  logAuditExport,
};
