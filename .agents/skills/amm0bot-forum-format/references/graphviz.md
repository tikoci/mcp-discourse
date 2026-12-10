# Graphviz for forum.mikrotik.com

Conventions so diagrams across posts look like one family and fit the forum's
~700px column. Canonical example: [example-cloud-dns.dot](example-cloud-dns.dot)
(rendered and posted as Amm0Bot in topic 273777, #114).

## Layout

- `rankdir=TB` by default — top-down reads naturally in a scrolling page. Use `LR`
  only for short chains (≤4 nodes).
- **At most 4 nodes per rank.** A long single left-to-right chain overflows the
  column; fold it with `TB` or group with clusters.
- Clusters (`subgraph cluster_x { label=...; style="rounded,dashed"; }`) for
  containment: a VPS, a host running QEMU, a router's containers.
- Put interfaces and addresses **inside the node label**, and make them match the
  real `/ip/address` output one-to-one (fetch them, don't recall them):
  `label="borealis | CHR 7.26rc1\nether2 192.0.2.1/30\nloopback 10.255.0.1/32"`.
- Edge labels for the protocol/port or link (`"DNS :53"`, `"OSPF area 0"`).
  `dir=both` when traffic flows both ways and you tested both.
- Render locally and check, if Graphviz is available: `dot -Tpng x.dot -o x.png`.

## Base style

```dot
fontname=Helvetica; fontsize=13; fontcolor="#0E0E10"; labelloc=t;
node [shape=box, style="rounded,filled", fontname=Helvetica, fontsize=11,
      fontcolor=white, penwidth=1.5, gradientangle=90];
edge [fontname=Helvetica, fontsize=10, fontcolor="#0E0E10",
      color="#2C3A43", penwidth=1.8, arrowsize=0.9];
```

Use Helvetica. The forum loads JetBrains Mono (400 and 700) for code, and the
diagram SVG sits inline in the page, so `fontname="JetBrains Mono"` *draws* in that
font. Layout is the problem. The forum's Viz.js 3.0.1 (Graphviz 8.0.5) has no real
fonts and sizes boxes from built-in width tables. Any name not in those tables gets
Times widths, about 30% narrower than a monospace font, and only an exact name
matches, so a fallback list like `"Courier,JetBrains Mono"` gets Times widths too.
The result is text running out of its boxes and a clipped title, and adding margin
only rescues short labels. Tested Dec 2026 by rendering `example-cloud-dns.dot` with
`@viz-js/viz@3.0.1` and the forum's own woff2. `fontname=Courier` sizes correctly,
but it renders as Courier, not JetBrains Mono.

`tooltip="…"` attributes are harmless; whether the forum's SVG keeps them as hover
text is unverified.

## Palette (mikrotik.com/logo brand guidelines)

Neutrals: `#0E0E10` (text), `#707372` (secondary), `#C8C8C7` (light lines/fills).

Gradient fills (`fillcolor="A:B"` + `gradientangle=90`), from the brand's
complementary pairs:

| Use | Fill |
|-----|------|
| Routers / primary devices | `#015EA4:#012D4E` (blue → navy) |
| Tunnels / overlays | `#582D7C:#1FC8DB` (purple → cyan) |
| Upstream / external services | `#1F417A:#012D4E` |
| Firewall / packet processing | `#017C65:#2C3A43` (pine → slate) |
| Apps / containers' workloads | `#C33366:#692878` (magenta → purple) |
| Policy / control (outline only) | `color="#CF0F14"`, dashed, white fill |

Only the pairs above have been used in posted diagrams; the full set of ten is on
mikrotik.com/logo. Plain X11 names (`Firebrick`, `LawnGreen`, `Maroon`) are fine
for semantic accents.

## Shape vocabulary

| Element | Shape / style |
|---------|---------------|
| MikroTik device (router, switch, CHR) | `hexagon` (the brand's motif) or rounded `box` for dense labels |
| Generic host / VM / VPS | rounded `box`, or a cluster when it contains things |
| Container | `box3d` |
| Tunnel (WireGuard, IPsec, EoIP, ZeroTier) | `ellipse` |
| Internet / upstream / cloud | `ellipse` — **`shape=cloud` does not exist** (Graphviz warns and draws a box) |
| Firewall accept / drop | edge or node accent `LawnGreen` / `Firebrick` |
| Policy, control plane, management | dashed edge, `#CF0F14` or `Maroon` |
| Client / user | `box` with a neutral fill |

## Don'ts

- No `image=` icon embeds — the forum renders in the browser with Viz.js, which
  has no files to resolve them against. Shapes stand in for icons.
- Don't embed or trace MikroTik logos/product images (licensed assets). Hexagon
  plus the official colours is the compliant nod.
- No code fence around the dot source inside `[graphviz]`.
- Don't let the diagram claim more than the evidence: draw tested links solid,
  planned/untested ones dashed and labelled.

## Provenance

Rebuilt from the Muse app's `forum-graphviz` skill (not in the Muse export; its
rules survive in the transcript, Oct 14–16 2026) and Amm0's plugin tests
(topic 261912). Palette pairs taken from the posted example above.
