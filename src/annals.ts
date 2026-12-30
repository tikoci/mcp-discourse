#!/usr/bin/env bun
/**
 * annals.ts — render and check "Amm0's Annals of 3rd Party Tools" (topic 274902, post #1).
 *
 * Source of truth is forum/annals/annals.json (one record per tool, plus per-row
 * maintenance metadata that is not rendered). This script renders the forum
 * post body to forum/annals/274902-1.md and enforces the per-column caps, counted in
 * visible characters (link labels, not URLs; markdown emphasis stripped).
 *
 *   bun run annals                 check, then render; exits 1 (writing nothing) on any problem
 *   bun run annals -- --check      check only; also fails if the rendered file is stale
 *
 * Both print `body_sha256`, the digest an approved edit draft is bound to.
 *   bun run annals -- --sweep      category-24 topics not yet indexed or triaged, open triage
 *                                  decisions, and rows whose thread has posts after `checked`
 *   bun run annals -- --signals    snapshot first-post reactions (archive, refreshed) and GitHub
 *                                  stars (`gh api`) into annals.json; run `bun run annals` after
 *
 * Posting is manual: paste the rendered file into the post editor as @Amm0Bot.
 * See .agents/skills/amm0bot-annals/SKILL.md.
 */

import path from "node:path";

export type Link = { label: string; url: string };

export type AnnalsRow = {
  tool: string;
  topic_url: string;
  runs_as: string;
  license: string;
  main_use: string;
  links: Link[];
  /** Maintenance metadata — never rendered. */
  topic_id: number | null;
  /** Set when the tool has no thread of its own: the row links to, and takes reactions from, this post instead of #1. */
  post_number?: number;
  checked: string;
  evidence?: string;
  /** ISO date the row's forum thread was read through with nothing to change; quiets the sweep without claiming a re-check. */
  thread_read?: string;
  /** Dated popularity snapshot (as of Annals.signals_as_of) — rendered, never used for row order. */
  signals?: Signals;
  /** Set when the row is listed by link only, in one line under its section's table, instead of a full row. */
  brief?: Brief;
};

/** early: can't be obtained, or can't do its main job yet; small: one script or page that does one job. */
export const BRIEF_REASONS = ["early", "small"] as const;

export type Brief = { reason: (typeof BRIEF_REASONS)[number]; note: string; date: string };

/** reactions: first-post Discourse reactions by id (+1, -1, heart); stars: GitHub stars by owner/repo. */
export type Signals = { reactions?: Record<string, number>; stars?: Record<string, number> };

export type AnnalsSection = { title: string; note?: string; rows: AnnalsRow[] };

export const UNLISTED_REASONS = { request: "the author opted out", unavailable: "its links failed when checked" } as const;

/**
 * A category-24 tool deliberately left out of the table. Not rendered — the post never
 * names it — but it keeps the sweep from offering the topic again. `request`: the author
 * opted out; `unavailable`: announced, but its links failed when checked. Dropped once its
 * thread leaves the category.
 */
export type UnlistedEntry = {
  tool: string;
  topic_id: number;
  topic_url: string;
  reason: keyof typeof UNLISTED_REASONS;
  /** What failed, for `unavailable` (e.g. "site did not resolve"). */
  note?: string;
  date: string;
  /** The request post, or the page that failed. */
  evidence?: string;
};

export type Annals = {
  topic_id: number;
  post_number: number;
  caps: { tool: number; runs_as: number; license: number; main_use: number; links: number };
  intro: string;
  /** ISO date of the last pass that re-verified every row; not rendered (see lastUpdated). */
  last_checked: string;
  checked_note: string;
  /** Short invitation to reply with suggestions, corrections, and requests (the rubric itself lives in the skill). */
  rules?: string;
  signals_as_of?: string;
  sections: AnnalsSection[];
  unlisted: UnlistedEntry[];
};

/** forum.mikrotik.com site setting `max_post_length` (site/settings.json, Dec 2026). */
export const MAX_POST_LENGTH = 32000;

/** Short site-relative topic link (redirects to the slug URL); full URLs would push the post past MAX_POST_LENGTH. */
export function topicLink(row: AnnalsRow): string {
  if (row.topic_id == null) return row.topic_url;
  return `/t/${row.topic_id}${row.post_number ? `/${row.post_number}` : ""}`;
}

const HEADER = "| Tool / forum thread | Runs as | License and cost | Main use | Project links |\n| --- | --- | --- | --- | --- |";
const segmenter = new Intl.Segmenter();

