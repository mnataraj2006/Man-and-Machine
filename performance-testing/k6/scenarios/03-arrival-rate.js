import { getEnvConfig } from '../config/env.js';
import { buildSessionPool } from '../helpers/auth.js';
import { runMixedIteration } from '../helpers/workloads.js';

const cfg = getEnvConfig();
const manifest = JSON.parse(open(cfg.manifestPath));

export const options = {
  scenarios: {
    open_arrival: {
      executor: 'constant-arrival-rate',
      rate: cfg.rps,
      timeUnit: '1s',
      duration: cfg.duration,
      preAllocatedVUs: Math.min(400, Math.max(20, cfg.rps * 2)),
      maxVUs: Math.min(800, Math.max(50, cfg.rps * 4)),
    },
  },
  summaryTrendStats: ['min', 'avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  return buildSessionPool(cfg.baseUrl, manifest);
}

export default function (sessions) {
  runMixedIteration(cfg.baseUrl, cfg.admsSecret, sessions, manifest);
}
