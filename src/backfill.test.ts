/**
 * backfill.test.ts — thread-backfill planning and result accounting.
 *
 * Runs against an isolated :memory: database (schema via initDb), so these
 * tests never touch the live archive — DB_PATH=:memory: passes or fails the
 * same here. planThreadBackfill is pure (no I/O); backfillThreads is exercised
 * with a stub fetchFn so no network happens. Run with `bun test`.
 */
import { describe, expect, test } from "bun:test";

process.env.DB_PATH = ":memory:";
const { initDb } = await import("./db.ts");
initDb();
const { backfillCategories, backfillThreads, parseCategorySpec, planThreadBackfill, selectCategoryTopics } = await import("./discourse.ts");

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-10-22T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

describe("planThreadBackfill", () => {
  test("missing or null cache entries are stale", () => {
    const { fresh, stale } = planThreadBackfill([1, 2, 3], new Map([[2, null]]), 24 * HOUR, NOW);
    expect(fresh).toEqual([]);
    expect(stale).toEqual([1, 2, 3]);
  });

  test("fresh entries are skipped, old ones refetched", () => {
    const times = new Map<number, string | null>([
      [1, iso(NOW - HOUR)],
      [2, iso(NOW - 25 * HOUR)],
    ]);
    const { fresh, stale } = planThreadBackfill([1, 2], times, 24 * HOUR, NOW);
    expect(fresh).toEqual([1]);
    expect(stale).toEqual([2]);
  });

  test("invalid timestamps are stale, not fresh", () => {
    const { fresh, stale } = planThreadBackfill([1], new Map([[1, "not-a-date"]]), 24 * HOUR, NOW);
    expect(fresh).toEqual([]);
    expect(stale).toEqual([1]);
  });

  test("entry exactly at the TTL boundary is stale", () => {
    const { fresh, stale } = planThreadBackfill([1], new Map([[1, iso(NOW - 24 * HOUR)]]), 24 * HOUR, NOW);
    expect(fresh).toEqual([]);
    expect(stale).toEqual([1]);
  });
});

describe("backfillThreads", () => {
  test("counts fetched topics via stub fetch", async () => {
    const seen: number[] = [];
    const result = await backfillThreads({
      topicIds: [11, 12],
      delayMs: 0,
      ttlMs: 0, // everything stale
      fetchFn: async ({ topicId }) => {
        seen.push(topicId ?? 0);
        return {
          topic_id: topicId ?? 0, fetched: true, cache_hit: false,
          fetched_at: iso(NOW), source_url: "", posts_upserted: 3, warnings: [],
        };
      },
    });
    expect(seen).toEqual([11, 12]);
    expect(result.attempted).toBe(2);
    expect(result.fetched).toBe(2);
    expect(result.failed).toBe(0);
  });

  test("fetch failures are counted, warned, and do not throw", async () => {
    const result = await backfillThreads({
      topicIds: [13],
      delayMs: 0,
      ttlMs: 0,
      fetchFn: async () => { throw new Error("boom"); },
    });
    expect(result.attempted).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.warnings).toEqual(["topic 13: boom"]);
  });

  test("thread limit chunks the queue", async () => {
    let calls = 0;
    const result = await backfillThreads({
      topicIds: [21, 22, 23],
      limit: 2,
      delayMs: 0,
      ttlMs: 0,
      fetchFn: async ({ topicId }) => {
        calls++;
        return {
          topic_id: topicId ?? 0, fetched: true, cache_hit: false,
          fetched_at: iso(NOW), source_url: "", posts_upserted: 1, warnings: [],
        };
      },
    });
    expect(calls).toBe(2);
    expect(result.attempted).toBe(2);
    expect(result.fetched).toBe(2);
  });
});

describe("parseCategorySpec", () => {
  test("parses ids with optional per-category since dates", () => {
    expect(parseCategorySpec("5:2025-10-22,24")).toEqual([
      { id: 5, since: "2025-10-22" },
      { id: 24 },
    ]);
  });

  test("skips invalid entries, empty spec disables", () => {
    expect(parseCategorySpec("abc,0,-3, 7 ")).toEqual([{ id: 7 }]);
    expect(parseCategorySpec("")).toEqual([]);
  });
});

