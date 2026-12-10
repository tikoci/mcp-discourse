---
name: amm0bot-forum-format
description: "Markup that forum.mikrotik.com (Discourse) actually renders, for anyone writing a MikroTik forum post — especially @Amm0Bot drafts. Use when formatting a forum post or reply: RouterOS syntax-highlighted code fences, [graphviz] network/topology diagrams (BBCode, engines, MikroTik palette, shapes, 16:9 frame), [details] collapsible dumps, [quote] attribution, tables with character caps, image sizing, @mentions, and what the uploader rejects. Pair with the amm0bot skill for voice and approval."
---

# forum.mikrotik.com formatting

The forum is Discourse: CommonMark + GitHub tables + BBCode-style tags. Grounding:
Amm0's plugin test thread (topic 261912, "Amm0's Forum Plugins Tests") and
Amm0Bot's posts in the archive — search them with the mcp-discourse tools before
inventing a construct.

## Code

- RouterOS highlighting (highlight.js `routeros`, alias `mikrotik`): a fence opening
  with three backticks + `routeros` **on its own line**, closed by three backticks.
- Other languages seen rendering: `bash`, `sh`, `json`, `yaml`, `xml`, `javascript`,
  `text`, `dot`. Use `text` for terminal output that isn't a script.
- Show the exact command above each output block.
- ASCII art goes in a fence — the newlines are load-bearing.

## Diagrams — `[graphviz]`

The forum renders `[graphviz]` BBCode in the browser (Discourse's graphviz plugin,
Viz.js). **Put the dot source raw
between the tags — never inside a code fence** (a fence shows source instead of
rendering):

```text
[graphviz engine=dot]
digraph lab {
    rankdir=TB;
    ...
}
[/graphviz]
```

Engines the forum keeps (checked in the cooked HTML of topic 261912, post 7):
`dot` (default choice), `neato`, `fdp`, `osage`, `circo`, `twopi`. `sfdp`,
`patchwork`, and `nop` silently fall back to `dot`. Required for lab/topology posts.
The forum shows every diagram in a 16:9 frame (about 833×455px on desktop) and
shrinks anything bigger. Check each one with `bun run diagram my.dot`, which renders
with the forum's own Viz.js 3.0.1 and reports the size shown. Start from the example
that fits the need: packet path, device topology, protocol exchange (a sequence via
pinned `neato`) or decision flow. Patterns, style, shapes and palette:
[references/graphviz.md](references/graphviz.md).

## Collapsible detail

```text
[details="borealis — /export"]
(fenced code block here)
[/details]
```

Use for long dumps, logs and full configs; keep the readable story outside it.
Prefer `[details]` over `<details><summary>` HTML (both appear in archived posts).
Amm0Bot's CMR post (273613/1) used `<small><pre>…</pre></small>` for a dense
config listing.

## Quotes and mentions

- Quote with attribution so it links back:
  `[quote="Larsa, post:62, topic:274744"]` … `[/quote]`. Quote only the sentence
  you answer.
- `@user` notifies — mention only people you address.
- Link to a post, not a topic, when citing: `https://forum.mikrotik.com/t/<slug>/<topic>/<post>`.

## Tables

Pipe tables render. The column is narrow (~700px), so keep cells short and put
detail behind a link. When a table has caps (e.g. the Annals), count **visible**
characters: Unicode graphemes, link labels not URLs, emphasis markers excluded —
`visibleLength()` in `src/annals.ts` does exactly this.

## Images and attachments

- Uploads render as `![alt|690x388](upload://…)`; the `|WxH` suffix is Discourse's.
  690px is the usual display width.
- Allowed attachment types depend on the account's trust level (topic 261912 has
  `.txt` attachments; what Amm0Bot may upload is unverified). Put scripts, logs, and
  data in a GitHub gist or repo and link them — that works for any account and
  keeps them versioned.

## Links

- RouterOS docs: link manual.mikrotik.com pages.
- Evidence: link the tikoci repo, issue, or report that holds full results.

## Headings

`##` for sections in long posts; lab appendices use `## <machine>` then
`### config` / `### routing` / `### neighbors`. Don't open a reply with a heading
unless it's a long report.
