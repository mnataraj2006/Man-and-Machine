export function getEnvConfig() {
  const baseUrl = (__ENV.BASE_URL || 'http://127.0.0.1:5055').replace(/\/+$/, '');
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(baseUrl)) {
    throw new Error(`SAFETY ABORT: Refusing to run k6 against non-local BASE_URL=${baseUrl}`);
  }
  return {
    baseUrl,
    datasetSize: __ENV.DATASET_SIZE || 'small',
    admsSecret: __ENV.ADMS_SHARED_SECRET || 'k6-isolated-adms-secret-32chars-min',
    manifestPath: __ENV.MANIFEST_PATH || '../results/seed_manifest.json',
    scenario: __ENV.SCENARIO || 'mixed',
    vus: Number(__ENV.VUS || 10),
    duration: __ENV.DURATION || '20s',
    rps: Number(__ENV.RPS || 25),
  };
}
