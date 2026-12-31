const User = require('../models/User');
const Branch = require('../models/Branch');
const Tenant = require('../models/Tenant');
const CustomRole = require('../models/CustomRole');
const ClientProfile = require('../models/ClientProfile');
const TrainerProfile = require('../models/TrainerProfile');
const Membership = require('../models/Membership');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const generateToken = require('../utils/generateToken');
const { generateSecureToken, hashToken, getFrontendBaseUrl } = require('../utils/tokenUtils');
const { sendPasswordResetEmail } = require('../utils/emailService');
const { resolveClientTrainer } = require('../utils/trainerAssignment');
const { isPlatformRole, getPermissionsForRole } = require('../utils/platformPermissions');
const { resolveEffectivePermissions } = require('../utils/tenantPermissions');

/**
 * Standardize Indian mobile numbers to +91XXXXXXXXXX
 */
const normalizeIndianPhone = (rawPhone) => {
  if (!rawPhone) return '';
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  } else if (digits.length === 12 && digits.startsWith('91')) {
    const ten = digits.slice(2);
    return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
  }
  return rawPhone.trim();
};

/**
 * Public client registration.
 * CRITICAL RULE: Role is ALWAYS forced to 'CLIENT'.
 * Never trust a role provided by the request payload.
 */
const registerClient = async ({
  name,
  email,
  phone,
  password,
  branchId,
  tenantSlug,
  fitnessGoal,
  experienceLevel,
}) => {
  const normalizedEmail = email.toLowerCase().trim();

  // 1. Check for duplicate email
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    const error = new Error('An account with this email address is already registered.');
    error.statusCode = 409;
    throw error;
  }

  // 2. Require explicit active tenantSlug and branchId (never auto-select a default tenant or branch)
  const cleanSlug = typeof tenantSlug === 'string' ? tenantSlug.trim().toLowerCase() : '';
  if (!cleanSlug) {
    const error = new Error('Please select a gym before submitting registration.');
    error.statusCode = 400;
    throw error;
  }
  const resolvedTenant = await Tenant.findOne({ slug: cleanSlug, status: 'ACTIVE' })
    .select('_id name slug status memberRegistrationSettings')
    .lean();
  if (!resolvedTenant) {
    const error = new Error('Selected gym was not found or is currently inactive.');
    error.statusCode = 404;
    throw error;
  }

  if (!branchId) {
    const error = new Error('Please select a branch belonging to the selected gym.');
    error.statusCode = 400;
    throw error;
  }
  const verifiedBranch = await Branch.findOne({ _id: branchId, isActive: true });
  if (!verifiedBranch) {
    const error = new Error('The selected training branch is currently unavailable. Please choose another location.');
    error.statusCode = 400;
    throw error;
  }
  if (String(verifiedBranch.tenantId) !== String(resolvedTenant._id)) {
    const error = new Error('Selected branch does not belong to this gym.');
    error.statusCode = 403;
    throw error;
  }

  const formattedPhone = normalizeIndianPhone(phone);

  // 3. Enforce tenant self-registration policy, feature entitlements, and active client limit
  const resolvedTenantId = verifiedBranch.tenantId || resolvedTenant?._id || null;
  if (!resolvedTenantId) {
    const error = new Error('Gym context is required for member self-registration.');
    error.statusCode = 400;
    throw error;
  }

  const tenantDoc = resolvedTenant?._id
    ? await Tenant.findById(resolvedTenantId).select('status memberRegistrationSettings').lean()
    : await Tenant.findById(resolvedTenantId).select('status memberRegistrationSettings').lean();
  if (!tenantDoc || tenantDoc.status !== 'ACTIVE') {
    const error = new Error('This gym is not currently accepting public registrations.');
    error.statusCode = 403;
    throw error;
  }
  if (tenantDoc.memberRegistrationSettings?.allowPublicSelfRegistration === false) {
    const error = new Error('Public self-registration is disabled for this gym. Please contact the gym front desk.');
    error.statusCode = 403;
    error.code = 'SELF_REGISTRATION_DISABLED';
    throw error;
  }

  const entitlementService = require('./saasUsageEntitlementService');
  await entitlementService.assertFeatureEntitled(resolvedTenantId, 'CLIENT_SELF_REGISTRATION');
  await entitlementService.assertFeatureEntitled(resolvedTenantId, 'CLIENT_LOGIN');
  await entitlementService.assertFeatureEntitled(resolvedTenantId, 'CLIENT_PORTAL');

  const duplicateProfile = await ClientProfile.findOne({
    tenantId: resolvedTenantId,
    $or: [
      { email: normalizedEmail },
      ...(formattedPhone ? [{ phone: formattedPhone }] : []),
    ],
  }).select('_id userId').lean();
  if (duplicateProfile) {
    const error = new Error(
      duplicateProfile.userId
        ? 'An account with this email or phone is already registered at this gym.'
        : 'An existing member record with this email or phone was found at this gym. Use "Activate Existing Member Account" or ask your gym reception for an invitation.'
    );
    error.statusCode = 409;
    error.code = duplicateProfile.userId ? 'ACCOUNT_EXISTS' : 'EXISTING_CLIENT_PROFILE';
    throw error;
  }

  const approvalPolicy = tenantDoc.memberRegistrationSettings?.approvalPolicy || 'AUTO_APPROVE';
  const requiresApproval = approvalPolicy === 'ADMIN_APPROVAL';

  const slotRes = await entitlementService.assertWithinPlanLimit(resolvedTenantId, 'activeClients', { increment: true });
  const slotReservationId = slotRes?.reservationId || null;

  // 4. Create User record with role strictly locked to CLIENT
  const user = new User({
    name: name.trim(),
    email: normalizedEmail,
    phone: formattedPhone,
    password,
    role: 'CLIENT', // HARD ENFORCED: Never allow role escalation from public signup
    tenantId: resolvedTenantId,
    branchId: verifiedBranch._id,
    status: requiresApproval ? 'PENDING_ACTIVATION' : 'ACTIVE',
  });

  try {
    await user.save();
  } catch (saveErr) {
    if (slotReservationId) await entitlementService.releaseReservedSlot(resolvedTenantId, 'activeClients', 1, { reservationId: slotReservationId }).catch(() => {});
    throw saveErr;
  }

  // 5. Create associated ClientProfile
  let profile = null;
  try {
    profile = await ClientProfile.create({
      userId: user._id,
      tenantId: resolvedTenantId,
      branchId: verifiedBranch._id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      registrationSource: 'SELF_REGISTERED',
      status: requiresApproval ? 'INACTIVE' : 'ACTIVE',
      accountAccessStatus: requiresApproval ? 'INVITATION_PENDING' : 'ACTIVE',
      fitnessGoal: fitnessGoal || 'General Fitness',
      experienceLevel: experienceLevel || 'Beginner',
      joiningDate: new Date(),
    });
    if (slotReservationId) await entitlementService.commitReservation(slotReservationId, resolvedTenantId, 'memberSelfRegister');
  } catch (profileErr) {
    // If profile creation fails, clean up the user and release slot
    await User.findByIdAndDelete(user._id);
    if (slotReservationId) await entitlementService.releaseReservedSlot(resolvedTenantId, 'activeClients', 1, { reservationId: slotReservationId }).catch(() => {});
    throw profileErr;
  }

  if (requiresApproval) {
    return {
      pendingApproval: true,
      approvalPolicy,
      message: 'Your registration has been submitted and is awaiting approval from your gym reception.',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        clientId: profile.clientId,
      },
    };
  }

  const { getCurrentSecurityPolicy } = require('../utils/passwordPolicy');
  const secPolicy = await getCurrentSecurityPolicy();
  const loginTenantId = user.tenantId?._id || user.tenantId || user.branchId?.tenantId || null;
  const token = generateToken(user._id, user.tokenVersion || 0, loginTenantId, `${secPolicy.sessionExpirationMinutes}m`);

  return {
    pendingApproval: false,
    approvalPolicy,
    token,
    user: {
      ...user.toSafeObject(),
      clientId: profile.clientId,
      branch: {
        id: verifiedBranch._id,
        name: verifiedBranch.name,
        city: verifiedBranch.city,
      },
      trainerAssigned: false,
      clientProfile: {
        clientId: profile.clientId,
        fitnessGoal: profile.fitnessGoal,
        experienceLevel: profile.experienceLevel,
        joiningDate: profile.joiningDate,
        trainerId: null,
        trainerAssigned: false,
        trainer: null,
      },
    },
  };
};

