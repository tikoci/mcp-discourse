# mcp-discourse

An MCP server that turns Discourse forum CSV exports into a searchable SQLite
archive with full-text search, accessible to LLM agents (GitHub Copilot, Claude,
etc.) via the [Model Context Protocol](https://modelcontextprotocol.io).

## What it does

Discourse's "Download My Data" feature exports your posts, likes, bookmarks, and
other activity as CSV files. This tool ingests those CSVs into a local SQLite
database with FTS5 full-text indexing, then exposes it as MCP tools so your AI
coding assistant can search your forum history.

**The pattern:** CSV → SQLite + FTS5 → MCP → LLM agent

This gives the agent BM25-ranked search with Porter stemming, proximity matching,
and snippet excerpts — significantly better than pasting raw text or grepping files.

## Requirements

- [Bun](https://bun.sh) runtime (v1.0+)
- A Discourse "Download My Data" CSV export

## Quick Start

### 1. Install dependencies

```bash
cd tool/mtforum   # or wherever you cloned this
bun install
```

### 2. Place your Discourse export

Download your data from your Discourse forum (Preferences → Account → Download All).
Extract the archive into a directory:

```
.local/sqlkb/mtforum/
  your-export-folder/
    user_archive.csv
    likes.csv
    visits.csv
    badges.csv
    bookmarks.csv
    category_preferences.csv
    preferences.json
```

### 3. Import the data

```bash
bun run import -- --root .local/sqlkb/mtforum --user your-username
```

Or use environment variables:
```bash
DB_PATH=./forum.sqlite CSV_ROOT=./exports CSV_USER=myname bun run import
```

The import is idempotent — re-running skips files that haven't changed
(based on path + mtime + SHA1).

### 4. Register the MCP server

#### VS Code / GitHub Copilot

Add to your `.vscode/mcp.json`:

```json
{
  "servers": {
    "mcp-discourse": {
      "command": "bun",
      "args": ["run", "start"],
      "cwd": "${workspaceFolder}/tool/mtforum",
      "env": {
        "DB_PATH": "${workspaceFolder}/.local/sqlkb/mtforum/forum.sqlite"
      }
    }
  }
}
```

#### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS)
or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "mcp-discourse": {
      "command": "bun",
      "args": ["run", "start"],
      "cwd": "/absolute/path/to/tool/mtforum",
      "env": {
        "DB_PATH": "/absolute/path/to/.local/sqlkb/mtforum/forum.sqlite"
      }
    }
  }
}
```

## MCP Tools

The server exposes five tools designed for a search → drill-down workflow:

### `mtforum_stats`

Check database health. Call this first to verify data is loaded.

```
→ { post_count: 2847, topics: 412, date_range: { earliest: "2021-03-01", latest: "2025-12-15" }, ... }
```

### `mtforum_search`

Primary search tool. Accepts natural language queries with optional structured
filters.

**Parameters:**
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `query` | string | (required) | Natural language search question |
| `limit` | number | 8 | Max posts to return (1–200) |
| `sort` | string | relevance | `relevance`, `likes`, `recent`, `visits`, `flags` |
| `start` | string | — | Filter posts on/after this date (YYYY-MM-DD) |
| `end` | string | — | Filter posts on/before this date (YYYY-MM-DD) |
| `require_code` | boolean | false | Only return posts with RouterOS code blocks |

**Query language features** (embedded in natural language):
- Date ranges: *"posts since 2024-01-01"*, *"between 2023-01-01 and 2023-06-30"*
- Author filter: *"posts by username"*
- Sort modes: *"most liked"*, *"recent"*, *"most visited"*
- Quoted phrases: *'"firewall filter"'*
- Code filter: *"routeros scripts about VLANs"*

**Returns** ranked posts with:
- `excerpt` — match-aware snippet with `**highlighted**` terms
- `topic_id` — for drill-down with `mtforum_get_topic`
- Engagement signals: `like_count`, `reply_count`, `visit_count`
- `relevance_score` — BM25 score (lower = more relevant)

### `mtforum_get_topic`

Get the full text of a forum thread as Markdown. Use after search to read the
complete conversation.

**Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `topic_id` | number | Discourse topic ID (from search results) |

### `mtforum_get_post`

Retrieve a single post by ID or URL.

**Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `post_id` | number | Discourse post ID |
| `url` | string | Canonical post URL |

### `mtforum_import`

Import or re-scan Discourse CSV exports. Usually only needed once.

**Parameters:**
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `force` | boolean | false | Re-import all files even if unchanged |
| `user` | string | (env) | Label to assign to imported posts |

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DB_PATH` | `.local/sqlkb/mtforum/forum.sqlite` | Path to SQLite database |
| `CSV_ROOT` | `.local/sqlkb/mtforum` | Directory containing Discourse export folders |
| `CSV_USER` | `amm0` | Default username label for imported posts |

## How Search Works

The search pipeline:

1. **Parse** the natural language query — extract dates, authors, sort mode
2. **Tokenize** remaining terms — strip stop words, detect quoted phrases
3. **Detect compound terms** — e.g., "firewall" + "filter" → `NEAR("firewall" "filter", 5)`
4. **Build FTS5 query** — combine with AND; auto-retry with OR if no results
5. **Execute** — JOIN FTS results with engagement data, rank by BM25
6. **Extract snippets** — `snippet()` returns match-context excerpts

The FTS5 index uses Porter stemming, so "configuring" matches "configuration",
"configured", etc. Prefix wildcards are added automatically.

For architecture details and the SQL-as-RAG pattern, see [DESIGN.md](DESIGN.md).

## CLI Usage

The import can also be run directly from the command line:

```bash
bun run import-cli.ts [--root <path>] [--user <name>] [--force]
```

## Development

```bash
bun run typecheck   # TypeScript type-check
bun run start       # Start MCP server (stdio transport)
```

## License

See the repository [LICENSE](../../LICENSE) file.
