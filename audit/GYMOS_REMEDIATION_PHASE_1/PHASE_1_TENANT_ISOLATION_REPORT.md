# Phase 1 Tenant Isolation Report

- Tenant CMS reads and writes derive tenant identity from authenticated admin context. Tenant A and B initialize and update separate `main` records; injected tenant IDs in query/body cannot redirect the write. Platform-owner role is rejected by gym CMS routes.
- Public website content and media require an explicit selected tenant, active/listed status, and applicable SaaS entitlements. Private, suspended, and archived tenants are hidden. Public media query, cache key, pagination, and response fields are tenant-scoped.
- The unified GymOS landing page remains platform content. Tenant gym profile/content is not consumed by public frontend discovery or registration, so the unused frontend public-CMS methods were removed instead of adding a separate gym website flow. Tenant CMS remains manageable in gym admin.
- Public membership previews require an explicit valid owned active branch and membership entitlement. Mismatched tenant/branch IDs and unowned branches are unavailable; inactive/archived plans are excluded.
- Public trainer listing requires an active listed and entitled tenant, active owned branch, active trainer, and explicit `isPubliclyVisible` consent. The authenticated trainer profile UI manages this setting. Sensitive email/phone/tenant/storage values are excluded.
- Trainer profile values preserve actual zeroes and leave missing rating/experience blank. Schema and frontend defaults no longer invent rating, review count, experience, or generic credentials.

## Isolated evidence

`test:phase1` passed CMS initialization races, two-tenant CMS writes, tenant/admin isolation, platform-role denial, selected branch pricing, missing/invalid/mismatched/unowned selection, private/suspended/archived eligibility, archived plan exclusion, trainer opt-in/inactive filtering, sensitive-field omission, and gallery pagination limits. Chromium smoke checks passed common landing/signup, gym discovery and member registration, admin CMS editing, client/trainer route loading, and responsive public pages at five sizes.

Production content ownership remains unresolved pending approved mappings. No production data was read or migrated.