/**
 * Authenticate member, staff, or platform operator by credentials.
 */
const loginUser = async ({ email, password, tenantSlug = '', mfaCode = '', recoveryCode = '', req = null }) => {
  const normalizedEmail = email.toLowerCase().trim();
  const cleanSlug = typeof tenantSlug === 'string' ? tenantSlug.trim().toLowerCase() : '';

  let requestedTenant = null;
  if (cleanSlug) {
    requestedTenant = await Tenant.findOne({ slug: cleanSlug, status: 'ACTIVE' }).select('_id name slug').lean();
    if (!requestedTenant) {
      const error = new Error('Gym not found for this login link.');
      error.statusCode = 404;
      throw error;
    }
  }

  // Find user by email and populate branch, tenant & custom role
  const user = await User.findOne({ email: normalizedEmail })
    .select('+password +mfa.secretEncrypted +mfa.recoveryCodeHashes')
    .populate('branchId', 'name city address tenantId')
    .populate('tenantId', 'name slug status onboarding.isCompleted onboarding.currentStep config.timezone config.currency config.currencySymbol')
    .populate('customRoleId', 'name permissions isActive');
  if (!user) {
    const passwordService = require('./passwordService');
    await passwordService.verifyDummyPassword(password);
    const error = new Error('Invalid email or password.');
    error.statusCode = 401;
    throw error;
  }

  const isPlatform = isPlatformRole(user.role);
  const { getCurrentSecurityPolicy } = require('../utils/passwordPolicy');
  const { recordSecurityActivity } = require('../utils/sessionTracking');
  const secPolicy = await getCurrentSecurityPolicy();

  if (requestedTenant) {
    const userTenantId = user.tenantId?._id || user.tenantId || user.branchId?.tenantId || null;
    if (isPlatform || !userTenantId || String(userTenantId) !== String(requestedTenant._id)) {
      const error = new Error('Invalid email or password for this gym.');
      error.statusCode = 401;
      throw error;
    }
  }

  // Check active account lockout before verifying password
  if (user.lockUntil && new Date(user.lockUntil) > new Date()) {
    const minsLeft = Math.max(1, Math.ceil((new Date(user.lockUntil).getTime() - Date.now()) / 60000));
    const lockErr = new Error(`Account temporarily locked due to repeated failed login attempts. Try again in ${minsLeft} minute(s).`);
    lockErr.statusCode = 423;
    lockErr.code = 'ACCOUNT_LOCKED';
    throw lockErr;
  }

  // Invited tenant users without a password yet should be guided to their activation link
  if (!isPlatform && (user.status === 'PENDING_ACTIVATION' || user.status === 'PENDING') && !user.password) {
    const error = new Error('Your account is pending activation. Please complete setup using your invitation link before logging in.');
    error.statusCode = 403;
    throw error;
  }

  // Verify password before exposing account/tenant suspension state
  const isMatch = await user.matchPassword(password);
  if (!isMatch) {
    const nextAttempts = (user.failedLoginAttempts || 0) + 1;
    const shouldLock = nextAttempts >= secPolicy.maxLoginAttempts;
    const updateDoc = {
      $set: {
        failedLoginAttempts: shouldLock ? 0 : nextAttempts,
        ...(shouldLock ? { lockUntil: new Date(Date.now() + secPolicy.lockoutDurationMinutes * 60 * 1000) } : {}),
      },
    };
    await User.updateOne({ _id: user._id }, updateDoc).catch(() => {});
    recordSecurityActivity({
      userId: user._id,
      tenantId: user.tenantId?._id || user.tenantId || null,
      eventType: shouldLock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
      severity: shouldLock ? 'HIGH' : 'LOW',
      category: 'AUTH',
      summary: shouldLock
        ? `Account locked for ${secPolicy.lockoutDurationMinutes}m after ${secPolicy.maxLoginAttempts} failed login attempts`
        : `Failed login attempt (${nextAttempts}/${secPolicy.maxLoginAttempts})`,
      req,
    }).catch(() => {});
    if (shouldLock) {
      const lockErr = new Error(`Account locked for ${secPolicy.lockoutDurationMinutes} minutes due to too many failed login attempts.`);
      lockErr.statusCode = 423;
      lockErr.code = 'ACCOUNT_LOCKED';
      throw lockErr;
    }
    const error = new Error('Invalid email or password.');
    error.statusCode = 401;
    throw error;
  }

  if (!isPlatform && user.tenantId && typeof user.tenantId === 'object' && ['SUSPENDED', 'INACTIVE', 'ARCHIVED'].includes(user.tenantId.status)) {
    const error = new Error(
      user.tenantId.status === 'ARCHIVED'
        ? 'This gym tenant has been archived and is no longer accessible.'
        : 'Your gym account has been suspended or deactivated. Please contact platform support.'
    );
    error.statusCode = 403;
    throw error;
  }

  if (user.status === 'PENDING_ACTIVATION' || user.status === 'PENDING') {
    const error = new Error('Your account is pending activation. Please complete setup using your invitation link before logging in.');
    error.statusCode = 403;
    throw error;
  }

  if (user.status === 'SUSPENDED') {
    const error = new Error('Your account has been suspended. Please contact your administrator.');
    error.statusCode = 403;
    throw error;
  }

  if (user.isDeleted) {
    const error = new Error('This member account has been deleted. Please contact your administrator.');
    error.statusCode = 403;
    throw error;
  }

  if (user.status === 'INACTIVE') {
    const error = new Error('This account has been deactivated. Please contact your administrator.');
    error.statusCode = 403;
    throw error;
  }

  // Enforce TOTP MFA if enabled on account
  if (user.mfa && user.mfa.enabled) {
    const { verifyTotpCode, hashRecoveryCode, decryptMfaSecret } = require('../utils/totpMfa');
    let mfaOk = false;
    if (mfaCode && user.mfa.secretEncrypted) {
      const activeSecret = decryptMfaSecret(user.mfa.secretEncrypted);
      mfaOk = verifyTotpCode(activeSecret, mfaCode);
    } else if (recoveryCode && Array.isArray(user.mfa.recoveryCodeHashes)) {
      const rHash = hashRecoveryCode(recoveryCode);
      const consumed = await User.findOneAndUpdate(
        { _id: user._id, 'mfa.recoveryCodeHashes': rHash },
        { $pull: { 'mfa.recoveryCodeHashes': rHash } },
        { new: true }
      );
      if (consumed) {
        mfaOk = true;
      }
    }
    if (!mfaOk) {
      // Only increment failed attempts when an invalid MFA/recovery code was actually supplied
      if (mfaCode || recoveryCode) {
        const nextAttempts = (user.failedLoginAttempts || 0) + 1;
        user.failedLoginAttempts = nextAttempts;
        if (nextAttempts >= 5) {
          user.lockUntil = new Date(Date.now() + 15 * 60 * 1000);
        }
        await user.save();
      }
      const mfaErr = new Error('Multi-factor authentication verification code required.');
      mfaErr.statusCode = 401;
      mfaErr.code = 'MFA_REQUIRED';
      throw mfaErr;
    }
  }

  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  user.lastLoginAt = new Date();
  user.lastActivityAt = user.lastLoginAt;
  await user.save();

  if (isPlatform) {
    await PlatformAuditLog.create({
      actorUserId: user._id,
      actorRole: user.role,
      action: 'PLATFORM_LOGIN',
      targetEntity: 'User',
      targetId: String(user._id),
      tenantId: null,
      reason: 'Unified platform login',
      ipAddress: req?.ip || req?.socket?.remoteAddress || '',
      userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 200),
    }).catch(() => {});
  }

  const loginTenantId = isPlatform ? null : (user.tenantId?._id || user.tenantId || user.branchId?.tenantId || null);

  if (!isPlatform && user.role === 'CLIENT') {
    const entitlementService = require('./saasUsageEntitlementService');
    const ent = await entitlementService.getTenantEntitlements(loginTenantId);
    if (!ent.isEntitled || !ent.features.includes('CLIENT_LOGIN')) {
      const error = new Error(
        'Client login is not enabled on your gym\'s current subscription plan. Please contact your gym administrator.'
      );
      error.statusCode = 403;
      error.code = 'CLIENT_LOGIN_NOT_ENTITLED';
      throw error;
    }
  }

  const token = generateToken(user._id, user.tokenVersion || 0, loginTenantId, `${secPolicy.sessionExpirationMinutes}m`);
  const mfaSetupRequired = Boolean(isPlatform && secPolicy.requirePlatformMfa && !user.mfa?.enabled);

  const activeCustomRole =
    !isPlatform && user.customRoleId && typeof user.customRoleId === 'object' && user.customRoleId.isActive
      ? user.customRoleId
      : null;
  const effectivePermissions = isPlatform
    ? getPermissionsForRole(user.role)
    : resolveEffectivePermissions(user, activeCustomRole);

  let trainerProfileData = null;
  if (user.role === 'TRAINER') {
    trainerProfileData = await TrainerProfile.findOne({ userId: user._id }).lean();
  }

  // If client, fetch profile and trainer assignment
  let clientProfileData = null;
  let trainerAssigned = false;
  let activeMembership = null;
  let hasActiveMembership = false;
  if (user.role === 'CLIENT') {
    const clientProfile = await ClientProfile.findOne({ userId: user._id });
    if (clientProfile) {
      const trainerCheck = await resolveClientTrainer(clientProfile);
      trainerAssigned = trainerCheck.trainerAssigned;
      clientProfileData = {
        clientId: clientProfile.clientId || '',
        fitnessGoal: clientProfile.fitnessGoal,
        experienceLevel: clientProfile.experienceLevel,
        joiningDate: clientProfile.joiningDate,
        trainerId: trainerCheck.trainer ? trainerCheck.trainer.id : null,
        trainingPreference: clientProfile.trainingPreference || 'SELF_TRAINED',
        trainerAssigned,
        trainer: trainerCheck.trainer,
        trainerName: trainerCheck.trainer ? trainerCheck.trainer.name : null,
      };
    }

    const now = new Date();
    const mem = await Membership.findOne({
      userId: user._id,
      status: 'ACTIVE',
      expiryDate: { $gte: now },
    }).populate('branchId', 'name city');

    if (mem) {
      hasActiveMembership = true;
      activeMembership = {
        id: mem._id,
        planName: mem.planName,
        status: mem.status,
        startDate: mem.startDate,
        expiryDate: mem.expiryDate,
        daysRemaining: Math.max(0, Math.ceil((new Date(mem.expiryDate) - now) / (1000 * 60 * 60 * 24))),
        branch: mem.branchId,
        trainingPreference: mem.trainingPreference || 'SELF_TRAINED',
      };
    }
  }

  return {
    token,
    user: {
      ...user.toSafeObject(),
      mfaEnabled: Boolean(user.mfa?.enabled),
      mfaSetupRequired,
      lastLoginAt: user.lastLoginAt,
      permissions: effectivePermissions,
      effectivePermissions,
      customRole: activeCustomRole
        ? {
            id: activeCustomRole._id,
            name: activeCustomRole.name,
            permissions: activeCustomRole.permissions || [],
          }
        : null,
      tenantId: loginTenantId ? String(loginTenantId) : null,
      tenant: !isPlatform && user.tenantId && typeof user.tenantId === 'object' ? {
        id: user.tenantId._id,
        name: user.tenantId.name,
        slug: user.tenantId.slug,
        logoUrl: user.tenantId.logoUrl || '',
        faviconUrl: user.tenantId.faviconUrl || '',
        branding: user.tenantId.branding || { primaryColor: '#EB3E2E', secondaryColor: '#181818', accentColor: '#F59E0B' },
        config: {
          timezone: user.tenantId.config?.timezone || 'Asia/Kolkata',
          currency: user.tenantId.config?.currency || 'INR',
          currencySymbol: user.tenantId.config?.currencySymbol || '₹',
          dateFormat: user.tenantId.config?.dateFormat || 'DD/MM/YYYY',
          timeFormat: user.tenantId.config?.timeFormat || '12h',
          language: user.tenantId.config?.language || 'en',
        },
        documentBranding: user.tenantId.documentBranding || {},
        status: user.tenantId.status,
        onboarding: {
          isCompleted: user.tenantId.onboarding?.isCompleted !== false,
          currentStep: user.tenantId.onboarding?.currentStep || 1,
        },
      } : null,
      clientId: clientProfileData?.clientId || '',
      branch: !isPlatform && user.branchId ? {
        id: user.branchId._id,
        name: user.branchId.name,
        city: user.branchId.city,
      } : null,
      preferences: {
        theme: user.preferences?.theme || 'dark',
      },
      trainerAssigned,
      hasActiveMembership,
      activeMembership,
      clientProfile: clientProfileData,
      trainerProfile: trainerProfileData,
    },
  };
};

