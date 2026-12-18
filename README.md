# Runehall

An all-in-one, manual-first **Pathfinder Second Edition** table. Runehall combines the two tools a group usually keeps side by side: an Owlbear-style shared battle map and a Pathbuilder-style character builder/sheet. The public instance runs at [runehallvtt.com](https://runehallvtt.com) on Oracle Cloud Infrastructure; see [docs/HOME-SERVER.md](docs/HOME-SERVER.md) for the hosting runbook and [docs/PRIVACY.md](docs/PRIVACY.md) for data handling.

> Independent, unofficial tool compatible with Pathfinder Second Edition. Not affiliated with or endorsed by Paizo Inc.

> **Current status:** see [docs/STATUS.md](docs/STATUS.md). **Active plan:** [docs/SPRINT-PLAN.md](docs/SPRINT-PLAN.md). **Privacy:** [docs/PRIVACY.md](docs/PRIVACY.md). Documentation index: [docs/README.md](docs/README.md).

---

## What Runehall is now

The app is deliberately **manual-first**. It keeps the math, content, and bookkeeping, and leaves combat decisions to the table. The boundary between server-enforced rules and table-trusted bookkeeping is documented in [docs/TRUST-MODEL.md](docs/TRUST-MODEL.md).

Four campaign sections:

- **Table** — the shared map and everything used during a session.
- **Party** - every hero in the campaign, GM level grants, and the session log.
- **Journal** - shared notes, handouts, and quests.
- **Settings** — campaign setup, invites, members, and danger-zone controls.

### Table

- Scene maps with grid calibration, pan/zoom, token drag, snap, and a live movement-distance readout while dragging.
- Built-in maps plus custom uploads. The library has 37 grid-aligned colour and line-art maps from Dyson Logos, Free Fantasy Maps, and mbround18, with terrain and Pathfinder adventure-theme filters; see `public/maps/ATTRIBUTION.md`.
- Fog of war, distance measuring, named pointer markers, and player presence.
- GM-controlled advanced map layers: a campaign master switch and per-scene overrides for walls/doors, props, token lighting/vision, and collision. Custom maps start simple; built-in tactical maps can start with layers on. Wall, door, and prop authoring is live behind those switches.
- A shared freehand drawing layer with a compact sidebar, six colors, three brush widths, eraser support, and GM controls to erase or clear any player's annotations.
- Tokens for party characters, monsters, and custom markers. Players can upload art for their own token; the GM can upload art for any token.
- Bestiary creatures get CC BY 3.0 archetype icons from Game-icons.net when no custom art is uploaded; see `public/tokens/creature/ATTRIBUTION.md`.
- A compact token panel for HP, AC, conditions, visibility, locks, and sheet access. Creature HP/AC is GM-only; linked party characters keep their shared stats.
- Condition fields autocomplete from the PF2e condition database.
- **Manual initiative order**: a top-of-table bar shows the round, order, and current combatant. The GM rolls, adds combatants, ends the round, reorders the active combatant, clears from a compact dropdown under the round marker, and can undo the last turn/round advance. **End turn** resolves the outgoing combatant's end-of-turn effects and the incoming combatant's start-of-turn effects; movement and action economy stay manual.
- **One-step GM undo** for token move/delete, scene switch, drawing/area clear, level grant, treasure award, party long rest, and accepted roll-card effects. It is session-local, confirms character revisions and token timestamps before restoring, and is recorded in the audit log.
- **Offline guard**: table changes pause behind an offline banner, buffered socket writes are dropped instead of replayed, and reconnect refetches the authoritative snapshot. Campaign and builder load failures offer **Try again**, and a player with no character gets a create-character CTA.
- **Keyboard map and screen-reader summary:** the map viewport supports arrow-key token movement (GM or owner, with collision/occupancy checks), Shift+arrow panning, `+`/`-` zoom, `0` fit, Enter/Space token selection, and announced moves in a polite live region. A visually hidden **Map summary** lists scene dimensions, turn state, selection, and visible tokens with HP/AC/conditions/position, filtering hidden tokens in player/preview views.
- **High contrast, 200% zoom, and tiled maps:** a persistent **High contrast** toggle (auto follows the OS preference) is available in app, public, and player headers. Short/narrow viewports keep table toolbars and dialogs reachable at 640x360, maps render as 1024px tiles with viewport culling/overscan, and large maps avoid mounting tiles off screen.
- **Installable PWA shell:** a web app manifest with 192/512/maskable icons and a production service worker precache the static app shell, offline page, manifest/icons, and hashed entry assets; runtime caching covers same-origin assets only. API, auth, uploads, Socket.IO, and soundtrack audio are never cached, and offline table edits remain blocked.
- **End turn** automation for linked characters and unlinked monster tokens: persistent damage at end of turn, round-based affliction timers for characters, and fast healing, regeneration, and dying recovery at start of turn. Rolls post as a **Combat automation** chat card; hidden-token results stay in GM-only chat.
- Shared dice roller and persistent chat. Secret GM rolls and roll requests remain available.
- **Optional roll targeting and GM apply:** the sheet's **Target** control attaches an active-scene token to attack, damage, and healing rolls, with **Roll untargeted** always available as the default. Roll cards show the target when present. The GM can open **Apply…** on a roll card to preview and confirm damage, healing, or a condition with editable fields and target selection (including for untargeted rolls), then undo the applied effect. Nothing is applied automatically; hit/miss and any prose effects stay manual, and the token panel's manual controls remain the alternative.
- Compact Pathbuilder-inspired dark/orange interface: slim top bar, dense panels, and orange action accents.
- A **Pathbuilder-style character sheet** that opens as a compact right-side sidebar beside the table from **My sheet**, a party avatar, or a linked token. Opening it resizes the table so the map stays fully visible beside the sidebar instead of underneath it. The sidebar condenses stats, saves, and skills into a slim left column beside the tabbed Weapons / Defense / Gear / Spells / Feats / Actions / Details / Status panel, and includes a clearly labelled **Close sheet** button to return to the map, chat, dice tray, and favorites. The standalone sheet and builder keep the full three-column layout with the build summary and level-by-level character plan, and **Edit build** continues to open full screen.
- The plan rail shows the character's build through its current level and can expand to the full 1-20 plan, including feats, skill increases, ability boosts, and class features.
- Click a skill, attack, spell, feat, or item **name** to open its compendium page. Click the **dice icon** to roll it into table chat.
- Spellcasting tracks ordinary slots, divine font, focus points, prepared cantrips, and daily preparations by hand. **Cast** spends the selected slot and posts the spell to table chat. If the spell has an area, the sheet closes and the map switches to placement mode with the spell's burst/cone/line/emanation/square size and colour; placing it lists affected tokens in chat and the active-area panel, and round-based durations expire as initiative advances. A long rest restores slots and focus, then prompts prepared casters to choose today's spells. The GM can also long rest the whole party from the **Party** tab. The Status tab's **Refocus** button runs the 10-minute exploration activity out of combat: it restores 1 Focus Point (or the whole pool with Refocus feats, and reduces an oracle's Cursebound), tracks Focus Points spent since the last Refocus for feats such as Crimson Oath Devotion and Conflux Wellspring, and is disabled during an active encounter.
- **Close sheet** or **Minimize** dismisses the side panel and returns to the full map, chat, dice tray, and favorites without losing table state. Rolls from the sheet post to the same chat as the manual dice tray.
- The bestiary palette for searching and inspecting full statblocks, then dragging monsters onto the map. Monster tokens keep the same statblock, traits, attacks, and abilities in their quick panel.
- **Universal VTT import:** in **Scenes -> New scene**, upload a `.dd2vtt`, `.uvtt`, or `.df2vtt` file to preview the embedded map. Uploads start simple with just the map image and calibrated grid; checkboxes let the GM opt into walls/object blockers, doors (with open/closed state), scene lights, file ambient light, walls/lighting layers with dynamic line-of-sight, and wall movement collision. The preview updates as options change. Imported lights glow on the table and player maps and contribute to player vision and concealment while the lighting layer is enabled; Scene Edit can clear them.
- A shared soundtrack player with GM uploads and a bundled music library.
- Global compendium search (`Ctrl+K`) for feats, spells, items, creatures, ancestries, backgrounds, deities, domains, conditions, and actions.
- The **Library** browses the full compendium by category: ancestries, heritages, backgrounds, classes, class features, feats, spells, items, creatures, deities, domains, conditions, and actions.

