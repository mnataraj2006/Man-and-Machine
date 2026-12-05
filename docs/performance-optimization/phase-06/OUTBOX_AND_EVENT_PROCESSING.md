# Outbox & Event Processing

Updated `backend/src/services/outboxService.js`:
- Post-commit best-effort dispatch to `outbox-events` with deterministic `jobId: outbox-${doc._id}` when `mode === 'bullmq' && !session`.
- Backup relay `sched-outbox-relay` sweeps any un-dispatched outbox rows every 30s.
