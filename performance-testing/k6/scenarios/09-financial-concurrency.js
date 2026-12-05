import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { getEnvConfig } from '../config/env.js';
import { buildSessionPool } from '../helpers/auth.js';
import { writeApiMs, recordResult } from '../helpers/metrics.js';

export const finPaymentsAccepted = new Counter('fin_payments_accepted');
export const finExpectedConflicts = new Counter('fin_expected_conflicts');
export const finUnexpectedErrors = new Counter('fin_unexpected_errors');

const cfg = getEnvConfig();
const manifest = JSON.parse(open(cfg.manifestPath));

export const options = {
  vus: 20,
  iterations: 60,
  summaryTrendStats: ['min', 'avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const pool = buildSessionPool(cfg.baseUrl, manifest);
  for (const admin of pool.adminSessions) {
    const r = http.get(`${cfg.baseUrl}/api/admin/finance/invoices?page=1&limit=10&status=PARTIALLY_PAID`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    if (r.status === 200) {
      try {
        const body = r.json();
        const list = body.invoices || body.data || [];
        admin.liveInvoiceIds = list.map((x) => x._id || x.id).filter(Boolean);
      } catch {
        admin.liveInvoiceIds = [];
      }
    } else {
      admin.liveInvoiceIds = [];
    }
  }
  return pool;
}

export default function (sessions) {
  const idx = __ITER % sessions.adminSessions.length;
  const admin = sessions.adminSessions[idx];
  const ids = (admin.liveInvoiceIds && admin.liveInvoiceIds.length) ? admin.liveInvoiceIds : admin.sampleInvoiceIds;
  const invId = ids[__ITER % ids.length];
  if (!invId) return;
  const headers = { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' };
  const res = http.post(
    `${cfg.baseUrl}/api/admin/finance/invoices/${invId}/payments`,
    JSON.stringify({ amount: 100, paymentMethod: 'CASH', notes: `k6-concurrent-${__VU}-${__ITER}` }),
    { headers, tags: { op: 'finance_record_payment' } }
  );
  const isAccepted = res.status === 200 || res.status === 201;
  const isExpectedConflict = res.status === 400 || res.status === 409;
  if (isAccepted) finPaymentsAccepted.add(1);
  else if (isExpectedConflict) finExpectedConflicts.add(1);
  else finUnexpectedErrors.add(1);
  recordResult(writeApiMs, res, isAccepted || isExpectedConflict);
}
