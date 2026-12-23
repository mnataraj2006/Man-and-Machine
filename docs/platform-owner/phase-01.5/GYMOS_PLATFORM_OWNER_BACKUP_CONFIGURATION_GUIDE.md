# GymOS — Durable Production Backup Configuration Guide

## Required Environment Variables

Set these in **Render** (backend service environment):

```env
BACKUP_REQUIRE_DURABLE=true
BACKUP_STORAGE_TARGET=S3_OBJECT_STORAGE
S3_BACKUP_BUCKET=<your-private-backup-bucket>
S3_BACKUP_REGION=ap-south-1
S3_BACKUP_ACCESS_KEY_ID=<scoped-iam-access-key>
S3_BACKUP_SECRET_ACCESS_KEY=<scoped-iam-secret-key>
BACKUP_ENCRYPTION_KEY=<64-hex-char-random-key>
# Optional (for Cloudflare R2 / Backblaze B2 / MinIO):
# S3_BACKUP_ENDPOINT=https://<account>.r2.cloudflarestorage.com
# S3_BACKUP_PREFIX=gymos-backups/
```

> **Important:** Never commit these values to Git and never expose them via frontend env vars.

## Recommended Bucket Permissions

Grant the backup IAM user **minimum privilege** scoped only to `arn:aws:s3:::<bucket>/gymos-backups/*`:
- `s3:PutObject`
- `s3:GetObject`
- `s3:HeadObject`
- `s3:ListBucket` (with prefix condition)

Enable:
- Block Public Access (ON)
- Bucket Versioning (ON)
- Server-Side Encryption (SSE-S3 or SSE-KMS)
- Lifecycle rule: keep daily backups 30 days, weekly 90 days.

## Encryption & Integrity
- Backups are gzipped and encrypted with **AES-256-GCM** (`[12B IV][16B AuthTag][Ciphertext]`) and checksummed with **SHA-256** before upload.
- When `BACKUP_REQUIRE_DURABLE=true`, local ephemeral disk fallback is blocked with HTTP `503 BACKUP_STORAGE_UNCONFIGURED` and a deduplicated `CRITICAL` alert is emitted.

## Recovery Procedure
1. Verify backup integrity via `POST /api/platform/backups/:backupId/verify-restore` (requires `MANAGE_PLATFORM_SETTINGS` + step-up auth).
2. Restore into an **isolated staging database** first and verify collection counts and tenant integrity.
3. Only after approval, execute controlled recovery using the documented runbook.
