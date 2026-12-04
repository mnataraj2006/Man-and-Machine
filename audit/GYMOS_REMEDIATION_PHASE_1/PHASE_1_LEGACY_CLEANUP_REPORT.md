# Phase 1 Legacy Cleanup Report

- Removed unconditional runtime invocation of the Karur, Kovilpatti, and Sivakasi branch seeder; the legacy seeder fails closed if called.
- Preserved administrator/platform-owner bootstrap. Runtime test mode now avoids loading `.env` from the server, database config, and account bootstrap scripts.
- Branch validation and tenant-scoped creation remain enforced. A tenant-qualified branch code supports multiple gyms in the same city.
- Branch migration now preflights tenant conflicts across every dependent model, assigns missing dependent tenant IDs only from the explicit approved branch mapping, then assigns the branch last. Original IDs and references remain intact.
- Website CMS records remain tenant-owned and independent. Public frontend CMS/gallery methods with no callers were retired from `websiteService`; the shared GymOS landing page remains platform-owned and the public gym discovery/registration flow remains unified.
- Trainer listing now requires active, eligible tenant/branch/trainer state and explicit trainer publication consent. The trainer can manage consent from the profile screen.
- Existing trainers and legacy records are never auto-published or assigned inferred ownership.

## Verification

The isolated rehearsal confirmed zero startup branches, two same-city tenant branches, CMS tenant isolation, explicit public selection, and safe migration recovery. It included clients, memberships, plans, payments, invoices, employees, trainers, attendance, devices, biometric mappings, and enrollments. No production Man & Machine record was migrated, deleted, or rewritten.

Production ownership mappings and index transition remain deployment prerequisites. See the migration and deployment guides for exact commands and write restrictions.
