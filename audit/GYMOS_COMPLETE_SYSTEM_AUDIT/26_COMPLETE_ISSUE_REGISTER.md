# Complete Issue Register

## TENANT-001 · Public trainer directory ignores tenant publication eligibility

| Field | Result |
|---|---|
| Severity | P1 |
| Category | TENANT |
| Verification | Verified by source inspection |
| Source | backend/src/server.js:252 |
| Affected Surface | Public trainer directory /api/public/trainers; staff of all gyms |
| Expected | Publish trainers only for gyms and profiles approved for public discovery. |
| Actual | Query selects every active trainer and returns name, image and branch without checking tenant status, visibility or consent. Public execution has no authenticated tenant context. |
| Business Impact | Private or suspended gyms can have staff listed publicly. Scope confirmed in source. No real records were retrieved. |
| Recommended Solution | Require an explicit publication policy and project only eligible profiles. |
| Regression | Seed public, private and suspended gyms. Compare the published directory with the approved set. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## FLOW-001 · Membership preview chooses a legacy gym

| Field | Result |
|---|---|
| Severity | P2 |
| Category | FLOW |
| Verification | Verified by source inspection |
| Source | backend/src/server.js:195 |
| Affected Surface | Public membership-plan preview; prospective clients |
| Expected | Show only the selected gym and branch or request a selection. |
| Actual | A missing branch selects Kovilpatti or the first branch in the database. |
| Business Impact | Public preview can present unrelated membership prices. |
| Recommended Solution | Bind preview to an eligible selected tenant and branch. |
| Regression | Two gyms with distinct prices and no selected branch must produce an explicit selection state. |
| Complexity | Medium |
| Dependencies | Resolve ownership of legacy branches (DB-002). |

## UI-001 · Public trainer response invents experience and ratings

| Field | Result |
|---|---|
| Severity | P2 |
| Category | UI |
| Verification | Verified by source inspection |
| Source | backend/src/server.js:270 |
| Affected Surface | Public trainer directory; potential clients |
| Expected | Return known values and preserve legitimate zeroes. |
| Actual | Missing or zero experience becomes five years and missing or zero rating becomes 4.9. |
| Business Impact | Potential customers receive unsupported professional claims. |
| Recommended Solution | Return null for unavailable fields and render a neutral empty state. |
| Regression | Cover missing, zero and recorded values. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## DB-001 · Website content singleton prevents independent tenant configuration

| Field | Result |
|---|---|
| Severity | P1 |
| Category | DB |
| Verification | Confirmed failure |
| Source | backend/src/models/WebsiteContent.js:92 |
| Affected Surface | Admin website content /api/admin/website/content; tenant administrators |
| Expected | Each tenant can initialize and edit its own website content. |
| Actual | The tenant-scoped lookup uses the same main key in every gym while the schema declares the key globally unique (lines 89–93, 179–188). |
| Business Impact | With the declared index installed, the second tenant cannot create its CMS record. Without it duplicate records are possible. |
| Recommended Solution | Use a tenant-qualified unique index and migrate legacy content before removing the global index. |
| Regression | Initialize two gyms and a platform record twice with production-equivalent indexes. |
| Complexity | High |
| Runtime Evidence | Disposable MongoDB, declared indexes initialized. The first tenant created its CMS document. The second tenant received duplicate-key error 11000. |
| Dependencies | Decide platform-versus-tenant ownership before migrating the index. |

## DB-002 · API startup seeds legacy branches without tenant ownership

| Field | Result |
|---|---|
| Severity | P1 |
| Category | DB |
| Verification | Confirmed failure |
| Source | backend/src/config/seedBranches.js:39 |
| Affected Surface | API startup, Branch collection and public branch preview; all installations |
| Expected | Fresh production startup creates tenant-owned branches through onboarding. |
| Actual | server.js invokes the seed at startup. Seed records include three real gym cities, use a global city lookup and supply no tenantId. |
| Business Impact | A new installation can contain unrelated branches, and a city shared by two gyms is treated as a duplicate. |
| Recommended Solution | Move legacy bootstrap into a tenant-specific opt-in migration. |
| Regression | Start an empty production-like database twice and onboard two gyms in the same city. |
| Complexity | Medium |
| Runtime Evidence | Executing the startup seeder on an empty disposable database created three Branch documents with tenantId null. |
| Dependencies | Identify existing legacy branches before assigning ownership. |

## AUTH-001 · Gym owner billing permission is denied by the billing router

| Field | Result |
|---|---|
| Severity | P1 |
| Category | AUTH |
| Verification | Verified by source inspection |
| Source | backend/src/routes/saasBillingRoutes.js:38 |
| Affected Surface | /admin/settings/billing; tenant portion of /api/billing; explicit gym owner |
| Expected | Allow the role that holds subscription.manage to manage its tenant subscription. |
| Actual | GYM_OWNER has subscription.manage in tenantPermissions.js. The tenant billing routes accept only the exact ADMIN role. The paid signup service creates an ADMIN, so this defect depends on the stored role. |
| Business Impact | Accounts explicitly assigned GYM_OWNER cannot manage their own billing. |
| Recommended Solution | Use tenant subscription permissions and enforce invoice ownership. |
| Regression | Exercise overview and changes with ADMIN, GYM_OWNER and each restricted finance/staff role. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## JOB-001 · Outbox worker completes payment events without a handler

