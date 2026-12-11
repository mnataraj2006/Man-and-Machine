const User = require('../models/User');

const ALLOWED_THEMES = ['dark', 'light', 'system'];
const ALLOWED_DENSITIES = ['comfortable', 'compact'];
const ALLOWED_FONT_SIZES = ['small', 'default', 'large'];
const ALLOWED_LANGUAGES = ['en', 'ta'];

const DEFAULT_APPEARANCE = {
  density: 'comfortable',
  sidebarCollapsed: false,
  reducedMotion: false,
  fontSize: 'default',
};

const DEFAULT_NOTIFICATIONS = {
  desktopAttendance: true,
  memberCheckIn: true,
  employeeCheckInOut: true,
  membershipExpiry: true,
  paymentReminders: true,
  biometricOffline: true,
  syncFailure: true,
  subscriptionRenewal: true,
  platformAnnouncements: true,
  channels: {
    inApp: true,
    email: true,
    desktop: true,
  },
};

function isValidTimezone(tz) {
  if (!tz) return true; // empty string means inherit gym timezone
  try {
    Intl.DateTimeFormat(undefined, { timeZone: String(tz).trim() });
    return true;
  } catch {
    return false;
  }
}

function buildNormalizedPreferences(prefs = {}) {
  const theme = ALLOWED_THEMES.includes(prefs?.theme) ? prefs.theme : 'dark';
  const language = ALLOWED_LANGUAGES.includes(prefs?.language) ? prefs.language : 'en';
  const timezone = typeof prefs?.timezone === 'string' ? prefs.timezone.trim() : '';
  const appearance = {
    density: ALLOWED_DENSITIES.includes(prefs?.appearance?.density)
      ? prefs.appearance.density
      : DEFAULT_APPEARANCE.density,
    sidebarCollapsed: Boolean(prefs?.appearance?.sidebarCollapsed),
    reducedMotion: Boolean(prefs?.appearance?.reducedMotion),
    fontSize: ALLOWED_FONT_SIZES.includes(prefs?.appearance?.fontSize)
      ? prefs.appearance.fontSize
      : DEFAULT_APPEARANCE.fontSize,
  };
  const n = prefs?.notifications || {};
  const notifications = {
    desktopAttendance: n.desktopAttendance !== undefined ? Boolean(n.desktopAttendance) : DEFAULT_NOTIFICATIONS.desktopAttendance,
    memberCheckIn: n.memberCheckIn !== undefined ? Boolean(n.memberCheckIn) : DEFAULT_NOTIFICATIONS.memberCheckIn,
    employeeCheckInOut: n.employeeCheckInOut !== undefined ? Boolean(n.employeeCheckInOut) : DEFAULT_NOTIFICATIONS.employeeCheckInOut,
    membershipExpiry: n.membershipExpiry !== undefined ? Boolean(n.membershipExpiry) : DEFAULT_NOTIFICATIONS.membershipExpiry,
    paymentReminders: n.paymentReminders !== undefined ? Boolean(n.paymentReminders) : DEFAULT_NOTIFICATIONS.paymentReminders,
    biometricOffline: n.biometricOffline !== undefined ? Boolean(n.biometricOffline) : DEFAULT_NOTIFICATIONS.biometricOffline,
    syncFailure: n.syncFailure !== undefined ? Boolean(n.syncFailure) : DEFAULT_NOTIFICATIONS.syncFailure,
    subscriptionRenewal: n.subscriptionRenewal !== undefined ? Boolean(n.subscriptionRenewal) : DEFAULT_NOTIFICATIONS.subscriptionRenewal,
    platformAnnouncements: n.platformAnnouncements !== undefined ? Boolean(n.platformAnnouncements) : DEFAULT_NOTIFICATIONS.platformAnnouncements,
    channels: {
      inApp: n.channels?.inApp !== undefined ? Boolean(n.channels.inApp) : DEFAULT_NOTIFICATIONS.channels.inApp,
      email: n.channels?.email !== undefined ? Boolean(n.channels.email) : DEFAULT_NOTIFICATIONS.channels.email,
      desktop: n.channels?.desktop !== undefined ? Boolean(n.channels.desktop) : DEFAULT_NOTIFICATIONS.channels.desktop,
    },
  };

  return {
    theme,
    language,
    timezone,
    appearance,
    notifications,
  };
}

