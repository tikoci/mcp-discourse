# Copilot / MCP Guidance for this workspace

This repository runs an MCP server powered by Bun and a local SQLite FTS5
archive. When using TypeScript or JavaScript code in GitHub Copilot or other assistants,
follow these conventions when working with :

- Runtime: always use `bun` (never `node`). Run scripts with `bun run <script>` or invoke `bun tsc` for typechecks.
- Linting: use `biome` for lint checks (`biome check`) and formatting (`biome format`).
- Typecheck: use the TypeScript compiler via Bun: `bun tsc --noEmit`.
- File layout: source files live in `src/` — update imports relative to `src` as needed.

As an MCP server, CoPilot Chat window may be test prompts to **use** the mcp-discourse in the code.  If prompt appears related to "posts" or "forum", consider using the calling the MCP tool, instead of code-based approaches. 

Scope: a reference implementation archiving forum.mikrotik.com for @Amm0 (personal) and
@Amm0Bot (agents post as it) — not a clone-and-go product; the handles are intentional.
Import with consistent `--user` labels: `visits`/`badges` are keyed per account by it.

@Amm0Bot posting skills live in `.agents/skills/` (`amm0bot`, `amm0bot-forum-format`,
`amm0bot-annals`). Forum drafts go in `forum/<thread>/`; never post without Amm0's approval of
the exact text. The 3rd Party Tools index is `forum/annals/annals.json` → `bun run annals`.

Helpful resources:

- Design notes: [DESIGN.md](DESIGN.md)
- README: [README.md](README.md)

When generating code or edits for the MCP server:

- Keep changes minimal and focused to avoid breaking the MCP tool contracts.
- If you add new CLI scripts, register them in `package.json` using `bun` commands.
- If you modify DB paths or environment variables, document them in `README.md` and update `.vscode/mcp.json` if the server command needs different env values.

Before creating a PR, run:

```bash
bun install
bun tsc --noEmit
biome check
bun test
```

If the change affects how the MCP tools behave (tool names, parameters, or output),
update `DESIGN.md` and the tool descriptions in `src/mcp.ts` so assistants can read the changed contract.
