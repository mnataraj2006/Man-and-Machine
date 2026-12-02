const mongoose = require('mongoose');

const branchSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Branch name is required'],
      trim: true,
    },
    code: {
      type: String,
      trim: true,
      default: '',
    },
    city: {
      type: String,
      required: [true, 'Branch city is required'],
      trim: true,
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    email: {
      type: String,
      trim: true,
      default: '',
    },
    openingHours: {
      type: String,
      trim: true,
      default: 'Mon - Sat: 5:30 AM - 10:00 PM | Sun: 6:00 AM - 1:00 PM',
    },
    weeklyHolidays: {
      type: [String],
      default: [],
    },
    timezone: {
      type: String,
      trim: true,
      default: '',
    },
    operationalSettings: {
      allowWalkIns: { type: Boolean, default: true },
      requireBiometricCheckIn: { type: Boolean, default: false },
      notes: { type: String, trim: true, default: '' },
    },
    facilities: {
      type: [String],
      default: ['Fully Air-Conditioned Gym', 'Steam Bath', 'Clean Atmosphere', 'Bike Parking'],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

branchSchema.index({ tenantId: 1, city: 1 }, { unique: true });

const Branch = mongoose.model('Branch', branchSchema);

module.exports = Branch;
