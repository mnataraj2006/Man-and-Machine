const path = require('path');
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.join(__dirname, '../.env') });
}
process.env.PROCESS_ROLE = 'scheduler';

const { registerDistributedSchedulers } = require('./jobs/schedulers/registerSchedulers');
const { shutdownQueuesAndWorkers } = require('./jobs/queueRegistry');

async function runSchedulerRegistration() {
  const result = await registerDistributedSchedulers();
  console.log('[SCHEDULER] Registration result:', JSON.stringify(result));
  await shutdownQueuesAndWorkers();
}

if (require.main === module) {
  runSchedulerRegistration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[SCHEDULER] Registration failed:', err?.message || err);
      process.exit(1);
    });
}

module.exports = { runSchedulerRegistration };
