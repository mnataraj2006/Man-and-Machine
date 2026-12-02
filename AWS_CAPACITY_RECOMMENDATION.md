# AWS CAPACITY & ARCHITECTURE RECOMMENDATION

**Based on Measured Benchmarks**: [latest-benchmark.json](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/load-tests/results/latest-benchmark.json) and [PERFORMANCE_AUDIT.md](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/PERFORMANCE_AUDIT.md).

---

## 1. Test-Derived Capacity Model
On our test hardware (`4 logical cores`, `7.76 GB RAM`, single Node.js `v22.18.0` process + local MongoDB):
- **1 backend Node process supports**:
  - **~10–20 concurrent active dashboard users** within a `<500 ms` p95 SLA (`~35–36 RPS` uncached, `~148 RPS` cached).
  - **~50 biometric ADMS punches/sec** (`~3,000 check-ins/min`) with `0%` errors.
  - **500+ tenants in the database** with flat query latency (`p50 ~300 ms`, `p95 ~469–582 ms`) when `tenantId` indexes are used.

*Estimated SaaS sizing (assuming 5–10% of tenants have simultaneous active dashboard users at peak 6 PM rush, and 1–2 biometric punches/min per active gym):*
- **10 gyms**: ~5–15 concurrent users, ~10–15 RPS peak -> **1x EC2 `t3.small` or `t3.medium` + Atlas `M0/M2` (dev) or `M10` (prod)**.
- **50 gyms**: ~20–40 concurrent users, ~30–50 RPS peak -> **1x EC2 `t3.medium` (2 vCPU, 4 GB) + Atlas `M10`** (with tenant-scoped `dashboardCache` fix).
- **100 gyms**: ~40–80 concurrent users, ~60–100 RPS peak -> **2x EC2 `t3.medium` (or 1x `c6i.large`) + ALB + ElastiCache Redis + Atlas `M10/M20`**.
- **500 gyms**: ~150–300 concurrent users, ~250–400 RPS peak -> **Auto-Scaling `c6i.large` (2–4 instances) + ALB + ElastiCache Redis + Atlas `M30` + Dedicated Worker**.
- **1,000 gyms**: ~300–600 concurrent users, ~500–800 RPS peak -> **ECS/EKS or Auto-Scaling `c6i.xlarge` (3–6 instances) + ALB + ElastiCache Redis + Atlas `M40` + Read Replica for Reports**.

---

## 2. AWS Architecture Options Compared

| Option | Stack | Est. Monthly Cost (USD) | Complexity | Scalability | Best Stage |
|---|---|---:|---|---|---|
| **A — Simple / Low Cost** | Vercel/S3 + 1x EC2 `t3.small`/`t3.medium` (Nginx+PM2) + MongoDB Atlas `M10` | **\$85 – \$135/mo** | Low | Vertical up to ~50 gyms | **Stage 1–2 (1–50 gyms)** |
| **B — AWS-Native Single Node** | S3 + CloudFront + 1x EC2 `t3.medium` + S3 Uploads + CloudWatch + Atlas `M10` | **\$95 – \$145/mo** | Low–Medium | Up to ~50 gyms | **Stage 1–2 (Recommended)** |
| **C — Production Scalable** | CloudFront + S3 + ALB + 2x EC2 `t3.medium`/`c6i.large` + ElastiCache Redis + Atlas `M20` | **\$280 – \$450/mo** | Medium | High (HA + multi-AZ, 50–250+ gyms) | **Stage 3–4 (50–500 gyms)** |
| **D — Containerized** | CloudFront + S3 + ALB + ECS Fargate + ElastiCache Redis + Atlas `M30` | **\$450 – \$900+/mo** | High | Very High (auto-scaling, 250–1,000+ gyms) | **Stage 4–5 (250–1,000+ gyms)** |

---

## 3. AWS Cost Breakdown (Approximate On-Demand `ap-south-1` Mumbai / `us-east-1`)

### Small Production (1–50 Gyms — Recommended Starting Setup)
- **REQUIRED**:
  - EC2 `t3.medium` (2 vCPU, 4 GB RAM): ~\$30–\$35/mo
  - EBS gp3 30 GB + snapshots: ~\$3–\$5/mo
  - MongoDB Atlas `M10` (2 GB RAM, 10 GB storage, automated backups): ~\$57–\$65/mo
  - Frontend S3 + CloudFront (1.58 MB bundle, <50 GB/mo): ~\$1–\$5/mo
  - Route53 + ACM SSL: ~\$1/mo (ACM SSL is free)
  - **Total Required**: **~\$92 – \$111 / month**
