/**
 * mcp.ts — MCP server for Discourse forum archive retrieval.
 *
 * Exposes a local SQLite+FTS5 index of Discourse CSV exports as MCP tools,
 * enabling LLM agents (Copilot, Claude, etc.) to search and retrieve
 * forum post content with BM25-ranked full-text search.
 *
 * Register in .vscode/mcp.json (see README.md for setup).
 *
 * Environment variables:
 *   DB_PATH   — absolute path to the SQLite DB file
 *               default: <workspace>/discourse.sqlite
 *   CSV_ROOT  — directory to scan for Discourse CSV exports during import
 *               default: <workspace>/exports
 *   CSV_USER  — label applied to imported posts (your Discourse username)
 *               default: "Amm0"  (the @Amm0 account on forum.mikrotik.com)
 */

import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod/v3";
import { DB_PATH, db, getDbStats, initDb } from "./db.ts";
import { runImport } from "./importer.ts";
import { exportTopicMarkdown, getBookmarks, getCodeExamples, getTopicThread, runQuery } from "./query.ts";

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

initDb();

const server = new McpServer({
  name: "mcp-discourse",
  version: "0.2.0",
});

// ---------------------------------------------------------------------------
// Tool: discourse_search
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_search",
  {
    description: `Search the Discourse forum archive using natural language.

This archive holds CSV-imported posts from forum.mikrotik.com users (currently
@Amm0 and @Amm0Bot, each labelled by their import username) plus full
backfilled threads, so most topics include replies from other forum users with
their real authors. Use author filtering when you want one user's posts.

This is the primary tool for finding forum posts. Start here — then use
discourse_get_topic to retrieve full thread context for promising results.

Capabilities:
- Full-text search with BM25 ranking and Porter stemming
  ("configuring" matches "configuration", "configured", etc.)
- Proximity matching for compound terms ("firewall filter", "bridge port")
- Date filtering: "since 2024-01-01", "between 2023-01-01 and 2023-06-30"
- Author filtering: "posts by Amm0" (an archived user)
- Bookmark filtering: "my bookmarked VLAN posts" or bookmarked=true
- Sort modes: relevance (default), likes, recent, visits, flags
- Code detection: filter for posts with RouterOS code blocks

Each result includes an excerpt with **highlighted** matching terms,
engagement signals (likes, replies), and topic_id for drill-down.

Tips for effective queries:
- Use specific technical terms: "capsman v2 datapath" not "wifi config"
- Combine filters: "most liked VLAN posts since 2024-01-01"
- Use quoted phrases for exact matches: '"firewall filter"'
- If AND returns nothing, the engine automatically retries with OR`,
    inputSchema: {
      query: z.string().describe("Natural language search question"),
      limit: z.number().int().min(1).max(200).optional().default(8).describe("Max posts to return (default 8)"),
      sort: z.enum(["relevance", "likes", "recent", "visits", "flags"]).optional().describe("Sort mode (default: relevance)"),
      start: z.string().optional().describe("Filter posts on or after this date (YYYY-MM-DD)"),
      end: z.string().optional().describe("Filter posts on or before this date (YYYY-MM-DD)"),
      require_code: z.boolean().optional().describe("Only return posts containing fenced routeros code blocks"),
      bookmarked: z.boolean().optional().describe("Only search posts in bookmarked topics/posts"),
    },
  },
  async ({ query, limit, sort, start, end, require_code, bookmarked }) => {
    // Augment the natural-language question with any structured overrides
    let q = query;
    if (sort === "likes") q = `most liked ${q}`;
    else if (sort === "recent") q = `latest ${q}`;
    else if (sort === "visits") q = `most visited ${q}`;
    else if (sort === "flags") q = `flagged ${q}`;
    if (start) q = `${q} since ${start}`;
    if (end) q = `${q} before ${end}`;
    if (require_code) q = `routeros scripts ${q}`;
    if (bookmarked) q = `bookmarked ${q}`;

    const result = runQuery(q, limit, { bookmarked });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_bookmarks
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_bookmarks",
  {
    description: `Browse and search the archived users' Discourse bookmarks (combined across all imported CSV archives).

Use this when the user asks for bookmarked posts/topics or when a downstream
workflow needs full context around a bookmarked forum thread. The tool resolves
bookmark rows from bookmarks.csv, can live-fetch missing public
forum.mikrotik.com threads, and returns structured metadata suitable for agents.

Typical use cases:
- "Find my bookmarked tikbook thread"
- Fetch bookmarked topics that are not present in the local CSV post archive
- Return include_thread=true to get full structured thread JSON for conversion
  into a tikbook/test-corpus Markdown document

By default fetch_missing=true, capped to the requested result set, so unresolved
bookmarks are hydrated into SQLite on demand instead of through bulk ETL.`,
    inputSchema: {
      query: z.string().optional().describe("Filter bookmarks by bookmark metadata or cached/fetched post/topic text"),
      limit: z.number().int().min(1).max(200).optional().default(20).describe("Maximum bookmarks to return"),
      fetch_missing: z.boolean().optional().default(true).describe("Live-fetch unresolved bookmarked topics/posts"),
      refresh: z.boolean().optional().default(false).describe("Bypass the 24h topic cache when fetching"),
      include_thread: z.boolean().optional().default(false).describe("Include full structured thread JSON for each returned bookmark"),
      type: z.enum(["all", "topic", "post"]).optional().default("all").describe("Bookmark type filter"),
    },
  },
  async ({ query, limit, fetch_missing, refresh, include_thread, type }) => {
    const result = await getBookmarks({
      query,
      limit,
      fetchMissing: fetch_missing,
      refresh,
      includeThread: include_thread,
      type,
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_get_topic
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_get_topic",
  {
    description: `Export all posts for a single Discourse topic as Markdown.

Use this after discourse_search to get the full text of a promising thread.
The complete thread gives you context that excerpts miss — particularly
useful for multi-post troubleshooting discussions or configuration walkthroughs.

Returns posts in chronological order with author, timestamp, and URL for each.
Author names resolve for every post, including backfilled replies from other
forum users. Find topic IDs from discourse_search results (the topic_id field).`,
    inputSchema: {
      topic_id: z.number().int().describe("Discourse topic ID"),
    },
  },
  async ({ topic_id }) => {
    const md = exportTopicMarkdown(topic_id);
    return {
      content: [{ type: "text", text: md }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_get_thread
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_get_thread",
  {
    description: `Retrieve a complete Discourse thread as structured JSON.

Use this when Markdown is not enough: agents get topic metadata, chronological
posts, raw/cooked content, bookmark matches, cache status, and code block
metadata. This can live-fetch public forum.mikrotik.com topics so replies from
other users are available even when the local CSV export only contained your
post.

Check the coverage block before trusting completeness: expected_posts is the
forum-known total, returned_posts is what came back, missing_post_numbers
lists gaps. complete=false means the thread is partial — re-fetch or treat
conclusions accordingly; complete=null means completeness is unknown (no
stream to compare against), so don't assume full coverage either.

Reading modes via detail (default "full", which carries raw, cooked,
plain-text cooked_text, and excerpt per post — four views of the same content):
- "compact": metadata + excerpt + code blocks only. Good for discovery across
  long threads, but excerpts truncate (~400 chars), so later qualifications
  and corrections can disappear — use it to pick posts, then read those fully.
- "raw": metadata + the complete raw Markdown body per post, without the
  duplicate HTML/text views. The economical choice for reading whole threads.

Typical use cases:
- Convert a bookmarked forum thread into a tikbook/test-corpus source document
- Get full thread context around a post found in discourse_search
- Fetch a topic by URL or post_id, cache it, then query it locally later

By default the tool uses a 24h SQLite cache and fetches missing/stale topics
from forum.mikrotik.com. Set refresh=true to force a re-fetch.`,
    inputSchema: {
      topic_id: z.number().int().optional().describe("Discourse topic ID"),
      post_id: z.number().int().optional().describe("Discourse post ID; live lookup resolves its containing topic"),
      url: z.string().optional().describe("Forum topic/post URL"),
      fetch_live: z.boolean().optional().default(true).describe("Fetch/cache from forum.mikrotik.com when needed"),
      refresh: z.boolean().optional().default(false).describe("Bypass the 24h cache and re-fetch the topic"),
      detail: z.enum(["full", "compact", "raw"]).optional().default("full").describe("full: all four body views; compact: metadata+excerpt for discovery; raw: one complete Markdown body per post"),
    },
  },
  async ({ topic_id, post_id, url, fetch_live, refresh, detail }) => {
    if (topic_id == null && post_id == null && !url) {
      return { content: [{ type: "text", text: JSON.stringify({ error: "Provide topic_id, post_id, or url" }) }] };
    }
    const result = await getTopicThread({
      topicId: topic_id,
      postId: post_id,
      url,
      fetchLive: fetch_live,
      refresh,
      detail: detail ?? "full",
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_import
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_import",
  {
    description: `Import Discourse CSV exports into the local SQLite archive.

Scans CSV_ROOT for Discourse "Download My Data" export directories and upserts
their content. Already-imported files (same path + mtime + SHA1) are skipped,
so re-running is fast and safe.

After the CSV ingest, the importer backfills the FULL conversation for every
posted-in topic (live forum fetch, cached 24h): each CSV export only holds
its own user's posts, and backfill is what pulls in other users' replies so
search covers whole threads. Fresh-cached topics are skipped, so repeat runs
stay cheap — but the FIRST backfill fetches thousands of topics and can take
30+ minutes; pass a small thread_limit to chunk it across runs.

Watched categories (default: Announcements id 5 + 3rd Party Tools id 24) are
backfilled the same way even without posted-in topics — release notes,
commentary, and community tools stay searchable. Narrow with a per-category
spec ("5:2025-10-22,24"), a global category_since date, or category_limit.

CSV-imported posts are attributed to the configured CSV_USER label (@Amm0 by
default); pass a different label via the CLI --user flag when importing another
user's archive. Backfilled posts keep their real authors. When FORUM_BOT_USER /
FORUM_BOT_PASSWORD are set, live fetches authenticate as the bot (higher rate
limits); otherwise they run anonymously and private messages stay limited to
the CSV export.

You typically only need this once, or when new export data is added.
Use discourse_stats to check if data is already loaded before importing.

Note: auth_tokens and auth_token_logs are intentionally skipped for security.`,
    inputSchema: {
      force: z.boolean().optional().default(false).describe("Re-import all files even if unchanged (also re-fetches cached threads)"),
      fetch_threads: z.boolean().optional().default(true).describe("Backfill full threads for every posted-in topic (default true)"),
      thread_limit: z.number().int().min(0).optional().default(0).describe("Max threads to fetch; 0 = no limit. Use a small number to chunk the first backfill"),
      fetch_categories: z.string().optional().default("5,24").describe('Category spec to backfill regardless of posted-in topics, e.g. "5:2025-10-22,24". Empty string disables'),
      category_since: z.string().optional().default("").describe("Fallback since-date (YYYY-MM-DD) for categories without their own"),
      category_limit: z.number().int().min(0).optional().default(0).describe("Max topics per category; 0 = no limit"),
    },
  },
  async ({ force, fetch_threads, thread_limit, fetch_categories, category_since, category_limit }) => {
    const workspaceRoot = path.resolve(import.meta.dirname, "..");
    const csvRoot = process.env.CSV_ROOT?.trim() || path.join(workspaceRoot, "exports");
    const userName = process.env.CSV_USER?.trim() || "Amm0";

    const result = await runImport({
      rootPath: csvRoot,
      userName,
      force: force ?? false,
      fetchThreads: fetch_threads ?? true,
      threadLimit: thread_limit ?? 0,
      fetchCategoriesSpec: fetch_categories ?? "5,24",
      categorySince: category_since || null,
      categoryLimit: category_limit ?? 0,
    });
    const summary = {
      db_path: DB_PATH,
      csv_root: csvRoot,
      user: userName,
      ...result,
    };
    return {
      content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_stats
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_stats",
  {
    description: `Return database health statistics for the forum archive.

This archives CSV-imported forum.mikrotik.com posts (users @Amm0, @Amm0Bot)
plus full backfilled threads with other users' replies.
Shows post count, topic count, date range, source exports, and the active DB path.
Also includes engagement summary (likes received, bookmarks, likes given), top-liked
posts, and a category breakdown.
Call this first to verify the archive is populated before searching.
If post_count is 0, run discourse_import to load data.`,
  },
  async () => {
    const stats = getDbStats();

    const dateRange = db.prepare(
      "SELECT MIN(created_at) AS earliest, MAX(created_at) AS latest FROM posts",
    ).get() as { earliest: string | null; latest: string | null };

    const sources = db.prepare(
      "SELECT source_name, COUNT(DISTINCT post_id) AS post_count FROM post_sources ps JOIN source_exports se ON se.id = ps.source_export_id GROUP BY source_name ORDER BY post_count DESC",
    ).all() as Array<{ source_name: string; post_count: number }>;

    const engagement = db.prepare(`
      SELECT
        SUM(COALESCE(post_like_count, 0)) AS total_likes_received,
        COUNT(CASE WHEN post_like_count >= 1 THEN 1 END) AS posts_with_likes,
        COUNT(CASE WHEN post_like_count >= 5 THEN 1 END) AS posts_with_5plus_likes,
        SUM(COALESCE(reply_count, 0)) AS total_replies
      FROM posts
    `).get() as { total_likes_received: number; posts_with_likes: number; posts_with_5plus_likes: number; total_replies: number };

    const topLikedPosts = db.prepare(`
      SELECT id, topic_id, post_number, topic_title, url, post_like_count AS like_count, created_at
      FROM posts WHERE post_like_count > 0 ORDER BY post_like_count DESC LIMIT 5
    `).all() as Array<{ id: number; topic_id: number | null; post_number: number | null; topic_title: string | null; url: string | null; like_count: number; created_at: string | null }>;

    const topCategories = db.prepare(`
      SELECT category, COUNT(*) AS post_count
      FROM vw_category_posts GROUP BY category ORDER BY post_count DESC LIMIT 10
    `).all() as Array<{ category: string; post_count: number }>;

    const likesGiven = (db.prepare("SELECT COUNT(*) AS c FROM likes WHERE (deleted_at IS NULL OR deleted_at = '')").get() as { c: number }).c;
    const bookmarks = (db.prepare("SELECT COUNT(*) AS c FROM bookmarks").get() as { c: number }).c;
    const badges = (db.prepare("SELECT COUNT(*) AS c FROM badges").get() as { c: number }).c;

    const out: Record<string, unknown> = {
      ...stats,
      date_range: dateRange,
      sources,
      engagement: { ...engagement, likes_given: likesGiven, bookmarks, badges },
      top_liked_posts: topLikedPosts,
      top_categories: topCategories,
    };

    if (stats.posts === 0) {
      out.warning =
        "No posts found in the database. Run the discourse_import tool and ensure CSV_ROOT points at your extracted Discourse export (see README).";
    }

    return {
      content: [{
        type: "text",
        text: JSON.stringify(out, null, 2),
      }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_top_posts
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_top_posts",
  {
    description: `Find posts directly ranked by engagement metrics — no keyword search required.

Use this when you want the most-liked, most-replied, or most-flagged posts
without applying any content filter. Unlike discourse_search, this never
falls back to FTS and always returns the true top-N posts globally or for
a specific author, topic, or category.

The "likes" metric uses the like_count from the user archive (received likes).
Most posts are by @Amm0 on forum.mikrotik.com; backfilled threads also hold
other users' replies with their real authors.

Typical use cases:
- "What are Amm0's most liked posts?" → author="Amm0", sort_by="likes"
- "Top replied posts" → sort_by="replies"
- "Posts with 5+ likes" → min_count=5, sort_by="likes"
- "My liked posts in category Containers" → author="Amm0", category="Containers"`,
    inputSchema: {
      sort_by: z.enum(["likes", "replies", "flags"]).optional().default("likes").describe("Metric to rank by (default: likes)"),
      author: z.string().optional().describe("Filter by author/source username"),
      topic_id: z.number().int().optional().describe("Filter to a single topic"),
      category: z.string().optional().describe("Filter by category substring (e.g. 'Containers', 'Scripting')"),
      min_count: z.number().int().min(0).optional().default(1).describe("Minimum value of the sort metric"),
      limit: z.number().int().min(1).max(200).optional().default(10).describe("Maximum posts to return"),
    },
  },
  async ({ sort_by, author, topic_id, category, min_count, limit }) => {
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    // Map sort_by to the correct column
    const sortField =
      sort_by === "replies" ? "COALESCE(p.reply_count, 0)"
      : sort_by === "flags" ? "COALESCE(e.flag_count, 0)"
      : "COALESCE(e.like_count, 0)";

    if (author) {
      conditions.push(`EXISTS (
        SELECT 1 FROM post_sources ps
        JOIN source_exports se ON se.id = ps.source_export_id
        WHERE ps.post_id = p.id AND lower(se.source_name) = lower(?)
      )`);
      params.push(author);
    }
    if (topic_id != null) { conditions.push("p.topic_id = ?"); params.push(topic_id); }
    if (category) { conditions.push("p.categories LIKE ?"); params.push(`%${category}%`); }
    const threshold = min_count ?? 1;
    if (threshold > 0) { conditions.push(`${sortField} >= ?`); params.push(threshold); }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    params.push(limit ?? 10);

    const rows = db.prepare(`
      SELECT
        p.id, p.topic_id, p.post_number, p.topic_title, p.url,
        p.created_at, p.categories, COALESCE(p.reply_count, 0) AS reply_count,
        (SELECT se.source_name FROM post_sources ps
         JOIN source_exports se ON se.id = ps.source_export_id
         WHERE ps.post_id = p.id ORDER BY ps.last_seen_at DESC LIMIT 1) AS author,
        COALESCE(e.like_count, 0) AS like_count,
        COALESCE(e.flag_count, 0) AS flag_count,
        COALESCE(e.visit_count, 0) AS visit_count,
        substr(COALESCE(p.raw, ''), 1, 400) AS excerpt
      FROM posts p
      LEFT JOIN vw_engagement e ON e.post_id = p.id
      ${where}
      ORDER BY ${sortField} DESC, p.created_at DESC
      LIMIT ?
    `).all(...params) as Array<{
      id: number; topic_id: number | null; post_number: number | null;
      topic_title: string | null; url: string | null; created_at: string | null;
      categories: string | null; reply_count: number; author: string | null;
      like_count: number; flag_count: number; visit_count: number; excerpt: string | null;
    }>;

    return {
      content: [{
        type: "text",
        text: JSON.stringify({ sort_by, author: author ?? null, total: rows.length, posts: rows }, null, 2),
      }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_topic_stats
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_topic_stats",
  {
    description: `Get per-topic aggregated statistics: post counts, total likes received,
total replies, and date range for each topic. Counts cover all archived posts
in each topic (imported users' posts plus backfilled replies), not just one user.

Useful for understanding which topics had the most engagement and when the
most recent activity happened.

Sort modes:
- posts: topics with the most archived posts
- likes: topics whose posts received the most total likes
- replies: topics with the most total replies
- recent: topics with the most recent activity`,
    inputSchema: {
      sort_by: z.enum(["posts", "likes", "replies", "recent"]).optional().default("likes").describe("Sort metric"),
      limit: z.number().int().min(1).max(100).optional().default(20).describe("Max topics to return"),
      category: z.string().optional().describe("Filter by category substring"),
      min_posts: z.number().int().min(1).optional().default(1).describe("Minimum number of posts in topic to include"),
    },
  },
  async ({ sort_by, limit, category, min_posts }) => {
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (category) { conditions.push("p.categories LIKE ?"); params.push(`%${category}%`); }

    const having = (min_posts ?? 1) > 1 ? `HAVING COUNT(DISTINCT p.id) >= ${min_posts}` : "";

    const orderBy =
      sort_by === "posts" ? "my_posts DESC"
      : sort_by === "replies" ? "total_replies DESC"
      : sort_by === "recent" ? "last_post DESC"
      : "total_likes DESC";

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    params.push(limit ?? 20);

    const rows = db.prepare(`
      SELECT
        p.topic_id,
        MAX(p.topic_title) AS topic_title,
        COUNT(DISTINCT p.id) AS my_posts,
        SUM(COALESCE(e.like_count, 0)) AS total_likes,
        SUM(COALESCE(p.reply_count, 0)) AS total_replies,
        MIN(p.created_at) AS first_post,
        MAX(p.created_at) AS last_post,
        MAX(p.categories) AS categories
      FROM posts p
      LEFT JOIN vw_engagement e ON e.post_id = p.id
      ${where}
      GROUP BY p.topic_id
      ${having}
      ORDER BY ${orderBy}
      LIMIT ?
    `).all(...params) as Array<{
      topic_id: number | null; topic_title: string | null;
      my_posts: number; total_likes: number; total_replies: number;
      first_post: string | null; last_post: string | null; categories: string | null;
    }>;

    return {
      content: [{
        type: "text",
        text: JSON.stringify({ sort_by, total: rows.length, topics: rows }, null, 2),
      }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_likes
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_likes",
  {
    description: `Browse posts that the archived users liked (outgoing likes from likes.csv, combined across all imported archives).

Shows which posts the user gave likes to, with topic grouping. These are
OUTGOING likes — posts the user reacted to — not likes received on own posts.

For RECEIVED likes (likes on your own posts), use discourse_top_posts with
sort_by="likes" instead.

Also returns a per-topic summary of how many posts were liked in each thread.`,
    inputSchema: {
      topic_id: z.number().int().optional().describe("Filter to likes within a specific topic"),
      limit: z.number().int().min(1).max(200).optional().default(20).describe("Max recent likes to return"),
      group_by_topic: z.boolean().optional().default(false).describe("Return topic-level summary instead of individual likes"),
    },
  },
  async ({ topic_id, limit, group_by_topic }) => {
    const deletedFilter = "(l.deleted_at IS NULL OR l.deleted_at = '')";
    const topicWhere = topic_id != null
      ? `WHERE l.topic_id = ? AND ${deletedFilter}`
      : `WHERE ${deletedFilter}`;
    const topicParams: (string | number)[] = topic_id != null ? [topic_id] : [];

    if (group_by_topic) {
      const rows = db.prepare(`
        SELECT
          l.topic_id,
          p.topic_title,
          COUNT(*) AS likes_given,
          MIN(l.created_at) AS first_like,
          MAX(l.created_at) AS last_like
        FROM likes l
        LEFT JOIN posts p ON p.topic_id = l.topic_id AND p.post_number = 1
        ${topicWhere}
        GROUP BY l.topic_id
        ORDER BY likes_given DESC
        LIMIT ?
      `).all(...topicParams, limit ?? 20) as Array<{
        topic_id: number | null; topic_title: string | null;
        likes_given: number; first_like: string | null; last_like: string | null;
      }>;

      const total = (db.prepare(
        `SELECT COUNT(*) AS c FROM likes ${topicWhere}`,
      ).get(...topicParams) as { c: number }).c;

      return {
        content: [{
          type: "text",
          text: JSON.stringify({ total_likes_given: total, topics: rows }, null, 2),
        }],
      };
    }

    const rows = db.prepare(`
      SELECT
        l.id AS like_id,
        l.post_id,
        l.topic_id,
        l.post_number,
        l.created_at AS liked_at,
        p.topic_title,
        p.url,
        p.categories,
        substr(COALESCE(p.raw, ''), 1, 200) AS post_excerpt
      FROM likes l
      LEFT JOIN posts p ON p.topic_id = l.topic_id AND p.post_number = l.post_number
      ${topicWhere}
      ORDER BY l.created_at DESC
      LIMIT ?
    `).all(...topicParams, limit ?? 20) as Array<{
      like_id: number; post_id: number | null; topic_id: number | null;
      post_number: number | null; liked_at: string | null;
      topic_title: string | null; url: string | null; categories: string | null;
      post_excerpt: string | null;
    }>;

    const total = (db.prepare(
      `SELECT COUNT(*) AS c FROM likes ${topicWhere}`,
    ).get(...topicParams) as { c: number }).c;

    return {
      content: [{
        type: "text",
        text: JSON.stringify({ total_likes_given: total, recent_likes: rows }, null, 2),
      }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_get_code_examples
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_get_code_examples",
  {
    description: `Extract fenced code blocks from forum posts, collated with source context.

Use this when you want actual scripts or configurations — not excerpts.
Unlike discourse_search (which returns text snippets), this tool returns
the verbatim code blocks from matching posts, each labelled with its
source post, topic, URL, date, and received likes.

Most posts are by @Amm0 / @Amm0Bot on forum.mikrotik.com; backfilled threads
also hold other users' replies with their real authors.

Typical use cases:
- "RouterOS scripting examples" → all scripts in code blocks, highest-liked first
- "container YAML configs" → YAML blocks from container-related posts
- topic_id from a search result → every code block in that thread
- language="routeros" → only fenced routeros blocks
- language="yaml" → only YAML configs

Tips:
- Most RouterOS scripts use plain or text-labelled fences, not routeros-labelled
- Combine query + language to narrow results
- Use discourse_search first if you don't have a topic_id yet`,
    inputSchema: {
      query: z.string().optional().describe("Search query to find relevant posts (use instead of topic_id for discovery)"),
      topic_id: z.number().int().optional().describe("Extract all code blocks from a specific topic (overrides query)"),
      language: z.string().optional().describe("Filter by code fence language tag (e.g. 'routeros', 'yaml', 'text', 'sh'). Omit for all languages."),
      limit: z.number().int().min(1).max(50).optional().default(10).describe("Max code blocks to return (default 10)"),
    },
  },
  async ({ query, topic_id, language, limit }) => {
    const result = getCodeExamples({ query, topicId: topic_id, language, limit });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// Tool: discourse_get_post
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_get_post",
  {
    description: `Retrieve a single forum post by its Discourse post ID or URL.

Use this for targeted lookups when you already have a specific post reference.
For broader discovery, use discourse_search instead.
For full thread context, use discourse_get_topic with the topic_id.`,
    inputSchema: {
      post_id: z.number().int().optional().describe("Discourse post ID"),
      url: z.string().optional().describe("Canonical post URL"),
    },
  },
  async ({ post_id, url }) => {
    if (!post_id && !url) {
      return { content: [{ type: "text", text: '{"error": "Provide post_id or url"}' }] };
    }
    const row = post_id
      ? db.prepare("SELECT * FROM posts WHERE id = ? OR discourse_post_id = ?").get(post_id, post_id)
      : db.prepare("SELECT * FROM posts WHERE url = ?").get(url ?? "");
    if (!row) {
      return { content: [{ type: "text", text: JSON.stringify({ error: "Post not found" }) }] };
    }
    return { content: [{ type: "text", text: JSON.stringify(row, null, 2) }] };
  },
);

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------

const transport = new StdioServerTransport();
await server.connect(transport);
