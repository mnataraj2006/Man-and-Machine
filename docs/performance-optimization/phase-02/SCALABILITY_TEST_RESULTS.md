# Concurrency & Dataset Scalability Results

## Concurrency Ramp (`/api/admin/clients?limit=25`, 10 gyms / 5k members)

| Concurrency | RPS | p50 (ms) | p95 (ms) | Error % | Event Loop p95 (ms) |
|---:|---:|---:|---:|---:|---:|
| 1 | 27.9 | 35.04 | 38.57 | 0% | 16.91 |
| 5 | 47 | 101.16 | 134.94 | 0% | 20.12 |
| 10 | 55.74 | 172.51 | 205.48 | 0% | 38.01 |
| 25 | 52.37 | 462.75 | 491.2 | 0% | 75.5 |
| 50 | 54.29 | 898.74 | 1076.2 | 0% | 183.5 |
| 100 | 47.28 | 2055.88 | 2463.77 | 0% | 353.37 |

## Dataset Scalability (c=10, 25 records/page)

| Gyms | Members | `clientsList` p95 | `clientsList` Payload | `membershipsList` p95 | `membershipsList` Payload |
|---:|---:|---:|---:|---:|---:|
| 10 | 5000 | 202.12 ms | 18175 B | 195.66 ms | 20031 B |
| 50 | 25000 | 264.24 ms | 18175 B | 174.01 ms | 20031 B |
| 100 | 50000 | 481.46 ms | 18175 B | 290.3 ms | 20031 B |
