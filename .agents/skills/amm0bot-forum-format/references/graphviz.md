# Graphviz for forum.mikrotik.com

Conventions so diagrams across posts look like one family and fit the forum's
diagram frame. The forum crowd reads a diagram faster than a page of prose: when a
post explains a path, a topology, an exchange or a rule set, draw it and keep the text
to what the picture can't say.

## Patterns

Start from the example that matches the need. Each one fits the frame at full size
(`bun test` checks this).

| Need | Example | Shape of it |
|------|---------|-------------|
| Packet or data path | [example-cloud-dns.dot](example-cloud-dns.dot) | `LR` flow. Steps inside one box go in a `rank=same` column inside its cluster, so the row stays short |
| Device topology | [example-topology.dot](example-topology.dot) | `TB`, 4 ranks: upstream, router, switch, hosts side by side. Hexagons for MikroTik devices, one edge colour per VLAN, thick trunks |
| Protocol exchange | [example-dhcp-relay.dot](example-dhcp-relay.dot) | Sequence diagram via `layout=neato` with every `pos` pinned: columns are participants, rows are steps, dashed lifelines, labels as plaintext nodes above the arrows |
| Logic or rule order | [example-firewall-input.dot](example-firewall-input.dot) | `LR` decision flow: diamonds for tests, green accept and red drop as end states, edges labelled with the value that took them |

- **Sequence diagrams need `neato`.** `dot` reorders same-rank steps and bends the
  lifelines, so pin positions instead (`pos="x,y!"`, inches). `layout=neato` in the
  source is enough: plain `[graphviz]` and `[graphviz engine=neato]` rendered the same
  on topic 261912 #16 (Dec 2026). The DHCP example was generated from a list of messages,
  so copy its coordinates scheme: columns ~3.3in apart, rows 0.5in, about 4 rows.
- **Keep it to one idea.** Four to eight nodes, or four sequence rows. A second idea
  is a second diagram.

Check a diagram before it goes in a draft:

```bash
bun run diagram my.dot                    # size, shape, % shown, font warnings
bun run diagram my.dot --html preview.html  # plus a forum-sized 16:9 preview
```

It renders with `@viz-js/viz@3.0.1`, the forum's own build, and exits 1 on any
warning. Run it from a checkout of
[tikoci/mcp-discourse](https://github.com/tikoci/mcp-discourse).

## Layout

The forum draws every diagram in a **16:9 frame** as wide as the post, with 1em
padding, and shrinks the SVG to fit both ways (`discourse-graphviz` CSS:
`.graphviz-wrapper{aspect-ratio:16/9}`, `svg{max-width:100%;max-height:100%}`). In a
desktop post that leaves about **833×455px** (measured live in a 1280px-wide window: an
876×493 frame, 848×465 inside; all four examples showed at 96–100% on topic
261912 #16). Height is the usual limit: the #114
example is 377×564px natural (283×423pt), so it shows at about 80% in a narrow
column with empty sides (confirmed in Safari, Dec 2026). A long `LR` chain hits the
width instead and shrinks further (63% for the same graph). The reworked example
shows at 97%.

- Fit **both limits**: natural width ≤ ~833px (625pt) and height ≤ ~455px (340pt).
  `bun run diagram` reports the percentage; 90% or more is fine.
- `TB` with **at most 4 ranks**, spreading sideways rather than stacking deeper.
  `LR` for chains of 3–5 nodes, with ranksep around 0.3–0.4.
- **At most 4 nodes per rank.** Fold a long single chain into clusters instead of
  one long row or column.
- The graph canvas stays white (Graphviz's default `bgcolor`), and it shows as a
  white card in the forum's dark theme too. Keep it white, because the palette's
  dark text needs it.
- Clusters (`subgraph cluster_x { label=...; style="rounded,dashed"; }`) for
  containment: a VPS, a host running QEMU, a router's containers.
- Put interfaces and addresses **inside the node label**, and make them match the
  real `/ip/address` output one-to-one (fetch them, don't recall them):
  `label="borealis | CHR 7.26rc1\nether2 192.0.2.1/30\nloopback 10.255.0.1/32"`.
- Edge labels for the protocol/port or link (`"DNS :53"`, `"OSPF area 0"`).
  `dir=both` when traffic flows both ways and you tested both.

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
| Accept / drop | node fill `#2E8B57` / `Firebrick` with white text (`LawnGreen` only as an edge colour: white text on it is unreadable) |
| Decision / test | `diamond`, pine → slate fill |
| Policy, control plane, management | dashed edge, `#CF0F14` or `Maroon` |
| Client / user / end host | `box` with a neutral fill (`#707372:#2C3A43`) |
| Sequence lifeline | `point` nodes joined by a dashed `#C8C8C7` edge |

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
