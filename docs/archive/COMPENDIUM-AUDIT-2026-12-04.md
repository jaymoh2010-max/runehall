# Item database audit

Date: 2026-12-04

Scope: the equipment/item dataset in `data/compendium/equipment.json`, the
generated compendium metadata, and the ingest/override path that produces it.
Checked against the current Foundry VTT PF2e `v14-dev` branch and the live
Archives of Nethys equipment index and item pages.

## Result

The item set is complete and structurally sound. The pack still contains the
same 6,005 items as current upstream, with no missing or extra entries. The
audit found and corrected 99 items whose level, price, bulk, rarity, or variant
name had drifted from the published rules.

| Check | Result |
| --- | --- |
| Items in local compendium | 6,005 |
| Items in current Foundry equipment pack | 6,005 |
| Missing / extra items | 0 / 0 |
| Upstream commits since previous pin | 59 |
| Items corrected in this audit | 99 |
| Remaining page-level discrepancies | 13 (ambiguous bulk or variant naming) |
| `npm run verify:data` | Pass (4 expected content warnings) |
| `npm test` | 1,049 tests pass |
| `npm run typecheck` | Pass |
| `npm run lint` | 0 errors, 27 pre-existing hook warnings |
| `npm run smoke` | Pass |
| `npm run e2e` | 63 passed |

## Source refresh

The previous pin was `a70593f7` (2026-11-23). The compendium is now generated
from `fd0fd918` (2026-12-04), the current `v14-dev` head at audit time. The
source update brought in upstream fixes that were not item-count changes:

- Golden Chrysalis: corrected "Invisiblity" to "Invisibility".
- Staff of Sverenagati and the three Staff of the Dreamlands variants: corrected
  description formatting and spell-list markup.
- Sightless Tincture: removed a stale Concealed reference.
- Corpseward Pendant: Foundry now uses the slot-specific `wornamulet` usage.
- Wizard School of Shadow Veils, Glimpse the Netherworld, Searing Rain, Wall of
  Force, Prismatic Sphere, and 57 creature ability blocks were refreshed from
  upstream. None of these changed the item count.

## Corrected item data

Corrections live in `scripts/compendium-overrides.mjs` and are applied on every
ingest, so a future source refresh will not reintroduce them. The largest
groups:

### Levels

- Rattling Bolt (Greater) 13 → 16.
- Vernai Shell 16 → 15.
- Blood-Drinker 18 → 16.
- Lifebloom and Reaper's Sigh 6/7 → 8.
- Songbird's Brush 14 → 15.
- Chimera Thread 5 → 4; Harpy's Talon 1 → 2.
- Stolen Countenance 13 → 11; Beekeeper's Smoker 1 → 2.
- Traveler's Chair 0 → 1; Cartographer's Kit 0 → 3.
- Judgment Thurible variants: the level-17 item is the Major and the level-20
  item is the Greater. Foundry had the two names reversed.

### Prices

Foundry was frequently off by a factor of ten. Confirmed corrections include:

- Rusting Ammunition (Greater): 600 gp → 3,600 gp.
- Elven Chain (Standard/High-Grade): 740/16,800 gp → 2,500/52,000 gp.
- Hollow Robes: 3,000 gp → 300 gp.
- Dark Pepper Powder: 0 → 7 gp.
- Digly's Oil of Sympathy (Minor): 4 gp → 40 gp.
- Fearcracker: 25 gp → 5 gp.
- Hero Killer: 0 → 120 gp.
- Look-Me-Not: 300 gp → 150 gp.
- One/Three/Ten Day's Breath: 60/250/1,000 gp → 6/25/100 gp.
- Aeon Stone (Peering): 8,500 gp → 9,500 gp.
- Arclord Eye: 0 → 350 gp.
- Bellows Pipes: 140 gp → 50 gp.
- Chromatic Robe: 9,500 gp → 950 gp.
- Gloves of Precision: 9,000 gp → 900 gp.
- Paradigm Cube: 4,500 gp → 450 gp.
- Ring of Fair Assessment: 350 gp → 35 gp.
- Sanguine Pendant (Greater): 17,000 gp → 13,000 gp.
- The Lens of the Outreaching Eye: 0 → 1 sp.
- Traitor's Ring: 15 gp → 1 gp 5 sp.
- Undertaker's Manifest: 200 gp → 220 gp.
- Whispering Veil: 0 → 2,600 gp.
- Sihedron Medallion: 160 gp → 16 gp.
- Lyrakien Staff: 255 gp → 225 gp.
- Mentalist's Staff (Greater): 450 gp → 460 gp.
- Steelscour (Major): 2,100 gp → 210 gp.
- Slumber Arrow: 11 gp → 10 gp.

