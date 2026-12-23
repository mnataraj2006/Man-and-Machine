# GymOS — Financial Reconciliation Guide (Phase 3D)

- **PO-45 (`runFinancialReconciliation`):** Strictly read-only. Separates `LIVE` and `SANDBOX` environments. Detects duplicate `paymentId` values, invoice total mismatches (`subtotal - discountAmount + taxAmount !== totalAmount`), and coupon redemption references missing an invoice. Never mutates financial records.
- **PO-21 (`getRefundReconciliation`):** Read-only view of `REFUNDED`, `PARTIALLY_REFUNDED`, and `REFUND_PENDING` `SaasPayment` records. Never initiates duplicate refunds.
- **PO-44 (`previewInvoiceMaintenance` / `executeInvoiceMaintenance`):** Requires dry-run preview generation returning `previewId` + SHA-256 `previewHash` (15-minute expiry). Execution rejects stale/expired previews (`409`), enforces `INVOICE_MAINTENANCE_EXECUTE` step-up + operator reason, and records a durable audit event without rewriting historical financial amounts.
