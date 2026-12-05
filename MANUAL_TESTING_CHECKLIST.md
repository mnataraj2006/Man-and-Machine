# GymOS — Clean-Slate Manual End-to-End Testing Checklist

Follow this sequence to verify every GymOS SaaS workflow from zero data:

## Phase 1: Platform Super Admin Setup
- [ ] **1. Sign in as Platform Super Admin** (`nataraj21@gmail.com`) with your existing password.
  - Confirm old JWT sessions are rejected (`401`) and fresh login succeeds.
- [ ] **2. Configure Platform Features** (`/platform/features`).
  - Confirm technical feature catalog loads cleanly from source code (`22` features) with no prior commercial plan assignments.
- [ ] **3. Create SaaS Subscription Plans** (`/platform/plans`).
  - Confirm `0` existing plans. Create your first plan(s) (e.g., Starter / Pro / Enterprise).
- [ ] **4. Configure Pricing & Subscription Settings** (`/platform/plans` & `/platform/settings`).
  - Configure trial days, grace period, GST/tax, and platform settings.
- [ ] **5. Publish Subscription Plans** (`/platform/plans`).
  - Publish the plan(s) so they appear on the public landing page and gym registration flow.

## Phase 2: Public Landing Page & First Gym Registration
- [ ] **6. Visit Public Landing Page** (`/`).
  - Confirm clean empty/zero-gym state before publishing, and published plans once published.
- [ ] **7. Register the First Gym** (`/register` / gym signup flow).
- [ ] **8. Complete Gym Onboarding**.
- [ ] **9. Test Subscription Activation** (trial or paid SaaS billing flow).

## Phase 3: Gym Owner Operations
- [ ] **10. Sign in as the Newly Registered Gym Owner**.
- [ ] **11. Create Branches**.
- [ ] **12. Create Gym Membership Plans** (with branch pricing).
- [ ] **13. Create Employees and Trainers**.
- [ ] **14. Register Gym Members** (and test member portal login).
- [ ] **15. Record Payments** (verify invoices, receipts, and financial reporting).

## Phase 4: Biometric & ADMS Integration
- [ ] **16. Configure Biometric Devices** (register serial number e.g. `TDBD242100623` in Gym Admin / Platform Fleet).
- [ ] **17. Configure & Start Local ADMS Bridge** (after running elevated cleanup in `ADMS_BRIDGE_AND_DEVICE_CLEANUP.md`).
- [ ] **18. Test Biometric Enrollment** (enroll member/staff PIN and verify device command sync).
- [ ] **19. Test Check-In and Check-Out** (verify live attendance logs and real-time notifications).
- [ ] **20. Test Membership Expiry and Renewal**.
- [ ] **21. Test Physical Access Control** (verify expired/suspended members are denied access).

## Phase 5: Reporting, Communications & Multi-Tenant Isolation
- [ ] **22. Test Financial Reporting** (verify gym revenue & SaaS platform revenue match actual transactions).
- [ ] **23. Test Notifications and Communications** (in-app, email, SMS, WhatsApp).
- [ ] **24. Test Tenant Isolation** by registering a second gym and verifying strict data separation across members, payments, devices, and attendance.
- [ ] **25. Verify Platform-Level Monitoring & Management** (`/platform/dashboard`, `/platform/tenants`, `/platform/revenue`, `/platform/devices`, `/platform/users`, `/platform/announcements`).
