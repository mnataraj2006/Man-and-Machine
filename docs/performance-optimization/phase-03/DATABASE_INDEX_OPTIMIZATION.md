# Database Index Optimization

Added 3 targeted compound indexes:
- `payments`: `{ tenantId: 1, status: 1, date: -1 }`
- `attendances`: `{ tenantId: 1, date: -1 }` and `{ tenantId: 1, branchId: 1, checkInTime: 1 }`

All 12 tested `explain('executionStats')` queries showed **0 COLLSCANs** and **0 blocking SORTs**.
