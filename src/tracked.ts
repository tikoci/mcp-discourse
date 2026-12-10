#!/usr/bin/env bun
/**
 * tracked.ts — watch the forum threads Amm0Bot maintains (forum/tracked.json).
 *
 * For each thread: replies after `read_through` (refreshed into the archive on the
 * 24h cache, or now with --refresh), and — for project announcements — whether the
 * npm `latest` version moved past the one the post names (`posted_version`).
 *
 *   bun run tracked              report
 *   bun run tracked -- --refresh bypass the 24h fetch cache
 *
 * After reading the new replies, set that entry's `read_through` to the last post
 * number; after editing the post for a new release, set `posted_version`.
 */

import path from "node:path";

export type TrackedThread = {
  topic_id: number;
  title: string;
  /** Why Amm0Bot watches it — what a reply or release would mean. */
  why: string;
  /** Draft folder for this thread, if any. */
  folder?: string | undefined;
  /** Last post number already read and handled. */
  read_through: number;
  /** npm package the post documents, and the version it names. */
  package?: string | undefined;
  posted_version?: string | undefined;
};

export type ThreadPost = { post_number: number; author_username: string | null; created_at: string; raw: string | null };

/** Pure: what needs attention on one tracked thread. */
export function trackedReport(t: TrackedThread, posts: ThreadPost[], latestVersion: string | null) {
  return {
    replies: posts.filter((p) => p.post_number > t.read_through).sort((a, b) => a.post_number - b.post_number),
    release: t.package && latestVersion && latestVersion !== t.posted_version ? latestVersion : null,
  };
}

async function npmLatest(pkg: string): Promise<string | null> {
  const res = await fetch(`https://registry.npmjs.org/${pkg.replace("/", "%2f")}`);
  if (!res.ok) throw new Error(`npm registry ${res.status} for ${pkg}`);
  const doc = (await res.json()) as { "dist-tags"?: Record<string, string> };
  return doc["dist-tags"]?.latest ?? null;
}

if (import.meta.main) {
  const { db } = await import("./db.ts");
  const { fetchTopic } = await import("./discourse.ts");
  const file = path.resolve(import.meta.dirname, "..", "forum", "tracked.json");
  const tracked = (await Bun.file(file).json()) as TrackedThread[];
  const refresh = process.argv.includes("--refresh");
  const postsOf = db.prepare(
    "SELECT post_number, author_username, created_at, raw FROM posts WHERE topic_id = ? AND post_number IS NOT NULL",
  );
  let attention = 0;
  for (const t of tracked) {
    const fetched = await fetchTopic({ topicId: t.topic_id, refresh });
    for (const w of fetched.warnings) console.error(`warning: ${t.topic_id}: ${w}`);
    const latest = t.package ? await npmLatest(t.package) : null;
    const { replies, release } = trackedReport(t, postsOf.all(t.topic_id) as ThreadPost[], latest);
    if (!replies.length && !release) continue;
    attention++;
    console.log(`## ${t.topic_id} ${t.title}\n   ${t.why}`);
    if (release) console.log(`   release: ${t.package} latest is ${release}; the post names ${t.posted_version}`);
    for (const p of replies) {
      const text = (p.raw ?? "").replace(/\s+/g, " ").slice(0, 140);
      console.log(`   #${p.post_number} ${p.author_username ?? "?"} ${p.created_at.slice(0, 10)}: ${text}`);
    }
  }
  console.log(`${attention} of ${tracked.length} tracked threads need attention`);
}
