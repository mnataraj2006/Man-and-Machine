# Public Website & Unified Registration Workflow

- `/` & `/pricing`: Dynamically render published SaaS plans, `HALF_YEARLY` interval, and feature catalog from `GET /api/billing/plans`.
- `/signup`: Clean two-option hub (**Register Your Gym** → `/register-gym`, **Join Your Gym** → `/register-member`).
- `/register-member`: 4-step gym discovery (`GET /api/auth/public-gyms`), eligibility check, gym-scoped branch selection, and existing-member verified activation (`POST /api/auth/request-member-activation`). Confirmed `UI-002` (search input missing accessible `<label>` / `aria-label`).
