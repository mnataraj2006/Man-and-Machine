# Queue Topology & Configuration

| Queue | Concurrency | Rate Limiter | Lock Duration | Attempts |
|---|---:|---|---:|---:|
| `sms-scheduler` | 4 | 25 / 1000 ms | 60,000 ms | 5 |
| `notifications` | 5 | 30 / 1000 ms | 30,000 ms | 5 |
| `biometric-retry` | 4 | 20 / 1000 ms | 60,000 ms | 6 |
| `membership-expiry` | 2 | 10 / 1000 ms | 120,000 ms | 4 |
| `saas-renewal` | 2 | 10 / 1000 ms | 120,000 ms | 4 |
| `outbox-events` | 6 | 60 / 1000 ms | 45,000 ms | 6 |
| `maintenance` | 1 | 2 / 1000 ms | 300,000 ms | 2 |
