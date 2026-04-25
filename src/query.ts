/**
 * query.ts — Natural-language → SQL query planner for discourse posts.
 *
 * Ported and adapted from amm0-mikrotik-forum-archive/src/query.ts.
 * The key pipeline: question string → QueryPlan → SQL → ranked evidence bundle.
 */

import { DB_PATH, db, getDbStats } from "./db.ts";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SortMode = "flags" | "likes" | "recent" | "relevance" | "visits";

export type QueryPlan = {
  author?: string;
  endDate?: string;
  extractedTerms: string[];
  ftsQuery?: string;
  limit: number;
  mode: "list" | "search";
  question: string;
  recognizedSignals: string[];
  requireRouterOsScript: boolean;
  sort: SortMode;
  startDate?: string;
};

export type QueryPost = {
  author: string | null;
  categories: string | null;
  created_at: string | null;
  excerpt: string;
  flag_count: number;
  id: number;
  like_count: number;
  post_number: number | null;
  reply_count: number;
  relevance_score: number | null;
  topic_id: number | null;
  topic_title: string | null;
  updated_at: string | null;
  url: string | null;
  visit_count: number;
};

export type QueryResult = {
  dataAvailability: { authorFiltering: boolean; postLevelVisits: boolean; replyCounts: boolean };
  database: { path: string; post_count: number; source_count: number };
  fallbackMode: "or" | null;
  overview: { matchedPosts: number; matchedTopics: number; returnedPosts: number; sort: SortMode };
  plan: QueryPlan;
  posts: QueryPost[];
  topics: TopicSummary[];
  warnings: string[];
};

export type TopicSummary = {
  authors: string[];
  flag_count: number;
  latest_post_at: string | null;
  like_count: number;
  matched_posts: number;
  reply_count: number;
  topic_id: number | null;
  topic_title: string | null;
  url: string | null;
  visit_count: number;
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const DEFAULT_LIMIT = 8;
const LIST_MODE_LIMIT = 1000;
const MAX_TERMS = 8;
const MIN_TERM_LENGTH = 2;

const STOP_WORDS = new Set([
  "a","about","an","and","are","author","by","code","did","do","does","find","for","from",
  "how","i","in","into","is","it","me","mention","mentions","most","my",
  "of","on","or","popular","post","posts","recently","show","since","tell",
  "that","the","their","them","these","this","those","thread","threads",
  "topic","topics","what","when","where","which","why","with","without",
]);

// Multi-word technical terms that should use NEAR proximity matching
const COMPOUND_TERMS: [string, string][] = [
  // Firewall subsystem
  ["firewall", "filter"],
  ["firewall", "mangle"],
  ["firewall", "nat"],
  ["firewall", "raw"],
  ["address", "list"],
  // IP subsystem
  ["ip", "address"],
  ["ip", "route"],
  ["ip", "pool"],
  ["ip", "firewall"],
  ["ip", "dns"],
  ["ip", "dhcp"],
  ["ip", "service"],
  // DHCP
  ["dhcp", "server"],
  ["dhcp", "client"],
  // Bridge
  ["bridge", "port"],
  ["bridge", "vlan"],
  ["bridge", "filter"],
  // System
  ["system", "scheduler"],
  ["system", "script"],
  ["system", "package"],
  // Interfaces
  ["interface", "bridge"],
  ["interface", "vlan"],
  ["interface", "wireless"],
  ["interface", "ethernet"],
  ["interface", "list"],
  // Routing
  ["routing", "filter"],
  ["routing", "table"],
  ["routing", "bgp"],
  ["routing", "ospf"],
  // Container
  ["container", "envs"],
  ["container", "mounts"],
  // Misc
  ["certificate", "import"],
  ["caps", "man"],
  ["wifi", "channel"],
  ["wifi", "security"],
  ["wifi", "configuration"],
  ["ppp", "profile"],
  ["user", "group"],
  // RouterOS scripting operators and constructs
  ["tool", "fetch"],
  ["tool", "sniff"],
  ["log", "print"],
  ["foreach", "do"],
  ["while", "do"],
];

// ---------------------------------------------------------------------------
// Code block extraction
// ---------------------------------------------------------------------------

export type CodeBlock = {
  code: string;
  language: string;
  post_id: number;
  topic_id: number | null;
  topic_title: string | null;
  url: string | null;
  created_at: string | null;
  like_count: number;
  post_number: number | null;
};

/** Extract all fenced code blocks from a raw Markdown post body. */
export function extractCodeBlocks(raw: string): Array<{ language: string; code: string }> {
  const blocks: Array<{ language: string; code: string }> = [];
  // Match ```lang\n...``` or ~~~lang\n...~~~
  const re = /^```([a-zA-Z0-9_.-]*)\r?\n([\s\S]*?)^```\s*$/gm;
  let match: RegExpExecArray | null;
  // biome-ignore lint/suspicious/noAssignInExpressions: standard regex loop
  while ((match = re.exec(raw)) !== null) {
    const language = match[1].trim() || "text";
    const code = match[2].trimEnd();
    if (code.trim()) blocks.push({ language, code });
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// NL signal extraction helpers
// ---------------------------------------------------------------------------

function normalizeWS(s: string) { return s.replace(/\s+/g, " ").trim(); }

function extractQuoted(question: string) {
  const phrases: string[] = [];
  const residue = question.replace(/"([^"]+)"/g, (_m, p: string) => {
    const t = normalizeWS(p);
    if (t) phrases.push(t);
    return " ";
  });
  return { phrases, residue };
}

