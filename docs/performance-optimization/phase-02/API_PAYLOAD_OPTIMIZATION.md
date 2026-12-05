# API Payload Optimization

| Endpoint | Phase 1 Uncompressed | Phase 2 Uncompressed | Phase 2 Gzip | Reduction |
|---|---:|---:|---:|---:|
| `GET /api/admin/clients?limit=25` | 2842833 B | 18175 B | 1142 B | -99.36% |
| `GET /api/admin/memberships?limit=25` | 702896 B | 20031 B | 1178 B | -97.15% |
| `GET /api/admin/payments?limit=25` | 20167 B | 12142 B | 846 B | -39.79% |
