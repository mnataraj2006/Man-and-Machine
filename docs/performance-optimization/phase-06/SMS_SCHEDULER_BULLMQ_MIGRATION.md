# SMS Scheduler BullMQ Migration

- Legacy `setInterval` pass moved to `sched-sms-pass` on `sms-scheduler`.
- `RENEWAL_REMINDER` jobs re-validate current membership expiry before dispatch; if already renewed, the job completes early with `ALREADY_RENEWED`.