/**
 * Fetch member profile and role-specific details
 */
const getMemberDetails = async (userId) => {
  const user = await User.findById(userId)
    .select('-password')
    .populate('branchId', 'name city address phone openingHours tenantId')
    .populate('tenantId', 'name slug logoUrl faviconUrl branding onboarding.isCompleted onboarding.currentStep config.timezone config.currency config.currencySymbol config.dateFormat config.timeFormat config.language documentBranding status');

  if (!user) return null;

  let clientProfileData = null;
  let trainerAssigned = false;
  let activeMembership = null;
  let hasActiveMembership = false;
  if (user.role === 'CLIENT') {
    const clientProfile = await ClientProfile.findOne({ userId: user._id });
    if (clientProfile) {
      const trainerCheck = await resolveClientTrainer(clientProfile);
      trainerAssigned = trainerCheck.trainerAssigned;
      clientProfileData = {
        clientId: clientProfile.clientId || '',
        fitnessGoal: clientProfile.fitnessGoal,
        experienceLevel: clientProfile.experienceLevel,
        joiningDate: clientProfile.joiningDate,
        trainerId: trainerCheck.trainer ? trainerCheck.trainer.id : null,
        trainingPreference: clientProfile.trainingPreference || 'SELF_TRAINED',
        trainerAssigned,
        trainer: trainerCheck.trainer,
        trainerName: trainerCheck.trainer ? trainerCheck.trainer.name : null,
        membershipId: clientProfile.membershipId,
      };
    }

    const now = new Date();
    const mem = await Membership.findOne({
      userId: user._id,
      status: 'ACTIVE',
      expiryDate: { $gte: now },
    }).populate('branchId', 'name city');

    if (mem) {
      hasActiveMembership = true;
      activeMembership = {
        id: mem._id,
        planName: mem.planName,
        status: mem.status,
        startDate: mem.startDate,
        expiryDate: mem.expiryDate,
        daysRemaining: Math.max(0, Math.ceil((new Date(mem.expiryDate) - now) / (1000 * 60 * 60 * 24))),
        branch: mem.branchId,
        trainingPreference: mem.trainingPreference || 'SELF_TRAINED',
      };
    }
  }

  return {
    ...user.toSafeObject(),
    tenantId: user.tenantId?._id ? String(user.tenantId._id) : (user.tenantId ? String(user.tenantId) : null),
    tenant: user.tenantId && typeof user.tenantId === 'object' ? {
      id: user.tenantId._id,
      name: user.tenantId.name,
      slug: user.tenantId.slug,
      logoUrl: user.tenantId.logoUrl || '',
      status: user.tenantId.status,
      onboarding: {
        isCompleted: user.tenantId.onboarding?.isCompleted !== false,
        currentStep: user.tenantId.onboarding?.currentStep || 1,
      },
    } : null,
    clientId: clientProfileData?.clientId || '',
    branch: user.branchId,
    trainerAssigned,
    hasActiveMembership,
    activeMembership,
    clientProfile: clientProfileData,
  };
};

