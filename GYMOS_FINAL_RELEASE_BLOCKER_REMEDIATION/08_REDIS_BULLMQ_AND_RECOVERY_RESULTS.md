# Redis, BullMQ & Recovery Results

- Verified `queue_recovery_results.json`: API without workers reports `healthy: false` (`NO_ACTIVE_DISTRIBUTED_WORKERS`); after starting workers, reports `healthy: true` (`totalDistributedWorkers: 14`). Scheduler registration returned `ok: true` (`5/5`).
