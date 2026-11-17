import { DatabaseSync } from 'node:sqlite'

/**
 * The only place that talks to SQLite. Uses Electron's built-in `node:sqlite`
 * (owner decision 2026-11-12: no extra package, no native module). Node still
 * labels it "experimental": if its API changes, only this file changes (the
 * fallback is the better-sqlite3 package, whose API is very similar).
 */
export type Database = DatabaseSync

/**
 * Schema changes, applied in order exactly once (tracked in PRAGMA
 * user_version). Never edit a shipped entry; append a new one.
 */
const MIGRATIONS: readonly string[] = [
  // 1: settings as key -> JSON value
  `CREATE TABLE settings (
     key   TEXT PRIMARY KEY,
     value TEXT NOT NULL
   ) STRICT`,
  // 2: the user's remembered answers to site permission questions
  `CREATE TABLE site_permissions (
     site       TEXT NOT NULL,
     kind       TEXT NOT NULL,
     decision   TEXT NOT NULL CHECK (decision IN ('allow', 'deny')),
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (site, kind)
   ) STRICT`,
  // 3: browsing history, one row per visit (websites only)
  `CREATE TABLE history (
     id         INTEGER PRIMARY KEY,
     url        TEXT NOT NULL,
     title      TEXT NOT NULL DEFAULT '',
     visited_at INTEGER NOT NULL
   ) STRICT;
   CREATE INDEX history_by_time ON history (visited_at);
   CREATE INDEX history_by_url ON history (url)`,
  // 4: bookmarks, one flat list in the user's order
  `CREATE TABLE bookmarks (
     id         INTEGER PRIMARY KEY,
     url        TEXT NOT NULL,
     title      TEXT NOT NULL DEFAULT '',
     position   INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   ) STRICT;
   CREATE INDEX bookmarks_by_position ON bookmarks (position);
   CREATE INDEX bookmarks_by_url ON bookmarks (url)`,
  // 5: the last session (open tabs and their back/forward lists), one row
  `CREATE TABLE session_state (
     id       INTEGER PRIMARY KEY CHECK (id = 1),
     data     TEXT NOT NULL,
     saved_at INTEGER NOT NULL
   ) STRICT`,
  // 6: the main window's size, position and maximized state, one row
  `CREATE TABLE window_state (
     id   INTEGER PRIMARY KEY CHECK (id = 1),
     data TEXT NOT NULL
   ) STRICT`,
  // 7: the reading list ("read later"), one row per page
  `CREATE TABLE reading_list (
     id       INTEGER PRIMARY KEY,
     url      TEXT NOT NULL UNIQUE,
     title    TEXT NOT NULL DEFAULT '',
     added_at INTEGER NOT NULL,
     read_at  INTEGER
   ) STRICT;
   CREATE INDEX reading_list_by_time ON reading_list (added_at)`,
  // 8: the password vault (src/main/passwords). Only the locks of the vault
  // key and encrypted blobs; a credential's origin is plain so a locked vault
  // can still tell "this page has a saved login" (like Chrome). `sealed`:
  // added while locked, with the public key (moved under the vault key on unlock).
  `CREATE TABLE vault (
     id            INTEGER PRIMARY KEY CHECK (id = 1),
     format        INTEGER NOT NULL,
     kdf           TEXT NOT NULL,
     password_salt BLOB NOT NULL,
     password_lock BLOB NOT NULL,
     recovery_salt BLOB NOT NULL,
     recovery_lock BLOB NOT NULL,
     public_key    BLOB NOT NULL,
     private_lock  BLOB NOT NULL,
     created_at    INTEGER NOT NULL
   ) STRICT;
   CREATE TABLE credentials (
     id         INTEGER PRIMARY KEY,
     origin     TEXT NOT NULL,
     secret     BLOB NOT NULL,
     sealed     INTEGER NOT NULL DEFAULT 0 CHECK (sealed IN (0, 1)),
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   ) STRICT;
   CREATE INDEX credentials_by_origin ON credentials (origin);
   CREATE TABLE password_never (
     origin TEXT PRIMARY KEY
   ) STRICT`,
  // 9: text of visited pages for searching the history. `page_text` holds the
  // page as written (snippets), `page_text_index` a folded copy for FTS5.
  // When the last visit of an address leaves the history, its text goes too.
  `CREATE TABLE page_text (
     id       INTEGER PRIMARY KEY,
     url      TEXT NOT NULL UNIQUE,
     title    TEXT NOT NULL DEFAULT '',
     body     TEXT NOT NULL,
     saved_at INTEGER NOT NULL
   ) STRICT;
   CREATE VIRTUAL TABLE page_text_index USING fts5(
     title, body, tokenize = 'unicode61 remove_diacritics 2'
   );
   CREATE TRIGGER page_text_gone AFTER DELETE ON page_text BEGIN
     DELETE FROM page_text_index WHERE rowid = old.id;
   END;
   CREATE TRIGGER history_visit_gone AFTER DELETE ON history
   WHEN NOT EXISTS (SELECT 1 FROM history WHERE url = old.url) BEGIN
     DELETE FROM page_text WHERE url = old.url;
   END`,
  // 10: bookmark folders (path segments joined by U+001F; '' = top level) and
  // the items already taken from another browser (so a deleted one does not
  // come back with the next import)
  `ALTER TABLE bookmarks ADD COLUMN folder TEXT NOT NULL DEFAULT '';
   CREATE TABLE bookmark_imports (
     source TEXT NOT NULL,
     key    TEXT NOT NULL,
     PRIMARY KEY (source, key)
   ) STRICT`
]

/** Opens (or creates) the database file and brings its schema up to date. */
export function openDatabase(file: string): Database {
  const db = new DatabaseSync(file)
  // WAL: readers never block the writer and a crash cannot corrupt the file.
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  migrate(db)
  return db
}

export function schemaVersion(db: Database): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version?: unknown } | undefined
  return typeof row?.user_version === 'number' ? row.user_version : 0
}

function migrate(db: Database): void {
  const current = schemaVersion(db)
  if (current > MIGRATIONS.length) {
    // Written by a newer Teneke: keep the data, do not touch the schema.
    console.warn(`[storage] Database schema ${String(current)} is newer than this version`)
    return
  }
  for (let index = current; index < MIGRATIONS.length; index++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRATIONS[index] ?? '')
      db.exec(`PRAGMA user_version = ${String(index + 1)}`)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}