### Party, advancement, and sessions

- **Advancement is manual.** The GM grants one level to the whole party or to one character from the Party tab. Linked-token HP/AC sync automatically, and the player finishes the new choices in the builder.
- **Session log.** The GM starts a session when the table sits down and ends it with a title and recap. Starting a session restores each character to 1 Hero Point. Past sessions keep their date, duration, and summary, and can be downloaded as a Markdown campaign recap.
- **Next session.** The Party tab shows a next-session card where the GM sets the date, duration, and note; members RSVP yes/maybe/no, see the table's responses, and download a `.ics` calendar file. The player shell shows the same card in its Sheet tab.
- **Local safety panel.** A **Safety** dialog in the campaign header and player shell stores a pause reminder and private note only in this browser's local storage; nothing is sent to the server, broadcast, exported, or shown to the table.
- **Planning stays open.** The builder still supports levels 1-20, and the sheet's character plan expands to all 20 levels so players can see the full build path.

### Character builder and sheet

- Level 1–20 builder with live PF2e math.
- Ancestry, heritage, background, class (including deity and subclass choices), abilities, skills, feats, spells, gear, details, and review.
- A 32-portrait built-in library across nine ancestries and martial, arcane, divine, and skill roles, plus upload-and-crop with 512 × 512 square exports for character sheets and table tokens; see `public/portraits/ATTRIBUTION.md`.
- Core sources by default, with an **Expanded sources** toggle.
- Feat prerequisite checks with manual table verification, GM note-backed prerequisite overrides, curated always-on effects for common feats and items, and a shared builder/sheet legality ledger.
- Weapon, armor, and shield runes; bulk; wealth; inventory.
- **Gear browser** in the sheet: search the item database, buy with coins, or **Grant** an item without paying, then equip or invest. A player's grant posts a private notice to the GM in chat. Players can also edit their carried coins from the sheet; changes post a private notice to the GM in chat.
- Prepared spells and cantrips, spontaneous, focus, innate, and ritual spell tracking.
- Printable character sheet.
- **Companion workspace:** on the Details tab, add/edit/remove animal companions, familiars, eidolons, and summons with manual level/HP/AC, notes, free-text commands, an optional bestiary statblock with chat roll buttons, and a **Place token** link to the active map scene.
- **Interop & portability:** export Runehall JSON, Pathbuilder 2e JSON, or Foundry VTT PF2e actor JSON from the sheet Details tab; the builder Review chapter also offers Pathbuilder and Foundry downloads. Pathbuilder export is the inverse mapping of the importer and can be imported back through Runehall or Pathbuilder. The **Move campaign** wizard on **My Campaigns** and the sheet Details tab lets an owner move a hero to another campaign they belong to after destination ruleset validation; linked character and companion tokens stay on the old maps as unowned, unlinked tokens.
- Pathbuilder 2e JSON import.
- The **Status** tab has out-of-combat Refocus, server-rolled Treat Wounds, Battle Medicine, and Stabilize with self/campaign targets, plus Temp HP, persistent damage, fast healing, and regeneration controls. Unlinked GM tokens expose the same turn-effect controls in their quick panel.
- Sheet rolls post to chat. An optional active-scene **Target** selector attaches a token to attack, damage, and healing rolls while untargeted rolls stay the default. Conditions are tracked as labels and still feed the character math; condition application, hour/day durations, and stage effects stay manual, while Frightened and explicit round durations tick on **End turn**. The GM can explicitly apply damage/heal/condition from a roll card after a live preview and can undo it; nothing applies automatically. Persistent damage, round-based affliction onset/interval/maximum duration, dying recovery, fast healing, and regeneration resolve on **End turn** in initiative, and a dying character with a Hero Point gets a Heroic Recovery reminder rather than an automatic spend.