// Cells use a small inline-Markdown subset: links (destinations may contain one
// level of balanced parentheses), code spans, and */_ emphasis. Anything that
// would break the table (a pipe or newline) is rejected by checkCaps.
const LINK = /\[([^\]]*)\]\((?:[^()\s]|\([^()\s]*\))*\)/g;
const CODE_SPAN = /`([^`]*)`/g;
const STRONG = /(\*\*|__)(?!\s)(.+?)(?<!\s)\1/g;
const EM_STAR = /\*(?!\s)([^*]+?)(?<!\s)\*/g;
const EM_UNDERSCORE = /(?<![\p{L}\p{N}])_(?!\s)([^_]+?)(?<!\s)_(?![\p{L}\p{N}])/gu;

/** Rendered text a reader sees: link labels instead of links, no emphasis or code markers. */
export function visibleText(markdown: string): string {
  const spans: string[] = [];
  return markdown
    .replace(CODE_SPAN, (_, code: string) => `\uE000${spans.push(code) - 1}\uE000`)
    .replace(LINK, "$1")
    .replace(STRONG, "$2")
    .replace(EM_STAR, "$1")
    .replace(EM_UNDERSCORE, "$1")
    .replace(/\uE000(\d+)\uE000/g, (_, i: string) => spans[Number(i)] ?? "")
    .trim();
}

/** Visible length in grapheme clusters ("Unicode characters, not bytes"). */
export function visibleLength(markdown: string): number {
  return [...segmenter.segment(visibleText(markdown))].length;
}

/** "owner/repo" for a github.com repository URL (any deeper path or #anchor ignored), else null. */
export function githubRepo(url: string): string | null {
  const m = url.match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)/);
  return m?.[1] && m[2] ? `${m[1]}/${m[2].replace(/\.git$/, "")}` : null;
}

export function linksCell(links: Link[], stars: Record<string, number> = {}): string {
  if (!links.length) return "—";
  return links.map((l) => {
    const repo = githubRepo(l.url);
    const count = repo == null ? undefined : stars[repo];
    return `[${l.label}](${l.url})${count == null ? "" : ` ★${count}`}`;
  }).join(" · ");
}

const REACTION_EMOJI: Array<[string, string]> = [["+1", "👍"], ["heart", "❤️"], ["-1", "👎"]];

/** " 👍4 ❤️3 👎2" — zero counts omitted, so a thread with no reactions adds nothing. */
export function reactionsText(reactions: Record<string, number> = {}): string {
  return REACTION_EMOJI.filter(([id]) => (reactions[id] ?? 0) > 0).map(([id, e]) => ` ${e}${reactions[id]}`).join("");
}

function cells(row: AnnalsRow): Record<keyof Annals["caps"], string> {
  return {
    tool: `[${row.tool}](${topicLink(row)})${reactionsText(row.signals?.reactions)}`,
    runs_as: row.runs_as,
    license: row.license,
    main_use: row.main_use,
    links: linksCell(row.links, row.signals?.stars),
  };
}

export function formatCheckedDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
}

/**
 * The post's "Updated" date: the latest date anywhere in the data (full re-check, a row's
 * checked/thread_read, the signals snapshot, an unlisted entry), so it moves with every
 * pass without anyone remembering to set it. ISO dates compare as strings.
 */
export function lastUpdated(a: Annals): string {
  const dates = [a.last_checked, a.signals_as_of, ...a.unlisted.map((u) => u.date)];
  for (const s of a.sections) for (const r of s.rows) dates.push(r.checked, r.thread_read);
  return dates.filter((d): d is string => Boolean(d)).sort().at(-1) ?? a.last_checked;
}

export function renderAnnals(a: Annals): string {
  const parts = [a.intro, `Updated ${formatCheckedDate(lastUpdated(a))}. ${a.checked_note}`];
  if (a.rules) parts.push(a.rules);
  if (a.signals_as_of) {
    parts.push(`👍 ❤️ 👎 are reactions on each thread’s first post and ★ is GitHub stars, as of ${formatCheckedDate(a.signals_as_of)}. Threads carried over from the old forum show no reactions. Neither count sets row order.`);
  }
  for (const s of a.sections) {
    parts.push(`## ${s.title}`);
    if (s.note) parts.push(s.note);
    const rows = s.rows.filter((r) => !r.brief).map((r) => {
      const c = cells(r);
      return `| ${c.tool} | ${c.runs_as} | ${c.license} | ${c.main_use} | ${c.links} |`;
    });
    parts.push([HEADER, ...rows].join("\n"));
    const brief = s.rows.filter((r) => r.brief).map((r) => `[${r.tool}](${topicLink(r)})`);
    if (brief.length) parts.push(`Smaller or early-stage: ${brief.join(" · ")}`);
  }
  return parts.join("\n\n");
}

export const COLUMNS = ["tool", "runs_as", "license", "main_use", "links"] as const;