function extractDateRange(question: string) {
  let residue = question;
  const recognized: string[] = [];
  let startDate: string | undefined;
  let endDate: string | undefined;

  const rangM = residue.match(/\b(?:between|from)\s+(\d{4}-\d{2}-\d{2})\s+(?:and|to)\s+(\d{4}-\d{2}-\d{2})\b/i);
  if (rangM) { startDate = rangM[1]; endDate = rangM[2]; recognized.push(`date:${startDate}..${endDate}`); residue = residue.replace(rangM[0], " "); }

  const sinceM = residue.match(/\b(?:since|after)\s+(\d{4}-\d{2}-\d{2})\b/i);
  if (sinceM) { startDate = sinceM[1]; recognized.push(`date>=${startDate}`); residue = residue.replace(sinceM[0], " "); }

  const beforeM = residue.match(/\b(?:before|until)\s+(\d{4}-\d{2}-\d{2})\b/i);
  if (beforeM) { endDate = beforeM[1]; recognized.push(`date<=${endDate}`); residue = residue.replace(beforeM[0], " "); }

  const yearM = residue.match(/\b(?:in|during)\s+(20\d{2})\b/i);
  if (!startDate && !endDate && yearM) { startDate = `${yearM[1]}-01-01`; endDate = `${yearM[1]}-12-31`; recognized.push(`year:${yearM[1]}`); residue = residue.replace(yearM[0], " "); }

  return { endDate, recognized, residue, startDate };
}

function extractAuthor(question: string) {
  const match = question.match(/\b(?:posts?|threads?|topics?)\s+(?:by|from)\s+([A-Za-z0-9_.-]+)\b/i)
    || question.match(/\b(?:by|from|authored by)\s+([A-Za-z0-9_.-]+)\b/i);

  if (match) {
    const author = normalizeWS(match[1]).replace(/^@/, "");
    return { author: author || undefined, residue: question.replace(match[0], " ") };
  }

  // Auto-detect if a token matches a known source_name
  const knownSources = db.prepare(
    `SELECT DISTINCT lower(source_name) AS sn FROM source_exports WHERE source_name IS NOT NULL AND trim(source_name) != ''`,
  ).all() as Array<{ sn: string }>;
  const known = new Set(knownSources.map((r) => r.sn));
  const tokens = question.match(/[A-Za-z0-9_.-]+/g) || [];
  const matches = [...new Set(tokens.map((t) => t.toLowerCase()).filter((t) => known.has(t)))];
  if (matches.length === 1) {
    const author = matches[0];
    return { author, residue: question.replace(new RegExp(`\\b${author}\\b`, "i"), " ") };
  }
  return { author: undefined, residue: question };
}

