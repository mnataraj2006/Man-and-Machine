# BullMQ Architecture & Design

- **Package**: `bullmq: 6.7.12`
- **Files**:
  - `backend/src/jobs/queueRedis.js`
  - `backend/src/jobs/queueConfig.js`
  - `backend/src/jobs/queueRegistry.js`
  - `backend/src/jobs/processors/registerAllProcessors.js`
  - `backend/src/jobs/schedulers/registerSchedulers.js`
- **Modes**: `BACKGROUND_PROCESSING_MODE=legacy|bullmq|disabled`
- **Roles**: `PROCESS_ROLE=api|worker|scheduler|all`