export type CapViolation = { tool: string; column: keyof Annals["caps"]; problem: string };

/** Every column must have a numeric cap; every cell must fit it and be table-safe. */
export function checkCaps(a: Annals): CapViolation[] {
  for (const column of COLUMNS) {
    if (!Number.isInteger(a.caps?.[column]) || a.caps[column] <= 0) {
      throw new Error(`annals.json caps.${column} is missing or not a positive integer`);
    }
  }
  const out: CapViolation[] = [];
  for (const s of a.sections) {
    for (const r of s.rows) {
      const c = cells(r);
      for (const column of COLUMNS) {
        if (/[|\n]/.test(c[column])) out.push({ tool: r.tool, column, problem: "contains a pipe or newline (breaks the table)" });
        const length = visibleLength(c[column]);
        if (length > a.caps[column]) out.push({ tool: r.tool, column, problem: `${length}/${a.caps[column]} visible characters` });
      }
    }
  }
  return out;
}

/** SHA-256 of the exact body to paste — an approval is bound to this digest. */
export function bodyDigest(body: string): string {
  return new Bun.CryptoHasher("sha256").update(body).digest("hex");
}

export const TRIAGE_DECISIONS = ["add", "scope", "watch", "dup", "out"] as const;

/**
 * One reviewed category-24 topic that has no row (yet) and isn't in `unlisted`.
 * forum/annals/triage.json holds these so a sweep only surfaces what nobody has looked at.
 *   add     in scope; row not written yet          scope   needs Amm0's call on the kind of tool
 *   watch   in scope but not ready (WIP, interest) dup     another thread of a product (`of`)
 *   out     not a tool for the Annals
 */
export type TriageEntry = {
  topic_id: number;
  title: string | null;
  decision: (typeof TRIAGE_DECISIONS)[number];
  note: string;
  of?: number;
  date: string;
};

export type SweepTopic = { topic_id: number; title: string | null; created_at: string; last_post_at: string; likes: number | null };

/** Decisions a sweep keeps listing until someone acts on them. */
const OPEN_DECISIONS = new Set(["add", "scope", "watch"]);

/**
 * Pure: classify category-24 topics against the rows, the unlisted note, and the triage ledger.
 * fresh — neither indexed, unlisted, nor triaged; open — triaged add/scope/watch;
 * changed — rows whose thread has a post after the later of `checked` and `thread_read`;
 * gone — unlisted entries whose thread is no longer in the category (drop them).
 */
export function sweep(a: Annals, triage: TriageEntry[], topics: SweepTopic[]) {
  const rows = a.sections.flatMap((s) => s.rows);
  const indexed = new Set<number | null>([a.topic_id, ...rows.map((r) => r.topic_id), ...a.unlisted.map((u) => u.topic_id)]);
  const triaged = new Set(triage.map((t) => t.topic_id));
  const byId = new Map(topics.map((t) => [t.topic_id, t]));
  return {
    fresh: topics.filter((t) => !indexed.has(t.topic_id) && !triaged.has(t.topic_id)),
    open: triage.filter((t) => OPEN_DECISIONS.has(t.decision)),
    changed: rows.filter((r) => {
      const last = r.topic_id == null ? undefined : byId.get(r.topic_id)?.last_post_at;
      const seen = r.thread_read != null && r.thread_read > r.checked ? r.thread_read : r.checked;
      return last != null && last.slice(0, 10) > seen;
    }),
    gone: a.unlisted.filter((u) => !byId.has(u.topic_id)),
  };
}

/**
 * Category-24 topics in the archive. Category is "24" when live-fetched and a name in
 * CSV rows. Topics whose first post isn't archived still appear, with unknown likes (null).
 */
export async function categoryTopics(): Promise<SweepTopic[]> {
  const { db } = await import("./db.ts");
  return db.prepare(`
    SELECT topic_id, MAX(topic_title) AS title, MIN(created_at) AS created_at, MAX(created_at) AS last_post_at,
           MAX(CASE WHEN post_number = 1 THEN COALESCE(post_like_count, 0) END) AS likes
    FROM posts WHERE categories IN ('24', '3rd party tools') AND topic_id IS NOT NULL
    GROUP BY topic_id ORDER BY created_at DESC`).all() as SweepTopic[];
}

/**
 * Snapshot each row's first-post reactions and GitHub stars into `row.signals`.
 * Reactions come from the archive after a live refresh (24h cache); stars from `gh api`.
 */
