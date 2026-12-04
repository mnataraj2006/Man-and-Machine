# Complete Cross-Module Business Journeys (A–M)

- **Verified via Automated Backend + Chromium Tests**: Journeys B, C, D, G, H, I, and K (via `test-dynamic-saas-entitlements.js` + `auth.spec.ts`).
- **Partially Verified / Failed Sub-Assertions**:
  - **Journey A**: `/api/billing/public/register/initiate` returned `400` in Stage 2 fixture due to missing optional/required address subfields in test payload; UI wizard `/register-gym` rendered cleanly.
  - **Journeys E, F, J, L, M**: Covered partially across existing route/service checks; full multi-step browser execution marked `PARTIALLY VERIFIED` pending Batch 1–4 fixes.
