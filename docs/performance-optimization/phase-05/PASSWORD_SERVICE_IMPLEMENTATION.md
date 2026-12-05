# Password Service Implementation

Created `passwordWorker.js` and `passwordService.js` (poolSize=2, maxQueue=64, timeout=10s, 503 `AUTH_BUSY` overload guard, crash respawn, graceful shutdown).
