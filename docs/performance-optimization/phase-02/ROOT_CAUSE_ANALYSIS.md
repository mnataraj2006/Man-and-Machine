# Root Cause Analysis

1. **PERF-001 (`getClients`)**: `ClientProfile.find(walkInQuery)` had no `.skip()`, no `.limit()`, and no explicit `tenantId` filter, fetching all walk-in records and their memberships on every request.
2. **PERF-002 (`getClientMemberships`)**: Endpoint had no pagination (`page`/`limit`) or field projections, returning the entire tenant's `Membership` collection.
3. **REL-001 (`test:renewal` 409)**: `financeService.generateSequentialNumber` seeded new `FinanceCounter` documents at `seq = 1` without checking pre-existing `Invoice`/`Payment` numbers, colliding with fixture invoice `ALP-ALP-2026-000001`.
