const mongoose = require('mongoose');

const schedulerHeartbeatSchema = new mongoose.Schema(
  {
    schedulerKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    mode: {
      type: String,
      enum: ['bullmq', 'legacy', 'unknown'],
      default: 'unknown',
    },
    instanceId: {
      type: String,
      default: '',
      trim: true,
    },
    pid: {
      type: Number,
      default: null,
    },
    expectedIntervalMs: {
      type: Number,
      default: 60000,
    },
    staleThresholdMs: {
      type: Number,
      default: 180000,
    },
    lastHeartbeatAt: {
      type: Date,
      default: null,
    },
    lastExecutionAt: {
      type: Date,
      default: null,
    },
    lastSuccessAt: {
      type: Date,
      default: null,
    },
    lastFailureAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: '',
    },
    lastDurationMs: {
      type: Number,
      default: null,
    },
    runCount: {
      type: Number,
      default: 0,
    },
    failureCount: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

const SchedulerHeartbeat = mongoose.model('SchedulerHeartbeat', schedulerHeartbeatSchema);

module.exports = SchedulerHeartbeat;
