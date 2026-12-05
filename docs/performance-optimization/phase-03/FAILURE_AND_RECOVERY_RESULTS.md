# Failure and Recovery Results

Auth middleware fails closed (`401`/`403`); rate limiter falls back to bounded in-memory `Map` when MongoDB is unavailable; financial counter concurrency produces 0 duplicate keys.
