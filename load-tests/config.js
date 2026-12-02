module.exports = {
  concurrencySteps: [1, 5, 10, 25, 50, 100, 250, 500],
  spikePhases: [
    { name: 'normal_pre', concurrency: 20, durationMs: 3000 },
    { name: 'spike_200', concurrency: 200, durationMs: 4000 },
    { name: 'spike_500', concurrency: 500, durationMs: 4000 },
    { name: 'recovery_20', concurrency: 20, durationMs: 3000 },
  ],
  tenantScalingSteps: [10, 25, 50, 100, 250, 500],
  biometricBursts: [
    { name: 'burst_100', count: 100, concurrency: 25 },
    { name: 'burst_500', count: 500, concurrency: 50 },
  ],
  soakDurationMs: Number(process.env.SOAK_DURATION_MS || 20000),
  thresholds: {
    goodP95Ms: 500,
    warningP95Ms: 1000,
    criticalP95Ms: 2000,
  },
};