function inferSort(question: string) {
  if (/\b(most liked|top liked|popular|likes?)\b/i.test(question)) return { sort: "likes" as const, recognized: ["sort:likes"] };
  if (/\b(most visited|top visited|visits?|views?)\b/i.test(question)) return { sort: "visits" as const, recognized: ["sort:visits"] };
  if (/\b(flagged|controversial|flags?)\b/i.test(question)) return { sort: "flags" as const, recognized: ["sort:flags"] };
  if (/\b(recent|latest|newest)\b/i.test(question)) return { sort: "recent" as const, recognized: ["sort:recent"] };
  return { sort: "relevance" as const, recognized: ["sort:relevance"] };
}

function extractTerms(question: string) {
  const { phrases, residue: r0 } = extractQuoted(question);
  const { residue: r1 } = extractDateRange(r0);
  const { residue: r2 } = extractAuthor(r1);
  const stripped = r2
    .replace(/\bauthor:[A-Za-z0-9_.-]*/gi, " ")  // strip "author:xxx" signal tokens
    .replace(/\b(?:top|show)\s+\d{1,2}\b/gi, " ")
    .replace(/\b(most liked|top liked|popular|likes?|most visited|top visited|visits?|views?|flagged|controversial|flags?|recent|latest|newest)\b/gi, " ")
    .replace(/\b(scripts?|examples?|code blocks?|rsc)\b/gi, " ");

  const tokens = stripped.match(/[A-Za-z0-9][A-Za-z0-9._/-]*/g) || [];
  const filtered = [...new Set(
    tokens
      .map((t) => t.toLowerCase())
      .filter((t) => t.length >= MIN_TERM_LENGTH && !STOP_WORDS.has(t)),
  )].slice(0, MAX_TERMS);

  return [...phrases.map((p) => `"${p}"`), ...filtered];
}

function toFtsToken(term: string) {
  if (term.startsWith('"') && term.endsWith('"')) return term; // already quoted phrase
  if (/^[A-Za-z0-9_]+$/.test(term)) return `${term.toLowerCase()}*`;
  return `"${term.replace(/"/g, '""')}"`;
}

function buildFtsQuery(terms: string[], op: "AND" | "OR"): string | undefined {
  if (!terms.length) return undefined;

  // Detect compound technical terms and convert to NEAR() expressions
  const usedIndices = new Set<number>();
  const nearParts: string[] = [];
  const lowerTerms = terms.map((t) => t.toLowerCase().replace(/^"|"|\*$/g, ""));

  for (const [a, b] of COMPOUND_TERMS) {
    const idxA = lowerTerms.findIndex((t, i) => !usedIndices.has(i) && t === a);
    const idxB = lowerTerms.findIndex((t, i) => !usedIndices.has(i) && t === b);
    if (idxA !== -1 && idxB !== -1) {
      nearParts.push(`NEAR("${a}" "${b}", 5)`);
      usedIndices.add(idxA);
      usedIndices.add(idxB);
    }
  }

  const remainingTokens = terms
    .filter((_, i) => !usedIndices.has(i))
    .map(toFtsToken);

  const allParts = [...nearParts, ...remainingTokens];
  if (!allParts.length) return undefined;
  return allParts.join(` ${op} `);
}

