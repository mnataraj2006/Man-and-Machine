# Phase 5 & Phase 6 Preparation

- **Phase 5**: Offload `bcryptjs` login hashing off the Node event loop.
- **Phase 6**: Migrate the 5 in-process schedulers + `OutboxWorker` to BullMQ on a dedicated non-evicting (`noeviction`) Redis instance.
