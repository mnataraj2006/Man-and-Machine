# GymOS Physical Biometric & Windows Bridge Acceptance Checklist

> [!IMPORTANT]
> Automated tests use simulated ADMS devices. Physical hardware verification on live eSSL/ZKTeco terminals and Windows host permissions **cannot** be completed automatically and must be signed off by the owner/operator before controlled production release.

## A. Physical eSSL / ZKTeco Terminal Tests (Non-Destructive)
- [ ] **Device heartbeat:** Confirm device shows `ONLINE` within 60 seconds after polling `/iclock/getrequest.aspx`.
- [ ] **Existing member recognition:** Enrolled active member scans face/fingerprint -> attendance logged with `ALLOWED`.
- [ ] **New member enrollment:** Enroll one test member -> confirm template saved and punch recorded.
- [ ] **Renewal of expired member:** Renew test member -> confirm `ACCESS_SYNC` command queued/acknowledged and punch transitions to `ALLOWED`.
- [ ] **Freeze and resume:** Freeze test member -> punch `DENIED`; resume -> punch `ALLOWED`.
- [ ] **Membership expiration / suspension:** Suspended or expired membership -> punch `DENIED` (verified in code via P3-01 fix).
- [ ] **Employee access:** Active employee punch recorded under employee mapping without affecting member counts.
- [ ] **Offline attendance recovery:** Disconnect terminal network, record 3 punches, reconnect -> all 3 recovered with original timestamps.
- [ ] **Duplicate attendance prevention:** Rapid double-scan within 30s creates only 1 attendance record.
- [ ] **GymOS Connect restart:** Restart bridge service -> resumes polling without losing queued local SQLite events.
- [ ] **One-for-one device replacement:** Verify active-to-active hardware swap does not consume an extra device quota slot.
- [ ] **SaaS subscription expiration & recovery:** Confirm SaaS expiry does **not** alter individual gym memberships or delete device templates; renewal restores API/sync access.

## B. Windows Host & GymOS Connect Security Verification
- [ ] **DPAPI credential store:** Confirm `credentialStore.js` encrypts bridge tokens with DPAPI via `stdin` (no secrets visible in Task Manager / Sysmon / PowerShell CLI args).
- [ ] **Directory & file ACLs:** Confirm bridge config directory (`0o700` equivalent NTFS ACL) restricts read access to the service account and local Administrators only.
- [ ] **WinSW service upgrade:** Verify upgrade preserves encrypted pairing config and local SQLite activity/retry queue.