export function planQuestion(question: string, explicitLimit?: number): QueryPlan {
  const normalized = normalizeWS(question);
  const recognized: string[] = [];

  const { endDate, recognized: dRec, residue: r1, startDate } = extractDateRange(normalized);
  recognized.push(...dRec);

  const { author, residue: _r2 } = extractAuthor(r1);
  if (author) recognized.push(`author:${author}`);

  const { sort, recognized: sRec } = inferSort(normalized);
  recognized.push(...sRec);

  const listMode = /\b(?:all|every|each|list)\b/i.test(normalized);
  if (listMode) recognized.push("mode:list");

  const requireRouterOsScript = /\b(routeros\s+scripts?|scripts?|examples?|code blocks?|rsc)\b/i.test(normalized);
  if (requireRouterOsScript) recognized.push("filter:routeros-script");

  let limit: number;
  if (listMode) {
    limit = LIST_MODE_LIMIT;
  } else if (explicitLimit && explicitLimit > 0) {
    limit = explicitLimit;
  } else {
    const topM = normalized.match(/\b(?:top|show)\s+(\d{1,2})\b/i);
    limit = topM ? Math.max(1, Number.parseInt(topM[1], 10)) : DEFAULT_LIMIT;
  }

  const extractedTerms = extractTerms(normalized);
  const ftsQuery = buildFtsQuery(extractedTerms, "AND");

  return {
    author,
    endDate,
    extractedTerms,
    ftsQuery,
    limit,
    mode: listMode ? "list" : "search",
    question: normalized,
    recognizedSignals: recognized,
    requireRouterOsScript,
    sort,
    startDate,
  };
}

// ---------------------------------------------------------------------------
// SQL execution
// ---------------------------------------------------------------------------

function buildOrderBy(sort: SortMode, hasFts: boolean): string {
  switch (sort) {
    case "likes": return "like_count DESC, created_at DESC";
    case "visits": return "visit_count DESC, created_at DESC";
    case "flags": return "flag_count DESC, created_at DESC";
    case "recent": return "p.created_at DESC";
    default: return hasFts ? "relevance_score ASC, p.created_at DESC" : "p.created_at DESC";
  }
}