/**
 * Verify single-use activation token validity without consuming it.
 */
const verifyActivationToken = async (rawToken) => {
  const tokenHash = hashToken(rawToken);
  if (!tokenHash) {
    const error = new Error('Invalid activation link.');
    error.statusCode = 400;
    throw error;
  }

  const user = await User.findOne({ activationTokenHash: tokenHash })
    .select('+activationTokenHash +activationTokenExpiresAt')
    .populate('branchId', 'name city');

  if (!user) {
    const error = new Error('Activation link is invalid or has already been used.');
    error.statusCode = 400;
    throw error;
  }

  if (user.isDeleted) {
    const error = new Error('Account has been deleted. Please contact management.');
    error.statusCode = 403;
    throw error;
  }
  if (user.tenantId) {
    const Tenant = require('../models/Tenant');
    const tenantDoc = await Tenant.findById(user.tenantId).select('status').lean();
    if (tenantDoc && ['SUSPENDED', 'ARCHIVED', 'INACTIVE'].includes(tenantDoc.status)) {
      const error = new Error('This gym account is suspended or archived. Activation is unavailable.');
      error.statusCode = 403;
      throw error;
    }
  }
  if (user.status !== 'PENDING_ACTIVATION' || user.activationUsedAt) {
    const error = new Error('This account has already been activated or is no longer eligible for activation.');
    error.statusCode = 400;
    throw error;
  }

  if (!user.activationTokenExpiresAt || new Date(user.activationTokenExpiresAt) < new Date()) {
    const error = new Error('This activation link has expired. Please ask an administrator to resend your invitation.');
    error.statusCode = 400;
    throw error;
  }

  return {
    name: user.name,
    email: user.email,
    role: user.role,
    branch: user.branchId ? { name: user.branchId.name, city: user.branchId.city } : null,
  };
};

