# MongoDB Query Optimization

- Cast `tenantId` to `ObjectId` in `getDashboardOverview` aggregations so `$match` uses indexes.
- Replaced 6 `Payment.find` + JS `.reduce()` calls in `getFinancialOverview` with 1 `Payment.aggregate` `$facet`.
- Added `tenantId`, `.lean()`, and `.select()` to `getReportsData`.
