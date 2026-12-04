# Error State Verification

- Invalid `/activate-account/:token` and `/reset-password/:token` gracefully display `INVITATION LINK INVALID` and `RESET LINK INVALID` without crashing.
- Invalid login credentials, cross-tenant branch selection, and unentitled Basic client login/signup return clear 401/403 error messages.
