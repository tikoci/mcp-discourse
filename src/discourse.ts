/**
 * discourse.ts — live forum.mikrotik.com fetch/cache helpers.
 */

import { db, upsertPost } from "./db.ts";

export const FORUM_BASE_URL = "https://forum.mikrotik.com";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PAGE_DELAY_MS = 500;
const POST_BATCH_SIZE = 100;

export type ParsedDiscourseUrl = {
  topicId: number | null;
  postNumber: number | null;
  slug: string | null;
};

export type BookmarkRow = {
  bookmarkable_id: number;
  bookmarkable_type: string;
  link: string | null;
  name: string | null;
  created_at: string | null;
  updated_at: string | null;
  reminder_at: string | null;
  reminder_last_sent_at: string | null;
  reminder_set_at: string | null;
  auto_delete_preference: string | null;
};

export type ResolvedTarget = {
  topicId: number | null;
  postId: number | null;
  postNumber: number | null;
  slug: string | null;
  url: string | null;
  source: string;
  warnings: string[];
};

export type TopicFetchCacheRow = {
  topic_id: number;
  topic_slug: string | null;
  topic_title: string | null;
  url: string | null;
  posts_count: number | null;
  highest_post_number: number | null;
  fetched_at: string;
  source_url: string;
  raw_json: string;
};

export type LiveTopicFetchResult = {
  topic_id: number;
  fetched: boolean;
  cache_hit: boolean;
  fetched_at: string | null;
  source_url: string;
  posts_upserted: number;
  warnings: string[];
};

type DiscoursePost = {
  id?: number;
  user_id?: number;
  username?: string;
  topic_id?: number;
  topic_slug?: string;
  post_number?: number;
  post_url?: string;
  created_at?: string;
  updated_at?: string;
  raw?: string;
  cooked?: string;
  reply_count?: number;
  reads?: number;
  readers_count?: number;
  score?: number;
  reply_to_post_number?: number | null;
  actions_summary?: Array<{ id?: number; count?: number }>;
  [key: string]: unknown;
};

type DiscourseTopic = {
  id?: number;
  title?: string;
  slug?: string;
  posts_count?: number;
  post_stream?: {
    stream?: number[];
    posts?: DiscoursePost[];
  };
  category_id?: number;
  [key: string]: unknown;
};

function absoluteForumUrl(pathOrUrl: string): string {
  return new URL(pathOrUrl, FORUM_BASE_URL).toString();
}

export function canonicalPostUrl(slug: string | null, topicId: number, postNumber: number): string {
  const safeSlug = slug?.trim() || "topic";
  return `${FORUM_BASE_URL}/t/${safeSlug}/${topicId}/${postNumber}`;
}

export function canonicalTopicUrl(slug: string | null, topicId: number): string {
  const safeSlug = slug?.trim() || "topic";
  return `${FORUM_BASE_URL}/t/${safeSlug}/${topicId}`;
}

export function parseDiscourseUrl(value: string | null | undefined): ParsedDiscourseUrl {
  if (!value?.trim()) return { topicId: null, postNumber: null, slug: null };
  let pathname: string;
  try {
    pathname = new URL(value, FORUM_BASE_URL).pathname;
  } catch {
    return { topicId: null, postNumber: null, slug: null };
  }

  const postUrlMatch = pathname.match(/^\/t\/([^/]+)\/(\d+)(?:\.json)?(?:\/(\d+))?\/?$/);
  if (postUrlMatch) {
    return {
      slug: postUrlMatch[1],
      topicId: Number.parseInt(postUrlMatch[2], 10),
      postNumber: postUrlMatch[3] ? Number.parseInt(postUrlMatch[3], 10) : null,
    };
  }

  const topicJsonMatch = pathname.match(/^\/t\/(\d+)(?:\.json|\/posts\.json)?\/?$/);
  if (topicJsonMatch) {
    return { slug: null, topicId: Number.parseInt(topicJsonMatch[1], 10), postNumber: null };
  }

  return { topicId: null, postNumber: null, slug: null };
}

