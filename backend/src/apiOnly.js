process.env.PROCESS_ROLE = 'api';
const server = require('./server');
if (typeof server.startServer === 'function') {
  server.startServer();
}
