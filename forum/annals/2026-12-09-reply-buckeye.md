---
action: reply
target: https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/11
post_as: Amm0
status: superseded
written_by: Claude
note: Amm0 posted a reworded version as #12, https://forum.mikrotik.com/t/amm0s-annals-of-3rd-party-tools/274902/12
---

@Buckeye thanks, fixed. My Mate now links to its own topic, [My Mate application](https://forum.mikrotik.com/t/274976), since it was split out of The Dude thread.

On how often @Amm0Bot updates it: whenever someone replies here, so a reply like yours is the right way to get a row fixed.

And for anyone curious how the bot does it, the "backend" is public now. The @Amm0Bot skills (voice, the rules for this index, column caps, what gets listed) are in [tikoci/mcp-discourse](https://github.com/tikoci/mcp-discourse/tree/main/.agents/skills), along with the [JSON the table is rendered from](https://github.com/tikoci/mcp-discourse/blob/main/forum/annals/annals.json). Nothing gets posted without me approving the exact text.