### Campaign

- Local accounts with scrypt-hashed passwords and HTTP-only session cookies.
- Optional account recovery email stored privately in Account Settings for future password recovery (email resets are not available yet); see the `reset-password` host command for immediate recovery.
- Invite links and codes, join requests, and GM/player roles.
- One SQLite database on the host machine; no cloud account required.
- Campaign journal, handouts, and quests.
- Local backup, restore, and diagnostic commands.

### What is deliberately not automated

- Condition application, hour/day durations, arbitrary start/end-of-turn prose effects, non-round affliction intervals, and affliction stage effects stay manual. Frightened and explicit round durations tick on **End turn**. The numeric turn effects listed above resolve on **End turn**.
- No speed or movement enforcement, action economy, or forced movement. Tokens move where the GM or owner drags them.
- No automatic damage application from chat rolls. The GM may choose to preview and confirm damage, healing, or a condition from a roll card (with one-step undo), or ignore the card and apply effects manually from the token panel. Hit/miss, targeting for untargeted cards, and any prose condition inference stay manual table decisions.
- No automatic leveling. The GM advances the party when the story says so.
- The compendium carries prose rather than structured rule elements. Runehall applies curated always-on feat and item effects, base gear/runes, and common conditions; other feat and item effects are labelled **Manual**, **Partly automated**, or **No structured automation known** in the builder and compendium so the table knows what to track.
- The campaign navigation is intentionally limited to **Table**, **Party**, **Journal**, and **Settings**.

