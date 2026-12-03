# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Gym Owners & Gym Administrators (`GYM_OWNER`, `ADMIN`, `GYM_ADMIN`)**: Operate single-location or multi-branch fitness businesses across India; manage members, memberships, plans, invoicing, cash approvals, expenses, staff, trainers, eSSL biometric terminals, and SaaS billing.
- **Branch Managers, Accountants & Front-Desk Receptionists (`BRANCH_MANAGER`, `ACCOUNTANT`, `RECEPTIONIST`)**: Perform daily front-desk registration, renewals, fee collection, invoice downloads, expense tracking, and attendance monitoring within assigned branch and role permissions.
- **Trainers (`TRAINER`)**: Manage assigned clients, workout templates, training schedules, session logs, and body/progress metrics while moving on the gym floor (tablet/mobile primary).
- **Gym Employees (`EMPLOYEE`)**: Non-trainer staff recorded in HR/payroll directory with biometric check-in/out; do not access trainer or financial portals.
- **Gym Members (`CLIENT`)**: View membership validity, renewals, payment receipts, attendance records, workouts, progress, trainer assignments, and biometric consent/status primarily on mobile phones.
- **Platform Operators (`PLATFORM_OWNER`, `PLATFORM_ADMIN`, `PLATFORM_SUPPORT`, `PLATFORM_FINANCE`, `PLATFORM_TECHNICAL_SUPPORT`)**: Administer SaaS tenant accounts, subscription plans, feature entitlements, SaaS revenue, device fleet health, support tickets, audit logs, announcements, and platform system health.

## Product Purpose

Man & Machine is a commercial multi-tenant gym management SaaS platform combining membership lifecycle operations, integer-paise GST billing & financial ledger controls, role/branch access control, eSSL X2008 ADMS biometric door & attendance integration via Windows Bridge, and centralized SaaS subscription governance. Success means front-desk staff execute member & payment tasks in seconds without error, owners trust every financial and attendance number, and gym members inspect passes and workouts cleanly on mobile.

## Positioning

Purpose-built for multi-branch Indian fitness businesses running real hardware biometric access (`eSSL X2008` LAN ADMS Bridge with offline SQLite queue recovery), transaction-safe integer-paise financial auditing (`INR` with `tabular-nums`), and strict tenant/branch isolation — rather than a generic CRUD admin template or consumer booking app.

## Operating Context

- Front-desk desktop counters (1280px–1920px) during peak morning/evening check-in hours — speed, keyboard efficiency, and zero accidental financial mistakes are critical.
- Mobile phones (320px–430px) for members checking attendance/passes and trainers logging workouts on the gym floor.
- Platform administration workstation for SaaS revenue, support triage, tenant lifecycle, and device fleet diagnostics.
- Strict separation between public marketing/registration (dark architectural aesthetic) and authenticated operational workspaces (dark/light user-selectable theme supporting high-glare gym floors).

## Capabilities and Constraints

- Preserve all **383** backend endpoints, tenant/branch isolation, JWT/MFA session controls, granular RBAC (`CustomRole`, 36 tenant permissions, 16 platform permissions), integer-paise financial transactions, idempotency, durable `OutboxEvent` processing, subscription feature entitlements, and eSSL ADMS bridge pairing.
- Single React application (`frontend/src`) backed by Express 5 + MongoDB Atlas replica set; do not introduce a competing frontend or bloated component dependency.
- Multi-branch support, GST invoicing, manual cash approvals, and online Razorpay SaaS checkout (do not advertise unimplemented auto-debit/mandate recurring charges or unverified physical hardware guarantees).

## Brand Commitments

- **Brand Name**: **Man & Machine** (default SaaS brand and marketing identity; authenticated tenant portals dynamically honor tenant white-label name, logo, and primary accent where configured).
- **Signature Accent**: Kinetic Crimson Red (`#D62E1F` primary interactive action / `#EB3E2E` dark-surface brand accent / `#090909` matte obsidian ink surfaces).
- **Character**: Industrial strength, mechanical precision, restrained contrast, calm operational clarity.

## Evidence on Hand

- Authoritative backend subscription plans queried live via `/api/billing/plans` (never hardcoded prices on landing or pricing pages).
- Verified portal screens captured in `docs/screenshots/phase11/`.
- **Explicit Absences (Never Fabricate)**: No synthetic customer testimonials, customer counts, uptime/reliability percentages, or fake revenue numbers on landing or dashboard screens.

## Product Principles

1. **Task speed before ornament**: Operational screens optimize front-desk clicks, table scanability, and numerical clarity ahead of decorative cards.
2. **Trustworthy numbers and states**: Financial figures use integer-paise precision (`tabular-nums`, right-aligned INR tables); loading, empty, error, permission, and hardware states are never disguised as zeroes or false successes.
3. **Clear role & boundary separation**: Public marketing Persuade surfaces stay distinct from Operate admin/trainer/member workspaces and Platform Control Center governance.
4. **Accessible across light, glares, and thumbs**: Maintain WCAG 2.2 AA contrast, visible focus indicators, keyboard navigation, and 44px touch targets from 320px phones to 2560px monitors.

## Accessibility & Inclusion

Target **WCAG 2.2 AA** across all portals (`>= 4.5:1` body/metadata text, `>= 3:1` large headings/UI borders, clear focus rings, semantic headings/labels, screen-reader announcements, keyboard dialog focus, `prefers-reduced-motion` support, and status never conveyed by color alone).
