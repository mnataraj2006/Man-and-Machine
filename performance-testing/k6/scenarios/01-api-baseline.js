import http from 'k6/http';
import { getEnvConfig } from '../config/env.js';
import { buildSessionPool, loginUser } from '../helpers/auth.js';
import {
  dashCachedMs,
  readApiMs,
  authMs,
  writeApiMs,
  biometricMs,
  reportMs,
  recordResult,
} from '../helpers/metrics.js';

const cfg = getEnvConfig();
const manifest = JSON.parse(open(cfg.manifestPath));

export const options = {
  vus: 5,
  iterations: 50,
  summaryTrendStats: ['min', 'avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  return buildSessionPool(cfg.baseUrl, manifest);
}

export default function (sessions) {
  const admin = sessions.adminSessions[0];
  const cl = sessions.clientSessions[0];
  const tr = sessions.trainerSessions[0];
  const dev = sessions.devices[0];
  const ah = { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' };
  const ch = { Authorization: `Bearer ${cl.token}` };
  const th = { Authorization: `Bearer ${tr.token}` };
  const ph = { Authorization: `Bearer ${sessions.platformToken}` };

  // Auth
  const rAuthMe = http.get(`${cfg.baseUrl}/api/auth/me`, { headers: ah, tags: { op: 'auth_me' } });
  recordResult(authMs, rAuthMe, rAuthMe.status === 200);

  // Platform
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/platform/dashboard`, { headers: ph, tags: { op: 'platform_dashboard' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/platform/tenants`, { headers: ph, tags: { op: 'platform_tenants' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/billing/platform/plans`, { headers: ph, tags: { op: 'platform_plans' } }));

  // Admin Reads
  recordResult(dashCachedMs, http.get(`${cfg.baseUrl}/api/admin/dashboard`, { headers: ah, tags: { op: 'admin_dashboard' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/admin/clients?page=1&limit=20`, { headers: ah, tags: { op: 'admin_clients' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/admin/memberships?page=1&limit=20`, { headers: ah, tags: { op: 'admin_memberships' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/admin/finance/summary`, { headers: ah, tags: { op: 'finance_summary' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/admin/finance/invoices?page=1&limit=20`, { headers: ah, tags: { op: 'finance_invoices' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/admin/attendance`, { headers: ah, tags: { op: 'admin_attendance' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/admin/trainers`, { headers: ah, tags: { op: 'admin_trainers' } }));
  recordResult(reportMs, http.get(`${cfg.baseUrl}/api/admin/reports`, { headers: ah, tags: { op: 'admin_reports' } }));

  // Trainer & Client
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/trainer/dashboard`, { headers: th, tags: { op: 'trainer_dashboard' } }));
  recordResult(dashCachedMs, http.get(`${cfg.baseUrl}/api/client/dashboard`, { headers: ch, tags: { op: 'client_dashboard' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/client/membership`, { headers: ch, tags: { op: 'client_membership' } }));
  recordResult(readApiMs, http.get(`${cfg.baseUrl}/api/client/attendance`, { headers: ch, tags: { op: 'client_attendance' } }));

  // Biometric ADMS
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const rBio = http.post(
    `${cfg.baseUrl}/iclock/cdata?SN=${encodeURIComponent(dev.serialNumber)}&table=ATTLOG`,
    `1000\t${ts}\t0\t1\t0\t0`,
    { headers: { 'Content-Type': 'text/plain', 'x-adms-secret': cfg.admsSecret }, tags: { op: 'biometric_attlog' } }
  );
  recordResult(biometricMs, rBio, rBio.status === 200);
}