/**
 * Complete account activation: set password, mark single-use token consumed, activate account.
 */
const activateAccountWithToken = async (rawToken, newPassword) => {
  const { assertPasswordMatchesPolicy } = require('../utils/passwordPolicy');
  await assertPasswordMatchesPolicy(newPassword);

  const tokenHash = hashToken(rawToken);
  if (!tokenHash) {
    const error = new Error('Invalid activation token.');
    error.statusCode = 400;
    throw error;
  }

  const user = await User.findOne({ activationTokenHash: tokenHash })
    .select('+activationTokenHash +activationTokenExpiresAt');

  if (!user) {
    const error = new Error('Activation link is invalid or has already been used.');
    error.statusCode = 400;
    throw error;
  }

  if (user.isDeleted) {
    const error = new Error('Account has been deleted. Please contact management.');
    error.statusCode = 403;
    throw error;
  }
  if (user.tenantId) {
    const Tenant = require('../models/Tenant');
    const tenantDoc = await Tenant.findById(user.tenantId).select('status').lean();
    if (tenantDoc && ['SUSPENDED', 'ARCHIVED', 'INACTIVE'].includes(tenantDoc.status)) {
      const error = new Error('This gym account is suspended or archived. Activation is unavailable.');
      error.statusCode = 403;
      throw error;
    }
  }
  if (user.status !== 'PENDING_ACTIVATION' || user.activationUsedAt) {
    const error = new Error('This account has already been activated.');
    error.statusCode = 400;
    throw error;
  }

  if (!user.activationTokenExpiresAt || new Date(user.activationTokenExpiresAt) < new Date()) {
    const error = new Error('Activation link has expired. Ask an administrator to resend the invitation.');
    error.statusCode = 400;
    throw error;
  }

  user.password = newPassword;
  user.status = 'ACTIVE';
  user.activationTokenHash = null;
  user.activationTokenExpiresAt = null;
  user.activationUsedAt = new Date();
  user.tokenVersion = (user.tokenVersion || 0) + 1;

  await user.save();

  return {
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
  };
};

