import { Trend, Rate, Counter } from 'k6/metrics';

export const dashCachedMs = new Trend('dash_cached_ms', true);
export const readApiMs = new Trend('read_api_ms', true);
export const authMs = new Trend('auth_ms', true);
export const writeApiMs = new Trend('write_api_ms', true);
export const biometricMs = new Trend('biometric_ms', true);
export const reportMs = new Trend('report_ms', true);

export const totalAttemptedReqs = new Counter('total_attempted_reqs');
export const httpSuccessReqs = new Counter('http_success_reqs');
export const bizSuccessOps = new Counter('biz_success_ops');
export const rateLimited429 = new Counter('rate_limited_429');
export const rateLimitedRate = new Rate('rate_limited_rate');
export const expectedNegAuthReqs = new Counter('expected_neg_auth_reqs');
export const timeoutErrors = new Counter('timeout_errors');
export const connectionFailures = new Counter('connection_failures');
export const bizFailures = new Counter('biz_failures');
export const unexpectedErrors = new Rate('unexpected_errors');
export const tenantIsolationLeaks = new Counter('tenant_isolation_leaks');

export function recordResult(trend, res, checkOk = true, { isNegativeSecurityCheck = false } = {}) {
  totalAttemptedReqs.add(1);
  if (trend) trend.add(res.timings.duration);

  if (isNegativeSecurityCheck) {
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      expectedNegAuthReqs.add(1);
      unexpectedErrors.add(false);
      rateLimitedRate.add(false);
      return;
    }
    unexpectedErrors.add(true);
    rateLimitedRate.add(false);
    return;
  }

  if (res.status === 429) {
    rateLimited429.add(1);
    rateLimitedRate.add(true);
    unexpectedErrors.add(false);
    return;
  }

  rateLimitedRate.add(false);

  if (res.status === 0) {
    if (res.error_code === 1050) timeoutErrors.add(1);
    else connectionFailures.add(1);
    unexpectedErrors.add(true);
    return;
  }

  const httpOk = res.status >= 200 && res.status < 400;
  if (httpOk) {
    httpSuccessReqs.add(1);
    if (checkOk) {
      bizSuccessOps.add(1);
    } else {
      bizFailures.add(1);
    }
  }
  unexpectedErrors.add(!(httpOk && checkOk));
}