| Field | Result |
|---|---|
| Severity | P1 |
| Category | JOB |
| Verification | Confirmed failure |
| Source | backend/src/services/outboxService.js:86 |
| Affected Surface | Invoice payments, notifications and background worker; all active gyms |
| Expected | Complete a durable event only after its handler succeeds. |
| Actual | Startup calls processOutboxBatch with a limit only. Its default handler map is empty. The missing-handler branch writes COMPLETED. adminController.js:4977 emits PAYMENT_CONFIRMED and suppresses enqueue errors. |
| Business Impact | Completion cannot establish that a downstream action occurred. Separate immediate notification code can still run. |
| Recommended Solution | Register handlers at startup and retain unsupported events for repair. Persist enqueue and completion failures visibly. |
| Regression | Restart between invoice recording and dispatch. Require one handled effect and a recoverable unsupported event. |
| Complexity | Medium |
| Runtime Evidence | A synthetic PAYMENT_CONFIRMED event went from pending to COMPLETED with the default handler map. Batch result: claimed 1, completed 1, retried 0. |
| Dependencies | No prerequisite fix identified. |

## SUB-001 · Integration usage is understated after a count error

| Field | Result |
|---|---|
| Severity | P2 |
| Category | SUB |
| Verification | Verified by source inspection |
| Source | backend/src/services/saasUsageEntitlementService.js:448 |
| Affected Surface | Tenant usage reconciliation and integration quota |
| Expected | Retain the last good count or fail reconciliation when a database read fails. |
| Actual | A rejected access controller count becomes zero and the worker writes the lower integrations total. |
| Business Impact | Usage evidence and quota decisions can undercount connected systems. |
| Recommended Solution | Abort reconciliation on a failed count and retry with observable status. |
| Regression | Inject a failed count and assert the last complete total remains intact. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## SUB-002 · Empty grandfathered feature list falls back to current plan

| Field | Result |
|---|---|
| Severity | P2 |
| Category | SUB |
| Verification | Verified by source inspection |
| Source | backend/src/services/saasUsageEntitlementService.js:642 |
| Affected Surface | Subscription updates and effective features; tenants with empty snapshots |
| Expected | Honor a valid snapshot even when the feature array is empty. |
| Actual | The snapshot predicate excludes empty arrays, causing current plan features and limits to be used. |
| Business Impact | A valid empty snapshot could unexpectedly inherit newly enabled features. Reachability of this state in deployed data is unverified. |
| Recommended Solution | Distinguish absent snapshots from intentionally empty snapshots. |
| Regression | Compare empty and missing snapshots across immediate and grandfathered policies. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## PERF-001 · Entitlement invalidation is local to one API process

| Field | Result |
|---|---|
| Severity | P2 |
| Category | PERF |
| Verification | Verified by source inspection |
| Source | backend/src/services/saasUsageEntitlementService.js:322 |
| Affected Surface | Horizontally scaled API instances and tenants |
| Expected | Propagate revocations consistently across replicas. |
| Actual | Map invalidation occurs in process memory. Other replicas can serve a cached decision for the 15-second TTL. |
| Business Impact | A short stale-access window is possible after a subscription change. Multi-process timing was not measured. |
| Recommended Solution | Use versioned decisions or coordinated invalidation for revocations. |
| Regression | Warm two instances and check the first protected request after a downgrade. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## SEC-001 · Auth throttling depends on process state and forwarded client identity

| Field | Result |
|---|---|
| Severity | P2 |
| Category | SEC |
| Verification | Verified by source inspection |
| Source | backend/src/middleware/rateLimitMiddleware.js:11 |
| Affected Surface | Login and registration endpoints; public users |
| Expected | Apply a consistent request budget using an identity established by trusted ingress. |
| Actual | Each process tracks an independent counter and reads the forwarded address before the Express client address. |
| Business Impact | Effective protection depends on ingress normalization and replica count. Production ingress was not inspected. |
| Recommended Solution | Normalize identity at trusted ingress and coordinate limits across replicas. |
| Regression | Verify consistent accounting through production-equivalent proxies and workers. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## TEST-001 · Public registration acceptance fixture assumes retired plans

| Field | Result |
|---|---|
| Severity | P2 |
| Category | TEST |
| Verification | Confirmed failure |
| Source | backend/test-public-registration-entitlements-e2e.js:32 |
| Affected Surface | Public paid registration; release engineering |
| Expected | Acceptance tests should reach paid registration with the current catalog. |
| Actual | The unchanged test fails on the three-plan assertion and expects STARTER and PROFESSIONAL. An isolated current-plan variant passed the first five checkpoints then incorrectly expected Basic to deny biometric access. |
| Business Impact | The original test never reaches provisioning, replay or rollback checks. |
| Recommended Solution | Build explicit test plans for required capabilities or assert the documented seed behavior. |
| Regression | Run the full unmodified acceptance fixture on an empty database. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## TEST-002 · Billing acceptance fixture omits feature prerequisites

