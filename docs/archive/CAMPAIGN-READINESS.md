# PF2e campaign readiness

> **Historical snapshot (5 December 2026).** Some claims here overstate what the live client exposes, especially advanced map layers, NPC/assets prep, recovery actions, and turn-effect controls. See [STATUS.md](../STATUS.md) for the current matrix and [SPRINT-PLAN.md](../SPRINT-PLAN.md) for the active plan.

**Reviewed:** 5 December 2026
**Scope:** PF2e Remastered play from campaign setup through level 20, compared with GM Core, Player Core, and the practical needs of a long-running table.  
**Verification:** 1,053 unit tests and 66 Playwright scenarios recorded on the manual-advancement branch; see [Current verification](#current-verification).

> **Current status:** Runehall can run a full 1-20 campaign with a GM and roughly 4-10 players. The core loop - invite, party, builder, sheet, table, encounter, initiative, conditions, rest, journal, archive, and restore - is implemented and covered by tests. Free Archetype and Automatic Bonus Progression are supported as campaign variants. Multiclass-archetype spellcasting is implemented for the spellcasting dedications the builder supports, including slots, cantrips, ranked spells, and separate DC/attack; unusual focus and feat interactions remain manual.

---

## Verdict

Runehall is a complete **campaign table**, with a few deliberate boundaries:

- **Ready:** accounts and invites, campaign membership, 1-20 character building, live sheets, server-rolled combat, HP/dying/wounded, conditions, afflictions, turn automation, item activation, prepared/spontaneous/focus/innate casting, journal/handouts, export/import, backup/restore, and administrator moderation. **End turn** resolves persistent damage, round-based affliction timers, dying recovery, fast healing, regeneration, Frightened, and explicit round-duration conditions. A dying character with Hero Points pauses for a Heroic Recovery or recovery-check choice before the roll.
- **Campaign surface:** Table, Party, Journal, and Settings only. Some retired XP, request, calendar, safety, and player-note tables remain in existing databases as inert legacy data. Migration 58 removed the retired session/loot/shop/travel tables; upgrades from before 58 require a verified pre-migration snapshot. Later archives preserve other legacy rows, and new archives do not import them. Legacy session-zero, faction, lore, and chapter data still round-trips through campaign export/import with no live UI or mutation endpoint.
- **GM-facing preparation:** encounters, waves, hazards, scenes, the session log, and the campaign journal.
- **Manual by design:** movement, action economy, condition application, hour/day condition durations, start-of-turn Stunned timing, optional variant rules, unusual feat/item effects, published-adventure conversion, hex-grid mapping, and long-running project bookkeeping. The sheet applies the numeric modifiers for tracked conditions, and **End turn** resolves the numeric turn effects above.

The rest of this document records what is verified and what remains manual, so a GM can decide before campaign setup.

---

## Current verification

**Snapshot:** 5 December 2026, manual-advancement branch. `npm run check` passed with **1,053 unit tests**, and `npm run e2e` passed **66 Playwright browser scenarios**. The campaign, party, feat, character-sample, restore, data, and dependency checks were re-run on the same branch. Re-run the commands under [Reproduce](#reproduce) against the revision you deploy; this page does not claim they passed on every later commit.

**Docs check:** this documentation update passed `npm run typecheck`, `npm run lint` (0 errors; the existing `react-hooks/exhaustive-deps` warnings remain), and `npm run format:check`.

The campaign simulation exercises two complete 1-20 campaigns per run with manual party and individual level grants, session start/end, Hero Point reset, tokens, hidden scene layers, level-20 cap, export/import, revisions, and permission boundaries. The party simulation advances seven class-combination campaigns from level 1 to 20, rebuilding and saving all 29 remaster classes through the real character API at every level. The feat audit tests every accessible class/feat combination at level 20, including class-grant choices, selected-feat reflection, finite sheet math, valid damage formulas, and automation notes; incompatible classes and unmet prerequisites are counted separately.

### Verification snapshot

| Check | Result |
| --- | --- |
| `npm run check` | Typecheck, lint, formatting, unit tests, production build, and bundle budget (1,053 unit tests, December 2026) |
| Unit tests | 1,053 passing (December 2026) |
| `npm run e2e` | 66 passing browser scenarios (December 2026) |
| `npm run smoke` | End-to-end smoke suite passes (December 2026) |
| `npm run audit:prod` | 0 production dependency vulnerabilities (December 2026) |
| `npx tsx scripts/simulate-characters.ts --sample 100 --prereqs` | 100 characters, 0 problems; 253 warnings and 236 unknown-prerequisite selections reported (December 2026) |
| `npm run simulate:feats` | 103,008 class/feat combinations classified; 4,511 tested, 0 failures; 60/60 automated-effect samples passed (December 2026) |
| `npm run simulate:campaign` | 20 passed, 0 failed, 0 observations (December 2026) |
| `npm run simulate:parties` | 23 passed, 0 failed (7 campaigns, 29 characters, levels 1-20; December 2026) |
| `npm run verify:data` | Structure, references, counts, and database integrity pass; 4 expected warnings (December 2026) |
| `npm run restore-drill` | Pass end to end (December 2026) |

---

## What is automated

### Characters and progression

- Level 1–20 builder with ancestry, heritage, background, class, deity, ability boosts, skills, feats, spells, gear, runes, companions, details, and review.
- Optional **Free Archetype** campaign variant: an extra archetype feat slot at every even level, an archetype-only picker, and validation that the chosen feat has the archetype trait and fits the slot level.
- Optional **Automatic Bonus Progression** campaign variant: level-based attack potency, devastating attack dice, defense potency, save potency, Perception potency, escalating skill potency slots, and a 17th-level ability apex. Fundamental rune bonuses do not stack with ABP; property runes still apply.
- PF2e prerequisites, class access, feat-slot categories, spell repertoires, prepared slots, divine font, focus, innate spells, rituals, and cantrip limits.
- Campaign content scope is enforced for builder pickers, sheet gear search, and server-side item purchases and grants.
- Derived HP, AC, saves, Perception, class/spell DCs, attacks, damage, skills, lore, speed, senses, Bulk, invested items, and wealth.
- Encumbrance: carrying more than `5 + Strength` Bulk automatically applies Encumbered (Clumsy 1 and −10 ft Speed); exceeding the hard maximum adds a validation warning.
- Manual GM advancement: grant one level to the whole party or to an individual character, with linked-token HP/AC sync and a guided level-up checklist. No XP tracking or XP ledger.
- Session log: the GM starts and ends sessions, records a title and recap, and starting a session restores each character to 1 Hero Point. Past sessions keep their date, duration, and summary.
- Level 1-20 planning remains available in the builder, and the sheet plan expands to all 20 levels.
- Sheet rolls are limited to the character's owner or the GM; other campaign members can inspect the sheet read-only but cannot roll from it.
- Commander tactics: a 5-11 tactic folio, 3-6 daily preparations, builder picker, validation, and a prepared-tactics list on the sheet. Expert/master/legendary tier access stays manual because the compendium does not tag it.
- Runesmith runes: a 44-rune repertoire with printed level limits, on-sheet etch/re-etch, diacritic attachment, target notes, and an Invoke button. Equipment runes can be etched from or detached back into the pack, with fundamental replacements returned automatically. Rune effects and invocation results remain prose for the table.
- Inventory lifecycle: bombs consume their stack when thrown, ranged attacks consume a selected ammunition stack, limited-use stacks pool their charges instead of losing state, staff resets drop extra expended-slot charges, and the sheet can give items or custom items to another campaign character.
- Background grants: curated overrides fill the remaining prose-only skill and feat choices for 14 backgrounds. Deity-, rival-, campaign-, and past-life-dependent choices stay manual, as do category-wide picks such as Kaiju Stalker's Athletics feat.

### Table and combat

- Scene maps, grid calibration, fog, walls/doors, lights, vision, props, templates, measurement, and player-safe filtering.
- Players can place their own character token on a visible scene once per scene by using the toolbar or dragging their portrait from the party rail; the server enforces character ownership and limits custom token creation to the GM.
- Encounter budgets, waves, reinforcements, grouped monsters, hidden combatants, and cleanup.
- Initiative, grouped and hidden combatants, and start/end-of-turn automation: persistent damage, round-based affliction timers, dying recovery, fast healing, regeneration, Frightened, and explicit round durations for linked characters and unlinked tokens. **End round** runs the same outgoing end-of-turn and incoming start-of-turn pipeline.
- Typed and nonlethal damage, monster resistances/weaknesses/immunities, temporary HP, dying/wounded/unconscious, doomed, regeneration, fast healing, and persistent damage.
- Conditions with values/durations and shared sheet/token math. Frightened and explicit round durations tick at the end of the turn; condition application, hour/day durations, Stunned timing, and ambiguous interactions remain manual.
- Staged poisons, diseases, and curses with onset, intervals, virulent successes, and **maximum durations**. Round durations advance at end of turn; an eight-hour long rest advances longer durations.
- Treat Wounds, Battle Medicine, Stabilize, immunities, Robust Health, Continual Recovery, and Evasion/Juggernaut save upgrades.
- Item activation, consumable healing, wands, per-day uses, invested items, and daily resets.
- Sustained spells, counteract checks, incapacitation, rituals, and innate spellcasting. Innate daily uses can be set explicitly per spell, with spell prose as the fallback.
- Monster Elite/Weak templates, statblock attacks, damage, and ability sharing from the token panel.

### Campaign play

- **Archive-only:** session-zero, faction, lore, and chapter data still round-trips through campaign export/import, with no live tab or mutation endpoint. New exports include the live session log. Retired XP-award, request, calendar, safety, and player-note data stays in old databases but is not imported into new archives. Session-zero safety tools and private safety preferences are retired; existing local rows are inert.
- Quests, handouts, and campaign export/import.
- Accessibility: visible controls across the dashboard, table, party, journal, settings, sheet tabs, builder steps, library, rules, account, and admin expose accessible names. The in-table character sheet traps focus, restores it on close, and toasts use status/alert roles.

### Operations and security

- Local accounts with scrypt hashes and HTTP-only session cookies.
- Session metadata (device, IP, last seen), per-device sign-out, and "sign out other devices". Revoked or expired sessions close live sockets within 30 seconds.
- Administrator account moderation: suspend/restore, revoke sessions, and promote/demote administrators with last-admin safeguards. Suspension revokes sessions and disconnects live sockets.
- Registration modes, a production `BOOTSTRAP_TOKEN` gate for the first administrator, single-use invite codes, expiry, revocation, and a pending-invite cap.
- Audit log with retention controls and CSV export.
- The boundary between server-enforced structure and table-trusted bookkeeping is documented in [TRUST-MODEL.md](../TRUST-MODEL.md), including campaign character duplication and manual inventory counts.
- Production dependencies are audited in CI with `npm run audit:prod`.
- Upload quotas, a low-disk guard, and backup/restore checks that refuse archives missing database-referenced uploads.
- Backup staging publishes a completed archive with a single rename, so interrupted backups are not mistaken for valid ones.
- Pending schema upgrades take a verified database snapshot first; a failed migration restores it automatically, migration names/checksums reject reused or edited history, and older snapshots are pruned with `MIGRATION_BACKUP_KEEP`.
- Compendium version metadata is exposed by `/api/admin/health` and recorded in campaign archives.

---

## Coverage against a PF2e campaign

| Stage | Support | Status |
| --- | --- | --- |
| Campaign setup | Campaign creation, ruleset, invites, join requests, character assignment | Strong; session-zero data is archive-only and safety-tool workflows are retired |
| Onboarding | Registration/invites, join requests, Pathbuilder import, character assignment | Strong |
| Character build | 1-20 builder, prerequisites, slots, runes, companions, budget, import, Free Archetype and ABP | Strong; uncommon effects remain manual |
| Advancement | GM grants one level to the party or an individual; guided level-up checklist | Strong; XP tracking and the XP ledger are intentionally absent |
| Session log | GM start/end, Hero Point reset, title, recap, date, duration | Strong |
| Combat | Budgets, waves, initiative, conditions, typed damage, IWR, turn automation, death/recovery, afflictions | Strong; movement, action economy, and edge cases remain manual |
| Treasure | Inventory (quantities, sell, drop), transfers, wealth benchmarks, ABP option | Strong; ABP replaces fundamental rune math |
| Campaign log | Journal, handouts, quests, and session log | Strong |
| Calendar | Not part of the current UI | Manual outside the app |
| Table | Maps, fog, walls, lighting, tokens, chat, dice, music | Strong |
| Archive/portability | JSON export/import, embedded assets, SQLite backup/restore, verified manifests | Strong |
| Safety/access | GM/player views, campaign permissions, admin moderation | Strong; use table agreements outside the app, because session-zero safety tools are retired |
| Adventure path | Encounters, NPCs, and quests | Partial; no automated AP import |

---

## Remaining manual or missing

These are known boundaries, not silent failures. The sheet and UI label manual effects where possible.

### Optional variant rules

- **Multiclass-archetype spellcasting** is modeled for the spellcasting dedications in the builder: dedication cantrips, Basic/Expert/Master slots, ranked spells, and separate DC/attack. Sorcerer, witch, and summoner dedications ask for the granted tradition. Unusual archetype focus spells, feat-granted spells, and non-dedication archetype interactions remain manual.

These are optional campaign variants; the base Remastered rules do not require them.

### Rules automation

- Unusual feat, item, heritage, and class effects may remain prose-only. Automation badges are conservative. Common situational feats such as Shield Block, Ride, Assurance, Trick Magic Item, and Quick Identification now record their table rules as partial automation notes; Skill Training applies its first chosen skill.
- Hazard statblocks are available in the library. GMs can also save custom hazards in the NPC & hazard library with trigger, disable, and routine text; hazard rules stay manual.
- Encounter budgets still show PF2e XP and difficulty for encounter design, but XP is not awarded or tracked; the GM grants levels directly.
- Retired XP, request, calendar, safety, and player-note tables may remain in an existing database as inert archive data. They are not read or written by the live app. Migration 58 removed the retired session/loot/shop/travel tables; upgrades from before 58 refuse to run without a verified pre-migration snapshot. Character-level legacy XP values are preserved in saved drafts but are not shown or awarded.
- Compendium affliction statblocks are available in the library and can prefill the recovery tracker from the sheet; stage effects, unusual removal conditions, and non-round intervals remain manual.
- Some action-count spell variants, fixed-rank heightening, and data conflicts stay manual.
- Difficult terrain, elevation/flying, squeezing, forced movement, flanking automation, and token-to-token collision are not automated.
- AoE templates list affected tokens, track round durations, support sustained extension, and provide a GM resolve panel that rolls damage and character saves and applies basic-save damage automatically; non-basic save effects remain manual.

### Campaign depth

- No published-adventure importer, kingdom building, vehicle combat automation, mass combat, or automated companion advancement. Vehicle reference entries are in the library.
- No in-app safety-tool workflow; session-zero data is archive-only and private safety preferences are retired. Use table agreements outside the app.
- Public hosting still needs TLS, a reverse proxy, off-machine backups, and the deployment checklist in `docs/DEPLOY.md`. Session revocation, moderation, invite limits, and backup atomicity are in place.

---

## Reproduce

```bash
npm run check
npm run smoke
npm run e2e
npm run simulate:campaign
npm run simulate:parties
npm run simulate:feats
```

Campaign simulation reports:

```bash
npm run simulate:campaign -- --report campaign-simulation-report.json
```

Backup and restore:

```bash
npm run backup -- --dir D:\RunehallBackups --keep 14
npm run restore -- --from "D:\RunehallBackups\runehall-..." --yes
```

See [BACKUP.md](../BACKUP.md), [DEPLOY.md](../DEPLOY.md), and [FIRST-CAMPAIGN.md](../FIRST-CAMPAIGN.md) for operational steps, and [P2-BACKLOG.md](P2-BACKLOG.md) for the remaining polish and rules-completeness work.

---

## Rules references

- XP and advancement: <https://2e.aonprd.com/Rules.aspx?ID=2648>
- Encounter budgets: <https://2e.aonprd.com/Rules.aspx?ID=2716>
- Treasure by level: <https://2e.aonprd.com/Rules.aspx?ID=2656>
- Rest and daily preparations: <https://2e.aonprd.com/Rules.aspx?ID=2443>
- Afflictions: <https://2e.aonprd.com/Rules.aspx?ID=2749>
- Bulk and encumbrance: <https://2e.aonprd.com/Rules.aspx?ID=2581>
- Automatic bonus progression: <https://2e.aonprd.com/Rules.aspx?ID=2741>

