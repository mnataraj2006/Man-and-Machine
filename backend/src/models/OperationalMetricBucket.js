const mongoose = require('mongoose');

const operationalMetricBucketSchema = new mongoose.Schema(
  {
    bucketStart: { type: Date, required: true },
    instanceId: { type: String, required: true, trim: true, index: true },
    scope: { type: String, default: 'INSTANCE_LOCAL' },
    requestCount: { type: Number, default: 0 },
    error4xxCount: { type: Number, default: 0 },
    error5xxCount: { type: Number, default: 0 },
    p50Ms: { type: Number, default: 0 },
    p95Ms: { type: Number, default: 0 },
    p99Ms: { type: Number, default: 0 },
    rssMb: { type: Number, default: 0 },
    heapUsedMb: { type: Number, default: 0 },
    eventLoopLagMs: { type: Number, default: null },
    dbPingMs: { type: Number, default: null },
    redisPingMs: { type: Number, default: null },
    queueWaiting: { type: Number, default: 0 },
    queueFailed: { type: Number, default: 0 },
    outboxPending: { type: Number, default: 0 },
    outboxDeadLetter: { type: Number, default: 0 },
  },
  { timestamps: false }
);

operationalMetricBucketSchema.index({ bucketStart: 1 }, { expireAfterSeconds: 31 * 24 * 3600 });
operationalMetricBucketSchema.index({ instanceId: 1, bucketStart: -1 });

module.exports = mongoose.model('OperationalMetricBucket', operationalMetricBucketSchema);
