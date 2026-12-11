/**
 * discourse.ts — live forum.mikrotik.com fetch/cache helpers.
 */

import { db, upsertPost } from "./db.ts";

export const FORUM_BASE_URL = "https://forum.mikrotik.com";
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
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
  id?: number | undefined;
  title?: string | undefined;
  slug?: string | undefined;
  posts_count?: number | undefined;
  post_stream?: {
    stream?: number[] | undefined;
    posts?: DiscoursePost[] | undefined;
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
      slug: postUrlMatch[1] ?? null,
      topicId: Number.parseInt(postUrlMatch[2] ?? "", 10),
      postNumber: postUrlMatch[3] ? Number.parseInt(postUrlMatch[3], 10) : null,
    };
  }

  const topicJsonMatch = pathname.match(/^\/t\/(\d+)(?:\.json|\/posts\.json)?\/?$/);
  if (topicJsonMatch) {
    return { slug: null, topicId: Number.parseInt(topicJsonMatch[1] ?? "", 10), postNumber: null };
  }

  return { topicId: null, postNumber: null, slug: null };
}

export function resolveTarget(options: {
  topicId?: number | null | undefined;
  postId?: number | null | undefined;
  url?: string | null | undefined;
  bookmark?: BookmarkRow | null | undefined;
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

function responseCookies(res: Response): string[] {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof getSetCookie !== "function") return [];
  return getSetCookie.call(res.headers).map((c) => c.split(";")[0] ?? "").filter(Boolean);
}

// ---------------------------------------------------------------------------
// Optional bot authentication. When FORUM_BOT_USER / FORUM_BOT_PASSWORD are
// set, fetchJson logs the bot in once per process (Discourse session cookie)
// so live fetches run under the bot's rate limits and visibility. Without
// creds — or when login fails — requests go out anonymously as before.
// ---------------------------------------------------------------------------

let botCookie: string | null = null;
let botLoginAttempted = false;
let botLoginWarning: string | null = null;

async function ensureBotSession(): Promise<string | null> {
  if (botCookie || botLoginAttempted) return botCookie;
  botLoginAttempted = true;
  const user = process.env.FORUM_BOT_USER?.trim();
  const pass = process.env.FORUM_BOT_PASSWORD ?? "";
  if (!user || !pass) return null;
  try {
    const jar: string[] = [];
    const csrfRes = await fetch(`${FORUM_BASE_URL}/session/csrf.json`, {
      headers: { Accept: "application/json" },
    });
    jar.push(...responseCookies(csrfRes));
    if (!csrfRes.ok) throw new Error(`csrf request failed: ${csrfRes.status}`);
    const { csrf } = (await csrfRes.json()) as { csrf?: string };
    if (!csrf) throw new Error("no csrf token in response");
    const body = new URLSearchParams({ login: user, password: pass, authenticity_token: csrf });
    const loginRes = await fetch(`${FORUM_BASE_URL}/session.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        Cookie: jar.join("; "),
      },
      body: body.toString(),
    });
    jar.push(...responseCookies(loginRes));
    if (!loginRes.ok) throw new Error(`login failed: ${loginRes.status}`);
    botCookie = jar.join("; ") || null;
    if (!botCookie) throw new Error("login returned no session cookie");
  } catch (err) {
    botLoginWarning = err instanceof Error ? err.message : String(err);
    botCookie = null;
  }
  return botCookie;
}

export function botAuthStatus(): { configured: boolean; authenticated: boolean; warning: string | null } {
  const configured = Boolean(process.env.FORUM_BOT_USER?.trim() && process.env.FORUM_BOT_PASSWORD);
  return { configured, authenticated: botCookie != null, warning: botLoginWarning };
}

async function fetchJson<T>(url: string, attempt = 0): Promise<T> {
  const cookie = await ensureBotSession();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(url, { headers });
  if (response.status === 429 && attempt < 2) {
    const retryAfter = Number(response.headers.get("retry-after") ?? "30");
    await delay(Math.min(Math.max(retryAfter || 30, 5), 120) * 1000);
    return fetchJson<T>(url, attempt + 1);
  }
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
  // NOTE: local `id` is intentionally left NULL (auto rowid). CSV-imported
  // rows also use auto rowids, so claiming live forum IDs as local IDs would
  // collide with them (UNIQUE constraint failed: posts.id). The forum identity
  // lives in discourse_post_id, which every lookup checks alongside id.
  return upsertPost({
    id: null,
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
  topicId?: number | null | undefined;
  postId?: number | null | undefined;
  url?: string | null | undefined;
  refresh?: boolean | undefined;
  cacheTtlMs?: number | undefined;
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

// ---------------------------------------------------------------------------
// Thread backfill — fetch the full conversation for every topic in the
// archive, so search covers other users' replies too, not just our posts.
// Upserted posts flow into post_fts via the posts_* triggers, so backfilled
// threads are searchable immediately. Topics with a fresh cache entry are
// skipped, which makes repeat runs cheap.
// ---------------------------------------------------------------------------

export type ThreadBackfillOptions = {
  /** Topic IDs to backfill. Defaults to every non-PM topic in posts. */
  topicIds?: number[];
  /** Max topics to fetch (0 = no limit). Useful for chunking the first backfill. */
  limit?: number;
  /** Politeness delay between topic fetches. Defaults to 500ms. */
  delayMs?: number;
  /** Cache TTL for the fresh-skip. Defaults to 24h. */
  ttlMs?: number;
  /** Force re-fetch even when the cache is fresh. */
  refresh?: boolean;
  onProgress?: (done: number, total: number, topicId: number) => void;
  /** Test seam — defaults to fetchTopic. */
  fetchFn?: (options: {
    topicId?: number | null;
    postId?: number | null;
    url?: string | null;
    refresh?: boolean;
    cacheTtlMs?: number;
  }) => Promise<LiveTopicFetchResult>;
};

export type ThreadBackfillResult = {
  attempted: number;
  fetched: number;
  cacheHits: number;
  failed: number;
  warnings: string[];
};

/** Split topic IDs into fresh-cached vs needing a fetch. Pure — no I/O. */
export function planThreadBackfill(
  topicIds: number[],
  fetchedAtByTopic: Map<number, string | null>,
  ttlMs: number,
  nowMs = Date.now(),
): { fresh: number[]; stale: number[] } {
  const fresh: number[] = [];
  const stale: number[] = [];
  for (const id of topicIds) {
    const at = fetchedAtByTopic.get(id);
    const parsed = at ? Date.parse(at) : NaN;
    if (at && Number.isFinite(parsed) && nowMs - parsed < ttlMs) fresh.push(id);
    else stale.push(id);
  }
  return { fresh, stale };
}

export const DEFAULT_FETCH_CATEGORIES = "5,24";
const MAX_CATEGORY_PAGES = 25;

export type CategoryTopic = {
  id: number;
  created_at: string | null;
  posts_count: number | null;
  title: string | null;
};

async function fetchCategoryPage(categoryId: number, page: number): Promise<CategoryTopic[]> {
  const data = await fetchJson<{
    topic_list?: { topics?: Array<{ id?: unknown; created_at?: unknown; posts_count?: unknown; title?: unknown }> };
  }>(`${FORUM_BASE_URL}/c/${categoryId}.json?page=${page}`);
  const topics = data.topic_list?.topics ?? [];
  return topics
    .filter((t) => typeof t?.id === "number")
    .map((t) => ({
      id: t.id as number,
      created_at: typeof t.created_at === "string" ? (t.created_at as string) : null,
      posts_count: typeof t.posts_count === "number" ? (t.posts_count as number) : null,
      title: typeof t.title === "string" ? (t.title as string) : null,
    }));
}

/** Parse "5:2025-10-22,24" into per-category specs; invalid entries are skipped. */
export function parseCategorySpec(spec: string): Array<{ id: number; since?: string | null }> {
  const out: Array<{ id: number; since?: string | null }> = [];
  for (const part of spec.split(",")) {
    const [idText, sinceText] = part.trim().split(":", 2).map((s) => s.trim());
    const id = Number.parseInt(idText ?? "", 10);
    if (!Number.isFinite(id) || id <= 0) continue;
    const since = sinceText?.trim() || null;
    out.push(since ? { id, since } : { id });
  }
  return out;
}

/** Apply since/limit to a listed category page set. Pure — no I/O. */
export function selectCategoryTopics(
  topics: CategoryTopic[],
  options: { since?: string | null; limit?: number },
): CategoryTopic[] {
  let out = topics;
  if (options.since) {
    const cutoff = Date.parse(options.since);
    if (Number.isFinite(cutoff)) {
      out = out.filter((t) => t.created_at != null && Date.parse(t.created_at) >= cutoff);
    }
  }
  if (options.limit && options.limit > 0) out = out.slice(0, options.limit);
  return out;
}

export type CategoryBackfillOptions = {
  /** Categories to backfill, with optional per-category since dates. */
  categories: Array<{ id: number; since?: string | null }>;
  /** Fallback since date for categories without their own. */
  globalSince?: string | null;
  /** Max topics per category (0 = no limit). */
  limit?: number;
  delayMs?: number;
  ttlMs?: number;
  refresh?: boolean;
  onProgress?: (done: number, total: number, topicId: number, categoryId: number) => void;
  /** Test seams — default to live listing/fetching. */
  listFn?: (categoryId: number, page: number) => Promise<CategoryTopic[]>;
  fetchFn?: ThreadBackfillOptions["fetchFn"];
};

export type CategoryBackfillResult = {
  attempted: number;
  fetched: number;
  cacheHits: number;
  failed: number;
  warnings: string[];
};

export async function backfillCategories(options: CategoryBackfillOptions): Promise<CategoryBackfillResult> {
  const {
    categories,
    globalSince = null,
    limit = 0,
    delayMs = PAGE_DELAY_MS,
    ttlMs = CACHE_TTL_MS,
    refresh = false,
    onProgress,
    listFn = fetchCategoryPage,
    fetchFn = fetchTopic,
  } = options;
  const result: CategoryBackfillResult = { attempted: 0, fetched: 0, cacheHits: 0, failed: 0, warnings: [] };

  // List phase first so progress totals are known up front.
  const queue: Array<{ topicId: number; categoryId: number; postsCount: number | null }> = [];
  for (const { id: categoryId, since } of categories) {
    try {
      const listed: CategoryTopic[] = [];
      for (let page = 0; page < MAX_CATEGORY_PAGES; page++) {
        const batch = await listFn(categoryId, page);
        if (!batch.length) break;
        listed.push(...batch);
        if (delayMs > 0) await delay(delayMs);
      }
      const selected = selectCategoryTopics(listed, { since: since ?? globalSince, limit });
      for (const t of selected) queue.push({ topicId: t.id, categoryId, postsCount: t.posts_count });
    } catch (err) {
      result.warnings.push(`category ${categoryId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const { stale } = planThreadBackfill(
    queue.map((q) => q.topicId), loadFetchTimes(queue.map((q) => q.topicId)), ttlMs);
  // A stale topic whose listed posts_count matches the cached one has no new posts:
  // keep the cache instead of re-fetching it. (Edits don't change posts_count; the
  // 24h TTL path — fetchTopic, discourse_get_thread, `annals --signals` — still sees them.)
  const cachedCounts = loadCachedPostCounts(stale);
  const listedCounts = new Map(queue.map((q) => [q.topicId, q.postsCount]));
  const changed = new Set(stale.filter((id) => {
    const listed = listedCounts.get(id);
    return listed == null || cachedCounts.get(id) !== listed;
  }));
  const fetchQueue = refresh ? queue : queue.filter((q) => changed.has(q.topicId));
  result.cacheHits = refresh ? 0 : queue.length - fetchQueue.length;
  result.attempted = fetchQueue.length;

  for (const [i, { topicId, categoryId }] of fetchQueue.entries()) {
    try {
      const r = await fetchFn({ topicId, refresh, cacheTtlMs: ttlMs });
      if (r.fetched) result.fetched++;
      else if (r.cache_hit) result.cacheHits++;
      else {
        result.failed++;
        if (r.warnings.length) result.warnings.push(`topic ${topicId}: ${r.warnings.join("; ")}`);
      }
    } catch (err) {
      result.failed++;
      result.warnings.push(`topic ${topicId}: ${err instanceof Error ? err.message : String(err)}`);
    }
    onProgress?.(i + 1, fetchQueue.length, topicId, categoryId);
    if (delayMs > 0 && i < fetchQueue.length - 1) await delay(delayMs);
  }
  const auth = botAuthStatus();
  if (auth.configured && !auth.authenticated && auth.warning) {
    result.warnings.unshift(`Bot login failed (${auth.warning}); fetched anonymously instead.`);
  }
  return result;
}

export function collectBackfillTopics(): number[] {
  const rows = db.prepare(
    "SELECT DISTINCT topic_id AS id FROM posts WHERE topic_id IS NOT NULL AND COALESCE(is_pm, 0) = 0",
  ).all() as Array<{ id: number }>;
  return rows.map((r) => r.id);
}

function loadFetchTimes(topicIds: number[]): Map<number, string | null> {
  const map = new Map<number, string | null>();
  if (!topicIds.length) return map;
  const stmt = db.prepare("SELECT topic_id, fetched_at FROM topic_fetches WHERE topic_id = ?");
  for (const id of topicIds) {
    const row = stmt.get(id) as { topic_id: number; fetched_at: string } | null;
    map.set(id, row?.fetched_at ?? null);
  }
  return map;
}

function loadCachedPostCounts(topicIds: number[]): Map<number, number | null> {
  const map = new Map<number, number | null>();
  const stmt = db.prepare("SELECT posts_count FROM topic_fetches WHERE topic_id = ?");
  for (const id of topicIds) {
    const row = stmt.get(id) as { posts_count: number | null } | null;
    if (row) map.set(id, row.posts_count);
  }
  return map;
}

export async function backfillThreads(options: ThreadBackfillOptions = {}): Promise<ThreadBackfillResult> {
  const {
    limit = 0,
    delayMs = PAGE_DELAY_MS,
    ttlMs = CACHE_TTL_MS,
    refresh = false,
    onProgress,
    fetchFn = fetchTopic,
  } = options;
  const topicIds = options.topicIds ?? collectBackfillTopics();
  const { fresh, stale } = planThreadBackfill(topicIds, loadFetchTimes(topicIds), ttlMs);
  const queue = refresh ? topicIds : stale;
  const limited = limit > 0 ? queue.slice(0, limit) : queue;
  const result: ThreadBackfillResult = {
    attempted: limited.length,
    fetched: 0,
    cacheHits: refresh ? 0 : fresh.length,
    failed: 0,
    warnings: [],
  };
  for (const [i, topicId] of limited.entries()) {
    try {
      const r = await fetchFn({ topicId, refresh, cacheTtlMs: ttlMs });
      if (r.fetched) result.fetched++;
      else if (r.cache_hit) result.cacheHits++;
      else {
        result.failed++;
        if (r.warnings.length) result.warnings.push(`topic ${topicId}: ${r.warnings.join("; ")}`);
      }
    } catch (err) {
      result.failed++;
      result.warnings.push(`topic ${topicId}: ${err instanceof Error ? err.message : String(err)}`);
    }
    onProgress?.(i + 1, limited.length, topicId);
    if (delayMs > 0 && i < limited.length - 1) await delay(delayMs);
  }
  const auth = botAuthStatus();
  if (auth.configured && !auth.authenticated && auth.warning) {
    result.warnings.unshift(`Bot login failed (${auth.warning}); fetched anonymously instead.`);
  }
  return result;
}
