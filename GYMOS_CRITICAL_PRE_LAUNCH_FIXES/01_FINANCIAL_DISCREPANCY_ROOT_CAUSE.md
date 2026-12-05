# Financial Discrepancy Root Cause

1. The previous fixture passed `dueAmount: 800` instead of `balanceAmount: 800` to `Invoice.create()`, so Mongoose stripped `dueAmount` and defaulted `balanceAmount: 0`, causing `computeFinanceSummary()` to accurately return `pendingBalance: 0`.
2. Additionally, `recordPaymentOnInvoice` in `backend/src/services/financeService.js` omitted `tenantId: invoice.tenantId` when calling `Payment.create()`, which hid subsequent payments from tenant-scoped aggregations when called outside an HTTP tenant context.
