# Financial Corrections & Verification

- Added `pre('save')` invariant in `backend/src/models/Invoice.js` keeping `balanceAmount` synchronized with `totalAmount - paidAmount` for `PENDING` / `PARTIALLY_PAID` invoices and `0` for `PAID` / `CANCELLED` / `REFUNDED`.
- Added `tenantId: invoice.tenantId` to `Payment.create()` in `recordPaymentOnInvoice` (`backend/src/services/financeService.js`).
- Created `backend/src/testing/financialReconciliation.test.js`; verified `exactMatch: true` across partial payments, full settlement, over-payment rejection, cancelled invoices, expenses, multi-branch totals, and multi-tenant isolation.
