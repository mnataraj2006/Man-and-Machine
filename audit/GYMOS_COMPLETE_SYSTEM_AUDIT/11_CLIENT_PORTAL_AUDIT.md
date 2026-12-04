# Client Portal Audit

clientRoutes.js:23–27 applies authentication, literal CLIENT/ADMIN role checks, CLIENT_LOGIN and CLIENT_PORTAL. App.jsx renders workouts, attendance, membership, payments, trainer, progress, notifications and biometric views. The dynamic suite verifies linking an operational profile and access changes after subscription transitions. Each controller’s ownership and responsive page behavior still needs independent verification.

| Method | Client API |
|---|---|
| GET | /api/client/dashboard |
| GET | /api/client/profile |
| PUT | /api/client/profile |
| GET | /api/client/workouts |
| GET | /api/client/workouts/:id |
| POST | /api/client/workouts/:id/sessions |
| GET | /api/client/workout-sessions |
| GET | /api/client/attendance |
| GET | /api/client/progress |
| POST | /api/client/progress |
| GET | /api/client/membership |
| GET | /api/client/membership/plans |
| POST | /api/client/membership/checkout |
| POST | /api/client/membership/purchase |
| POST | /api/client/membership/renewal-request |
| GET | /api/client/payments |
| GET | /api/client/trainer |
| GET | /api/client/trainers |
| GET | /api/client/trainers/:trainerId |
| GET | /api/client/trainers/:trainerId/availability |
| POST | /api/client/trainers/:trainerId/book |
| GET | /api/client/my-trainer-bookings |
| GET | /api/client/notifications |
| PUT | /api/client/notifications/:id/read |
| PUT | /api/client/notifications/read-all |
| PUT | /api/client/settings/password |
| GET | /api/client/biometric/status |
| POST | /api/client/biometric/consent |
| POST | /api/client/biometric/consent/withdraw |
| POST | /api/client/biometric/capture |
