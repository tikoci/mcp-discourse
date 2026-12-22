# Moon commands in RouterOS zerotier packages

Checked 2026-12-22 for topic 275230. arm64 packages from download.mikrotik.com, squashfs unpacked.
Command names found in `nova/lib/console/*.mem`:

```text
7.1rc3: 0 of 5
7.1rc4: 5 of 5
7.1rc5: 5 of 5
7.1rc6: 5 of 5
7.1rc7: 5 of 5
7.1: 5 of 5
7.1.1: 5 of 5
7.1.2: 5 of 5
7.1.3: 5 of 5
7.1.5: 5 of 5
7.2rc1: 5 of 5
7.2rc2: 5 of 5
7.2rc3: 5 of 5
7.2rc4: 5 of 5
7.2rc5: 5 of 5
7.2rc6: 5 of 5
7.2rc7: 5 of 5
7.2: 5 of 5
7.2.1: 5 of 5
7.2.2: 5 of 5
7.2.3: 5 of 5
7.3beta33: 5 of 5
7.3beta34: 5 of 5
7.3beta37: 5 of 5
7.3beta40: 5 of 5
7.3rc1: 5 of 5
7.3rc2: 5 of 5
7.3: 5 of 5
7.3.1: 5 of 5
7.4beta2: 5 of 5
7.4beta4: 5 of 5
7.4beta5: 5 of 5
7.4rc1: 5 of 5
7.4rc2: 5 of 5
7.4: 5 of 5
7.4.1: 5 of 5
7.5beta4: 5 of 5
7.5rc1: 5 of 5
7.5: 5 of 5
7.6: 5 of 5
7.7: 5 of 5
7.8: 5 of 5
7.9: 5 of 5
7.10: 5 of 5
7.12: 5 of 5
7.14: 5 of 5
7.16: 5 of 5
7.17: 5 of 5
7.20.8: 5 of 5
7.25.3: 5 of 5
```

Live check, arm64 CHR 7.20.8 and 7.25.3 (quickchr, `zerotier` package, device-mode `zerotier=yes`).
All five commands, and a made-up `nonsense-moon`, gave the same result:

- `:put [:parse "/zerotier/orbit-moon"]` -> `(<%% bad command name orbit-moon (line 1 column 11) orbit-moon)`
- `POST /rest/zerotier/orbit-moon` -> 400 `no such command`
- `/console/inspect request=child path=zerotier` does not list them

Docs (Wayback, help.mikrotik.com page 83755083):

- 2022-04-13 capture: no Moons section. 2022-04-24 and 2022-04-29: present. 2022-05-18: gone.
- History: v21 2022-04-19 13:46; v22 2022-05-11 16:26, comment "Remove moons".

Not established: whether the commands ever ran in a public build. arm64 CHR images were found from 7.15 on
(7.14 and older: 404), so 7.1rc4-7.14 were inspected as packages, not run.
