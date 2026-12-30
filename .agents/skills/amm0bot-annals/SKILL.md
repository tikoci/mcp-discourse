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
- `intro`, `checked_note`, `rules` — the post's prose. The post's "Updated" date is
  computed at render (`lastUpdated()`): the latest of any row's `checked`/`thread_read`,
  `signals_as_of`, an `unlisted` date, and `last_checked` — never set by hand.
- `last_checked` (ISO date) — the last pass that re-verified **every** row. JSON only. `rules` is
  now just an invitation to reply with suggestions, corrections, and requests; the rubric
  below is not restated in the post (see Post prose).
- `signals_as_of` — date of the popularity snapshot; when set, the post says what the counts are.
- `sections[].rows[]` — one row per **product**:
  `tool`, `topic_url`, `runs_as`, `license`, `main_use`, `links[{label,url}]`, plus
  unrendered metadata: `topic_id`, `post_number` (only when the tool has no thread of
  its own and Amm0 accepts a post in another thread instead — the Tool link and
  reactions then come from that post, not #1), `checked` (ISO date the row was verified),
  `evidence` (URL backing the last price/license/availability/feature change),
  `thread_read` (ISO date the thread was read through with nothing to change — quiets
  the sweep without claiming a re-check). `signals` is written by `--signals`, never by hand.
  `brief: {reason, note, date}` makes the row a bare link (see Full row or link only); keep its
  other fields filled in, so removing `brief` restores the full row.
- `unlisted[]` — category-24 tools deliberately left out of the table. **Not rendered**:
  the post never names them; the entry only keeps the sweep from offering the topic
  again. `tool`, `topic_id`, `topic_url`, `reason`
  (`request` — the author opted out; `unavailable` — announced, but its links failed
  when checked), `note` (what failed, for `unavailable`), `date`, `evidence` (the request
  post or the failing page).

`forum/annals/triage.json` — the ledger of category-24 topics that were looked at and
have **no row** and aren't unlisted, so each sweep only surfaces what nobody has reviewed:
`{topic_id, title, decision, note, of?, date}`.

| Decision | Meaning | Sweep |
|---|---|---|
| `add` | In scope; row not written yet. Delete the entry when the row lands. | listed until done |
| `scope` | A kind of tool Amm0 hasn't ruled on; `note` starts with its bucket. | listed until ruled |
| `watch` | In scope but not ready: WIP, interest check, unreleased. | listed every sweep |
| `dup` | Another thread of the same product; `of` = the primary topic. | — |
| `out` | Not a tool for the Annals: question, hardware, script snippet, event, deleted, withdrawn, not RouterOS-specific. | — |

`bun test` fails if a triage or unlisted entry shadows a row, either repeats a topic, or a
`dup` points nowhere.

```bash
bun run annals                 # render forum/annals/274902-1.md + check caps (exit 1 if over)
bun run annals -- --check      # check only
bun run annals -- --sweep      # new (untriaged) topics, open add/scope/watch, rows with new thread posts, gone unlisted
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
lines tall. Change them only with Amm0, in `caps`. The post stopped announcing the caps
on Dec 11, 2026 to save room under `max_post_length`.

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

Most of the category qualifies. What stays out: questions, hardware, RouterOS scripts
(snippets or packaged in a repo — Amm0, Dec 2026: scripts would be a separate index),
events, deleted or withdrawn posts, archived/retired projects, patched or
redistributed MikroTik binaries, tools that aren't RouterOS-specific, and posts with
no product page, repo, or price anywhere. Tools outside category 24 qualify when
requested with a forum link. A 3rd Party Tools thread of its own is preferred, but
a post about the tool in another thread is fine (Amm0, Dec 2026: My Mate, linked to
a post in "The Dude Officially Retired") — set `post_number`, and don't ask anyone
to open a new thread. Moderators may split such a post into its own topic (My Mate
became 274976 a day later); the old post number then holds a "split to a new topic"
notice, and the sweep only notices once the new topic is in the archive. Point the
row at the new topic and drop `post_number`. An author's
announcement elsewhere on the forum that predates the category is also fine (Amm0, Dec
2026: MikroTik App for Splunk, tik4net, Terraform Provider RouterOS, restraml, and
MikrotikScript for Sublime Text). Anything newer needs a request or a 3rd Party Tools
thread. Don't sweep other categories or GitHub for unrequested projects, it's
too much to maintain. The sweep only sees category 24, so re-check these rows' threads
by hand on a full pass. A real following (GitHub stars, an active repo) counts in a
tool's favour when deciding. Announced-but-unavailable projects go in `unlisted` with
`reason: "unavailable"`, not the tables.

## Full row or link only

Agreed with Amm0 on Dec 30, 2026, to stay under `max_post_length` by curation. A row gets
`brief`, and is listed by link in one line under its section's table, when either holds:

- **`early`** — it can't be obtained (no public download, no price, paid plans not open), or it can't do its main
  job yet. "Beta" or "preview" alone is not enough: centrs, Vigila, and WISPMap are usable.
- **`small`** — one script or one page that does one job. Judge by the code, not the
  repo size: a repo listing with file sizes settles most cases.

Not criteria, on purpose: a missing license file (it would catch the Splunk app, AirScope,
and FastAdHunter) and low stars or reactions (that makes the list a popularity contest).
Staleness isn't one either; every stale project so far was also `small`.

Apply it evenly — `tikoci/netinstall`, Amm0's own, is `small`. Kept as full rows after a
closer look: WinBox Terminal Client (one file, but a whole protocol), mikrotik_blocklist (the
hourly-built lists are the product), mikrotik-certbot, MikroTik Shared API Console. New
tools are judged the same way before they get a row. Shipping a release, publishing a
price, or growing the tool earns the full row back; re-check `early` rows each pass.

## The rubric

Amm0 set these in Dec 2026, after two authors asked to be removed (#13–#28). They live
here, not in the post: on Dec 11, 2026 Amm0 took the rules paragraph and the Unlisted
note out of post #1 to end the back-and-forth (#28 and #33 objected that a list of
removed tools still names them). **Disputes get pointed at the rubric, not relitigated
case by case** — a reply links it if needed; it doesn't re-argue it.

1. **Amm0 owns the rubric; Amm0Bot applies it.** The index is for the forum's readers,
   not a promotion channel for the tools.
2. **Facts are corrected; the summary is ours.** A verified factual error (price,
   license, availability, a feature) gets fixed (see Corrections). Wording of the
   summary is not negotiated.
3. **Project links come from the author's thread.** The author controls them by editing
   that thread; the next sweep picks the change up.
4. **Listed in full or not at all.** No partial opt-outs — no dropping links, signals,
   or cells for one tool at its author's request. An author who wants any of that removed
   is asking to be unlisted. (A link-only listing is our call, by the criteria above.)
5. **Opt-out removes the tool entirely.** On the author's request, the row comes out of
   the table and the tool goes in `unlisted` with `reason: "request"` — a JSON-only
   record that keeps it from being re-added; the post doesn't name it anywhere. It stays
   there while the thread is in the 3rd party tools category; when the thread is deleted
   or moved out, the sweep lists it under **Gone** and the entry is dropped. A request
   has to come from the tool's author (the thread's poster or someone they name there).
   The reply confirming it is one line; don't explain the process in the thread.
6. **Signals stay.** Reactions and stars are forum and GitHub data, shown as a dated
   snapshot that never sets order. Amm0 accepts that reactions skew (old-forum threads
   have none); the post says so.
7. **MikroTik staff can overrule any of this.** A MikroTik employee's request is honored.

## Post prose

The prose above the tables stays short and open: what the list is, where the facts
come from, "suggestions, corrections, and requests are welcome as replies below", and
the signals sentence. Process (opt-outs, rules, who overrules whom) stays in this skill
and in replies to the person asking — not in post #1.

## Corrections

**Change the smallest part of the row that makes it accurate.** A vendor asking for
their full feature list gets the primary job plus one or two differentiators; say
in the reply that the full list stays on their linked page.

For each changed fact (price, license, availability, features):

1. Verify it on the project's own page or the vendor's post — don't relay claims
   unchecked.
2. Set the row's `checked` to today and `evidence` to the URL that shows it.
3. Wording-only trims change neither `checked` nor `evidence`.

`last_checked` moves **only** after a pass that re-verifies every row. It is no longer
rendered (Dec 11, 2026: a "Last checked December 5" line read as stale after a week of
additions); the post shows the computed "Updated" date instead.

## A maintenance pass

1. Refresh category 24 in the archive (about 10 s):
   `bun run import -- --root <latest user_archive-Amm0-* dir> --user Amm0 --no-fetch-threads --fetch-categories 24`.
   Unchanged CSVs are skipped, and the category backfill re-fetches only topics that
   are new or whose post count changed. Leave out `--no-fetch-threads` only for a full
   archive refresh: it re-fetches every thread Amm0/Amm0Bot posted in (~3,000) whose
   cache is over 24h old, which takes an hour or more.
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
   `bun run annals` printed. A `reply` draft only when someone in the thread asked for
   the change (thank and @-mention them). Rows the sweep found get no announcement
   (Amm0, Dec 2026): a reply listing new tools reads as promotion for them, and
   `annals.json` with its git history is the full record for anyone digging deeper.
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
site-relative `/t/<id>` (Discourse resolves it and redirects to the slug URL) to save
space — `topic_url` stays in the JSON. Room is made by curation (see Full row or link
only), not a second post.

History: relative tool links saved 26 characters a row on Dec 27, 2026. On Dec 30 the post
reached 31,955 with 95 rows, and Amm0 chose curation over a second post or moving a
section out: 16 rows became links (see Full row or link only), which freed about 4,200
characters, and MikroKasm and MikroPanel, moved to triage on Dec 19 for space, came back
as links. `annals.json` stays the full record. If the post fills up again, apply the two
criteria more closely first, then bring Amm0 options.

Amm0 keeps the 32,000 limit on purpose: it forces curation.

## Open ideas (not built)

- Web-based tools (generators, converters, version lookups) may belong in a list of their
  own; Amm0 wants to revisit it, undecided as of Dec 30, 2026.
- Row order is currently by section and rough prominence; no rule yet.
