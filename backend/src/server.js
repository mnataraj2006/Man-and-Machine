const express = require('express');
const http = require('http');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
if (process.env.NODE_ENV !== 'test') require('dotenv').config({ path: path.join(__dirname, '../.env') });

const connectDB = require('./config/db');
const { validateEnvironment, getReleaseMetadata } = require('./config/envValidator');
const { monitoringMiddleware } = require('./services/monitoringService');
const { maintenanceMiddleware } = require('./middleware/maintenanceMiddleware');
const { getMaintenanceState, initMaintenancePubSub } = require('./services/maintenanceService');
const seedAdmin = require('./scripts/seedAdmin');
const bootstrapPlatformOwner = require('./scripts/bootstrapPlatformOwner');
const { initSocketServer, waitForAdapterReady } = require('./services/socketService');
const { startSmsScheduler, stopSmsScheduler } = require('./services/smsSchedulerService');
const { startBiometricRetryScheduler, stopBiometricRetryScheduler } = require('./services/biometricDeviceSyncService');
const { startMembershipExpiryScheduler, stopMembershipExpiryScheduler } = require('./services/membershipEligibilityService');
const { startSaasRenewalScheduler, stopSaasRenewalScheduler } = require('./services/saasRenewalSchedulerService');
const { startPlatformMonitoringScheduler, stopPlatformMonitoringScheduler } = require('./services/platformMonitoringSchedulerService');
const { startOutboxWorker, stopOutboxWorker } = require('./services/outboxService');
const authRoutes = require('./routes/authRoutes');
const branchRoutes = require('./routes/branchRoutes');
const clientRoutes = require('./routes/clientRoutes');
const adminRoutes = require('./routes/adminRoutes');
const trainerRoutes = require('./routes/trainerRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const whatsappRoutes = require('./routes/whatsappRoutes');
const webhookRoutes = require('./routes/webhookRoutes');
const reportRoutes = require('./routes/reportRoutes');
const biometricRoutes = require('./routes/biometricRoutes');
const bridgeRoutes = require('./routes/bridgeRoutes');
const admsRoutes = require('./routes/admsRoutes');
const saasBillingRoutes = require('./routes/saasBillingRoutes');
const platformRoutes = require('./routes/platformRoutes');
const platformPhase2Routes = require('./routes/platformPhase2Routes');
const platformPhase3Routes = require('./routes/platformPhase3Routes');
const platformPhase4Routes = require('./routes/platformPhase4Routes');
const supportRoutes = require('./routes/supportRoutes');
const migrationRoutes = require('./routes/migrationRoutes');
const dashboardCache = require('./utils/dashboardCache');

const app = express();
const PORT = process.env.PORT || 5000;

// SEC-001: Explicit trusted proxy configuration for req.ip resolution
const rawTrustProxy = process.env.TRUST_PROXY;
if (rawTrustProxy !== undefined && rawTrustProxy !== '') {
  app.set('trust proxy', rawTrustProxy === 'true' ? 1 : rawTrustProxy === 'false' ? false : Number(rawTrustProxy) || rawTrustProxy);
} else {
  app.set('trust proxy', process.env.NODE_ENV === 'production' ? 1 : false);
}

// Allowed Origins for CORS
const clientUrls = (process.env.CLIENT_URL || '')
  .split(',')
  .map((url) => url.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const allowedOrigins = [
  ...clientUrls,
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
];

const corsOptions = {
  origin: (origin, callback) => {
    // Allow non-browser requests or matching origins
    if (!origin) return callback(null, true);
    const normalizedOrigin = origin.replace(/\/+$/, '');

    let isVercel = false;
    if (process.env.ALLOW_VERCEL_PREVIEWS === 'true') {
      try {
        isVercel = /\.vercel\.app$/.test(new URL(origin).hostname);
      } catch (e) {
        // ignore invalid URL format
      }
    }

    if (
      allowedOrigins.includes(normalizedOrigin) ||
      process.env.NODE_ENV !== 'production' ||
      isVercel
    ) {
      return callback(null, true);
    }
    return callback(new Error(`Blocked by CORS policy: origin ${origin} is not allowed`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'x-step-up-token', 'x-session-id'],
};

// Security headers & request latency monitoring
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(monitoringMiddleware);

// Middlewares
app.use(cors(corsOptions));
app.use(
  compression({
    threshold: 1024,
    filter: (req, res) => {
      if (req.headers['x-no-compression']) return false;
      const url = req.originalUrl || '';
      // Do not compress auth endpoints (BREACH mitigation) or raw ADMS device responses
      if (url.startsWith('/api/auth') || url.startsWith('/iclock')) return false;
      const contentType = String(res.getHeader('Content-Type') || '').toLowerCase();
      if (
        contentType.includes('application/pdf') ||
        contentType.includes('application/zip') ||
        contentType.includes('application/gzip') ||
        contentType.startsWith('image/') ||
        contentType.startsWith('video/') ||
        contentType.startsWith('audio/')
      ) {
        return false;
      }
      return compression.filter(req, res);
    },
  })
);
// Preserve the exact bytes used to validate signed WhatsApp, communication & SaaS billing webhook callbacks.
// Skip global JSON/urlencoded parsing for /iclock so ADMS routes always receive raw text/plain payloads untouched.
const jsonParser = express.json({ limit: '1mb', verify: (req, res, buffer) => { if (req.originalUrl.startsWith('/api/whatsapp/webhook') || req.originalUrl.startsWith('/api/webhooks/communications') || req.originalUrl.startsWith('/api/billing/webhook')) req.rawBody = Buffer.from(buffer); } });
const urlencodedParser = express.urlencoded({ extended: true, limit: '1mb' });
app.use((req, res, next) => (req.originalUrl && req.originalUrl.startsWith('/iclock') ? next() : jsonParser(req, res, next)));
app.use((req, res, next) => (req.originalUrl && req.originalUrl.startsWith('/iclock') ? next() : urlencodedParser(req, res, next)));

// Strip MongoDB $-operators & prototype pollution keys from parsed JSON/query inputs
const sanitizeUnsafeObject = (val) => {
  if (Array.isArray(val)) return val.map(sanitizeUnsafeObject);
  if (!val || typeof val !== 'object' || val instanceof Date || Buffer.isBuffer(val)) return val;
  for (const key of Object.keys(val)) {
    if (key.startsWith('$') || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      delete val[key];
    } else if (key.includes('.') && !reqAllowsDots(key)) {
      // keep dotted keys only if harmless? Better leave harmless dots alone, focus on $-operators & proto
      val[key] = sanitizeUnsafeObject(val[key]);
    } else {
      val[key] = sanitizeUnsafeObject(val[key]);
    }
  }
  return val;
};
const reqAllowsDots = () => true;
app.use((req, _res, next) => {
  if (req.originalUrl && req.originalUrl.startsWith('/iclock')) return next();
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.body && typeof req.body === 'object') {
      sanitizeUnsafeObject(req.body);
    }
    if (req.query && typeof req.query === 'object') {
      for (const k of Object.keys(req.query)) {
        sanitizeUnsafeObject(req.query[k]);
      }
    }
  } catch {
    // ignore read-only getter queries
  }
  next();
});

// Serve ONLY intentionally public uploaded media assets (tenant branding & public trainer showcase photos).
// Private employee photos, avatars, exports, backups, and migrations are blocked from unauthenticated static serving.
const PUBLIC_UPLOAD_PREFIXES = ['/tenants/', '/trainers/'];
app.use('/uploads', (req, res, next) => {
  const reqPath = String(req.path || '');
  if (reqPath.includes('..') || !PUBLIC_UPLOAD_PREFIXES.some((p) => reqPath.startsWith(p))) {
    return res.status(403).json({
      success: false,
      code: 'PRIVATE_FILE_ACCESS_DENIED',
      message: 'Forbidden: direct unauthenticated access to this upload path is not permitted.',
    });
  }
  return next();
});
app.use(
  '/uploads',
  express.static(path.join(__dirname, '../uploads'), {
    maxAge: '30d',
    etag: true,
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=2592000');
    },
  })
);

// Health Check Endpoints
app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Man & Machine API is running',
    release: getReleaseMetadata(),
  });
});

