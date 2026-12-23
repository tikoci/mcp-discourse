# LACP and BPDU timing behind the leftover 7.26rc4 case

Measured on 2026-12-23 by the quickchr agent on Orca, from the `mlag-stp` captures behind
[quickchr#462](https://github.com/tikoci/quickchr/pull/462). The captures were only in `/tmp` there; the
LACP timeline is now committed as [`lacp-primary-carrier.txt`](https://github.com/tikoci/quickchr/blob/main/test/lab/mlag-stp/lacp-primary-carrier.txt).
Pair as root, `primary-carrier` step (a CHR's own `/system/reboot`, links stay up), 7.26rc4. Seconds
from the reboot request. BPDU and root times also match the committed `run.json` records.

`mlag-lacp-fallback=yes`, access switch's cable to the survivor unless noted:

| | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Survivor's LACP system ID, shared → own | 1.22 | 1.15 | 1.21 |
| Access switch drops Sync, Collecting, Distributing | 1.29 | 1.20 | 1.29 |
| Survivor drops Collecting, Distributing | 1.55 | 1.48 | 1.54 |
| Access switch sets them again | 7.56 | 7.80 | 7.23 |
| Survivor sets them again (both ends up) | 7.82 | 8.08 | 7.48 |
| Last pair BPDU before the silence | 1.02 | 0.99 | 1.00 |
| First pair BPDU after it (cable to the rebooting primary) | 7.95 | 8.28 | 7.88 |
| First BPDU from the survivor | 9.00 | 9.22 | 8.98 |
| Access switch reads itself as root (250 ms readings) | 7.0–9.0 | 6.3–9.3 | 7.0–9.0 |
| Survivor's system ID, own → shared | 16.07 | 16.33 | 16.06 |

`mlag-lacp-fallback=no`, 3 of 3: the ID never changed, the survivor's cable never left
Collecting/Distributing, its BPDUs continued every 2 s, and the access switch never read itself as root.
