# Cache Invalidation & Consistency

Uses `O(1)` Redis `INCR` generation counters (`nsver:admin:dashboard`) instead of `KEYS *` or `FLUSHALL`, plus `startGen === endGen` stale-refill protection.
