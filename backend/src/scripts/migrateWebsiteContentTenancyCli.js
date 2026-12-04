const path = require('path');
const mongoose = require('mongoose');
if (process.env.NODE_ENV !== 'test') require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const connectDB = require('../config/db');
const { run } = require('./migrateWebsiteContentTenancy');

if (require.main === module) {
  const tenantArg = process.argv.find((x) => x.startsWith('--tenant='));
  const contentArg = process.argv.find((x) => x.startsWith('--content='));
  const apply = process.argv.includes('--apply');
  const mongoUri = process.env.MONGODB_URI || '';
  const mongoHost = (() => { try { return new URL(mongoUri).hostname; } catch { return ''; } })();
  if (!mongoUri || !process.env.MONGODB_DB_NAME) {
    console.error('Refusing migration without explicit MONGODB_URI and MONGODB_DB_NAME.');
    process.exit(1);
  }
  if (apply && (process.env.NODE_ENV === 'production' || !['127.0.0.1', 'localhost'].includes(mongoHost)) && !process.argv.includes('--confirm-production')) {
    console.error('Refusing remote/production content migration without --confirm-production.');
    process.exit(1);
  }
  if (apply && !process.argv.includes('--confirm-ownership-mapping')) {
    console.error('Refusing content ownership mutation without --apply --confirm-ownership-mapping.');
    process.exit(1);
  }
  connectDB().then(() => run({ tenantId: tenantArg?.slice(9) || '', contentId: contentArg?.slice(10) || '', dryRun: !apply })).then((result) => {
    console.log(JSON.stringify(result, null, 2));
    return mongoose.disconnect();
  }).catch((error) => {
    console.error('Website content migration failed:', error.message);
    process.exitCode = 1;
  });
}
