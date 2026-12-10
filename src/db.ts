/**
 * db.ts — SQLite schema init for the discourse MCP server.
 *
 * DB path resolution (highest priority wins):
 *   1. DB_PATH env var
 *   2. Default: <workspace-root>/discourse.sqlite
 *
 * This module exports a singleton `db` instance, ready after `initDb()`.
 */

import sqlite from "bun:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// ---------------------------------------------------------------------------
// Path resolution
// ---------------------------------------------------------------------------

function resolveDbPath(): string {
  if (process.env.DB_PATH?.trim()) {
    return process.env.DB_PATH.trim();
  }

  // Default: one level up from src/ → workspace root
  const workspaceRoot = path.resolve(import.meta.dirname, "..");
  const workspaceDefault = path.join(workspaceRoot, "discourse.sqlite");

  // If the workspace is not writable (e.g., an MCP registry checkout),
  // fallback to a per-user data folder under the home directory.
  const home = os.homedir();
  const perUserBase = process.platform === "win32"
    ? process.env.LOCALAPPDATA || path.join(home, "AppData", "Local")
    : path.join(home, ".local", "share");
  const perUserDefault = path.join(perUserBase, "mcp-discourse", "discourse.sqlite");

  try {
    fs.mkdirSync(path.dirname(workspaceDefault), { recursive: true });
    fs.accessSync(path.dirname(workspaceDefault), fs.constants.W_OK);
    return workspaceDefault;
  } catch {
    try {
      fs.mkdirSync(path.dirname(perUserDefault), { recursive: true });
      return perUserDefault;
    } catch {
      // Fall back to workspace location if we cannot create the home directory
      return workspaceDefault;
    }
  }
}

export const DB_PATH = resolveDbPath();

// Ensure parent directory exists before opening
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new sqlite(DB_PATH);

// ---------------------------------------------------------------------------
// Schema init (idempotent — safe to call on every startup)
// ---------------------------------------------------------------------------