function fetchRows(plan: QueryPlan, ftsQuery?: string) {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (ftsQuery) { conditions.push("post_fts MATCH ?"); params.push(ftsQuery); }
  if (plan.startDate) { conditions.push("p.created_at >= ?"); params.push(plan.startDate); }
  if (plan.endDate) { conditions.push("p.created_at <= ?"); params.push(plan.endDate); }
  if (plan.requireRouterOsScript) {
    // Match any fenced code block (routeros, text, or unlabeled — all common in ROS posts)
    // Using ``` as the pattern catches 1000+ posts vs 34 with ```routeros only
    conditions.push("COALESCE(p.raw,'') LIKE ?");
    params.push("%```%");
  }
  if (plan.author) {
    conditions.push(`EXISTS (
      SELECT 1 FROM post_sources ps
      JOIN source_exports se ON se.id = ps.source_export_id
      WHERE ps.post_id = p.id AND lower(se.source_name) = lower(?)
    )`);
    params.push(plan.author);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const relevanceSel = ftsQuery ? "bm25(post_fts, 2.0, 0.5, 3.0)" : "NULL";
  const snippetSel = ftsQuery
    ? "snippet(post_fts, 0, '**', '**', '…', 40)"
    : "NULL";
  const joinFts = ftsQuery ? "JOIN post_fts ON post_fts.rowid = p.id" : "";

  const sql = `
    SELECT
      p.id, p.topic_id, p.post_number, p.topic_title, p.url,
      p.created_at, p.updated_at, p.raw, p.cooked, p.categories, p.reply_count,
      (SELECT se.source_name FROM post_sources ps
       JOIN source_exports se ON se.id = ps.source_export_id
       WHERE ps.post_id = p.id ORDER BY ps.last_seen_at DESC LIMIT 1) AS author,
      COALESCE(e.like_count, 0) AS like_count,
      COALESCE(e.flag_count, 0) AS flag_count,
      COALESCE(e.visit_count, 0) AS visit_count,
      ${relevanceSel} AS relevance_score,
      ${snippetSel} AS snippet_text
    FROM posts p
    ${joinFts}
    LEFT JOIN vw_engagement e ON e.post_id = p.id
    ${where}
    ORDER BY ${buildOrderBy(plan.sort, Boolean(ftsQuery))}
    LIMIT ?`;

  params.push(plan.limit);
  return db.prepare(sql).all(...params) as Array<{
    author: string | null; categories: string | null; cooked: string | null;
    created_at: string | null; flag_count: number; id: number; like_count: number;
    post_number: number | null; raw: string | null; relevance_score: number | null;
    reply_count: number | null; snippet_text: string | null; topic_id: number | null;
    topic_title: string | null; updated_at: string | null; url: string | null;
    visit_count: number;
  }>;
}

function buildExcerpt(raw: string | null, cooked: string | null, snippetText: string | null): string {
  // Prefer FTS5 snippet when available — it shows match-aware context
  if (snippetText) return snippetText;
  const src = raw || cooked?.replace(/<[^>]+>/g, " ") || "";
  const trimmed = src.replace(/\s+/g, " ").trim();
  return trimmed.length > 400 ? `${trimmed.slice(0, 397)}…` : trimmed;
}

function summarizeTopics(posts: QueryPost[]): TopicSummary[] {
  const map = new Map<number | null, TopicSummary & { authorsSet: Set<string> }>();
  for (const p of posts) {
    const cur = map.get(p.topic_id) ?? {
      authorsSet: new Set<string>(), authors: [], flag_count: 0,
      latest_post_at: p.created_at, like_count: 0, matched_posts: 0,
      reply_count: 0, topic_id: p.topic_id, topic_title: p.topic_title,
      url: p.url, visit_count: 0,
    };
    cur.matched_posts++;
    if (p.author) cur.authorsSet.add(p.author);
    cur.like_count += p.like_count;
    cur.flag_count += p.flag_count;
    cur.reply_count += p.reply_count;
    cur.visit_count += p.visit_count;
    if (!cur.latest_post_at || (p.created_at && p.created_at > cur.latest_post_at)) cur.latest_post_at = p.created_at;
    map.set(p.topic_id, cur);
  }
  return [...map.values()].map(({ authorsSet, ...rest }) => ({ ...rest, authors: [...authorsSet].sort() }))
    .sort((a, b) => (b.matched_posts - a.matched_posts) || (b.like_count - a.like_count));
}

// ---------------------------------------------------------------------------
// Main query entry point
// ---------------------------------------------------------------------------

export function runQuery(question: string, explicitLimit?: number): QueryResult {
  const plan = planQuestion(question, explicitLimit);
  const stats = getDbStats();
  const warnings: string[] = [];

  if (stats.posts === 0) {
    warnings.push(`Database at ${DB_PATH} has 0 posts. Run the import tool first.`);
  }

  const hasVisits = (db.prepare("SELECT COUNT(*) AS c FROM visits WHERE topic_id IS NOT NULL AND count IS NOT NULL").get() as { c: number }).c > 0;
  if (!hasVisits) warnings.push("post-level visit counts unavailable — visits.csv may not have imported");

  const hasAuthors = stats.source_exports > 0;
  if (plan.author && !hasAuthors) warnings.push("Author filtering unavailable: no source provenance imported");

  let fallbackMode: "or" | null = null;
  let appliedFts = plan.ftsQuery;
  let rows = fetchRows(plan, appliedFts);

  // Retry with OR if AND returns nothing and we have multiple terms
  if (rows.length === 0 && plan.extractedTerms.length > 1 && plan.ftsQuery) {
    const orQuery = buildFtsQuery(plan.extractedTerms, "OR");
    if (orQuery && orQuery !== plan.ftsQuery) {
      rows = fetchRows(plan, orQuery);
      if (rows.length > 0) { appliedFts = orQuery; fallbackMode = "or"; }
    }
  }

  const posts: QueryPost[] = rows.map((r) => ({
    author: r.author,
    categories: r.categories,
    created_at: r.created_at,
    excerpt: buildExcerpt(r.raw, r.cooked, r.snippet_text),
    flag_count: r.flag_count,
    id: r.id,
    like_count: r.like_count,
    post_number: r.post_number,
    reply_count: r.reply_count ?? 0,
    relevance_score: r.relevance_score,
    topic_id: r.topic_id,
    topic_title: r.topic_title,
    updated_at: r.updated_at,
    url: r.url,
    visit_count: r.visit_count,
  }));

  const topics = summarizeTopics(posts).slice(0, Math.min(5, Math.max(1, posts.length)));

  return {
    dataAvailability: {
      authorFiltering: hasAuthors,
      postLevelVisits: hasVisits,
      replyCounts: (db.prepare("SELECT COUNT(*) AS c FROM posts WHERE reply_count IS NOT NULL").get() as { c: number }).c > 0,
    },
    database: { path: stats.db_path, post_count: stats.posts, source_count: stats.source_exports },
    fallbackMode,
    overview: { matchedPosts: posts.length, matchedTopics: topics.length, returnedPosts: posts.length, sort: plan.sort },
    plan: { ...plan, ftsQuery: appliedFts },
    posts,
    topics,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Topic export helper (useful for feeding full context to an LLM)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Code examples extraction helper
// ---------------------------------------------------------------------------

export type CodeExampleResult = {
  query: string | null;
  topic_id: number | null;
  total_posts_searched: number;
  total_blocks_found: number;
  language_filter: string | null;
  examples: CodeBlock[];
  warnings: string[];
};

/**
 * Extract fenced code blocks from posts matching a search query or topic.
 * Returns each block with its source post context so agents can cite them.
 */
export function getCodeExamples(options: {
  query?: string;
  topicId?: number;
  language?: string;
  limit?: number;
}): CodeExampleResult {
  const { query, topicId, language, limit = 10 } = options;
  const warnings: string[] = [];

  // Gather candidate posts
  let rows: Array<{
    id: number; topic_id: number | null; topic_title: string | null;
    url: string | null; created_at: string | null; like_count: number;
    post_number: number | null; raw: string | null;
  }>;

  if (topicId != null) {
    rows = db.prepare(`
      SELECT p.id, p.topic_id, p.topic_title, p.url, p.created_at, p.post_number,
        COALESCE(e.like_count, 0) AS like_count, p.raw
      FROM posts p
      LEFT JOIN vw_engagement e ON e.post_id = p.id
      WHERE p.topic_id = ? AND p.raw LIKE '%\`\`\`%'
      ORDER BY p.post_number ASC
    `).all(topicId) as typeof rows;
  } else if (query) {
    // Use the search pipeline to find relevant posts, then filter to those with code
    const plan = planQuestion(query, limit * 3); // fetch extra — we'll filter down
    const candidateRows = fetchRows({ ...plan, requireRouterOsScript: true }, plan.ftsQuery);
    rows = candidateRows.map((r) => ({
      id: r.id, topic_id: r.topic_id, topic_title: r.topic_title,
      url: r.url, created_at: r.created_at, post_number: r.post_number,
      like_count: r.like_count, raw: r.raw,
    }));
  } else {
    warnings.push("Provide query or topic_id");
    return { query: query ?? null, topic_id: topicId ?? null, total_posts_searched: 0, total_blocks_found: 0, language_filter: language ?? null, examples: [], warnings };
  }

  const langFilter = language?.toLowerCase().trim();
  const examples: CodeBlock[] = [];

  for (const r of rows) {
    if (!r.raw) continue;
    const blocks = extractCodeBlocks(r.raw);
    for (const b of blocks) {
      if (langFilter && b.language.toLowerCase() !== langFilter) continue;
      examples.push({
        code: b.code,
        language: b.language,
        post_id: r.id,
        topic_id: r.topic_id,
        topic_title: r.topic_title,
        url: r.url,
        created_at: r.created_at,
        like_count: r.like_count,
        post_number: r.post_number,
      });
    }
  }

  // Sort by post like_count descending so most-valued examples come first
  examples.sort((a, b) => b.like_count - a.like_count || (a.created_at ?? "").localeCompare(b.created_at ?? ""));

  return {
    query: query ?? null,
    topic_id: topicId ?? null,
    total_posts_searched: rows.length,
    total_blocks_found: examples.length,
    language_filter: langFilter ?? null,
    examples: examples.slice(0, limit),
    warnings,
  };
}



if (import.meta.main) {
  const args = process.argv.slice(2);
  if (!args.length) {
    console.error("Usage: bun run query <question> [--limit N] [--topic ID] [--json]");
    process.exit(1);
  }

  const jsonFlag = args.includes("--json");
  const limitIdx = args.indexOf("--limit");
  const topicIdx = args.indexOf("--topic");

  let limit: number | undefined;
  if (limitIdx !== -1 && args[limitIdx + 1]) {
    limit = Number.parseInt(args[limitIdx + 1], 10);
  }

  let topicId: number | undefined;
  if (topicIdx !== -1 && args[topicIdx + 1]) {
    topicId = Number.parseInt(args[topicIdx + 1], 10);
  }

  // Filter out flags to get the question text
  const skip = new Set<number>();
  if (limitIdx !== -1) { skip.add(limitIdx); skip.add(limitIdx + 1); }
  if (topicIdx !== -1) { skip.add(topicIdx); skip.add(topicIdx + 1); }
  const question = args
    .filter((arg, i) => !skip.has(i) && arg !== "--json")
    .join(" ");

  if (topicId) {
    console.log(exportTopicMarkdown(topicId));
    process.exit(0);
  }

  if (!question.trim()) {
    console.error("No query provided.");
    process.exit(1);
  }

  const result = runQuery(question, limit);

  if (jsonFlag) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Query: ${result.plan.question}`);
    console.log(`FTS:   ${result.plan.ftsQuery ?? "(none)"}`);
    console.log(`Sort:  ${result.overview.sort}  |  ${result.overview.matchedPosts} posts, ${result.overview.matchedTopics} topics`);
    if (result.warnings.length) console.log(`Warnings: ${result.warnings.join("; ")}`);
    console.log("");
    for (const p of result.posts) {
      const meta = [p.author, p.created_at?.slice(0, 10), `${p.like_count}♥`].filter(Boolean).join("  ");
      console.log(`[${p.id}] ${p.topic_title ?? "(no title)"}`);
      console.log(`  ${meta}`);
      console.log(`  ${p.excerpt.slice(0, 200)}`);
      console.log("");
    }
  }
}

export function exportTopicMarkdown(topicId: number): string {
  const rows = db.prepare(`
    SELECT topic_title, post_number, created_at, url, raw, cooked,
      (SELECT se.source_name FROM post_sources ps JOIN source_exports se ON se.id=ps.source_export_id WHERE ps.post_id=p.id ORDER BY ps.last_seen_at DESC LIMIT 1) AS author
    FROM posts p WHERE topic_id = ? ORDER BY post_number ASC
  `).all(topicId) as Array<{
    topic_title: string | null; post_number: number | null; created_at: string | null;
    url: string | null; raw: string | null; cooked: string | null; author: string | null;
  }>;

  if (!rows.length) return `No posts found for topic_id ${topicId}.`;

  const title = rows[0].topic_title ?? `Topic ${topicId}`;
  const lines = [`# ${title}\n`];
  for (const r of rows) {
    lines.push(`---\n**Post #${r.post_number}** by ${r.author ?? "unknown"} at ${r.created_at ?? ""}`);
    if (r.url) lines.push(`[View on forum](${r.url})`);
    lines.push("");
    lines.push(r.raw || r.cooked?.replace(/<[^>]+>/g, " ") || "");
    lines.push("");
  }
  return lines.join("\n");
}
