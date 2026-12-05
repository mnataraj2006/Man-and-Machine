export const SLA_THRESHOLDS = {
  dash_cached_ms: ['p(95)<250'],
  read_api_ms: ['p(95)<500'],
  auth_ms: ['p(95)<750'],
  write_api_ms: ['p(95)<750'],
  biometric_ms: ['p(95)<500'],
  report_ms: ['p(95)<2000'],
  unexpected_errors: ['rate<0.01'],
  rate_limited_rate: ['rate<0.01'],
  tenant_isolation_leaks: ['count==0'],
};
