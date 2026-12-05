# Node.js Threadpool Optimization

Password hashing runs in dedicated `worker_threads` rather than competing with libuv's default 4-thread fs/crypto pool.