app.get('/api/health/ready', async (req, res) => {
  const mongoose = require('mongoose');
  const redisManager = require('./config/redis');
  const queueRegistry = require('./jobs/queueRegistry');
  const { getQueueRedisHealth } = require('./jobs/queueRedis');
  const distributedCache = require('./services/distributedCacheService');
  const { getAdapterStatus } = require('./services/socketService');
  const dbReady = mongoose.connection.readyState === 1;
  const redisHealth = await redisManager.getHealthSummary();
  const [queueHealth, queueRedisHealth] = await Promise.all([
    typeof queueRegistry.getHealthSummary === 'function'
      ? Promise.resolve(queueRegistry.getHealthSummary()).catch(() => null)
      : Promise.resolve(null),
    getQueueRedisHealth().catch(() => null),
  ]);
  const cacheStats = distributedCache.getStats();
  const { getRegistryStats } = require('./services/cacheRegistry');
  const degraded =
    (redisHealth.enabled && redisHealth.status !== redisManager.STATES.READY) ||
    (queueHealth?.enabled && !queueHealth.healthy);
  res.status(dbReady ? 200 : 503).json({
    success: dbReady,
    degraded: Boolean(degraded),
    database: dbReady ? 'CONNECTED' : 'DISCONNECTED',
    redis: {
      status: redisHealth.status,
      enabled: redisHealth.enabled,
      flags: redisHealth.flags,
      lastLatencyMs: redisHealth.lastLatencyMs,
      socketAdapter: getAdapterStatus(),
      cache: {
        hitRatePct: cacheStats.hitRatePct,
        hits: cacheStats.hits,
        misses: cacheStats.misses,
        localHits: cacheStats.localHits,
        redisHits: cacheStats.redisHits,
        swrHits: cacheStats.swrHits,
        invalidations: cacheStats.invalidations,
        errors: cacheStats.errors,
        oversizedSkipped: cacheStats.evictedOrOversized,
        localSize: cacheStats.localSize,
        domains: getRegistryStats(),
      },
    },
    ...(queueHealth ? { bullmq: queueHealth } : {}),
    ...(queueRedisHealth
      ? {
          queueRedis: {
            enabled: queueRedisHealth.enabled,
            status: queueRedisHealth.status,
            sharedInstance: Boolean(queueRedisHealth.sharedInstance),
            evictionSafe:
              queueRedisHealth.evictionSafe !== undefined ? queueRedisHealth.evictionSafe : null,
          },
        }
      : {}),
    release: getReleaseMetadata(),
  });
});

