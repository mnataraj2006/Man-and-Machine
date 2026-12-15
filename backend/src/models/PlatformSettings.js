const mongoose = require('mongoose');

const platformSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'PLATFORM_SETTINGS',
      unique: true,
    },
    businessName: { type: String, default: 'Man & Machine Fitness SaaS', trim: true },
    supportEmail: { type: String, default: '', trim: true, lowercase: true },
    supportPhone: { type: String, default: '', trim: true },
    supportConfig: {
      phoneEnabled: { type: Boolean, default: false },
      whatsappEnabled: { type: Boolean, default: false },
      whatsappNumber: { type: String, default: '', trim: true },
      emailEnabled: { type: Boolean, default: false },
      businessDays: { type: String, default: 'Monday – Saturday', trim: true },
      openingHour: { type: String, default: '09:00', trim: true },
      closingHour: { type: String, default: '19:00', trim: true },
      timezone: { type: String, default: 'Asia/Kolkata', trim: true },
      availabilityMessage: { type: String, default: '', trim: true },
    },
    defaultCurrency: { type: String, default: 'INR', uppercase: true, trim: true },
    supportedCurrencies: { type: [String], default: ['INR', 'USD'] },
    general: {
      description: {
        type: String,
        default: 'Multi-tenant gym management, billing, and biometric attendance SaaS platform.',
        trim: true,
      },
      websiteUrl: { type: String, default: 'https://manandmachine.in', trim: true },
      defaultTimezone: { type: String, default: 'Asia/Kolkata', trim: true },
      defaultLocale: { type: String, default: 'en-IN', trim: true },
      defaultDateFormat: { type: String, default: 'DD/MM/YYYY', trim: true },
      defaultTimeFormat: { type: String, default: '12h', enum: ['12h', '24h'] },
    },
    maintenanceMode: {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: 'Scheduled maintenance in progress.' },
      scheduledStart: { type: Date, default: null },
      scheduledEnd: { type: Date, default: null },
      allowPlatformAdmins: { type: Boolean, default: true },
      affectedPortals: {
        type: [String],
        default: ['TENANT_ADMIN', 'MEMBER', 'TRAINER', 'PUBLIC_SIGNUP'],
      },
      reason: { type: String, default: '', trim: true },
      updatedAt: { type: Date, default: null },
      updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
    platformBranding: {
      primaryColor: { type: String, default: '#EB3E2E', trim: true },
      accentColor: { type: String, default: '#F97316', trim: true },
      logoUrl: { type: String, default: '', trim: true },
      faviconUrl: { type: String, default: '', trim: true },
      loginSubtitle: { type: String, default: 'Gym Operations & Biometric Control', trim: true },
      emailHeaderName: { type: String, default: 'Man & Machine SaaS', trim: true },
    },
    securityPolicy: {
      minPasswordLength: { type: Number, default: 8, min: 8, max: 64 },
      requireUppercase: { type: Boolean, default: true },
      requireNumber: { type: Boolean, default: true },
      requireSpecialChar: { type: Boolean, default: false },
      maxLoginAttempts: { type: Number, default: 5, min: 3, max: 20 },
      lockoutDurationMinutes: { type: Number, default: 15, min: 5, max: 1440 },
      requirePlatformMfa: { type: Boolean, default: false },
      sessionExpirationMinutes: { type: Number, default: 1440, min: 60, max: 10080 },
      sessionInactivityMinutes: { type: Number, default: 0, min: 0, max: 1440 },
      allowSupportAccess: { type: Boolean, default: true },
      maxSupportSessionMinutes: { type: Number, default: 60, min: 15, max: 120 },
    },
    notificationDefaults: {
      inAppEnabled: { type: Boolean, default: true },
      emailEnabled: { type: Boolean, default: true },
      whatsappEnabled: { type: Boolean, default: false },
      senderDisplayName: { type: String, default: 'Man & Machine', trim: true },
      senderEmail: { type: String, default: '', trim: true, lowercase: true },
      retryAttempts: { type: Number, default: 3, min: 1, max: 10 },
      defaultChannels: { type: [String], default: ['IN_APP'] },
    },
    platformDefaults: {
      defaultTrialDays: { type: Number, default: 14, min: 0, max: 90 },
      defaultGracePeriodDays: { type: Number, default: 7, min: 0, max: 30 },
      defaultTimezone: { type: String, default: 'Asia/Kolkata', trim: true },
      defaultLocale: { type: String, default: 'en-IN', trim: true },
      defaultBranchCurrency: { type: String, default: 'INR', uppercase: true, trim: true },
      allowPublicGymSignup: { type: Boolean, default: true },
    },
    retentionPolicy: {
      auditLogRetentionDays: { type: Number, default: 365, min: 30, max: 3650 },
      securityActivityRetentionDays: { type: Number, default: 90, min: 30, max: 365 },
      notificationHistoryRetentionDays: { type: Number, default: 90, min: 7, max: 365 },
      archivedAnnouncementRetentionDays: { type: Number, default: 180, min: 30, max: 1825 },
      expiredSupportSessionRetentionDays: { type: Number, default: 90, min: 30, max: 365 },
      backupRetentionDays: { type: Number, default: 30, min: 7, max: 365 },
      retentionExecution: {
        enabled: { type: Boolean, default: false },
        isRunning: { type: Boolean, default: false },
        lastDryRunAt: { type: Date, default: null },
        lastRunAt: { type: Date, default: null },
        lastSummary: { type: mongoose.Schema.Types.Mixed, default: null },
      },
    },
    featureFlags: {
      type: mongoose.Schema.Types.Mixed,
      default: { publicGymRegistration: true, freeTrialsEnabled: true },
    },
    sandboxTesting: {
      reusableAccessCode: {
        enabled: { type: Boolean, default: false },
        codeHash: { type: String, default: '' },
        codePrefix: { type: String, default: '' },
        updatedAt: { type: Date, default: null },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      },
    },
    configVersion: { type: Number, default: 1 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

platformSettingsSchema.statics.getSettings = async function () {
  return this.findOneAndUpdate(
    { key: 'PLATFORM_SETTINGS' },
    { $setOnInsert: { key: 'PLATFORM_SETTINGS' } },
    { upsert: true, returnDocument: 'after' }
  );
};

const PlatformSettings = mongoose.model('PlatformSettings', platformSettingsSchema);

module.exports = PlatformSettings;
