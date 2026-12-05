# Authentication Revocation Safety

Positive-only `jti` caching (`REDIS_AUTH_REVOCATION_CACHE_ENABLED`) never caches negative results. Verified that `FLUSHALL` on Redis still results in `401` rejection via authoritative MongoDB `RevokedToken`.
