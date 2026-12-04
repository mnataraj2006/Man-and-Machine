# Test Coverage Audit

| Original backend script | Result |
|---|---|
| test-dynamic-saas-entitlements.js | Passed |
| test-phase-3-financial-integrity-e2e.js | Passed |
| test-phase-3-onboarding-e2e.js | Passed |
| test-phase-4-rbac-identity-e2e.js | Passed |
| test-phase-5-biometric-e2e.js | Passed |
| test-phase-6-saas-billing-e2e.js | Failed |
| test-phase-7-platform-control-e2e.js | Passed |
| test-phase-8-biometric-reliability-e2e.js | Passed |
| test-public-registration-entitlements-e2e.js | Failed |

Four selected bridge tests passed. The isolated Basic/Premium registration variant passed five checkpoints before a retired biometric expectation failed. Seven public screens rendered in Chromium; the signup buttons and history back also passed. The original scripts, variant, test groups, bridge test cases and browser checks have different denominators. Initial isolated-copy setup errors were resolved by restoring the package manifest and sibling bridge layout. No production configuration was copied. No lint command is declared in the two application manifests. See test_execution_results.json for unexecuted backend scripts.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| TEST-001 | P2 | Public registration acceptance fixture assumes retired plans | backend/test-public-registration-entitlements-e2e.js:32 |
| TEST-002 | P2 | Billing acceptance fixture omits feature prerequisites | backend/test-phase-6-saas-billing-e2e.js:173 |
| TEST-003 | P1 | Legacy integration scripts inherit the configured database | backend/test-membership-purchase-e2e.js:24 |
