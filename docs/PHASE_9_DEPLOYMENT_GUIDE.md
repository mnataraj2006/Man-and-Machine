# Man & Machine — Phase 9 Deployment Guide

1. **Build Containers**:
   ```bash
   docker build -t man-and-machine-api ./backend
   docker build -t man-and-machine-web ./frontend
   ```
2. **Database Migrations (Explicit Approval Required)**:
   ```bash
   NODE_ENV=production node backend/src/scripts/migrationRunner.js --apply --confirm-production
   ```
3. **Deploy CloudFormation Stack**: Deploy [cloudformation-ecs-fargate.yaml](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/infra/aws/cloudformation-ecs-fargate.yaml) to `staging` first, verify `/api/health/ready`, then promote to `production` with explicit owner approval.
