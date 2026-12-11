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

## Scope

This is a **working reference implementation**, not a general-purpose product. It
archives [forum.mikrotik.com](https://forum.mikrotik.com) for two accounts:

- **@Amm0** — a personal account.
- **@Amm0Bot** — an account agents use to post to the forum. Skills for posting
  as @Amm0Bot are planned; this archive is the "read" half of that loop.

The forum URL, default watched categories, and RouterOS-flavored query
expansion are MikroTik-specific. Other Discourse users can adapt it, but the
main value is as a concrete, end-to-end example of the SQLite-as-RAG pattern
described in [DESIGN.md](DESIGN.md).

## Getting the code

You can install this repo via the GitHub MCP registry or by cloning/downloading it directly.

```bash
# Clone (recommended)
git clone https://github.com/tikoci/mcp-discourse.git
cd mcp-discourse

# OR, if you downloaded a ZIP
# unzip mcp-discourse.zip
# cd mcp-discourse
```

## Requirements

- [Bun](https://bun.sh) runtime (v1.0+)
- A Discourse "Download My Data" CSV export

## Installing from GitHub MCP Registry (Copilot, Claude, etc.)

When users "install" from the GitHub MCP registry, the repo is cloned to a local cache and the MCP server is launched from that checkout. That means:

- **The working directory may be read-only** (so the default `./discourse.sqlite` is not a safe place to store data).
- You should store your SQLite DB and extracted export files in a writable location (e.g. under your home directory).

### Recommended setup (per-user data folder)

```bash
export DB_PATH="$HOME/.local/share/mcp-discourse/discourse.sqlite"
export CSV_ROOT="$HOME/.local/share/mcp-discourse/exports"
```

After installing from the registry, open a terminal in the checked-out repo and run:

```bash
bun install
bun run import -- --root "$CSV_ROOT" --user your-username
```

Then start the MCP server:

```bash
bun run start
```

✅ If `discourse_stats` reports `post_count: 0`, re-run the import (see "No data yet?" below) or verify that `CSV_ROOT` points to the directory containing your extracted CSVs.

## Quick Start

### 1. Install dependencies

```bash
bun install
```

### 2. Extract your Discourse export (from the ZIP)

Download your data from your Discourse forum (Preferences → Account → Download All).
The export comes as a ZIP file (e.g. `download.zip`). Unzip it to a directory you can point the importer at.

For example:

```bash
unzip download.zip -d export
```

The extracted folder should contain these files (usually under the root of the archive):

```
export/
  user_archive.csv
  likes.csv
  visits.csv
  badges.csv
  bookmarks.csv
  category_preferences.csv
  preferences.json
```

If the ZIP creates a nested folder (e.g. `download/`), point the importer at the folder that contains the CSVs.

### 3. Import the data

```bash
bun run import -- --root export --user your-username
```

Or use environment variables (recommended for MCP registry installs):

```bash
export DB_PATH="$HOME/.local/share/mcp-discourse/discourse.sqlite"
export CSV_ROOT="$HOME/.local/share/mcp-discourse/exports"
export CSV_USER="your-username"

bun run import
```

The import is idempotent — re-running skips files that haven't changed (based on
path + mtime + SHA1), and `--force` re-imports update rows in place rather than
duplicating them. Per-account activity (`visits`, `badges`) is keyed by the
`--user` label (case-insensitive), so keep labels consistent across imports.
Exports with or without a UTF-8 BOM (Discourse began adding one in Dec 2026)
both import correctly.

To archive **multiple users**, import each export with its own label — posts,
likes, and bookmarks accumulate in the same DB, and the thread backfill covers
the union of everyone's topics:

```bash
bun run import -- --root export-amm0 --user Amm0
bun run import -- --root export-amm0bot --user Amm0Bot
```

Watched categories (Announcements id `5`, 3rd Party Tools id `24`) backfill
automatically on every import, so release notes, commentary, and community
tools stay searchable even with no posts of your own there. Trim with a
per-category date (`--fetch-categories "5:2025-10-22,24"`), a global
`--category-since`, or `--category-limit`; `--no-fetch-categories` skips.
A listed topic is re-fetched only when it is new or its post count differs from
the cached copy, so a category refresh is quick
(`--no-fetch-threads --fetch-categories 24` takes seconds).

After the CSV ingest, the importer backfills the **full thread for every topic
you've posted in** (live `forum.mikrotik.com` fetch, cached 24h in
`topic_fetches`). The CSV export only holds your own posts; backfill is what
pulls in other users' replies, and everything lands in the FTS index — so
search covers whole conversations, not just your side of them. Fresh-cached
topics are skipped, so repeat imports stay fast. Two things to know:

