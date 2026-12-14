const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/authMiddleware');
const { requireFeature } = require('../services/saasUsageEntitlementService');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');
const trainerController = require('../controllers/trainerController');

const trainerPasswordLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 15,
  keyPrefix: 'trainer-password',
  message: 'Too many password change attempts. Please wait 15 minutes and try again.',
  keyGenerator: (req, ip) => (req.user?._id ? String(req.user._id) : ip),
});

// All routes require authentication, TRAINER or ADMIN role, and TRAINER_MANAGEMENT entitlement
router.use(protect);
router.use(authorize('TRAINER', 'ADMIN'));
router.use(requireFeature('TRAINER_MANAGEMENT'));

// Dashboard Overview
router.get('/dashboard', trainerController.getDashboardOverview);

// My Clients & Client 360 Dossier
router.get('/clients', trainerController.getMyClients);
router.get('/clients/:clientId', trainerController.getClientDetails);
router.get('/clients/:clientId/progress', requireFeature('FITNESS_PROGRESS'), trainerController.getClientProgress);
router.post('/clients/:clientId/progress', requireFeature('FITNESS_PROGRESS'), trainerController.addClientProgressAssessment);
router.get('/clients/:clientId/workouts', requireFeature('WORKOUT_MANAGEMENT'), trainerController.getClientWorkouts);
router.get('/clients/:clientId/attendance', requireFeature('ATTENDANCE_TRACKING'), trainerController.getClientAttendance);
router.get('/clients/:clientId/notes', trainerController.getClientNotes);
router.post('/clients/:clientId/notes', trainerController.createClientNote);

// Notes modification
router.put('/notes/:noteId', trainerController.updateClientNote);
router.delete('/notes/:noteId', trainerController.deleteClientNote);

// Workout Plans
router.get('/workouts', requireFeature('WORKOUT_MANAGEMENT'), trainerController.getWorkoutPlans);
router.post('/workouts', requireFeature('WORKOUT_MANAGEMENT'), trainerController.createWorkoutPlan);
router.get('/workouts/:workoutId', requireFeature('WORKOUT_MANAGEMENT'), trainerController.getWorkoutPlanById);
router.put('/workouts/:workoutId', requireFeature('WORKOUT_MANAGEMENT'), trainerController.updateWorkoutPlan);
router.post('/workouts/:workoutId/publish', requireFeature('WORKOUT_MANAGEMENT'), trainerController.publishWorkoutPlan);
router.post('/workouts/:workoutId/duplicate', requireFeature('WORKOUT_MANAGEMENT'), trainerController.duplicateWorkoutPlan);

// Exercises Library
router.get('/exercises', requireFeature('WORKOUT_MANAGEMENT'), trainerController.getExercises);
router.post('/exercises', requireFeature('WORKOUT_MANAGEMENT'), trainerController.createExercise);

// Scheduling & Appointments
router.get('/schedule', trainerController.getSchedule);
router.post('/schedule', trainerController.scheduleSession);
router.put('/schedule/:appointmentId', trainerController.updateScheduleSession);
router.patch('/schedule/:appointmentId/status', trainerController.updateSessionStatus);

// Sessions & Bookings
router.get('/sessions', trainerController.getSessions);
router.post('/sessions/complete', trainerController.completeSession);
router.get('/bookings', trainerController.getTrainerBookings);
router.put('/availability', trainerController.updateTrainerAvailability);

// Attendance
router.get('/attendance', requireFeature('ATTENDANCE_TRACKING'), trainerController.getAttendance);

// Notifications & Client Messaging
router.get('/notifications', trainerController.getNotifications);
router.patch('/notifications/read-all', trainerController.markAllNotificationsRead);
router.patch('/notifications/:id/read', trainerController.markNotificationRead);
router.post('/notifications/send-client', trainerController.sendClientNotification);

// Profile & Settings
router.get('/profile', trainerController.getProfile);
router.put('/profile', trainerController.updateProfile);
router.put('/change-password', trainerPasswordLimiter, trainerController.changePassword);

module.exports = router;
