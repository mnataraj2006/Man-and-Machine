# Safe Index Deployment Guide

1. Run dry-run: `node backend/src/scripts/safeIndexMigration.js`
2. Review missing additive indexes and confirm `totalConflicts === 0`.
3. Apply in maintenance window: `node backend/src/scripts/safeIndexMigration.js --apply`.
