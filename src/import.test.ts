/**
 * import.test.ts — CSV ingest idempotency for per-user tables (visits, badges).
 *
 * Runs a real runImport against an isolated :memory: database with temp CSVs
 * (written with a UTF-8 BOM, as Discourse exports have since Dec 2026). No
 * network: thread and category backfill are disabled. Run with `bun test`.
 */
import { afterAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DB_PATH = ":memory:";
const { db, initDb } = await import("./db.ts");
initDb();
const { runImport } = await import("./importer.ts");

const BOM = "﻿";
const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function writeExport(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-discourse-test-"));
  tempDirs.push(dir);
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), BOM + body);
  return dir;
}

const importAs = (rootPath: string, userName: string, force = false) =>
  runImport({ rootPath, userName, force, fetchThreads: false, fetchCategories: [] });

const count = (sql: string) => (db.prepare(sql).get() as { c: number }).c;

describe("visits and badges import", () => {
  const amm0 = writeExport({
    "visits.csv": "visited_at,posts_read,mobile,time_read\n2026-12-01,10,false,60\n2026-12-02,5,false,30\n",
    "badges.csv": "badge_id,badge_name,granted_at,post_id,seq,granted_manually,notification_id,featured_rank\n"
      + "1,Basic,2025-06-16 10:00:00 UTC,,0,false,,\n",
  });
  const bot = writeExport({
    "visits.csv": "visited_at,posts_read,mobile,time_read\n2026-12-01,3,false,9\n",
  });

  test("BOM header is stripped so the first column is populated", async () => {
    await importAs(amm0, "Amm0");
    expect(count("SELECT COUNT(*) AS c FROM visits WHERE visited_at IS NULL")).toBe(0);
    expect(count("SELECT COUNT(*) AS c FROM badges WHERE badge_id IS NULL")).toBe(0);
  });

  test("forced re-import does not duplicate rows", async () => {
    await importAs(amm0, "Amm0", true);
    await importAs(amm0, "amm0", true); // label case differs; same account
    expect(count("SELECT COUNT(*) AS c FROM visits")).toBe(2);
    expect(count("SELECT COUNT(*) AS c FROM badges")).toBe(1);
  });

  test("a second account's same-day visit is kept separately", async () => {
    await importAs(bot, "Amm0Bot");
    expect(count("SELECT COUNT(*) AS c FROM visits WHERE visited_at = '2026-12-01'")).toBe(2);
  });

  test("a re-exported day updates in place", async () => {
    fs.writeFileSync(path.join(bot, "visits.csv"), `${BOM}visited_at,posts_read,mobile,time_read\n2026-12-01,7,false,20\n`);
    await importAs(bot, "Amm0Bot");
    const row = db.prepare("SELECT posts_read FROM visits WHERE source_user = 'Amm0Bot' AND visited_at = '2026-12-01'").get() as { posts_read: number };
    expect(row.posts_read).toBe(7);
    expect(count("SELECT COUNT(*) AS c FROM visits")).toBe(3);
  });
});
