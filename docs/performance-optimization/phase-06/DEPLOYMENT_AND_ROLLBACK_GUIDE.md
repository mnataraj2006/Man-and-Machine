# Deployment & Rollback Guide

## Deployment
1. Provision dedicated Redis for BullMQ (`QUEUE_REDIS_URL`, `QUEUE_REDIS_ENABLED=true`).
2. Start API instances with `PROCESS_ROLE=api` (`npm run start:api`).
3. Start Worker instances with `PROCESS_ROLE=worker` (`npm run start:worker`).
4. Start Scheduler instance(s) with `PROCESS_ROLE=scheduler` (`npm run start:scheduler`).

## Rollback
Set `BACKGROUND_PROCESSING_MODE=legacy` and `PROCESS_ROLE=all` to revert to in-process scheduling immediately.
