const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function openDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS outbox_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_uid TEXT NOT NULL UNIQUE,
      device_serial TEXT NOT NULL,
      table_name TEXT NOT NULL,
      query_string TEXT NOT NULL,
      raw_payload TEXT NOT NULL,
      line_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'DELIVERED', 'FAILED')),
      attempt_count INTEGER NOT NULL DEFAULT 0,
      next_retry_at INTEGER NOT NULL,
      last_error TEXT,
      last_http_status INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      delivered_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_outbox_status_retry
      ON outbox_events (status, next_retry_at, id);

    CREATE INDEX IF NOT EXISTS idx_outbox_serial
      ON outbox_events (device_serial, created_at);

    CREATE TABLE IF NOT EXISTS device_state (
      device_serial TEXT PRIMARY KEY,
      last_seen_at INTEGER,
      last_heartbeat_at INTEGER,
      last_attlog_at INTEGER,
      last_operlog_at INTEGER,
      last_cloud_sync_at INTEGER,
      last_cloud_error TEXT,
      firmware_version TEXT,
      last_ip TEXT
    );

    CREATE TABLE IF NOT EXISTS registry_cache (
      serial_number TEXT PRIMARY KEY,
      branch_id TEXT,
      device_name TEXT,
      model TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get('v1_registry_tenant_id');
  if (!applied) {
    const cols = db.prepare('PRAGMA table_info(registry_cache)').all();
    if (!cols.some((c) => c.name === 'tenant_id')) {
      db.exec('ALTER TABLE registry_cache ADD COLUMN tenant_id TEXT;');
    }
    db.prepare('INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
      'v1_registry_tenant_id',
      Date.now()
    );
  }

  const v2Applied = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get('v2_activity_log');
  if (!v2Applied) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS activity_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        level TEXT NOT NULL DEFAULT 'INFO',
        message TEXT NOT NULL,
        device_serial TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log (created_at DESC);
    `);
    db.prepare('INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
      'v2_activity_log',
      Date.now()
    );
  }

  return db;
}

function checkDatabaseHealth(db, dbPath) {
  let integrityOk = false;
  let error = null;
  try {
    const row = db.prepare('PRAGMA quick_check').get();
    integrityOk = Boolean(row && Object.values(row)[0] === 'ok');
  } catch (err) {
    error = err.message;
  }

  let diskFreeBytes = null;
  let diskLowWarning = false;
  if (dbPath && dbPath !== ':memory:' && typeof fs.statfsSync === 'function') {
    try {
      const targetDir = path.dirname(dbPath);
      const stats = fs.statfsSync(targetDir);
      diskFreeBytes = Number(stats.bfree) * Number(stats.bsize);
      diskLowWarning = diskFreeBytes < 100 * 1024 * 1024; // < 100 MB
    } catch {
      // ignore if statfs unsupported
    }
  }

  return {
    ok: integrityOk,
    integrityOk,
    diskFreeBytes,
    diskLowWarning,
    error,
  };
}

module.exports = {
  openDatabase,
  checkDatabaseHealth,
};
