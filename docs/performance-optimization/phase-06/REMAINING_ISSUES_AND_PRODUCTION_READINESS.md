# Remaining Issues & Production Readiness

1. **P6-COND-01 (Medium)**: Execute 30-minute staging soak test under sustained BullMQ + API load.
2. **P6-COND-02 (Low)**: Profile `clients` `c=10` (`236.31 ms`) if strict `< 180 ms` SLA is required.
3. **P6-COND-03 (Low)**: Update `qa-playwright/tests/auth/` selectors and `routing-sync.spec.ts` QA subscription fixture.
