# mcp-discourse

MCP server: Discourse forum CSV exports → SQLite FTS5 archive, searchable by LLM agents.

**Start here, in this order:**

1. [README.md](README.md) — setup, MCP registration (Claude Desktop / VS Code / registry),
   import workflow, full tool parameter reference.
2. [DESIGN.md](DESIGN.md) — why SQLite+FTS5 over embeddings, schema/tokenizer/BM25 rationale,
   the NL→SQL query planner pipeline, and the MCP tool design philosophy. Read this before
   changing `src/query.ts` or `src/db.ts` schema/triggers.
3. [.github/copilot-instructions.md](.github/copilot-instructions.md) — Copilot-specific
   conventions (kept in sync with this file; update both if either changes).

## Runtime

Bun only (`bun run <script>`, `bun tsc --noEmit`, `biome check`) — see `package.json` scripts.

## Data path

The live DB is `discourse.sqlite` at the repo root (gitignored). All local MCP registrations
(`~/.claude.json`, `.vscode/mcp.json`, root `mcp.json`) point `DB_PATH` at this file directly —
it is not the packaged/registry fallback path described in README.md. Re-importing
(`bun run import -- --root <export-dir> --user <name>`) updates it in place and is idempotent.

The archive is multi-user (`Amm0` + `Amm0Bot` CSV imports) plus full backfilled threads.
Imports backfill every posted-in topic by default (24h cache skip; `FETCH_THREADS=0` or
`--no-fetch-threads` to disable, `--thread-limit N` to chunk). Watched categories
(Announcements + 3rd Party Tools, `FETCH_CATEGORIES="5,24"`) backfill the same way.
Bot-authenticated live fetches use `FORUM_BOT_USER` / `FORUM_BOT_PASSWORD` from
local `.env` (gitignored).

## Before a PR

```bash
bun install
bun tsc --noEmit
biome check
```

If tool names/parameters/behavior change, update `DESIGN.md` and the tool descriptions in
`src/mcp.ts` together — the descriptions are instructions to the calling LLM, not just docs.
