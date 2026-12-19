# Runehall - product and architecture plan

> **Historical snapshot.** This plan is kept for context. Some surfaces described here were removed or partially wired during the manual-first reset. See [STATUS.md](../STATUS.md) for the current live/partial/retired matrix and [SPRINT-PLAN.md](../SPRINT-PLAN.md) for the active plan.

> **Current direction (back to basics).** Runehall is now a manual-first table:
> shared map, tokens, fog, dice/chat, soundtrack, a manual initiative order, the
> compendium/bestiary, and a character builder/sheet that opens inside the table.
> Campaign navigation is limited to Table, Party, Journal, and Settings.
> Sections below are historical notes; only the current four-section product is
> supported.

### Retired surfaces

The live campaign surface is exactly Table, Party, Journal, and Settings. Loot,
shop, downtime, travel, session scheduling, and clocks were removed in migration
58; their tables, routes, and direct URLs are gone. Session-zero profiles,
factions, knowledge entries, and chapters remain as export/import-only archive
data so an old campaign can still move between machines, but no UI or mutation
endpoint exposes them. Private player notes and per-player safety preferences
were retired with their serializers; their legacy tables stay inert in existing
databases so authored safety text is not destroyed. Reactivating any of these
surfaces requires a new product decision.

## 1. Vision

Runehall is the single browser tab a Pathfinder 2e group keeps open all session:

- **Players** build and level a character, see their sheet, roll from it, move a token, and read the shared chronicle.
- **The GM** prepares maps and tokens, reveals the dungeon, runs initiative and monsters, writes session notes, and keeps the party's data in one place.
- **The table** runs locally first. Hosting is a deployment detail, not a prerequisite.

The target table size is one GM plus 4-10 players. That means the product should optimize for trust, low friction, and fast local operations rather than competitive anti-cheat or massive-scale infrastructure. The exact boundary between server-enforced rules and table-trusted bookkeeping is documented in [TRUST-MODEL.md](../TRUST-MODEL.md).

### Principles
1. **Local-first and portable.** SQLite + JSON compendium + uploaded files. No cloud account required.
2. **Real rules, honest gaps.** Show the actual PF2e math we can verify, and mark the places where the player/GM must decide.
3. **One source of truth.** Character sheet, token, campaign journal, and table log belong to the same campaign.
4. **Fast at the table.** Most actions should be one click or one drag. Searching a 6,000-feat archive should not stall the session.
5. **Readable by humans.** Exported character JSON and a documented data pipeline make the site repairable.

---

## 2. Delivery phases

### Phase 0 — Foundation (built)
- TypeScript React client, Fastify API, Socket.IO real-time channel.
- SQLite schema for users, sessions, campaigns, members, characters, scenes, tokens, messages, state, and journal entries.
- Local accounts, sessions, campaign invite codes, GM/player roles.
- PF2e data ingestion pipeline.

### Phase 1 — Character forge (built, with known gaps)
- Ancestry → heritage → background → class → abilities → skills → feats → spells → gear → details → review.
- Real compendium content and live derived statistics.
- Class choice groups (doctrines, bloodlines, rackets, schools, instincts, etc.) driven by Foundry choice tags.
- Autosave, export/import, at-the-table sheet, local and campaign rolls.
- Known gaps: complex/story prerequisites, all feat/item effects, companion advancement, and exact split-caster casting restrictions.
- Feat and equipment pickers now show conservative automation badges, and level-1 fighter/wizard/rogue golden fixtures pin the derived math.
- Leveling up creates a persistent checklist of required boosts, skills, feats, and spell ranks.
- Feat, spell, and equipment pickers default to a recommended common-only view and rank exact/prefix name matches first.

### Phase 2 — Shared table (built, with known gaps)
- Scene upload, grid sizing, pan/zoom/fit, token drag/snap, hidden/locked/owned tokens.
- Party roster rail with avatar hover cards (HP, AC, saves, perception, speed, class/spell DC, conditions) and click-to-select token.
- Fog of war brush, measurement, named pointer markers, presence.
- Server-authoritative dice with degrees of success, whispers, persistent chat.
- Initiative tracker and round/turn state, with combat start options to prompt the whole party, selected players, or auto-roll everyone.
- Known gaps: walls, lighting, vision, multi-token drag, templates, auras, token HP → sheet sync.

