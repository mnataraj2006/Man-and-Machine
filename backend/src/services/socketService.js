const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const RevokedToken = require('../models/RevokedToken');
const redisManager = require('../config/redis');

let io = null;
let adapterStatus = 'IN_MEMORY';
let adapterInitialized = false;
let adapterReadyPromise = null;
const ALLOWED_SOCKET_ROLES = ['GYM_OWNER', 'GYM_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST'];
const MAX_TOTAL_CONNECTIONS = Math.max(100, parseInt(process.env.SOCKET_MAX_TOTAL_CONNECTIONS, 10) || 5000);
const MAX_TENANT_CONNECTIONS = Math.max(20, parseInt(process.env.SOCKET_MAX_CONNECTIONS_PER_TENANT, 10) || 500);
const tenantConnectionCounts = new Map();

const initSocketServer = (httpServer, corsOptions = {}) => {
  if (io) return io;

  io = new Server(httpServer, {
    cors: corsOptions,
    pingTimeout: 30000,
    pingInterval: 25000,
    perMessageDeflate: false,
    maxHttpBufferSize: 512 * 1024,
    connectTimeout: 10000,
  });

  // Attach Redis pub/sub adapter asynchronously when enabled (guarded against duplicates)
  const redisCfg = redisManager.getConfig();
  if (redisCfg.socketAdapterEnabled && redisCfg.url && !adapterInitialized) {
    adapterInitialized = true;
    adapterStatus = 'CONNECTING_REDIS';
    adapterReadyPromise = redisManager
      .getPubSubClients()
      .then((clients) => {
        if (clients && io) {
          io.adapter(createAdapter(clients.pubClient, clients.subClient));
          adapterStatus = 'REDIS_ADAPTER';
        } else {
          adapterStatus = 'IN_MEMORY_FALLBACK';
        }
        return adapterStatus;
      })
      .catch(() => {
        adapterStatus = 'IN_MEMORY_FALLBACK';
        return adapterStatus;
      });
  } else if (!adapterInitialized) {
    adapterStatus = 'IN_MEMORY';
    adapterReadyPromise = Promise.resolve(adapterStatus);
  }

  // Authenticate every socket connection; enforce token revocation, active user, active tenant, and authorized role
  io.use(async (socket, next) => {
    try {
      const rawToken =
        socket.handshake?.auth?.token ||
        socket.handshake?.headers?.authorization?.replace(/^Bearer\s+/i, '') ||
        '';

      if (!rawToken) {
        return next(new Error('Unauthorized: Authentication token required'));
      }

      const secret = process.env.JWT_SECRET;
      if (!secret) {
        return next(new Error('Server authentication configuration missing'));
      }

      const decoded = jwt.verify(rawToken, secret, { algorithms: ['HS256'] });
      const [revoked, user] = await Promise.all([
        decoded.jti ? RevokedToken.exists({ jti: decoded.jti }) : Promise.resolve(false),
        User.findById(decoded.id)
          .select('name role status tenantId branchId tokenVersion')
          .populate('tenantId', 'status')
          .lean(),
      ]);
      if (revoked) return next(new Error('Unauthorized: Token has been revoked'));
      if (!user) {
        return next(new Error('Unauthorized: User not found'));
      }

      const decodedVer = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
      const userVer = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
      if (decodedVer !== userVer) {
        return next(new Error('Unauthorized: Session expired'));
      }

      if (user.status !== 'ACTIVE') {
        return next(new Error('Unauthorized: Account is not active'));
      }

      if (!ALLOWED_SOCKET_ROLES.includes(user.role)) {
        return next(new Error('Forbidden: Authorized gym administration role required'));
      }

      const tenantIdVal = user.tenantId?._id || user.tenantId || null;
      if (!tenantIdVal) {
        return next(new Error('Forbidden: Gym tenant ownership is not configured'));
      }
      const tenantStatus = user.tenantId?.status;
      if (!tenantStatus || tenantStatus !== 'ACTIVE') {
        return next(new Error('Forbidden: Tenant is not active'));
      }

      if (io && io.engine && io.engine.clientsCount >= MAX_TOTAL_CONNECTIONS) {
        return next(new Error('Service Unavailable: Socket connection capacity reached'));
      }

      const tenantKey = tenantIdVal ? String(tenantIdVal) : 'GLOBAL';
      if ((tenantConnectionCounts.get(tenantKey) || 0) >= MAX_TENANT_CONNECTIONS) {
        return next(new Error('Too Many Connections: Tenant WebSocket limit reached'));
      }

      socket.user = {
        id: String(user._id),
        role: user.role,
        tenantId: tenantIdVal ? String(tenantIdVal) : null,
        branchId: user.branchId ? String(user.branchId) : null,
        name: user.name,
      };
      next();
    } catch (err) {
      next(new Error('Unauthorized: Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const { id, tenantId, branchId } = socket.user;
    const tenantKey = tenantId || 'GLOBAL';
    tenantConnectionCounts.set(tenantKey, (tenantConnectionCounts.get(tenantKey) || 0) + 1);
    socket.once('disconnect', () => {
      const cur = tenantConnectionCounts.get(tenantKey) || 0;
      if (cur <= 1) tenantConnectionCounts.delete(tenantKey);
      else tenantConnectionCounts.set(tenantKey, cur - 1);
    });
    socket.join(`user:${id}`);
    if (tenantId) {
      socket.join(`tenant:${tenantId}`);
      if (branchId) {
        socket.join(`admin:tenant:${tenantId}:branch:${branchId}`);
      } else {
        socket.join(`admin:tenant:${tenantId}:all`);
      }
    } else if (branchId) {
      socket.join(`admin:branch:${branchId}`);
    } else {
      socket.join('admin:all');
    }

    socket.emit('socket:ready', {
      connected: true,
      tenantId,
      scope: branchId ? `branch:${branchId}` : 'all',
    });
  });

  return io;
};

const disconnectUserSockets = (userId) => {
  if (!io || !userId) return;
  io.in(`user:${String(userId)}`).disconnectSockets(true);
};

const disconnectTenantSockets = (tenantId) => {
  if (!io || !tenantId) return;
  io.in(`tenant:${String(tenantId)}`).disconnectSockets(true);
};

const getIO = () => io;
const getAdapterStatus = () => adapterStatus;

const waitForAdapterReady = async (timeoutMs = 3500) => {
  if (!adapterReadyPromise) return adapterStatus;
  let timer;
  try {
    return await Promise.race([
      adapterReadyPromise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(adapterStatus), timeoutMs);
        if (timer.unref) timer.unref();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const closeSocketServer = async () => {
  tenantConnectionCounts.clear();
  adapterInitialized = false;
  adapterReadyPromise = null;
  adapterStatus = 'IN_MEMORY';
  if (io) {
    await io.close();
    io = null;
  }
};

const emitToAuthorizedBranchRooms = (eventName, payload) => {
  if (!io || !payload) return false;
  const rooms = [];
  if (payload.tenantId) {
    const tId = String(payload.tenantId);
    rooms.push(`admin:tenant:${tId}:all`);
    if (payload.branchId) {
      rooms.push(`admin:tenant:${tId}:branch:${String(payload.branchId)}`);
    }
  } else {
    rooms.push('admin:all');
    if (payload.branchId) {
      rooms.push(`admin:branch:${String(payload.branchId)}`);
    }
  }
  io.to(rooms).emit(eventName, payload);
  return true;
};

/**
 * Broadcast an employee attendance notification only to authorized global admins
 * and admins assigned to that employee's branch.
 */
const emitEmployeeAttendanceNotification = (payload) =>
  emitToAuthorizedBranchRooms('attendance:employee', payload);

/**
 * Broadcast a client biometric attendance / facility access notification only to
 * authorized global admins and admins assigned to that branch.
 */
const emitClientAttendanceNotification = (payload) =>
  emitToAuthorizedBranchRooms('attendance:client', payload);

/**
 * Broadcast any persisted attendance/access record (client, employee, unmapped, or manual)
 * so Attendance & Facility Access dashboards update immediately without refresh.
 */
const emitAttendanceUpdated = (payload) =>
  emitToAuthorizedBranchRooms('attendance:updated', payload);

/**
 * Broadcast targeted dashboard invalidation/update events to authorized branch rooms.
 */
const emitDashboardUpdated = (payload) =>
  emitToAuthorizedBranchRooms('dashboard:updated', payload);

module.exports = {
  initSocketServer,
  getIO,
  getAdapterStatus,
  waitForAdapterReady,
  closeSocketServer,
  disconnectUserSockets,
  disconnectTenantSockets,
  emitEmployeeAttendanceNotification,
  emitClientAttendanceNotification,
  emitAttendanceUpdated,
  emitDashboardUpdated,
};
