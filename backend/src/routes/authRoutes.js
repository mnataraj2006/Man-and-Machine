const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const settingsCenterController = require('../controllers/settingsCenterController');
const { protect } = require('../middleware/authMiddleware');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 30,
  message: 'Too many login attempts. Please wait 15 minutes and try again.',
  keyPrefix: 'auth-login',
});

const resetLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 20,
  message: 'Too many password reset or activation requests. Please wait a few minutes and try again.',
  keyPrefix: 'auth-reset',
});

const registerLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 25,
  message: 'Too many registration attempts. Please wait a few minutes and try again.',
  keyPrefix: 'auth-register',
});

const mfaLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 15,
  message: 'Too many MFA verification attempts. Please wait 15 minutes and try again.',
  keyPrefix: 'auth-mfa',
});

// Public routes
router.post('/register', registerLimiter, authController.register);
router.post('/signup', registerLimiter, authController.register); // Alias for signup
router.post('/register-gym', resetLimiter, authController.registerGym);
router.get('/public-gyms', authController.getPublicGyms);
router.post('/request-member-activation', resetLimiter, authController.requestMemberActivation);
router.get('/tenant/:slug', authController.getTenantBySlug);
router.get('/tenant-asset/:slug/:filename', authController.getTenantAsset);
router.get('/user-avatar/:userId/:filename', settingsCenterController.serveUserAvatar);
router.post('/login', loginLimiter, authController.login);
router.post('/logout', authController.logout);

// Trainer & account activation routes
router.get('/activate/:token', resetLimiter, authController.verifyActivation);
router.post('/activate/:token', resetLimiter, authController.activateAccount);

// Forgot & reset password routes
router.post('/forgot-password', resetLimiter, authController.forgotPassword);
router.get('/reset-password/:token', resetLimiter, authController.verifyResetToken);
router.post('/reset-password/:token', resetLimiter, authController.resetPassword);

// Protected routes
router.get('/me', protect, authController.getMe);
router.post('/mfa/enroll', protect, authController.enrollMfa);
router.post('/mfa/verify', protect, mfaLimiter, authController.verifyMfaEnrollment);
router.post('/mfa/cancel', protect, authController.cancelMfaEnrollment);
router.post('/mfa/disable', protect, mfaLimiter, authController.disableMfa);
router.post('/mfa/recovery-codes/regenerate', protect, mfaLimiter, authController.regenerateRecoveryCodes);

module.exports = router;
