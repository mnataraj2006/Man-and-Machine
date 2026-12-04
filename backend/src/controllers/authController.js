const jwt = require('jsonwebtoken');
const authService = require('../services/authService');
const onboardingService = require('../services/onboardingService');
const tenantConfigService = require('../services/tenantConfigService');
const RevokedToken = require('../models/RevokedToken');
const User = require('../models/User');
const { logSecurityEvent } = require('../utils/securityAudit');

/**
 * Validate Indian phone numbers: 10 digits starting with 6, 7, 8, or 9
 * Accepts optional +91 or 91 country code prefix.
 */
const isValidIndianPhone = (phone) => {
  if (!phone) return false;
  const digits = phone.replace(/\D/g, '');
  return (
    (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) ||
    (digits.length === 12 && digits.startsWith('91') && /^91[6-9]\d{9}$/.test(digits))
  );
};

/**
 * Validate password strength: minimum 8 characters, at least one letter and one number
 */
const isStrongPassword = (password) => {
  if (!password || password.length < 8) return false;
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  return hasLetter && hasNumber;
};

/**
 * @route   POST /api/auth/register
 * @desc    Register a new client account
 * @access  Public
 */
const register = async (req, res, next) => {
  try {
    const {
      name,
      email,
      phone,
      password,
      confirmPassword,
      branchId,
      tenantSlug,
      fitnessGoal,
      experienceLevel,
    } = req.body;

    // 1. Name validation (2 to 80 characters)
    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Full name is required.',
      });
    }
    if (name.trim().length < 2 || name.trim().length > 80) {
      return res.status(400).json({
        success: false,
        message: 'Full name must be between 2 and 80 characters.',
      });
    }

    // 2. Email validation
    if (!email || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Email address is required.',
      });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.',
      });
    }

    // 3. Indian Phone validation
    if (!phone || !phone.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Mobile number is required.',
      });
    }
    if (!isValidIndianPhone(phone)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid 10-digit Indian mobile number.',
      });
    }

    // 4. Password validation (min 8 chars, strength check)
    if (!password) {
      return res.status(400).json({
        success: false,
        message: 'Password is required.',
      });
    }
    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters long.',
      });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        success: false,
        message: 'Password must include at least one letter and one number for account security.',
      });
    }

    // 5. Confirm password match if provided
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match.',
      });
    }

    // Execute client registration (role is securely hard-locked to CLIENT)
    const result = await authService.registerClient({
      name,
      email,
      phone,
      password,
      branchId,
      tenantSlug,
      fitnessGoal,
      experienceLevel,
    });

    return res.status(201).json({
      success: true,
      pendingApproval: Boolean(result.pendingApproval),
      approvalPolicy: result.approvalPolicy || 'AUTO_APPROVE',
      message: result.message || 'Account created successfully',
      ...(result.token ? { token: result.token } : {}),
      user: result.user,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/auth/login
 * @desc    Authenticate user & return token and role
 * @access  Public
 */
const login = async (req, res, next) => {
  try {
    const { email, password, tenantSlug, mfaCode, recoveryCode } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.',
      });
    }

    const result = await authService.loginUser({ email, password, tenantSlug, mfaCode, recoveryCode, req });
    const tenantId = result.user?.tenantId?._id || result.user?.tenantId || null;
    let entitlements = null;
    if (tenantId) {
      const { getTenantEntitlements } = require('../services/saasUsageEntitlementService');
      entitlements = await getTenantEntitlements(tenantId).catch(() => null);
    }

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      token: result.token,
      user: {
        ...result.user,
        ...(entitlements ? { entitlements } : {}),
      },
    });
  } catch (error) {
    if (error.statusCode === 401 || error.statusCode === 403) {
      logSecurityEvent({
        action: 'AUTH_LOGIN_FAILED',
        targetEntity: 'User',
        outcome: 'FAILURE',
        reason: error.message || 'Authentication failed',
        req,
      });
    }
    next(error);
  }
};

/**
 * @route   GET /api/auth/me
 * @desc    Get currently logged in member profile with role & branch
 * @access  Private (JWT Protected)
 */
