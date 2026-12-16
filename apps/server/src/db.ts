import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Esquema del servidor. Nada aquí es legible sin las claves del cliente:
 * - users: sal, parámetros KDF, DEK envueltas y SHA-256 de las credenciales derivadas.
 * - records: sobres cifrados con identificador opaco.
 * - blobs: fotos cifradas con identificador opaco.
 * - shares: copias de solo lectura cifradas con una clave que el servidor nunca ve.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    kdf TEXT NOT NULL,
    salt TEXT NOT NULL,
    wrapped_dek TEXT NOT NULL,
    wrapped_dek_recovery TEXT NOT NULL,
    auth_hash BLOB NOT NULL,
    recovery_auth_hash BLOB NOT NULL,
    rev INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    token_hash BLOB PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE records (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    rev INTEGER NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  CREATE INDEX records_rev ON records(user_id, rev);
  CREATE TABLE blobs (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  `,
  // v2: notificaciones push (independientes de las cuentas).
  `
  CREATE TABLE push_devices (
    id TEXT PRIMARY KEY,
    secret_hash BLOB NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    tz TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE push_items (
    device_id TEXT NOT NULL REFERENCES push_devices(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    time TEXT NOT NULL,
    last_sent TEXT,
    skip_date TEXT,
    PRIMARY KEY (device_id, key)
  );
  `,
  // v3: enlaces para compartir (independientes de las cuentas; caducan).
  `
  CREATE TABLE shares (
    id TEXT PRIMARY KEY,
    secret_hash BLOB NOT NULL,
    data BLOB NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX shares_expires ON shares(expires_at);
  `,
];

export function openDb(path: string): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true, strict: true });
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  const version = (db.query('PRAGMA user_version').get() as { user_version: number }).user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v] as string);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    })();
  }
  return db;
}

/** Secreto del servidor (para sales señuelo); se crea la primera vez y se guarda en la BD. */
export function serverSecret(db: Database): Uint8Array {
  const row = db.query('SELECT value FROM meta WHERE key = ?').get('secret') as {
    value: string;
  } | null;
  if (row) return Buffer.from(row.value, 'base64');
  const secret = crypto.getRandomValues(new Uint8Array(32));
  db.query('INSERT INTO meta (key, value) VALUES (?, ?)').run(
    'secret',
    Buffer.from(secret).toString('base64'),
  );
  return secret;
}
