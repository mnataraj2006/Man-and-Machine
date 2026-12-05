# Multi-Tenant Scalability Audit

- **Tested Baseline**: 10 gyms, 5,000 members, 20 biometric devices.
- **Saturation**: On `/api/admin/clients?limit=25`, throughput peaked at **1.79 rps** (`c=5`) and degraded to **1.54 rps** (`c=10`, **6,702.87 ms p95**), triggering the `p95 > 5000ms` safety stop.
- **50/100/500/1000-Gym Scale**: Not tested in Phase 1 (`null` in `multi_tenant_scalability_results.json`).
