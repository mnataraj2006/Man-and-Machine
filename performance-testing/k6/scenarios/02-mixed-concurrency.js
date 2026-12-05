import { sleep } from 'k6';
import { getEnvConfig } from '../config/env.js';
import { buildSessionPool } from '../helpers/auth.js';
import { runMixedIteration, getWorkloadThinkTimeSec } from '../helpers/workloads.js';
import { SLA_THRESHOLDS } from '../thresholds/sla.js';

const cfg = getEnvConfig();
const manifest = JSON.parse(open(cfg.manifestPath));

export const options = {
  stages: [
    { duration: '5s', target: cfg.vus },
    { duration: cfg.duration, target: cfg.vus },
    { duration: '5s', target: 0 },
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
