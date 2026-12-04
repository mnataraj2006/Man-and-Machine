# Security Migration & Deployment Guide

1. Configure `MFA_ENCRYPTION_KEY_ID` and `MFA_ENCRYPTION_KEYS` (32-byte hex keys) in production secret storage.
2. Dry-run: `node backend/src/scripts/migrateMfaSecrets.js`
3. Apply: `node backend/src/scripts/migrateMfaSecrets.js --apply`
4. Configure `TRUST_PROXY=1` (matching production ingress hop count).
