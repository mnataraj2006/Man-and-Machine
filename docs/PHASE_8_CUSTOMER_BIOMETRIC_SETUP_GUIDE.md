# Man & Machine — Phase 8 Customer Biometric Setup Guide

1. **Prerequisites**: Active SaaS subscription with `BIOMETRIC_INTEGRATION`, Windows 10/11 PC on the same LAN as the eSSL X2008 devices.
2. **Register Devices**: In `/admin/biometric`, select your branch, register each device's serial number, and set direction (`CHECK_IN` for entrance, `CHECK_OUT` for exit).
3. **Pair & Install Bridge**: Register a Bridge in `/admin/biometric`, download the installer bundle, and run `Install-ManAndMachineBridge.bat` as Administrator.
4. **Configure Device ADMS**: Point the eSSL X2008 Cloud Server IP/Port to the Windows PC's LAN IP and Bridge port.
5. **Verify**: Confirm device heartbeat appears in `/admin/biometric`, then perform a supervised test enrollment and check-in/checkout scan.
