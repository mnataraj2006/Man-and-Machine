# Financial & Dashboard Calculation Fixes (CALC-001 & DATA-003)

## CALC-001: Dashboard Pending Balance & Reminders
- Updated `backend/src/services/dashboardMetricsService.js` to match `Invoice` schema `status: { $in: ['PENDING', 'PARTIALLY_PAID'] }` and `$balanceAmount` / `balanceAmount` instead of obsolete `'PARTIAL'` and `$balanceDue`.

## DATA-003: Dashboard Member Counts
- Updated `dashboardMetricsService.js` to count `ClientProfile` documents for `totalMemberCount` / `inactiveMemberCount` and group `Membership` documents by `{ $ifNull: ['$clientProfileId', '$userId'] }` for `activeMemberCount` and `membershipExpiryCount`.

## Deterministic Fixture Verification
- `financeSummary`: Gross `₹6000`, Collected `₹5000`, Pending `₹1000`, Expenses `₹1200`, Net `₹3800`.
- `dashboardKpis`: `pendingBalance = 1000`, `activeMemberCount = 2`, `totalMemberCount = 3`, `pendingBalanceReminderCount = 1`.
