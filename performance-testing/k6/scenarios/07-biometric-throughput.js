import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { getEnvConfig } from '../config/env.js';
import { biometricMs, recordResult } from '../helpers/metrics.js';

const cfg = getEnvConfig();
const manifest = JSON.parse(open(cfg.manifestPath));

export const bioGeneratedEvents = new Counter('bio_generated_events');
export const bioAcknowledgedEvents = new Counter('bio_acknowledged_events');
export const bioDuplicateRetransmits = new Counter('bio_duplicate_retransmits');
export const bioRepeatedScans = new Counter('bio_repeated_scans');

export const options = {
  scenarios: {
    biometric_stream: {
      executor: 'constant-arrival-rate',
      rate: cfg.rps,
      timeUnit: '1s',
      duration: cfg.duration,
      preAllocatedVUs: Math.min(200, Math.max(20, cfg.rps)),
      maxVUs: Math.min(400, Math.max(40, cfg.rps * 2)),
    },
  },
  summaryTrendStats: ['min', 'avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  const dev = manifest.devices[(__VU + __ITER) % manifest.devices.length];
  const pin = 1000 + ((__VU * 37 + __ITER) % 20);
  const isDuplicateRetransmit = __ITER > 0 && __ITER % 10 === 0;
  const offsetSec = isDuplicateRetransmit ? ((__ITER - 1) % 3600) : (__ITER % 3600);
  const ts = new Date(Date.now() - offsetSec * 1000).toISOString().replace('T', ' ').slice(0, 19);
  const body = `${pin}\t${ts}\t0\t1\t0\t0`;

  bioGeneratedEvents.add(1);
  if (isDuplicateRetransmit) bioDuplicateRetransmits.add(1);
  else if (__ITER % 5 === 0) bioRepeatedScans.add(1);

  const res = http.post(
    `${cfg.baseUrl}/iclock/cdata?SN=${encodeURIComponent(dev.serialNumber)}&table=ATTLOG`,
    body,
    {
      headers: { 'Content-Type': 'text/plain', 'x-adms-secret': cfg.admsSecret },
      tags: { op: 'biometric_attlog_stream' },
    }
  );
  const ack = res.status === 200 && String(res.body).includes('OK');
  if (ack) bioAcknowledgedEvents.add(1);
  recordResult(biometricMs, res, ack);
}
