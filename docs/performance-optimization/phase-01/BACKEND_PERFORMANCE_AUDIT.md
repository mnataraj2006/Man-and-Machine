# Backend Performance Audit

- **Middleware Bottleneck**: `backend/src/middleware/authMiddleware.js` runs `RevokedToken.exists` + `User.findById` + 2 `.populate()` calls without `.lean()` on every protected request.
- **Controller Bottleneck**: `backend/src/controllers/adminController.js:971-975` (`getClients`) runs `ClientProfile.find(walkInQuery).populate('branchId').populate('trainerId').sort({ createdAt: -1 }).lean()` with **no `.limit()`**, causing 2.84 MB responses and 823 ms event-loop lag p95.
- **CPU Bottleneck**: `authLogin` bcrypt hashing causes 660.08 ms event-loop p95 lag at just 5 concurrent users.