---

## Build from source

### Requirements

- **Node.js 26+** (Runehall uses the built-in `node:sqlite` module; no native database dependency).
- npm 11+ (bundled with Node 26).
- Git.
- Windows, macOS, or Linux.
- Optional: Docker Desktop / Docker Engine with Compose.

### 1. Install

```bash
git clone https://github.com/jaymoh2010-max/runehall.git runehall
cd runehall
npm ci
```

### 2. Develop

```bash
npm run dev
```

Open **http://localhost:5173**. The API and Socket.IO server run on port 3001; Vite proxies `/api`, `/uploads`, and `/socket.io`.

### 3. Build for production

```bash
npm run build
# First run only: set BOOTSTRAP_TOKEN in .env before creating the administrator.
npm start
```

Open **http://localhost:3001**. Production refuses to create the first account
until `BOOTSTRAP_TOKEN` is set; enter that token on the registration page.

### 4. Docker

```bash
docker build -t runehall .
docker run -d --name runehall --restart unless-stopped \
  -p 127.0.0.1:3001:3001 \
  -e REGISTRATION_MODE=invite \
  -e BOOTSTRAP_TOKEN=replace-with-a-long-random-value \
  -v runehall-data:/app/data \
  -v runehall-backups:/app/backups \
  runehall
```

Or use Compose:

```bash
docker compose up -d --build
```

Set `COOKIE_SECURE=1` behind HTTPS and remove `BOOTSTRAP_TOKEN` after creating the administrator. See [docs/DEPLOY.md](docs/DEPLOY.md) for the full hosting checklist.

### 5. Verify

```bash
npm run check        # types, lint, format, unit tests, build, bundle budget
npm run smoke        # GM/player API + socket smoke test
npx playwright install --with-deps chromium
npm run e2e          # browser flows
npm run verify:data  # compendium and SQLite integrity
```

Set `E2E_PORT=<port>` when running browser suites from two worktrees at the same time; each port uses its own `test-results/e2e-data-<port>` directory.