| Field | Result |
|---|---|
| Severity | P2 |
| Category | TEST |
| Verification | Confirmed failure |
| Source | backend/test-phase-6-saas-billing-e2e.js:173 |
| Affected Surface | Platform billing acceptance; release engineering |
| Expected | Start lifecycle coverage with a valid plan. |
| Actual | Fixture requests biometric and email capabilities without attendance and gym administration. The suite stops after its role checks before completing plan creation. |
| Business Impact | The unchanged suite cannot establish trial, renewal or later billing behavior. |
| Recommended Solution | Create a dependency-complete fixture and retain a separate negative validation case. |
| Regression | Run billing lifecycle through final assertions under sandbox settings. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## AUTH-002 · MFA replacement deactivates the existing factor before confirmation

| Field | Result |
|---|---|
| Severity | P1 |
| Category | AUTH |
| Verification | Verified by source inspection |
| Source | backend/src/controllers/authController.js:521 |
| Affected Surface | MFA enrollment; tenant and platform identities |
| Expected | Keep the verified factor active throughout replacement and require recent reauthentication. |
| Actual | Enrollment directly updates the active secret, recovery hashes and enabled state. The route uses ordinary session authentication. Abandoning replacement leaves MFA disabled. |
| Business Impact | A privileged account can lose second-factor protection during routine setup. |
| Recommended Solution | Stage pending enrollment separately, require recent proof and replace the active factor atomically after verification. |
| Regression | Start replacement, cancel, and confirm the previous factor remains required. Verify completed replacement invalidates the old factor. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## SEC-002 · TOTP seed is persisted without application-level encryption

| Field | Result |
|---|---|
| Severity | P1 |
| Category | SEC |
| Verification | Verified by source inspection |
| Source | backend/src/controllers/authController.js:519 |
| Affected Surface | Enrolled identities and database backups |
| Expected | Protect recoverable TOTP material with a separately managed encryption key. |
| Actual | Enrollment writes the generated secret directly to a string field and verification reads it directly. select:false limits default projections. Deployment-level storage encryption was not assessed. |
| Business Impact | Read access to the database or an exported copy can expose reusable second-factor material. |
| Recommended Solution | Encrypt with a managed key, version encrypted values and migrate enrolled accounts securely. |
| Regression | Confirm the stored value differs from the seed and verification works after rotation. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## FLOW-002 · Two public provisioning flows disagree about subscription activation

| Field | Result |
|---|---|
| Severity | P1 |
| Category | FLOW |
| Verification | Verified by source inspection |
| Source | backend/src/controllers/authController.js:461 |
| Affected Surface | Public owner signup, onboarding, SaaS billing |
| Expected | Apply one commercial enrollment policy at every public provisioning entry point. |
| Actual | The legacy handler creates an active tenant and administrator and returns a session before plan selection or billing. The paid flow creates a pending registration first. The entitlement service normally withholds features for unassigned gyms. |
| Business Impact | Provisioning can create active but unsubscribed customer workspaces outside the intended checkout lifecycle. Access to paid features was not established. |
| Recommended Solution | Converge on the pending registration service or designate and enforce an explicit trial policy. |
| Regression | Compare all public signup entry points for initial tenant state, owner session, entitlement and recovery. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## TEST-003 · Legacy integration scripts inherit the configured database

| Field | Result |
|---|---|
| Severity | P1 |
| Category | TEST |
| Verification | Verified by source inspection |
| Source | backend/test-membership-purchase-e2e.js:24 |
| Affected Surface | Legacy membership and trainer test scripts |
| Expected | Automated tests must select and verify a disposable target before writing. |
| Actual | This script loads backend/.env, connects to its configured database and addresses a fixed localhost API. The trainer booking script uses the same pattern. |
| Business Impact | Routine execution can mutate non-test data or test mismatched API and database instances. These scripts were not executed. |
| Recommended Solution | Start an isolated database and matching HTTP server; abort before setup unless both belong to the fixture. |
| Regression | Verify a non-test connection is refused before the first write. |
| Complexity | Medium |
| Dependencies | No prerequisite fix identified. |

## UI-002 · Gym search lacks a persistent input label

| Field | Result |
|---|---|
| Severity | P3 |
| Category | UI |
| Verification | Verified by source inspection |
| Source | frontend/src/pages/RegisterMember.jsx:299 |
| Affected Surface | /register-member; prospective clients |
| Expected | Keep the field identifiable after entry and expose a durable label. |
| Actual | The input at lines 292–301 uses only placeholder text. |
| Business Impact | A typed search removes the visible cue; assistive technology behavior requires testing. |
| Recommended Solution | Associate a visible label with the search field. |
| Regression | Check its accessible name and visible label before and after typing. |
| Complexity | Low |
| Dependencies | No prerequisite fix identified. |
