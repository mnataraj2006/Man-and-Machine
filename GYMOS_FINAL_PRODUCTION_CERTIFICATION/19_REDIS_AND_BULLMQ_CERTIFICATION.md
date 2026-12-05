# Redis & BullMQ Certification

Upgraded `queueRegistry.js` (`getQueueHealthMetrics` now queries `q.getWorkers()` for distributed worker availability) and `registerSchedulers.js` (reports `missingQueues` / `failedSchedulers`). `phase4RedisIntegration.test.js` and `phase6BullmqIntegration.test.js` passed (`exit code 0`).
