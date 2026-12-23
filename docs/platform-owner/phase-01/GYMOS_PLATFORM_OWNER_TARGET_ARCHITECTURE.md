# GymOS — Target Platform Owner Architecture

Rather than creating redundant pages, evolve the **existing 15 Platform Owner sections** in `frontend/src/components/Platform/PlatformLayout.jsx` into a cohesive four-group operational control center:

```mermaid
flowchart LR
  subgraph Workspace
    W1["Overview"]
    W2["Gyms & Lifecycle"]
    W3["Plans & Coupons"]
    W4["Feature Control"]
    W5["Revenue & Billing"]
  end
  subgraph Operations
    O1["System Health & Infra"]
    O2["Background Ops & Queues"]
    O3["Biometric Device Fleet"]
    O4["Data & Reconciliations"]
    O5["Incidents & Emergency"]
  end
  subgraph CustomerSuccess["Customer Success"]
    C1["Support & Access"]
    C2["Communications"]
  end
  subgraph Governance
    G1["Platform Staff & MFA"]
    G2["Audit & Security"]
    G3["Backups & Recovery"]
    G4["Global Settings"]
  end
```

## Consolidation Strategy (Reuse Over Sprawl)

1. **Keep existing 15 routes intact** — add focused sub-tabs inside existing views instead of proliferating top-level sidebar links:
   - **Gyms (`PlatformTenantDetail.jsx`)**: Add tabs/actions for *Ownership Transfer*, *Controlled Offboarding*, *Authorized Data Export*, and *Storage Estimate*.
   - **Plans (`PlatformPlanEditor.jsx`)**: Add *Discount / Coupon Codes* sub-tab.
   - **Revenue (`PlatformRevenueView.jsx`)**: Add *Churn & Dunning* sub-tab and step-up confirmation on refunds.
   - **System Health (`PlatformHealthView.jsx`)**: Add read-only *Infrastructure & Releases* card (Render, Vercel, Atlas, GitHub Actions) and *Scheduler Heartbeats* table.
   - **Operations (`PlatformOperationsPanel.jsx`)**: Add *Queue Pause/Resume* toggles and *Financial Reconciliation* (read-only wrapper around `financialReconciliation.js`).
   - **Incidents & Alerts**: Add *Emergency Operations* strip consolidating Maintenance Mode, Registration Freeze, Payment Pause, Non-Critical Queue Pause, and Emergency Broadcast Banner.
   - **Security (`PlatformAuditSecurityView.jsx` / `PlatformUsersView.jsx`)**: Add reusable `<StepUpAuthModal />` required before sensitive mutations.
   - **Backups (`PlatformBackupsView.jsx`)**: Add durable S3 status badge and isolated tenant-restore runbook/preview.

## Design Principles

- Maintain consistent GymOS semantic CSS variables (light & dark themes).
- Every repair/reconciliation operation requires: explicit tenant scope, dry-run preview, risk classification, confirmation, idempotency, and synchronous audit log.
- External provider integrations remain **read-only** in the control center; secret rotation and database schema wipes stay CLI/provider-only.