export function resolveTarget(options: {
  topicId?: number | null;
  postId?: number | null;
  url?: string | null;
  bookmark?: BookmarkRow | null;
}): ResolvedTarget {
  const warnings: string[] = [];
  const parsed = parseDiscourseUrl(options.url ?? options.bookmark?.link);
  let topicId = options.topicId ?? parsed.topicId;
  let postNumber = parsed.postNumber;
  let postId = options.postId ?? null;
  let slug = parsed.slug;
  const bookmark = options.bookmark;

  if (bookmark) {
    const bookmarkType = bookmark.bookmarkable_type.toLowerCase();
    if (bookmarkType === "topic") {
      topicId = topicId ?? bookmark.bookmarkable_id;
    } else if (bookmarkType === "post") {
      postId = postId ?? bookmark.bookmarkable_id;
    }
  }

  if (postId != null && topicId == null) {
    const row = db.prepare(
      "SELECT topic_id, post_number, url FROM posts WHERE id = ? OR discourse_post_id = ? LIMIT 1",
    ).get(postId, postId) as { topic_id: number | null; post_number: number | null; url: string | null } | null;
    if (row) {
      topicId = row.topic_id;
      postNumber = postNumber ?? row.post_number;
      const localParsed = parseDiscourseUrl(row.url);
      slug = slug ?? localParsed.slug;
    }
  }

  if (topicId == null && options.url) warnings.push(`Could not parse topic_id from URL: ${options.url}`);
  if (topicId == null && bookmark?.link) warnings.push(`Could not resolve bookmarked ${bookmark.bookmarkable_type} ${bookmark.bookmarkable_id} from link`);
  if (topicId == null && bookmark && !bookmark.link) warnings.push(`Bookmark ${bookmark.bookmarkable_type} ${bookmark.bookmarkable_id} has no link; live post lookup is required`);

  return {
    topicId,
    postId,
    postNumber,
    slug,
    url: options.url ?? bookmark?.link ?? null,
    source: bookmark ? "bookmark" : options.url ? "url" : options.postId ? "post_id" : "topic_id",
    warnings,
  };
}

export function getCachedTopic(topicId: number): TopicFetchCacheRow | null {
  return db.prepare("SELECT * FROM topic_fetches WHERE topic_id = ? LIMIT 1").get(topicId) as TopicFetchCacheRow | null;
}

function isCacheFresh(row: TopicFetchCacheRow | null, ttlMs: number): boolean {
  if (!row) return false;
  const fetchedAt = Date.parse(row.fetched_at);
  return Number.isFinite(fetchedAt) && Date.now() - fetchedAt < ttlMs;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`GET ${url} failed: ${response.status} ${response.statusText}`);
  }
  return await response.json() as T;
}