const getMe = async (req, res, next) => {
  try {
    const details = await authService.getMemberDetails(req.user._id);
    if (!details) {
      return res.status(404).json({
        success: false,
        message: 'Member profile not found.',
      });
    }

    const tenantId = details?.tenantId?._id || details?.tenantId || req.tenantId || null;
    let entitlements = null;
    if (tenantId) {
      const { getTenantEntitlements } = require('../services/saasUsageEntitlementService');
      entitlements = await getTenantEntitlements(tenantId).catch(() => null);
    }

    const { isPlatformRole, getPermissionsForRole } = require('../utils/platformPermissions');
    const { resolveEffectivePermissions } = require('../utils/tenantPermissions');
    const isPlatform = isPlatformRole(req.user.role);
    const effectivePermissions = isPlatform
      ? getPermissionsForRole(req.user.role)
      : resolveEffectivePermissions(req.user, req.customRole || null);
    const customRole =
      !isPlatform && req.customRole && req.customRole.isActive
        ? {
            id: req.customRole._id,
            name: req.customRole.name,
            permissions: req.customRole.permissions || [],
          }
        : null;

    return res.status(200).json({
      success: true,
      user: {
        ...details,
        permissions: effectivePermissions,
        effectivePermissions,
        customRole,
        ...(entitlements ? { entitlements } : {}),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/auth/logout
 * @desc    Revoke the caller's active JWT session token (per-session revocation)
 * @access  Public / Bearer Token
 */
const logout = async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
    const secret = process.env.JWT_SECRET;
    if (token && secret) {
      const decoded = jwt.verify(token, secret, { algorithms: ['HS256'], ignoreExpiration: true });
      if (decoded?.jti) {
        const expMs = decoded.exp ? decoded.exp * 1000 : Date.now() + 7 * 24 * 60 * 60 * 1000;
        await RevokedToken.updateOne(
          { jti: decoded.jti },
          {
            $setOnInsert: {
              jti: decoded.jti,
              userId: decoded.id || null,
              reason: 'LOGOUT',
              expiresAt: new Date(Math.max(expMs, Date.now() + 60 * 1000)),
            },
          },
          { upsert: true }
        );
      } else if (decoded?.id) {
        await User.updateOne({ _id: decoded.id }, { $inc: { tokenVersion: 1 } });
      }
    }
  } catch {
    // Do not fail client logout on malformed/expired tokens
  }
  return res.status(200).json({
    success: true,
    message: 'Logged out successfully',
  });
};

/**
 * @route   GET /api/auth/activate/:token
 * @desc    Verify single-use account activation token
 * @access  Public
 */
const verifyActivation = async (req, res, next) => {
  try {
    const info = await authService.verifyActivationToken(req.params.token);
    return res.status(200).json({
      success: true,
      account: info,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/auth/activate/:token
 * @desc    Set initial password and activate invited account
 * @access  Public
 */
const activateAccount = async (req, res, next) => {
  try {
    const { password, confirmPassword } = req.body;

    if (!password || !isStrongPassword(password)) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters and include at least one letter and one number.',
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match.',
      });
    }

    const activated = await authService.activateAccountWithToken(req.params.token, password);

    return res.status(200).json({
      success: true,
      message: 'Account activated successfully! You can now sign in with your password.',
      user: activated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/auth/forgot-password
 * @desc    Initiate password reset without revealing email existence
 * @access  Public
 */
const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Email address is required.',
      });
    }

    await authService.requestPasswordReset(email);

    return res.status(200).json({
      success: true,
      message: 'If an active account exists for this email address, a password reset link has been sent.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/auth/reset-password/:token
 * @desc    Validate password reset token before rendering form
 * @access  Public
 */
const verifyResetToken = async (req, res, next) => {
  try {
    const info = await authService.verifyPasswordResetToken(req.params.token);
    return res.status(200).json({
      success: true,
      account: info,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/auth/reset-password/:token
 * @desc    Complete password reset and invalidate active sessions
 * @access  Public
 */
const resetPassword = async (req, res, next) => {
  try {
    const { password, confirmPassword } = req.body;

    if (!password || !isStrongPassword(password)) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters and include at least one letter and one number.',
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match.',
      });
    }

    await authService.resetPasswordWithToken(req.params.token, password);

    return res.status(200).json({
      success: true,
      message: 'Your password has been reset successfully. Please sign in with your new password.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/auth/register-gym
 * @desc    Public SaaS gym organization registration (creates Tenant + ADMIN owner + defaults)
 * @access  Public
 */
const registerGym = async (req, res, next) => {
  try {
    const {
      gymName,
      ownerName,
      email,
      phone,
      password,
      confirmPassword,
      country,
      state,
      city,
      slug,
    } = req.body || {};

    if (!gymName || String(gymName).trim().length < 2) {
      return res.status(400).json({ success: false, message: 'Gym / business name is required (min 2 characters).' });
    }
    if (!ownerName || String(ownerName).trim().length < 2) {
      return res.status(400).json({ success: false, message: 'Owner full name is required (min 2 characters).' });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(String(email).trim())) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    const phoneDigits = String(phone || '').replace(/\D/g, '');
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
      return res.status(400).json({ success: false, message: 'Please enter a valid phone number.' });
    }
    if (!password || !isStrongPassword(password)) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters and include at least one letter and one number.',
      });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ success: false, message: 'Passwords do not match.' });
    }
    if (!country || !String(country).trim() || !state || !String(state).trim() || !city || !String(city).trim()) {
      return res.status(400).json({ success: false, message: 'Country, state, and city are required.' });
    }

    const result = await onboardingService.registerGymTenant({
      gymName,
      ownerName,
      email,
      phone,
      password,
      country,
      state,
      city,
      slug,
    });

    return res.status(201).json({
      success: true,
      message: 'Gym organization registered successfully.',
      token: result.token,
      user: result.user,
      tenant: result.tenant,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/auth/tenant/:slug
 * @desc    Resolve public gym branding metadata by slug for /login/:slug & /signup/:slug
 * @access  Public
 */
const getTenantBySlug = async (req, res, next) => {
  try {
    const tenant = await onboardingService.getPublicTenantBySlug(req.params.slug);
    return res.status(200).json({ success: true, tenant });
  } catch (error) {
    next(error);
  }
};

const getTenantAsset = async (req, res, next) => {
  try {
    const filePath = await tenantConfigService.resolveTenantAssetPath(req.params.slug, req.params.filename);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(filePath);
  } catch (error) {
    next(error);
  }
};

const enrollMfa = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const { generateBase32Secret, generateRecoveryCodes } = require('../utils/totpMfa');
    const secret = generateBase32Secret();
    const { plain, hashes } = generateRecoveryCodes(6);
    await User.updateOne(
      { _id: req.user._id },
      {
        $set: {
          'mfa.secretEncrypted': secret,
          'mfa.recoveryCodeHashes': hashes,
          'mfa.enabled': false,
        },
      }
    );
    return res.status(200).json({
      success: true,
      secret,
      recoveryCodes: plain,
      otpauthUri: `otpauth://totp/ManAndMachine:${encodeURIComponent(req.user.email)}?secret=${secret}&issuer=ManAndMachine`,
    });
  } catch (error) {
    next(error);
  }
};

const verifyMfaEnrollment = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const { verifyTotpCode } = require('../utils/totpMfa');
    const { code } = req.body;
    const u = await User.findById(req.user._id).select('+mfa.secretEncrypted');
    if (!u?.mfa?.secretEncrypted || !verifyTotpCode(u.mfa.secretEncrypted, code)) {
      return res.status(400).json({ success: false, message: 'Invalid TOTP verification code.' });
    }
    u.mfa.enabled = true;
    u.mfa.enrolledAt = new Date();
    await u.save();
    return res.status(200).json({ success: true, mfaEnabled: true });
  } catch (error) {
    next(error);
  }
};

const getPublicGyms = async (req, res, next) => {
  try {
    const result = await authService.searchPublicGyms({
      search: req.query?.search || '',
      page: req.query?.page || 1,
      limit: req.query?.limit || 10,
    });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

const requestMemberActivation = async (req, res, next) => {
  try {
    const result = await authService.requestExistingClientActivation(req.body || {});
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  getPublicGyms,
  requestMemberActivation,
  registerGym,
  getTenantBySlug,
  getTenantAsset,
  login,
  getMe,
  logout,
  verifyActivation,
  activateAccount,
  forgotPassword,
  verifyResetToken,
  resetPassword,
  enrollMfa,
  verifyMfaEnrollment,
};
