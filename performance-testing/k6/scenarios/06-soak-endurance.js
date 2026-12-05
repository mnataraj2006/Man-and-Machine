import { sleep } from 'k6';
import { getEnvConfig } from '../config/env.js';
import { buildSessionPool } from '../helpers/auth.js';
import { runMixedIteration, getWorkloadThinkTimeSec } from '../helpers/workloads.js';
import { SLA_THRESHOLDS } from '../thresholds/sla.js';

const cfg = getEnvConfig();
const manifest = JSON.parse(open(cfg.manifestPath));
const soakDuration = __ENV.SOAK_DURATION || cfg.duration || '30m';

export const options = {
  stages: [
    { duration: '15s', target: cfg.vus },
    { duration: soakDuration, target: cfg.vus },
    { duration: '10s', target: 0 },
  ],
  thresholds: SLA_THRESHOLDS,
  summaryTrendStats: ['min', 'avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  return buildSessionPool(cfg.baseUrl, manifest);
}

export default function (sessions) {
  runMixedIteration(cfg.baseUrl, cfg.admsSecret, sessions, manifest);
  sleep(getWorkloadThinkTimeSec());
}
