# Process Separation: API, Worker & Scheduler

- `backend/src/apiOnly.js` (`PROCESS_ROLE=api`)
- `backend/src/worker.js` (`PROCESS_ROLE=worker`, supports `WORKER_GROUPS` subsetting)
- `backend/src/scheduler.js` (`PROCESS_ROLE=scheduler`)
- `backend/src/server.js` (`PROCESS_ROLE=all` fallback/monolith)
- `backend/package.json` scripts: `start:api`, `start:worker`, `start:scheduler`, `start:all`.
