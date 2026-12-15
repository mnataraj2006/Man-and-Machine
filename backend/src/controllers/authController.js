const jwt = require('jsonwebtoken');
const authService = require('../services/authService');
const onboardingService = require('../services/onboardingService');
const tenantConfigService = require('../services/tenantConfigService');
const RevokedToken = require('../models/RevokedToken');
const UserSession = require('../models/UserSession');
const { recordLoginSession, recordSecurityActivity } = require('../utils/sessionTracking');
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

    // 4. Password validation against effective PlatformSettings.securityPolicy
    if (!password) {
      return res.status(400).json({
        success: false,
        message: 'Password is required.',
      });
    }
    const { assertPasswordMatchesPolicy } = require('../utils/passwordPolicy');
    await assertPasswordMatchesPolicy(password);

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
    const { isPlatformRole } = require('../utils/platformPermissions');
    if (!isPlatformRole(result.user?.role)) {
      const { getMaintenanceState } = require('../services/maintenanceService');
      const maint = await getMaintenanceState();
      if (maint.active) {
        if (maint.retryAfterSeconds) {
          res.setHeader('Retry-After', String(maint.retryAfterSeconds));
        }
        return res.status(503).json({
          success: false,
          code: 'MAINTENANCE_MODE',
          message: maint.message || 'GymOS is temporarily undergoing scheduled maintenance.',
          maintenance: {
            active: true,
            status: maint.status,
            message: maint.message,
            scheduledStart: maint.scheduledStart,
            scheduledEnd: maint.scheduledEnd,
            retryAfterSeconds: maint.retryAfterSeconds,
          },
        });
      }
    }
    const tenantId = result.user?.tenantId?._id || result.user?.tenantId || null;
    recordLoginSession({
      user: { _id: result.user?.id || result.user?._id, tenantId },
      token: result.token,
      req,
    }).catch(() => {});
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
    const { getCurrentSecurityPolicy } = require('../utils/passwordPolicy');
    const isPlatform = isPlatformRole(req.user.role);
    const secPolicy = isPlatform ? await getCurrentSecurityPolicy() : null;
    const mfaEnabled = Boolean(req.user?.mfa?.enabled);
    const mfaSetupRequired = Boolean(isPlatform && secPolicy?.requirePlatformMfa && !mfaEnabled);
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
        mfaEnabled,
        mfaSetupRequired,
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
        await UserSession.updateOne(
          { jti: decoded.jti },
          { $set: { revokedAt: new Date(), revokeReason: 'LOGOUT' } }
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
const registerGym = async (req, res) => {
  // FLOW-002: Retire unverified legacy gym signup bypass; enforce paid/trial registration lifecycle
  return res.status(410).json({
    success: false,
    code: 'LEGACY_GYM_REGISTRATION_RETIRED',
    message:
      'Direct unverified gym registration is retired. Please complete registration via /api/billing/public/register/initiate and verified payment or trial activation.',
  });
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
    const {
      generateBase32Secret,
      generateRecoveryCodes,
      encryptMfaSecret,
      decryptMfaSecret,
      verifyTotpCode,
    } = require('../utils/totpMfa');

    const u = await User.findById(req.user._id).select('+password +mfa.secretEncrypted');
    if (!u) {
      return res.status(404).json({ success: false, message: 'Account not found.' });
    }

    // AUTH-002: Require recent reauthentication when replacing an already-active MFA factor
    if (u.mfa?.enabled) {
      const { currentPassword, currentCode } = req.body || {};
      let reauthed = false;
      if (currentPassword && (await u.matchPassword(String(currentPassword)))) {
        reauthed = true;
      } else if (currentCode && u.mfa.secretEncrypted) {
        const activeSecret = decryptMfaSecret(u.mfa.secretEncrypted);
        if (verifyTotpCode(activeSecret, currentCode)) reauthed = true;
      }
      if (!reauthed) {
        return res.status(403).json({
          success: false,
          code: 'REAUTH_REQUIRED',
          message: 'Recent password or active MFA verification is required to replace MFA.',
        });
      }
    }

    const secret = generateBase32Secret();
    const { plain, hashes } = generateRecoveryCodes(6);
    const pendingSecretEncrypted = encryptMfaSecret(secret);
    const pendingExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    // Keep existing mfa.enabled and mfa.secretEncrypted untouched until verification completes
    await User.updateOne(
      { _id: req.user._id },
      {
        $set: {
          'mfa.pendingSecretEncrypted': pendingSecretEncrypted,
          'mfa.pendingRecoveryCodeHashes': hashes,
          'mfa.pendingExpiresAt': pendingExpiresAt,
        },
      }
    );

    return res.status(200).json({
      success: true,
      pending: true,
      expiresAt: pendingExpiresAt.toISOString(),
      secret,
      recoveryCodes: plain,
      otpauthUri: `otpauth://totp/GymOS:${encodeURIComponent(req.user.email)}?secret=${secret}&issuer=GymOS`,
    });
  } catch (error) {
    next(error);
  }
};

