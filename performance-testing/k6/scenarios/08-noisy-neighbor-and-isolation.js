import http from 'k6/http';
import { sleep } from 'k6';
import { getEnvConfig } from '../config/env.js';
import { buildSessionPool } from '../helpers/auth.js';
import { readApiMs, reportMs, recordResult, tenantIsolationLeaks } from '../helpers/metrics.js';

const cfg = getEnvConfig();
const manifest = JSON.parse(open(cfg.manifestPath));

export const options = {
  scenarios: {
    noisy_neighbor: {
      executor: 'constant-vus',
      vus: 15,
      duration: cfg.duration,
      exec: 'noisyTenant',
    },
    victim_tenants: {
      executor: 'constant-vus',
      vus: 10,
      duration: cfg.duration,
      exec: 'victimTenant',
    },
  },
  summaryTrendStats: ['min', 'avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  return buildSessionPool(cfg.baseUrl, manifest);
}

export function noisyTenant(sessions) {
  const noisy = sessions.adminSessions[0];
  const headers = { Authorization: `Bearer ${noisy.token}` };
  const r1 = http.get(`${cfg.baseUrl}/api/admin/reports`, { headers, tags: { op: 'noisy_reports' } });
  recordResult(reportMs, r1, r1.status === 200);
  const r2 = http.get(`${cfg.baseUrl}/api/admin/clients?page=1&limit=50&search=Member`, { headers, tags: { op: 'noisy_search' } });
  recordResult(readApiMs, r2, r2.status === 200);
  sleep(0.05);
}

export function victimTenant(sessions) {
  const idx = 1 + (Math.floor(Math.random() * Math.max(1, sessions.adminSessions.length - 1)));
  const victim = sessions.adminSessions[idx] || sessions.adminSessions[0];
  const foreign = sessions.adminSessions[0];
  const headers = { Authorization: `Bearer ${victim.token}` };

  const r1 = http.get(`${cfg.baseUrl}/api/admin/dashboard`, { headers, tags: { op: 'victim_dashboard' } });
  const ok1 = r1.status === 200;
  if (ok1 && victim.tenantId !== foreign.tenantId && String(r1.body).includes(foreign.tenantId)) {
    tenantIsolationLeaks.add(1);
  }
  recordResult(readApiMs, r1, ok1);

  // Cross-tenant negative check: attempt to read foreign clientId
  if (victim.tenantId !== foreign.tenantId && foreign.sampleClientIds.length > 0) {
    const rNeg = http.get(`${cfg.baseUrl}/api/admin/clients/${foreign.sampleClientIds[0]}`, {
      headers,
      tags: { op: 'isolation_negative' },
    });
    if (rNeg.status === 200) {
      tenantIsolationLeaks.add(1);
    }
    recordResult(readApiMs, rNeg, true, { isNegativeSecurityCheck: true });
  }
  sleep(0.05);
}