app.get('/api/maintenance/status', async (req, res) => {
  try {
    const state = await getMaintenanceState();
    res.status(200).json({
      success: true,
      maintenance: {
        active: state.active,
        status: state.status,
        message: state.active || state.status === 'SCHEDULED' ? state.message : '',
        scheduledStart: state.scheduledStart,
        scheduledEnd: state.scheduledEnd,
        retryAfterSeconds: state.retryAfterSeconds,
      },
    });
  } catch {
    res.status(200).json({
      success: true,
      maintenance: { active: false, status: 'INACTIVE', message: '', scheduledStart: null, scheduledEnd: null, retryAfterSeconds: null },
    });
  }
});

// Enforce centralized Platform Maintenance Mode before business APIs (exempts health, platform, webhooks, ADMS, bridges)
app.use(maintenanceMiddleware);

// Available Membership Plans public / branch endpoint
app.get('/api/membership-plans/available', async (req, res, next) => {
  try {
    const { branchId, tenantId: requestedTenantId } = req.query;
    const MembershipPlan = require('./models/MembershipPlan');
    const Branch = require('./models/Branch');

    if (!branchId || !require('mongoose').Types.ObjectId.isValid(branchId)) {
      return res.status(400).json({ success: false, code: 'BRANCH_SELECTION_REQUIRED', message: 'Select a gym branch to view membership plans.' });
    }
    const branch = await Branch.findOne({ _id: branchId, isActive: true }).select('_id tenantId name city code').lean();
    if (!branch || !branch.tenantId) {
      return res.status(404).json({ success: false, code: 'BRANCH_NOT_AVAILABLE', message: 'Selected branch is unavailable.' });
    }
    const Tenant = require('./models/Tenant');
    const tenant = await Tenant.findOne({ _id: branch.tenantId, status: 'ACTIVE', 'memberRegistrationSettings.isPubliclyListed': { $ne: false } }).select('_id').lean();
    if (!tenant) return res.status(404).json({ success: false, code: 'GYM_NOT_AVAILABLE', message: 'Selected gym is unavailable.' });
    if (requestedTenantId && String(requestedTenantId) !== String(branch.tenantId)) {
      return res.status(404).json({ success: false, code: 'BRANCH_NOT_AVAILABLE', message: 'Selected branch is unavailable.' });
    }
    const entitlementService = require('./services/saasUsageEntitlementService');
    const entitlements = await entitlementService.getTenantEntitlements(tenant._id);
    if (!entitlements.isEntitled || !entitlements.features.includes('MEMBERSHIP_MANAGEMENT')) {
      return res.status(404).json({ success: false, code: 'GYM_NOT_AVAILABLE', message: 'Selected gym is unavailable.' });
    }

    const plans = await MembershipPlan.find({ tenantId: branch.tenantId, isActive: true })
      .sort({ displayOrder: 1, durationDays: 1, createdAt: 1 })
      .populate('branchPricing.branchId', 'name city code');

    const availablePlans = [];
    for (const plan of plans) {
      const branchConfig = (plan.branchPricing || []).find(
        (bp) =>
          bp.branchId &&
          (bp.branchId._id?.toString() === branch._id.toString() ||
            bp.branchId.toString() === branch._id.toString())
      );

      if (branchConfig && branchConfig.isAvailable) {
        availablePlans.push({
          _id: plan._id,
          name: plan.name,
          code: plan.code,
          description: plan.description,
          planType: plan.planType,
          durationDays: plan.durationDays || 30,
          durationMonths: plan.durationMonths || 1,
          isFeatured: Boolean(plan.isFeatured || plan.isPopular),
          benefits: plan.benefits && plan.benefits.length > 0 ? plan.benefits : plan.features || [],
          basePrice: branchConfig.basePrice,
          joiningFee: branchConfig.joiningFee || 0,
          discountType: branchConfig.discountType || 'NONE',
          discountValue: branchConfig.discountValue || 0,
          finalPrice: branchConfig.finalPrice,
          branch: branchConfig.branchId,
        });
      }
    }

    res.status(200).json({
      success: true,
      count: availablePlans.length,
      branch: { _id: branch._id, name: branch.name, city: branch.city, code: branch.code },
      plans: availablePlans,
    });
  } catch (err) {
    next(err);
  }
});

