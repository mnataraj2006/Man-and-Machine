# Authentication & Routing Fixes

- Set `AUTO_SEED_DEFAULT_SAAS_PLANS=true` and `MFA_ENCRYPTION_KEY` in `qa-playwright/helpers/test-server.js`.
- Updated `auth.spec.ts`, `landing-and-registration.spec.ts`, and `connectivity-regression.spec.ts`.
- **Result**: `auth/` `12/12 PASS`, `routing-sync.spec.ts` `2/2 PASS`.
