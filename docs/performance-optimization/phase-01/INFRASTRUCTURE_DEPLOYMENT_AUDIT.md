# Infrastructure & Deployment Audit

- **Current Topology**: Single-process Node.js server handling HTTP, Socket.IO, static `/uploads`, and 5 background schedulers, backed by a single MongoDB deployment.
- **Hardware Baseline**: 2 physical cores / 4 logical cores, 7,943 MB RAM, Windows 11 Pro, Node `v22.18.0`.
- **SPOFs**: Single API process, process-local cache, and unsharded/single-primary MongoDB write path for rate limiting.