### Phase 3 — Campaign hub (built)
- My Campaigns dashboard for GM and players, with role, last played, and continuation.
- Shareable invite links and codes: signed-out users are prompted to authenticate, then choose or create a character and join.
- LAN-aware invite links for friends joining a locally hosted table.
- Party roster, character permissions, journal with visibility, settings, member management.
- Library and rules quick reference.
- Encounter builder with saved fights, bestiary counts, launch-to-table, waves, duplication, launch preview, party-size presets, and a GM-controlled Milestone/XP-budget toggle. Reinforcements join the existing initiative without resetting the round; the GM can advance the party without XP bookkeeping.
- Player-facing inventory and purse ledger with quantity, equipped, bulk, and value tracking; item stacks and coins can be transferred between campaign characters with revision-checked, two-sheet updates.
- Journal handouts with image attachments, shared/GM-only visibility, a player-facing gallery, one-click duplication, and a campaign asset picker for reusing existing images.
- GM-only asset library with usage labels, in-app deletion for unreferenced campaign images, and upload tracking per campaign.
- Grouped bestiary tokens with formation dragging, aggregate group HP, and one initiative roll per group.
- GM-only NPC statblock library with optional art and one-click token placement.
- Persistent bestiary palette with full statblock previews, search, templates, and drag-to-map group placement. Monster tokens expose the same statblock in their quick panel, plus GM-only strike, save, ability, and spell rolls using the table's dice pipeline.
- Rules/condition reference, with secret rolls and player roll requests in table chat. The separate GM screen was retired with the manual-first reset.
- Campaign import with ID remapping and player-account matching, Pathbuilder 2e character import with a best-effort unmatched report, and a dry-run-first unused-asset cleanup command for legacy files.
- Next: off-machine backup shipping and optional scale adapters.

### Phase 4 — Reliability and trust (in progress)
- [x] Per-campaign revisions, `campaign:revision` socket events, gap detection, and reconnect snapshot refresh.
- [x] Character autosave optimistic revisions with a conflict dialog.
- [x] Upload magic-byte validation and image dimension limits.
- [x] Readiness health check for SQLite and compendium.
- [x] Extracted, tested table socket/state layer (`useCampaignTable` + pure `tableEvents` reducers).
- [x] Forced-disconnect reconnect convergence test.

### Phase 5 — Table depth
- Walls/doors and dynamic light.
- Area templates (burst, emanation, cone, line, square) persist per scene, are shared across clients, and can be started directly from an area spell; affected tokens and round durations are tracked, and the GM resolve panel rolls damage and character saves and applies basic-save damage. Rotation handles and non-basic save effects remain manual.
- Token conditions with values and round durations, stored and displayed; **End turn** ticks Frightened and explicit round durations, while hour/day durations and Stunned timing remain manual. Linked character-sheet conditions share the same list.
- Auras, multi-select, and a proper token context menu. Multi-select, marquee selection, group drag, bulk HP/condition actions, bulk visibility/lock toggles, and bulk delete are built.
- Scene playlists with reorder controls, drag-and-drop reordering, previous/next navigation, activate-on-create, GM player-safe preview, and generated WebP thumbnails with lazy loading.
- Combat-log filters (built), with roll responses linked back to the request card. Group-check request creation was later retired with the GM screen.
- Initiative delay/ready states, manual readied-action triggers, automatic ready expiry, and Perception-based tie ordering are built.

### Phase 6 — Hosting and durability
- Docker image, Compose deployment, HTTPS reverse-proxy guide, security headers, CSP, origin checks, and auth/upload rate limits are built. The Node 26 Alpine image is built and health-checked in CI and was verified locally with a clean volume, uploads, backup, restore, and restart persistence.
- Configurable registration (open, invite-only, closed), first-user administrator bootstrap, invite codes, local password recovery, self-service password change, and an audit log with retention and CSV export are built.
- Backups support retention pruning, per-file SHA-256 manifests, verified off-machine shipping, documented cron/systemd/Task Scheduler automation, and an automated end-to-end restore drill.
- Playwright browser E2E covers first-user registration, admin audit controls, campaign creation, the character builder and sheet, lazy compendium routes, and a second player joining with the invite code; CI runs it in Chromium.
- The compendium manifest is pinned to the source commit.
- Remaining: confirm the automated restore drill on a clean CI runner, then optional Postgres/S3 adapters.
- Multi-device uploads and campaign import/export.
- Optional OAuth.

### Phase 7 — Desktop performance and polish (built)
- Route-level code splitting and an enforced entry JS/CSS gzip budget.
- Generated scene thumbnails plus lazy image loading across pickers, avatars, and attachment galleries.
- Focus-trapped dialogs and the in-table sheet overlay, focus restoration, a skip link, reduced-motion support, improved secondary-text contrast, status/alert toasts, and a browser audit that checks accessible names across the main pages and tabs.
- First-run campaign setup checklist.
- Desktop-first scope; mobile and tablet layouts are intentionally deferred.

---

## 3. Architecture

### Runtime shape
```
Browser (React 19 + Vite)
  │  fetch /api/*           │  Socket.IO /socket.io
  ▼                         ▼
Fastify 5 ──────────────── Socket.IO server
  │  auth/campaign/table routes, static files
  ▼
SQLite (node:sqlite)   data/compendium/*.json   data/uploads/*
```

