# Membership Renewal Regression Fix (REL-001)

- **Root Cause**: `financeService.generateSequentialNumber` created `FinanceCounter` with `seq: 1` even when an `Invoice` or `Payment` with `ALP-ALP-2026-000001` already existed, triggering MongoDB `E11000` (`409`).
- **Fix**: Before inserting a new `FinanceCounter`, `generateSequentialNumber` queries the highest existing sequence number for that tenant/prefix/branch/year and seeds `startSeed = Math.max(startSeed, existingMaxSeq + 1)`.
- **Verification**: `npm run test:renewal` now passes completely with all unique indexes and idempotency checks intact.
