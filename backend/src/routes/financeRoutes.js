const express = require('express');
const router = express.Router();
const { protect, authorizeTenantAdminPortal } = require('../middleware/authMiddleware');
const { requireTenantPermission } = require('../utils/tenantPermissions');
const { requireFeature } = require('../services/saasUsageEntitlementService');
const financeController = require('../controllers/financeController');

// Strict defense-in-depth: every Finance endpoint requires authenticated staff role + entitlement
router.use(protect);
router.use(authorizeTenantAdminPortal('GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT'));
router.use(requireFeature('FINANCIAL_ANALYTICS'));

// Summary
router.get('/summary', financeController.getSummary);

// Invoices
router.get('/invoices', financeController.getInvoices);
router.get('/invoices/today', financeController.getTodayInvoices);
router.get('/invoices/:id', financeController.getInvoiceById);
router.post('/invoices', financeController.createInvoice);
router.post('/invoices/:id/payments', financeController.recordInvoicePayment);
router.patch('/invoices/:id/cancel', requireTenantPermission('payments.refund'), financeController.cancelInvoice);
router.patch('/invoices/:id/refund', requireTenantPermission('payments.refund'), financeController.refundInvoice);
router.post('/invoices/:id/reminder', financeController.sendInvoiceReminder);

// Receipts
router.get('/payments/:id/receipt', financeController.getPaymentReceipt);

// Cash Desk Approval Workflow
router.get('/cash-approvals', financeController.getCashApprovals);
router.post('/cash-approvals/:id/approve', requireTenantPermission('payments.approve'), financeController.approveCashPayment);
router.post('/cash-approvals/:id/reject', requireTenantPermission('payments.approve'), financeController.rejectCashPayment);

// Collections
router.get('/collections/daily', financeController.getDailyCollections);
router.get('/collections/monthly', financeController.getMonthlyCollections);

// Expenses
router.get('/expenses', requireTenantPermission('expenses.read'), financeController.getExpenses);
router.post('/expenses', requireTenantPermission('expenses.create'), financeController.createExpense);
router.put('/expenses/:id', requireTenantPermission('expenses.adjust'), financeController.updateExpense);
router.patch('/expenses/:id/cancel', requireTenantPermission('expenses.adjust'), financeController.cancelExpense);

// Finance Config
router.get('/config', financeController.getConfig);
router.put('/config', requireTenantPermission('settings.manage'), financeController.updateConfig);

module.exports = router;