- **First backfill is slow.** ~2,500 topics at ~2 requests/second means 30+
  minutes. Chunk it with `--thread-limit 100` (or `THREAD_LIMIT=100`) across
  runs, or skip it with `--no-fetch-threads` / `FETCH_THREADS=0`.
- **Bot login (optional).** Without credentials, fetches run anonymously and
  private messages stay limited to the CSV export. With `FORUM_BOT_USER` +
  `FORUM_BOT_PASSWORD` in a local `.env` (gitignored — never commit it), live
  fetches authenticate as the bot for higher rate limits and bot-visible
  content. Login failures warn and fall back to anonymous.

### 🚨 No data yet?

If `discourse_stats` shows `post_count: 0`, the MCP server is running but has not loaded any exports yet. This usually means:

- The export files are not in the directory pointed to by `CSV_ROOT`, or
- The server is using a different `DB_PATH` than you expect (e.g., when installed from the MCP registry).

**Fix it**:
1. Confirm your export is extracted into the directory pointed to by `CSV_ROOT`.
2. Re-run the importer:

```bash
bun run import
```

3. Re-run `discourse_stats` from your LLM/assistant (or in a terminal if you’re using a CLI host) to confirm `post_count` is now > 0.

### 4. Register the MCP server

Once the server is running, you can verify it from your LLM by calling `discourse_stats` (e.g., ask "run discourse_stats").


#### VS Code / GitHub Copilot

Add to your `.vscode/mcp.json`:

```json
{
  "servers": {
    "mcp-discourse": {
      "command": "bun",
      "args": ["run", "start"],
      "cwd": "${workspaceFolder}",
      "env": {
        "DB_PATH": "${workspaceFolder}/discourse.sqlite",
        "CSV_USER": "Amm0"
      }
    }
  }
}
```

> Tip: When you install via the GitHub MCP registry, the checkout directory may not be writable. If you are following the per-user setup above, override `DB_PATH` (and optionally `CSV_ROOT`) to point at a location you control.

#### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS)
or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "mcp-discourse": {
      "command": "bun",
      "args": ["run", "start"],
      "cwd": "/absolute/path/to/mcp-discourse",
      "env": {
        "DB_PATH": "/absolute/path/to/discourse.sqlite"
      }
    }
  }
}
```

> Tip: Use an absolute writable path for `DB_PATH` when running from the MCP registry (e.g. `~/.local/share/mcp-discourse/discourse.sqlite`).

## Publishing (GitHub MCP registry)

**Not published yet.** The repo is local-only today; `package.json` and `LICENSE`
already target `github.com/tikoci/mcp-discourse` (MIT). Nothing private is tracked —
the DB, CSV exports, and `.env` (bot credentials) are gitignored and have never
been committed — and the @Amm0 / @Amm0Bot handles in code and docs are intended
to stay. When it is published:

1. Push to `tikoci/mcp-discourse`.
2. Keep root `mcp.json` (registry/non-VS Code hosts) and `.vscode/mcp.json`
   committed with the correct `command`, `args`, and `cwd`.
3. Users then run `bun install` + `bun run start` from the checkout, or follow
   their MCP host's registry flow (see "Installing from GitHub MCP Registry").

## @Amm0Bot skills

`.agents/skills/` holds the skills agents follow when drafting forum posts as
@Amm0Bot (`.claude/skills` links to it; other projects can symlink the directory):

| Skill | Covers |
|-------|--------|
| `amm0bot` | Voice, bot disclosure and sign-off, exact-text approval, drafts in `forum/<thread>/` |
| `amm0bot-forum-format` | forum.mikrotik.com markup: `routeros` fences, `[graphviz]` (with a style reference), `[details]`, quotes, tables, images |
| `amm0bot-annals` | "Amm0's Annals of 3rd Party Tools" (topic 274902): `forum/annals/annals.json` → `bun run annals` |

The skills use this repo's MCP tools to ground drafts in prior threads and in
Amm0Bot's own posts. Agents draft; Amm0 approves the exact text and posts.

## MCP Tools

The server exposes tools designed for a search → drill-down → source export
workflow:

### `discourse_stats`

Check database health. Call this first to verify data is loaded.

```
→ { post_count: 2847, topics: 412, date_range: { earliest: "2021-03-01", latest: "2025-12-15" }, ... }
```

### `discourse_search`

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
| `bookmarked` | boolean | false | Only search posts in bookmarked topics/posts |

**Query language features** (embedded in natural language):

- Date ranges: *"posts since 2024-01-01"*, *"between 2023-01-01 and 2023-06-30"*
- Author filter: *"posts by username"*
- Sort modes: *"most liked"*, *"recent"*, *"most visited"*
- Quoted phrases: *'"firewall filter"'*
- Code filter: *"routeros scripts about VLANs"*
- Bookmark filter: *"my bookmarked tikbook posts"*

**Returns** ranked posts with:

- `excerpt` — match-aware snippet with `**highlighted**` terms
- `topic_id` — for drill-down with `discourse_get_topic`
- Engagement signals: `like_count`, `reply_count`, `visit_count`
- `relevance_score` — BM25 score (lower = more relevant)

### `discourse_get_topic`

Get the full text of a forum thread as Markdown. Use after search to read the
locally cached/imported conversation. For structured JSON and live fetching, use
`discourse_get_thread`.

**Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `topic_id` | number | Discourse topic ID (from search results) |

### `discourse_get_thread`

Retrieve a complete thread as structured JSON. This tool can live-fetch public
`forum.mikrotik.com` topics with Discourse's JSON API, cache them in SQLite for
24 hours, and return full context even when the personal CSV export only had one
post from the thread.

**Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `topic_id` | number | — | Discourse topic ID |
| `post_id` | number | — | Discourse post ID; resolved to its containing topic |
| `url` | string | — | Forum topic/post URL |
| `fetch_live` | boolean | true | Fetch/cache from `forum.mikrotik.com` when needed |
| `refresh` | boolean | false | Bypass the 24h cache and re-fetch |
| `detail` | string | `full` | `full` (all four body views), `compact` (metadata+excerpt, for discovery), or `raw` (one complete Markdown body per post) |

Returns topic metadata, cache/fetch status, a `coverage` block (`expected_posts`,
`returned_posts`, `missing_post_numbers`, `complete` — check it before trusting
a thread is whole; `complete` is `null` when completeness can't be determined
and `false` means forum-known posts are missing), matching bookmarks,
chronological posts, and code block metadata. Code blocks include both the
original fence language and a detected language; RouterOS-shaped blocks are
marked `routeros` to support downstream tikbook/test-corpus generation. Author
names resolve for every post, including backfilled replies. Prefer `compact`
to find which posts matter, then `raw` to read them fully without the
duplicate HTML/text views.

### `discourse_bookmarks`

Browse and search bookmarks from `bookmarks.csv`. This is the best entry point
for prompts such as "fetch my bookmarked tikbook thread" because it resolves
bookmarked topics/posts and can hydrate missing threads on demand.

**Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `query` | string | — | Filter bookmarks by metadata or cached/fetched content |
| `limit` | number | 20 | Maximum bookmarks to return |
| `fetch_missing` | boolean | true | Live-fetch unresolved bookmarked topics/posts |
| `refresh` | boolean | false | Bypass the 24h cache when fetching |
| `include_thread` | boolean | false | Include full structured thread JSON |
| `type` | string | all | `all`, `topic`, or `post` |

### `discourse_get_post`

Retrieve a single post by ID or URL.

**Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `post_id` | number | Discourse post ID |
| `url` | string | Canonical post URL |

### `discourse_import`

Import or re-scan Discourse CSV exports, then backfill full threads. Re-running
is cheap (unchanged files and fresh-cached threads are skipped), so run it again
whenever new export data arrives.

**Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `force` | boolean | false | Re-import all files even if unchanged (also re-fetches cached threads) |
| `fetch_threads` | boolean | true | Backfill full threads for every posted-in topic |
| `thread_limit` | number | 0 (no limit) | Max threads to fetch; small numbers chunk the first backfill |
| `fetch_categories` | string | `5,24` | Category spec to backfill regardless of posted-in topics; empty disables |
| `category_since` | string | — | Fallback since-date for categories without their own |
| `category_limit` | number | 0 (no limit) | Max topics per category |

Note: imports via this tool label CSV posts with the server's `CSV_USER`.
To import a *different* user's archive, use the CLI with an explicit label
(`bun run import -- --root <dir> --user <name>`).

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DB_PATH` | `./discourse.sqlite` (or `~/.local/share/mcp-discourse/discourse.sqlite` when the repo is not writable) | Path to SQLite database |
| `CSV_ROOT` | `exports` | Directory containing Discourse exports folders |
| `CSV_USER` | `Amm0` (MCP server) / `amm0` (CLI) | Account label for imported rows; per-account tables match it case-insensitively |
| `FORUM_BOT_USER` | — | Forum bot username; enables authenticated live fetches (see below) |
| `FORUM_BOT_PASSWORD` | — | Forum bot password (keep in local `.env`, never commit) |
| `FETCH_THREADS` | `1` | `0` disables the import-time full-thread backfill |
| `THREAD_LIMIT` | `0` (no limit) | Max threads to backfill per import; small numbers chunk the first backfill |
| `FETCH_CATEGORIES` | `5,24` | Category spec backfilled regardless of posted-in topics, e.g. `5:2025-10-22,24`; empty disables |
| `CATEGORY_SINCE` | — | Fallback since-date for categories without their own (narrow Announcements to the last year, e.g. `2025-10-22`) |
| `CATEGORY_LIMIT` | `0` (no limit) | Max topics per category |

