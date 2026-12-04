# Remaining Security Limitations

- Production deployment requires setting `MFA_ENCRYPTION_KEY` / `MFA_ENCRYPTION_KEYS` and `TRUST_PROXY`, and executing `migrateMfaSecrets.js --apply`.
- Backend npm audit vulnerabilities: `{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}`; Frontend npm audit vulnerabilities: `{"info":0,"low":0,"moderate":0,"high":3,"critical":0,"total":3}`.
- Full Playwright browser suite was not executed per risk-based testing policy.
