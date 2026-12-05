# Legacy Invoice Maintenance Controls

Implemented in `backend/src/services/legacyInvoiceMaintenanceService.js`:
- Gated behind `ENABLE_LEGACY_INVOICE_SYNC=true` (disabled by default).
- Supports `dryRun`, tenant scoping, and bounded execution on the `maintenance` queue (concurrency 1).
- Exposed via `POST /api/platform/maintenance/legacy-invoice-sync`.
