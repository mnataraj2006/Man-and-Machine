# Deployment Infrastructure Audit

render.yaml defines npm ci, npm start and /api/health/ready. The repository also contains frontend/vercel.json, Dockerfiles and infra/aws/cloudformation-ecs-fargate.yaml. server.js validates the environment before connecting, then runs branch seeding, admin seeding and platform bootstrap. docs/PHASE_9_BACKUP_AND_DISASTER_RECOVERY.md documents recovery; a timed independent restore was not performed. Validate deployed indexes, worker topology, durable uploads, restore timing and bridge replacement before commercial rollout.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| DB-002 | P1 | API startup seeds legacy branches without tenant ownership | backend/src/config/seedBranches.js:39 |
| PERF-001 | P2 | Entitlement invalidation is local to one API process | backend/src/services/saasUsageEntitlementService.js:322 |
