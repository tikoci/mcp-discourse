/**
 * annals.test.ts — visible-length counting, cell validation, signals, sweep, and the committed Annals data.
 *
 * Guards that forum/annals/annals.json stays within its own caps and that the
 * committed rendered post matches it, so a bad edit fails `bun test` before it
 * reaches the forum. No DB, no network.
 */
import { describe, expect, test } from "bun:test";
import path from "node:path";
import {
  type Annals, type AnnalsRow, checkCaps, formatCheckedDate, githubRepo, linksCell, MAX_POST_LENGTH, reactionsText, renderAnnals, renderUnlisted,
  type SweepTopic, sweep, TRIAGE_DECISIONS, type TriageEntry, topicLink, UNLISTED_REASONS, type UnlistedEntry, visibleLength,
} from "./annals.ts";

describe("visibleLength", () => {
  test("counts link labels, not URLs", () => {
    expect(visibleLength("[Site](https://example.com/very/long/path)")).toBe(4);
  });

  test("handles one level of balanced parentheses in a link destination", () => {
    expect(visibleLength("[Wiki](https://en.wikipedia.org/wiki/Foo_(bar))")).toBe(4);
  });

  test("strips strong and emphasis markers", () => {
    expect(visibleLength("**Unreleased**")).toBe(10);
    expect(visibleLength("*italic*")).toBe(6);
    expect(visibleLength("_italic_")).toBe(6);
  });

  test("keeps code span content verbatim, including underscores", () => {
    expect(visibleLength("`x__y`")).toBe(4);
    expect(visibleLength("`*not emphasis*`")).toBe(14);
  });

  test("leaves intraword underscores alone", () => {
    expect(visibleLength("snake_case_name")).toBe(15);
  });

  test("counts grapheme clusters, not code points or bytes", () => {
    expect(visibleLength("👍🏽")).toBe(1); // two code points
    expect(visibleLength("é")).toBe(1); // e + combining acute
    expect(visibleLength("€99–€399")).toBe(8);
  });

  test("links cell joins labels with a middle dot, or a dash when empty", () => {
    expect(visibleLength(linksCell([{ label: "Site", url: "u" }, { label: "Repo", url: "v" }]))).toBe(11);
    expect(linksCell([])).toBe("—");
  });
});

describe("topicLink", () => {
  const row = (r: Partial<AnnalsRow>): AnnalsRow => ({
    tool: "T", topic_url: "https://forum.mikrotik.com/t/slug/7/3", runs_as: "r", license: "l", main_use: "m", links: [], topic_id: 7, checked: "2026-12-08", ...r,
  });

  test("short topic link, with the post number when the tool has no thread of its own", () => {
    expect(topicLink(row({}))).toBe("https://forum.mikrotik.com/t/7");
    expect(topicLink(row({ post_number: 3 }))).toBe("https://forum.mikrotik.com/t/7/3");
    expect(topicLink(row({ topic_id: null }))).toBe("https://forum.mikrotik.com/t/slug/7/3");
  });
});

describe("checkCaps", () => {
  const row: AnnalsRow = {
    tool: "T", topic_url: "https://forum.mikrotik.com/t/x/1", runs_as: "Desktop", license: "Free",
    main_use: "Ok", links: [], topic_id: 1, checked: "2026-12-08",
  };
  const annals = (r: Partial<AnnalsRow>, caps: Partial<Annals["caps"]> = {}): Annals => ({
    topic_id: 1, post_number: 1, intro: "", last_checked: "2026-12-08", checked_note: "", unlisted: [],
    caps: { tool: 64, runs_as: 64, license: 96, main_use: 128, links: 64, ...caps },
    sections: [{ title: "S", rows: [{ ...row, ...r }] }],
  });

  test("throws when a column cap is missing, instead of skipping that column", () => {
    const a = annals({});
    delete (a.caps as Partial<Annals["caps"]>).main_use;
    expect(() => checkCaps(a)).toThrow("caps.main_use");
  });

  test("rejects cells that would break the table", () => {
    expect(checkCaps(annals({ license: "Free | paid" }))[0]?.problem).toContain("pipe");
    expect(checkCaps(annals({ main_use: "two\nlines" }))[0]?.problem).toContain("newline");
  });

  test("reports a cell one character over its cap", () => {
    expect(checkCaps(annals({ main_use: "x".repeat(5) }, { main_use: 4 }))).toEqual([
      { tool: "T", column: "main_use", problem: "5/4 visible characters" },
    ]);
  });
});

