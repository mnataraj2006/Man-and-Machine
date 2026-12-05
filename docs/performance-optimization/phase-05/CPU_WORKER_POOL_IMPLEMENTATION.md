# CPU Worker Pool Implementation

Reusable fixed-size worker pool (`Math.min(4, cpus)`) with automatic crash respawn and `shutdown()` hook in `server.js`.
