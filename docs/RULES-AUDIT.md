# Runehall rules and compendium audit

Date: 2026-11-23

> **Historical audit.** This page records the 23 November 2026 pass. Several
> gaps listed below have shipped since, including prepared cantrips, the animist
> prepared/apparition split, psychic and oracle grants, rank-aware spontaneous
> repertoires, hazards, vehicles, familiars, afflictions, traits, and
> multiclass-archetype spellcasting. For current behavior, use
> [CAMPAIGN-READINESS.md](archive/CAMPAIGN-READINESS.md); the counts and test results in
> sections 2 and 3 are that historical snapshot.
>
> Current library coverage (3 December 2026): the manifest also contains
> **53 hazards, 100 vehicles, 117 familiar abilities, 240 boons/curses, 571
> traits, and 215 afflictions**. See `data/compendium/manifest.json`.

Scope: the PF2e math in `src/shared/`, the table-facing rules helpers, and every
generated compendium file in `data/compendium/`. The comparison baseline is the
remastered rules in Player Core, Player Core 2, and GM Core, with Archives of
Nethys (2e.aonprd.com) used for class tables and condition text.

This pass both reviewed and repaired the project. The "Fixed in this pass"
section lists changes that were already in the code at that date. Section 5 has
been rewritten against current dev behavior; the rest of the page remains the
historical record. The separate [SPELLCASTING-REVIEW.md](SPELLCASTING-REVIEW.md)
contains a deeper class-by-class spellcasting roadmap; this audit additionally
corrected the bard slot table and the 19th-20th-level cleric divine font
placement, which that review did not catch.

---

## 1. Executive summary

The foundation is sound: the character math is centralized, the compendium is
real PF2e data, and the automated checks are meaningful. The largest problems
were not missing files; they were incorrect rules constants and corrupted rules
text in the generated data.

The highest-impact corrections were:

1. **Macro expansion was corrupting a large fraction of rules text.** The old
   `@Damage[...]` regex stopped at nested brackets and `@Check[...]` became the
   word "check", losing save types and DCs. The ingest now uses balanced-bracket
   parsing and the verifier rejects the old artifacts.
2. **Bards used the sorcerer's four-slot table.** They now use the official
   two/three-slot bard table, and their repertoire limits match.
3. **Cleric divine font was placed at 9th rank at levels 19-20.** The published
   table moves it to 10th rank beside the miraculous spell slot.
4. **Treat Wounds used the wrong master/legendary formulas and doubled the
   critical row.** It now uses the printed success/critical rows, and Stabilize
   uses the dying-based DC instead of a flat 15.
5. **Several condition and armor calculations were wrong.** Enfeebled now
   reduces Strength damage, Stupefied reduces Perception, Unconscious no longer
   penalizes Fortitude or Will, and full plate no longer loses its entire speed
   penalty when the wearer meets the Strength requirement.
6. **Monster defenses ignored physical/all-damage categories and applied
   weakness after resistance.** Both are corrected.
7. **The compendium was stale and remaster-only for creatures.** It is
   regenerated from Foundry `a70593f7`, adds the Feybound-era character options,
   adds 648 legacy creatures from the core and expansion bestiaries, and
   normalizes deity spell lists.

After regeneration the local compendium has **54 ancestries, 357 heritages,
547 backgrounds, 29 classes, 881 class features, 6,486 feats, 2,036 spells,
6,005 items, 483 deities, 61 domains, 43 conditions, 592 actions, and 2,384
creatures**.

---

## 2. Verification (2026-11-23 snapshot)

| Command | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass (0 errors; pre-existing hook warnings) |
| `npm run format:check` | Pass |
| `npm test` | 88 files, 696 tests pass |
| `npm run verify:data` | Pass |
| `npm run smoke` | Pass (two-user GM/player flow) |
| `npm run e2e` | 26 passed, 0 skipped |
| `npm run simulate:campaign` | 17 passed, 0 failed |
| `npm run build` | Pass |
| `npm run check:bundle` | Pass |

Rules and data tests were also run against the expanded compendium with
`--testTimeout=30000`. The repository's Vitest default is now 20s for the
compendium-integrity tests, which parse roughly 30 MB of JSON on slower disks.

---

## 3. Compendium coverage

### 3.1 Counts and sources

