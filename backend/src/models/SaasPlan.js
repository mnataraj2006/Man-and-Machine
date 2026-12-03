const mongoose = require('mongoose');

const saasPlanSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Plan name is required'],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    pricing: {
      monthly: { type: Number, required: true, min: 0 },
      quarterly: { type: Number, required: true, min: 0 },
      annual: { type: Number, required: true, min: 0 },
      currency: { type: String, default: 'INR', uppercase: true, trim: true },
    },
    trialDays: {
      type: Number,
      default: 14,
      min: 0,
      max: 365,
    },
    limits: {
      maxBranches: { type: Number, default: 1, min: -1 }, // -1 = unlimited
      maxActiveMembers: { type: Number, default: 200, min: -1 },
      maxEmployees: { type: Number, default: 10, min: -1 },
      maxBiometricDevices: { type: Number, default: 2, min: -1 },
      maxStorageMb: { type: Number, default: 1024, min: -1 },
    },
    enabledFeatures: {
      type: [String],
      default: [],
    },
    disabledFeatures: {
      type: [String],
      default: [],
    },
    isPublic: {
      type: Boolean,
      default: true,
      index: true,
    },
    isCustom: {
      type: Boolean,
      default: false,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED', 'INACTIVE'],
      default: 'DRAFT',
      index: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

const SaasPlan = mongoose.model('SaasPlan', saasPlanSchema);

module.exports = SaasPlan;
