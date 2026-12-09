---
action: edit
target: https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/1
body_file: forum/annals/274902-1.md
body_sha256: 75cbdec826ae43fe7fe38c392d117d3c620107325995aea46c5ceec233cbcce7
edit_reason: Add My Mate (The Dude replacement); refresh counts
status: posted
written_by: Claude
posted_url: https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/1
---

Paste source: replace the whole body of post #1 with `forum/annals/274902-1.md`
(87 rows in 5 sections, 0 problems, 31,301 of the forum's 32,000-character limit).
Approval covers the `body_sha256` above; if the file is re-rendered with a different
digest, this draft goes back to `pending`.

The live post (fetched 2026-12-08) matched the previous render. Changes:

1. **One new row**, in **Monitoring, security, and specialized dashboards**, after CoreBit:

| [My Mate](https://forum.mikrotik.com/t/269426/26) | Self-hosted web, Debian/Ubuntu .deb, Proxmox LXC, or Docker | Free OSS, MIT. No device limits | The Dude replacement: live topology map with link utilisation colouring, alerting, and SSH config backups. Imports dude.db | [Site](https://mymate.network/) · [Repo](https://github.com/AthenaNetworks/mymate) ★41 |

- Requested by Amm0 (2026-12-08), with bluecrow76's post #26 in "The Dude Officially
  Retired" as the forum link. My Mate has no thread of its own, so the row is the first
  to set `post_number` (links to #26, not the topic's first post).
- Checked against the GitHub repo (README, LICENSE, v2.2.0 release 2026-11-22):
  MIT, "no device limits, no license keys"; .deb, Proxmox LXC, and Docker installs;
  `DudeImportCommand` / `dude-extract.py` back the dude.db import. Not archived,
  last push 2026-12-05. The site is JavaScript-rendered and showed no pricing.
- No reactions on #26 (thread refreshed after #26 was posted, to confirm).

2. **Counts refreshed** (`bun run annals -- --signals`, Amm0 OK'd): the snapshot date
   moves to December 9, 2026 (UTC), and stars ticked up by one on MikroDash, RouterFleet,
   FlowSphera, cs-routeros-bouncer, FastNetMon, ipv6ddns (both links), and MikroTik MCP;
   T3 Code 93140 → 93617. No reaction changed.

Headroom after this: ~700 characters.