### Bulk and rarity

- Cloister Robe (all variants): Bulk L → 1.
- Tales in Timber (all variants): Bulk — → 2.
- Smuggler's Sack (all five types): Bulk — → 1.
- Knapsack of Halflingkind: Bulk — → L.
- Feyfoul, Poet's Fritter, Smoke Screen Snare, Sparking Spellgun, Crown of the
  Fire Eater, the signets, Eversweep, Jester's Bell, and related light items:
  corrected from negligible to light bulk.
- Tattletale Orb, Waffle Iron, Staff of Metal, Buzzsaw Axe, Fan of Soothing
  Winds, Floating Tent, Staff-Storing Shield, and Skyrider Sword: corrected
  bulk.
- Swarmsuit and Swarmsuit (Impenetrable): common → uncommon.

## Follow-up: kit bundles

The Adventurer's Pack and Cartographer's Kit were storing Foundry's nested
`system.items` as nothing more than description prose, and both had Bulk 0 even
though the published bundle Bulk is 1. The ingest now preserves the nested
items as a structured `contents` tree and the item detail, builder picker, and
builder gear list display that tree.

The character sheet can unpack items one at a time from the kit's Contents
panel. Taking a leaf item adds it to inventory and decrements that kit's
remaining count; taking a container adds the container and everything still
inside it. The remaining contents are stored per character, so a partially
unpacked pack survives saves, transfers, exports, and imports. The kit's bundle
Bulk stays 1 while it has contents and drops to 0 once empty. Buying a second
copy of the same kit is blocked so the contents state is never ambiguous.

## Remaining known differences

These are deliberately left alone because the sources disagree with each other
or the difference is a naming convention rather than a stat error:

1. **Healer's Gel (Greater).** Foundry calls the level-9, 125 gp variant
   "Greater"; AoN calls that variant "Moderate" and reserves "Greater" for the
   level-13, 500 gp version. The local item is internally consistent with
   Foundry's naming, so renaming it would ripple through existing references.
2. **Bulk ambiguities.** For Tulgey Wood Breastplate and Blood Red Bludgeon the
   AoN page header and the variant block list different bulk values. The Bastion
   of Blasphemies items and Sonic Tuning Mace (Greater) also disagree with the
   page block. These were not overridden without a second authoritative source.
3. **Edition differences.** Legacy and remastered items are both retained. Some
   Guns & Gears and Treasure Vault items intentionally keep the price/bulk of
   their own edition; the UI labels each item Remastered or Legacy.
4. **Missing prose.** 189 items still have no separate description in the source
   export (mostly ammunition, magazines, barding, generic gear, and treasure).
   The UI already falls back to structured stats and an explicit text fallback.

## References

- Foundry VTT PF2e source: <https://github.com/foundryvtt/pf2e>
- Current source commit: `fd0fd918a6b49c0812430db7c5a4662942709c4b`
- Archives of Nethys equipment index: <https://2e.aonprd.com/Equipment.aspx>
- Previous audit: `docs/archive/COMPENDIUM-AUDIT-2026-11-26.md`
