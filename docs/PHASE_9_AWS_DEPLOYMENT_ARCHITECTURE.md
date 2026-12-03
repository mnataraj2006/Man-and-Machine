# Man & Machine — Phase 9 AWS Deployment Architecture

- **IaC Template**: [cloudformation-ecs-fargate.yaml](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/infra/aws/cloudformation-ecs-fargate.yaml)
- **Containers**: [backend/Dockerfile](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/Dockerfile) and [frontend/Dockerfile](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/frontend/Dockerfile)
- **Recommended Tiers**:
  - **Tier A (Pilot Launch)**: 1–2 ECS Fargate tasks (`0.5 vCPU / 1 GB`), MongoDB Atlas M10+, S3/CloudFront frontend.
  - **Tier B (Growing SaaS)**: 2+ ECS Fargate API tasks behind ALB + dedicated worker task + ElastiCache Redis.
  - **Tier C (Commercial Scale)**: Auto-scaling ECS Fargate cluster + dedicated background workers + Atlas M30+ ReplicaSet.
- **Note**: Zero chargeable AWS resources were created during Phase 9.
