# Man & Machine — Phase 7 Platform Migration Requirements

No additional schema migrations beyond Phases 2–6 are required for Phase 7. All production migrations remain deferred pending backup and explicit owner approval (`NODE_ENV=production node backend/src/scripts/migrationRunner.js --apply --confirm-production`).
