const mongoose = require('mongoose');

const platformSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'PLATFORM_SETTINGS',
      unique: true,
    },
    businessName: { type: String, default: 'Man & Machine Fitness SaaS', trim: true },
    supportEmail: { type: String, default: 'support@manandmachine.in', trim: true, lowercase: true },
    supportPhone: { type: String, default: '', trim: true },
    defaultCurrency: { type: String, default: 'INR', uppercase: true, trim: true },
    supportedCurrencies: { type: [String], default: ['INR', 'USD'] },
    maintenanceMode: {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: 'Scheduled maintenance in progress.' },
    },
    platformBranding: {
      primaryColor: { type: String, default: '#EB3E2E' },
      logoUrl: { type: String, default: '' },
    },
    featureFlags: {
      type: mongoose.Schema.Types.Mixed,
      default: { publicGymRegistration: true, freeTrialsEnabled: true },
    },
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
