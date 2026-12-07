const tenantPlugin = require('./plugins/tenantPlugin');
const mongoose = require('mongoose');

const biometricUserMappingSchema = new mongoose.Schema(
  {
    biometricUserId: {
      type: String,
      required: [true, 'Biometric user ID is required'],
      trim: true,
    },
    subjectType: {
      type: String,
      enum: ['CLIENT', 'EMPLOYEE', 'TRAINER'],
      default: 'CLIENT',
      index: true,
    },
    clientProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClientProfile',
      default: null,
      index: true,
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
      index: true,
    },
    trainerProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TrainerProfile',
      default: null,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    deviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricDevice',
      required: [true, 'Biometric device is required'],
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: [true, 'Branch is required'],
      index: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE',
      index: true,
    },
    mappingType: {
      type: String,
      enum: ['UNIFIED', 'LEGACY_MISMATCH', 'HARDWARE_EXCEPTION', 'MANUAL_OVERRIDE'],
      default: 'UNIFIED',
    },
  },
  {
    timestamps: true,
  }
);

biometricUserMappingSchema.index({ deviceId: 1, biometricUserId: 1 }, { unique: true });

biometricUserMappingSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const BiometricUserMapping = mongoose.model('BiometricUserMapping', biometricUserMappingSchema);

module.exports = BiometricUserMapping;
