# GymOS k6 Performance & Capacity Testing Framework

## Structure
- `config/env.js`: Environment configuration and production-target safety abort.
- `datasets/seed.js`: Multi-tenant realistic dataset generator (`small`, `medium`, `growing`, `large`).
- `helpers/`: Reusable auth, custom k6 metrics, and realistic mixed workload generators.
- `thresholds/sla.js`: Engineering p95 latency and error-rate SLA thresholds.
- `scenarios/`: Modular k6 load, arrival-rate, stress, spike, soak, biometric, isolation, financial concurrency, and cache stampede tests.
- `scripts/`: Isolated Node.js harness (`MongoMemoryReplSet` + `RedisMemoryServer` + Express + BullMQ + Socket.IO) plus specialized Node.js capacity drivers (`bullmq-capacity.js`, `websocket-capacity.js`, `db-scalability.js`, `failure-recovery.js`).

## Reproduction
Run from repository root:
```bash
node performance-testing/k6/scripts/harness.js --suite=baseline --dataset=small
```