- **OPTIONAL / FUTURE**:
  - S3 media bucket for member/trainer photos + backups: ~\$2–\$5/mo
  - CloudWatch detailed metrics/logs: ~\$5–\$10/mo
  - ALB (defer until multi-instance): ~\$18–\$22/mo
  - ElastiCache Redis (`cache.t4g.micro`, defer until multi-instance): ~\$12–\$15/mo

### Medium Production (50–250 Gyms)
- ALB + 2x `c6i.large` + ElastiCache Redis + Atlas `M20` + S3 + CloudWatch: **~\$350 – \$500 / month**.

### Large Production (250–1,000+ Gyms)
- ALB + 3–5x `c6i.large` (Auto Scaling) + Dedicated Worker + ElastiCache Redis + Atlas `M30/M40` + Read Replica: **~\$850 – \$1,500+ / month**.

---

## 4. Phased Scaling Plan

| Stage | Gyms | Compute | Database | Cache | Load Balancer | Bottleneck / Upgrade Trigger |
|---|---:|---|---|---|---|---|
| **Stage 1** | 1–10 | 1x EC2 `t3.small` (2 vCPU, 2 GB) | Atlas `M10` | In-memory (tenant-scoped) | Nginx reverse proxy | RAM > 75% or CPU > 70% |
| **Stage 2** | 10–50 | 1x EC2 `t3.medium` (2 vCPU, 4 GB) | Atlas `M10` | In-memory (tenant-scoped) | Nginx reverse proxy | Single-node SPOF or >50 gyms |
| **Stage 3** | 50–250 | 2x `c6i.large` (PM2 / ASG) | Atlas `M20` (`maxPoolSize: 30`) | **ElastiCache Redis** | **AWS ALB** (sticky/WS) | Report aggregations -> Read Replica |
| **Stage 4** | 250–1,000 | 3–4x `c6i.large` + Worker EC2 | Atlas `M30` + Read Replica | ElastiCache Redis | AWS ALB | Biometric burst / worker queue |
| **Stage 5** | 1,000+ | ECS/EKS Fargate auto-scaling | Atlas `M40` / Sharded | Redis Cluster | AWS ALB + WAF | Cross-region DR / DB sharding |

---

## 5. Backup, Disaster Recovery, Observability & Security Checklist

### Backup & Disaster Recovery
- **RPO**: `<= 1 hour` (MongoDB Atlas `M10+` continuous cloud backup / point-in-time recovery).
- **RTO**: `<= 30 minutes` (AMI/launch template + Atlas snapshot restore + `.env` in AWS Secrets Manager / SSM Parameter Store).
- **Mandatory Drill**: Restore an Atlas snapshot to a staging cluster quarterly and verify `migrateToMultiTenant.js --dry-run` and `test-multi-tenant-isolation-e2e.js` pass against it.

### Observability & Alerts
- Monitor: EC2 CPU, RAM, disk (`df`), Nginx 5xx, Node event-loop lag, API `p95`/`p99`, MongoDB Atlas connections & query latency, `/iclock/cdata` error rate, `SchedulerLock` failures.
- Alert thresholds: CPU > 75% (5m), RAM > 80%, Disk > 80%, API 5xx > 1%, API `p95` > 1,000 ms, MongoDB connections > 70% of tier limit, `/api/health` down > 1 min.

### Security Hardening Checklist
- [x] Terminate TLS/HTTPS at Nginx or ALB (ACM certificate).
- [x] Restrict EC2 Security Group: allow `80`/`443` publicly; restrict `22` (SSH) to admin IP/bastion only; never expose Node port `5000` directly if behind Nginx/ALB.
- [x] MongoDB Atlas Network Access: IP allowlist restricted to EC2/NAT Gateway IPs (never `0.0.0.0/0` in production).
- [x] Store `JWT_SECRET`, `MONGODB_URI`, `ADMS_SHARED_SECRET`, SMTP/WhatsApp/SMS secrets in AWS Secrets Manager / Parameter Store (never in git or frontend).
- [x] Keep `NODE_ENV=production` so `ADMS_SHARED_SECRET` / per-tenant `admsBridgeKey` is strictly enforced.
