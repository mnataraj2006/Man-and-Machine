# Retry, Backoff & DLQ Strategy

- Exponential backoff with jitter configured per queue.
- `classifyJobError()` wraps permanent errors in `bullmq.UnrecoverableError` so invalid jobs skip pointless retries and move immediately to failed/DLQ state.
