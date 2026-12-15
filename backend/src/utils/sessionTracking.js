const jwt = require('jsonwebtoken');
const UserSession = require('../models/UserSession');
const SecurityActivity = require('../models/SecurityActivity');

function parseUserAgent(ua = '') {
  const str = String(ua || '');
  let browser = 'Unknown browser';
  if (/Edg\//i.test(str)) browser = 'Microsoft Edge';
  else if (/OPR\/|Opera/i.test(str)) browser = 'Opera';
  else if (/Chrome\//i.test(str)) browser = 'Google Chrome';
  else if (/Firefox\//i.test(str)) browser = 'Mozilla Firefox';
  else if (/Safari\//i.test(str) && !/Chrome/i.test(str)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/Windows NT/i.test(str)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(str)) os = 'macOS';
  else if (/Android/i.test(str)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(str)) os = 'iOS';
  else if (/Linux/i.test(str)) os = 'Linux';

  const deviceLabel = `${browser} on ${os}`;
  return { browser, os, deviceLabel };
}

function getClientIp(req) {
  if (!req) return '';
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || '';
}

async function recordLoginSession({ user, token, req }) {
  if (!user?._id || !token) return null;
  try {
    const decoded = jwt.decode(token);
    if (!decoded?.jti) return null;
    const { browser, os, deviceLabel } = parseUserAgent(req?.headers?.['user-agent']);
    const ipAddress = getClientIp(req);
    const expiresAt = decoded.exp
      ? new Date(decoded.exp * 1000)
      : new Date(Date.now() + 7 * 24 * 3600 * 1000);

    await UserSession.updateOne(
      { jti: decoded.jti },
      {
        $set: {
          userId: user._id,
          tenantId: user.tenantId?._id || user.tenantId || null,
          jti: decoded.jti,
          deviceLabel,
          browser,
          os,
          ipAddress,
          lastActiveAt: new Date(),
          expiresAt,
          revokedAt: null,
        },
      },
      { upsert: true }
    );

    await recordSecurityActivity({
      userId: user._id,
      tenantId: user.tenantId?._id || user.tenantId || null,
      eventType: 'LOGIN_SUCCESS',
      summary: `Signed in via ${deviceLabel}`,
      req,
    });

    return decoded.jti;
  } catch {
    return null;
  }
}

async function recordSecurityActivity({ userId, tenantId = null, eventType, severity = 'INFO', category = 'AUTH', summary, req = null }) {
  if (!userId || !eventType || !summary) return;
  try {
    const { deviceLabel } = parseUserAgent(req?.headers?.['user-agent']);
    await SecurityActivity.create({
      userId,
      tenantId,
      eventType,
      severity,
      category,
      summary: String(summary).slice(0, 240),
      ipAddress: getClientIp(req),
      deviceLabel,
    });
  } catch {
    // Non-blocking audit log
  }
}

module.exports = {
  parseUserAgent,
  getClientIp,
  recordLoginSession,
  recordSecurityActivity,
};
