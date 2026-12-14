import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface DbPaths {
  dataDir: string;
  dbPath: string;
  mediaDir: string;
}

export function resolveDbPaths(): DbPaths {
  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(__dirname, '../data');
  const dbPath = process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : path.join(dataDir, 'server.db');
  const mediaDir = path.join(dataDir, 'media');
  return { dataDir, dbPath, mediaDir };
}

export function createDatabase(paths: DbPaths = resolveDbPaths()): {
  db: DatabaseSync;
  paths: DbPaths;
} {
  fs.mkdirSync(path.dirname(paths.dbPath), { recursive: true });
  fs.mkdirSync(paths.mediaDir, { recursive: true });

  const db = new DatabaseSync(paths.dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      wechat_id TEXT NOT NULL UNIQUE,
      nickname TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      avatar_color TEXT NOT NULL,
      avatar_media_id TEXT,
      handle_updated_at INTEGER,
      signature TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS friend_requests (
      id TEXT PRIMARY KEY,
      from_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      greeting TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('pending', 'accepted', 'rejected')),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(from_user_id, to_user_id)
    );

    CREATE TABLE IF NOT EXISTS friendships (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, friend_id)
    );

    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS group_members (
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('owner', 'member')),
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS relay_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_relay_recipient_seq
      ON relay_events(recipient_id, seq);

    CREATE INDEX IF NOT EXISTS idx_relay_expires
      ON relay_events(expires_at);

    CREATE TABLE IF NOT EXISTS msg_dedup (
      sender_id TEXT NOT NULL,
      client_msg_id TEXT NOT NULL,
      server_msg_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (sender_id, client_msg_id)
    );

    CREATE TABLE IF NOT EXISTS media_files (
      id TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      file_name TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS moments (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL DEFAULT '',
      image_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_moments_author_time
      ON moments(author_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_moments_created
      ON moments(created_at DESC);

    CREATE TABLE IF NOT EXISTS moment_likes (
      moment_id TEXT NOT NULL REFERENCES moments(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (moment_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS moment_comments (
      id TEXT PRIMARY KEY,
      moment_id TEXT NOT NULL REFERENCES moments(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reply_to_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_moment_comments_moment
      ON moment_comments(moment_id, created_at ASC);
  `);

  // Idempotent migration for existing databases
  const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  const colNames = new Set(userCols.map((c) => c.name));
  if (!colNames.has('avatar_media_id')) {
    db.exec(`ALTER TABLE users ADD COLUMN avatar_media_id TEXT`);
  }
  if (!colNames.has('handle_updated_at')) {
    db.exec(`ALTER TABLE users ADD COLUMN handle_updated_at INTEGER`);
  }

  const friendshipCols = db
    .prepare(`PRAGMA table_info(friendships)`)
    .all() as Array<{ name: string }>;
  if (!friendshipCols.some((c) => c.name === 'remark')) {
    db.exec(`ALTER TABLE friendships ADD COLUMN remark TEXT NOT NULL DEFAULT ''`);
  }

  return { db, paths };
}
