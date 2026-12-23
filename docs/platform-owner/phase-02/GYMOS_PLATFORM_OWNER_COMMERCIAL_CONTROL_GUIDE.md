# GymOS — Commercial Control Guide (PO-23, PO-24)

## SaaS Coupons (PO-23)
- `POST /api/platform/phase2/coupons` creates percentage or fixed-amount coupons with optional cap (`maxDiscountAmount`), min purchase, plan/interval/tenant restrictions, first-purchase flag, renewal eligibility, redemption limits, and validity window.
- `POST /api/platform/phase2/coupons/quote` computes discounts **strictly server-side** and guarantees `finalAmount >= 0`.

## Churn Analytics & Dunning (PO-24)
- `GET /api/platform/phase2/analytics/churn` computes MRR, ARR, lost MRR, churn rate, and retention rate strictly from non-sandbox records. Returns `null` when insufficient data exists.
- `GET /api/platform/phase2/dunning/follow-ups` surfaces `PAST_DUE`, `GRACE_PERIOD`, and `SUSPENDED` subscriptions alongside failed/pending non-sandbox payments.
- `PUT /api/platform/phase2/dunning/policy` updates reminder schedules, max attempts, channels (`EMAIL`, `WHATSAPP`), and escalation thresholds (requires step-up `DUNNING_POLICY_UPDATE`).
