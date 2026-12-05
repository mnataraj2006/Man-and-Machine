# Complete Benchmark Results

Dataset: **10 gyms, 5,000 members, 20 devices** on `MongoMemoryReplSet 7.0.14`.

| Endpoint | Concurrency | Requests | RPS | p50 (ms) | p95 (ms) | Error % | Avg Payload (B) | Event Loop p95 (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|


## Concurrency Ramp (`/api/admin/clients?limit=25`)

| Concurrency | RPS | p95 (ms) | Error % | Notes |
|---:|---:|---:|---:|---|