// Public Trainers endpoint for homepage showcase
app.get('/api/public/trainers', async (req, res, next) => {
  try {
    const User = require('./models/User');
    const Branch = require('./models/Branch');
    const TrainerProfile = require('./models/TrainerProfile');
    const Tenant = require('./models/Tenant');
    const candidateTenants = await Tenant.find({ status: 'ACTIVE', 'memberRegistrationSettings.isPubliclyListed': { $ne: false } }).distinct('_id');
    const entitlementService = require('./services/saasUsageEntitlementService');
    const entitledTenants = await Promise.all(candidateTenants.map(async (tenantId) => {
      const entitlements = await entitlementService.getTenantEntitlements(tenantId);
      return entitlements.isEntitled && entitlements.features.includes('TRAINER_MANAGEMENT') ? tenantId : null;
    }));
    const eligibleTenants = entitledTenants.filter(Boolean);
    if (!eligibleTenants.length) return res.status(200).json({ success: true, count: 0, trainers: [] });
    const eligibleBranches = await Branch.find({ tenantId: { $in: eligibleTenants }, isActive: true }).distinct('_id');

    const trainerUsers = await User.find({ role: 'TRAINER', status: 'ACTIVE', tenantId: { $in: eligibleTenants }, branchId: { $in: eligibleBranches } })
      .select('name branchId')
      .populate('branchId', 'name city')
      .sort({ createdAt: 1 });

    const trainerIds = trainerUsers.map((u) => u._id);
    const profiles = await TrainerProfile.find({ userId: { $in: trainerIds }, isPubliclyVisible: true }).select('userId specialization experienceYears bio rating ratingCount acceptingClients profilePhoto profileImage');
    const profileMap = new Map();
    profiles.forEach((p) => profileMap.set(p.userId.toString(), p));

    const trainers = trainerUsers.filter((u) => profileMap.has(u._id.toString())).map((u) => {
      const prof = profileMap.get(u._id.toString());
      const photoUrl = prof?.profilePhoto?.url || prof?.profileImage || '';
      return {
        _id: u._id,
        name: u.name,
        branch: u.branchId,
        specialization: prof?.specialization || null,
        experienceYears: prof?.experienceYears ?? null,
        bio: prof?.bio || null,
        rating: prof?.rating ?? null,
        ratingCount: prof?.ratingCount ?? 0,
        acceptingClients: Boolean(prof?.acceptingClients),
        image: photoUrl,
        profileImage: photoUrl,
        profilePhoto: {
          url: photoUrl,
          uploadedAt: prof?.profilePhoto?.uploadedAt || null,
        },
      };
    });

    res.status(200).json({
      success: true,
      count: trainers.length,
      trainers,
    });
  } catch (err) {
    next(err);
  }
});

