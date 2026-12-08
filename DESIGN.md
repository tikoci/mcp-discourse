# SQLite FTS5 as LLM Retrieval — Design Notes

> **Audience:** LLM agents working on this codebase or adapting this pattern elsewhere.
> This document explains _why_ the architecture works, where it breaks down,
> and SQLite-specific techniques that make small-dataset retrieval practical
> without embeddings or vector stores.
>
> **Scope:** a working reference implementation for two forum.mikrotik.com accounts
> (@Amm0, @Amm0Bot — see [Archive Identity](#archive-identity)), not a clone-and-go
> product. The pattern generalizes; the configuration deliberately does not.

## The Problem This Solves

An LLM needs to answer questions about a corpus (here: Discourse forum posts) that
is too large to fit in a context window. The options, roughly ordered by complexity:

| Approach | Effort | Quality | When it breaks |
|----------|--------|---------|----------------|
| Paste raw text / CSV into context | Zero | Poor — floods context, no relevance signal | > ~50 KB of source data |
| `grep` / ripgrep over files | Low | Exact-match only, no ranking, no structure | Any semantic query; returns lines not documents |
| SQLite + `LIKE '%term%'` | Low | Scans every row, no ranking, slow on large text | > ~10K rows with large text columns |
| **SQLite + FTS5** | Moderate | Inverted index, BM25 ranking, sub-millisecond | When queries need semantic understanding (synonyms, paraphrase) |
| Vector embeddings (pgvector, etc.) | High | Semantic similarity | Small datasets where lexical match already works fine |

This project sits in the **FTS5 row** — the practical middle ground between "just
grep it" and "deploy a vector database." For domain-specific technical corpora where
users and content share precise terminology (commands, protocol names, feature names),
lexical matching with stemming delivers ~90% of embedding quality with a fraction of
the infrastructure.

This is the **SQL-as-RAG** pattern: use SQLite's built-in full-text search as the
retrieval layer for retrieval-augmented generation, exposed over MCP so any LLM
client can use it. The pattern is repeatable for any CSV/JSON/tabular dataset in
the 1K–500K document range.

## How FTS5 Works — Mental Model

Think of FTS5 as the index at the back of a textbook, maintained automatically.

**Without FTS5:** To find posts mentioning "bridge", SQLite scans every row:
```sql
SELECT * FROM posts WHERE raw LIKE '%bridge%';  -- full table scan, no ranking
```

**With FTS5:** SQLite maintains a reverse index mapping `"bridge" → [row 42, 817, 2031]`.
The lookup is O(1) on the index, not O(n) on the table:
```sql
SELECT * FROM post_fts WHERE post_fts MATCH 'bridge';  -- instant, ranked
```

### External Content Tables

This project uses an **external content** FTS table:
```sql
CREATE VIRTUAL TABLE post_fts USING fts5(
    raw, cooked, topic_title,
    content='posts',
    content_rowid='id',
    tokenize='porter unicode61'
);
```

FTS5 doesn't store a second copy of the text — it only stores the inverted index
and reads the actual content from `posts` when needed. Triggers keep the index
in sync on INSERT/UPDATE/DELETE. This matters for storage: the index is much
smaller than the source text.

### Tokenization and Stemming

The tokenizer controls how text is split into searchable terms.
This project uses `porter unicode61` — Porter stemming over Unicode word boundaries:

```sql
-- "configuring" and "configuration" both stem to "configur" and match each other
tokenize='porter unicode61'
```

**Porter stemming is the single highest-impact setting for LLM retrieval quality.**
Without it, you're doing exact-word matching — better than grep, but not by as
much as you'd expect. With it, you get morphological matching for free.

Tokenizer options in FTS5:

| Tokenizer | What it does | When to use |
|-----------|-------------|-------------|
| `unicode61` (default) | Word boundaries, case folding | Exact term matching |
| `porter unicode61` | Stemming + word boundaries | **General-purpose search — use this** |
| `trigram` | 3-character sliding window | Substring matching, typo tolerance |
| `porter unicode61 trigram` | Not valid — pick one pipeline | — |

> `trigram` enables `LIKE`-style substring search on the FTS index, but produces
> much larger indexes and loses word-boundary awareness. Use it for autocomplete
> or "did you mean" features, not for document retrieval.

## BM25 Ranking

FTS5's `bm25()` function scores documents by relevance using the same algorithm
as traditional search engines. It considers:

- **Term frequency (TF):** More occurrences of the search term → higher score
- **Inverse document frequency (IDF):** Rare terms score higher than common ones
- **Document length normalization:** A short post mentioning "VLAN" once ranks
  higher than a long post mentioning it once among thousands of other words

```sql
SELECT *, bm25(post_fts, 2.0, 0.5, 3.0) AS rank
FROM post_fts
WHERE post_fts MATCH 'vlan bridge'
ORDER BY rank;  -- lower is better (negative scores)
```

The `bm25()` arguments are per-column weights. In this project:
- `raw` = 2.0 (post content, primary signal)
- `cooked` = 0.5 (HTML rendering, mostly redundant with raw)
- `topic_title` = 3.0 (title match is a strong relevance signal)

## FTS5 Query Syntax

FTS5 has a query language that goes well beyond simple term matching:

### Boolean operators
```sql
'vlan AND bridge'          -- both terms must appear
'vlan OR bridge'           -- either term
'vlan NOT wireless'        -- vlan but not wireless
```

### Phrase matching
```sql
'"firewall filter"'        -- exact phrase, in order
```

### Prefix matching
```sql
'config*'                  -- matches configure, configuration, configured, ...
```

> With porter stemming, prefix matching is additive: `config*` matches the
> stemmed form `configur` plus any prefix extensions. Bare words already get
> stemmed, so `configuring` matches `configuration` without wildcards. The
> query planner adds `*` to all bare terms for extra coverage.

### Column filters
```sql
'topic_title:vlan'                    -- only match in the title column
'topic_title:vlan AND raw:bridge'     -- title says vlan, body mentions bridge
```

### NEAR queries — proximity matching

This is one of the more useful features for technical content:

```sql
NEAR("firewall" "filter", 5)     -- terms within 5 tokens of each other
NEAR("ip" "address" "pool", 10)  -- three terms within 10 tokens
```

Why this matters: a post that mentions "firewall" in paragraph 1 and "filter"
in paragraph 12 is probably not about firewall filter rules. A post with
"firewall filter" within 5 tokens almost certainly is. For technical forums
where compound terms matter ("bridge port", "ip route", "system scheduler"),
NEAR queries are more precise than AND.

The query planner (`query.ts`) automatically detects known compound technical
terms (from a built-in dictionary) and emits NEAR() expressions. For example,
a query containing "firewall" and "filter" becomes `NEAR("firewall" "filter", 5)`
instead of `firewall* AND filter*`.

### snippet() — context-aware excerpts

Instead of truncating the first N characters of a post, `snippet()` returns
text surrounding the matching terms:

```sql
SELECT snippet(post_fts, 0, '**', '**', '…', 40) AS excerpt
FROM post_fts WHERE post_fts MATCH 'vlan';
-- Returns: "…configured the **VLAN** on the bridge interface and set…"
```

Arguments: `snippet(table, column_index, before_mark, after_mark, ellipsis, max_tokens)`

This is significantly better for LLM consumption than a blind truncation because
the LLM sees the matching context, not the post's preamble. The query pipeline
uses `snippet()` for all FTS queries and falls back to truncation only for
non-FTS queries (e.g., pure date/author filters without search terms).

### highlight() — inline term marking

Similar to snippet but returns the full text with matches marked:

```sql
SELECT highlight(post_fts, 0, '**', '**') AS marked_text
FROM post_fts WHERE post_fts MATCH 'vlan';
```

Less useful for LLM retrieval (too verbose), but good for UI display.

## The NL → SQL Pipeline

The key architectural decision in this project is the query planner in `query.ts`:

```
Natural language question
    → extract date ranges, author filters, sort signals
    → extract search terms (strip stop words)
    → detect compound terms → NEAR() expressions
    → build FTS5 MATCH expression (remaining terms as AND)
    → execute ranked SQL query with snippet() excerpts
    → return top-K results with engagement metrics
```

This pipeline means the MCP tool caller (the LLM) asks a plain English question
and gets back a small, ranked, structured result. The query planner handles
the translation. Key signals it extracts:

- **Date ranges:** "since 2024-01-01", "between X and Y", "in 2023"
- **Author filters:** "posts by amm0", "from username"
- **Sort mode:** "most liked", "recent", "most visited", "controversial"
- **Code filter:** "routeros scripts", "code blocks", "examples"
- **Result limit:** "top 5", "show 20"

### The OR Fallback

When an AND query returns zero results, the planner retries with OR. This
handles the case where the user's terms are individually relevant but don't
co-occur in any single post. The fallback is flagged in the result so the
caller knows the results are broader than requested.

## MCP Tool Design for LLM Agents

The MCP tools are designed with a deliberate workflow in mind:

1. **`discourse_stats`** — Check database health first. If post_count is 0,
   the agent knows to call import before searching.
2. **`discourse_search`** — Primary discovery. Returns ranked excerpts with
   `**highlighted**` terms so the agent can assess relevance without reading
   full posts. Each result includes `topic_id` for drill-down.
3. **`discourse_get_topic`** — Full thread context. After search identifies
    relevant topics, this returns the complete conversation in Markdown —
    useful for understanding locally cached/imported multi-post discussions.
4. **`discourse_get_thread`** — Structured full-thread JSON. Accepts a topic ID,
   post ID, or forum URL, live-fetches public `forum.mikrotik.com` JSON when
   needed, caches the response in SQLite, and returns posts with raw/cooked
   content, bookmark matches, cache status, code block metadata, a `coverage`
   block, and an optional compact `detail` mode.
5. **`discourse_bookmarks`** — Bookmark discovery. Searches `bookmarks.csv`
   rows, resolves bookmarked posts/topics, and can hydrate missing threads on
   demand so bookmarked context is available without bulk ETL.
6. **`discourse_get_code_examples`** — Code extraction. Accepts the same query
    as discourse_search but returns verbatim fenced code blocks (with source
    context) instead of text excerpts. Use when you want actual scripts to
    reuse, not a summary. Accepts a `topic_id` to extract every code block
    from a specific thread, or a `language` filter for YAML/routeros/sh blocks.
7. **`discourse_get_post`** — Targeted lookup by ID or URL when a specific
    post reference is already known.
8. **`discourse_top_posts`** — Ranked by like/visit/flag count. Useful for
    "what are the most-referenced RouterOS tricks" style queries.
9. **`discourse_import`** — CSV loading plus thread and watched-category
   backfill. Re-runs are cheap (unchanged files + fresh-cached threads are
   skipped); `thread_limit` chunks the first backfill, `fetch_threads=false`
   disables it, and `fetch_categories` controls the category watchlist.

The tool descriptions are written as instructions to the calling LLM, not
just API docs. They explain _when_ to use each tool and how they relate:
"Start with search, then drill down with get_topic."

### Structured overrides vs. NL parsing

The search tool accepts both natural language (parsed by the query planner)
and structured parameters (`sort`, `start`, `end`, `require_code`). The
structured params override NL parsing for cases where the calling agent
already has structured context. This dual interface lets the agent choose
efficient or quick natural-language usage.

### Live thread cache and bookmark hydration

The personal Discourse export is incomplete by design: each export contains its
user's posts, bookmarks, likes, and visits, but not every reply by other users.
`discourse_get_thread` fills that gap by calling the public Discourse JSON API:

```text
GET https://forum.mikrotik.com/t/{topic_id}.json?include_raw=1
GET https://forum.mikrotik.com/t/{topic_id}/posts.json?post_ids[]=...
GET https://forum.mikrotik.com/posts/{post_id}.json?include_raw=1
```

Fetched topics are cached in `topic_fetches` with the complete JSON payload,
fetch timestamp, title/slug, post counts, and source URL. Fetched posts are
upserted into `posts` with `live_fetch=1`, `author_username`, and
`discourse_post_id`. The separate `discourse_post_id` is important because
CSV export row IDs can differ from live forum post IDs, while `bookmarks.csv`
uses the live Discourse IDs.

### Thread reading contracts

Three rules keep thread consumers honest:

- **One author resolver.** Display attribution goes through `resolvePostAuthor`
  (live `author_username` → CSV import label → `"unknown"`) in both
  `exportTopicMarkdown` and `getTopicThread`. The Markdown export previously
  read only the CSV label and printed "unknown" for backfilled replies.
- **Explicit coverage.** `getTopicThread` compares the cached stream ID list
  against locally present posts and returns `coverage: { expected_posts,
  returned_posts, missing_post_numbers, complete }` (`computeThreadCoverage`).
  Completeness is decided by post IDs, not by number mapping — an ID with no
  known number still counts as missing. `complete=false` means forum-known
  posts are absent; `complete=null` means there is no stream to compare
  against, i.e. unknown, never silently true. Re-fetch or qualify conclusions
  in either non-true case.
- **Reading modes.** Full posts carry `raw`, `cooked`, `cooked_text`, and
  `excerpt` — four views of the same content (~3x the bytes). `detail:
  "compact"` (`toCompactPost`) keeps metadata + excerpt + code blocks for
  discovery, but excerpts truncate (~400 chars), so it must not stand in for
  reading. `detail: "raw"` (`toRawPost`) keeps one complete body — the raw
  Markdown — without the duplicate HTML/text views, for economical full
  reading. The default stays `full` for backward compatibility.

The default cache TTL is 24 hours. Callers can pass `refresh=true` to re-fetch.
`discourse_bookmarks` uses the same fetch/cache layer to hydrate bookmarked
threads lazily, capped to the requested result set rather than prepopulating all
bookmarks during import.

### Import-time thread backfill

The import pipeline (`runImport`) backfills the full conversation for every
non-PM topic in `posts` after the CSV ingest, via `backfillThreads` in
`src/discourse.ts`. Rationale: each CSV export only holds its own user's
posts, so without backfill, search covers one side of every conversation.
Backfilled posts are upserted with `live_fetch=1` and their real
`author_username`, and flow into `post_fts` through the existing triggers —
no schema or query changes needed for them to become searchable.

Fresh-cached topics are skipped (`planThreadBackfill`), so steady-state
re-imports cost ~zero network. The first backfill is the expensive one
(~2.5k topics, sequential with a 500ms politeness delay); `threadLimit`
chunks it across runs and `fetchThreads=false` (`FETCH_THREADS=0`,
`--no-fetch-threads`) disables it. Fetch failures are warnings, never import
errors. `--force` re-imports also re-fetch cached threads (`refresh=true`).

Backfilled rows intentionally use auto rowids for the local `id` primary key,
with the forum post ID in `discourse_post_id`: CSV rows also use auto rowids
(`user_archive.csv` has no `id` column), so claiming forum IDs as local IDs
collides (`UNIQUE constraint failed: posts.id`). Every post lookup already
checks `id OR discourse_post_id`, so both namespaces resolve.

### CSV ingest idempotency

Files are skipped when path + mtime + SHA-1 match `imports`; `--force` bypasses
that, so every table also needs a natural key or re-imports duplicate rows:

| Table | Key | Notes |
|-------|-----|-------|
| `likes`, `flags` | Discourse `id` (globally unique) | `INSERT OR IGNORE` |
| `bookmarks` | `(bookmarkable_id, bookmarkable_type)` | `INSERT OR REPLACE` |
| `visits` | `(source_user COLLATE NOCASE, visited_at)` | upsert — the export-day row is partial and grows |
| `badges` | `(source_user COLLATE NOCASE, badge_id, granted_at)` | upsert |
| `posts` | `(topic_id, post_number)`, then `url`, or `id` when no url (`queued_posts.csv`) | `upsertPost` upsert; live rows win url/title |

`visits` and `badges` are per-account data with no account in the CSV, so the
import's `--user` label is stored as `source_user` (@Amm0 and @Amm0Bot visit on
the same days). The migration that added the key dropped the unattributable
legacy rows and cleared those files' `imports` fingerprints so the next import
rebuilt them.

Posts were originally keyed by `url`, but the url embeds the topic slug, so a
topic rename re-inserted every post under the new url (and a CSV row exported
before a rename never matched its live copy) — search then returned the same
post twice under old and new titles. `(topic_id, post_number)` is now a partial
unique index (queued posts have no post number) and the primary conflict
target. A non-live write never replaces a live row's url or title, so
re-importing an older CSV can't revert a rename. A post *moved* to another
topic still gets a new row (only `discourse_post_id` links them, and CSV rows
lack it); the dedupe migration folded the one existing case.

`parseCsv` uses csv-parse's `bom: true`. Discourse exports began prepending a
UTF-8 BOM in Dec 2026; without stripping it the first header becomes
`"﻿id"`, so the first column of every file reads as `undefined`. That
failed loudly only where the column is `NOT NULL` (`bookmarks`). Elsewhere it
was silent and worse: a NULL into an `INTEGER PRIMARY KEY` gets a fresh rowid
just past the current max, which can collide with real IDs arriving in the same
export, so `INSERT OR IGNORE` then drops the real rows. `import.test.ts` writes
BOM-prefixed CSVs to guard this.

### Watched category backfill

Posted-in backfill misses whole areas of the forum nobody here posted in —
release notes and community tools. `backfillCategories` (`src/discourse.ts`)
pages `/c/{id}.json` (empty page or 25-page cap stops the walk; page size is
the API's ~30, not `POST_BATCH_SIZE`), filters by per-category `since` /
global `CATEGORY_SINCE` / per-category limit (`selectCategoryTopics`), then
reuses the same fetch/upsert path, so category posts are indistinguishable
from any other live fetch. Default watchlist is `5,24` (Announcements +
3rd Party Tools) via `FETCH_CATEGORIES`; Announcements are typically trimmed
with a per-category date (`5:<YYYY-MM-DD>`). Runs first inside `runImport`
so the thread backfill sees the new topics and skips them as fresh.

### Bot authentication

When `FORUM_BOT_USER` / `FORUM_BOT_PASSWORD` are set, `fetchJson` logs the bot
in once per process (Discourse `/session` CSRF + cookie flow) and attaches the
session cookie to all live fetches — higher rate limits and bot-visible
content. Without creds, or when login fails, fetches run anonymously as
before; a failed login degrades to a warning, never an error. A 429 response
is retried twice with the server's `Retry-After` (clamped 5–120s).

Structured thread JSON is intentionally tikbook-friendly without depending on
tikbook: each post includes stable IDs, a markdown comment cell marker,
raw/cooked content, a text excerpt, and fenced code block metadata. Code blocks
preserve the original fence language and include a detected language so
RouterOS-shaped plain/text blocks can be treated as `routeros` downstream.

## Data Sizing — Where SQL-as-RAG Works

### Sweet spot: 1K – 500K documents

FTS5 handles this range trivially. Index builds are fast (seconds to low
minutes), queries are sub-millisecond, and the entire database fits in a
single file. This covers:

- Forum archives (this project: ~thousands of posts)
- Personal note collections
- Documentation sites
- Chat/message exports
- Small-to-medium codebases (file-per-row)
- CSV/JSON dataset archives

### Below ~1K documents: probably overkill

If your corpus fits in a single LLM context window (~100-200K tokens), just
pass it directly. The retrieval stage adds complexity without much benefit.
A grep or even `LIKE '%term%'` works fine here.

### Above ~500K documents: still works, but consider supplements

FTS5 scales to millions of rows without issues — the inverted index is
efficient. But at this scale:

- **BM25 alone may not be enough.** You start needing semantic matching
  (embeddings) because users phrase queries in ways that don't lexically
  overlap with the content.
- **You'll want query expansion** — automatically adding synonyms or
  related terms to the FTS query.
- **Hybrid retrieval** (FTS5 for lexical + vector for semantic) becomes
  worth the infrastructure cost.

### The key question: do your users use the same words as the content?

FTS5 works best when query terms lexically overlap with document terms. For
technical domains (networking, programming, hardware), this is almost always
true — people search for "VLAN", "BGP", "firewall", not "network segmentation
technology". For general-purpose Q&A over diverse content, embeddings win.

## Generalizing the SQL-as-RAG Pattern

The architecture — CSV → SQLite → FTS5 → MCP tool — is reusable for any
small-to-medium structured dataset you want an LLM to query:

### Recipe

1. **Ingest:** Parse your source format (CSV, JSON, Markdown files, API dumps)
   into a SQLite table with a text column per searchable field.

2. **Index:** Create an FTS5 virtual table over the searchable columns:
   ```sql
   CREATE VIRTUAL TABLE docs_fts USING fts5(
       title, body,
       content='docs',
       content_rowid='id',
       tokenize='porter unicode61'
   );
   ```

3. **Sync triggers:** If the source table is mutable, add AFTER INSERT/UPDATE/DELETE
   triggers to keep the FTS index current (see `db.ts` for the pattern).

4. **Query function:** Accept natural language, extract structured filters,
   build an FTS5 MATCH expression, return top-K with `bm25()` ranking and
   `snippet()` excerpts.

5. **Expose via MCP:** Wrap the query function as an MCP tool so any LLM
   client can call it.

### Adapting the column weights

The `bm25()` weights should reflect your data's structure:

- **High weight (3.0+):** Title, subject line, heading — short, high-signal text
- **Medium weight (1.0-2.0):** Body text, content — the bulk of the data
- **Low weight (0.5):** Metadata rendered as text, redundant fields

### What to index vs. what to filter

- **Index in FTS5:** Free-text fields that users would search by content
  (titles, bodies, descriptions, comments)
- **Filter in SQL WHERE:** Structured fields with known values (dates, authors,
  categories, status, numeric ranges)

Don't put dates or category IDs in the FTS index — use SQL WHERE clauses
for those. FTS5 is for text matching; SQL is for structured filtering.
Combine them in a single query by JOINing the FTS table with the source table.

### Security: what NOT to ingest

Discourse CSV exports include security-sensitive files (`auth_tokens.csv`,
`auth_token_logs.csv`) containing token hashes, IP addresses, and user agents.
These have no search value and should be skipped during import. The importer
explicitly excludes them.

## SQLite Features Worth Knowing for LLM Data Work

Beyond FTS5, these SQLite capabilities are useful when building retrieval:

### INSERT ... ON CONFLICT ... RETURNING
Modern SQLite (3.35+) supports proper upsert with a returning clause:
```sql
INSERT INTO posts (url, raw, ...) VALUES (?, ?, ...)
ON CONFLICT(url) DO UPDATE SET raw = excluded.raw, ...
RETURNING id;
```
This project uses this pattern in `upsertPost()` to atomically insert-or-update
posts and return the stored ID in a single statement.

### JSON functions
SQLite has `json_extract()`, `json_each()`, `json_group_array()`, etc.
JSON blob columns aren't opaque — you can query into them:
```sql
SELECT json_extract(metadata, '$.author') FROM docs WHERE ...
```

### Window functions
Useful for "rank within group" queries:
```sql
SELECT *, ROW_NUMBER() OVER (PARTITION BY topic_id ORDER BY created_at) AS post_order
FROM posts
```

### CTEs (WITH clauses)
Common table expressions make complex queries readable. This project uses
a recursive CTE in `vw_category_posts` to split comma-separated category
strings into rows — a common pattern for denormalized data.

### Generated columns
Computed columns that are stored or virtual:
```sql
ALTER TABLE posts ADD COLUMN text_clean TEXT
    GENERATED ALWAYS AS (replace(replace(cooked, '<p>', ''), '</p>', '')) VIRTUAL;
```
Useful for creating a cleaned-up text column to feed into FTS without
duplicating data.

### WAL mode
`PRAGMA journal_mode=WAL` allows concurrent reads during writes. Always
enable this for any database that serves queries while importing data.

## vs. Grep / Ripgrep Over Files

If your data lives in flat files, `grep` is the zero-effort baseline.
Here's where SQLite+FTS5 beats it:

| Capability | grep/rg | SQLite + FTS5 |
|-----------|---------|---------------|
| Exact string match | Yes | Yes |
| Regex | Yes | No (use LIKE/GLOB on source table) |
| Ranked results | No | Yes (BM25) |
| Stemming | No | Yes (porter) |
| Proximity ("X near Y") | No | Yes (NEAR) |
| Structured filters (date, author) | Awkward (filename hacks) | Native SQL WHERE |
| Cross-field queries | No | Yes (column weights) |
| Aggregation | No | Yes (COUNT, GROUP BY, window functions) |
| Result limit + offset | `head -n` | LIMIT/OFFSET with ordering |
| Contextual excerpts | `-C` flag (fixed window) | `snippet()` (term-aware window) |
| Persistent across queries | Rescans every time | Indexed once, queries are instant |

The break-even point: if you need ranking or run more than a few searches
per session, the index pays for itself immediately.

## vs. Vector Embeddings

| Capability | SQLite + FTS5 | Vector DB |
|-----------|---------------|-----------|
| Infrastructure | Zero — single file, no server | Requires embedding model + vector store |
| Query latency | Sub-millisecond | Depends on index size + embedding call |
| Lexical precision | Excellent — exact term matching | Poor — "VLAN" might match "networking" |
| Semantic recall | Limited to stemming + proximity | Excellent — understands paraphrase |
| Hybrid queries (text + date + author) | Native SQL JOINs | Usually requires separate metadata filter |
| Explainability | BM25 scores, snippet highlights | Cosine similarity (opaque) |
| Offline / air-gapped | Yes | Needs embedding API or local model |
| Cost | Free | Embedding API costs per query |

For technical domains where users speak the same language as the content,
FTS5 is the pragmatic choice. Add embeddings later if recall becomes the
bottleneck.

## File Layout

```
mcp-discourse/
├── src/
│   ├── mcp.ts          # MCP server — tool definitions + stdio transport
│   ├── db.ts           # Schema init, FTS5 setup, triggers, upsert helpers
│   ├── discourse.ts    # Live forum fetch/cache, bot auth, thread backfill
│   ├── query.ts        # NL → SQL query planner, BM25 ranking, snippet excerpts, code extraction
│   ├── importer.ts     # Discourse CSV → SQLite ingestion pipeline (+ backfill)
│   ├── import-cli.ts   # CLI wrapper for the importer
│   ├── backfill.test.ts # Anchor tests: backfill planning + accounting
│   ├── thread.test.ts   # Anchor tests: thread shaping + author resolution
│   ├── import.test.ts   # Anchor tests: CSV ingest idempotency, BOM, per-user keys
│   ├── posts.test.ts    # Anchor tests: post identity across renames, CSV/live merge
│   ├── annals.ts        # 3rd Party Tools index: render post, enforce caps, sweep, signals
│   ├── annals.test.ts   # Anchor tests: visible length, caps, signals, sweep, triage.json
│   ├── tracked.ts       # Amm0Bot's maintained threads: unread replies + npm releases
│   └── tracked.test.ts  # Anchor tests: tracked report, tracked.json shape
├── .agents/skills/     # @Amm0Bot posting skills (.claude/skills → here)
├── forum/              # Amm0Bot forum work, one folder per thread or series
│   ├── tracked.json    # threads Amm0Bot maintains (bun run tracked)
│   └── annals/         # 3rd Party Tools index: annals.json, triage.json, rendered 274902-1.md, drafts
├── package.json        # Dependencies: @modelcontextprotocol/sdk, csv-parse, zod
├── tsconfig.json       # TypeScript config
├── DESIGN.md           # This file — architecture for AI agents
└── README.md           # User-facing setup and usage guide
```

## Archive Identity

This MCP server archives [forum.mikrotik.com](https://forum.mikrotik.com) posts from
**multiple users** — **@Amm0** (personal account) and **@Amm0Bot** (an account
agents post to the forum with) — plus full backfilled threads with other users'
replies. Each CSV import is labelled with its username
(`source_exports.source_name`, and `source_user` on per-account tables),
backfilled posts carry their real `author_username`, and tool descriptions use
author filtering rather than assuming a single owner. The handles are intentional
in code and docs; this is a reference implementation for these two accounts.

The archive is the read side of an agent-posting loop: planned skills will post
as @Amm0Bot (reusing the `FORUM_BOT_*` session login), and this archive lets
those agents search prior threads and their own past replies first.

The `CSV_USER` environment variable controls the username label applied during import.
It is set to `Amm0` in both `.vscode/mcp.json` (workspace) and the global VS Code MCP config.
The `discourse_import` tool exposes no `user` parameter — the username is resolved
from `CSV_USER` only; importing another user's archive is a CLI operation
(`bun run import -- --root <dir> --user <name>`).

## Known Limitations and Future Work

- **Column filters in NL.** The query planner doesn't yet emit column-scoped
  queries like `topic_title:vlan`. Adding detection for "titled X" or "about X"
  to target the title column specifically would improve precision.
- **Query expansion.** For terms with known synonyms in the domain (e.g.,
  "CAPsMAN" vs "wifi" vs "wireless"), automatic expansion would improve recall
  without requiring the user to know the exact term.
- **Trigram fallback.** A secondary trigram FTS index could handle substring
  and typo-tolerant searches as a fallback when the porter index returns nothing.
- **highlight() for UI.** If this MCP ever serves a web UI, switching from
  `snippet()` to `highlight()` for display-oriented responses would be useful.
- **Multi-user provenance.** The current author model uses source export labels.
  Richer user identity (trust level, badge context) could improve result quality.
- **Private or authenticated topics.** Live fetch authenticates as the bot when
  `FORUM_BOT_USER` / `FORUM_BOT_PASSWORD` are set, and falls back to guest
  otherwise. Your private messages still can't be fetched (they're yours, not
  the bot's) and remain limited to whatever exists in the personal CSV export.
- **Posting as @Amm0Bot.** Not implemented here. The bot session login exists
  for reads; posting skills are planned on top of it.
- **`sort: "visits"` has no data.** `visits.csv` holds per-day account totals
  only, never `topic_id` / `post_number` / `count`, so `vw_engagement.visit_count`
  is always 0 and the planner warns. Post-level views would need the live
  topic JSON's `views`/`reads` fields.
- **Tikbook rendering.** Structured thread JSON is shaped for tikbook/test-corpus
  generation, but this repository does not yet include a first-class tikbook
  Markdown exporter or CLI script.