| Category | Entries | Notes |
| --- | ---: | --- |
| Ancestries | 54 | Includes Faun, Gremlin, Nymph, and other current remaster content |
| Heritages | 357 | 17+ versatile heritages; every non-versatile heritage has a valid ancestry |
| Backgrounds | 547 | Includes the current Feybound-era backgrounds |
| Classes | 29 | All current PF2e classes |
| Class features | 881 | Includes subclass options and proficiency subfeatures |
| Feats | 6,486 | 4,986 remastered |
| Spells | 2,036 | 174 rituals, 500 focus spells, 547 with structured damage |
| Equipment | 6,005 | 1,031 weapons, 222 armor, 126 shields, 176 runes, 153 treasure |
| Deities | 483 | 419 deities, 39 pantheons, 18 covenants, 7 philosophies |
| Domains | 61 | Domain descriptions, initial/advanced spells, deity lists |
| Conditions | 43 | The current remastered condition list |
| Actions | 592 | Includes basic, offensive, defensive, and interaction actions |
| Creatures | 2,384 | 1,736 remastered + 648 legacy/expansion creatures |
| Unique trait tags | 492 | Tags are searchable; no trait-description glossary yet |

Creature sources now include Monster Core, Monster Core 2, NPC Core, Bestiary
1-3, Lost Omens Bestiary, NPC Gallery, Battlecry, Howl of the Wild, Book of the
Dead, Rage of Elements, and War of Immortals. Adventure-path bestiaries remain
out of scope.

### 3.2 Data quality checks

- All IDs are unique and prefixed; manifest counts match.
- Every description is sanitized and free of unresolved Foundry macros.
- The verifier rejects `check save`, `check check`, `.level`, `floor(`,
  raw `[damage-type]` annotations, and `@Macro[` artifacts.
- Deity spell references are resolved to `spell:` IDs and names; the 7
  remaining entries with no spell list are philosophies.
- Domain pages are ingested from the Foundry domains journal, link their
  initial and advanced spells, and list primary and alternate deities,
  covenants, pantheons, and oracle mysteries.
- 189 equipment entries have no separate rules text (153 are treasure/gems;
  about 36 are mundane gear such as chalk, rations, and tents).
- 51 creatures have no public description (mostly variant or adventure entries).
- 46 creature attacks have no damage; these are control attacks such as web,
  tongue, and grab.

### 3.3 Known coverage gaps at the 2026-11-23 audit

These were real gaps at the audit date. Hazards, vehicles, familiar abilities,
boons/curses, traits, and afflictions have since been added to the library; the
remaining notes describe the historical state or deliberate automation limits.

- **Hazards** (Foundry `hazards`), **vehicles/siege engines**, **familiar
  abilities**, **creature-family abilities**, and **boons/curses** were not
  ingested at the audit date. The standalone GM hazard library was outside the
  compendium.
- **Traits** were labels only at the audit date. There was no trait glossary or
  per-trait rules text.
- **Afflictions** were templates in the sheet; individual curse/disease
  statblocks were not part of the compendium.
- **Adventure-path bestiaries** (thousands of creatures) are not loaded. The
  core legacy and major expansion bestiaries now are, but the bestiary UI does
  not filter legacy creatures by campaign ruleset; all 2,384 are available.
- **Commander tactics and Runesmith runes:** both classes now have first-class
  build pickers. Commander expert/master/legendary tactic tiers stay manual, and
  individual rune effects remain prose rather than automated modifiers.
- **Background grants:** 41 backgrounds have no trained skill and 78 have no
  granted/choice feat in the raw Foundry data. Runtime overrides in
  `src/shared/backgroundGrants.ts` fill the remaining prose-only skill and feat
  choices. Deity-, rival-, campaign-, and past-life-dependent choices stay
  manual, as do category-wide picks such as Kaiju Stalker's Athletics feat.
- **Action categories:** 21 actions have an empty category; the Rules page still
  displays them, but category filters are inconsistent.

---

## 4. Rules findings fixed in this pass

### 4.1 Spellcasting

- **Bard slots and repertoire** (`src/shared/rules.ts`): bard now uses
  `bardSlots()` — 2 first-rank slots at 1st level, 3 thereafter, with the
  printed 3/3/2 progression. `spellRepertoireLimits()` no longer uses the
  sorcerer/oracle four-slot table, and the muse spell is treated as an extra
  rather than shrinking the player's choices.
