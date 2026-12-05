# Before-and-After Performance Results (10 Gyms / 5,000 Members, c=10)

| Metric | Phase 1 | Phase 2 | Improvement |
|---|---:|---:|---:|
| `clientsList` p95 | 8891.14 ms | 377.78 ms | **-95.75%** |
| `clientsList` RPS | 1.24 | 34.86 | **28.11x** |
| `clientsList` Payload | 2842833 B | 18175 B | **-99.36%** |
| `clientsList` Event Loop p95 | 823.13 ms | 47.78 ms | **-94.2%** |
| `membershipsList` p95 | 2130.86 ms | 212.61 ms | **-90.02%** |
| `membershipsList` RPS | 6.28 | 50.37 | **8.02x** |
| `membershipsList` Payload | 702896 B | 20031 B | **-97.15%** |
| `membershipsList` Event Loop p95 | 308.54 ms | 39.42 ms | **-87.22%** |