/**
 * Request password reset for an existing active user.
 * Never reveals to caller whether the email exists.
 */
const requestPasswordReset = async (email) => {
  const normalizedEmail = (email || '').toLowerCase().trim();
  if (!normalizedEmail) {
    return { dispatched: false };
  }

  const user = await User.findOne({ email: normalizedEmail });
  if (!user || user.status !== 'ACTIVE') {
    // Do not reveal account existence or state
    return { dispatched: false };
  }

  const rawToken = generateSecureToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

  user.passwordResetTokenHash = tokenHash;
  user.passwordResetTokenExpiresAt = expiresAt;
  user.passwordResetRequestedAt = new Date();
  await user.save({ validateBeforeSave: false });

  const resetUrl = `${getFrontendBaseUrl()}/reset-password/${rawToken}`;
  await sendPasswordResetEmail({
    to: user.email,
    userName: user.name,
    resetUrl,
    expiresInMinutes: 30,
  });

  return { dispatched: true };
};

/**
 * Verify password reset token without consuming it.
 */
const verifyPasswordResetToken = async (rawToken) => {
  const tokenHash = hashToken(rawToken);
  if (!tokenHash) {
    const error = new Error('Invalid password reset link.');
    error.statusCode = 400;
    throw error;
  }

  const user = await User.findOne({ passwordResetTokenHash: tokenHash })
    .select('+passwordResetTokenHash +passwordResetTokenExpiresAt');

  if (!user || !user.passwordResetTokenExpiresAt || new Date(user.passwordResetTokenExpiresAt) < new Date()) {
    const error = new Error('Password reset link is invalid or has expired.');
    error.statusCode = 400;
    throw error;
  }

  if (user.status === 'SUSPENDED' || user.status === 'INACTIVE') {
    const error = new Error('This account is deactivated or suspended.');
    error.statusCode = 403;
    throw error;
  }

  return {
    name: user.name,
    email: user.email,
    role: user.role,
  };
};

