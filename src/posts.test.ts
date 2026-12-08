/**
 * posts.test.ts — post identity across topic renames and CSV/live merges.
 *
 * Posts are keyed by (topic_id, post_number), not url: the url embeds the
 * topic slug, which changes when a topic is renamed. Isolated :memory: DB.
 */
import { describe, expect, test } from "bun:test";

process.env.DB_PATH = ":memory:";
const { db, initDb, upsertPost } = await import("./db.ts");
initDb();

const FORUM = "https://forum.mikrotik.com";
const rows = (topicId: number) =>
  db.prepare("SELECT id, url, topic_title, raw, user_id, live_fetch FROM posts WHERE topic_id = ? ORDER BY post_number")
    .all(topicId) as Array<{ id: number; url: string; topic_title: string; raw: string; user_id: number | null; live_fetch: number }>;

describe("upsertPost identity", () => {
  test("a live re-fetch after a topic rename updates the same row", () => {
    const first = upsertPost({ topic_id: 100, post_number: 1, url: `${FORUM}/t/old-name/100/1`, topic_title: "Old name",
      raw: "v1", discourse_post_id: 9001, live_fetch: true });
    const second = upsertPost({ topic_id: 100, post_number: 1, url: `${FORUM}/t/new-name/100/1`, topic_title: "New name",
      raw: "v2", discourse_post_id: 9001, live_fetch: true });
    expect(second).toBe(first);
    expect(rows(100)).toMatchObject([{ url: `${FORUM}/t/new-name/100/1`, topic_title: "New name", raw: "v2" }]);
  });

  test("a CSV row with a stale slug merges into the live row without reverting it", () => {
    upsertPost({ topic_id: 100, post_number: 1, url: `${FORUM}/t/old-name/100/1`, topic_title: "Old name",
      raw: "v2", user_id: 35567 });
    expect(rows(100)).toMatchObject([{ url: `${FORUM}/t/new-name/100/1`, topic_title: "New name", live_fetch: 1 }]);
  });

  test("a live fetch without a title keeps the existing title", () => {
    upsertPost({ topic_id: 100, post_number: 1, url: `${FORUM}/t/new-name/100/1`, raw: "v3", live_fetch: true });
    expect(rows(100)).toMatchObject([{ topic_title: "New name", raw: "v3" }]);
  });

  test("a CSV-first post is upgraded in place by its live copy", () => {
    const csv = upsertPost({ topic_id: 200, post_number: 4, url: `${FORUM}/t/before/200/4`, topic_title: "Before", raw: "mine" });
    const live = upsertPost({ topic_id: 200, post_number: 4, url: `${FORUM}/t/after/200/4`, topic_title: "After",
      raw: "mine", discourse_post_id: 9002, live_fetch: true });
    expect(live).toBe(csv);
    expect(rows(200)).toMatchObject([{ url: `${FORUM}/t/after/200/4`, topic_title: "After", live_fetch: 1 }]);
  });
});
