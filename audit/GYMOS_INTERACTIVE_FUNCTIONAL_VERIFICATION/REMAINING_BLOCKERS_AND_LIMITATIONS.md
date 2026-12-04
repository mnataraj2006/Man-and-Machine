# Remaining Blockers and Limitations

- **Physical Biometric Hardware**: Simulated `BiometricDevice` and `BiometricUserMapping` records were used; live ADMS/hardware relay acceptance requires physical devices.
- **Real Payment & Notification Providers**: Sandbox payment completion and mock/isolated notification paths were used; live Razorpay/SMTP/SMS/WhatsApp credentials were not invoked.
- **Download/Export UI Event**: Reports page export button was not triggered in the automated download listener (`exportCheck: {}`), leaving UI file-download content inspection unverified in this run.
- **Security & Infrastructure Scope**: Remaining MFA hardening and production infrastructure/scalability work belong to the dedicated security/infrastructure remediation phases.