- **Client:** React, React Router, Zustand for session/toast stores, custom CSS design system, Socket.IO client.
- **Server:** Fastify 5, `@fastify/cookie`, `@fastify/multipart`, `@fastify/static`.
- **Database:** `node:sqlite` `DatabaseSync`, WAL mode, foreign keys. No native addon build required.
- **Compendium:** JSON files loaded into memory at boot, indexed for search; no external API at runtime.
- **Realtime:** Socket.IO rooms per campaign; GM room for private rolls/messages.
- **Auth:** scrypt password hashes, random session token stored as SHA-256 hash, HTTP-only SameSite=Lax cookie.

### Why these choices
- **SQLite via node:sqlite:** zero-config local persistence and no Windows native build pain.
- **Single process:** the server serves API, websocket, uploads, and built client. Easy to run on a home PC or small VPS.
- **JSON compendium:** rules data is static and read-mostly. Keeping it out of SQLite makes regeneration and attribution simple.
- **Server-side dice:** a shared log and consistent PF2e degree calculations; also supports secret GM rolls.
- **Socket state + REST snapshots:** socket events for fast in-session updates, REST for initial load, scene management, uploads, and recovery.

### Realtime protocol (summary)
- `campaign:join` verifies membership, joins `campaign:<id>` and, for GMs, `gm:<id>`.
- `token:move/create/update/delete`, `fog:update`, `scene:activate/update`, `initiative:*`, `chat:send`, `dice:roll`, `pointer`.
- Server persists every meaningful action and broadcasts the authoritative result.
- On reconnect, the client re-joins the campaign; the table data comes from the REST snapshot.

### Permissions
| Action | Player | GM |
| --- | --- | --- |
| View campaign/party/sheet | yes (campaign member) | yes |
| Edit own character | yes | yes (any) |
| Create scenes / upload maps | no | yes |
| Move tokens | own, unlocked | all |
| Reveal/hide fog | no | yes |
| Roll initiative / change turn | no | yes |
| Secret rolls | whisper to GM | GM-only |
| Journal write | no | yes |
| Journal read | visible entries | all |
| Invite/member settings | no | yes |

---

## 4. Data model (SQLite)

- `users` — account, display name, scrypt hash.
- `sessions` — hashed token, expiry.
- `campaigns` — name, description, GM, invite code, timestamps.
- `campaign_members` — campaign/user/role/joined.
- `characters` — owner, optional campaign, name, full JSON draft, derived summary.
- `scenes` — map URL, dimensions, grid size/offset, fog enabled, revealed cells.
- `tokens` — scene, character/owner links, position, size, color, HP, AC, conditions, hidden/locked.
- `messages` — chat/roll/system, author, payload JSON, all/GM visibility.
- `campaign_state` — active scene, initiative JSON, round, turn index.
- `journal_entries` — title, content, visible, author.

The character draft is a versioned JSON document (`CharacterDraft.version = 1`). The derived sheet is recomputed from the draft + compendium context on the client and on save for token summaries. This keeps rules changes deployable without migrating every character row.

---

## 5. PF2e rules engine scope

### Automated now
- Ability boosts/flaws from ancestry, background, class key ability, free boosts, and level 5/10/15/20 milestones, including the partial-boost rule above +4, with same-source uniqueness and level-1 cap.
- Class key-ability options discovered from class/subclass choices (e.g., psychic subconscious minds, rogue rackets).
- Starting proficiencies from class data plus later proficiency upgrades encoded in class-feature `subfeatures`, `ActiveEffectLike` rules, and `MartialProficiency` rules.
- Class/subclass choice groups extracted from Foundry ChoiceSet tags, including doctrine/bloodline/racket/instinct/school/hybrid study/etc.
- Fixed subclass skill training (rogue rackets, druid orders, investigator methodologies, swashbuckler styles, gunslinger ways, sorcerer bloodlines, oracle mysteries, witch patrons, summoner eidolons, kineticist gates, exemplar epithets).
- Cleric doctrine proficiency/feature progression (cloistered cleric, warpriest, battle creed), including favored-weapon rank upgrades.
- HP, AC (armor, Dex cap, shield raised, proficiency, Strength-based armor penalty waiver), saves, perception, class DC, spell DC/attack with class-specific spellcasting attributes.
- Skill training from background/class/deity, background skill and Lore choices (including rare/legacy backgrounds whose choices exist only in prose), Intelligence-based extra skills, skill increases (including training untrained skills), lore, armor check penalty.
- Attack/damage from equipped weapons, finesse/thief handling, thrown/ranged/propulsive, fist, deity favored weapons, gunslinger firearms, alchemist bombs, weapon specialization, and weapon proficiency categories.
- Equipment price/bulk/wealth and standard starting wealth.
- Full-caster, bounded-caster (magus/summoner/necromancer/psychic), animist, wizard-curriculum, cleric-divine-font, and champion focus spellcasting; spell slot tables by level and rank; spontaneous repertoire limits for bards, oracles, sorcerers, and summoners; prepared-spell and prepared-cantrip tracking, slot-limit validation, and multiclass dedication slots.
- End-of-turn persistent damage and round-based affliction timers, plus start-of-turn fast healing, regeneration, and dying recovery for linked characters and unlinked tokens, posted as **Combat automation** chat.
- Background granted feats and feat choices, class features by level, selected class options, automatic class-feature skill rank upgrades, and ancestry features/non-land speeds.
- Feat prerequisite checks for ability scores, proficiency ranks, prerequisite feats, class features/options, heritage, deity, spellcasting, senses, and age; story/campaign prerequisites are surfaced as manual checks.
- Validation checklist for missing/invalid choices.