---

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite client + Fastify server with live reload |
| `npm run dev:client` | Vite only (port 5173) |
| `npm run dev:server` | Fastify only (port 3001) |
| `npm run build` | Build the production client into `dist/client` |
| `npm start` | Run the server and serve the built client |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run format:check` | Verify Prettier formatting |
| `npm test` | Vitest unit tests |
| `npm run check` | Typecheck, lint, formatting, unit tests, build, and bundle budget |
| `npm run smoke` | Two-user GM/player API + socket smoke test |
| `npm run e2e` | Playwright browser flows (including the Axe accessibility audit) |
| `npm run benchmark` | Visible-tile and screen-reader-summary microbenchmarks |
| `npm run ingest` | Rebuild the compendium from the Foundry PF2e data clone |
| `npm run verify:data` | Validate compendium counts, required fields, and SQLite integrity |
| `npm run simulate` | Generate characters across classes, levels, options, and feat choices |
| `npm run simulate:exhaustive` | Run the exhaustive class/ancestry/heritage/background/deity/subclass builder matrix |
| `npm run simulate:feats` | Test every accessible feat against every class and verify it reaches the derived sheet |
| `npm run simulate:campaign` | Run two isolated 1-20 campaign simulations through the API and sockets |
| `npm run simulate:parties` | Advance seven class-combination campaigns from level 1 to 20, including a Free Archetype + ABP campaign |
| `npm run backup` | Snapshot SQLite + uploaded assets into `backups/` |
| `npm run restore -- --from <dir> --yes` | Restore a backup (server must be stopped) |
| `npm run release:gate` | Run the release gate from a clean `master` checkout |
| `npm run gitlab:configure` | Apply the recommended GitLab branch/merge/tag settings (requires `GITLAB_TOKEN`) |
| `npm run staging:restore -- --yes` | Reset the local staging copy from the newest production backup |
| `npm run deploy -- --tag <tag> --yes` | Back up, tag the previous image, deploy a release tag, and health-check |
| `npm run reset-password -- --username <name>` | Issue a temporary password |
| `npm run cleanup-assets` | Scan for unused uploaded files |
| `npm run cleanup-assets -- --prune-assets` | Also include asset-library-only files in the cleanup scan |

`GET /api/health` is a minimal unauthenticated liveness check. Authenticated administrators have the full operational report at `GET /api/admin/health` (schema version, upload writability, disk space, WAL size, sockets, uptime, and backup age); a deployment probe can use the same endpoint with `x-health-token` when `HEALTH_DETAIL_TOKEN` is configured. `data/runehall.lock` (beside a custom `DATABASE_PATH`) prevents a second server on the same database.

Environment variables: `PORT`, `HOST`, `COOKIE_SECURE`, `NODE_ENV`, `ENABLE_CSP`, `ENFORCE_ORIGIN`, `TRUST_PROXY_HOPS`, `TRUST_PROXY_ADDRESSES`, `REGISTRATION_MODE` (`open`, `invite`, or `closed`), `BOOTSTRAP_TOKEN`, `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_MS`, `PASSWORD_RATE_LIMIT_MAX`, `PASSWORD_RATE_LIMIT_WINDOW_MS`, `UPLOAD_RATE_LIMIT_MAX`, `UPLOAD_RATE_LIMIT_WINDOW_MS`, `UPLOAD_CAMPAIGN_QUOTA_MB`, `UPLOAD_USER_QUOTA_MB`, `UPLOAD_MIN_FREE_MB`, `IMPORT_RATE_LIMIT_MAX`, `IMPORT_RATE_LIMIT_WINDOW_MS`, `CAMPAIGN_IMPORT_MAX_MB`, `TRUSTED_ORIGINS`, `DATA_DIR`, `DATABASE_PATH`, `COMPENDIUM_DIR`, `BACKUP_DIR`, `BACKUP_SHIP_DIR`, `INSTANCE_LOCK`, `MIGRATION_BACKUP`, `MIGRATION_BACKUP_DIR`, `MIGRATION_BACKUP_KEEP`, `MIGRATION_ROLLBACK`, `MIGRATION_ALLOW_NEWER_SCHEMA`, `HEALTH_MIN_FREE_MB`, `HEALTH_DETAIL_TOKEN`, `DEPLOY_HEALTH_TOKEN`, `LOG_LEVEL`.

---

## Project layout

```
src/
  shared/            Types, PF2e rules math, dice, conditions, encounters
  client/            React 19 interface
    components/table/  Map, toolbar, chat, manual initiative, sheet drawer
    pages/             Campaign, builder, sheet, library, dashboard
  server/            Fastify API, SQLite, auth, compendium, Socket.IO
    routes/          Auth, campaigns, characters, table/scenes, compendium, uploads
