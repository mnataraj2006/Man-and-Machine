# Man & Machine — Playwright TypeScript QA Automation

## Architecture & Isolation
- **Isolated Database:** When `E2E_BASE_URL` is not set, `helpers/test-server.js` automatically boots an in-memory `MongoMemoryServer` + Express API on `http://127.0.0.1:5055` with deterministic seed data (branches, Admin, Trainer, Client, Employee, MembershipPlan, BiometricDevice) and starts the Vite frontend on `http://127.0.0.1:4173`. **Production MongoDB is never touched.**
- **Mocked ADMS Device Responses:** Automated biometric tests simulate eSSL X2008 `OPERLOG` and `ATTLOG` callbacks to `/iclock/cdata` with `x-adms-secret`. Real electromagnetic lock release commands are never executed in automated tests.

## Setup
```bash
npm --prefix qa-playwright install
npx --prefix qa-playwright playwright install
```

## One-Command Execution (from repository root)
- `npm run test:e2e` — Run full suite across configured projects
- `npm run test:admin` — Admin navigation & business workflows
- `npm run test:client` — Client portal & RBAC checks
- `npm run test:employee` — Employee HR & Admin-only access checks
- `npm run test:trainer` — Trainer portal & RBAC checks
- `npm run test:biometric` — Biometric enrollment & mocked ADMS integration
- `npm run test:api` — API contract, validation & security baseline
- `npm run test:mobile` — Responsive checks on Mobile Chrome & Mobile Safari
- `npm run test:report` — Open Playwright HTML report
- `npm run test:all` — Full-suite alias

## Reports
- **Playwright HTML Report:** `qa-playwright/playwright-report/index.html`
- **QA Summary Report:** `qa-playwright/test-results/qa-summary.html` (grouped by module, pass %, duration, failure severity)
- **JSON Results:** `qa-playwright/test-results/results.json`

## Limitations & Security Scope
- Physical eSSL X2008 terminal hardware and real relay/lock release must be tested manually in a controlled branch environment (`docs/BIOMETRIC_HARDWARE_STAGING_CHECKLIST.md`).
- Browser/API tests verify RBAC, auth rejection, and payload sanitization, but do not replace dedicated DAST/SAST penetration testing tools (e.g., OWASP ZAP, npm audit).
