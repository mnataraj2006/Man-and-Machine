# Authentication & MFA Remediation (AUTH-002 & SEC-002)

- Separated pending MFA state (`pendingSecretEncrypted`, `pendingRecoveryCodeHashes`, `pendingExpiresAt`) from active MFA state in `User.js` and `authController.js`.
- Required `currentPassword` or active `currentCode` before replacing MFA, and both password + active factor before disabling MFA.
- Implemented AES-256-GCM authenticated encryption (`v1:<keyId>:<iv>:<tag>:<cipher>`) in `totpMfa.js` with key rotation and atomic `$pull` single-use recovery codes in `authService.js`.