describe("selectCategoryTopics", () => {
  const topics = [
    { id: 1, created_at: "2025-06-01T00:00:00.000Z", posts_count: 5, title: "new" },
    { id: 2, created_at: "2023-01-01T00:00:00.000Z", posts_count: 5, title: "old" },
    { id: 3, created_at: null, posts_count: 5, title: "undated" },
  ];

  test("since filter drops old and undated topics", () => {
    expect(selectCategoryTopics(topics, { since: "2025-01-01" }).map((t) => t.id)).toEqual([1]);
  });

  test("invalid since is ignored, limit chunks", () => {
    expect(selectCategoryTopics(topics, { since: "not-a-date" }).length).toBe(3);
    expect(selectCategoryTopics(topics, { limit: 2 }).map((t) => t.id)).toEqual([1, 2]);
  });
});

describe("backfillCategories", () => {
  const okFetch = async ({ topicId }: { topicId?: number | null }) => ({
    topic_id: topicId ?? 0, fetched: true, cache_hit: false,
    fetched_at: iso(NOW), source_url: "", posts_upserted: 2, warnings: [] as string[],
  });

  test("lists pages, filters by since, fetches the rest", async () => {
    const pages: Record<string, Array<{ id: number; created_at: string | null; posts_count: number; title: string }>> = {
      "5:0": [
        { id: 11, created_at: "2025-06-01T00:00:00.000Z", posts_count: 4, title: "a" },
        { id: 12, created_at: "2023-01-01T00:00:00.000Z", posts_count: 4, title: "b" },
      ],
      "5:1": [],
    };
    const seen: number[] = [];
    const result = await backfillCategories({
      categories: [{ id: 5, since: "2025-01-01" }],
      delayMs: 0,
      ttlMs: 0,
      listFn: async (categoryId, page) => pages[`${categoryId}:${page}`] ?? [],
      fetchFn: async (opts) => { seen.push(opts.topicId ?? 0); return okFetch(opts); },
    });
    expect(seen).toEqual([11]);
    expect(result.attempted).toBe(1);
    expect(result.fetched).toBe(1);
    expect(result.failed).toBe(0);
  });

  test("walks every list page until an empty one, not just the first", async () => {
    const mk = (id: number) => ({ id, created_at: "2025-06-01T00:00:00.000Z", posts_count: 1, title: `t${id}` });
    const pages = [[mk(1), mk(2)], [mk(3)], []];
    const seen: number[] = [];
    const result = await backfillCategories({
      categories: [{ id: 7 }],
      delayMs: 0,
      ttlMs: 0,
      listFn: async (_cat, page) => pages[page] ?? [],
      fetchFn: async (opts) => {
        seen.push(opts.topicId ?? 0);
        return { topic_id: opts.topicId ?? 0, fetched: true, cache_hit: false, fetched_at: iso(NOW), source_url: "", posts_upserted: 1, warnings: [] as string[] };
      },
    });
    expect(seen).toEqual([1, 2, 3]);
    expect(result.fetched).toBe(3);
  });

  test("a stale topic whose listed posts_count matches the cache is not re-fetched", async () => {
    const { db } = await import("./db.ts");
    const old = iso(NOW - 48 * HOUR);
    const ins = db.prepare(
      "INSERT OR REPLACE INTO topic_fetches (topic_id, posts_count, fetched_at, source_url, raw_json) VALUES (?, ?, ?, '', '{}')",
    );
    ins.run(501, 4, old);
    ins.run(502, 4, old);
    const mk = (id: number, posts_count: number) => ({ id, created_at: "2025-06-01T00:00:00.000Z", posts_count, title: `t${id}` });
    const pages = [[mk(501, 4), mk(502, 5), mk(503, 1)], []];
    const seen: number[] = [];
    const result = await backfillCategories({
      categories: [{ id: 24 }],
      delayMs: 0,
      listFn: async (_cat, page) => pages[page] ?? [],
      fetchFn: async (opts) => { seen.push(opts.topicId ?? 0); return okFetch(opts); },
    });
    expect(seen).toEqual([502, 503]);
    expect(result.cacheHits).toBe(1);
  });

  test("listing failure warns without throwing, fetch failure counts", async () => {
    const result = await backfillCategories({
      categories: [{ id: 99 }],
      delayMs: 0,
      ttlMs: 0,
      listFn: async () => { throw new Error("nope"); },
      fetchFn: async () => { throw new Error("boom"); },
    });
    expect(result.attempted).toBe(0);
    expect(result.warnings).toEqual(["category 99: nope"]);
  });
});
