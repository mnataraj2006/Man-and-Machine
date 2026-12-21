const express = require('express');
const router = express.Router();
const reportController = require('../controllers/reportController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { requireFeature } = require('../services/saasUsageEntitlementService');
const { requireTenantPermission } = require('../utils/tenantPermissions');

router.use(protect);
router.use(requireFeature('ADVANCED_REPORTS'));

const FINANCIAL_REPORT_ROLES = ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT'];
const OPERATIONAL_REPORT_ROLES = ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT'];
const AUDIT_REPORT_ROLES = ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'SUPER_ADMIN'];

// Tenant reports guarded by granular permissions & branch scoping in reportService
router.get('/summary', authorize(...FINANCIAL_REPORT_ROLES), requireTenantPermission('reports.view_financial'), reportController.getSummary);
router.get('/members', authorize(...OPERATIONAL_REPORT_ROLES), requireTenantPermission('members.read'), reportController.getMembers);
router.get('/memberships', authorize(...OPERATIONAL_REPORT_ROLES), requireTenantPermission('memberships.read'), reportController.getMemberships);
router.get('/attendance', authorize(...OPERATIONAL_REPORT_ROLES), requireTenantPermission('attendance.read'), reportController.getAttendance);
router.get('/revenue', authorize(...FINANCIAL_REPORT_ROLES), requireTenantPermission('reports.view_financial'), reportController.getRevenue);
router.get('/payments', authorize(...OPERATIONAL_REPORT_ROLES), requireTenantPermission('payments.read'), reportController.getPayments);
router.get('/expenses', authorize(...FINANCIAL_REPORT_ROLES), requireTenantPermission('expenses.read'), reportController.getExpenses);
router.get('/leads', authorize(...OPERATIONAL_REPORT_ROLES), requireTenantPermission('members.read'), reportController.getLeads);
router.get('/branches', authorize(...FINANCIAL_REPORT_ROLES), requireTenantPermission('reports.view_financial'), reportController.getBranches);

// Trainer reports: Authorized staff see scoped branch/tenant; Trainer is strictly scoped to own data
router.get('/trainers', authorize('GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'TRAINER'), reportController.getTrainers);

// Centralized Employee Activity & Audit Reports (strictly restricted to authorized owners/admins; receptionists excluded)
router.get('/audit', authorize(...AUDIT_REPORT_ROLES), requireTenantPermission('reports.view_audit'), reportController.getAuditEvents);
router.get('/audit/facets', authorize(...AUDIT_REPORT_ROLES), requireTenantPermission('reports.view_audit'), reportController.getAuditFacets);
router.post('/audit/export-log', authorize(...AUDIT_REPORT_ROLES), requireTenantPermission('reports.export_audit'), reportController.logAuditExport);
router.get('/member-modifications', authorize(...AUDIT_REPORT_ROLES), requireTenantPermission('reports.view_audit'), reportController.getMemberModifications);
router.get('/membership-modifications', authorize(...AUDIT_REPORT_ROLES), requireTenantPermission('reports.view_audit'), reportController.getMembershipModifications);
router.get('/membership-extensions', authorize(...AUDIT_REPORT_ROLES), requireTenantPermission('reports.view_audit'), reportController.getMembershipExtensions);
router.get('/member-deletions', authorize(...AUDIT_REPORT_ROLES), requireTenantPermission('reports.view_audit'), reportController.getMemberDeletions);
router.get('/plan-changes', authorize(...AUDIT_REPORT_ROLES), requireTenantPermission('reports.view_audit'), reportController.getMembershipPlanChanges);
router.get('/upgrades', authorize(...OPERATIONAL_REPORT_ROLES), requireTenantPermission('memberships.read'), reportController.getMembershipUpgrades);

module.exports = router;