> Tip: For a clean “per-user” install, store the DB under your home directory (e.g. `~/.local/share/mcp-discourse/discourse.sqlite` on Linux/macOS). This keeps the data separate from the repo/zip folder.
>
> ```bash
> export DB_PATH="$HOME/.local/share/mcp-discourse/discourse.sqlite"
> export CSV_ROOT="$HOME/.local/share/mcp-discourse/export"
> ```
>
> On Windows, use a similar path under `%LOCALAPPDATA%`.

## How Search Works

The search pipeline:

1. **Parse** the natural language query — extract dates, authors, sort mode
2. **Tokenize** remaining terms — strip stop words, detect quoted phrases
3. **Detect compound terms** — e.g., "firewall" + "filter" → `NEAR("firewall" "filter", 5)`
4. **Build FTS5 query** — combine with AND; auto-retry with OR if no results
5. **Apply structured filters** — dates, author, code, and bookmark scope
6. **Execute** — JOIN FTS results with engagement data, rank by BM25
7. **Extract snippets** — `snippet()` returns match-context excerpts

The FTS5 index uses Porter stemming, so "configuring" matches "configuration",
"configured", etc. Prefix wildcards are added automatically.

For architecture details and the SQL-as-RAG pattern, see [DESIGN.md](DESIGN.md).

## CLI Usage

The import can also be run directly from the command line:

```bash
bun run import -- [--root <path>] [--user <name>] [--force]
  [--fetch-threads] [--no-fetch-threads] [--thread-limit <n>]
  [--fetch-categories <spec>] [--no-fetch-categories]
  [--category-since <date>] [--category-limit <n>]
```

## Development

```bash
bun run typecheck   # TypeScript type-check
bun run lint        # Biome lint + format check
bun test            # Anchor tests (isolated :memory: DB, no network)
bun run start       # Start MCP server (stdio transport)
```

## License

MIT — see [LICENSE](LICENSE).
