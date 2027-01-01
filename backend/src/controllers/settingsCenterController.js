const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const sharp = require('sharp');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const CustomRole = require('../models/CustomRole');
const UserSession = require('../models/UserSession');
const SecurityActivity = require('../models/SecurityActivity');
const RevokedToken = require('../models/RevokedToken');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const Membership = require('../models/Membership');
const Attendance = require('../models/Attendance');
const Payment = require('../models/Payment');
const { getTenantId, assertSameTenant } = require('../utils/tenantContext');
const { recordSecurityActivity } = require('../utils/sessionTracking');
const { buildNormalizedPreferences } = require('./settingsController');

const AVATAR_ROOT = path.resolve(__dirname, '../../uploads/avatars');

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      const err = new Error('Only PNG, JPG, and WEBP images are allowed (max 2 MB).');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

const handleAvatarUpload = (req, res, next) => {
  avatarUpload.single('file')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        err.statusCode = 400;
        err.message = 'Profile photo cannot exceed 2 MB.';
      }
      return next(err);
    }
    return next();
  });
};

const isValidTimezone = (tz) => {
  if (!tz) return true;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: String(tz).trim() });
    return true;
  } catch {
    return false;
  }
};

const csvEscape = (val) => {
  if (val === null || val === undefined) return '';
  let str = String(val).replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const toCsv = (headers, rows) => {
  const headerLine = headers.map(csvEscape).join(',');
  const bodyLines = rows.map((row) => row.map(csvEscape).join(','));
  return [headerLine, ...bodyLines].join('\n');
};

/**
 * GET /api/admin/account
 */
const getMyAccount = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const [user, tenant, branches] = await Promise.all([
      User.findById(req.user._id)
        .select('name email phone role profilePhoto branchId mfa.enabled mfa.enrolledAt preferences createdAt')
        .lean(),
      tenantId ? Tenant.findById(tenantId).select('name slug').lean() : null,
      tenantId ? Branch.find({ tenantId }).select('name city code isActive').sort({ name: 1 }).lean() : [],
    ]);

    if (!user) {
      return res.status(404).json({ success: false, message: 'Account not found.' });
    }

    const assignedBranches = user.branchId
      ? branches.filter((b) => String(b._id) === String(user.branchId))
      : branches;

    res.status(200).json({
      success: true,
      account: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || '',
        role: user.role,
        profilePhoto: user.profilePhoto || '',
        mfaEnabled: Boolean(user.mfa?.enabled),
        mfaEnrolledAt: user.mfa?.enrolledAt || null,
        tenantName: tenant?.name || '',
        assignedBranches,
        preferences: buildNormalizedPreferences(user.preferences || {}),
        createdAt: user.createdAt,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/admin/account
 */
const updateMyAccount = async (req, res, next) => {
  try {
    const { name, email, phone, language, timezone, currentPassword } = req.body || {};
    const user = await User.findById(req.user._id).select('+password');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Account not found.' });
    }

    if (name !== undefined) {
      const cleanName = String(name).trim();
      if (cleanName.length < 2 || cleanName.length > 80) {
        return res.status(400).json({ success: false, message: 'Full name must be between 2 and 80 characters.' });
      }
      user.name = cleanName;
    }

    if (phone !== undefined) {
      user.phone = String(phone).trim().slice(0, 30);
    }

    if (email !== undefined) {
      const cleanEmail = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
      }
      if (cleanEmail !== user.email) {
        if (!currentPassword || !(await user.matchPassword(String(currentPassword)))) {
          return res.status(403).json({
            success: false,
            message: 'Current password is required to change your email address.',
          });
        }
        const existing = await User.findOne({ email: cleanEmail, _id: { $ne: user._id } }).select('_id').lean();
        if (existing) {
          return res.status(409).json({ success: false, message: 'This email address is already in use.' });
        }
        user.email = cleanEmail;
      }
    }

    if (!user.preferences) user.preferences = {};
    if (language !== undefined) {
      if (!['en', 'ta'].includes(String(language))) {
        return res.status(400).json({ success: false, message: 'Unsupported language.' });
      }
      user.preferences.language = String(language);
    }
    if (timezone !== undefined) {
      const tz = String(timezone || '').trim();
      if (!isValidTimezone(tz)) {
        return res.status(400).json({ success: false, message: `Invalid timezone "${tz}".` });
      }
      user.preferences.timezone = tz;
    }

    await user.save();

    recordSecurityActivity({
      userId: user._id,
      tenantId: user.tenantId || null,
      eventType: 'ACCOUNT_UPDATED',
      summary: 'Updated personal account profile',
      req,
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Account profile updated.',
      account: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || '',
        role: user.role,
        profilePhoto: user.profilePhoto || '',
        preferences: buildNormalizedPreferences(user.preferences || {}),
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/admin/account/photo
 */
const uploadProfilePhoto = async (req, res, next) => {
  try {
    if (!req.file?.buffer) {
      return res.status(400).json({ success: false, message: 'Please select a valid image file.' });
    }
    const processed = await sharp(req.file.buffer)
      .rotate()
      .resize(256, 256, { fit: 'cover' })
      .webp({ quality: 86 })
      .toBuffer();

    const userDir = path.join(AVATAR_ROOT, String(req.user._id));
    fs.mkdirSync(userDir, { recursive: true });
    const filename = `avatar-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.webp`;
    const targetPath = path.join(userDir, filename);

    const tenantId = req.user.tenantId || null;
    const tenantStorageService = require('../services/tenantStorageService');
    const reservedBytes = processed.length;
    if (tenantId) {
      await tenantStorageService.reserveTenantStorageBytes(tenantId, reservedBytes);
    }
    try {
      fs.writeFileSync(targetPath, processed);
    } catch (writeErr) {
      if (tenantId) {
        await tenantStorageService.releaseTenantStorageBytes(tenantId, reservedBytes).catch(() => {});
      }
      throw writeErr;
    }

    const publicUrl = `/api/auth/user-avatar/${req.user._id}/${filename}`;
    try {
      await User.updateOne({ _id: req.user._id }, { $set: { profilePhoto: publicUrl } });
    } catch (dbErr) {
      try { fs.unlinkSync(targetPath); } catch { /* ignore */ }
      if (tenantId) {
        await tenantStorageService.releaseTenantStorageBytes(tenantId, reservedBytes).catch(() => {});
      }
      throw dbErr;
    }

    res.status(200).json({
      success: true,
      message: 'Profile photograph updated.',
      profilePhoto: publicUrl,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/auth/user-avatar/:userId/:filename
 */
const serveUserAvatar = async (req, res, next) => {
  try {
    const cleanUserId = String(req.params.userId || '').trim();
    const cleanFile = path.basename(String(req.params.filename || ''));
    if (!/^[a-f0-9]{24}$/i.test(cleanUserId) || !/^avatar-[a-z0-9-]+\.webp$/i.test(cleanFile)) {
      return res.status(400).json({ success: false, message: 'Invalid avatar path.' });
    }
    const fullPath = path.resolve(AVATAR_ROOT, cleanUserId, cleanFile);
    if (!fullPath.startsWith(path.resolve(AVATAR_ROOT, cleanUserId)) || !fs.existsSync(fullPath)) {
      return res.status(404).json({ success: false, message: 'Avatar not found.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type('image/webp');
    return res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/admin/security/overview
 */
const getSecurityOverview = async (req, res, next) => {
  try {
    const now = new Date();
    const [user, sessions, activity] = await Promise.all([
      User.findById(req.user._id).select('mfa.enabled mfa.enrolledAt').lean(),
      UserSession.find({
        userId: req.user._id,
        revokedAt: null,
        expiresAt: { $gt: now },
      })
        .sort({ lastActiveAt: -1 })
        .limit(20)
        .lean(),
      SecurityActivity.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
    ]);

    const mappedSessions = sessions.map((s) => ({
      id: s._id,
      sessionKey: s.jti,
      deviceLabel: s.deviceLabel,
      browser: s.browser,
      os: s.os,
      ipAddress: s.ipAddress || '—',
      lastActiveAt: s.lastActiveAt,
      createdAt: s.createdAt,
      isCurrent: Boolean(req.authJti && s.jti === req.authJti),
    }));

    res.status(200).json({
      success: true,
      mfaEnabled: Boolean(user?.mfa?.enabled),
      mfaEnrolledAt: user?.mfa?.enrolledAt || null,
      sessions: mappedSessions,
      activity: activity.map((a) => ({
        id: a._id,
        eventType: a.eventType,
        summary: a.summary,
        deviceLabel: a.deviceLabel || '',
        ipAddress: a.ipAddress || '',
        createdAt: a.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/admin/security/sessions/:sessionKey
 */
const revokeUserSession = async (req, res, next) => {
  try {
    const { sessionKey } = req.params;
    const session = await UserSession.findOne({
      userId: req.user._id,
      jti: sessionKey,
      revokedAt: null,
    });
    if (!session) {
      return res.status(404).json({ success: false, message: 'Active session not found.' });
    }
    if (req.authJti && session.jti === req.authJti) {
      return res.status(400).json({
        success: false,
        message: 'Use Logout to end your current session.',
      });
    }

    await RevokedToken.updateOne(
      { jti: session.jti },
      {
        $setOnInsert: {
          jti: session.jti,
          userId: req.user._id,
          reason: 'ADMIN_SESSION_REVOKED',
          expiresAt: session.expiresAt || new Date(Date.now() + 7 * 24 * 3600 * 1000),
        },
      },
      { upsert: true }
    );

    session.revokedAt = new Date();
    session.revokeReason = 'USER_REVOKED';
    await session.save();

    recordSecurityActivity({
      userId: req.user._id,
      tenantId: req.user.tenantId || null,
      eventType: 'SESSION_REVOKED',
      summary: `Signed out session (${session.deviceLabel})`,
      req,
    }).catch(() => {});

    res.status(200).json({ success: true, message: 'Session signed out.' });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/admin/security/sessions/revoke-others
 */
const revokeOtherSessions = async (req, res, next) => {
  try {
    const query = {
      userId: req.user._id,
      revokedAt: null,
      ...(req.authJti ? { jti: { $ne: req.authJti } } : {}),
    };
    const others = await UserSession.find(query).lean();

    if (others.length > 0) {
      await Promise.all(
        others.map((s) =>
          RevokedToken.updateOne(
            { jti: s.jti },
            {
              $setOnInsert: {
                jti: s.jti,
                userId: req.user._id,
                reason: 'REVOKE_OTHER_SESSIONS',
                expiresAt: s.expiresAt || new Date(Date.now() + 7 * 24 * 3600 * 1000),
              },
            },
            { upsert: true }
          )
        )
      );

      await UserSession.updateMany(query, {
        $set: { revokedAt: new Date(), revokeReason: 'USER_REVOKED_OTHERS' },
      });
    }

    recordSecurityActivity({
      userId: req.user._id,
      tenantId: req.user.tenantId || null,
      eventType: 'OTHER_SESSIONS_REVOKED',
      summary: `Signed out of ${others.length} other session(s)`,
      req,
    }).catch(() => {});

    res.status(200).json({
      success: true,
      revokedCount: others.length,
      message: others.length > 0 ? `Signed out of ${others.length} other session(s).` : 'No other active sessions found.',
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/admin/staff-access
 */
const getStaffAccessOverview = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const STAFF_ROLES = [
      'GYM_OWNER',
      'ADMIN',
      'GYM_ADMIN',
      'BRANCH_MANAGER',
      'RECEPTIONIST',
      'ACCOUNTANT',
      'TRAINER',
      'EMPLOYEE',
    ];

    const [users, customRoles, branches] = await Promise.all([
      User.find({
        tenantId,
        role: { $in: STAFF_ROLES },
        isDeleted: { $ne: true },
      })
        .select('name email phone role status branchId customRoleId permissions mfa.enabled createdAt')
        .populate('branchId', 'name city code')
        .populate('customRoleId', 'name permissions isActive')
        .sort({ createdAt: -1 })
        .lean(),
      CustomRole.find({ tenantId, isActive: true }).select('name description permissions isActive').sort({ name: 1 }).lean(),
      Branch.find({ tenantId }).select('name city code isActive').sort({ name: 1 }).lean(),
    ]);

    res.status(200).json({
      success: true,
      users: users.map((u) => ({
        id: u._id,
        name: u.name,
        email: u.email,
        phone: u.phone || '',
        role: u.role,
        status: u.status,
        branch: u.branchId || null,
        customRole: u.customRoleId || null,
        mfaEnabled: Boolean(u.mfa?.enabled),
        createdAt: u.createdAt,
      })),
      customRoles,
      branches,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/admin/staff-access/:userId/status
 */
const updateStaffAccessStatus = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const { userId } = req.params;
    const { status } = req.body || {};

    if (!['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status. Allowed: ACTIVE, INACTIVE, SUSPENDED.' });
    }
    if (String(userId) === String(req.user._id)) {
      return res.status(400).json({ success: false, message: 'You cannot deactivate or suspend your own account.' });
    }

    const target = await User.findById(userId);
    if (!target || target.isDeleted) {
      return res.status(404).json({ success: false, message: 'Staff account not found.' });
    }
    assertSameTenant(tenantId, target.tenantId, 'Staff account');

    if (target.role === 'GYM_OWNER' && req.user.role !== 'GYM_OWNER') {
      return res.status(403).json({ success: false, message: 'Only the Gym Owner can modify the owner account.' });
    }

    const ADMIN_SEAT_ROLES = ['ADMIN', 'GYM_OWNER', 'GYM_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'];
    const prevStatus = target.status;
    const isReactivatingAdminSeat =
      status === 'ACTIVE' &&
      !['ACTIVE', 'PENDING_ACTIVATION', 'PENDING'].includes(prevStatus) &&
      ADMIN_SEAT_ROLES.includes(target.role);

    let adminReservationId = null;
    if (isReactivatingAdminSeat && tenantId) {
      const entitlementService = require('../services/saasUsageEntitlementService');
      const admRes = await entitlementService.assertWithinPlanLimit(tenantId, 'admins', { increment: true });
      adminReservationId = admRes?.reservationId || null;
    }

    target.status = status;
    if (status !== 'ACTIVE') {
      target.tokenVersion = (target.tokenVersion || 0) + 1;
    }
    try {
      await target.save();
      if (adminReservationId && tenantId) {
        const entitlementService = require('../services/saasUsageEntitlementService');
        await entitlementService.commitReservation(adminReservationId, tenantId, 'reactivateAdmin');
      }
    } catch (saveErr) {
      if (adminReservationId && tenantId) {
        const entitlementService = require('../services/saasUsageEntitlementService');
        await entitlementService.releaseReservedSlot(tenantId, 'admins', 1, { reservationId: adminReservationId }).catch(() => {});
      }
      throw saveErr;
    }
    if (status !== 'ACTIVE' && ADMIN_SEAT_ROLES.includes(target.role) && tenantId) {
      const entitlementService = require('../services/saasUsageEntitlementService');
      await entitlementService.reconcileTenantUsage(tenantId).catch(() => {});
    }
    try {
      const { invalidateAuthUserCache } = require('../middleware/authMiddleware');
      if (typeof invalidateAuthUserCache === 'function') invalidateAuthUserCache(target._id);
      const { publishInvalidation } = require('../services/platformConfigCache');
      await publishInvalidation({
        type: 'USER_AUTH',
        userId: String(target._id),
        minTokenVersion: Number(target.tokenVersion) || 0,
      });
    } catch (_) {}

    try {
      const { recordAuditEvent } = require('../services/employeeAuditService');
      await recordAuditEvent({
        tenantId,
        actor: req.user,
        branchId: target.branchId || null,
        module: 'EMPLOYEES',
        action: 'EMPLOYEE_STATUS_CHANGED',
        targetEntity: 'User',
        targetId: String(target._id),
        entityName: target.name || target.email,
        changedFields: ['status'],
        previousState: { status: prevStatus },
        newState: { status: target.status },
        reason: `Staff access status changed to ${status}`,
        severity: 'SENSITIVE',
        ipAddress: req.ip || '',
        userAgent: req.headers['user-agent'] || '',
      });
    } catch (_) {
      // non-blocking audit write
    }

    res.status(200).json({
      success: true,
      message: `Account status updated to ${status}.`,
      user: { id: target._id, status: target.status },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/admin/staff-access/:userId/role
 */
const updateStaffAccessRole = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const { userId } = req.params;
    const { role, branchId, customRoleId } = req.body || {};

    const ASSIGNABLE_ROLES = ['GYM_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT', 'TRAINER', 'EMPLOYEE'];
    if (String(userId) === String(req.user._id)) {
      return res.status(400).json({ success: false, message: 'You cannot modify your own role or permissions.' });
    }

    const target = await User.findById(userId);
    if (!target || target.isDeleted) {
      return res.status(404).json({ success: false, message: 'Staff account not found.' });
    }
    assertSameTenant(tenantId, target.tenantId, 'Staff account');

    if (target.role === 'GYM_OWNER') {
      return res.status(403).json({ success: false, message: 'Gym Owner role cannot be reassigned here.' });
    }

    const prevRoleState = {
      role: target.role,
      branchId: target.branchId ? String(target.branchId) : null,
      customRoleId: target.customRoleId ? String(target.customRoleId) : null,
    };

    if (role !== undefined) {
      if (!ASSIGNABLE_ROLES.includes(role)) {
        return res.status(400).json({ success: false, message: 'Invalid or restricted staff role.' });
      }
      target.role = role;
    }

    if (branchId !== undefined) {
      if (branchId) {
        const branch = await Branch.findOne({ _id: branchId, tenantId }).select('_id').lean();
        if (!branch) {
          return res.status(400).json({ success: false, message: 'Selected branch does not belong to this gym.' });
        }
        target.branchId = branch._id;
      } else {
        target.branchId = null;
      }
    }

    if (customRoleId !== undefined) {
      if (customRoleId) {
        const cr = await CustomRole.findOne({ _id: customRoleId, tenantId, isActive: true }).select('_id').lean();
        if (!cr) {
          return res.status(400).json({ success: false, message: 'Selected custom role was not found.' });
        }
        target.customRoleId = cr._id;
      } else {
        target.customRoleId = null;
      }
    }

    const ADMIN_SEAT_ROLES = ['ADMIN', 'GYM_OWNER', 'GYM_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'];
    const prevIsAdminSeat = ADMIN_SEAT_ROLES.includes(prevRoleState.role);
    const nextIsAdminSeat = ADMIN_SEAT_ROLES.includes(target.role);
    const targetIsCountedStatus = ['ACTIVE', 'PENDING_ACTIVATION', 'PENDING'].includes(target.status);

    let promoteReservationId = null;
    if (!prevIsAdminSeat && nextIsAdminSeat && targetIsCountedStatus && tenantId) {
      const entitlementService = require('../services/saasUsageEntitlementService');
      const promoRes = await entitlementService.assertWithinPlanLimit(tenantId, 'admins', { increment: true });
      promoteReservationId = promoRes?.reservationId || null;
    }

    // Immediately invalidate existing JWTs across all instances (L1 + Redis minTokenVersion + Pub/Sub)
    target.tokenVersion = (target.tokenVersion || 0) + 1;
    try {
      await target.save();
      if (promoteReservationId && tenantId) {
        const entitlementService = require('../services/saasUsageEntitlementService');
        await entitlementService.commitReservation(promoteReservationId, tenantId, 'promoteAdmin');
      }
    } catch (saveErr) {
      if (promoteReservationId && tenantId) {
        const entitlementService = require('../services/saasUsageEntitlementService');
        await entitlementService.releaseReservedSlot(tenantId, 'admins', 1, { reservationId: promoteReservationId }).catch(() => {});
      }
      throw saveErr;
    }
    if (prevIsAdminSeat && !nextIsAdminSeat && tenantId) {
      const entitlementService = require('../services/saasUsageEntitlementService');
      await entitlementService.reconcileTenantUsage(tenantId).catch(() => {});
    }
    try {
      const { invalidateAuthUserCache } = require('../middleware/authMiddleware');
      if (typeof invalidateAuthUserCache === 'function') invalidateAuthUserCache(target._id);
      const { publishInvalidation } = require('../services/platformConfigCache');
      await publishInvalidation({
        type: 'USER_AUTH',
        userId: String(target._id),
        minTokenVersion: Number(target.tokenVersion) || 0,
      });
    } catch (_) {}

    try {
      const { recordAuditEvent } = require('../services/employeeAuditService');
      await recordAuditEvent({
        tenantId,
        actor: req.user,
        branchId: target.branchId || null,
        module: 'EMPLOYEES',
        action: 'EMPLOYEE_ROLE_CHANGED',
        targetEntity: 'User',
        targetId: String(target._id),
        entityName: target.name || target.email,
        changedFields: ['role', 'branchId', 'customRoleId'],
        previousState: prevRoleState,
        newState: {
          role: target.role,
          branchId: target.branchId ? String(target.branchId) : null,
          customRoleId: target.customRoleId ? String(target.customRoleId) : null,
        },
        reason: 'Staff role or branch access updated',
        severity: 'CRITICAL',
        ipAddress: req.ip || '',
        userAgent: req.headers['user-agent'] || '',
      });
    } catch (_) {
      // non-blocking audit write
    }

    res.status(200).json({
      success: true,
      message: 'Staff role and branch access updated.',
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/admin/data-export/:type
 */
const exportTenantData = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const type = String(req.params.type || '').toLowerCase();
    const branchScope = req.user.branchId ? { branchId: req.user.branchId } : {};
    const dateStamp = new Date().toISOString().slice(0, 10);

    let csv = '';
    if (type === 'members') {
      const members = await ClientProfile.find({ tenantId, isDeleted: { $ne: true }, ...branchScope })
        .select('clientId name phone email gender status joiningDate biometricPin branchId')
        .populate('branchId', 'name')
        .sort({ createdAt: -1 })
        .limit(10000)
        .lean();
      csv = toCsv(
        ['Member ID', 'Name', 'Phone', 'Email', 'Gender', 'Status', 'Branch', 'Biometric PIN', 'Joining Date'],
        members.map((m) => [
          m.clientId || '',
          m.name || '',
          m.phone || '',
          m.email || '',
          m.gender || '',
          m.status || '',
          m.branchId?.name || '',
          m.biometricPin || '',
          m.joiningDate ? new Date(m.joiningDate).toISOString().slice(0, 10) : '',
        ])
      );
    } else if (type === 'employees') {
      const employees = await Employee.find({ tenantId, isDeleted: { $ne: true }, ...branchScope })
        .select('employeeId fullName phone email department designation role status biometricPin joiningDate branchId')
        .populate('branchId', 'name')
        .sort({ createdAt: -1 })
        .limit(10000)
        .lean();
      csv = toCsv(
        ['Employee ID', 'Name', 'Phone', 'Email', 'Department', 'Designation', 'Role', 'Status', 'Branch', 'Biometric PIN', 'Joining Date'],
        employees.map((e) => [
          e.employeeId || '',
          e.fullName || '',
          e.phone || '',
          e.email || '',
          e.department || '',
          e.designation || '',
          e.role || '',
          e.status || '',
          e.branchId?.name || '',
          e.biometricPin || '',
          e.joiningDate ? new Date(e.joiningDate).toISOString().slice(0, 10) : '',
        ])
      );
    } else if (type === 'memberships') {
      const memberships = await Membership.find({ tenantId, ...branchScope })
        .select('planName status startDate expiryDate paidAmount finalAmount amount branchId clientProfileId')
        .populate('clientProfileId', 'clientId name phone')
        .populate('branchId', 'name')
        .sort({ createdAt: -1 })
        .limit(10000)
        .lean();
      csv = toCsv(
        ['Member ID', 'Member Name', 'Plan', 'Status', 'Branch', 'Start Date', 'End Date', 'Amount Paid', 'Total Amount'],
        memberships.map((ms) => [
          ms.clientProfileId?.clientId || '',
          ms.clientProfileId?.name || '',
          ms.planName || '',
          ms.status || '',
          ms.branchId?.name || '',
          ms.startDate ? new Date(ms.startDate).toISOString().slice(0, 10) : '',
          ms.expiryDate ? new Date(ms.expiryDate).toISOString().slice(0, 10) : '',
          ms.paidAmount ?? 0,
          ms.finalAmount ?? ms.amount ?? 0,
        ])
      );
    } else if (type === 'attendance') {
      const records = await Attendance.find({ tenantId, ...branchScope })
        .select('subjectType status checkInTime checkOutTime source branchId clientProfileId employeeId')
        .populate('clientProfileId', 'clientId name')
        .populate('employeeId', 'employeeId fullName')
        .populate('branchId', 'name')
        .sort({ checkInTime: -1 })
        .limit(10000)
        .lean();
      csv = toCsv(
        ['Type', 'ID', 'Name', 'Branch', 'Check-in', 'Check-out', 'Source', 'Status'],
        records.map((r) => [
          r.subjectType || 'CLIENT',
          r.employeeId?.employeeId || r.clientProfileId?.clientId || '',
          r.employeeId?.fullName || r.clientProfileId?.name || '',
          r.branchId?.name || '',
          r.checkInTime ? new Date(r.checkInTime).toISOString() : '',
          r.checkOutTime ? new Date(r.checkOutTime).toISOString() : '',
          r.source || '',
          r.status || '',
        ])
      );
    } else if (type === 'payments') {
      const payments = await Payment.find({ tenantId, ...branchScope })
        .select('receiptNumber amount paymentMethod status paidAt branchId clientProfileId')
        .populate('clientProfileId', 'clientId name')
        .populate('branchId', 'name')
        .sort({ paidAt: -1 })
        .limit(10000)
        .lean();
      csv = toCsv(
        ['Receipt No', 'Member ID', 'Member Name', 'Branch', 'Amount', 'Method', 'Status', 'Paid At'],
        payments.map((p) => [
          p.receiptNumber || '',
          p.clientProfileId?.clientId || '',
          p.clientProfileId?.name || '',
          p.branchId?.name || '',
          p.amount ?? 0,
          p.paymentMethod || '',
          p.status || '',
          p.paidAt ? new Date(p.paidAt).toISOString() : '',
        ])
      );
    } else {
      return res.status(400).json({
        success: false,
        message: 'Invalid export type. Allowed: members, employees, memberships, attendance, payments.',
      });
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gymos-${type}-${dateStamp}.csv"`);
    return res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  handleAvatarUpload,
  getMyAccount,
  updateMyAccount,
  uploadProfilePhoto,
  serveUserAvatar,
  getSecurityOverview,
  revokeUserSession,
  revokeOtherSessions,
  getStaffAccessOverview,
  updateStaffAccessStatus,
  updateStaffAccessRole,
  exportTenantData,
};