### Deliberately manual / future
- Story/campaign prerequisites and unusual feat prerequisites that depend on unmodeled fiction, access, or affiliations.
- Automatic conditional bonuses and item rune effects.
- Unusual split-caster and archetype interactions outside the modeled prepared/apparition and dedication slots; heal-or-harm casting restrictions are not enforced.
- Focus-spell maximums from every feat and focus spell selection restricted by class.
- Animal companions, eidolons, familiars, constructs, and summon stat blocks. Bestiary-linked companion statblocks prefill HP, AC, attacks, and abilities; advancement and companion-specific rules remain manual.
- Alchemical formula books and daily consumable preparation.
- Automatic language/sense grants from every feat, and paired background skill/Lore/feat choices that must be selected together.
- Spells with unusual action costs and fixed-rank heightening; the common Heal/Harm/Force Barrage variants are automated.
- Condition application, hour/day condition durations, Stunned timing, arbitrary turn prose, non-round affliction intervals, and clearing persistent damage on a long rest. The modeled numeric turn effects (persistent damage, round-based afflictions, dying recovery, fast healing, regeneration, Frightened, and explicit round durations) are automated on **End turn**, and a dying character with Hero Points gets a start-of-turn choice prompt.
- Movement, action economy, forced movement, and token-to-token collision.

These gaps are surfaced in the interface rather than hidden so the table knows what to verify.

### Combat adjudication boundary

Conditions are **manual tracking with automatic math**. The sheet applies the
numeric effects of tracked conditions and the dying/wounded/doomed track, but
the table decides when a condition is applied or removed, how long it lasts,
and how ambiguous interactions resolve. **End turn** additionally resolves the
modeled numeric turn effects (persistent damage, round-based afflictions, dying
recovery, fast healing, and regeneration) and posts the rolls to chat. The app is
the shared ledger and calculator, not an encounter solver; movement, action
economy, and arbitrary turn prose remain table decisions.

---

## 6. Testing and quality bar

- Unit tests for the dice parser/degree logic, core cleric math, spell slot tables, armor/favored-weapon rules, and compendium integrity/source values.
- `npm run simulate` generates valid characters across random seeds, and `npm run simulate:exhaustive` covers every class/level, ancestry, heritage, background, subclass option, and valid deity pairing, plus a full feat-prerequisite sweep. Both report crashes, non-finite math, and validation errors.
- TypeScript strict mode across client/server/shared.
- Manual browser verification of:
  - register/login, campaign create/join, player access and read-only sheet;
  - builder completion with real data and autosave;
  - sheet HP/condition persistence and rolls into chat;
  - map upload, scene activation, token creation/movement, fog reveal, initiative;
  - chat, dice, journal, settings, library.
- Production build (`npm run build`) and single-process server verification.

- `npm run check` enforces TypeScript strict mode, ESLint (with `react-hooks`), Prettier formatting, unit tests, the production build, and the bundle budget.
- Playwright covers the GM/player browser flows (registration, admin controls, campaign creation, builder/sheet, compendium routes, and player-safe access).

Future: an import/export round-trip test.

---

## 7. Hosting later

1. Build the client, run the Fastify server behind a TLS reverse proxy (Caddy/Nginx).
2. Set `COOKIE_SECURE=1`, back up `data/runehall.db` and `data/uploads`.
3. Optionally move to Postgres + object storage if the group grows beyond a single machine.
4. Add invite-only registration or OAuth if exposed publicly.
5. Never expose the dev Vite server; use the production server.

The site binds to `0.0.0.0` by default so players on the same LAN can join at `http://<host-ip>:3001` (or 5173 in dev). Windows Firewall may prompt on first run.
