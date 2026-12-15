const express = require('express');
const router = express.Router();
const clientController = require('../controllers/clientController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { requireFeature } = require('../services/saasUsageEntitlementService');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const clientBioLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  keyPrefix: 'bio-client',
  message: 'Too many biometric requests. Please wait a moment.',
});

const clientCaptureLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 10,
  keyPrefix: 'bio-capture',
  message: 'Too many capture attempts. Please wait a minute and try again.',
});

const clientPasswordLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 15,
  keyPrefix: 'client-password',
  message: 'Too many password change attempts. Please wait 15 minutes and try again.',
  keyGenerator: (req, ip) => (req.user?._id ? String(req.user._id) : ip),
});

// All client endpoints require authentication, CLIENT/ADMIN role, and active CLIENT_LOGIN + CLIENT_PORTAL entitlements
router.use(protect);
router.use(authorize('CLIENT', 'ADMIN')); // Allow ADMIN to preview if needed
router.use(requireFeature('CLIENT_LOGIN'));
router.use(requireFeature('CLIENT_PORTAL'));

// 1. Dashboard
router.get('/dashboard', clientController.getDashboardSummary);

// 2. Profile
router.get('/profile', clientController.getClientProfile);
router.put('/profile', clientController.updateClientProfile);

// 3. Workouts
router.get('/workouts', requireFeature('WORKOUT_MANAGEMENT'), clientController.getClientWorkouts);
router.get('/workouts/:id', requireFeature('WORKOUT_MANAGEMENT'), clientController.getWorkoutById);
router.post('/workouts/:id/sessions', requireFeature('WORKOUT_MANAGEMENT'), clientController.logWorkoutSession);
router.get('/workout-sessions', requireFeature('WORKOUT_MANAGEMENT'), clientController.getWorkoutSessions);

// 4. Attendance
router.get('/attendance', requireFeature('ATTENDANCE_TRACKING'), clientController.getAttendance);

// 5. Progress Records
router.get('/progress', requireFeature('FITNESS_PROGRESS'), clientController.getProgress);
router.post('/progress', requireFeature('FITNESS_PROGRESS'), clientController.addProgressRecord);

// 6. Membership
router.get('/membership', requireFeature('MEMBERSHIP_MANAGEMENT'), clientController.getMembership);
router.get('/membership/plans', requireFeature('MEMBERSHIP_MANAGEMENT'), clientController.getAvailableMembershipPlans);
router.post('/membership/checkout', requireFeature('MEMBERSHIP_MANAGEMENT'), clientController.checkoutMembership);
router.post('/membership/purchase', requireFeature('MEMBERSHIP_MANAGEMENT'), clientController.purchaseMembership);
router.post('/membership/renewal-request', requireFeature('MEMBERSHIP_MANAGEMENT'), clientController.requestMembershipRenewal);

// 7. Payments
router.get('/payments', requireFeature('FINANCIAL_ANALYTICS'), clientController.getPayments);

// 8. Trainer & Coaching Discovery
router.get('/trainer', requireFeature('TRAINER_MANAGEMENT'), clientController.getTrainer);
router.get('/trainers', requireFeature('TRAINER_MANAGEMENT'), clientController.getAvailableTrainers);
router.get('/trainers/:trainerId', requireFeature('TRAINER_MANAGEMENT'), clientController.getTrainerPublicProfile);
router.get('/trainers/:trainerId/availability', requireFeature('TRAINER_MANAGEMENT'), clientController.getTrainerAvailability);
router.post('/trainers/:trainerId/book', requireFeature('TRAINER_MANAGEMENT'), clientController.bookTrainerSession);
router.get('/my-trainer-bookings', requireFeature('TRAINER_MANAGEMENT'), clientController.getClientBookings);

// 9. Notifications
router.get('/notifications', clientController.getNotifications);
router.put('/notifications/:id/read', clientController.markNotificationAsRead);
router.put('/notifications/read-all', clientController.markAllNotificationsAsRead);

// 10. Settings
router.put('/settings/password', clientPasswordLimiter, clientController.changePassword);

// 11. Biometric Self-Enrollment
router.get('/biometric/status', requireFeature('BIOMETRIC_INTEGRATION'), clientBioLimiter, clientController.getBiometricStatus);
router.post('/biometric/consent', requireFeature('BIOMETRIC_INTEGRATION'), authorize('CLIENT'), clientBioLimiter, clientController.recordBiometricConsent);
router.post('/biometric/consent/withdraw', requireFeature('BIOMETRIC_INTEGRATION'), authorize('CLIENT'), clientBioLimiter, clientController.withdrawBiometricConsent);
router.post('/biometric/capture', requireFeature('BIOMETRIC_INTEGRATION'), clientCaptureLimiter, clientController.submitBiometricCapture);

module.exports = router;