const verifyMfaEnrollment = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const { verifyTotpCode, decryptMfaSecret } = require('../utils/totpMfa');
    const { code } = req.body || {};
    const u = await User.findById(req.user._id).select('+mfa.pendingSecretEncrypted +mfa.pendingRecoveryCodeHashes');
    if (!u?.mfa?.pendingSecretEncrypted) {
      return res.status(400).json({ success: false, message: 'No pending MFA enrollment found.' });
    }
    if (!u.mfa.pendingExpiresAt || new Date(u.mfa.pendingExpiresAt).getTime() < Date.now()) {
      await User.updateOne(
        { _id: u._id },
        { $set: { 'mfa.pendingSecretEncrypted': '', 'mfa.pendingRecoveryCodeHashes': [], 'mfa.pendingExpiresAt': null } }
      );
      return res.status(400).json({ success: false, code: 'MFA_ENROLLMENT_EXPIRED', message: 'Pending MFA enrollment expired. Please start again.' });
    }

    const pendingPlain = decryptMfaSecret(u.mfa.pendingSecretEncrypted);
    if (!verifyTotpCode(pendingPlain, code)) {
      return res.status(400).json({ success: false, message: 'Invalid TOTP verification code.' });
    }

    await User.updateOne(
      { _id: u._id },
      {
        $set: {
          'mfa.secretEncrypted': u.mfa.pendingSecretEncrypted,
          'mfa.recoveryCodeHashes': u.mfa.pendingRecoveryCodeHashes || [],
          'mfa.enabled': true,
          'mfa.enrolledAt': new Date(),
          'mfa.pendingSecretEncrypted': '',
          'mfa.pendingRecoveryCodeHashes': [],
          'mfa.pendingExpiresAt': null,
        },
      }
    );

    recordSecurityActivity({
      userId: u._id,
      tenantId: u.tenantId || null,
      eventType: 'MFA_ENABLED',
      severity: 'INFO',
      category: 'MFA',
      summary: 'Two-factor authentication (TOTP) enabled',
      req,
    }).catch(() => {});
    logSecurityEvent({
      action: 'MFA_ENABLED',
      actorUserId: u._id,
      actorRole: u.role,
      tenantId: u.tenantId || null,
      targetEntity: 'User',
      targetId: String(u._id),
      outcome: 'SUCCESS',
      reason: 'User completed TOTP MFA enrollment',
      req,
    }).catch(() => {});

    return res.status(200).json({ success: true, mfaEnabled: true });
  } catch (error) {
    next(error);
  }
};

const cancelMfaEnrollment = async (req, res, next) => {
  try {
    const User = require('../models/User');
    await User.updateOne(
      { _id: req.user._id },
      {
        $set: {
          'mfa.pendingSecretEncrypted': '',
          'mfa.pendingRecoveryCodeHashes': [],
          'mfa.pendingExpiresAt': null,
        },
      }
    );
    return res.status(200).json({ success: true, cancelled: true });
  } catch (error) {
    next(error);
  }
};

