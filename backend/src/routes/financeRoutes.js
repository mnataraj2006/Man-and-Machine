const express = require('express');
const router = express.Router();
const { protect, authorizeTenantAdminPortal } = require('../middleware/authMiddleware');
const { requireTenantPermission } = require('../utils/tenantPermissions');
const { requireFeature } = require('../services/saasUsageEntitlementService');
const financeController = require('../controllers/financeController');
const invoicePrintController = require('../controllers/invoicePrintController');

// Strict defense-in-depth: every Finance endpoint requires authenticated staff role + entitlement
router.use(protect);
router.use(authorizeTenantAdminPortal('GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT'));
router.use(requireFeature('FINANCIAL_ANALYTICS'));

// Summary
router.get('/summary', requireTenantPermission('reports.view_financial'), financeController.getSummary);

// Invoices
router.get('/invoices', requireTenantPermission('invoices.read'), financeController.getInvoices);
router.get('/invoices/today', requireTenantPermission('invoices.read'), financeController.getTodayInvoices);
router.get('/invoices/:id', requireTenantPermission('invoices.read'), financeController.getInvoiceById);
router.post('/invoices', requireTenantPermission('invoices.create'), financeController.createInvoice);
router.post('/invoices/:id/payments', requireTenantPermission('payments.create'), financeController.recordInvoicePayment);
router.patch('/invoices/:id/cancel', requireTenantPermission('payments.refund'), financeController.cancelInvoice);
router.patch('/invoices/:id/refund', requireTenantPermission('payments.refund'), financeController.refundInvoice);
router.post('/invoices/:id/reminder', requireTenantPermission('invoices.read'), financeController.sendInvoiceReminder);

// Receipts
router.get('/payments/:id/receipt', requireTenantPermission('payments.read'), financeController.getPaymentReceipt);

// Cash Desk Approval Workflow
router.get('/cash-approvals', requireTenantPermission('payments.read'), financeController.getCashApprovals);
router.post('/cash-approvals/:id/approve', requireTenantPermission('payments.approve'), financeController.approveCashPayment);
router.post('/cash-approvals/:id/reject', requireTenantPermission('payments.approve'), financeController.rejectCashPayment);

// Collections
router.get('/collections/daily', requireTenantPermission('reports.view_financial'), financeController.getDailyCollections);
router.get('/collections/monthly', requireTenantPermission('reports.view_financial'), financeController.getMonthlyCollections);

// Expenses
router.get('/expenses', requireTenantPermission('expenses.read'), financeController.getExpenses);
router.post('/expenses', requireTenantPermission('expenses.create'), financeController.createExpense);
router.put('/expenses/:id', requireTenantPermission('expenses.adjust'), financeController.updateExpense);
router.patch('/expenses/:id/cancel', requireTenantPermission('expenses.adjust'), financeController.cancelExpense);

// Finance Config
router.get('/config', requireTenantPermission('payments.read'), financeController.getConfig);
router.put('/config', requireTenantPermission('settings.manage'), financeController.updateConfig);

// Custom Invoice Printing System & Template Designer
router.get('/print/bootstrap', requireTenantPermission('payments.read'), invoicePrintController.getBootstrap);
router.get('/print/profiles', requireTenantPermission('payments.read'), invoicePrintController.listProfiles);
router.post('/print/profiles', requireTenantPermission('settings.manage'), invoicePrintController.createProfile);
router.put('/print/profiles/:id', requireTenantPermission('settings.manage'), invoicePrintController.updateProfile);
router.patch('/print/profiles/:id/default', requireTenantPermission('settings.manage'), invoicePrintController.setDefaultProfile);
router.post('/print/profiles/:id/duplicate', requireTenantPermission('settings.manage'), invoicePrintController.duplicateProfile);
router.delete('/print/profiles/:id', requireTenantPermission('settings.manage'), invoicePrintController.archiveProfile);
router.get('/print/templates', requireTenantPermission('payments.read'), invoicePrintController.listTemplates);
router.post('/print/templates', requireTenantPermission('settings.manage'), invoicePrintController.saveTemplate);
router.post('/print/templates/:id/duplicate', requireTenantPermission('settings.manage'), invoicePrintController.duplicateTemplate);
router.post('/print/templates/restore-defaults', requireTenantPermission('settings.manage'), invoicePrintController.restoreBuiltInTemplates);

module.exports = router;