describe("signals", () => {
  test("githubRepo takes owner/repo and ignores deeper paths, anchors, and .git", () => {
    expect(githubRepo("https://github.com/a/b")).toBe("a/b");
    expect(githubRepo("https://github.com/a/b.js#license")).toBe("a/b.js");
    expect(githubRepo("https://github.com/a/b/tree/main")).toBe("a/b");
    expect(githubRepo("https://github.com/a/b.git")).toBe("a/b");
    expect(githubRepo("https://example.com/a/b")).toBeNull();
  });

  test("stars follow the link to that repo only", () => {
    const links = [{ label: "Site", url: "https://x.io" }, { label: "Repo", url: "https://github.com/a/b#readme" }];
    expect(linksCell(links, { "a/b": 12 })).toBe("[Site](https://x.io) · [Repo](https://github.com/a/b#readme) ★12");
    expect(visibleLength(linksCell(links, { "a/b": 12 }))).toBe(15);
  });

  test("reactions render 👍 ❤️ 👎 in that order and omit zeros", () => {
    expect(reactionsText({ "-1": 2, heart: 3, "+1": 4 })).toBe(" 👍4 ❤️3 👎2");
    expect(reactionsText({ heart: 0, "-1": 1 })).toBe(" 👎1");
    expect(reactionsText(undefined)).toBe("");
    expect(visibleLength(reactionsText({ heart: 3 }))).toBe(2);
  });

  test("the snapshot sentence appears only with signals_as_of", () => {
    const a: Annals = {
      topic_id: 1, post_number: 1, intro: "I", last_checked: "2026-12-08", checked_note: "N", unlisted: [],
      caps: { tool: 64, runs_as: 64, license: 96, main_use: 128, links: 64 }, sections: [],
    };
    expect(renderAnnals(a)).not.toContain("GitHub stars");
    expect(renderAnnals({ ...a, signals_as_of: "2026-12-08" })).toContain("GitHub stars, as of December 8, 2026");
  });
});

describe("sweep", () => {
  const row = (topic_id: number, extra: Partial<AnnalsRow> = {}): AnnalsRow => ({
    tool: `T${topic_id}`, topic_url: "u", runs_as: "r", license: "l", main_use: "m", links: [], topic_id, checked: "2026-12-05", ...extra,
  });
  const a: Annals = {
    topic_id: 1, post_number: 1, intro: "", last_checked: "2026-12-05", checked_note: "", unlisted: [],
    caps: { tool: 64, runs_as: 64, license: 96, main_use: 128, links: 64 },
    sections: [{ title: "S", rows: [row(10), row(11), row(12, { thread_read: "2026-12-08" })] }],
  };
  const topic = (topic_id: number, last_post_at: string): SweepTopic => ({ topic_id, title: null, created_at: "2026-01-01", last_post_at, likes: 0 });
  const triage = (topic_id: number, decision: TriageEntry["decision"]): TriageEntry => ({ topic_id, title: null, decision, note: "", date: "2026-12-08" });

  test("separates new, open, and changed", () => {
    const topics = [topic(1, "2026-12-09"), topic(10, "2026-12-06T01:00:00Z"), topic(11, "2026-12-05T23:00:00Z"),
      topic(12, "2026-12-07"), topic(20, "2026-12-01"), topic(21, "2026-12-01"), topic(22, "2026-12-01")];
    const r = sweep(a, [triage(21, "out"), triage(22, "watch")], topics);
    expect(r.fresh.map((t) => t.topic_id)).toEqual([20]); // the Annals topic itself and rows are never new
    expect(r.open.map((t) => t.topic_id)).toEqual([22]);
    expect(r.changed.map((t) => t.topic_id)).toEqual([10]); // 11 is same-day; 12 was read through a later date
  });

  test("unlisted topics are never new, and are gone once their thread leaves the category", () => {
    const unlisted: UnlistedEntry[] = [
      { tool: "U30", topic_id: 30, topic_url: "u", reason: "request", date: "2026-12-10" },
      { tool: "U31", topic_id: 31, topic_url: "u", reason: "unavailable", date: "2026-12-10" },
    ];
    const r = sweep({ ...a, unlisted }, [], [topic(30, "2026-12-01")]);
    expect(r.fresh).toEqual([]);
    expect(r.gone.map((u) => u.topic_id)).toEqual([31]);
  });
});

