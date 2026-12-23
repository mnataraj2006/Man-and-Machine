# GymOS — Platform Owner Implementation Roadmap (Phases 2–7)

> **Note:** Phase 1 is strictly read-only. Do not begin Phase 2 automatically until authorized.

---

## Phase 2 — Business & Customer Control (High Priority)
- **Tasks:**
  1. **PO-11** — Gym ownership transfer workflow (dual-confirm, audited, preserves tenant isolation).
  2. **PO-12** — Controlled customer offboarding wizard (suspend → export → grace period → archive).
  3. **PO-13** — Authorized full-tenant data export (async BullMQ job, excludes secrets/templates).
  4. **PO-23** — SaaS discount / coupon codes (model, validation, plan editor UI).
  5. **PO-24** — Cohort churn & failed-payment dunning controls.
  6. **PO-30** — Feature configuration snapshot diff & 1-click rollback.
- **Complexity:** Medium–High · **Dependencies:** None (builds directly on existing routes & RBAC).
- **Acceptance:** End-to-end tests confirming tenant isolation, audit entries, and zero financial record corruption.

## Phase 3 — Infrastructure & Background Operations
- **Tasks:**
  1. **PO-40** — Safe BullMQ queue pause/resume for non-critical queues (`email`, `sms`, `reports`, `announcements`).
  2. **PO-41** — Scheduler heartbeat table + safe manual trigger for idempotent jobs.
  3. **PO-34 / PO-35 / PO-36 / PO-37** — Optional read-only Render, Vercel, MongoDB Atlas, and GitHub Actions health cards.
  4. **PO-33** — Failed email/SMS/WhatsApp retry queue.
- **Complexity:** Medium · **Dependencies:** Read-only provider API keys (optional per card).
- **Acceptance:** Graceful `Not configured` state when provider keys are absent; pause never blocks attendance ingestion or payment webhooks.

## Phase 4 — Biometric Fleet & Data Management
- **Tasks:**
  1. **PO-45** — Expose `financialReconciliation.js` as a read-only Platform Owner endpoint + UI table.
  2. **PO-44** — Add dry-run preview before `legacy-invoice-sync` execution.
  3. **PO-50** — GymOS Connect minimum supported version setting & outdated-bridge warning badge.
  4. **PO-14** — Tenant storage consumption estimator.
  5. **PO-49** — Complete manual Windows GymOS Connect + physical eSSL X2008 acceptance checklist.
- **Complexity:** Medium · **Dependencies:** Physical X2008 terminal for PO-49.
- **Acceptance:** Read-only reconciliation detects mismatches with zero mutations; outdated bridge versions clearly flagged.

## Phase 5 — Security, Emergency & Recovery
- **Tasks:**
  1. **PO-61** — Per-action step-up MFA/password re-verification (`X-Step-Up-Token`, 5-min TTL) on refunds, MFA reset, session revoke, backup restore, tenant suspend, retention cleanup.
  2. **SEC-03** — Fail-closed MFA policy check (remove silent empty `catch (_) {}` in `platformPermissions.js`).
  3. **SEC-04** — Synchronous/outbox audit writes for critical Platform Owner mutations.
  4. **PO-53** — Unified Emergency Operations panel (maintenance mode, registration freeze, payment pause, feature kill-switch, emergency broadcast).
  5. **PO-62 / PO-63** — Configure S3 durable backup storage in prod (`BACKUP_REQUIRE_DURABLE=true`) + isolated tenant-scoped restore runbook/preview.
- **Complexity:** High · **Dependencies:** S3 bucket credentials for PO-62.
- **Acceptance:** High-risk API calls reject missing/expired step-up tokens (`403`); MFA policy error fails closed in prod; backup restore verified against isolated DB.

## Phase 6 — Release Management & Customer Support
- **Tasks:**
  1. **PO-22** — Execute authorized live Razorpay low-value payment + webhook + refund acceptance.
  2. **PO-56** — Support ticket SLA timers & overdue badges.
  3. **PO-29 / PO-58** — Optional scheduled feature rollouts & announcement read-acknowledgements.
- **Complexity:** Low–Medium · **Dependencies:** Live Razorpay credentials for PO-22.
- **Acceptance:** Live payment activates subscription, generates invoice, syncs revenue, and refunds cleanly without touching sandbox data.

## Phase 7 — Final Integrated Verification
- Full cross-role RBAC verification across all 5 platform roles.
- Isolated restore drill & emergency control tabletop exercise.
- Sign-off checklist for production SaaS operations.