- **Cleric divine font at 19th-20th level** (`src/shared/rules.ts`):
  `divineFontInfo()` now caps at 10th rank, matching the published cleric table
  (3 slots of each rank 1-9, then 7 tenth-rank slots: one miraculous + six font).
- **Sorcerer cantrip count:** the bloodline cantrip counts toward the five
  cantrips a sorcerer knows, so the chosen cantrip cap is 4, not 5.
- **Psychic and animist focus pools:** psychic reaches 3 at 5th level
  (Clarity of Focus); animist starts at 1 (vessel spell).
- **Focus casting:** a focus spell whose minimum rank is above half the
  character's level is no longer castable.
- **Prepared slots:** cantrips and focus spells can no longer be prepared in
  spell slots; imported illegal entries are now errors, not warnings.

### 4.2 Conditions and combat math

- **Enfeebled** now applies a status penalty to Strength-based damage rolls, in
  addition to Strength checks and melee attack rolls.
- **Stupefied** now penalizes Perception (a Wisdom-based check).
- **Unconscious** no longer applies its −4 status penalty to Fortitude or Will;
  it applies to AC, Perception, and Reflex only, plus off-guard.
- **Confused** now makes the character off-guard.
- **Blinded** note text was corrected; the numeric −4 Perception remains.
- **Drained** still reduces maximum HP; current-HP loss on gaining the
  condition remains manual (see remaining gaps).
- **Armor speed penalty:** meeting the armor's Strength requirement now reduces
  a −10 penalty to −5; it does not remove the entire penalty. Chain mail's −5
  still becomes 0.
- **Worn armor Bulk** is reduced by 1, matching the carried/worn rule.
- **Item bonus stacking:** resilient runes, Automatic Bonus Progression, and
  save-item bonuses now take the highest bonus instead of adding together; the
  same applies to AC item bonuses.
- **Save upgrades:** Evasion/Juggernaut/Will-save upgrades are now passed to the
  socket roll as `upgradeSuccess`, so a success can become a critical success.
- **Diehard:** the death threshold is dying 5 instead of dying 4, before doomed.
- **Massive damage:** a single blow of at least twice maximum HP now kills.
- **Nonlethal damage:** reaching 0 HP causes unconsciousness, not dying or
  death, in both the shared helper and the token socket path.

### 4.3 Recovery and rest

- **Treat Wounds / Battle Medicine table** (`src/shared/recovery.ts`):
  - DC 15: 2d8 success / 4d8 critical
  - DC 20: 2d8+10 / 4d8+10
  - DC 30: 2d8+30 / 4d8+30
  - DC 40: 2d8+50 / 4d8+50
  Critical success is a separate row, not “double the success healing”.
- **Stabilize** uses DC 15 + the target's dying value, is available untrained,
  and has no 1 HP critical-success rider. It removes dying, increases wounded,
  and leaves the target unconscious at 0 HP.
- **Wounded** is no longer removed immediately by healing to full HP. It ends on
  a successful Treat Wounds or after a full-HP rest.
- **Robust Health** is read from the target, not the healer, and uses the
  target's level for the extra HP.
- **Doomed** is removed when the character dies.

### 4.4 Encounters and table rules

- **Low encounter budget** per additional character is 15 XP, not 20.
- **Creatures five or more levels below the party** are worth 0 XP; the table
  previously awarded 10 XP to any deeper under-level creature.
- The shared encounter XP helper remains correct for trivial/low budgets; the
  campaign encounter-builder UI was removed from the current core in a separate
  product pass.
- **Low-light vision in darkness** is concealed (DC 5), not hidden (DC 11).
- **Damage defenses** now understand `physical`, `all-damage`, and
  `nonlethal-attacks`, apply exceptions, and use the correct order: weakness
  first, then resistance, then clamp at zero.

### 4.5 Data and import pipeline

- **Balanced macro parsing** for `@Damage`, `@Check`, `@Save`, and `@Template`.
  Actor- and level-dependent formulas fall back to the authored label or the
  damage type; raw `@actor.level` text no longer leaks into descriptions.
- **Verifier hardening** for malformed macro expansion.
- **Deity spells** are normalized to local spell IDs/names and rendered on the
  deity page. Published lists for Dammar, Inna, and Tolte Coatl are filled in
  where Foundry omits them.
- **Domains** are now a first-class compendium entry with descriptions,
  initial/advanced domain spells, deity/pantheon/covenant lists, and links from
  deity domain names.
