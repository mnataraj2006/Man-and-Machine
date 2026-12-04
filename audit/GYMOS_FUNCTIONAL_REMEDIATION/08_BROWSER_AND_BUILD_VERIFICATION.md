# Browser & Production Build Verification

- **Frontend Build**: `npm --prefix frontend run build` — PASSED (2299 modules transformed in 20.92s).
- **Targeted Chromium Checks** (`remediation_verify_browser.mjs` against built Vite preview):
  - `UI_002_register_member_a11y_responsive`: PASSED
  - `NAV_001_platform_billing_redirect`: PASSED
  - `UX_001_tenant_config_self_reg_ui`: PASSED
  - `PAGE_001_client_direct_url_gate`: PASSED
- **Note on `qa-playwright/tests/auth/auth.spec.ts`**: Initial run from root failed `baseURL` resolution; subsequent run inside `qa-playwright` collided with the preview server on port `4173` and began running the full 30-test suite, so it was cancelled per the risk-based testing policy.
