import http from 'k6/http';
import { sleep } from 'k6';
import {
  dashCachedMs,
  readApiMs,
  authMs,
  writeApiMs,
  biometricMs,
  reportMs,
  recordResult,
} from './metrics.js';

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function getWorkloadThinkTimeSec() {
  const mode = (__ENV.WORKLOAD_MODE || 'saturation').toLowerCase();
  if (mode === 'realistic') {
    return 1 + Math.random() * 2;
  }
  return Number(__ENV.THINK_TIME_SEC || 0.05);
}

export function runMixedIteration(baseUrl, admsSecret, sessions, manifest) {
  const r = Math.random() * 100;
  const admin = pick(sessions.adminSessions);
  const branchId = admin.branchIds && admin.branchIds.length ? pick(admin.branchIds) : '';
  const headers = { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' };
  const writeRatio = Number(__ENV.WRITE_RATIO || 0.25);

  if (r < 15) {
    // 15% Gym admin dashboard
    const q = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = http.get(`${baseUrl}/api/admin/dashboard${q}`, { headers, tags: { op: 'admin_dashboard' } });
    recordResult(dashCachedMs, res, res.status === 200);
  } else if (r < 30) {
    // 15% Client search, listing, or member creation
    if (Math.random() < writeRatio) {
      const uid = `k6-${__VU}-${__ITER}-${Date.now()}`;
      const res = http.post(
        `${baseUrl}/api/admin/clients`,
        JSON.stringify({
          name: `K6 Member ${uid}`,
          email: `k6.${uid}@gymos.local`,
          phone: `7${String(Math.floor(100000000 + Math.random() * 899999999))}`,
          branchId: branchId || admin.branchIds[0],
        }),
        { headers, tags: { op: 'admin_create_client' } }
      );
      recordResult(writeApiMs, res, res.status === 200 || res.status === 201);
    } else {
      const page = 1 + Math.floor(Math.random() * 3);
      const res = http.get(`${baseUrl}/api/admin/clients?page=${page}&limit=20&search=Member`, {
        headers,
        tags: { op: 'admin_clients' },
      });
      recordResult(readApiMs, res, res.status === 200);
    }
  } else if (r < 45) {
    // 15% Client portal activity
    const cl = pick(sessions.clientSessions);
    const ch = { Authorization: `Bearer ${cl.token}` };
    const sub = Math.random();
    if (sub < 0.4) {
      const res = http.get(`${baseUrl}/api/client/dashboard`, { headers: ch, tags: { op: 'client_dashboard' } });
      recordResult(dashCachedMs, res, res.status === 200);
    } else if (sub < 0.75) {
      const res = http.get(`${baseUrl}/api/client/membership`, { headers: ch, tags: { op: 'client_membership' } });
      recordResult(readApiMs, res, res.status === 200);
    } else {
      const res = http.get(`${baseUrl}/api/client/attendance`, { headers: ch, tags: { op: 'client_attendance' } });
      recordResult(readApiMs, res, res.status === 200);
    }
  } else if (r < 60) {
    // 15% Attendance & biometric activity
    const sub = Math.random();
    if (sub < 0.5) {
      const res = http.get(`${baseUrl}/api/admin/attendance`, { headers, tags: { op: 'admin_attendance' } });
      recordResult(readApiMs, res, res.status === 200);
    } else {
      const dev = pick(sessions.devices);
      const pin = 1000 + Math.floor(Math.random() * 20);
      const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const body = `${pin}\t${ts}\t0\t1\t0\t0`;
      const res = http.post(
        `${baseUrl}/iclock/cdata?SN=${encodeURIComponent(dev.serialNumber)}&table=ATTLOG`,
        body,
        {
          headers: { 'Content-Type': 'text/plain', 'x-adms-secret': admsSecret },
          tags: { op: 'biometric_attlog' },
        }
      );
      recordResult(biometricMs, res, res.status === 200);
    }
  } else if (r < 70) {
    // 10% Membership operations
    const sub = Math.random();
    if (sub < 0.6) {
      const res = http.get(`${baseUrl}/api/admin/memberships?page=1&limit=20`, { headers, tags: { op: 'admin_memberships' } });
      recordResult(readApiMs, res, res.status === 200);
    } else {
      const res = http.get(`${baseUrl}/api/admin/membership-plans`, { headers, tags: { op: 'admin_plans' } });
      recordResult(readApiMs, res, res.status === 200);
    }
  } else if (r < 80) {
    // 10% Financial & payment operations (reads + expenses write mix)
    if (Math.random() < writeRatio) {
      const res = http.post(
        `${baseUrl}/api/admin/finance/expenses`,
        JSON.stringify({
          title: `K6 Expense ${__VU}-${__ITER}`,
          category: 'UTILITIES',
          amount: 250,
          branchId: branchId || admin.branchIds[0],
          paymentMethod: 'CASH',
        }),
        { headers, tags: { op: 'finance_create_expense' } }
      );
      recordResult(writeApiMs, res, res.status === 200 || res.status === 201);
    } else if (Math.random() < 0.5) {
      const res = http.get(`${baseUrl}/api/admin/finance/summary`, { headers, tags: { op: 'finance_summary' } });
      recordResult(readApiMs, res, res.status === 200);
    } else {
      const res = http.get(`${baseUrl}/api/admin/finance/invoices?page=1&limit=20`, { headers, tags: { op: 'finance_invoices' } });
      recordResult(readApiMs, res, res.status === 200);
    }
  } else if (r < 88) {
    // 8% Trainer & employee activity
    const tr = pick(sessions.trainerSessions);
    const th = { Authorization: `Bearer ${tr.token}` };
    const res = http.get(`${baseUrl}/api/trainer/dashboard`, { headers: th, tags: { op: 'trainer_dashboard' } });
    recordResult(readApiMs, res, res.status === 200);
  } else if (r < 93) {
    // 5% Session verification
    const res = http.get(`${baseUrl}/api/auth/me`, { headers, tags: { op: 'auth_me' } });
    recordResult(authMs, res, res.status === 200);
  } else if (r < 98) {
    // 5% Reports & analytics
    const res = http.get(`${baseUrl}/api/admin/reports`, { headers, tags: { op: 'admin_reports' } });
    recordResult(reportMs, res, res.status === 200);
  } else {
    // 2% Platform owner activity
    if (sessions.platformToken) {
      const ph = { Authorization: `Bearer ${sessions.platformToken}` };
      const res = http.get(`${baseUrl}/api/platform/dashboard`, { headers: ph, tags: { op: 'platform_dashboard' } });
      recordResult(readApiMs, res, res.status === 200);
    }
  }
}
