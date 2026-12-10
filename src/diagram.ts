#!/usr/bin/env bun
/**
 * diagram.ts — render Graphviz dot the way forum.mikrotik.com does and say whether it
 * fits the post's diagram frame.
 *
 * The forum renders [graphviz] in the browser with Viz.js 3.0.1 (Graphviz 8.0.5) and
 * shows the SVG in a 16:9 frame as wide as the post, shrunk to fit both ways. In a
 * desktop post that leaves about 833×455px. A diagram is "full size" when it needs no
 * shrinking.
 *
 *   bun run diagram <file.dot> [...]           size, shape and fit for each file
 *   bun run diagram <file.dot> --html out.html  plus a preview in a forum-sized frame
 */

import path from "node:path";
import { instance } from "@viz-js/viz";

export const FRAME = { width: 833, height: 455 };
const PT_TO_PX = 4 / 3;
const FONTS_WITH_METRICS = new Set(["Helvetica", "Arial", "Times", "Times-Roman", "Courier"]);

export type DiagramReport = {
  svg: string;
  widthPx: number;
  heightPx: number;
  aspect: number;
  scale: number;
  warnings: string[];
};

const vizPromise = instance();

export async function renderDiagram(dot: string): Promise<DiagramReport> {
  const viz = await vizPromise;
  const result = viz.render(dot, { format: "svg" });
  const warnings = result.errors.map((e) => `graphviz ${e.level}: ${e.message.trim()}`);
  if (result.status !== "success") throw new Error(warnings.join("\n") || "graphviz failed");
  const svg = result.output;

  const size = svg.match(/<svg width="([\d.]+)pt" height="([\d.]+)pt"/);
  if (!size) throw new Error("rendered SVG has no width/height");
  const widthPx = Number(size[1]) * PT_TO_PX;
  const heightPx = Number(size[2]) * PT_TO_PX;
  const scale = Math.min(FRAME.width / widthPx, FRAME.height / heightPx, 1);

  for (const m of dot.matchAll(/fontname\s*=\s*"?([^",;\]]+)"?/g)) {
    const font = m[1]?.trim() ?? "";
    if (!FONTS_WITH_METRICS.has(font))
      warnings.push(`fontname "${font}": Viz.js sizes it with Times widths, so text can overflow — use Helvetica`);
  }
  if (/\bimage\s*=/.test(dot)) warnings.push("image= has nothing to resolve against in the browser");
  if (scale < 0.9) {
    const limit = FRAME.width / widthPx < FRAME.height / heightPx ? "width" : "height";
    warnings.push(`shown at ${Math.round(scale * 100)}% — too much ${limit}; aim for ~1.3–2.5:1 and ≤455px tall`);
  }

  return { svg, widthPx, heightPx, aspect: widthPx / heightPx, scale, warnings: [...new Set(warnings)] };
}

export function previewHtml(items: { name: string; report: DiagramReport }[]): string {
  const frames = items
    .map(
      ({ name, report }) => `<figure>
<figcaption>${name} — ${Math.round(report.widthPx)}×${Math.round(report.heightPx)}px, shown at ${Math.round(report.scale * 100)}%</figcaption>
<div class="frame">${report.svg.replace(/^[\s\S]*?(?=<svg)/, "")}</div>
</figure>`,
    )
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Forum diagram preview</title>
<style>
main{display:grid;gap:20px;max-width:865px}
figure{margin:0}
figcaption{font:13px/1.4 system-ui,sans-serif;margin-bottom:6px;opacity:.75}
.frame{aspect-ratio:16/9;background:#2b2b2b;padding:1em;box-sizing:border-box;display:flex;align-items:center;justify-content:center}
.frame>svg{width:auto;height:auto;max-width:100%;max-height:100%}
</style></head><body><main>
${frames}
</main></body></html>
`;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const htmlAt = args.indexOf("--html");
  const htmlOut = htmlAt >= 0 ? args[htmlAt + 1] : undefined;
  const files = args.filter((a, i) => a !== "--html" && !(htmlAt >= 0 && i === htmlAt + 1));
  if (!files.length) {
    console.error("usage: bun run diagram <file.dot> [...] [--html out.html]");
    process.exit(2);
  }

  const items: { name: string; report: DiagramReport }[] = [];
  let problems = 0;
  for (const file of files) {
    const report = await renderDiagram(await Bun.file(file).text());
    const name = path.basename(file);
    items.push({ name, report });
    console.log(
      `${name}: ${Math.round(report.widthPx)}×${Math.round(report.heightPx)}px, ${report.aspect.toFixed(2)}:1, shown at ${Math.round(report.scale * 100)}%`,
    );
    for (const w of report.warnings) console.log(`  ! ${w}`);
    problems += report.warnings.length;
  }
  if (htmlOut) {
    await Bun.write(htmlOut, previewHtml(items));
    console.log(`preview: ${path.resolve(htmlOut)}`);
  }
  process.exit(problems ? 1 : 0);
}
