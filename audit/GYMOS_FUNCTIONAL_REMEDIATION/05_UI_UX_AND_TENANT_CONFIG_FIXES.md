# UI/UX & Tenant Configuration Fixes (UI-002 & UX-001)

## UI-002: RegisterMember Search Accessibility & Responsiveness
- Added `<label htmlFor="member-gym-search" className="sr-only">`, `id="member-gym-search"`, and `aria-label="Search gym by name or city"` in `frontend/src/pages/RegisterMember.jsx`.
- Verified zero horizontal overflow across `320px`, `390px`, `768px`, and `1440px` viewports and zero console errors.

## UX-001: Public Directory & Self-Registration Settings
- Updated `backend/src/services/tenantConfigService.js` (`case 'membership'`) to validate and persist `memberRegistrationSettings`.
- Updated `frontend/src/pages/Admin/TenantConfiguration.jsx` Membership tab to expose controls for `isPubliclyListed`, `allowPublicSelfRegistration`, `approvalPolicy`, and `publicRegistrationNote`, gated by `CLIENT_SELF_REGISTRATION`.
- Verified via API (`hiddenFromPublic: true`) and Chromium (`UX_001_tenant_config_self_reg_ui.passed: true`).
