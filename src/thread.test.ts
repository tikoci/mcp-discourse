/**
 * thread.test.ts — thread rendering contracts behind the Codex feedback:
 * author attribution, coverage accounting, and compact post shape.
 *
 * All units under test are pure (no DB, no network). Run with `bun test`.
 */
import { describe, expect, test } from "bun:test";
import {
  computeThreadCoverage,
  resolvePostAuthor,
  type ThreadPost,
  toCompactPost,
  toRawPost,
} from "./query.ts";

describe("resolvePostAuthor", () => {
  test("prefers the live forum username", () => {
    expect(resolvePostAuthor("rextended", "Amm0")).toBe("rextended");
  });
  test("falls back to the CSV import label", () => {
    expect(resolvePostAuthor(null, "Amm0Bot")).toBe("Amm0Bot");
  });
  test("yields unknown only when both are missing", () => {
    expect(resolvePostAuthor(null, null)).toBe("unknown");
  });
});

describe("computeThreadCoverage", () => {
  test("complete stream reports no gaps", () => {
    const coverage = computeThreadCoverage({
      streamIds: [101, 102, 103],
      idToPostNumber: { 101: 1, 102: 2, 103: 3 },
      presentDiscourseIds: [101, 102, 103],
      fetchedPostCount: 3,
      returnedPosts: 3,
    });
    expect(coverage).toEqual({
      expected_posts: 3,
      returned_posts: 3,
      missing_post_numbers: [],
      complete: true,
    });
  });

  test("names missing post numbers from the stream", () => {
    const coverage = computeThreadCoverage({
      streamIds: [101, 102, 103, 104],
      idToPostNumber: { 101: 1, 102: 2, 103: 3, 104: 4 },
      presentDiscourseIds: [101, 103],
      fetchedPostCount: 4,
      returnedPosts: 2,
    });
    expect(coverage.expected_posts).toBe(4);
    expect(coverage.returned_posts).toBe(2);
    expect(coverage.missing_post_numbers).toEqual([2, 4]);
    expect(coverage.complete).toBe(false);
  });

  test("unmapped missing IDs still count as incomplete", () => {
    const coverage = computeThreadCoverage({
      streamIds: [101, 999],
      idToPostNumber: { 101: 1 },
      presentDiscourseIds: [101],
      fetchedPostCount: 2,
      returnedPosts: 1,
    });
    expect(coverage.missing_post_numbers).toEqual([]);
    expect(coverage.complete).toBe(false);
  });

  test("no stream info reports unknown completeness, not success", () => {
    const coverage = computeThreadCoverage({
      streamIds: null,
      idToPostNumber: {},
      presentDiscourseIds: [101],
      fetchedPostCount: 5,
      returnedPosts: 1,
    });
    expect(coverage).toEqual({
      expected_posts: 5,
      returned_posts: 1,
      missing_post_numbers: [],
      complete: null,
    });
  });

  test("no stream and no count reports fully unknown coverage", () => {
    const coverage = computeThreadCoverage({
      streamIds: null,
      idToPostNumber: {},
      presentDiscourseIds: [],
      fetchedPostCount: null,
      returnedPosts: 0,
    });
    expect(coverage).toEqual({
      expected_posts: null,
      returned_posts: 0,
      missing_post_numbers: [],
      complete: null,
    });
  });
});

describe("toCompactPost", () => {
  const full: ThreadPost = {
    id: 1,
    discourse_post_id: 100,
    post_number: 2,
    username: "rextended",
    created_at: "2022-05-26T21:02:59.000Z",
    updated_at: "2022-05-26T21:02:59.000Z",
    url: "https://forum.mikrotik.com/t/x/1/2",
    raw: "# raw",
    cooked: "<h1>cooked</h1>",
    cooked_text: "cooked",
    excerpt: "excerpt",
    reply_count: 0,
    like_count: 3,
    visit_count: 7,
    live_fetch: true,
    code_blocks: [],
    tikbook_cell_marker: "<!-- marker -->",
  };

  test("drops raw/cooked/cooked_text but keeps reading content", () => {
    const compact = toCompactPost(full);
    expect(compact).not.toHaveProperty("raw");
    expect(compact).not.toHaveProperty("cooked");
    expect(compact).not.toHaveProperty("cooked_text");
    expect(compact.excerpt).toBe("excerpt");
    expect(compact.username).toBe("rextended");
    expect(compact.post_number).toBe(2);
    expect(compact.like_count).toBe(3);
    expect(compact.code_blocks).toEqual([]);
  });
});

describe("toRawPost", () => {
  const full: ThreadPost = {
    id: 1,
    discourse_post_id: 100,
    post_number: 2,
    username: "rextended",
    created_at: "2022-05-26T21:02:59.000Z",
    updated_at: "2022-05-26T21:02:59.000Z",
    url: "https://forum.mikrotik.com/t/x/1/2",
    raw: "# raw",
    cooked: "<h1>cooked</h1>",
    cooked_text: "cooked",
    excerpt: "excerpt",
    reply_count: 0,
    like_count: 3,
    visit_count: 7,
    live_fetch: true,
    code_blocks: [],
    tikbook_cell_marker: "<!-- marker -->",
  };

  test("keeps the one complete body, drops duplicate views", () => {
    const raw = toRawPost(full);
    expect(raw.raw).toBe("# raw");
    expect(raw).not.toHaveProperty("cooked");
    expect(raw).not.toHaveProperty("cooked_text");
    expect(raw).not.toHaveProperty("excerpt");
    expect(raw.username).toBe("rextended");
  });
});
