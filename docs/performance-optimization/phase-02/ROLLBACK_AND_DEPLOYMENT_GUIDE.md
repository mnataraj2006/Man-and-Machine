# Rollback & Deployment Guide

## Deployment
1. Build and deploy updated `backend/` and `frontend/dist/`.
2. Ensure the 3 new indexes on `memberships` and `clientprofiles` are created in production (`syncIndexes()` or rolling `createIndex({ ... }, { background: true })`).

## Rollback
1. Revert the Phase 2 commit on `backend/` and `frontend/`.
2. The new indexes are additive and non-breaking, so they may remain safely or be dropped with `dropIndex()` if needed.
