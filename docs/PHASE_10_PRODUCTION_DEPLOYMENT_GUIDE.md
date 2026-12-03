# PHASE 10 — PRODUCTION DEPLOYMENT GUIDE

This guide covers controlled deployment of Man & Machine across MongoDB Atlas, AWS ECS Fargate, Vercel/S3+CloudFront frontend hosting, Razorpay, and the gym Windows ADMS Bridge.

---

## 1. Required Production Environment Variables (`backend`)

Validated on startup by [envValidator.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/config/envValidator.js):

| Variable | Requirement in `production` / `staging` | Purpose |
|---|---|---|
| `NODE_ENV` | `production` | Enables strict replica-set transactions, secure error responses, and production guards |
| `APP_ENV` | `staging` or `production` | Environment label exposed in `/api/health/ready` |
| `MONGODB_URI` | Atlas SRV URI (never localhost) | Primary multi-tenant replica-set database |
| `JWT_SECRET` | >= 32 random chars (no defaults/placeholders) | JWT signing key |
| `CLIENT_URL` / `FRONTEND_URL` | Deployed HTTPS origin | Strict CORS allowlist |
| `SAAS_BILLING_MODE` | `sandbox` (pilot) or `live` (commercial) | Controls Razorpay live validation |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Mandatory when `SAAS_BILLING_MODE=live` | Live checkout orders and HMAC webhook verification |

---

## 2. Cloud Infrastructure (AWS ECS Fargate + CloudFormation)

1. Review [cloudformation-ecs-fargate.yaml](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/infra/aws/cloudformation-ecs-fargate.yaml) parameters (`VpcId`, subnets, ECR image URI, ACM Certificate ARN, Secrets Manager ARNs).
2. Deploy CloudFormation stack to target AWS region:
   - Target port: backend Node server port (default `5000`)
   - Health check path: `/api/health/ready`
   - Encryption: KMS keys for logs/backups + TLS termination at ALB
3. Configure GitHub Actions OIDC/deployment secrets for [ci-cd.yml](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/.github/workflows/ci-cd.yml).

---

## 3. Database & Application Cutover Sequence

1. **Snapshot & Migrate Atlas**: Follow [PHASE_10_PRODUCTION_MIGRATION_RUNBOOK.md](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/docs/PHASE_10_PRODUCTION_MIGRATION_RUNBOOK.md).
2. **Deploy Backend Container**: Build Docker image (`backend/Dockerfile`) and roll ECS service; verify `/api/health/ready` returns `200 OK` with `database: connected`.
3. **Build & Publish Frontend**:
   ```bash
   npm --prefix frontend ci
   VITE_API_URL=https://api.your-domain.com/api npm --prefix frontend run build
   ```
   Publish `frontend/dist/` to Vercel/CloudFront with SPA rewrite fallback to `/index.html`.
4. **Verify Health & Workers**:
   - Sign into `/platform/login` as `PLATFORM_OWNER`
   - Enroll TOTP MFA and save offline recovery codes
   - Verify System Health shows `outboxWorker: ACTIVE` and zero backlog/dead-letter anomalies.

---

## 4. Razorpay Live Cutover (Pilot -> Commercial)

1. Complete Razorpay KYC and activate webhook endpoint `https://api.your-domain.com/api/billing/webhook`.
2. Update Secrets Manager `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and set `SAAS_BILLING_MODE=live`.
3. Run a controlled Rs. 1 / Rs. 10 live subscription checkout test for an internal test tenant and verify `SaasPayment`, `SaasInvoice`, webhook idempotency, and GST invoice sequence.
