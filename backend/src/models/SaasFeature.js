const mongoose = require('mongoose');

const saasFeatureSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      immutable: true,
      index: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    configType: {
      type: String,
      enum: ['BOOLEAN', 'QUOTA', 'CONFIG'],
      default: 'BOOLEAN',
    },
    dependsOn: {
      type: [String],
      default: [],
    },
    conflictsWith: {
      type: [String],
      default: [],
    },
    supportedByCode: {
      type: Boolean,
      default: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    isSystemCore: {
      type: Boolean,
      default: false,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

const SaasFeature = mongoose.model('SaasFeature', saasFeatureSchema);

module.exports = SaasFeature;
