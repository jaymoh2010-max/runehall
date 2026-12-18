# Source pack audit

Run the repeatable audit with:

```bash
npm run audit:source-packs
```

The audit compares every source pack against all 21 compendium JSON files in `data/compendium/`. It verifies that:

- every source string in `CAMPAIGN_SOURCE_PACKS` exists in the shipped database;
- no database source string is claimed by two packs;
- every pack has playable compendium rows;
- every `Pathfinder #...` issue source and every Lost Omens source is assigned to a pack;
- standalone adventure sources are assigned to `standalone-adventures`.

## Catalog

- **70 source packs**: 19 rulebooks, 23 Lost Omens packs, 26 Adventure Paths, and 2 adventure collections.
- **228 mapped database source strings** across **15,407 compendium rows**.
- Core/base source labels (Player Core, Player Core 2, GM Core, Monster Core, Core Rulebook), blogs, comic/special entries, Game Night, the Azarketi web supplement, and unlabeled reference rows remain outside source packs on purpose.

## Audit fixes

- Added missing rulebook packs: **Bestiary**, **Bestiary 2**, **Bestiary 3**, **Monster Core 2**, **NPC Core**, and **Beginner Box**.
- Attached shortened/variant database source labels used by `traits.json`, `afflictions.json`, and hardcover rows to their owning packs (for example `Impossible Magic`, `Treasure Vault (Remastered)`, `Guns & Gears (Remastered)`, `Gatewalkers (Hardcover)`, `Season of Ghosts (Hardcover)`, `Kingmaker Adventure Path`, `Kingmaker Companion Guide`, and `Book of the Dead`).
- Added missing database spellings for Season of Ghosts (#197), Wardens of Wildwood (#203), Pathfinder Society Scenario #6-09, and standalone adventure rows.
- Recognized shortened core source labels in `CORE_CHARACTER_SOURCES` so traits and afflictions from core books follow the core ruleset consistently.
- Applied campaign source scope and source packs to every compendium list search (ancestries, heritages, backgrounds, classes, class features, deities, actions, conditions, traits, afflictions, and other list endpoints), not just feats, spells, equipment, and monsters.
