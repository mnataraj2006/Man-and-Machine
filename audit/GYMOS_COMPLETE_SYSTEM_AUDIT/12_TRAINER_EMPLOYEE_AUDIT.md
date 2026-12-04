# Trainer Employee Audit

trainerRoutes.js allows TRAINER and ADMIN. App.jsx also admits tenant-admin roles into the trainer shell, which is wider than the router’s literal allowlist. DashboardHome.jsx checks EMPLOYEE and skips the client dashboard request. The identity suite tested branch and custom-role policies; actual trainer assignments and all dashboard actions remain partially verified.

| Method | Trainer API |
|---|---|
| GET | /api/trainer/dashboard |
| GET | /api/trainer/clients |
| GET | /api/trainer/clients/:clientId |
| GET | /api/trainer/clients/:clientId/progress |
| POST | /api/trainer/clients/:clientId/progress |
| GET | /api/trainer/clients/:clientId/workouts |
| GET | /api/trainer/clients/:clientId/attendance |
| GET | /api/trainer/clients/:clientId/notes |
| POST | /api/trainer/clients/:clientId/notes |
| PUT | /api/trainer/notes/:noteId |
| DELETE | /api/trainer/notes/:noteId |
| GET | /api/trainer/workouts |
| POST | /api/trainer/workouts |
| GET | /api/trainer/workouts/:workoutId |
| PUT | /api/trainer/workouts/:workoutId |
| POST | /api/trainer/workouts/:workoutId/publish |
| POST | /api/trainer/workouts/:workoutId/duplicate |
| GET | /api/trainer/exercises |
| POST | /api/trainer/exercises |
| GET | /api/trainer/schedule |
| POST | /api/trainer/schedule |
| PUT | /api/trainer/schedule/:appointmentId |
| PATCH | /api/trainer/schedule/:appointmentId/status |
| GET | /api/trainer/sessions |
| POST | /api/trainer/sessions/complete |
| GET | /api/trainer/bookings |
| PUT | /api/trainer/availability |
| GET | /api/trainer/attendance |
| GET | /api/trainer/notifications |
| PATCH | /api/trainer/notifications/read-all |
| PATCH | /api/trainer/notifications/:id/read |
| POST | /api/trainer/notifications/send-client |
| GET | /api/trainer/profile |
| PUT | /api/trainer/profile |
| PUT | /api/trainer/change-password |