const disableMfa = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const { decryptMfaSecret, verifyTotpCode, hashRecoveryCode } = require('../utils/totpMfa');
    const { currentPassword, code, recoveryCode } = req.body || {};

    const u = await User.findById(req.user._id).select('+password +mfa.secretEncrypted +mfa.recoveryCodeHashes');
    if (!u || !u.mfa?.enabled) {
      return res.status(400).json({ success: false, message: 'MFA is not enabled on this account.' });
    }
    if (!currentPassword || !(await u.matchPassword(String(currentPassword)))) {
      return res.status(403).json({ success: false, message: 'Valid current password is required to disable MFA.' });
    }

    let factorOk = false;
    if (code && u.mfa.secretEncrypted) {
      factorOk = verifyTotpCode(decryptMfaSecret(u.mfa.secretEncrypted), code);
    } else if (recoveryCode && Array.isArray(u.mfa.recoveryCodeHashes)) {
      factorOk = u.mfa.recoveryCodeHashes.includes(hashRecoveryCode(recoveryCode));
    }
    if (!factorOk) {
      return res.status(403).json({ success: false, message: 'Active MFA code or recovery code is required to disable MFA.' });
    }

    await User.updateOne(
      { _id: u._id },
      {
        $set: {
          'mfa.enabled': false,
          'mfa.secretEncrypted': '',
          'mfa.recoveryCodeHashes': [],
          'mfa.enrolledAt': null,
          'mfa.pendingSecretEncrypted': '',
          'mfa.pendingRecoveryCodeHashes': [],
          'mfa.pendingExpiresAt': null,
        },
        $inc: { tokenVersion: 1 },
      }
    );
    const { invalidateAuthUserCache } = require('../middleware/authMiddleware');
    invalidateAuthUserCache(u._id);
    recordSecurityActivity({
      userId: u._id,
      tenantId: u.tenantId || null,
      eventType: 'MFA_DISABLED',
      severity: 'MEDIUM',
      category: 'MFA',
      summary: 'Two-factor authentication (TOTP) disabled',
      req,
    }).catch(() => {});
    logSecurityEvent({
      action: 'MFA_DISABLED',
      actorUserId: u._id,
      actorRole: u.role,
      tenantId: u.tenantId || null,
      targetEntity: 'User',
      targetId: String(u._id),
      outcome: 'SUCCESS',
      reason: 'User disabled TOTP MFA',
      req,
    }).catch(() => {});
    return res.status(200).json({ success: true, mfaEnabled: false });
  } catch (error) {
    next(error);
  }
};

const regenerateRecoveryCodes = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const { decryptMfaSecret, verifyTotpCode, generateRecoveryCodes } = require('../utils/totpMfa');
    const { currentPassword, code } = req.body || {};

    const u = await User.findById(req.user._id).select('+password +mfa.secretEncrypted');
    if (!u || !u.mfa?.enabled || !u.mfa?.secretEncrypted) {
      return res.status(400).json({ success: false, message: 'MFA is not enabled on this account.' });
    }
    if (!currentPassword || !(await u.matchPassword(String(currentPassword)))) {
      return res.status(403).json({ success: false, message: 'Valid current password is required.' });
    }
    if (!code || !verifyTotpCode(decryptMfaSecret(u.mfa.secretEncrypted), code)) {
      return res.status(403).json({ success: false, message: 'Valid active TOTP code is required to regenerate recovery codes.' });
    }

    const { plain, hashes } = generateRecoveryCodes(6);
    await User.updateOne({ _id: u._id }, { $set: { 'mfa.recoveryCodeHashes': hashes } });

    recordSecurityActivity({
      userId: u._id,
      tenantId: u.tenantId || null,
      eventType: 'MFA_RECOVERY_REGENERATED',
      severity: 'MEDIUM',
      category: 'MFA',
      summary: 'MFA recovery codes regenerated',
      req,
    }).catch(() => {});
    logSecurityEvent({
      action: 'MFA_RECOVERY_REGENERATED',
      actorUserId: u._id,
      actorRole: u.role,
      tenantId: u.tenantId || null,
      targetEntity: 'User',
      targetId: String(u._id),
      outcome: 'SUCCESS',
      reason: 'User regenerated MFA recovery codes',
      req,
    }).catch(() => {});

    return res.status(200).json({ success: true, recoveryCodes: plain });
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
  cancelMfaEnrollment,
  disableMfa,
  regenerateRecoveryCodes,
};