export async function collectSignals(a: Annals, today: string): Promise<string[]> {
  const { db } = await import("./db.ts");
  const { fetchTopic } = await import("./discourse.ts");
  const warnings: string[] = [];
  const toolPost = db.prepare("SELECT json_extract(other_json, '$.reactions') AS reactions FROM posts WHERE topic_id = ? AND post_number = ?");
  for (const row of a.sections.flatMap((s) => s.rows)) {
    const signals: Signals = {};
    if (row.topic_id != null) {
      const fetched = await fetchTopic({ topicId: row.topic_id });
      warnings.push(...fetched.warnings.map((w) => `${row.tool}: ${w}`));
      const postNumber = row.post_number ?? 1;
      const json = (toolPost.get(row.topic_id, postNumber) as { reactions: string | null } | null)?.reactions;
      if (json == null) warnings.push(`${row.tool}: post #${postNumber} has no archived reactions`);
      const list = JSON.parse(json ?? "[]") as Array<{ id: string; count: number }>;
      const reactions = Object.fromEntries(list.filter((r) => r.count > 0).map((r) => [r.id, r.count]));
      if (Object.keys(reactions).length) signals.reactions = reactions;
    }
    const repos = [...new Set(row.links.map((l) => githubRepo(l.url)).filter((r): r is string => r != null))];
    for (const repo of repos) {
      const stars = Number((await Bun.$`gh api repos/${repo} --jq .stargazers_count`.text()).trim());
      signals.stars = { ...signals.stars, [repo]: stars };
    }
    if (Object.keys(signals).length) row.signals = signals;
    else delete row.signals;
  }
  a.signals_as_of = today;
  return warnings;
}

if (import.meta.main) {
  const dir = path.resolve(import.meta.dirname, "..", "forum", "annals");
  const annals = (await Bun.file(path.join(dir, "annals.json")).json()) as Annals;
  if (process.argv.includes("--sweep")) {
    const triage = (await Bun.file(path.join(dir, "triage.json")).json()) as TriageEntry[];
    const { fresh, open, changed, gone } = sweep(annals, triage, await categoryTopics());
    console.log(`## New: ${fresh.length} category-24 topics neither indexed nor triaged (? = first post not archived)`);
    for (const t of fresh) {
      const likes = t.likes == null ? "  ?" : String(t.likes).padStart(3);
      console.log(`${t.created_at.slice(0, 10)}  ${likes}♥  ${t.topic_id}  ${t.title ?? "(title unknown)"}`);
    }
    console.log(`\n## Open: ${open.length} triaged add/scope/watch`);
    for (const t of open) console.log(`${t.decision.padEnd(5)}  ${t.topic_id}  ${t.note}`);
    console.log(`\n## Changed: ${changed.length} rows with thread posts after their checked/thread_read date`);
    for (const r of changed) console.log(`${r.checked}  ${r.topic_id}  ${r.tool}`);
    console.log(`\n## Gone: ${gone.length} unlisted entries whose thread is no longer in category 24`);
    for (const u of gone) console.log(`${u.reason.padEnd(11)}  ${u.topic_id}  ${u.tool}`);
    process.exit(0);
  }
  if (process.argv.includes("--signals")) {
    const today = new Date().toISOString().slice(0, 10);
    const warnings = await collectSignals(annals, today);
    for (const w of warnings) console.error(`warning: ${w}`);
    await Bun.write(path.join(dir, "annals.json"), `${JSON.stringify(annals, null, 2)}\n`);
    console.log(`Signals snapshot as of ${today} written to annals.json — run \`bun run annals\` to render`);
    process.exit(0);
  }
  const violations = checkCaps(annals);
  const rows = annals.sections.flatMap((s) => s.rows);
  const brief = rows.filter((r) => r.brief).length;
  for (const v of violations) console.error(`invalid cell: ${v.tool} — ${v.column}: ${v.problem}`);
  console.log(`${rows.length - brief} rows and ${brief} brief links in ${annals.sections.length} sections; ${violations.length} problem(s)`);
  if (violations.length) process.exit(1); // never overwrite the publishable file with an invalid body

  const body = `${renderAnnals(annals)}\n`;
  const length = [...body].length;
  console.log(`post length ${length}/${MAX_POST_LENGTH} characters`);
  if (length > MAX_POST_LENGTH) {
    console.error("post is over the forum's max_post_length — shorten it or split a section into a second post");
    process.exit(1);
  }
  const out = path.join(dir, `${annals.topic_id}-${annals.post_number}.md`);
  if (!process.argv.includes("--check")) {
    await Bun.write(out, body);
    console.log(`Rendered ${out}`);
  } else if ((await Bun.file(out).text().catch(() => "")) !== body) {
    console.error(`${out} is stale — run \`bun run annals\` to re-render`);
    process.exit(1);
  }
  console.log(`body_sha256: ${bodyDigest(body)}`);
}
