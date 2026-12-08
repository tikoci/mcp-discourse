#!/usr/bin/env bun
/**
 * import-cli.ts — CLI wrapper around the CSV import pipeline.
 *
 * Usage:
 *   bun run import-cli.ts [--root <path>] [--user <name>] [--force]
 *     [--fetch-threads] [--no-fetch-threads] [--thread-limit <n>]
 *     [--fetch-categories <spec>] [--no-fetch-categories]
 *     [--category-since <date>] [--category-limit <n>]
 *
 * Defaults:
 *   --root   CSV_ROOT env var or <workspace>/export
 *   --user   CSV_USER env var or "amm0"
 *
 * Thread backfill is on by default: after the CSV ingest, the importer fetches
 * the full conversation for every posted-in topic so search covers other
 * users' replies too. Fresh-cached topics are skipped, so repeat runs are
 * cheap; the FIRST backfill fetches ~2.5k topics and takes a while — use
 * --thread-limit to chunk it, or --no-fetch-threads / FETCH_THREADS=0 to skip.
 *
 * Watched categories (default "5,24": Announcements + 3rd Party Tools) are
 * backfilled the same way via --fetch-categories "5:<since>,<id>" (or
 * FETCH_CATEGORIES), --category-since, and --category-limit.
 */

import path from "node:path";
import { initDb } from "./db.ts";
import { DEFAULT_FETCH_CATEGORIES } from "./discourse.ts";
import { runImport } from "./importer.ts";

initDb();

const args = process.argv.slice(2);
function getArg(flag: string) {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : undefined;
}

const workspaceRoot = path.resolve(import.meta.dirname, "..");
const csvRoot = getArg("--root") || process.env.CSV_ROOT?.trim()
  || path.join(workspaceRoot, "exports");
const userName = getArg("--user") || process.env.CSV_USER?.trim() || "amm0";
const force = args.includes("--force");
const fetchThreads = args.includes("--no-fetch-threads")
  ? false
  : args.includes("--fetch-threads") || process.env.FETCH_THREADS?.trim() !== "0";
const threadLimit = Number.parseInt(
  getArg("--thread-limit") || process.env.THREAD_LIMIT?.trim() || "",
  10,
) || 0;
const fetchCategoriesSpec = args.includes("--no-fetch-categories")
  ? ""
  : getArg("--fetch-categories") || process.env.FETCH_CATEGORIES?.trim() || DEFAULT_FETCH_CATEGORIES;
const categorySince = getArg("--category-since") || process.env.CATEGORY_SINCE?.trim() || null;
const categoryLimit = Number.parseInt(
  getArg("--category-limit") || process.env.CATEGORY_LIMIT?.trim() || "",
  10,
) || 0;

console.log(`Importing from: ${csvRoot}`);
console.log(`User label:     ${userName}`);
console.log(`Force:          ${force}`);
console.log(`Fetch threads:  ${fetchThreads}${fetchThreads && threadLimit > 0 ? ` (limit ${threadLimit})` : ""}`);
console.log(`Fetch categories: ${fetchCategoriesSpec || "(disabled)"}${categorySince ? ` since ${categorySince}` : ""}${categoryLimit > 0 ? ` (limit ${categoryLimit}/category)` : ""}`);
console.log("");

const result = await runImport({
  rootPath: csvRoot, userName, force, fetchThreads, threadLimit,
  fetchCategoriesSpec, categorySince, categoryLimit,
});

console.log(`Scanned:  ${result.filesScanned}`);
console.log(`Imported: ${result.filesImported}`);
console.log(`Skipped:  ${result.filesSkipped}`);
console.log(`Threads:  attempted=${result.threadsAttempted} fetched=${result.threadsFetched} cache_hits=${result.threadsCacheHits} failed=${result.threadsFailed}`);
console.log(`Categories: attempted=${result.categoriesAttempted} fetched=${result.categoriesFetched} cache_hits=${result.categoriesCacheHits} failed=${result.categoriesFailed}`);
const warnings = result.warnings.slice(0, 20);
if (warnings.length) {
  console.log("\nWarnings:");
  for (const w of warnings) console.log(`  ${w}`);
  if (result.warnings.length > warnings.length) console.log(`  ... and ${result.warnings.length - warnings.length} more`);
}
if (result.errors.length) {
  console.error("\nErrors:");
  for (const e of result.errors) console.error(`  ${e}`);
  process.exit(1);
} else {
  console.log("\nDone.");
}
