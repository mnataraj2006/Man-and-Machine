const mongoose = require('mongoose');
const path = require('path');

// Ensure environment variables from backend/.env are loaded regardless of current working directory
if (process.env.NODE_ENV !== 'test') require('dotenv').config({ path: path.join(__dirname, '../../.env') });

/**
 * Connect to MongoDB safely.
 * Never logs credentials or full connection strings.
 */
const connectDB = async () => {
  let uri = process.env.MONGODB_URI;

  if (process.env.NODE_ENV === 'test' || process.env.APP_ENV === 'test') {
    if (!process.env.GYMOS_TEST_FIXTURE_ID || !process.env.GYMOS_TEST_FIXTURE_TOKEN || !uri) {
      throw new Error('Refusing test database connection without a verified GymOS disposable fixture.');
    }
    const parsed = new URL(uri);
    const dbName = process.env.MONGODB_DB_NAME || decodeURIComponent(parsed.pathname.replace(/^\//, ''));
    if (!/^gymos_test_[a-z0-9_]+_\d+-[a-f0-9]{16}$/i.test(dbName) || !['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
      throw new Error('Refusing test database target that is not a local GymOS disposable fixture.');
    }
    if (process.env.MONGODB_URI !== uri || process.env.MONGO_URI !== uri) {
      throw new Error('Test database URI aliases do not match the verified fixture.');
    }
  }

  const isPlaceholder = !uri || uri.includes('PASTE_THE_MONGODB_ATLAS_CONNECTION_STRING_HERE');
  const isProdEnv = process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production';

  // Fail fast in production instead of silently falling back to localhost
  if (isPlaceholder) {
    if (isProdEnv) {
      throw new Error(
        'FATAL: MONGODB_URI is missing or contains a placeholder value in production. Refusing to fall back to local MongoDB.'
      );
    }
    uri = 'mongodb://127.0.0.1:27017/man_and_machine';
  }

  // Determine if connecting to Cloud (Atlas) or Local
  const isAtlas = uri.includes('mongodb+srv://') || uri.includes('mongodb.net');
  const isLocal = uri.includes('127.0.0.1') || uri.includes('localhost');

  try {
    const allowInvalidCertsInDev =
      process.env.NODE_ENV !== 'production' &&
      process.env.MONGODB_TLS_ALLOW_INVALID_CERTS === 'true';

    // Use MONGODB_DB_NAME when set (e.g., for isolated staging) while keeping 'man_and_machine' as the backward-compatible default
    const isProd = process.env.NODE_ENV === 'production';
    const maxPoolSize = Math.max(5, parseInt(process.env.MONGODB_MAX_POOL_SIZE, 10) || (isProd ? 50 : 30));
    const minPoolSize = Math.min(maxPoolSize, Math.max(0, parseInt(process.env.MONGODB_MIN_POOL_SIZE, 10) || (isProd ? 5 : 4)));
    const conn = await mongoose.connect(uri, {
      dbName: process.env.MONGODB_DB_NAME || (process.env.NODE_ENV === 'test' ? undefined : 'man_and_machine'),
      autoIndex: !isProd,
      autoCreate: !isProd,
      ...(allowInvalidCertsInDev ? { tlsAllowInvalidCertificates: true } : {}),
      serverSelectionTimeoutMS: parseInt(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS, 10) || 10000,
      connectTimeoutMS: parseInt(process.env.MONGODB_CONNECT_TIMEOUT_MS, 10) || 10000,
      socketTimeoutMS: parseInt(process.env.MONGODB_SOCKET_TIMEOUT_MS, 10) || 45000,
      maxIdleTimeMS: parseInt(process.env.MONGODB_MAX_IDLE_TIME_MS, 10) || 60000,
      waitQueueTimeoutMS: parseInt(process.env.MONGODB_WAIT_QUEUE_TIMEOUT_MS, 10) || 10000,
      maxPoolSize,
      minPoolSize,
      retryWrites: true,
    });

    if (isAtlas) {
      console.log(`✅ MongoDB Atlas connected successfully! (Host: ${conn.connection.host}, Database: "${conn.connection.name}")`);
    } else if (isLocal) {
      console.log(`ℹ️ Connected to LOCAL MongoDB at ${conn.connection.host}:${conn.connection.port} (Database: "${conn.connection.name}")`);
      console.warn('⚠️ NOTICE: Backend is storing data in LOCAL MongoDB (127.0.0.1:27017/man_and_machine).');
      console.warn('👉 To see data in MongoDB Atlas cloud, set MONGODB_URI in backend/.env with your MongoDB Atlas cluster connection string.');
    } else {
      console.log(`MongoDB connected successfully to ${conn.connection.host} (Database: "${conn.connection.name}")`);
    }

    return conn;
  } catch (error) {
    console.error('❌ MongoDB connection failed:', error.message);
    throw error;
  }
};

module.exports = connectDB;
