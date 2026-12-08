# WoW Forever gear sources

The Gear Challenge extract comes from [WoWSims Forever at
15cfae0197357efa82da3433d92069023f35f8f7](https://github.com/wowsims/forever/tree/15cfae0197357efa82da3433d92069023f35f8f7/assets/database).
Its MIT license is in `LICENSE.txt`. The extract includes first-phase named
dungeon drops and common gear from ordinary vendors. It omits random suffixes,
later dungeon releases, raid loot, and items with known profession, PvP, or
reputation requirements. Vendor exchanges for set pieces are excluded.

To refresh, review the upstream revision and its item, stat and source enums,
update the pinned revision in `apps/web/scripts/update-warcraft-gear-catalog.mjs`,
and run that script with Node. Review the resulting source changes before
building the site. The source catalog and stat weights produce estimates.
Blizzard's live profile supplies the equipped gear, level, faction and talents.
