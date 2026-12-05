# Business Workflow Regression Baseline

| Suite | Status | Notes |
|---|---|---|
| `backend: test:safety` | PASS | Tenant isolation & safety checks |
| `backend: test:phase1` | PASS | Core API workflows |
| `backend: test:renewal` | **FAIL** | `Expected 200, got 409: Duplicate record violates a unique constraint` at `membershipRenewal.test.js:303` |
| `backend: test:biometric-setup` | PASS | Simplified biometric registration |
| `gymos-connect: test` | PASS | 4/4 tests passed |
