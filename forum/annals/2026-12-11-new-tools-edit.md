---
action: edit
target: https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/1
body_file: forum/annals/274902-1.md
body_sha256: b45f73a2a48568e3e36fa37835e3e80855fad96119942f8d1630ba6dad4bfd37
edit_reason: Add Networka, MikroTik Manager (2GT), Squire's Live Traffic Monitor, and Winbox CSV to CDB importer; shorter intro; signals as of Dec 11; date line now 'Updated'
status: posted
written_by: Claude
posted_url: https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/1
---

Paste source: replace the whole body of post #1 with `forum/annals/274902-1.md`
(90 rows, 0 problems, 31,881 of 32,000 characters). Approval covers the
`body_sha256` above.

The live post (fetched 2026-12-11) matched the previous render. Changes:

- **Unlisted note removed** from the bottom. The opt-outs and unavailable tools stay
  in `annals.json` (`unlisted[]`) so the sweep doesn't re-offer them; the post no
  longer names them.
- **Prose tightened:** the rules paragraph is now one line inviting suggestions,
  corrections, and requests as replies. The intro drops the section list (the
  headings say it) and the caps sentence is gone (room under 32,000).
- **New rows:**
  - Admin, after MikroDash: **MikroTik Manager (2GT)** — no thread of its own;
    linked to flynno's post 273665#19 in the Mikromind thread (category 24). AGPL-3.0,
    313 stars, Docker Compose; "Change Guard" rollback is from its README.
  - Admin, after MikroTik FleetUpgrade: **Networka** (275060) — Apache-2.0 Python
    CLI/library over SSH, multi-vendor, batched RouterOS upgrades with checks.
  - Monitoring, after mt-trafmon: **Squire's Live Traffic Monitor** (275054) — MIT,
    per-device traffic from the connection table over the API; author says tested
    on 6.49 only, so the row says so.
  - Utilities, after winbox4-cdb-editor: **Winbox CSV to CDB importer** (275023) —
    single Python file, repo has no license file (same wording as the Splunk row).
- **Triage:** 275022 (wifi-qcom-ac VLAN reconcile — RouterOS scripts run from
  CAPsMAN, MIT repo) marked `out`: scripts belong in a separate index (Amm0).
- **No announcement reply** (Amm0): new rows aren't announced in the thread; the
  JSON diff on GitHub is the record.
- **Signals** re-snapshotted as of December 11.
- **Date line:** "Last checked December 5, 2026" → "Updated December 11, 2026", computed
  from the latest date in the data. The full re-verify date (`last_checked`, Dec 5)
  stays in the JSON.