scripts/             PF2e data ingestion, smoke tests, backups
data/
  compendium/        Generated local rules compendium (JSON)
  uploads/           Uploaded maps, portraits, and token art
  runehall.db        SQLite database (created on first run)
media/
  audio-library/     Bundled soundtrack library served directly with cache headers
tests/               Unit, smoke, integration, and browser tests
docs/                Deployment, backup, data, and product notes
```

See [docs/README.md](docs/README.md) for the documentation index, [docs/STATUS.md](docs/STATUS.md) for the current feature matrix, [docs/SPRINT-PLAN.md](docs/SPRINT-PLAN.md) for the active plan, [docs/DEPLOY.md](docs/DEPLOY.md), [docs/BACKUP.md](docs/BACKUP.md), and [docs/DATA.md](docs/DATA.md) for operations and data details, and [docs/RULES-AUDIT.md](docs/RULES-AUDIT.md) for the current PF2e rules and compendium review.

---

## Current scope and limitations

- **Combat decisions are manual.** Runehall does not enforce movement, action economy, or forced movement. Use the initiative order as a reference and track those at the table. **End turn** resolves only the numeric turn effects described above.
- **HP is shared, not automated.** Editing HP on a linked token updates the character sheet, and sheet HP updates the token. No damage is applied from chat automatically.
- **Advancement is manual.** Runehall does not track XP, award encounter XP, or run an XP ledger. The GM grants levels directly. Campaign dates and downtime calendars are not part of the current UI; use the session log and table notes for that bookkeeping.
- **Conditions stay visible and affect math.** Frightened, off-guard, and similar conditions adjust the character's derived numbers. Condition application, hour/day durations, and unusual interactions are manual; Frightened and explicit round durations tick on **End turn**.
- **Local accounts, not OAuth.** Fine for a private group; use HTTPS before exposing the site outside a trusted network.
- **Search is keyword-based.** The compendium search covers every supported entry type, but there is no natural-language rules assistant.
- **Some source entries have no rules text.** The library shows their statistics and an explicit fallback rather than inventing text.
- **The host is one process and one SQLite file.** The public instance keeps up to 14 daily local backups and syncs a copy to private OCI Object Storage; see [docs/HOME-SERVER.md](docs/HOME-SERVER.md). Back up `data/` regularly on self-hosted copies; use the included backup commands.
- **No Paizo art is shipped.** Uploaded maps and portraits remain the responsibility of the person uploading them.
- **No AI and no telemetry.** Runehall does not use generative AI or third-party analytics. See [docs/PRIVACY.md](docs/PRIVACY.md).

---

## Licensing and attribution

- Runehall's source code is MIT-licensed.
- The generated compendium is built from multiple sources and preserves each entry's source/license metadata. The Foundry VTT PF2e system's **code** is Apache-2.0; its Pathfinder content is used by Foundry under a separate Paizo agreement. The compendium is **not blanket-licensed as Apache-2.0**. It includes Open Game License 1.0a and ORC-licensed material. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [docs/LICENSING-REVIEW.md](docs/LICENSING-REVIEW.md).
- Pathfinder Second Edition rules content is published under the **ORC License**. Pathfinder and all related marks are trademarks of Paizo Inc.
- Fonts: **Cinzel** and **Source Sans 3**, licensed under the SIL Open Font License.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
