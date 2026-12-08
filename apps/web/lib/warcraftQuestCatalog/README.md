# WoW Forever quest catalog

`areas.json` starts with [forever-quests](https://github.com/tyler3497/forever-quests/tree/9f4c5aac2d077854d7f4a2bdc2f8eceb8d7b23af), under the accompanying GPL-3.0 license, and adds mapped quest records and corrections from [QuestieDB](https://github.com/Questie/QuestieDB/tree/b83909fe56ae42c7b9d643e6c7b5d62cd2e0db00). The Forever client [AreaTable](https://wago.tools/db2/AreaTable/csv?build=1.60.1.71139), [QuestSort](https://wago.tools/db2/QuestSort/csv?build=1.60.1.71139), and SkillLine give the zone, category, and profession labels. Subzones roll up to their parent zones. Each tuple contains the quest ID, race mask, class mask, a flag for exclusion from percentage counts, the quest title, and an optional profession. Known repeatable and deprecated quests are excluded from percentage counts.

Run `node apps/web/scripts/update-warcraft-quest-catalog.mjs` from the repository root to regenerate the extract. The script pins the source revision and client build.

`chains.json` uses the client QuestLine and QuestLineXQuest tables when the
complete line is available. Client-defined lines with branches retain their
official heading and show related quests at each junction. For other lines, it numbers unambiguous segments
from explicit successor and prerequisite records. The earliest quest lends
its title when a line has no separately confirmed name. `links.json` keeps
relationships at junctions without assigning them a step number. Matching
quest names alone never create a relationship.

Verified placement supplements cover [The Glowing Shard #3366](https://questing.wiki/wow-forever/quests/3366/),
[Arcane Feedback #5678](https://www.60.tools/quests/5678-arcane-feedback),
[Bloom of the Heavens #98208](https://wowfah.com/quest/bloom-of-the-heavens-98208),
and the repeatable, multi-city invasion reward [Major Healing Potion #9321](https://www.wowhead.com/forever/quest=9321/major-healing-potion).
The common steps of the [Cozy Sleeping Bag quest line](https://www.foreverdb.app/en/forever/quests/79976/this-must-be-the-place)
use the reward's published name.

The production content scheduler runs **WoW Forever quest catalog review**
each Monday at 9:30 a.m. server time. To run the same check locally, use
`node apps/web/scripts/update-warcraft-quest-catalog.mjs --check`. It checks
the current upstream quest and QuestieDB revisions and Forever client build, plus pickup
and prerequisite information from the ForeverChanges dungeon checklist and
quest pages. Structured quest starter changes also flag dungeon entries for
review when the upstream revision moves.

The job summary is visible in Source-Managed Pages. The full report lives at
`data/wow-quest-catalog/latest.json`, with a candidate catalog in the adjacent
`candidate` directory. The report records quest and chain changes, dungeon
source changes, suggested notes for blank pickups, and guide entries without
source coverage. These are local review files. The check leaves the shipped
catalog and dungeon notes in place.

For an approved update, pin the report's source revisions and client build
in the generator and update the source links above. Regenerate the catalog,
verify the affected dungeon notes, and run the Warcraft tests and architecture
preflight before deployment. After reviewing the dungeon source changes,
run the generator with `--capture-dungeon-baseline` to accept the current
checklist and detail-page snapshot. That command also initializes a new host's
baseline. Keep the baseline in the same local review directory so unresolved
changes stay visible across checks.
