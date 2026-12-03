# Man & Machine — Phase 6 Payment Gateway Guide

- **Provider**: Razorpay (with `SANDBOX` mock/test mode).
- **Environment Separation**: Controlled server-side via `SAAS_BILLING_MODE` (`SANDBOX` vs `LIVE`). Frontend cannot override billing environment.
- **Security**: HMAC-SHA256 signature verification is executed before `COMPLETED` replay checks; webhook events are idempotently recorded in `SaasWebhookEvent`.
- **Recurring Billing**: Manual renewal and checkout-order verification are verified; provider-managed recurring mandates require live Razorpay merchant approval.
