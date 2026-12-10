# mcp-discourse

MCP server: Discourse forum CSV exports → SQLite FTS5 archive, searchable by LLM agents.
This file is the entry point for every agent; `CLAUDE.md` imports it and
`.github/copilot-instructions.md` points here.

**Start here, in this order:**

1. [README.md](README.md) — setup, MCP registration (Claude Desktop / VS Code / registry),
   import workflow, full tool parameter reference.
2. [DESIGN.md](DESIGN.md) — why SQLite+FTS5 over embeddings, schema/tokenizer/BM25 rationale,
   the NL→SQL query planner pipeline, and the MCP tool design philosophy. Read this before
   changing `src/query.ts` or `src/db.ts` schema/triggers.

## Scope

A reference implementation for two forum.mikrotik.com accounts — **@Amm0** (personal)
and **@Amm0Bot** (agents post to the forum as it) — not a clone-and-go product. The
handles belong in code and docs. Public at
[`tikoci/mcp-discourse`](https://github.com/tikoci/mcp-discourse) so anyone can audit
the @Amm0Bot skills; only the DB, exports and `.env` are private (all gitignored).
Work locally and push straight to `main`; no CI workflows.

When a prompt is about forum posts or threads, use the `mcp-discourse` MCP tools
rather than reading the code or the database.

## Runtime

Bun only (`bun run <script>`, `bun tsc --noEmit`, `biome check`) — see `package.json`
scripts. New CLI scripts get a `package.json` script entry.

## Data path

The live DB is `discourse.sqlite` at the repo root (gitignored). All local MCP registrations
(`~/.claude.json`, `.vscode/mcp.json`, root `mcp.json`) point `DB_PATH` at this file directly —
it is not the packaged/registry fallback path described in README.md. Re-importing
(`bun run import -- --root <export-dir> --user <name>`) updates it in place and is idempotent.
A change to DB paths or environment variables is documented in README.md and, if the
server command needs it, in `.vscode/mcp.json`.

The archive is multi-user (`Amm0` + `Amm0Bot` CSV imports) plus full backfilled threads.
Imports backfill every posted-in topic by default (24h cache skip; `FETCH_THREADS=0` or
`--no-fetch-threads` to disable, `--thread-limit N` to chunk). Watched categories
(Announcements + 3rd Party Tools, `FETCH_CATEGORIES="5,24"`) backfill the same way.
Bot-authenticated live fetches use `FORUM_BOT_USER` / `FORUM_BOT_PASSWORD` from
local `.env` (gitignored).

Import with consistent labels (`--user Amm0`, `--user Amm0Bot`): `visits` and `badges`
are keyed per account by that label. Exports now carry a UTF-8 BOM; `parseCsv` strips it.
See DESIGN.md "CSV ingest idempotency" before changing any table's insert or key.

## @Amm0Bot skills, drafts, and the Annals

This repo is the home of the @Amm0Bot posting skills, in `.agents/skills/`
(`.claude/skills` is a symlink to it):

- `amm0bot` — voice, disclosure/sign-off, the exact-text approval gate, draft states.
- `amm0bot-forum-format` — what forum.mikrotik.com renders: routeros fences,
  `[graphviz]`, `[details]`, quotes, tables, images.
- `amm0bot-annals` — the 3rd Party Tools index (topic 274902): `forum/annals/annals.json`
  is the source of truth; `bun run annals` renders `forum/annals/274902-1.md` and
  enforces column caps; `--sweep` lists category-24 topics not yet triaged
  (`forum/annals/triage.json`) and rows whose thread moved; `--signals` snapshots
  reactions and GitHub stars.
- Amm0Bot's own threads (project announcements, the Annals) are in `forum/tracked.json`;
  `bun run tracked` reports unread replies and npm releases newer than the post.

Forum work goes in `forum/<thread>/`, one folder per thread or series (`forum/annals/`,
`forum/mlag/`, …): dated drafts `YYYY-MM-DD-<slug>.md` with front matter (`action`,
`target`, `status`, `written_by`), plus that thread's data and evidence. **Nothing is posted without Amm0's approval of the
exact text**; agents here draft, Amm0 posts as Amm0Bot.

## Before pushing

```bash
bun install
bun tsc --noEmit
biome check
bun test
```

If tool names/parameters/behavior change, update `DESIGN.md` and the tool descriptions in
`src/mcp.ts` together — the descriptions are instructions to the calling LLM, not just docs.

## House skills

The tikoci house skills ([tikoci.dev/house](https://tikoci.dev/house/)) are referenced,
not copied:

- `tikoci-house` (referenced): agent entry files and skill layout —
  <https://tikoci.dev/house/skills/tikoci-house/SKILL.md>
- `tikoci-data-contracts` (referenced): read before changing the SQLite schema,
  FTS triggers or `annals.json` shape —
  <https://tikoci.dev/house/skills/tikoci-data-contracts/SKILL.md>
- `tikoci-grounding` (referenced): claims about the forum or RouterOS are checked
  against the live forum or a CHR, not memory —
  <https://tikoci.dev/house/skills/tikoci-grounding/SKILL.md>

## House exceptions

- `tikoci-pr-flow`: changes are pushed straight to `main`; no PRs or cross-agent review
  rounds. A personal reference repo kept public as a backup and for audit.
- `tikoci-ci`: no GitHub workflows, by choice. Imports and drafting run locally.
- `tikoci-github`: secret scanning with push protection only; no branch protection,
  CodeQL, Dependabot or SECURITY.md.
- `tikoci-release`: not published to npm.
- `tikoci-cli-mcp`: the MCP server is a stdio example for this archive, not a widely
  used surface, so its tool count and the writable `discourse_import` stay as they are.
- Skill naming: repo skills are `amm0bot-*`, named for the forum account they write
  for, not `mcp-discourse-*`.