/**
 * Consume single-use password reset token, update password, and invalidate existing sessions.
 */
const resetPasswordWithToken = async (rawToken, newPassword) => {
  const tokenHash = hashToken(rawToken);
  if (!tokenHash) {
    const error = new Error('Invalid password reset link.');
    error.statusCode = 400;
    throw error;
  }

  const user = await User.findOne({ passwordResetTokenHash: tokenHash })
    .select('+passwordResetTokenHash +passwordResetTokenExpiresAt');

  if (!user || !user.passwordResetTokenExpiresAt || new Date(user.passwordResetTokenExpiresAt) < new Date()) {
    const error = new Error('Password reset link is invalid or has expired.');
    error.statusCode = 400;
    throw error;
  }

  if (user.status === 'SUSPENDED' || user.status === 'INACTIVE') {
    const error = new Error('This account is deactivated or suspended.');
    error.statusCode = 403;
    throw error;
  }

  const { assertPasswordMatchesPolicy } = require('../utils/passwordPolicy');
  await assertPasswordMatchesPolicy(newPassword);

  user.password = newPassword;
  if (user.status === 'PENDING_ACTIVATION') {
    user.status = 'ACTIVE';
    user.activationUsedAt = user.activationUsedAt || new Date();
    user.activationTokenHash = null;
    user.activationTokenExpiresAt = null;
  }
  user.passwordResetTokenHash = null;
  user.passwordResetTokenExpiresAt = null;
  user.tokenVersion = (user.tokenVersion || 0) + 1; // Invalidates all existing sessions

  await user.save();

  return {
    name: user.name,
    email: user.email,
    role: user.role,
  };
};

