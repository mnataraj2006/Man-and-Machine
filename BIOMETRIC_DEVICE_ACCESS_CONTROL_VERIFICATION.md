# Biometric Device Access Control Verification

- **Disabled by Default**: Verified in `test:biometric-setup` that newly registered devices start with `accessControlSyncEnabled: false` and `hardwareRelayVerified: false`.
- **No Bypass**: Removed the `Enable Automatic ADMS Access Permission Sync (Grp=0 / Grp=1)` checkbox from the primary device registration form; door access is configured separately after supervised physical hardware relay verification.
- **Physical Hardware Note**: Physical electromagnetic lock relay behavior on eSSL X2008 hardware was not tested in this automated session and remains for manual on-site verification.
