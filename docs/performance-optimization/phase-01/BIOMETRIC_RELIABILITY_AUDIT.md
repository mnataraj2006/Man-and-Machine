# Biometric Reliability Audit

- **ADMS Ingest (`POST /iclock/cdata`)**: Isolated benchmark at `c=10` (40 requests) achieved **25.47 rps**, **291.32 ms p50**, **746.58 ms p95**, and **0% errors**.
- **Reliability**: Biometric retry scheduler and OutboxWorker exist, but share the main API event loop.
