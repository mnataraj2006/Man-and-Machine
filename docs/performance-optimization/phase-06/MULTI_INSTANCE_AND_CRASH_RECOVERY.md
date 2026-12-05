# Multi-Instance & Crash Recovery

Verified in `phase6BullmqIntegration.test.js`:
- Multi-instance scheduler deduplication passed.
- Worker `SIGKILL` crash recovery passed.
- Graceful drain via POSIX signals and Windows IPC `SHUTDOWN` exited cleanly with code `0`.
