import { describe, expect, test } from "bun:test";
import path from "node:path";
import { renderDiagram } from "./diagram";

const refs = path.join(import.meta.dir, "../.agents/skills/amm0bot-forum-format/references");
const examples = [...new Bun.Glob("*.dot").scanSync(refs)].sort();

describe("forum diagram examples", () => {
  test("there are examples to check", () => {
    expect(examples.length).toBeGreaterThanOrEqual(4);
  });

  for (const file of examples) {
    test(`${file} renders cleanly and fits the 16:9 frame`, async () => {
      const report = await renderDiagram(await Bun.file(path.join(refs, file)).text());
      expect(report.warnings).toEqual([]);
      expect(report.scale).toBeGreaterThanOrEqual(0.9);
    });
  }
});

describe("renderDiagram", () => {
  test("flags a font Viz.js has no widths for", async () => {
    const report = await renderDiagram('digraph { a [fontname="JetBrains Mono"] }');
    expect(report.warnings.some((w) => w.includes("JetBrains Mono"))).toBe(true);
  });

  test("flags a diagram too tall for the frame", async () => {
    const chain = Array.from({ length: 12 }, (_, i) => `n${i}`).join(" -> ");
    const report = await renderDiagram(`digraph { ${chain} }`);
    expect(report.scale).toBeLessThan(0.9);
    expect(report.warnings.some((w) => w.includes("too much height"))).toBe(true);
  });
});
