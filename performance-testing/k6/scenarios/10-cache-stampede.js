import http from 'k6/http';
import { getEnvConfig } from '../config/env.js';
import { buildSessionPool } from '../helpers/auth.js';
import { dashCachedMs, recordResult } from '../helpers/metrics.js';

const cfg = getEnvConfig();
const manifest = JSON.parse(open(cfg.manifestPath));

export const options = {
  vus: cfg.vus,
  iterations: cfg.vus * 3,
  summaryTrendStats: ['min', 'avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  return buildSessionPool(cfg.baseUrl, manifest);
}

export default function (sessions) {
  const admin = sessions.adminSessions[0];
  const headers = { Authorization: `Bearer ${admin.token}` };
  const res = http.get(`${cfg.baseUrl}/api/admin/dashboard`, { headers, tags: { op: 'stampede_dashboard' } });
  recordResult(dashCachedMs, res, res.status === 200);
}
