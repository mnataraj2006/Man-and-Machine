const mongoose = require('mongoose');

const dunningPolicySchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'GLOBAL_DEFAULT' },
    reminderDaysAfterFailure: { type: [Number], default: [1, 3, 7] },
    gracePeriodReminderDaysBeforeExpiry: { type: [Number], default: [3, 1] },
    maxFollowUpAttempts: { type: Number, default: 4, min: 1, max: 12 },
    channels: { type: [String], enum: ['EMAIL', 'WHATSAPP'], default: ['EMAIL'] },
    escalateAfterAttempts: { type: Number, default: 3, min: 1, max: 12 },
    autoSuspendAfterGraceDays: { type: Boolean, default: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('DunningPolicy', dunningPolicySchema);
