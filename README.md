# Man & Machine — Multi-Tenant Gym Management SaaS

Full-stack multi-tenant gym management SaaS platform for gym owners, trainers, members, biometric hardware (eSSL / ZKTeco X2008 ADMS), and SaaS platform administration.

---

## Project Structure

```text
Man-and-Machine/
├── frontend/          # React 18 + Vite 6 + Tailwind CSS 3 + Socket.IO Client
├── backend/           # Node.js + Express 5 + MongoDB / Mongoose 9 + JWT + Socket.IO
├── qa-playwright/     # Playwright end-to-end & responsive QA suites (isolated MongoMemoryServer)
├── docs/              # Reference files & specifications
└── README.md
```

---

## Core Portals & Capabilities

### 1. Public SaaS Website & Gym Registration
- **Public Landing & Pricing** (`/`, `/pricing`): Live subscription plans fetched from backend (`Starter`, `Professional`, `Business`, `Enterprise`), feature comparison, capabilities, and legal pages (`/terms`, `/privacy`).
- **Paid Gym Onboarding** (`/register`, `/register/plan|business|owner|review|payment|success`): Multi-step gym registration with server-side quote calculation, Razorpay/sandbox signature verification, idempotent tenant/branch/owner/subscription provisioning, and plan-gated entitlements.
- **Auth & Account Flows** (`/login`, `/login/:tenantSlug`, `/signup`, `/signup/:tenantSlug`, `/forgot-password`, `/reset-password/:token`, `/activate-account/:token`): Light-theme public & auth experience with tenant-aware login/signup.

### 2. Gym Admin Portal (`/admin/*`)
- **Operations**: Multi-branch management, onboarding checklist, walk-in & online member CRM, trainer & employee directories, and configurable KPI dashboards.
- **Memberships & Finance**: Gym membership plans, lifecycle actions (assign, pause, resume, cancel, renew), cash approvals, itemized GST invoices, daily/monthly collections, and expense ledgers.
- **Biometric & Attendance**: eSSL / ZKTeco X2008 ADMS push integration, employee/trainer/member enrollment, membership-gated door access, and device sync reconciliation.
- **Communications & Reporting**: Reports (`overview`, `clients`, `finance`, `attendance`, `trainers`, `employees`), WhatsApp/SMS/Email logs, website content & gallery manager, and SaaS subscription billing.

### 3. Trainer Portal (`/trainer/*`)
- Assigned athlete roster & dossiers, workout plan builder, floor schedule, session logging, progress tracking, attendance, and notifications.

### 4. Member / Client Portal (`/client/*`)
- Self-service membership purchase & renewal, payment receipts, attendance history, biometric face registration/status, prescribed workouts, trainer details, and progress tracking.

### 5. Platform Owner / SaaS Control Center (`/platform/login`, `/platform/*`)
- Strictly isolated platform administration (`tenantId: null`):
  - Overview KPIs (active gyms, MRR/ARR, biometric fleet health, open support tickets)
  - Tenant directory, details, status management, and onboarding overview
  - SaaS subscription plans, pricing, limits, and feature catalog
  - Platform revenue reports, payments, invoices, and CSV export
  - Support ticket replies & status management, platform staff user management, announcements, audit logs, system health, and platform settings.

---

## Tech Stack

- **Frontend**: React 18, Vite 6, Tailwind CSS 3, Lucide React, Socket.IO Client, MediaPipe Tasks Vision
- **Backend**: Node.js (>= 18), Express 5, MongoDB & Mongoose 9, JWT (`jsonwebtoken`), `bcryptjs`, Multer, Sharp, Nodemailer, Socket.IO
- **Testing**: `mongodb-memory-server`, Node E2E integration scripts, Playwright (`chromium` & `mobile-chrome`)

---

## Local Development

### 1. Environment Variables
Copy `.env.example` to `backend/.env` and configure your MongoDB URI, JWT secret, payment, email, and optional `PLATFORM_OWNER_EMAIL` / `PLATFORM_OWNER_INITIAL_PASSWORD` settings:

```bash
cp backend/.env.example backend/.env
```

### 2. Backend

```bash
cd backend
npm install
npm run dev      # http://localhost:5000
```

### 3. Frontend

```bash
cd frontend
npm install
npm run dev      # http://localhost:3000
npm run build    # production build -> frontend/dist/
```

---

## Automated Testing

All automated backend E2E scripts and Playwright tests run against isolated `mongodb-memory-server` instances (they do not modify production databases).

### Backend E2E Suites

```bash
node backend/test-phase-9-full-integration-e2e.js
node backend/test-multi-tenant-isolation-e2e.js
node backend/test-platform-owner-control-e2e.js
node backend/test-public-registration-entitlements-e2e.js
```

### Playwright E2E & Responsive Suites

```bash
npx --prefix qa-playwright playwright test --config=qa-playwright/playwright.config.ts --project=chromium tests/auth tests/admin tests/client tests/trainer tests/biometric tests/employees tests/api
npx --prefix qa-playwright playwright test --config=qa-playwright/playwright.config.ts --project=mobile-chrome tests/responsive/responsive-and-visual.spec.ts
```

---

## Contact

**Man & Machine Fitness Centre**  
Balaji Complex, 580E/5, Ettayapuram Road, Kovilpatti – 628501  
Phone: +91 75988 85566