describe("renderUnlisted", () => {
  test("groups by reason, links the thread only, and is empty with no entries", () => {
    expect(renderUnlisted([])).toBe("");
    const out = renderUnlisted([
      { tool: "Gone", topic_id: 2, topic_url: "u", reason: "unavailable", note: "site 404", date: "2026-12-08" },
      { tool: "Mine", topic_id: 1, topic_url: "u", reason: "request", date: "2026-12-10" },
    ]);
    expect(out).toBe([
      "> **Unlisted** — 3rd party tools threads not in the table.",
      ">",
      "> - At the author’s request: [Mine](https://forum.mikrotik.com/t/1)",
      "> - Unavailable when checked: [Gone](https://forum.mikrotik.com/t/2) (site 404)",
    ].join("\n"));
  });
});

describe("annals.json", async () => {
  const dir = path.join(import.meta.dirname, "..", "forum", "annals");
  const annals = (await Bun.file(path.join(dir, "annals.json")).json()) as Annals;

  test("every cell is valid and within its column cap", () => {
    expect(checkCaps(annals)).toEqual([]);
  });

  test("the committed rendered post matches annals.json", async () => {
    const rendered = await Bun.file(path.join(dir, `${annals.topic_id}-${annals.post_number}.md`)).text();
    expect(rendered).toBe(`${renderAnnals(annals)}\n`);
  });

  test("the rendered post fits the forum's max_post_length", () => {
    expect([...renderAnnals(annals)].length).toBeLessThanOrEqual(MAX_POST_LENGTH);
  });

  test("every row has a forum topic and a checked date", () => {
    for (const r of annals.sections.flatMap((s) => s.rows)) {
      expect(r.topic_id, r.tool).toBeGreaterThan(0);
      expect(r.checked, r.tool).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  test("renders the post-wide checked date in long form", () => {
    expect(formatCheckedDate("2026-12-05")).toBe("December 5, 2026");
    expect(renderAnnals(annals)).toContain(`Last checked ${formatCheckedDate(annals.last_checked)}.`);
  });
});

describe("triage.json", async () => {
  const dir = path.join(import.meta.dirname, "..", "forum", "annals");
  const annals = (await Bun.file(path.join(dir, "annals.json")).json()) as Annals;
  const triage = (await Bun.file(path.join(dir, "triage.json")).json()) as TriageEntry[];

  test("entries are unique, dated, use a known decision, and never shadow a row", () => {
    const rows = new Set(annals.sections.flatMap((s) => s.rows.map((r) => r.topic_id)));
    expect(new Set(triage.map((t) => t.topic_id)).size).toBe(triage.length);
    for (const t of triage) {
      expect(TRIAGE_DECISIONS, String(t.topic_id)).toContain(t.decision);
      expect(t.date, String(t.topic_id)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(t.note.length, String(t.topic_id)).toBeGreaterThan(0);
      expect(rows.has(t.topic_id), `${t.topic_id} has a row — drop its triage entry`).toBe(false);
    }
  });

  test("unlisted entries are unique, dated, use a known reason, and shadow no row or triage entry", () => {
    const taken = new Set([...annals.sections.flatMap((s) => s.rows.map((r) => r.topic_id)), ...triage.map((t) => t.topic_id)]);
    expect(new Set(annals.unlisted.map((u) => u.topic_id)).size).toBe(annals.unlisted.length);
    for (const u of annals.unlisted) {
      expect(Object.keys(UNLISTED_REASONS), u.tool).toContain(u.reason);
      expect(u.date, u.tool).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(taken.has(u.topic_id), `${u.tool} also has a row or triage entry`).toBe(false);
    }
  });

  test("every dup points at an indexed or triaged topic", () => {
    const known = new Set([...annals.sections.flatMap((s) => s.rows.map((r) => r.topic_id)), ...triage.map((t) => t.topic_id)]);
    for (const t of triage.filter((e) => e.decision === "dup")) expect(known.has(t.of ?? -1), String(t.topic_id)).toBe(true);
  });
});