const searchPublicGyms = async (searchOrOpts = '') => {
  const entitlementService = require('./saasUsageEntitlementService');
  const opts = typeof searchOrOpts === 'string' ? { search: searchOrOpts } : (searchOrOpts || {});
  const q = String(opts.search || '').trim();
  const page = Math.max(1, Number(opts.page) || 1);
  const limit = Math.min(25, Math.max(1, Number(opts.limit) || 10));

  const filter = {
    status: 'ACTIVE',
    'memberRegistrationSettings.isPubliclyListed': { $ne: false },
  };
  if (q) {
    const safeRegex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: safeRegex }, { slug: safeRegex }, { city: safeRegex }, { state: safeRegex }];
  }

  const [total, tenants] = await Promise.all([
    Tenant.countDocuments(filter),
    Tenant.find(filter)
      .select('name slug city state logoUrl memberRegistrationSettings')
      .sort({ name: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  if (!tenants.length) {
    return {
      gyms: [],
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  const tenantIds = tenants.map((t) => t._id);
  const [entitlementResults, activeBranches] = await Promise.all([
    Promise.all(tenants.map((t) => entitlementService.getTenantEntitlements(t._id).catch(() => null))),
    Branch.find({ tenantId: { $in: tenantIds }, isActive: true })
      .select('_id tenantId name city address')
      .sort({ name: 1 })
      .lean(),
  ]);

  const branchesByTenant = new Map();
  for (const b of activeBranches) {
    const key = String(b.tenantId);
    if (!branchesByTenant.has(key)) branchesByTenant.set(key, []);
    branchesByTenant.get(key).push({ id: b._id, _id: b._id, name: b.name, city: b.city, address: b.address });
  }

  const gyms = [];
  for (let i = 0; i < tenants.length; i += 1) {
    const t = tenants[i];
    const ent = entitlementResults[i];
    const branches = branchesByTenant.get(String(t._id)) || [];
    const onlineRegistrationAvailable = Boolean(
      ent &&
        ent.isEntitled &&
        ent.features.includes('CLIENT_SELF_REGISTRATION') &&
        ent.features.includes('CLIENT_LOGIN') &&
        ent.features.includes('CLIENT_PORTAL') &&
        t.memberRegistrationSettings?.allowPublicSelfRegistration !== false &&
        branches.length > 0
    );

    gyms.push({
      id: t._id,
      _id: t._id,
      name: t.name,
      slug: t.slug,
      city: t.city || branches[0]?.city || '',
      state: t.state || '',
      logoUrl: t.logoUrl || '',
      onlineRegistrationAvailable,
      approvalPolicy: t.memberRegistrationSettings?.approvalPolicy || 'AUTO_APPROVE',
      publicRegistrationNote: t.memberRegistrationSettings?.publicRegistrationNote || '',
      unavailableMessage: onlineRegistrationAvailable
        ? ''
        : 'Online registration is unavailable for this gym. Please contact your gym reception.',
      branches: onlineRegistrationAvailable ? branches : [],
    });
  }

  return {
    gyms,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
};

const requestExistingClientActivation = async ({ tenantSlug, email, phone }) => {
  const cleanSlug = String(tenantSlug || '').trim().toLowerCase();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const digits = String(phone || '').replace(/\D/g, '').slice(-10);

  if (!cleanSlug || !cleanEmail || digits.length < 10) {
    const err = new Error('Gym, registered email, and 10-digit mobile number are required.');
    err.statusCode = 400;
    throw err;
  }

  const tenant = await Tenant.findOne({ slug: cleanSlug, status: 'ACTIVE' }).select('_id name slug').lean();
  if (!tenant) {
    const err = new Error('Selected gym was not found.');
    err.statusCode = 404;
    throw err;
  }

  const entitlementService = require('./saasUsageEntitlementService');
  await entitlementService.assertFeatureEntitled(tenant._id, 'CLIENT_LOGIN');
  await entitlementService.assertFeatureEntitled(tenant._id, 'CLIENT_PORTAL');

  const profile = await ClientProfile.findOne({
    tenantId: tenant._id,
    email: cleanEmail,
    status: 'ACTIVE',
  });

  const profileDigits = String(profile?.phone || '').replace(/\D/g, '').slice(-10);
  if (!profile || profileDigits !== digits) {
    const err = new Error('We could not verify a matching member record with both that email and mobile number.');
    err.statusCode = 404;
    throw err;
  }

  if (profile.userId) {
    const err = new Error('A website login account is already linked to this member record. Please sign in or reset your password.');
    err.statusCode = 409;
    throw err;
  }

  const existingUser = await User.findOne({ email: cleanEmail }).select('_id').lean();
  if (existingUser) {
    const err = new Error('This email address is already associated with another account.');
    err.statusCode = 409;
    throw err;
  }

  const rawToken = generateSecureToken(32);
  const user = await User.create({
    tenantId: tenant._id,
    name: profile.name || cleanEmail.split('@')[0],
    email: cleanEmail,
    phone: profile.phone || normalizeIndianPhone(digits),
    branchId: profile.branchId,
    role: 'CLIENT',
    status: 'PENDING_ACTIVATION',
    activationTokenHash: hashToken(rawToken),
    activationTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    activationSentAt: new Date(),
  });

  profile.userId = user._id;
  profile.accountAccessStatus = 'INVITATION_PENDING';
  await profile.save();

  const { sendClientInvitation, isEmailConfigured } = require('../utils/emailService');
  const activationUrl = `${getFrontendBaseUrl()}/activate-account/${rawToken}`;
  if (isEmailConfigured()) {
    await sendClientInvitation({
      to: cleanEmail,
      clientName: profile.name || 'Member',
      branchName: tenant.name,
      activationUrl,
      expiresInHours: 24,
    }).catch(() => {});
  }

  return {
    message: isEmailConfigured()
      ? 'Verification succeeded. We sent an account activation link to your registered email address.'
      : 'Member record verified. Please check with your gym reception or email administrator to complete activation.',
    emailSent: isEmailConfigured(),
  };
};

module.exports = {
  registerClient,
  searchPublicGyms,
  requestExistingClientActivation,
  loginUser,
  getMemberDetails,
  verifyActivationToken,
  activateAccountWithToken,
  requestPasswordReset,
  verifyPasswordResetToken,
  resetPasswordWithToken,
};
