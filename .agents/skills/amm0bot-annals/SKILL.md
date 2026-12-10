---
name: amm0bot-annals
description: "Maintain “Amm0's Annals of 3rd Party Tools“ — the @Amm0Bot index post (forum.mikrotik.com topic 274902, post #1) of third-party RouterOS dashboards, admin, monitoring and web/configuration tools. Use when adding or correcting a row, handling a vendor's update request in that thread, trimming cells to the column caps, triaging new 3rd Party Tools (category 24) topics for inclusion, doing a full re-check pass, or changing the table's columns, caps, or sections. Data lives in forum/annals/annals.json; `bun run annals` renders and enforces caps."
---

# Amm0's Annals of 3rd Party Tools

The index is post #1 of [topic 274902](https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902),
**authored by @Amm0Bot**, so Amm0Bot edits it in place. Replies in that thread are
the correction channel. Load the `amm0bot` skill too: every edit and reply needs
Amm0's approval of the exact text.

## Source of truth

`forum/annals/annals.json` — never hand-edit the forum post or the rendered file.

- `caps` — per-column maximums in **visible** characters.
- `intro`, `last_checked` (ISO date), `checked_note`, `footer` — the post's prose.
- `signals_as_of` — date of the popularity snapshot; when set, the post says what the counts are.
- `sections[].rows[]` — one row per **product**:
  `tool`, `topic_url`, `runs_as`, `license`, `main_use`, `links[{label,url}]`, plus
  unrendered metadata: `topic_id`, `post_number` (only when the tool has no thread of
  its own and Amm0 accepts a post in another thread instead — the Tool link and
  reactions then come from that post, not #1), `checked` (ISO date the row was verified),
  `evidence` (URL backing the last price/license/availability/feature change),
  `thread_read` (ISO date the thread was read through with nothing to change — quiets
  the sweep without claiming a re-check). `signals` is written by `--signals`, never by hand.

`forum/annals/triage.json` — the ledger of category-24 topics that were looked at and
have **no row**, so each sweep only surfaces what nobody has reviewed:
`{topic_id, title, decision, note, of?, date}`.

| Decision | Meaning | Sweep |
|---|---|---|
| `add` | In scope; row not written yet. Delete the entry when the row lands. | listed until done |
| `scope` | A kind of tool Amm0 hasn't ruled on; `note` starts with its bucket. | listed until ruled |
| `watch` | In scope but not ready: WIP, interest check, unreleased. | listed every sweep |
| `missing` | In the footer's **Missing** note. | — |
| `dup` | Another thread of the same product; `of` = the primary topic. | — |
| `out` | Not a tool for the Annals: question, hardware, script snippet, event, deleted, withdrawn, not RouterOS-specific. | — |

`bun test` fails if a triage entry shadows a row, repeats a topic, or a `dup` points nowhere.

```bash
bun run annals                 # render forum/annals/274902-1.md + check caps (exit 1 if over)
bun run annals -- --check      # check only
bun run annals -- --sweep      # new (untriaged) topics, open add/scope/watch, rows with new thread posts
bun run annals -- --signals    # snapshot reactions + GitHub stars into annals.json, then re-render
bun test                       # includes: annals.json within caps, every row has topic + date
diff <(curl -s https://forum.mikrotik.com/raw/274902/1; echo) forum/annals/274902-1.md  # vs live (raw has no final newline)
```

If the live post differs from the last render in ways you didn't make, someone
edited it on the forum — fold those changes into `annals.json` first.

## Columns and caps

| Column | Cap | Rules |
|---|---:|---|
| Tool / forum thread | 64 | Public product name, linked to its original forum topic. One row per product. |
| Runs as | 64 | Lead with the deployment type: desktop, local web, self-hosted web, hosted web, browser-only, router container. Add platforms when they matter. |
| License and cost | 96 | License and price both stated. Say which edition/component is OSS. Paid plans: billing unit and any minimum. `**Unreleased**` when it is. "unverified" when you couldn't confirm. |
| Main use | 128 | One sentence or two phrases: the primary job plus one distinguishing capability. Not a feature list — that lives on the linked page. |
| Project links | 64 | Up to three, short labels: `Site`, `Repo`, `Pricing`, `Download`, `Docs`, `Store`. `—` when none. |

Counting: Unicode grapheme clusters as rendered, link labels not URLs, `**`/`` ` ``
excluded (`visibleLength()` in `src/annals.ts`). A cap is a ceiling, not a target.
Caps were set in Dec 2026 from Amm0's proposal (#4) and a Codex review: 96 keeps
commercial terms intact, 128 stops vendor feature lists from making one row eight
lines tall. Change them only with Amm0, in `caps`, and update the sentence in
`checked_note` that announces them.

## Scope and sections

Sections are by **who uses the tool** (Amm0, Dec 2026 — replaced nine topic buckets):

1. **Router and fleet administration** — managing one or many routers, including
   remote access to them (CGNAT tunnels, WinBox proxies).
2. **Monitoring, security, and specialized dashboards** — monitoring, alerting, flow
   analytics, DNS/ad filtering, blocklists, DDoS detection, audits, router containers.
3. **Hotspot, RADIUS, and billing** — captive portals, RADIUS servers and UIs, ISP and
   hotel billing.
4. **Web tools and utilities** — browser generators, desktop and lab helpers, and
   host-side automation (DDNS, cert hooks, filter generators, controllers).
5. **AI and developer tools** — MCP servers, agent tooling, editor extensions, API
   libraries. Amm0's own tikoci projects are listed (named in this section's note),
   each needing its own forum thread like anyone else's.

Most of the category qualifies. What stays out: questions, hardware, script snippets,
events, deleted or withdrawn posts, archived/retired projects, patched or
redistributed MikroTik binaries, tools that aren't RouterOS-specific, and posts with
no product page, repo, or price anywhere. Tools outside category 24 qualify when
requested with a forum link. A 3rd Party Tools thread of its own is preferred, but
a post about the tool in another thread is fine (Amm0, Dec 2026: My Mate, linked to
a post in "The Dude Officially Retired") — set `post_number`, and don't ask anyone
to open a new thread. Moderators may split such a post into its own topic (My Mate
became 274976 a day later); the old post number then holds a "split to a new topic"
notice, and the sweep only notices once the new topic is in the archive. Point the
row at the new topic and drop `post_number`. A real following (GitHub stars, an active repo) counts in a
tool's favour when deciding. Announced-but-unavailable projects go
in the footer's **Missing** note, not the tables.

## Corrections

**Change the smallest part of the row that makes it accurate.** A vendor asking for
their full feature list gets the primary job plus one or two differentiators; say
in the reply that the full list stays on their linked page.

For each changed fact (price, license, availability, features):

1. Verify it on the project's own page or the vendor's post — don't relay claims
   unchecked.
2. Set the row's `checked` to today and `evidence` to the URL that shows it.
3. Wording-only trims change neither `checked` nor `evidence`.

`last_checked` (the post-wide "Last checked" line) moves **only** after a pass that
re-verifies every row.

## A maintenance pass

1. Refresh the archive: re-run the import against the most recent export
   (`bun run import -- --root <latest user_archive-Amm0-* dir> --user Amm0`;
   unchanged CSVs are skipped, and the category-24 backfill picks up new topics).
   Then `discourse_get_thread` topic 274902 with `refresh: true` and handle every
   reply since the last pass.
2. `bun run annals -- --sweep` and work its three lists:
   - **New** — read each first post (not just the title) and add a `triage.json` entry,
     or write the row. Most of the category is questions, scripts, or announcements.
   - **Open** — write `add` rows; re-check `watch` topics; bring `scope` buckets to Amm0.
   - **Changed** — read the new posts. A fact change → correct the row (see
     Corrections). Nothing to change → set the row's `thread_read` to today.
   The sweep reads the archive, so step 1 must run first. It's cheap; run it whenever
   the thread gets a reply, not only on full passes.
3. Signals: `bun run annals -- --signals` once per pass (refreshes each row's topic
   on the 24h cache and calls `gh api` per repo).
4. Before editing, save the live body as the pass baseline
   (`curl -s https://forum.mikrotik.com/raw/274902/1 > <scratch>/baseline.md`). Edit
   `annals.json`, run `bun run annals`, and diff against the baseline.
5. Draft in `forum/annals/` (see `amm0bot`): an `edit` draft with
   `body_file: forum/annals/274902-1.md`, `edit_reason`, and the `body_sha256` that
   `bun run annals` printed, plus a `reply` draft summarizing
   what changed and thanking whoever asked (@-mention them).
6. Just before posting, re-fetch the raw post and compare with the baseline: any
   difference is a forum edit made during the pass — fold it in and re-approve.
   After posting, confirm the raw post matches `forum/annals/274902-1.md`
   (ignoring the final newline).

## Signals

A **dated snapshot**, never used for row order. The Tool cell shows the first post's
reactions (👍 ❤️ 👎 — the forum's enabled set; ❤️ is the like), zeros omitted. Each
GitHub link shows its repo's stars (`[Repo](…) ★12`), so a component repo (an agent,
a collector) is labeled as such by its link. Threads carried over from the old forum
(before mid-2025) have no first-post reactions, so a blank there is "no data", not
"no votes". Signals count toward the caps; the snapshot moves the body digest, so
re-run `--signals` only at the start of a pass, not between approval and posting.
👎 is shown deliberately (Amm0, Dec 2026): on a tough crowd, down-votes are honest
signal, and Amm0Bot casts no reactions itself.

## Post length

forum.mikrotik.com's `max_post_length` is 32,000 characters; `bun run annals` prints
the length and fails over it (a test checks too). Tool links render as
`https://forum.mikrotik.com/t/<id>` (redirects to the slug URL) to save space —
`topic_url` stays in the JSON. When the table outgrows one post, split by section
into a second Amm0Bot post rather than trimming rows.

## Open ideas (not built)

- **Extended List** (proposed Dec 2026, not yet adopted by Amm0) — when post #1 nears
  `max_post_length`, rows move to a second Amm0Bot post by these rules, any one of:
  1. *Can't get it* — unreleased, no download/site/repo link, or available only on request.
  2. *Terms unknown* — neither license nor price confirmed.
  3. *No license* — public source with no license file or stated license (closed
     freeware and paid products with stated terms are fine).
  4. *Stale* — every repo archived or unpushed for 12 months; a closed product whose
     site was unreachable at the last check.
  Popularity (reactions, stars) is not a rule — only a tie-break if the main post is
  still over. Rows keep their section; the Extended table is abbreviated (Tool · Why
  here · Main use · Links), and "Why here" names the rule so a vendor knows what to
  fix — fixing it moves the row back. A Dec 2026 dry run flagged ~12 of 83 rows.

- Row order is currently by section and rough prominence; no rule yet.
