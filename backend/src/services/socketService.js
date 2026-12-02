const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

let io = null;

const initSocketServer = (httpServer, corsOptions = {}) => {
  if (io) return io;

  io = new Server(httpServer, {
    cors: corsOptions,
    pingTimeout: 30000,
    pingInterval: 25000,
  });

  // Authenticate every socket connection; only active ADMIN users are permitted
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

      const decoded = jwt.verify(rawToken, secret);
      const user = await User.findById(decoded.id).select('-password').lean();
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

      if (user.role !== 'ADMIN') {
        return next(new Error('Forbidden: Admin access required'));
      }

      socket.user = {
        id: String(user._id),
        role: user.role,
        tenantId: user.tenantId ? String(user.tenantId) : null,
        branchId: user.branchId ? String(user.branchId) : null,
        name: user.name,
      };
      next();
    } catch (err) {
      next(new Error('Unauthorized: Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const { tenantId, branchId } = socket.user;
    if (tenantId) {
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

const getIO = () => io;

const closeSocketServer = async () => {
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

module.exports = {
  initSocketServer,
  getIO,
  closeSocketServer,
  emitEmployeeAttendanceNotification,
  emitClientAttendanceNotification,
  emitAttendanceUpdated,
};
