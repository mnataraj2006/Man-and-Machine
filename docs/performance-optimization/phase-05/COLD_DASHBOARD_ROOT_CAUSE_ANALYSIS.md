# Cold Dashboard Root Cause Analysis

`computeFinanceSummary` unconditionally ran `ensureLegacyInvoicesSynced()` scanning all unlinked `Payment` and `Membership` records across all tenants on the first cold request (31.6s), followed by 14+ full-doc `find()` queries and N+1 branch loops.