/**
 * GET /api/settings
 * Returns the authenticated user's persisted UI, appearance, and notification preferences.
 */
const getUserSettings = async (req, res, next) => {
  try {
    const preferences = buildNormalizedPreferences(req.user?.preferences || {});
    res.status(200).json({
      success: true,
      preferences,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/settings
 * Updates whitelisted user UI preferences (theme, appearance, notifications, language, timezone).
 */
const updateUserSettings = async (req, res, next) => {
  try {
    const incoming = req.body?.preferences && typeof req.body.preferences === 'object'
      ? req.body.preferences
      : req.body || {};

    const updates = {};

    if (incoming.theme !== undefined) {
      const theme = String(incoming.theme).trim().toLowerCase();
      if (!ALLOWED_THEMES.includes(theme)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid theme preference. Allowed values: dark, light, system.',
        });
      }
      updates['preferences.theme'] = theme;
    }

    if (incoming.language !== undefined) {
      const language = String(incoming.language).trim().toLowerCase();
      if (!ALLOWED_LANGUAGES.includes(language)) {
        return res.status(400).json({
          success: false,
          message: 'Unsupported language. Allowed values: en, ta.',
        });
      }
      updates['preferences.language'] = language;
    }

    if (incoming.timezone !== undefined) {
      const tz = String(incoming.timezone || '').trim();
      if (!isValidTimezone(tz)) {
        return res.status(400).json({
          success: false,
          message: `Invalid timezone "${tz}".`,
        });
      }
      updates['preferences.timezone'] = tz;
    }

    if (incoming.appearance && typeof incoming.appearance === 'object') {
      const app = incoming.appearance;
      if (app.density !== undefined) {
        if (!ALLOWED_DENSITIES.includes(app.density)) {
          return res.status(400).json({ success: false, message: 'Invalid density. Allowed: comfortable, compact.' });
        }
        updates['preferences.appearance.density'] = app.density;
      }
      if (app.sidebarCollapsed !== undefined) {
        updates['preferences.appearance.sidebarCollapsed'] = Boolean(app.sidebarCollapsed);
      }
      if (app.reducedMotion !== undefined) {
        updates['preferences.appearance.reducedMotion'] = Boolean(app.reducedMotion);
      }
      if (app.fontSize !== undefined) {
        if (!ALLOWED_FONT_SIZES.includes(app.fontSize)) {
          return res.status(400).json({ success: false, message: 'Invalid fontSize. Allowed: small, default, large.' });
        }
        updates['preferences.appearance.fontSize'] = app.fontSize;
      }
    }

    if (incoming.notifications && typeof incoming.notifications === 'object') {
      const n = incoming.notifications;
      const boolKeys = [
        'desktopAttendance',
        'memberCheckIn',
        'employeeCheckInOut',
        'membershipExpiry',
        'paymentReminders',
        'biometricOffline',
        'syncFailure',
        'subscriptionRenewal',
        'platformAnnouncements',
      ];
      for (const k of boolKeys) {
        if (n[k] !== undefined) {
          updates[`preferences.notifications.${k}`] = Boolean(n[k]);
        }
      }
      if (n.channels && typeof n.channels === 'object') {
        for (const ch of ['inApp', 'email', 'desktop']) {
          if (n.channels[ch] !== undefined) {
            updates[`preferences.notifications.channels.${ch}`] = Boolean(n.channels[ch]);
          }
        }
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid preference fields provided.',
      });
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      { new: true, runValidators: true }
    ).select('preferences');

    if (!updatedUser) {
      return res.status(404).json({
        success: false,
        message: 'User account not found.',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Preferences saved.',
      preferences: buildNormalizedPreferences(updatedUser.preferences || {}),
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getUserSettings,
  updateUserSettings,
  buildNormalizedPreferences,
};