// Public Community Statistics endpoint
app.get('/api/public/stats', async (req, res, next) => {
  try {
    const User = require('./models/User');
    const Membership = require('./models/Membership');
    const WorkoutSession = require('./models/WorkoutSession');
    const Branch = require('./models/Branch');

    const [clientCount, activeMembershipsCount, workoutSessionsCount, branchesCount] =
      await Promise.all([
        User.countDocuments({ role: 'CLIENT', status: 'ACTIVE' }),
        Membership.countDocuments({ status: 'ACTIVE' }),
        WorkoutSession.countDocuments(),
        Branch.countDocuments({ isActive: true }),
      ]);

    const verifiedProductionScale = clientCount >= 50 || activeMembershipsCount >= 50;

    res.status(200).json({
      success: true,
      stats: {
        activeMembersCount: Math.max(clientCount, activeMembershipsCount),
        workoutSessionsCount,
        branchesCount,
        daysPerWeek: 7,
        verifiedProductionScale,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Domain-specific, tenant-scoped cache invalidation after successful mutations.
// Never triggers global cross-tenant invalidation when tenantId is absent.
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => {
      if (res.statusCode < 200 || res.statusCode >= 400) return;
      const p = String(req.originalUrl || '').split('?')[0];
      const { invalidateDomain, invalidateDomains } = require('./services/cacheRegistry');

      // Platform Owner mutations invalidate strictly the isolated PLATFORM namespace
      if (
        p.startsWith('/api/platform/tenants') ||
        p.startsWith('/api/platform/billing') ||
        p.startsWith('/api/platform/plans') ||
        p.startsWith('/api/platform/subscriptions') ||
        p.startsWith('/api/platform/onboarding')
      ) {
        invalidateDomains(['PLATFORM_OVERVIEW', 'PLATFORM_ANALYTICS']);
        return;
      }

      const tId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId || null;
      if (!tId) return; // Never wipe all tenants' caches on tenantless or public routes

      // Skip mutations that do not alter cached business summaries
      if (
        p.startsWith('/api/biometric/gymos-connect') ||
        p.startsWith('/api/biometric/bridges/pairing-codes') ||
        p.startsWith('/api/admin/dashboard/config') ||
        p.startsWith('/api/admin/settings/invoice-print') ||
        p.startsWith('/api/admin/settings/sms') ||
        p.startsWith('/api/admin/settings/whatsapp')
      ) {
        return;
      }

      if (p.startsWith('/api/admin/membership-plans')) {
        invalidateDomain('MEMBERSHIP_PLANS', tId);
        dashboardCache.invalidateAdminDashboards(tId);
      } else if (p.startsWith('/api/admin/branches') || p.startsWith('/api/branches')) {
        invalidateDomains(['BRANCHES', 'MEMBERSHIP_PLANS'], tId);
        dashboardCache.invalidateAdminDashboards(tId);
      } else if (p.startsWith('/api/admin/attendance') || p.startsWith('/api/biometric/')) {
        invalidateDomain('ATTENDANCE_SUMMARY', tId);
        dashboardCache.invalidateOnAttendance(tId);
      } else if (p.startsWith('/api/admin/memberships')) {
        invalidateDomains(['MEMBERSHIP_SUMMARY', 'MEMBER_STATS', 'FINANCE_SUMMARY'], tId);
        dashboardCache.invalidateAdminDashboards(tId);
        dashboardCache.invalidateClientDashboard(null, tId);
      } else if (p.startsWith('/api/admin/clients')) {
        invalidateDomains(['MEMBER_STATS', 'MEMBERSHIP_SUMMARY'], tId);
        dashboardCache.invalidateAdminDashboards(tId);
        dashboardCache.invalidateClientDashboard(null, tId);
      } else if (p.startsWith('/api/admin/payments') || p.startsWith('/api/admin/finance')) {
        invalidateDomains(['FINANCE_SUMMARY'], tId);
        dashboardCache.invalidateAdminDashboards(tId);
      } else if (p.startsWith('/api/admin/employees') || p.startsWith('/api/admin/trainers')) {
        invalidateDomains(['EMPLOYEE_STATS'], tId);
        dashboardCache.invalidateAdminDashboards(tId);
      } else if (
        p.startsWith('/api/migration') &&
        !p.includes('/preview') &&
        !p.includes('/validate') &&
        !p.includes('/analyze')
      ) {
        invalidateDomains(
          ['MEMBER_STATS', 'EMPLOYEE_STATS', 'MEMBERSHIP_SUMMARY', 'FINANCE_SUMMARY', 'ATTENDANCE_SUMMARY', 'BRANCHES'],
          tId
        );
        dashboardCache.invalidateAdminDashboards(tId);
      } else if (p.startsWith('/api/trainer')) {
        dashboardCache.invalidateTrainerDashboard(req.user?._id, tId);
      } else if (p.startsWith('/api/client')) {
        dashboardCache.invalidateClientDashboard(req.user?._id, tId);
        if (p.includes('attendance') || p.includes('check')) {
          invalidateDomain('ATTENDANCE_SUMMARY', tId);
          dashboardCache.invalidateAdminDashboards(tId);
        }
      }
    });
  }
  next();
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/client', clientRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/trainer', trainerRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/biometric', biometricRoutes);
app.use('/api/bridge', bridgeRoutes);
app.use('/api/billing', saasBillingRoutes);
app.use('/api/platform/phase2', platformPhase2Routes);
app.use('/api/platform/phase3', platformPhase3Routes);
app.use('/api/platform/phase4', platformPhase4Routes);
app.use('/api/platform', platformRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/migration', migrationRoutes);
// eSSL / ZKTeco ADMS push protocol endpoints
app.use('/iclock', admsRoutes);
// Public only for Meta's signed webhook verification/callback; all management routes are ADMIN-only.
app.use('/api/whatsapp', whatsappRoutes);
// Public signed provider delivery receipt webhooks (HMAC-SHA256 verified)
app.use('/api/webhooks/communications', webhookRoutes);

// Root route
app.get('/', (req, res) => {
  res.json({
    name: 'Man & Machine Fitness API',
    status: 'online',
    version: '1.1.0',
    endpoints: {
      health: 'GET /api/health',
      branches: 'GET /api/branches',
      auth: {
        register: 'POST /api/auth/register',
        signup: 'POST /api/auth/signup',
        login: 'POST /api/auth/login',
        logout: 'POST /api/auth/logout',
        me: 'GET /api/auth/me (Protected)',
      },
    },
  });
});

// 404 Route Handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Endpoint ${req.originalUrl} not found`,
  });
});

// Centralized Error Handler
app.use((err, req, res, next) => {
  let statusCode = err.statusCode || (res.statusCode === 200 ? 500 : res.statusCode);
  let message = err.message || 'Internal Server Error';

  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path || 'identifier'} format.`;
  } else if (err.name === 'ValidationError' && err.errors) {
    statusCode = 400;
    message = Object.values(err.errors)
      .map((e) => e.message)
      .join(', ');
  } else if (err.code === 11000) {
    statusCode = 409;
    const crypto = require('crypto');
    const diagnosticRef = err.diagnosticRef || `E11000-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const colMatch = String(err.message || '').match(/collection:\s*([^\s]+)/i);
    const idxMatch = String(err.message || '').match(/index:\s*([^\s]+)/i);
    const keys = err.keyPattern ? Object.keys(err.keyPattern).join(',') : '';
    console.error(
      `[API][E11000] path=${req.originalUrl} diagRef=${diagnosticRef} collection=${colMatch ? colMatch[1] : 'unknown'} index=${idxMatch ? idxMatch[1] : 'unknown'} keys=${keys}`
    );
    message = `Duplicate record violates a unique constraint. (Ref: ${diagnosticRef})`;
  } else if (
    statusCode >= 500 &&
    /strictpopulate|cannot populate path|mongooseerror|mongoservererror|bso[nm]/i.test(
      `${err.name || ''} ${err.message || ''}`
    )
  ) {
    const crypto = require('crypto');
    const diagnosticRef = err.diagnosticRef || `SRV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    console.error(`[API][${diagnosticRef}] path=${req.originalUrl} error=${err.name}: ${err.message}`);
    message = `An unexpected server error occurred while processing your request. (Ref: ${diagnosticRef})`;
    err.diagnosticRef = diagnosticRef;
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(err.diagnosticRef ? { diagnosticRef: err.diagnosticRef } : {}),
    ...(typeof err.code === 'string' ? { code: err.code } : {}),
    ...(process.env.NODE_ENV === 'development' ? { stack: err.stack } : {}),
  });
});

// Start server only after validating environment and initializing platform accounts.
const startServer = async () => {
  try {
    const envCheck = validateEnvironment(process.env);
    for (const w of envCheck.warnings) {
      console.warn(`⚠️ [ENV] ${w}`);
    }
    if (!envCheck.ok) {
      for (const e of envCheck.errors) {
        console.error(`❌ [ENV] ${e}`);
      }
      process.exit(1);
    }

    await connectDB();
    const { ensureRegistrationMultiTenantIndexes } = require('./services/registrationIndexService');
    await ensureRegistrationMultiTenantIndexes();
    const redisManager = require('./config/redis');
    redisManager.initRedis();
    initMaintenancePubSub();
    if (process.env.ENABLE_LEGACY_SEED_ADMIN === 'true') {
      await seedAdmin();
    }
    await bootstrapPlatformOwner();
    const httpServer = http.createServer(app);
    httpServer.requestTimeout = 30000;
    initSocketServer(httpServer, corsOptions);
    const adapterMode = await waitForAdapterReady(3500);
    console.log(`[Socket.IO] Adapter initialized: ${adapterMode}`);
    httpServer.listen(PORT, async () => {
      const queueRedis = require('./jobs/queueRedis');
      const qCfg = queueRedis.getQueueConfig();
      console.log(`Server running on port ${PORT} (${envCheck.environment}) role=${qCfg.processRole} bgMode=${qCfg.mode}`);

      if (qCfg.mode === 'bullmq' && qCfg.queueRedisEnabled) {
        try {
          if (qCfg.processRole === 'all' && qCfg.workersEnabled) {
            const { registerAllProcessors } = require('./jobs/processors/registerAllProcessors');
            const { startWorkers } = require('./jobs/queueRegistry');
            registerAllProcessors();
            startWorkers();
          }
          if (qCfg.schedulersEnabled && (qCfg.processRole === 'all' || qCfg.processRole === 'scheduler')) {
            const { registerDistributedSchedulers } = require('./jobs/schedulers/registerSchedulers');
            await registerDistributedSchedulers();
          }
        } catch (qErr) {
          console.error('[BullMQ] Startup initialization error:', qErr?.message || qErr);
        }
      } else if (qCfg.mode === 'legacy' && qCfg.processRole !== 'api') {
        startSmsScheduler();
        startBiometricRetryScheduler();
        startMembershipExpiryScheduler();
        startSaasRenewalScheduler();
        startOutboxWorker();
      }

      if (qCfg.processRole !== 'api') {
        const { startMigrationFallbackWorker } = require('./services/migrationJobRunnerService');
        startMigrationFallbackWorker();
        const { startBulkDeletionFallbackScheduler } = require('./services/bulkMemberDeletionJobService');
        startBulkDeletionFallbackScheduler();
        startPlatformMonitoringScheduler();
      }
    });

    const shutdown = (signal) => {
      console.log(`Received ${signal}. Starting graceful shutdown...`);
      stopSmsScheduler();
      stopBiometricRetryScheduler();
      stopMembershipExpiryScheduler();
      stopSaasRenewalScheduler();
      stopPlatformMonitoringScheduler();
      stopOutboxWorker();
      try {
        const { stopMigrationFallbackWorker } = require('./services/migrationJobRunnerService');
        stopMigrationFallbackWorker();
      } catch {}
      httpServer.close(async () => {
        try {
          const mongoose = require('mongoose');
          const redisManager = require('./config/redis');
          const passwordService = require('./services/passwordService');
          const { shutdownQueuesAndWorkers } = require('./jobs/queueRegistry');
          await shutdownQueuesAndWorkers();
          await passwordService.shutdown();
          await redisManager.closeAll();
          await mongoose.disconnect();
        } catch {
          // ignore
        }
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 10000).unref();
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('unhandledRejection', (reason) => {
      console.error('Unhandled Promise Rejection:', reason?.message || reason);
    });
    process.on('uncaughtException', (err) => {
      console.error('Uncaught Exception:', err?.message || err);
      shutdown('uncaughtException');
    });
    const admsPort = Number(process.env.ADMS_PORT);
    if (admsPort && admsPort !== Number(PORT)) {
      const admsHost = process.env.ADMS_HOST || '127.0.0.1';
      const admsApp = express();
      admsApp.use('/iclock', admsRoutes);
      admsApp.listen(admsPort, admsHost, () => {
        console.log(`ADMS Biometric Listener running on ${admsHost}:${admsPort}`);
      });
    }
  } catch (error) {
    console.error('Failed to start server due to database connection error');
    process.exit(1);
  }
};

app.startServer = startServer;

// Only run listener if this file is executed directly
if (require.main === module) {
  startServer();
}

module.exports = app;
