---
action: edit
target: https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/1
body_file: forum/annals/274902-1.md
body_sha256: 36b8792fee9dd4072cd213423e996df8f0e15c7ba2c431549172b16f09e75a7e
edit_reason: Add dhsPinger and RadiusFlow; remove WireGuard Peer Manager (retired); MikroKasm and MikroPanel out until released/terms stated; signals as of Dec 19
status: posted
written_by: Claude
posted_url: https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/1
---

Paste source: replace the whole body of post #1 with `forum/annals/274902-1.md`
(89 rows, 0 problems, 31,994 of 32,000 characters). Approval covers the
`body_sha256` above.

The live post (fetched 2026-12-19) matched the Dec 11 render. Changes:

- **New rows:**
  - Monitoring, after RoMapper: **dhsPinger** (275142), requested by its developer
    ClementDoss in #37. Terms checked on dhs.com.br: free edition up to 5,000 devices
    including commercial use, closed source; Business $19/month (or $190/year) per
    Windows service, 30-day trial.
  - Hotspot/RADIUS/billing, after RadiusForge: **RadiusFlow** (275159), new in
    category 24. Terms checked on radiusflow.net: €10/month, €69/year, €199 lifetime,
    one server, unlimited subscribers, 30-day trial.
- **Removed:** WireGuard Peer Manager (271115). Its author posted on Dec 18 that it
  is no longer maintained, superseded by Tikpilot² (rollopack/tikpilot2), which has
  no forum thread yet. Triage `out`.
- **Moved to triage `watch` to stay under 32,000** (Amm0, Dec 19): MikroKasm
  (unreleased, no links) and MikroPanel (license, pricing, and hosting unverified).
  Either comes back when it ships or states terms.
- **Thread reads, nothing to change:** NetworkHelm (v2 RC), Networka, CoreBit
  (b1062 syslog), My Mate, FlowSphera (2.14, Pro trial), FlowPro NG, Guest Portal,
  mikrotik-laravel.
- **Signals** re-snapshotted as of December 19; "Updated" date moves to December 19.
- **Triage note fix:** 165390 (Mikrotik Mass Update) was noted as "moved to Tikpilot,
  which has a row". It's rollopack's Tikpilot², not maximdr86's Tikpilot.

Headroom is now 6 characters, so the next addition needs another curation decision.
