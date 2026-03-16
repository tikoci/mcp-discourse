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
 *   CSV_USER  — label applied to imported posts (your username)
 *               default: "amm0"
 */

import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod/v3";
import { DB_PATH, db, getDbStats, initDb } from "./db.ts";
import { runImport } from "./importer.ts";
import { exportTopicMarkdown, runQuery } from "./query.ts";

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

This is the primary tool for finding forum posts. Start here — then use
discourse_get_topic to retrieve full thread context for promising results.

Capabilities:
- Full-text search with BM25 ranking and Porter stemming
  ("configuring" matches "configuration", "configured", etc.)
- Proximity matching for compound terms ("firewall filter", "bridge port")
- Date filtering: "since 2024-01-01", "between 2023-01-01 and 2023-06-30"
- Author filtering: "posts by username"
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
    },
  },
  async ({ query, limit, sort, start, end, require_code }) => {
    // Augment the natural-language question with any structured overrides
    let q = query;
    if (sort === "likes") q = `most liked ${q}`;
    else if (sort === "recent") q = `latest ${q}`;
    else if (sort === "visits") q = `most visited ${q}`;
    else if (sort === "flags") q = `flagged ${q}`;
    if (start) q = `${q} since ${start}`;
    if (end) q = `${q} before ${end}`;
    if (require_code) q = `routeros scripts ${q}`;

    const result = runQuery(q, limit);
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
Find topic IDs from discourse_search results (the topic_id field).`,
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
// Tool: discourse_import
// ---------------------------------------------------------------------------

server.registerTool(
  "discourse_import",
  {
    description: `Import Discourse CSV exports into the local SQLite archive.

Scans CSV_ROOT for Discourse "Download My Data" export directories and upserts
their content. Already-imported files (same path + mtime + SHA1) are skipped,
so re-running is fast and safe.

You typically only need this once, or when new export data is added.
Use discourse_stats to check if data is already loaded before importing.

Note: auth_tokens and auth_token_logs are intentionally skipped for security.`,
    inputSchema: {
      force: z.boolean().optional().default(false).describe("Re-import all files even if unchanged"),
      user: z.string().optional().describe("Label to assign to imported posts (default: CSV_USER env var or 'amm0')"),
    },
  },
  async ({ force, user }) => {
    const workspaceRoot = path.resolve(import.meta.dirname, "..");
    const csvRoot = process.env.CSV_ROOT?.trim() || path.join(workspaceRoot, "exports");
    const userName = user || process.env.CSV_USER?.trim() || "amm0";

    const result = runImport({ rootPath: csvRoot, userName, force: force ?? false });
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

Shows post count, topic count, date range, source exports, and the active DB path.
Call this first to verify the archive is populated before searching.
If post_count is 0, run discourse_import to load data.`,
  },
  async () => {
    const stats = getDbStats();

    // Also grab date range
    const dateRange = db.prepare(
      "SELECT MIN(created_at) AS earliest, MAX(created_at) AS latest FROM posts",
    ).get() as { earliest: string | null; latest: string | null };

    const sources = db.prepare(
      "SELECT source_name, COUNT(DISTINCT post_id) AS post_count FROM post_sources ps JOIN source_exports se ON se.id = ps.source_export_id GROUP BY source_name ORDER BY post_count DESC",
    ).all() as Array<{ source_name: string; post_count: number }>;

    return {
      content: [{
        type: "text",
        text: JSON.stringify({ ...stats, date_range: dateRange, sources }, null, 2),
      }],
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
      ? db.prepare("SELECT * FROM posts WHERE id = ?").get(post_id)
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