export function initDb() {
  db.run("PRAGMA journal_mode=WAL;");
  db.run("PRAGMA foreign_keys=ON;");

  db.run(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY,
    user_id INTEGER,
    topic_id INTEGER,
    post_number INTEGER,
    topic_title TEXT,
    categories TEXT,
    url TEXT UNIQUE,
    raw TEXT,
    cooked TEXT,
    created_at TEXT,
    updated_at TEXT,
    is_pm BOOLEAN DEFAULT 0,
    post_like_count INTEGER,
    reply_count INTEGER,
    queued BOOLEAN DEFAULT 0,
    discourse_post_id INTEGER,
    author_username TEXT,
    live_fetch BOOLEAN DEFAULT 0,
    other_json TEXT
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT UNIQUE,
    avatar_template TEXT,
    trust_level INTEGER
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS user_profiles (
    user_id INTEGER PRIMARY KEY,
    username TEXT,
    email TEXT,
    created_at TEXT,
    last_posted_at TEXT,
    last_seen_at TEXT,
    title TEXT,
    website TEXT,
    website_name TEXT,
    location TEXT,
    badge_count INTEGER,
    time_read INTEGER,
    recent_time_read INTEGER,
    profile_view_count INTEGER,
    accepted_answers INTEGER,
    gamification_score INTEGER,
    trust_level INTEGER,
    moderator BOOLEAN,
    admin BOOLEAN,
    raw_json TEXT NOT NULL
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS likes (
    id INTEGER PRIMARY KEY,
    post_id INTEGER,
    topic_id INTEGER,
    post_number INTEGER,
    created_at TEXT,
    updated_at TEXT,
    deleted_at TEXT,
    deleted_by TEXT
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS flags (
    id INTEGER PRIMARY KEY,
    post_id INTEGER,
    flag_type TEXT,
    created_at TEXT,
    updated_at TEXT,
    deleted_at TEXT,
    deleted_by TEXT,
    related_post_id INTEGER,
    targets_topic BOOLEAN,
    was_take_action BOOLEAN
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY,
    topic_id INTEGER,
    post_number INTEGER,
    count INTEGER,
    visited_at TEXT,
    posts_read INTEGER,
    mobile BOOLEAN,
    time_read INTEGER
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS badges (
    id INTEGER PRIMARY KEY,
    badge_id INTEGER,
    badge_name TEXT,
    granted_at TEXT,
    post_id INTEGER,
    seq INTEGER,
    granted_manually BOOLEAN,
    notification_id INTEGER,
    featured_rank INTEGER
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS user_badges (
    id INTEGER PRIMARY KEY,
    user_id INTEGER,
    badge_id INTEGER,
    granted_at TEXT,
    created_at TEXT,
    count INTEGER,
    granted_by_id INTEGER
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS badge_types (
    id INTEGER PRIMARY KEY,
    name TEXT,
    sort_order INTEGER
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS bookmarks (
    bookmarkable_id INTEGER NOT NULL,
    bookmarkable_type TEXT NOT NULL,
    link TEXT, name TEXT, created_at TEXT, updated_at TEXT,
    reminder_at TEXT, reminder_last_sent_at TEXT, reminder_set_at TEXT,
    auto_delete_preference TEXT,
    PRIMARY KEY (bookmarkable_id, bookmarkable_type)
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS category_preferences (
    category_id INTEGER PRIMARY KEY,
    category_names TEXT,
    notification_level TEXT,
    dismiss_new_timestamp TEXT
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS auth_tokens (
    id INTEGER PRIMARY KEY,
    auth_token_hash TEXT, prev_auth_token_hash TEXT, auth_token_seen BOOLEAN,
    client_ip TEXT, user_agent TEXT, seen_at TEXT, rotated_at TEXT,
    created_at TEXT, updated_at TEXT
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS auth_token_logs (
    id INTEGER PRIMARY KEY,
    action TEXT, user_auth_token_id INTEGER, client_ip TEXT,
    auth_token_hash TEXT, created_at TEXT, path TEXT, user_agent TEXT
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS imports (
    path TEXT PRIMARY KEY,
    mtime INTEGER,
    sha1 TEXT,
    processed_at TEXT
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS source_exports (
    id INTEGER PRIMARY KEY,
    export_path TEXT NOT NULL UNIQUE,
    root_path TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    source_name TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS import_batches (
    id INTEGER PRIMARY KEY,
    root_path TEXT NOT NULL,
    db_path TEXT NOT NULL,
    user_name TEXT NOT NULL DEFAULT 'default',
    started_at TEXT NOT NULL,
    completed_at TEXT,
    status TEXT NOT NULL,
    files_scanned INTEGER NOT NULL DEFAULT 0,
    files_imported INTEGER NOT NULL DEFAULT 0
  );`);

  db.run(`CREATE TABLE IF NOT EXISTS post_sources (
    post_id INTEGER NOT NULL,
    source_export_id INTEGER NOT NULL,
    first_batch_id INTEGER NOT NULL,
    last_batch_id INTEGER NOT NULL,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    PRIMARY KEY (post_id, source_export_id)
  );`);

  ensureColumn("posts", "author_username", "TEXT");
  ensureColumn("posts", "live_fetch", "BOOLEAN DEFAULT 0");
  ensureColumn("posts", "discourse_post_id", "INTEGER");
  ensureColumn("visits", "source_user", "TEXT");
  ensureColumn("badges", "source_user", "TEXT");

  db.run(`CREATE TABLE IF NOT EXISTS topic_fetches (
    topic_id INTEGER PRIMARY KEY,
    topic_slug TEXT,
    topic_title TEXT,
    url TEXT,
    posts_count INTEGER,
    highest_post_number INTEGER,
    fetched_at TEXT NOT NULL,
    source_url TEXT NOT NULL,
    raw_json TEXT NOT NULL
  );`);

  // FTS5 virtual table (external content, stays in sync via triggers)
  db.run(`CREATE VIRTUAL TABLE IF NOT EXISTS post_fts USING fts5(
    raw, cooked, topic_title,
    content='posts',
    content_rowid='id',
    tokenize='porter unicode61'
  );`);

  // FTS sync triggers
  db.run(`CREATE TRIGGER IF NOT EXISTS posts_ai AFTER INSERT ON posts BEGIN
    INSERT INTO post_fts(rowid, raw, cooked, topic_title)
    VALUES (new.id, new.raw, new.cooked, new.topic_title);
  END;`);
  db.run(`CREATE TRIGGER IF NOT EXISTS posts_ad AFTER DELETE ON posts BEGIN
    INSERT INTO post_fts(post_fts, rowid, raw, cooked, topic_title)
    VALUES('delete', old.id, old.raw, old.cooked, old.topic_title);
  END;`);
  db.run(`CREATE TRIGGER IF NOT EXISTS posts_au AFTER UPDATE ON posts BEGIN
    INSERT INTO post_fts(post_fts, rowid, raw, cooked, topic_title)
    VALUES('delete', old.id, old.raw, old.cooked, old.topic_title);
    INSERT INTO post_fts(rowid, raw, cooked, topic_title)
    VALUES (new.id, new.raw, new.cooked, new.topic_title);
  END;`);

  // Views
  db.run(`CREATE VIEW IF NOT EXISTS vw_topic_summary AS
    SELECT topic_id, topic_title,
      MIN(created_at) AS first_post,
      MAX(created_at) AS last_post,
      COUNT(*) AS post_count
    FROM posts GROUP BY topic_id;`);

  db.run(`CREATE VIEW IF NOT EXISTS vw_engagement AS
    SELECT
      p.id AS post_id,
      MAX(COALESCE(p.post_like_count, 0), COUNT(DISTINCT l.id)) AS like_count,
      COUNT(DISTINCT f.id) AS flag_count,
      COALESCE(SUM(v.count), 0) AS visit_count
    FROM posts p
    LEFT JOIN likes l ON l.post_id = p.id
    LEFT JOIN flags f ON f.post_id = p.id
    LEFT JOIN visits v ON v.topic_id = p.topic_id AND v.post_number = p.post_number
    GROUP BY p.id;`);

  applyMigration("2026-03-14-category-view", [
    "DROP VIEW IF EXISTS vw_category_posts;",
    `CREATE VIEW vw_category_posts AS
     WITH RECURSIVE split(post_id, category, rest) AS (
       SELECT id, '', COALESCE(categories, '') || ','
       FROM posts
       UNION ALL
       SELECT post_id, trim(substr(rest,0,instr(rest,','))), substr(rest,instr(rest,',')+1)
       FROM split WHERE rest != ''
     )
     SELECT p.*, split.category
     FROM split JOIN posts p ON p.id = split.post_id
     WHERE split.category != '';`,
  ]);

  applyMigration("2026-03-14-indexes", [
    "CREATE INDEX IF NOT EXISTS idx_posts_topic_post ON posts(topic_id, post_number);",
    "CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at);",
    "CREATE INDEX IF NOT EXISTS idx_likes_post_id ON likes(post_id);",
    "CREATE INDEX IF NOT EXISTS idx_flags_post_id ON flags(post_id);",
    "CREATE INDEX IF NOT EXISTS idx_visits_topic_post ON visits(topic_id, post_number);",
    "CREATE INDEX IF NOT EXISTS idx_post_sources_post ON post_sources(post_id);",
    "CREATE INDEX IF NOT EXISTS idx_post_sources_export ON post_sources(source_export_id);",
  ]);

  applyMigration("2026-04-26-live-fetch-cache-indexes", [
    "CREATE INDEX IF NOT EXISTS idx_posts_author_username ON posts(author_username);",
    "CREATE INDEX IF NOT EXISTS idx_bookmarks_type_id ON bookmarks(bookmarkable_type, bookmarkable_id);",
    "CREATE INDEX IF NOT EXISTS idx_bookmarks_updated_at ON bookmarks(updated_at);",
    "CREATE INDEX IF NOT EXISTS idx_topic_fetches_fetched_at ON topic_fetches(fetched_at);",
  ]);

  applyMigration("2026-04-26-discourse-post-id-index", [
    "CREATE INDEX IF NOT EXISTS idx_posts_discourse_post_id ON posts(discourse_post_id);",
  ]);

  // visits/badges had no natural key, so every re-import appended duplicates,
  // and rows from different accounts (Amm0 + Amm0Bot share days) were mixed.
  // Legacy rows can't be attributed to a user: drop them and forget those
  // files' fingerprints so the next import rebuilds both tables per user.
  applyMigration("2026-12-08-visits-badges-per-user", [
    "DELETE FROM visits;",
    "DELETE FROM badges;",
    "DELETE FROM imports WHERE path LIKE '%/visits.csv' OR path LIKE '%/badges.csv';",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_visits_user_day ON visits(source_user COLLATE NOCASE, visited_at);",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_badges_user_grant ON badges(source_user COLLATE NOCASE, badge_id, granted_at);",
  ]);

  // Posts were keyed by url, which embeds the topic slug, so a topic rename
  // re-inserted every post under the new url (and split CSV rows from their
  // live copies). Merge duplicates — by (topic_id, post_number), then by
  // discourse_post_id for posts moved between topics — keeping the live,
  // newest row; then make (topic_id, post_number) the unique key.
  applyMigration("2026-12-08-posts-dedupe-topic-post", [
    ...mergeDuplicatePosts("topic_id IS NOT NULL AND post_number IS NOT NULL", "topic_id, post_number"),
    ...mergeDuplicatePosts("discourse_post_id IS NOT NULL", "discourse_post_id"),
    "DROP INDEX IF EXISTS idx_posts_topic_post;",
    `CREATE UNIQUE INDEX idx_posts_topic_post ON posts(topic_id, post_number)
       WHERE topic_id IS NOT NULL AND post_number IS NOT NULL;`,
  ]);

  // Migrate FTS5 to porter stemming tokenizer
  applyMigration("2026-03-15-fts-porter", [
    "DROP TRIGGER IF EXISTS posts_ai;",
    "DROP TRIGGER IF EXISTS posts_ad;",
    "DROP TRIGGER IF EXISTS posts_au;",
    "DROP TABLE IF EXISTS post_fts;",
    `CREATE VIRTUAL TABLE post_fts USING fts5(
      raw, cooked, topic_title,
      content='posts',
      content_rowid='id',
      tokenize='porter unicode61'
    );`,
    // Rebuild triggers
    `CREATE TRIGGER posts_ai AFTER INSERT ON posts BEGIN
      INSERT INTO post_fts(rowid, raw, cooked, topic_title)
      VALUES (new.id, new.raw, new.cooked, new.topic_title);
    END;`,
    `CREATE TRIGGER posts_ad AFTER DELETE ON posts BEGIN
      INSERT INTO post_fts(post_fts, rowid, raw, cooked, topic_title)
      VALUES('delete', old.id, old.raw, old.cooked, old.topic_title);
    END;`,
    `CREATE TRIGGER posts_au AFTER UPDATE ON posts BEGIN
      INSERT INTO post_fts(post_fts, rowid, raw, cooked, topic_title)
      VALUES('delete', old.id, old.raw, old.cooked, old.topic_title);
      INSERT INTO post_fts(rowid, raw, cooked, topic_title)
      VALUES (new.id, new.raw, new.cooked, new.topic_title);
    END;`,
    // Repopulate FTS index from existing posts
    "INSERT INTO post_fts(rowid, raw, cooked, topic_title) SELECT id, raw, cooked, topic_title FROM posts;",
  ]);
}

/** Statements that fold duplicate posts (same `partitionBy`) into one keeper row. */
function mergeDuplicatePosts(where: string, partitionBy: string): string[] {
  return [
    "DROP TABLE IF EXISTS temp.post_dupes;",
    `CREATE TEMP TABLE post_dupes AS
       SELECT id AS loser, keeper FROM (
         SELECT id, first_value(id) OVER (
           PARTITION BY ${partitionBy} ORDER BY COALESCE(live_fetch, 0) DESC, id DESC) AS keeper
         FROM posts WHERE ${where})
       WHERE id <> keeper;`,
    `UPDATE posts SET user_id = (
       SELECT MAX(p.user_id) FROM post_dupes d JOIN posts p ON p.id = d.loser WHERE d.keeper = posts.id)
     WHERE user_id IS NULL AND id IN (SELECT keeper FROM post_dupes);`,
    `UPDATE OR IGNORE post_sources
       SET post_id = (SELECT keeper FROM post_dupes WHERE loser = post_sources.post_id)
     WHERE post_id IN (SELECT loser FROM post_dupes);`,
    "DELETE FROM post_sources WHERE post_id IN (SELECT loser FROM post_dupes);",
    "DELETE FROM posts WHERE id IN (SELECT loser FROM post_dupes);",
    "DROP TABLE temp.post_dupes;",
  ];
}

function applyMigration(version: string, statements: string[]) {
  const existing = db
    .prepare("SELECT 1 FROM schema_migrations WHERE version = ? LIMIT 1")
    .get(version);
  if (existing) return;
  const now = new Date().toISOString();
  db.transaction(() => {
    for (const sql of statements) db.run(sql);
    db.prepare("INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)").run(version, now);
  })();
}

function ensureColumn(table: string, column: string, definition: string) {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (rows.some((row) => row.name === column)) return;
  db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

// ---------------------------------------------------------------------------
// Post upsert (shared between importer and MCP)
// ---------------------------------------------------------------------------

export type PostRow = {
  id?: number | null | undefined;
  user_id?: number | null | undefined;
  topic_id?: number | null | undefined;
  post_number?: number | null | undefined;
  topic_title?: string | null | undefined;
  categories?: string | null | undefined;
  url?: string | null | undefined;
  raw?: string | null | undefined;
  cooked?: string | null | undefined;
  created_at?: string | null | undefined;
  updated_at?: string | null | undefined;
  is_pm?: boolean | null | undefined;
  post_like_count?: number | null | undefined;
  reply_count?: number | null | undefined;
  queued?: boolean | null | undefined;
  discourse_post_id?: number | null | undefined;
  author_username?: string | null | undefined;
  live_fetch?: boolean | null | undefined;
  other_json?: string | null | undefined;
};

/** Upsert a post row; returns the `id` actually stored (may differ from input id). */
// Live fetches carry the current topic slug/title; CSV rows are a snapshot that
// may predate a rename. A non-live write never replaces a live row's url/title.
const PREFER_LIVE = "excluded.live_fetch = 1 OR COALESCE(posts.live_fetch, 0) = 0";

const POST_UPDATE_SET = `
  raw             = excluded.raw,
  cooked          = excluded.cooked,
  topic_title     = CASE WHEN ${PREFER_LIVE}
                      THEN COALESCE(excluded.topic_title, posts.topic_title)
                      ELSE COALESCE(posts.topic_title, excluded.topic_title) END,
  url             = CASE WHEN ${PREFER_LIVE} THEN COALESCE(excluded.url, posts.url) ELSE posts.url END,
  categories      = excluded.categories,
  updated_at      = excluded.updated_at,
  post_like_count = excluded.post_like_count,
  reply_count     = excluded.reply_count,
  discourse_post_id = COALESCE(excluded.discourse_post_id, posts.discourse_post_id),
  author_username = COALESCE(excluded.author_username, posts.author_username),
  live_fetch      = COALESCE(excluded.live_fetch, posts.live_fetch),
  other_json      = COALESCE(excluded.other_json, posts.other_json)`;

export function upsertPost(p: PostRow): number {
  // A post's identity is (topic_id, post_number): stable across topic renames,
  // unlike the url, whose slug changes. The url conflict is a fallback for rows
  // without a topic/post number. With an explicit id but no url (e.g.
  // queued_posts.csv), conflict on the primary key.
  const conflictClause =
    p.id != null && !p.url
      ? `ON CONFLICT(id) DO UPDATE SET ${POST_UPDATE_SET}`
      : `ON CONFLICT(topic_id, post_number) WHERE topic_id IS NOT NULL AND post_number IS NOT NULL
           DO UPDATE SET ${POST_UPDATE_SET}
         ON CONFLICT(url) DO UPDATE SET ${POST_UPDATE_SET}`;

  const row = db.prepare(`
    INSERT INTO posts
      (id, user_id, topic_id, post_number, topic_title, categories, url,
       raw, cooked, created_at, updated_at, is_pm, post_like_count, reply_count, queued,
       discourse_post_id, author_username, live_fetch, other_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ${conflictClause}
    RETURNING id
  `).get(
    p.id ?? null, p.user_id ?? null, p.topic_id ?? null, p.post_number ?? null,
    p.topic_title ?? null, p.categories ?? null, p.url ?? null,
    p.raw ?? null, p.cooked ?? null, p.created_at ?? null, p.updated_at ?? null,
    p.is_pm ? 1 : 0, p.post_like_count ?? null, p.reply_count ?? null,
    p.queued ? 1 : 0, p.discourse_post_id ?? null, p.author_username ?? null,
    p.live_fetch == null ? null : p.live_fetch ? 1 : 0, p.other_json ?? null,
  ) as { id: number } | null;
  return row?.id ?? 0;
}

// ---------------------------------------------------------------------------
// Stats helper
// ---------------------------------------------------------------------------

export function getDbStats() {
  const count = (sql: string) =>
    Number((db.prepare(sql).get() as { c: number }).c ?? 0);
  return {
    db_path: DB_PATH,
    posts: count("SELECT COUNT(*) AS c FROM posts"),
    topics: count("SELECT COUNT(DISTINCT topic_id) AS c FROM posts"),
    imports: count("SELECT COUNT(*) AS c FROM imports"),
    source_exports: count("SELECT COUNT(*) AS c FROM source_exports"),
    import_batches: count("SELECT COUNT(*) AS c FROM import_batches"),
  };
}

// `bun run init-db` — apply schema + pending migrations to DB_PATH.
if (import.meta.main) {
  initDb();
  console.log(`Initialized ${DB_PATH}`);
}
