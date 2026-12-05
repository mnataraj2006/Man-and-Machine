import { sleep } from 'k6';
import { getEnvConfig } from '../config/env.js';
import { buildSessionPool } from '../helpers/auth.js';
import { runMixedIteration } from '../helpers/workloads.js';

const cfg = getEnvConfig();
const manifest = JSON.parse(open(cfg.manifestPath));

export const options = {
  stages: [
    { duration: '10s', target: 50 },
    { duration: '15s', target: 150 },
    { duration: '15s', target: 300 },
    { duration: '15s', target: 500 },
    { duration: '15s', target: 750 },
    { duration: '10s', target: 25 },
  ],
  summaryTrendStats: ['min', 'avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  return buildSessionPool(cfg.baseUrl, manifest);
}

export default function (sessions) {
  runMixedIteration(cfg.baseUrl, cfg.admsSecret, sessions, manifest);
  sleep(0.02);
}