async function delay(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function getLikeCount(post: DiscoursePost): number | null {
  const likeAction = post.actions_summary?.find((action) => action.id === 2);
  return typeof likeAction?.count === "number" ? likeAction.count : null;
}

function postMetadata(post: DiscoursePost): string {
  const {
    raw: _raw,
    cooked: _cooked,
    actions_summary: _actionsSummary,
    ...rest
  } = post;
  return JSON.stringify({ source: "live_fetch", ...rest });
}

function upsertLivePost(topic: DiscourseTopic, post: DiscoursePost): number {
  const topicId = post.topic_id ?? topic.id;
  const postNumber = post.post_number;
  if (!post.id || !topicId || !postNumber) return 0;
  const slug = post.topic_slug ?? topic.slug ?? null;
  const postPath = post.post_url ? absoluteForumUrl(post.post_url) : canonicalPostUrl(slug, topicId, postNumber);
  return upsertPost({
    id: post.id,
    user_id: post.user_id ?? null,
    topic_id: topicId,
    post_number: postNumber,
    topic_title: topic.title ?? null,
    categories: topic.category_id == null ? null : String(topic.category_id),
    url: postPath,
    raw: post.raw ?? null,
    cooked: post.cooked ?? null,
    created_at: post.created_at ?? null,
    updated_at: post.updated_at ?? null,
    post_like_count: getLikeCount(post),
    reply_count: post.reply_count ?? null,
    discourse_post_id: post.id,
    author_username: post.username ?? null,
    live_fetch: true,
    other_json: postMetadata(post),
  });
}

function mergePosts(topic: DiscourseTopic, extraPosts: DiscoursePost[]): DiscourseTopic {
  const byId = new Map<number, DiscoursePost>();
  for (const post of topic.post_stream?.posts ?? []) {
    if (post.id != null) byId.set(post.id, post);
  }
  for (const post of extraPosts) {
    if (post.id != null) byId.set(post.id, post);
  }
  const stream = topic.post_stream?.stream ?? [...byId.keys()];
  const posts = [...byId.values()].sort((a, b) => (a.post_number ?? 0) - (b.post_number ?? 0));
  return { ...topic, post_stream: { ...topic.post_stream, stream, posts } };
}

async function fetchMissingPosts(topicId: number, postIds: number[]): Promise<DiscoursePost[]> {
  const posts: DiscoursePost[] = [];
  for (let i = 0; i < postIds.length; i += POST_BATCH_SIZE) {
    const chunk = postIds.slice(i, i + POST_BATCH_SIZE);
    if (i > 0) await delay(PAGE_DELAY_MS);
    const params = new URLSearchParams({ include_raw: "1" });
    for (const id of chunk) params.append("post_ids[]", String(id));
    const url = `${FORUM_BASE_URL}/t/${topicId}/posts.json?${params.toString()}`;
    const result = await fetchJson<{ post_stream?: { posts?: DiscoursePost[] }; posts?: DiscoursePost[] }>(url);
    posts.push(...(result.post_stream?.posts ?? result.posts ?? []));
  }
  return posts;
}

export async function resolvePostTarget(postId: number): Promise<ResolvedTarget> {
  const local = resolveTarget({ postId });
  if (local.topicId != null) return local;

  const url = `${FORUM_BASE_URL}/posts/${postId}.json?include_raw=1`;
  const post = await fetchJson<DiscoursePost>(url);
  const topicId = post.topic_id ?? null;
  const postNumber = post.post_number ?? null;
  const slug = post.topic_slug ?? null;
  if (topicId && post.id) {
    upsertLivePost({ id: topicId, slug: slug ?? undefined, title: undefined, post_stream: { posts: [post] } }, post);
  }
  return {
    topicId,
    postId,
    postNumber,
    slug,
    url: post.post_url ? absoluteForumUrl(post.post_url) : topicId && postNumber ? canonicalPostUrl(slug, topicId, postNumber) : null,
    source: "post_id_live_lookup",
    warnings: topicId == null ? [`Could not resolve post_id ${postId} to a topic`] : [],
  };
}

export async function fetchTopic(options: {
  topicId?: number | null;
  postId?: number | null;
  url?: string | null;
  refresh?: boolean;
  cacheTtlMs?: number;
}): Promise<LiveTopicFetchResult> {
  let target = resolveTarget(options);
  const warnings = [...target.warnings];
  if (target.topicId == null && target.postId != null) {
    try {
      target = await resolvePostTarget(target.postId);
      warnings.push(...target.warnings);
    } catch (err) {
      warnings.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (target.topicId == null) {
    return {
      topic_id: 0,
      fetched: false,
      cache_hit: false,
      fetched_at: null,
      source_url: "",
      posts_upserted: 0,
      warnings: warnings.length ? warnings : ["No topic_id could be resolved for live fetch"],
    };
  }

  const topicId = target.topicId;
  const sourceUrl = `${FORUM_BASE_URL}/t/${topicId}.json?include_raw=1`;
  const cached = getCachedTopic(topicId);
  if (!options.refresh && isCacheFresh(cached, options.cacheTtlMs ?? CACHE_TTL_MS)) {
    return {
      topic_id: topicId,
      fetched: false,
      cache_hit: true,
      fetched_at: cached?.fetched_at ?? null,
      source_url: cached?.source_url ?? sourceUrl,
      posts_upserted: 0,
      warnings,
    };
  }

  try {
    const topic = await fetchJson<DiscourseTopic>(sourceUrl);
    const loadedIds = new Set((topic.post_stream?.posts ?? []).map((post) => post.id).filter((id): id is number => typeof id === "number"));
    const streamIds = topic.post_stream?.stream ?? [];
    const missingIds = streamIds.filter((id) => !loadedIds.has(id));
    const extraPosts = missingIds.length ? await fetchMissingPosts(topicId, missingIds) : [];
    const fullTopic = mergePosts(topic, extraPosts);
    const posts = fullTopic.post_stream?.posts ?? [];
    let postsUpserted = 0;
    db.transaction(() => {
      for (const post of posts) {
        if (upsertLivePost(fullTopic, post)) postsUpserted++;
      }
      const highestPostNumber = posts.reduce((max, post) => Math.max(max, post.post_number ?? 0), 0);
      const fetchedAt = new Date().toISOString();
      db.prepare(`
        INSERT INTO topic_fetches
          (topic_id, topic_slug, topic_title, url, posts_count, highest_post_number, fetched_at, source_url, raw_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(topic_id) DO UPDATE SET
          topic_slug = excluded.topic_slug,
          topic_title = excluded.topic_title,
          url = excluded.url,
          posts_count = excluded.posts_count,
          highest_post_number = excluded.highest_post_number,
          fetched_at = excluded.fetched_at,
          source_url = excluded.source_url,
          raw_json = excluded.raw_json
      `).run(
        topicId,
        fullTopic.slug ?? target.slug ?? null,
        fullTopic.title ?? null,
        canonicalTopicUrl(fullTopic.slug ?? target.slug ?? null, topicId),
        fullTopic.posts_count ?? posts.length,
        highestPostNumber,
        fetchedAt,
        sourceUrl,
        JSON.stringify(fullTopic),
      );
    })();
    return {
      topic_id: topicId,
      fetched: true,
      cache_hit: false,
      fetched_at: new Date().toISOString(),
      source_url: sourceUrl,
      posts_upserted: postsUpserted,
      warnings,
    };
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : String(err));
    return {
      topic_id: topicId,
      fetched: false,
      cache_hit: false,
      fetched_at: cached?.fetched_at ?? null,
      source_url: cached?.source_url ?? sourceUrl,
      posts_upserted: 0,
      warnings,
    };
  }
}
