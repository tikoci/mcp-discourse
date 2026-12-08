/**
 * tracked.test.ts — the tracked-thread report and the committed forum/tracked.json. No DB, no network.
 */
import { describe, expect, test } from "bun:test";
import path from "node:path";
import { type ThreadPost, type TrackedThread, trackedReport } from "./tracked.ts";

const post = (post_number: number): ThreadPost => ({ post_number, author_username: "u", created_at: "2026-12-08", raw: "x" });
const thread: TrackedThread = { topic_id: 1, title: "T", why: "w", read_through: 2, package: "@x/y", posted_version: "1.0.0" };

describe("trackedReport", () => {
  test("lists only replies after read_through, in order", () => {
    expect(trackedReport(thread, [post(4), post(1), post(3), post(2)], "1.0.0").replies.map((p) => p.post_number)).toEqual([3, 4]);
  });

  test("flags a release only when npm latest differs from the posted version", () => {
    expect(trackedReport(thread, [], "1.0.0").release).toBeNull();
    expect(trackedReport(thread, [], "1.1.0").release).toBe("1.1.0");
    expect(trackedReport({ ...thread, package: undefined }, [], "1.1.0").release).toBeNull();
  });
});

describe("tracked.json", async () => {
  const tracked = (await Bun.file(path.join(import.meta.dirname, "..", "forum", "tracked.json")).json()) as TrackedThread[];

  test("entries are unique topics with a reason and a read_through", () => {
    expect(new Set(tracked.map((t) => t.topic_id)).size).toBe(tracked.length);
    for (const t of tracked) {
      expect(t.topic_id, t.title).toBeGreaterThan(0);
      expect(t.why.length, t.title).toBeGreaterThan(0);
      expect(t.read_through, t.title).toBeGreaterThanOrEqual(1);
      expect(Boolean(t.package), t.title).toBe(Boolean(t.posted_version));
    }
  });
});
