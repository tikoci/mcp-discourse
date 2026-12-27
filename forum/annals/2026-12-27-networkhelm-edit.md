---
action: edit
target: https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/1
body_file: forum/annals/274902-1.md
body_sha256: b29412420c6e27b744d4cec78f78076af128d9ae9b5bdb810e778cfa424a9ccb
edit_reason: NetworkHelm 2.1; OpenVPN GUI and TikManager corrected; add Tikpilot², BBMonitor, StatFerry, JZ Billing Central, MikroTik MCP (Bun); signals as of Dec 27
status: posted
written_by: Claude
posted_url: https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/1
---

Paste source: replace the whole body of post #1 with `forum/annals/274902-1.md`
(94 rows, 0 problems, 31,578 of 32,000 characters). Approval covers the
`body_sha256` above.

The live post (fetched 2026-12-27) matched the Dec 19 render. Changes:

- **Corrected rows:**
  - **NetworkHelm** (274767), requested by vasmarfas in #41: main use now names SwOS
    (read-only, over SNMP), Linux, Keenetic, and fleet dashboards. Checked against the
    v2.1.0 release, the README, and thread post #16. License unchanged.
  - **MikroTik OpenVPN GUI** (273489): the author rewrote post #1 in December. The row
    said Apache-2.0; the post and `Cargo.toml` now say MIT, and the repo has no LICENSE
    file. It's ARM64, needs a Redis container, and manages password users, not client
    certificates.
  - **TikManager** (273878): added the project site its author posted in #6.
- **New rows:**
  - Admin: **Tikpilot²** (275249), GPL-3.0. The successor to WireGuard Peer Manager,
    which came out on Dec 19; it now has its own thread.
  - Monitoring: **BBMonitor** (275295), €99/€499 one-time per its shop page. The free
    company code is from the author's post and wasn't tested.
  - Monitoring: **StatFerry** (275288), MIT.
  - Billing: **JZ Billing Central** (274421), out of triage `watch`: 6.3.1 is now
    published on the author's site as GNU GPL. The archive itself wasn't opened.
  - AI: **MikroTik MCP (Bun)** (275234), MIT. Not the same project as the Python
    MikroTik MCP already listed.
- **To triage `watch`:** MagdaLink (275207), which states no price after its 30-day trial.
- **Thread reads, nothing to change:** CoreBit, FlowSphera (2.15), MikroTik App for Splunk.
- **Tool links are now site-relative** (`/t/274767`), which saves 26 characters a row and
  makes the new rows fit. Existing forum posts already use such links. Check one in the
  composer preview.
- **Signals** re-snapshotted as of December 27.
