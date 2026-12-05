# Queue Observability & Platform Endpoints

Added to `backend/src/controllers/platformController.js` and `backend/src/routes/platformRoutes.js`:
- `GET /api/platform/queues/health`
- `GET /api/platform/queues/:queueName/failed`
- `POST /api/platform/queues/:queueName/failed/:jobId/retry`
- `POST /api/platform/maintenance/legacy-invoice-sync`
