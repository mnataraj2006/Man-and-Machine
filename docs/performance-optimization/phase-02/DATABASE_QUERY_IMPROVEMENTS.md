# Database Query Improvements

Added three narrowly scoped indexes:
- `memberships`: `{ tenantId: 1, status: 1, expiryDate: 1 }` and `{ tenantId: 1, expiryDate: 1 }`
- `clientprofiles`: `{ tenantId: 1, userId: 1, createdAt: -1 }`

## Explain Verification (5,000-member dataset)

| Query | Execution (ms) | Docs Examined | Returned | COLLSCAN | Blocking SORT |
|---|---:|---:|---:|---|---|
| ClientProfile walk-in pagination (tenantId + userId:null + sort createdAt) | 2 | 25 | 25 | false | false |
| Membership active expiry lookup (tenantId + status + expiryDate) | 1 | 25 | 25 | false | false |
| Membership default list (tenantId + sort expiryDate) | 1 | 25 | 25 | false | false |