- **Psychic key ability** is published as Intelligence or Charisma.
- **Legacy/expansion bestiaries** are ingested, and duplicates prefer Monster
  Core > NPC Core > other sources.
- **Compendium refresh** from Foundry `a70593f7` adds current ancestries,
  heritages, backgrounds, feats, spells, items, and actions.

---

## 5. Remaining rules gaps (current, 3 December 2026)

The old class and spell-preparation items are closed. Prepared cantrips, the
animist prepared/apparition split, psychic conscious-mind grants, oracle mystery
spells, rank-aware spontaneous repertoires, hazards, vehicles, familiars,
afflictions, traits, and multiclass-archetype spellcasting are implemented. The
remaining items are narrower:

### P1 — correctness

1. **Drained current-HP loss.** Gaining drained reduces maximum HP but does not
   remove level × value current HP. A 60/60 level-5 character who becomes
   drained 1 should show 55/55, not 60/55.
2. **Battle Medicine immunity expiry.** Daily preparations and an 8-hour rest
   clear every Battle Medicine immunity. It should last 1 day (1 hour with
   Robust Health) from the treatment; store an expiry instead of clearing on
   rest.
3. **Weapon traits that change damage are display-only:** two-hand, deadly,
   fatal, forceful, and backstabber. Thrown melee weapons now resolve with a
   ranged profile, but there is no separate melee row for the same weapon, no
   two-hand wielding toggle, and no weapon-trait critical-damage helper.
4. **Bulwark armor.** Its Reflex bonus against damaging effects is not applied
   to the derived save.
5. **Cover** grants +2/+4 AC but not the Reflex bonus against area effects.
6. **Persistent damage outside initiative.** **End turn** resolves persistent
   damage in combat, but a long rest does not clear or advance it.
7. **Condition durations.** Values and durations are stored and displayed, but
   the table decrements or removes timed conditions manually.

### P2 — deliberate manual boundaries

- Commander expert/master/legendary tactic tiers and individual Runesmith rune
  effects remain prose.
- Some unusual action-count spell variants and fixed-rank heightening stay
  manual.
- Hazard, vehicle, familiar, affliction, boon/curse, and trait entries are
  reference data; their special rules are not a rules engine.
- Difficult terrain, elevation/flying, squeezing, forced movement, flanking,
  token-to-token collision, and non-basic area-save effects remain manual.
- Archetype focus spells, feat-granted spells, and non-dedication archetype
  interactions remain manual.

---

## 6. Recommended order

1. Drained current-HP loss and Battle Medicine expiry.
2. Weapon traits, bulwark, and cover Reflex bonuses.
3. Persistent-damage cleanup on rest. Frightened and explicit round-duration ticking are now automated on **End turn**; hour/day durations and Stunned timing remain manual.
4. Keep hazard, vehicle, familiar, affliction, and trait entries reference-only
   unless a structured rules model is chosen.

---

## 7. References

- Archives of Nethys, Bard: https://2e.aonprd.com/Classes.aspx?ID=3
- Archives of Nethys, Cleric: https://2e.aonprd.com/Classes.aspx?ID=33
- Archives of Nethys, Sorcerer: https://2e.aonprd.com/Classes.aspx?ID=62
- Archives of Nethys, Psychic: https://2e.aonprd.com/Classes.aspx?ID=21
- Archives of Nethys, Animist: https://2e.aonprd.com/Classes.aspx?ID=64
- Archives of Nethys, Necromancer: https://2e.aonprd.com/Classes.aspx?ID=75
- Archives of Nethys, Medicine/Treat Wounds: https://2e.aonprd.com/Skills.aspx?ID=9
- Archives of Nethys, Dying: https://2e.aonprd.com/Rules.aspx?ID=377
- Archives of Nethys, Wounded: https://2e.aonprd.com/Conditions.aspx?ID=99
- Archives of Nethys, Heroic Recovery: https://2e.aonprd.com/Rules.aspx?ID=382
- Archives of Nethys, Automatic Bonus Progression: https://2e.aonprd.com/Rules.aspx?ID=2741
- Archives of Nethys, Encounter Budget: https://2e.aonprd.com/Rules.aspx?ID=498
- Archives of Nethys, Armor: https://2e.aonprd.com/Rules.aspx?ID=2166
- Archives of Nethys, Resistance: https://2e.aonprd.com/Rules.aspx?ID=2180
