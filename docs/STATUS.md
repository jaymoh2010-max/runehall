# Runehall status

**Snapshot:** 17 December 2026; Sprints 0-8, the Rules-page explainer, the second release-audit follow-ups, the gameplay/compendium audit, and remaining release hardening are merged; Sprints 9-16 (Rules correctness I, Builder legality & spell state, UVTT import, Assistive combat, Session continuity & safety, Companion workspace, Interop & portability, Accessibility/PWA/performance) and the release-readiness review fixes were promoted to `master` and deployed to <https://runehallvtt.com> on 17 December 2026 (production runs reviewed `master` `240ca93`; schema 72). The legacy home instance `runehall.cavillis.com` is untouched and is not part of the public deploy path.
**Production:** <https://runehallvtt.com> on an Oracle Cloud Infrastructure Always Free compute instance in `us-ashburn-1` (Docker Compose + Caddy, private OCI Object Storage off-machine backups). Public production deploys reviewed `master` commits only after explicit approval and the GitLab protected-branch merge-request flow.
**Purpose:** one current source of truth for what is live, partial, retired, or planned. If another document disagrees with this page, this page wins until it is updated.

Historical plans, audits, and readiness reviews are indexed in [docs/README.md](README.md). They are useful evidence, not current specifications.

## How to read this

- **Live** — reachable and usable end-to-end in the current client.
- **Partial** — backend, data model, or renderer exists, but the normal user has no complete entry point, or the UI is misleading.
- **Retired / archive-only** — removed from the live UI. Some data still round-trips through campaign export/import or remains inert in old databases.
- **Planned** — approved product scope. The sprint plan is in [SPRINT-PLAN.md](SPRINT-PLAN.md).

## Sprint H (socket server split) delivered (19 December 2026)

- **Split:** the connection handlers in `src/server/socket.ts` moved into four modules in `src/server/socket/`: `tokenHandlers.ts` (movement, mounting, creation, thralls and summons, edits, damage, deletion), `sceneHandlers.ts` (fog, scenes, spell area templates, walls, props, drawings), `chatHandlers.ts` (soundtrack, chat, dice, rerolls, roll application, roll requests), and `initiativeHandlers.ts` (rolling, combat and turns, Delay/Ready, undo, order edits). `socket.ts` went from about 4.9k to 2.9k lines and keeps authentication, presence, campaign join/leave/undo, pointers, and the shared helpers.
- **Explicit dependencies:** each module exports a `register…Handlers(context)` function that receives `{ io, app, socket, on }` (`socket/context.ts`) and imports the helpers it uses by name. Handlers still register through the same rate-limited, session-checked `on` wrapper.
- **Unchanged:** each moved handler body is identical to the original once whitespace is ignored, and handlers register in their original order.

- **Split:** the Inventory, Spells, Feats & Features, Notes & Bio, and Status tabs of `CharacterSheetView.tsx` are now components in `sheet/tabs/`. `CharacterSheetView.tsx` went from about 8.1k to 6.0k lines.
- **Typed props:** each tab receives exactly the component values it uses (10 to 55 props). The set came from an AST scan of each tab's JSX, and the types came from the compiler's own inference, so behavior and types are unchanged. 41 imports the parent no longer needed were removed.
- **Unchanged:** the tabs hold no hooks, so they mount and unmount on tab switch exactly as before. The visual baselines, including all four captured sheet tabs, match pixel for pixel.
- The Play tab and the sheet header remain in the parent; they share more state with the rest of the sheet.

## Sprint F (visual baselines and cascade layers) delivered (19 December 2026)

- **Visual baselines:** `npm run visual` compares 14 Playwright screenshots against per-platform baselines: public pages, dashboard, four sheet tabs, builder, library, GM table, a modal, phone sheet, and high contrast. It uses fixed seed data, masks dates, and pins random invite codes. It is a separate config, not part of `npm run e2e`.
- **Cascade layers:** `styles.layers.css` declares `@layer tokens, app, overrides`. Tokens moved to `styles.tokens.css` in the lowest layer, and every existing stylesheet sits in `app` in its original order. Lazily loaded stylesheets join `app` through wrappers in `styles/layers/`, and `overrides` is reserved for targeted fixes.
- **Verified unchanged:** all 14 screenshots matched the pre-layer baselines pixel for pixel (`VISUAL_MAX_DIFF_PIXELS=0`). The app already needs browsers newer than `@layer` support because it uses `:has()`, container queries, and `color-mix()`.

## Sprint D (design tokens) delivered (19 December 2026)

- **Type scale:** 639 of 642 rem font sizes now use a 23-step `--fs-NN` scale. Each moved by at most 0.03rem (about half a pixel); distinct font-size values dropped from 87 to 48, and most of the remainder are responsive `clamp()` headings and deliberate `px` sizes.
- **Stacking:** every z-index of 20 or above (30 declarations) uses a named layer token (`--z-sticky` through `--z-skip-link`) with its exact previous value. Local values below 20 stay literal.
- **Accent:** `--gold*` is renamed `--accent*` everywhere (250 references, including the high-contrast overrides); the color was always orange. Fixed the undo bar label, which used an undefined `--gold-1`.
- **Docs:** `docs/DESIGN-TOKENS.md` describes the tokens and the stacking table.
- **Deferred, then done in Sprint F:** CSS `@layer` adoption waited for visual regression baselines.

## Sprint E (concurrency and performance) delivered (19 December 2026)

- **Initiative revision guard:** the GM's initiative broadcast and table snapshot carry a content-hash `version` (`shared/staleEdits.ts`, no migration). `initiative:update` echoes it as `baseVersion`; a mismatch is refused with a toast and the current order is re-sent, so a stale GM view can't undo a player's Delay or a turn advance. Clients that send no version are still accepted.
- **Token edit guard:** `token:update` HP and condition patches carry the values they were based on (`expected`). If the token changed in between (damage applied elsewhere, another GM tab), the edit is refused and the editor gets the current token back. Position, name, and other fields stay last-write-wins. The GM client tracks optimistic edits in a ref so quick repeated edits send matching expectations.
- **Database:** `db.prepare` reuses compiled statements through a bounded LRU cache (400 entries). `transaction()` is now reentrant: nested calls use savepoints, and the four hand-written `BEGIN/COMMIT` blocks use it.
- **Scene/fog queries:** `loadCampaignSceneStates` loads all scenes and tokens in two queries with one map-layer lookup. `broadcastInitiative` loads them once and shares them across every player's hidden-token filter instead of reloading per player; parsed fog, walls, and lights are memoized per loaded scene row. GM-only scenes skip the vision pass.
- **Splitting:** `CharacterSheetView.tsx` module-level constants, helpers, and leaf components moved to `sheet/sheetParts.tsx` (with the Sprint C `sheetSpells.ts`, the file is about 8.1k lines, down from 8.4k). Splitting the component body into per-tab components remains a follow-up.
- **Coverage:** unit tests for the version hash, stale-field checks, nested transactions, and statement reuse; smoke checks that a stale HP edit and a stale initiative edit (after a player's Delay) are refused while a current edit applies.

## Sprint C (phone sheet v2) delivered (19 December 2026)

- **HP:** the phone play sheet has an amount field with **Damage**, **Heal**, and **Temp** buttons. They use the same `applyHpEditToDraft` rules as the full sheet, so temporary HP absorbs first and dying/wounded update. Temporary HP shows under the HP total.
- **Conditions:** add any compendium condition, raise or lower valued ones (lowering to 0 removes them), and remove any condition. Changes go through `applyConditionChanges`, so drained still adjusts HP.
- **Spells:** the phone lists the same spell rows as the full sheet, with focus-point and per-rank slot pips, a resource picker when there is more than one way to cast, **Cast**, spell attack, and damage/healing roll buttons. Casting spends the resource, starts sustained tracking, and posts the cast to chat. Area placement, summons, and thralls stay on the full sheet.
- **Saves:** every phone edit uses the revision-checked `PUT /api/characters/:id`. Saves run one at a time (controls disable while saving); a 409 adopts the server copy and asks the player to retry instead of overwriting. Play-state edits no longer refetch the character context.
- **Refactor:** spell-row listing and cast-option helpers moved from `CharacterSheetView.tsx` to `sheet/sheetSpells.ts`, shared by both sheets.
- **Coverage:** unit tests for the phone condition, slot, and signature helpers and the shared spell helpers; an E2E (`tests/e2e/phone-sheet.spec.ts`) covers damage, heal, temp HP, conditions, and casting a prepared spell from a 390px phone.

## Sprint B part 2 (Delay/Ready, hazards) delivered (19 December 2026)

- **Delay:** the active combatant's owner or the GM can **Delay**. End-of-turn effects resolve as the turn passes; a **Return** button on the delayed chip puts the creature right after the current one with that creature's initiative, and the resumed turn skips start- and end-of-turn automation that already ran. If the order comes around before it returns, the creature simply takes that turn (PF2e: a full-round delay forfeits the delayed turn).
- **Ready:** a **Ready** marker on the active combatant shows a "Readied" badge and clears when that creature's next turn starts. The GM adjudicates the trigger; nothing is enforced.
- **Hazards in encounters:** the encounter builder searches compendium hazards (migration 77 `encounter_hazards`). Simple hazards use the PF2e simple-hazard XP table and are not placed on launch; complex hazards use creature XP, launch as hidden tokens, and roll initiative with Stealth.
- **Fixes:** the summoner's Evolution Feat picker no longer wipes imported Pathbuilder bonus feats in `feats.extras`; `summon:create` now creates the summon even when the client sends no ack.
- **Coverage:** unit tests for Delay/Return/turn-start flags, hazard XP, and evolution-feat placement; smoke covers Ready, Delay, off-turn refusal, Return order and initiative, Ready clearing, hazard combatants, and the simple-hazard launch refusal.

## Sprint A (table feel) and Sprint B part 1 (combat correctness) delivered (18 December 2026)

- **Dice:** rolls use a crypto RNG; `d%` and whitespace-tolerant formulas parse; fortune/misfortune are labelled. The dice reveal is non-modal and each user picks **All / Quick / Only mine / Off**, with Nat 20/1 badges and a `+N more` counter. Roll cards show per-die chips (dropped dice, natural 20/1).
- **Secret checks:** players can tick **Secret check** in the dice tray. The GM gets the full roll with a "secret check" badge; the roller and the player table snapshot get a concealed card without dice, total, DC, or degree.
- **Hero Point reroll:** d20 checks rolled from a character sheet offer **Reroll (Hero Point)** to the roller and the GM. The server spends the point, posts a linked reroll, and refuses a second reroll or a reroll of a reroll.
- **Attack follow-ups:** sheet and phone-shell weapon attacks carry damage and critical damage; the card offers the matching button for the degree (both when there is no DC) and keeps the attack's targets, character, and privacy. Nothing is applied automatically.
- **GM tools:** Recall Knowledge DCs and skills on GM monster panels; elite/weak adjustment per bestiary combatant in the encounter builder (recomputes level, HP, AC, Perception; launched tokens keep the tag so statblock rolls are adjusted); private **GM notes** on tokens (migration 76 `token_gm_notes`, stripped from every player payload, GM-only edits); right-click token menu (details, sheet, pin, ping, add to initiative, GM hide/reveal, confirmed delete).
- **Table hardening:** Ctrl/Cmd+Z undo and confirmed Delete-key token removal; pointer and fog socket payloads are validated, with hidden-scene pings kept in the GM room; foes win initiative ties; phone-shell rolls carry sheet metadata.
- **Coverage:** unit tests for secret-roll concealment, Hero Point eligibility, attack follow-ups, Recall Knowledge, template name tags, and token-note redaction; smoke covers secret checks (live and snapshot), Hero Point spend and limits, elite/weak combatants, and GM token-note privacy; the browser suite covers the right-click menu and confirmed delete.

## Out-of-combat Refocus delivered (18 December 2026)

- **Refocus action:** the sheet Status tab now exposes **Refocus**, a 10-minute exploration activity that requires a focus pool, restores 1 Focus Point up to the pool maximum, and is disabled and server-refused during an active encounter. The route is `POST /api/characters/:id/refocus`, audited as `character.refocus`, increments the character revision, syncs linked tokens/summary, and posts a table chat summary.
- **Rules details:** Refocus refill feats (Domain Focus, Meditative Focus, Bloodline Focus, and the other "Whenever you Refocus, completely refill your focus pool" feats) refill the whole pool; Bonded Focus notes its bonded-item condition; Crimson Oath Devotion and Conflux Wellspring restore 2 or 3 after spending 2 or 3 since the last Refocus (`focusSpentSinceRefocus` is tracked through casting, manual pips, reset, and long rest); Grave Spells can destroy a thrall for 2 points; and an oracle's Cursebound value drops by 1 (even at full focus).
- **Coverage:** `tests/refocus.test.ts` covers the PF2e action, feat variants, Cursebound, thrall option, and spending tracker; smoke verifies the API, combat refusal, and 1-point restoration; the isolated browser test clicks Refocus in the sheet Status tab. No schema migration is needed.

## Sprint 1 delivered (accepted and merged)

- Migration 66 adds campaign master/default map-layer settings and per-scene overrides. Migration 67 backfills explicit overrides for pre-66 scenes that used walls, props, lighting, collision, or non-default ambient light/vision, so upgrading does not silently disable them. Migration 68 expands the bundled soundtrack library to ten moods (including intense, ambush, peaceful travel, town, and dark caverns) and adds 41 open-licensed tracks while preserving existing library rows.
- Campaign Settings has a master “Enable advanced map layers” switch and defaults for walls/doors, props, token lighting/vision, and collision.
- Scene Edit inherits campaign defaults or overrides them per scene. Custom uploads and blank scenes start simple; built-in tactical maps can start with layers on.
- The LOS token leak is fixed: fog-hidden tokens are no longer rendered to players, and token filtering uses the effective lighting layer.
- Scene Edit hides/disables dead controls when the master switch or the relevant layer is off.
- `tests/mapLayers.test.ts` covers normalization, inheritance, overrides, and master-off. The smoke test covers persistence/player snapshots. The browser suite has a regression test for the LOS leak.

## Sprint 2 delivered (accepted and merged)

- **Sheet → Status → Recovery** exposes server-rolled Treat Wounds, Battle Medicine, and Stabilize with a self/campaign target selector, Medicine DC ladder, result notes, and a chat summary. The existing `/api/characters/:id/recovery` route and immunity rules are reused.
- **Sheet → Status → Turn effects** exposes Temp HP, persistent damage (formula/type/DC/notes), fast healing, and regeneration, including active toggles and notes.
- **Unlinked token panel → Turn effects** exposes the same fast healing, regeneration, and persistent damage controls; linked-character tokens point back to the sheet.
- The sheet reloads after self-recovery and posts the result to table chat. Target recovery updates the target through the existing server broadcast.
- Coverage: unit suite, full browser suite, and a dedicated browser test that sets temp HP/fast healing/persistent damage and runs a real Treat Wounds action.
- **Accepted:** Sprint 2 is merged to `dev`.

## Sprint 3 delivered (accepted and merged)

- **One-step GM undo** is a floating action bar in the campaign view. It is session-local, GM-only, and needs no schema change.
- Covered actions: token move, token delete (including its initiative entry when combat has not advanced), scene switch, drawing erase/clear, area remove/clear, level grant, gold/item award, and party long rest.
- Multi-token drags coalesce into one undo step. Character restores verify revisions first, so a later sheet edit cannot be silently overwritten.
- Undo is audited as `campaign.undo`. The slot is replaced by the next tracked action and cleared on scene delete, combat start, or turn advance.
- **Offline behavior:** the table shows a blocking offline banner, the map/tool controls stop accepting writes, and buffered socket writes are dropped instead of replayed. Reconnect refetches the authoritative snapshot.
- **Player recovery:** a player with no character in a campaign sees a create-character CTA; campaign and builder load failures now offer **Try again**.
- Coverage: unit test for the undo slot; smoke coverage for token delete/move, scene switch, drawing clear, area clear, level grant, gold award, party long rest, and player denial; browser tests for the undo bar, player CTA, and campaign retry.
- **Accepted:** one-step undo is merged to `dev`; a short undo stack is deferred unless playtesting asks for it.

## Sprint 4 delivered (accepted and merged)

- **Single-instance lock:** `data/runehall.lock` refuses a second server on the same database; stale locks from dead processes are replaced. Restore checks the same lock before touching data.
- **Health checks:** the detailed health endpoint reports schema version, upload writability, free/total disk, WAL size, connected sockets, pid/uptime, last backup age, and a degraded flag (later moved from public `/api/health` to admin/token-authenticated `/api/admin/health`; see Remaining hardening).
- **Migration safety:** upgrades crossing migration 58 refuse to run without a verified pre-migration snapshot, and the snapshot path is logged for the operator.
- **Asset cleanup:** `cleanup-assets --prune-assets` can include asset-library-only files in the unused set; the default still keeps them.
- **Reconnect:** campaign details and journal refetch when the socket reconnects; the table already refetches its snapshot.
- **Release gate:** GitLab CI covers check/smoke/restore-drill/E2E, and `npm run release:gate` refuses a dirty or non-`master` tree, then runs the release checks.
- **Safe native default:** `.env.example` now binds native installs to `127.0.0.1`; Docker keeps `0.0.0.0` inside the container and publishes loopback by default.
- **Accepted policy:** 14 local daily backups, at least one verified off-machine copy weekly, and a restore drill before every production promotion.

## Sprint 5 delivered (accepted and merged)

- **Account-first invites:** the campaign invite modal now shows a scannable QR code, distinguishes the campaign invite from a hall registration invite, and lets an administrator mint a single-use hall invite link for one new player. That link pre-fills the registration code and returns the player to the campaign after signup.
- **Registration context:** the join page and auth page tell a new player when the hall is invite-only or closed, and the landing/demo calls to action follow the live registration policy instead of always promising an account.
- **Password recovery contact:** signup and Account Settings accept an optional email for future password recovery. The address is private to the account's settings, can be removed, and is not used to send email yet. A host can issue a temporary password with `npm run reset-password -- --username <name>`.
- **Live approval:** a pending Pathbuilder import updates in place when the GM approves or declines it. The player socket joins an authenticated per-user room, so approval works before campaign membership exists. Withdrawals notify the same user's other tabs.
- **First-run checklist:** a GM sees invite, first character, first mapped scene, and first handout/session note steps on the Party, Journal, and Settings views. Direct joins and scene/journal changes update the checklist live. New campaigns now open on the Party tab after creation.
- **Demo campaign:** `POST /api/campaigns/demo` imports a `The Sunken Vault (demo)` campaign from a bundled fixture: four level-4 pregens, the Gloomwater Cavern map, seven tokens at full HP, a visible handout, and a `Cavern Ambush` encounter (cavern troll plus two giant bats). The route is account-only, idempotent per GM, and audit logged.
- **Public showcase:** `/demo` is a read-only screenshot showcase with no live data or guest access. The landing page links to it and to the self-host repository.
- **Decision:** the demo is a public static showcase plus an account-gated playable import. Campaign invites never grant guest access.
- Coverage: `tests/firstRun.test.ts`, `tests/demoCampaign.test.ts`, a browser demo test, a live-approval browser test in the isolated suite, and the QR check in the invite dialog test.
- **Accepted:** merged to `dev` and pushed to both remotes.

## Sprint 6 delivered (accepted and merged)

- **Show the math:** the sheet has a **Show the math** dialog for HP, AC, Perception, saves, every skill, attacks, class DC, spell DC, focus DC, and innate DC. Each total is built from labelled parts (base, ability, proficiency, item/ABP, shield, conditions, armor penalty, potency) and uses the same rules engine as the rolls.
- **Remember rail:** the sheet sidebar lists manual and partly automated feats, equipped/invested items, focus/innate/ritual spells, and curated manual notes. Each reminder links to the compendium entry.
- **Honest automation badge:** feats whose prose is not recognized now read **“No structured automation known”** instead of claiming they are automated. The new `unknown` level is counted separately.
- **Automation coverage:** `/automation` summarizes automated, partly automated, manual, and unknown feats and equipment. Feat and equipment entries carry an automation card with the reason and a per-entry report link.
- **Operations in the app:** Hall controls show a Server health card with version, Node, schema, compendium counts, upload writability, free disk, WAL, sockets, uptime, and the latest local backup; it reads `/api/admin/health`.
- **Privacy and licensing:** `/privacy` explains local data storage, cookies, retention, uploads, security, no-AI/no-telemetry, and licensing. `LICENSES.md` is the code/data/art license map; `THIRD_PARTY_NOTICES.md` links to it.
- **Decision:** math detail lives in a dedicated sheet dialog; the Remember rail lives in the sheet sidebar; automation coverage gets a dedicated page linked from Rules and entry pages.
- Coverage: `tests/remember.test.ts`, golden-sheet math assertions, the automation-label test, smoke coverage for `/api/health` version and `/api/compendium/automation-coverage`, and browser coverage for the math dialog, Hall health card, automation page, and privacy page.
- **Accepted:** merged to `dev` and pushed to both remotes.

## Sprint 7 delivered (accepted and merged)

- **Dedicated player shell:** `/play` and `/play/:id` are a phone/tablet-first layout outside the desktop app shell. Players pick a campaign or switch campaigns in the header.
- **Four v1 tabs:** **Map**, **Sheet**, **Chat**, and **Handouts**.
- **Map:** a player-only `SceneCanvas` with owned-token drag, selection, pan, wheel zoom, and two-finger pinch zoom. Remote pointers stay live. There are no GM authoring controls.
- **Sheet:** a read-only play sheet with HP, AC, speed, Perception, saves, conditions, trained skills, attacks, and spell/class DC. Skills, saves, attacks, and damage roll from large touch targets and post to Chat. Editing still happens on the full desktop sheet.
- **Chat:** the existing table chat and dice tray, with 44px inputs and buttons.
- **Handouts:** visible journal notes and handouts with live create/update/delete updates.
- **Bottom sheet:** selecting a token opens a touch-sized sheet with HP, AC, size, conditions, and a shortcut to the character's sheet.
- **Touch and layout:** 390px and 768px browser coverage, 44px tab targets, safe-area padding, and pinch-zoom pointer handling in `SceneCanvas`.
- **Decision:** v1 tabs are Map/Sheet/Chat/Handouts; the shell sheet is read-only with roll actions, and all authoring stays desktop-only.
- Coverage: a browser test drives a 390×844 phone, checks the token bottom sheet, the read-only sheet, Chat, Handouts, a synthetic two-pointer pinch, and a 768×1024 tablet layout; the accessibility sweep now includes the player shell, automation page, and privacy page.
- **Accepted:** merged to `dev` and pushed to both remotes.

## Sprint 8 delivered (accepted and merged)

- **Wall and door authoring:** GM map toolbar with wall/door stamp, hidden-wall toggle, and clear-all. Drag to draw; click a door to open/close; shift-click a door or click a wall to hide/reveal; right-click to delete. All wall writes persist through `scene:walls` and respect the walls layer.
- **Prop authoring:** built-in prop palette (14 props across furniture, nature, dungeon, and camp). Place with a click, drag to move, rotate in 45° steps, grow/shrink, lock, hide/show, move between ground and overhead, and delete. Props persist through `scene:props` and respect the props layer.
- **Token light and vision:** the GM token panel now exposes vision radius, light radius, light color, and vision mode, with values applied to player LOS/lighting. Controls are disabled with a clear note when the lighting layer is off.
- **Player-safe preview:** a **Preview as player** mode hides hidden tokens, GM-only props and walls, secret chat, and GM authoring controls. A banner makes the mode obvious and exits back to the GM view.
- **Bulk token actions:** multi-select two or more tokens to set current HP, apply damage, add or clear conditions, hide/reveal, lock/unlock, or delete in one panel.
- **Layer gating:** wall, prop, lighting, and collision authoring stays behind the Sprint 1 campaign master switch and per-scene overrides. Stored data remains inert when a layer is off.
- **Decision:** v1 includes the built-in prop palette; uploaded prop art and a larger asset library are deferred.
- Coverage: a browser test enables the layers, places/rotates/hides a prop, previews as a player, draws and clears walls and doors, sets token vision, and applies bulk HP to two selected tokens.
- **Accepted:** merged to `dev` and pushed to both remotes.

## Public Oracle hosting and backups (17 December 2026)

- **Public site:** <https://runehallvtt.com> runs on an Oracle Cloud Infrastructure `VM.Standard.E2.1.Micro` (Always Free) in `us-ashburn-1` on Ubuntu 24.04. Docker Compose runs the app on loopback `127.0.0.1:3001`; Caddy terminates Let's Encrypt HTTPS for the apex and permanently redirects `www.runehallvtt.com` to the apex.
- **Fresh public database:** The public instance started with a fresh schema-68 database and one administrator; the 17 December 2026 promotion applied additive migrations 69-72 (schema 72) after keeping a verified pre-migration snapshot. Registration is `invite`, the bootstrap token was removed, and secure cookies, CSP, `TRUST_PROXY_HOPS=1`, and trusted origins are configured. The legacy home instance `runehall.cavillis.com` is untouched.
- **Backups:** A daily 03:15 UTC cron runs `npm run backup -- --keep 14` into the host checkout's `backups/` directory. A daily 03:30 UTC cron runs `/home/ubuntu/runehall-offsite-sync.sh`, which refuses to run without a valid local backup manifest and `rclone copy`s archives to the private OCI Object Storage bucket `runehall-backups` so local retention does not delete off-machine history.
- **Off-machine auth:** The rclone `oracle-runehall` remote uses OCI instance-principal auth (`oracleobjectstorage`, `us-ashburn-1`) through dynamic group `runehall-backup-dg` and policy `runehall-backup-policy`; no static S3 customer keys are stored. Both cron jobs log to `/home/ubuntu/runehall-backup.log`.
- **Site and legal copy:** The public site and [PRIVACY.md](PRIVACY.md) name Oracle Cloud Infrastructure US East (Ashburn) and the backup practice; the app serves `/licenses` and `/third-party-notices`, keeps traffic on `runehallvtt.com`, and does not use clickable GitHub/GitLab links or self-hosting calls to action. Counsel review remains a P0 legal follow-up.
- **Operations docs and limits:** [HOME-SERVER.md](HOME-SERVER.md), [DEPLOY.md](DEPLOY.md), and [SPRINT-PLAN.md](SPRINT-PLAN.md) are synced to the Oracle host. The public deploy is a manual reviewed-`master` pull/build/health-check flow; no external uptime monitor or automated CI deploy is configured, and `/api/admin/health` reports local backup age but not off-machine sync age.

## Sprint 11 delivered (17 December 2026)

- **Universal VTT parser:** `src/shared/uvtt.ts` imports `.dd2vtt`, `.uvtt`, and `.df2vtt` JSON files with `resolution` grid calibration (`map_origin`, `map_size`, `pixels_per_grid`), embedded base64/data-URL map images (PNG, JPEG, WebP, GIF, or AVIF, up to 15 MB), `line_of_sight` and `objects_line_of_sight` polylines as walls, `portals` as doors with their open/closed state, `lights` as scene lights (range, intensity, ARGB/RGB color, shadows), and `environment` ambient/baked-lighting metadata. Malformed geometry is skipped with counts/warnings; walls cap at 500 segments and lights at 200.
- **Import preview and creation:** Scene Manager accepts a UVTT file alongside image uploads, extracts and previews the embedded map with SVG wall, door, and light overlays, shows square/grid/wall/door/light/ambient stats and warnings, and pre-fills the scene name, grid, dimensions, and offsets. Uploads start simple: only the map image and UVTT grid are used by default. The preview exposes per-feature checkboxes for **Use UVTT grid**, **Import walls**, **Import doors**, **Import map lights**, **Use map ambient light**, **Enable walls and lighting layers**, and **Walls block movement**; enabling a geometry/light feature turns on the layers checkbox, turning off every feature returns layers/collision to off, and collision is off by default. Checking a feature updates the SVG overlay immediately, and the scene is created with only the selected features plus the extracted image and thumbnail.
- **Scene lights:** additive migration 69 adds `scenes.lights` (JSON array, default `'[]'`). Lights persist through create, patch/clear, duplicate, campaign export/import, and player snapshots. They render as tinted point lights on the table and player maps, contribute to server-side player visibility and cover/concealment checks, and respect the scene's lighting layer. Scene Edit shows the imported light count and can clear map lights.
- **Compatibility:** existing scenes, built-in maps, custom uploads, and archives default to no map lights; no existing fields change. Map-layer gates still apply, so turning off the lighting layer keeps stored lights inert.
- **Coverage:** 7 new UVTT/scene-light unit tests (1,170 total in 123 files), including per-option import data and a simple all-off scene, plus lighting and player-vision assertions for explicit dim radii and scene lights. Smoke covers schema 69 and UVTT scene metadata persistence/player snapshot/duplicate/clear. The isolated browser test uploads a sample `.dd2vtt`, checks the simple default, toggles grid/walls/doors/lights/ambient/layers/collision options and preview overlays, creates a simple scene, enables the features to create a calibrated scene with canvas walls, and clears imported lights in Scene Edit (86 E2E tests). `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` pass.
- **Status:** Implemented on `dev`, pending explicit promotion to `master`.

## Sprint 15 delivered (17 December 2026)

- **Character exports:** authenticated `GET /api/characters/:id/export/runehall|pathbuilder|foundry` downloads render from the saved server draft and campaign-aware context. The sheet Details tab exposes Runehall JSON, Pathbuilder JSON, and Foundry JSON buttons; the builder Review chapter also exposes Pathbuilder and Foundry downloads after saving. Pathbuilder export is the inverse mapping for identity, level, boosts, class choices, background/heritage/feat-grant choices, feat slots, skills/lore, curriculum/equipment/runes, currency, details, and spontaneous/prepared/font/multiclass/innate/focus spell state; it re-imports through `/api/characters/import/pathbuilder`. Foundry export emits a PF2e actor document with derived math, skill/save ranks, inventory/currency, embedded ancestry/heritage/background/class/feat/spell/equipment items, and a `flags.runehall` provenance envelope.
- **Move-campaign wizard:** owners can move a hero from **My Campaigns** or the sheet Details tab through a two-step wizard (choose destination, review and confirm). `POST /api/characters/:id/move-campaign` requires ownership, destination membership, and the current `expectedRevision`; stale revisions return 409, and the destination ruleset is enforced through the shared content validator before saving. Moving recomputes the summary under the destination campaign context, clears source-campaign links on character and companion tokens (the tokens stay on old maps unowned and unlinked), clears matching pending starts/initiative ownership, broadcasts source `character:removed`/token/summary updates and target `character:created`/summary updates plus a user-room `character:moved`, and audits `character.move_campaign`.
- **Compatibility:** no schema migration was needed (schema remains 71). Pathbuilder import also accepts the `"Equipped"` tag exported for generic gear; existing Pathbuilder files and archives are unaffected.
- **Audit follow-up:** Runehall-to-Runehall Pathbuilder round-trips preserve weapon equipment/investment state and Free Archetype slots. Foundry export includes native spellcasting entries, embedded spell links, and prepared slot references. Moving a hero closes their sheet on the old table and refreshes the Recovery roster on the standalone sheet. My Campaigns accepts the full generated invite URL, and the signed-in privacy header fits narrow phone viewports.
- **Coverage:** 6 new unit tests in `tests/interop.test.ts` (1,180 total in 126 files) cover Pathbuilder export round-trips (identity/boosts/feats/skills/gear/runes, spontaneous, prepared, and Cleric font spell state) and the Foundry actor structure/math/items. Smoke covers export permissions and Pathbuilder round-trip through the API plus move-campaign success, destination ruleset refusal, stale revision/ownership denials, linked-token unlink broadcasts, and audit logging. Isolated browser tests cover the sheet downloads and the dashboard move wizard success/failure paths (90 E2E tests). `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` pass.
- **Status:** Implemented on `dev`, pending explicit promotion to `master`; Sprint 16 remains.

## Sprint 16 delivered (17 December 2026)

- **Keyboard map:** the map viewport is a focusable `region` described by hidden keyboard help. Tab moves to token buttons, Enter/Space selects, and arrow keys move the selected token one grid square when the viewer may move it (GM, or owner-owned visible tokens, never locked, hidden, or fog-hidden). Grouped and mounted followers move together; map edges, props, walls, closed doors, and occupied squares block player movement, report the same blocked-move message as dragging, and are announced in a map live region. The GM may move onto occupied squares to stack tokens. Shift plus an arrow always pans; `+`/`-` zoom and `0` fits the map. Escape clears the selection and active map tools.
- **Screen-reader summary:** a visually hidden `Map summary` section lists the scene name, dimensions/grid, turn state, current selection, and every visible token with HP, AC (GM), conditions, group, and position. A polite live region announces scene/token-count, selection, and turn changes. Hidden tokens and hidden picks are filtered in player and preview views. The same summary is rendered on the GM table and player shell map.
- **High contrast:** a **High contrast** toggle is available in the app header, every public header, and the player shell. The preference is stored only in browser `localStorage` (`runehall:display:v1`); `auto` follows `prefers-contrast: more`, while an explicit high/normal choice persists across reloads in that browser. High-contrast tokens, focus rings, dialogs, cards, links, map tokens, and forced-colors styling are provided.
- **200% zoom and compact reflow:** at narrow or short effective viewports the campaign header and table chrome compact, the toolbar becomes one horizontally scrollable row (so GM tools remain reachable instead of collapsing the map), the party rail/grid accounts for collapsed state, and dialogs cap to the viewport. Browser coverage at 640x360 checks no horizontal page overflow on campaigns, table, character sheet, and account pages, map visibility, GM controls, and dialog bounds.
- **PWA cache and offline shell:** production registers `/sw.js`; the service worker precaches the shell document, offline page, manifest, icons, and the root index's hashed JS/CSS assets, then caches same-origin `/assets/`, `/icons/`, `/rune.svg`, and manifest requests at runtime. It never caches or handles `/api/`, `/uploads/`, `/socket.io`, or `/audio-library/`. `index.html` links the manifest and touch icon; `sw.js`, `manifest.webmanifest`, `offline.html`, and the app shell are served `no-cache`, hashed assets `immutable`.
- **Tiled map rendering:** maps split into deterministic 1024px scene-pixel tiles with a 160px screen overscan; only tiles intersecting the transformed viewport mount while panning/zooming. Built-in and uploaded map filters are preserved, and a viewport `ResizeObserver` refreshes the visible tile set.
- **Player fog opacity:** unseen fog cells are drawn fully opaque for players in both manual reveal and dynamic LOS, so map detail cannot ghost through. GM fog stays dimmed for authoring, and revealed/explored cells keep their existing visibility.
- **Map token labels:** persistent name labels under map avatars are omitted to reduce crowding; names remain available in the hover/focus card, token details, and accessible labels.
- **GM token stacking:** the GM can drop or keyboard-move tokens onto occupied squares (for example, a spider swarm onto a hero token), with a drop-target highlight and no blocking prompt. Player movement still requires a valid mount to share a square.
- **Compatibility and boundaries:** no new migration was added by this sprint (schema was 71 at delivery; the later optional recovery-email change adds migration 72); high-contrast storage, offline shell cache, and map keyboard controls are browser/client-only presentation aids and do not change table permissions, socket state, or the manual-first rules boundary.
- **Coverage:** 8 new unit tests in `tests/a11y.test.ts` (1,190 in 127 files) cover tile geometry/visibility, screen-reader summaries (including hidden-token filtering), and display preference storage/system behavior. `tests/e2e/zz-platform-axe.spec.ts` runs Axe WCAG A/AA checks on landing, rules, privacy, dashboard, campaign table, Add a token dialog, high-contrast table, and player shell. `tests/e2e/zz-platform.spec.ts` covers keyboard map/screen-reader summary/tiled large map, high-contrast persistence/system preference, 640x360 reflow and dialog bounds, phone-width overflow checks at 390/320 for public headers, Journal, campaign header, and Account, and PWA manifest/cache/offline behavior (immediate precached shell and warmed lazy route). Smoke adds manifest, no-cache service worker/offline/index, and immutable asset checks; `npm run benchmark` covers visible-tile queries and summary generation. `npm run check`, `npm run smoke`, `npm run simulate:campaign` (20 passed, 0 failed), `npm run benchmark`, and `npm run e2e` (96 E2E tests) pass.
- **Status:** Implemented on `dev`, pending explicit promotion to `master`; Sprint 17 optional host UX/security is deferred.

## Release-readiness review (17 December 2026)

- **Server safety:** companion IDs are normalized to unique values per character and rejected when another character in the campaign already owns the same ID; companion placement is owner-scoped, rejects a payload that mixes a character and companion, and prevents duplicate companion tokens on one scene (including for the GM). Deleting, unassigning, or moving a character unlinks its companion tokens. Roll-card effects applied to multiple targets commit in one transaction. Multi-component damage now applies weakness once before the resistance cap, scene lights respect their `shadows` flag during vision, and ICS folding counts UTF-8 octets.
- **Client/PWA:** the compact table header keeps the Target button; player-shell keyboard selection/movement works for unselected tokens; companion workspace resets stale placement state, gates edits, and reloads search results; service-worker navigation guards stop non-shell pages from overwriting the cached app shell; Escape clears active map tools; previews filter fog-hidden tokens from the screen-reader summary; the Rules explainer hotkey list matches the table bindings.
- **Deploy docs:** `docs/HOME-SERVER.md` and `docs/DEPLOY.md` now order backup before checkout, verify clean/SHA state, wait for health, load `.env` for detailed health, and keep restore drills on isolated copies instead of live data. Recovery-email behavior is documented with the additive migration 72.
- **Coverage:** 7 new unit tests (1,197 total in 128 files) for preview visibility, recovery-email validation, duplicate companion IDs, multi-component defenses, UTF-8 ICS folding, and light shadows; smoke adds recovery-email privacy/validation/removal and companion ownership/collision checks; E2E adds PWA stale-shell, compact Target button, and player-shell keyboard movement regressions. `npm run check`, `npm run smoke`, `npm run simulate:campaign` (20 passed), `npm run benchmark`, and `npm run e2e` (96 passed) pass.
- **Status:** Promoted to `master` and deployed to <https://runehallvtt.com> on 17 December 2026 (`240ca93`); schema upgraded from 68 to 72 with the pre-migration snapshot retained, `runehall:previous` kept for rollback, and a post-deploy backup shipped off-machine.

## Sprint 14 delivered (17 December 2026)

- **Companion workspace:** the sheet Details tab now edits companions (add, edit, remove) with name, kind (animal companion/familiar/eidolon/summon), level, HP current/max, AC, notes, and free-text commands/reminders. Advancement stays manual; nothing enforces action economy or companion commands.
- **Statblock and rolls:** a companion can link an optional bestiary statblock (searched from the bestiary); the card fetches missing statblocks, lists saves/Perception, strikes, damage formulas, and abilities, and rolls attack/damage/save/Perception checks into chat with the existing roll targeting/secret-roll behavior.
- **Linked tokens:** migration 71 adds nullable `tokens.companion_id`. **Place token** creates an active-scene companion token with the companion's name/HP/AC/bestiary link (GM or owning player, one per companion per scene); later sheet saves sync linked token name/HP/AC/statblock, and token serialization carries `companionId`.
- **Token portability:** Duplicating a scene preserves companion links. Campaign archives remap companion IDs alongside their tokens on import. Removing a companion from the sheet leaves its placed tokens on the maps, unlinked and unowned.
- **Data compatibility:** companion `commands` is additive in the draft normalizer (legacy companions default to empty); existing tokens and archives default to no companion link.
- **Coverage:** 1 new companion normalization unit test (1,174 total in 125 files); smoke covers schema 71; the isolated browser test adds a companion with Air Scamp statblock, rolls an attack, places a linked token, and advances manually to verify sheet and token sync (88 E2E tests). `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` pass.
- **Status:** Implemented on `dev`, pending explicit promotion to `master`; Sprint 16 remains.

## Sprint 13 delivered (17 December 2026)

- **Next-session scheduling:** additive migration 70 adds `campaign_schedule` (`next_session_at`, `duration_minutes` 15-720 default 180, `note`, `updated_at`, `updated_by`) and `campaign_schedule_rsvps`. The GM can schedule, edit, or clear the next session from the Party tab; the shared card shows the local date/time, expected duration, note, and calendar download. The schedule is included in campaign details, table snapshots, exports/imports, and live `schedule:updated` broadcasts.
- **RSVP:** every campaign member can answer **Yes**, **Maybe**, or **No** (click again to clear); the card lists responses by display name for all members. Players cannot edit the schedule (server 403); RSVP writes are member-scoped.
- **Calendar and recap export:** `GET /api/campaigns/:id/schedule.ics` returns a UTC `VCALENDAR`/`VEVENT` with escaped summary/description, duration, and stable UID; the card downloads `next-session.ics`. `GET /api/campaigns/:id/recap` returns a Markdown campaign recap with next-session details and the chronological session log; the Session log downloads `<campaign>-recap.md`.
- **Coverage:** 3 new unit tests for schedule normalization, ICS escaping/UTC fields, and recap Markdown (1,173 total in 124 files); smoke covers schedule permissions, RSVP persistence, ICS, recap, and clear; the isolated browser test covers GM scheduling, player RSVP/live update, ICS/recap downloads, local safety persistence across reload, and the player-shell session card (87 E2E tests). `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` pass.
- **Status:** Implemented on `dev`, pending explicit promotion to `master`; Sprint 16 remains.

## Sprint 12 delivered (17 December 2026)

- **Optional roll targeting:** the sheet's top bar has a **Target** control that opens an active-scene token picker with an explicit **Roll untargeted** choice. Untargeted rolls remain the default and keep working exactly as before. When a target is chosen, the sheet attaches it to attack, damage, and healing rolls (including weapon attacks/damage/2H/critical/extra damage, spell attacks/damage/healing, item healing, and class-action rolls) and shows it on the roll card. Target selection is remembered across inline sheet openings for the table session and clears when the token leaves the scene. The server resolves target ids to token names and hides tokens the roller cannot see.
- **Roll metadata:** stored roll results may carry optional `targets`, `rollKind`, and `damage` metadata (damage type, critical, nonlethal, area, material, magical, precision, splash) used only to prefill the GM apply dialog. No hit/miss or damage outcome is inferred from the roll.
- **GM-confirmed apply:** roll cards show an **Apply…** action to the GM only. The dialog supports damage, heal, or condition; editable amount/type/material/defense flags or condition/value/round duration; multi-target selection (preselected from the card or chosen for an untargeted roll); and a live server preview of HP, temp HP, conditions, and notes before **Confirm apply**. Condition names come from the GM's explicit input, never from prose parsing.
- **Server rules and safety:** `roll:apply` is GM-only, verifies the roll-card message and campaign tokens, rejects duplicate linked-character targets, reuses the existing HP, damage-defense, regeneration, condition, and linked-token-sync helpers, writes a `campaign.roll_apply` audit entry, and never mutates on preview. Applying is explicit; players cannot preview or apply.
- **Undo:** accepted roll-card effects create a `table-effect` one-step undo snapshot covering unlinked tokens and linked characters. Undo refuses if a token or character changed after the apply (HP, conditions, turn effects, `updated_at`, or character revision), and restores tracked token/character state with live updates.
- **Manual-first boundary:** untargeted rolls remain available; the token panel's manual damage/condition controls are unchanged; monster-panel and dice-tray rolls stay untargeted and can be applied from their card by choosing targets in the dialog or kept manual. No automatic hit/miss, automatic application, action economy, movement, or condition-duration enforcement was added.
- **Coverage:** 5 new unit tests cover effect sanitization/descriptions and unlinked token planning (1,163 total in 122 files). Smoke covers target resolution (including hidden-token filtering), untargeted rolls, player denial, preview non-mutation, damage/heal/condition apply, undo, and the token-change undo guard. The serial browser suite covers an untargeted roll, target picker → targeted roll, preview/cancel, confirm apply, undo, and the untargeted apply path (85 tests). `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` pass.
- **Status:** Implemented on `dev`, pending explicit promotion to `master`; Sprint 13 remains the next candidate.

## Sprint 10 delivered (17 December 2026)

- **GM prerequisite overrides:** `CharacterDraft.featPrerequisiteOverrides` stores GM-approved feat prerequisites keyed by feat ID with an optional note (normalized on load/save, additive legacy default `{}`). In campaign characters only the GM may add, change, or remove overrides; the server returns 403 for a player override edit, still permits a player save that preserves an existing override, and writes a `character.prerequisite_override` audit entry. Standalone owners retain the same authoring gate as level-ups.
- **Override scope:** Prerequisite overrides waive unmet and table-verification (`unknown`) feat prerequisites but never bypass class or archetype access restrictions. A waived feat becomes a visible warning rather than a blocking error, and `computeCharacter` exposes `prerequisiteOverrides` for the UI ledger.
- **Builder UI:** The feat picker includes unmet-prerequisite feats for GMs with a "GM override" tag, note input, and "Take with GM override" action. Selected/granted feats with unmet, unverified, or stored override prerequisites show an inline editor to allow, update, or remove the note-backed override; removing a feat clears its override for GMs and leaves stale entries harmless for players.
- **Builder/sheet ledger:** Builder Review lists active GM overrides alongside blocking and warning checks (`review-ledger`). The sheet sidebar shows the shared `LegalityLedger` with blocking issues, table warnings, and active/stored overrides (`legality-ledger`); the sheet Feats tab marks overridden feats and shows the recorded note and waived prerequisite text.
- **Spell state ledger and reset:** `resetSpellUses` in `src/shared/spellcasting.ts` clears ordinary/multiclass/prepared/font/apparition/innate/studious uses and the cast ledger, restores focus points, and resets daily item uses through `resetItemUses`. The builder's Reset spell uses and a new sheet Spells-tab Reset spell uses both call the shared helper; the sheet ledger shows the recorded cast count and keeps per-cast Restore behavior.
- **Residual partial:** Multiclass dedication spellcasting keeps its existing aggregate per-rank slots and still lacks a full per-rank prepared/spontaneous dedication model; that deeper model stays a later candidate.
- **Coverage:** Unit tests cover override evaluation/waiver/class-access exclusion/normalization and shared spell reset (1,158 passing in 121 files). Smoke checks GM-only override enforcement, audit logging, and preservation on player saves. The isolated browser test covers picker override, builder Review ledger, sheet sidebar/feat ledger, and sheet reset clearing every tracked spell resource; full E2E passes (84 tests).
- **Status:** Implemented on `dev`, verified with `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e`; pending explicit promotion to `master`.

## Sprint 9 delivered (17 December 2026)

- **Drained current-HP loss:** `applyConditionChanges` in `src/shared/conditions.ts` is used by sheet condition add/remove and linked-token condition updates. Gaining or increasing Drained removes `level x added value` current HP; reducing or ending it does not restore HP; full-HP drafts are materialized first. Legacy drafts and token spellings such as `Drained 2` are handled through the existing condition normalizer.
- **Battle Medicine expiry:** `CharacterPlay.battleMedicineImmunities` records `{ healerId, expiresAt }` for 1 day (1 hour with Robust Health). Rests and daily preparations no longer clear active Battle Medicine immunity; daily preparations clear Treat Wounds immunity and prune expired Battle Medicine entries. The recovery route enforces active timestamps, allows an expired entry to be replaced, and the explicit clear route clears both immunity types. Legacy `battleMedicineImmuneBy` arrays are normalized to the timed shape on load/save.
- **Stabilize death cleanup:** A critical-failure Stabilize that reaches the death threshold removes Dying, Unconscious, and Doomed and records Dead, matching the damage/dying death cleanup path.
- **Derived Encumbered visibility:** The Status tab shows the derived Encumbered condition with the carried Bulk total/capacity and its Clumsy 1 / -10 feet Speed effect when carried Bulk exceeds capacity, without duplicating an existing Encumbered condition.
- **Two-hand and Reflex alternatives on the sheet:** Weapons shows the two-hand damage formula and a 2H roll button; Defense and Show the math show Bulwark/cover Reflex alternatives (`reflexAlternates`); MathModal also lists the Reflex alternatives.
- **Coverage:** Unit tests cover Drained HP changes, timed Battle Medicine/rest/daily-preparation behavior, legacy immunity normalization, Stabilize cleanup, and rules derivation (1,154 passing in 121 files). Smoke checks token-condition Drained HP loss and timed Battle Medicine replacement/refusal/clear. A dedicated browser test checks Drained HP loss and non-healing removal, derived Encumbered visibility, the two-hand damage control, and Reflex alternatives in the sheet and math dialog; the full browser suite passes (83 tests).
- **Status:** Implemented on `dev`, verified with `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e`; pending explicit promotion to `master`.

## Rules-page explainer delivered (post-queue, accepted and merged)

- The Rules page now has **How it works** and **GM tools** tabs, plus a **Start here** card on Basics.
- **How it works** covers the manual-first contract, what is automated/partly automated/manual, how to read Show the math, the feature map (Table, Party, Journal, Settings, builder, sheet, library, player shell), hotkeys, and the turn pipeline.
- **GM tools** covers roles and permissions, server-enforced vs table-trusted rules, visibility/secrets, table/scene/map/encounter/session controls, invites/exports/recovery, and what the GM cannot do by design.
- The explainer links to automation coverage, privacy, the player shell, and the table.
- Coverage: the existing Rules route browser test now checks both tabs, and the accessibility sweep covers `/rules?tab=how` and `/rules?tab=gm`.
- **Accepted:** merged to `dev` in `384acaa`.

## Home-server release path delivered (accepted)

- `docker-compose.staging.yml` runs a separate staging copy on loopback port 3002 with isolated data, read-only production backups, and the shipped compendium.
- `npm run staging:restore -- --yes` restores the newest production backup into staging and waits for health.
- `npm run deploy -- --tag <tag> --yes` takes a pre-deploy backup, tags the previous image, checks out a release tag, rebuilds, health-checks, and takes a post-deploy backup.
- `npm run gitlab:configure` applies protected `master`/`dev`, pipeline-gated merges, source-branch cleanup, and `v*` tag protection through the GitLab API.
- **GitLab configured:** `master` accepts merges only, `dev` permits maintainer pushes with force-push disabled, pipelines must succeed, unresolved threads block merges, and `v*` tags are protected. The latest `dev` pipeline passed.
- `docs/HOME-SERVER.md` records the full hosting, release, rollback, backup, monitoring, and hygiene runbook (updated for the public Oracle instance).
- **Promoted:** the home-server release path and related backup/restore hardening are now on `master`; no tagged production deploy has been performed.
- **Verified:** staging restored a real backup and the tagged staging deploy reached health at schema 66 with writable uploads. The tagged/staging tooling remains optional; public production is now the Oracle `runehallvtt.com` instance described below.

## Release-review fixes (11–14 December 2026)

- **Map-layer upgrade safety:** migration 67 backfills per-scene layer overrides for pre-66 scenes that used walls, props, token lighting/vision, collision, or non-default ambient light. Old archives get the same inference at import, including token-light-only scenes.
- **Archive fidelity:** the fog-reveal import cap now matches the 250,000-cell scene maximum instead of silently truncating at 20,000. Imported session attribution, mid-combat pending start choices, and drawing ownership are remapped to local users.
- **Handout escaping:** the player shell renders handouts through the escaping journal renderer instead of raw HTML.
- **Undo safety:** turn undo stamps post-automation token timestamps and character revisions, so a later sheet/token edit makes the undo refuse instead of overwriting it. Bulk token delete is a single snapshot and restores every selected token.
- **Player shell:** campaign switches remount the shell and reset table state, failed switches show an error, and rolls cannot be started from another player's character.
- **Preview:** hidden initiative entries, hidden areas, and fog-hidden tokens are filtered; token add, initiative, chat, sheet editing, authoring shortcuts, and End turn/Sustain are disabled/read-only.
- **Live-data safety:** the instance lock now uses a worker-thread heartbeat, a takeover mutex for stale-lock replacement, and a restore marker that the server checks. Restore refuses fresh same-host/cross-host locks and reclaims its own marker on exit.
- **Backup safety:** retention and health only count directories with a valid Runehall manifest and database; partial `.partial` archives and unrelated `runehall-*` folders are ignored. Staging verifies the chosen archive before stopping the staging container.
- **Security:** player table snapshots omit fog-hidden tokens and their initiative entries; token damage requires character edit permission and campaign ownership; hidden/NPC character updates go only to the GM room; portrait and token image changes must use an upload from the same campaign or the uploader. Direct joins now enforce the campaign content ruleset, and registration no longer reveals an existing username when registration is closed or invite-only.
- **Rules corrections:** heavy armor mastery for Fighter/Champion/Commander, innate spell proficiency independent of class casting, Monk Incredible Movement, Fighter Battlefield Surveyor initiative, and ABP apex item suppression. The simulator now passes the correct Wizard curriculum flag.
- **Release tooling:** production deploys reject tags that are not on `master`, use the published `RUNEHALL_PORT` for health, require healthy uploads and `degraded: false`, preserve the last known-good rollback image across failed retries, and roll back with `--no-build`. E2E output and reports are port-scoped.
- **UI/accessibility:** phone tab wrapping, sheet top-bar actions, join-request layout, preview banner placement, invite-field labels, token touch target, token-sheet focus/Escape, account-menu Escape, builder mobile labels, admin audit wrapping, and 24px HP/Hero Point targets.
- **Weapon mastery:** Fighter Weapon Mastery and Weapon Legend now apply their proficiency to the chosen weapon group instead of every simple, martial, and unarmed weapon. The builder exposes the full weapon-group list from 5th level, independent of the character's inventory, and validates the stored value.
- **ABP skill potency:** Automatic Bonus Progression stores one skill per escalating potency slot, and the Feats step offers a selector for each slot with duplicate choices cleared. The single `abpSkill` field remains read-compatible.
- **Runelord:** suppressed Arcane Thesis choices and their Familiar grants no longer linger after a Runelord changes schools.
- **Fog-hidden live events:** token add/update/move/remove events for fog-hidden tokens stay out of the shared player room; an owned token's events go only to that player's private campaign room so self-placement stays live. Revealing or hiding a token re-emits the event to the correct rooms, and fog brush changes keep owners in sync without leaking hidden tokens.
- **Portable imports:** accessible uploads are copied into the imported campaign and URLs are remapped; embedded filenames and original names are preserved, missing spell-template caster and token IDs are remapped, and a failed copy removes its partial file. Matching local accounts are linked only when the importer opts in.
- **Lifecycle cleanup:** leaving or being removed from a campaign through the REST routes clears live presence and the socket's campaign membership. The instance lock and restore lock live beside a custom `DATABASE_PATH`, so different `DATA_DIR`s cannot bypass the single-instance guard.

## Gameplay audit fixes (14 December 2026)

- **Character math:** Weapon Expertise is class-specific (casters no longer gain martial proficiency); save-success upgrades derive from feature text; monk fists use 1d6 plus handwraps/ABP; Fighter Weapon Legend raises all simple/martial/unarmed to master and advanced to expert before the chosen group; Warpriest gains light/medium armor expert at 13; Gunslinger initial firearm/crossbow ranks and Kineticist single/dual gates work; innate spells use the better of innate or class spellcasting proficiency; Animist apparition Lore uses 1/8/16 thresholds; negative Intelligence reduces extra skill picks; Fury agile Rage halves correctly; kickback applies its attack penalty and +1 damage; initiative stacks status and circumstance bonuses; carried armor adds Bulk.
- **Builder and content access:** focus-spell pickers no longer default to common-only and focus spells are excluded from ordinary, multiclass, and innate lists; missing Ranger/Animist/Commander/Investigators/background skills and fixed class feats are granted; duplicate non-repeatable feats, cross-ancestry ancestry feats, own-class dedications, and repeated Thaumaturge implements are rejected; qualified feat names satisfy prerequisites; Lissala aspects are separated; remaster flags, legacy monster filtering, deity pagination, hazard Stealth display, and override idempotence are fixed.
- **Combat and spells:** thrown melee weapons get a Strength melee profile alongside the thrown profile; intrinsic magic weapon/shield runes and handwraps Fist runes are applied; weapon healing/persistent flags, Telekinetic Rend, amped Ignition, Purging Toxins, Acid Splash, Heal Animal/Companion, Lay on Hands/Touch of the Void, and three heightening intervals are corrected; damage defenses derive construct/mindless/swarm immunities and support area/critical/material/doubleVs; area damage is aggregated by type and applied as one event; token AC updates immediately after condition edits; monster condition attack penalties, affliction save abbreviations, Snowfall/fence hazards, vehicle stats, monster speeds, and confirmed remastered strikes are corrected; trait/affliction licenses derive from source metadata.
- **Deferred to later hardening:** monster persistent/splash ingest and missing-strike records, missing legacy feat records, subclass skill-choice grants, Monk Path to Perfection save choices, full two-hand/Fatal Aim grip modes, bomb flat/splash/persistent data model, minimum-damage roll clamp, Drained current-HP loss, alternate initiative skills, class-feature library graph levels/unreferenced features, `af:`/`rune:` lookup prefixes.

## Master review fixes (14 December 2026)

- **UI and builder:** pickers honor `open` (multiclass spell pickers no longer trap the Spells step), pagination resets on filter changes, disabled chat/dice inputs cannot be triggered with Enter in preview/offline, auth return paths and invite context survive login/register switches, elevated modals render above the sheet drawer, player preview hides drawing/pointer tools and blocks token drags, encounter edits keep the editor open on failure and serialize count changes, the player shell shows fresh sheet context and refreshes handouts after reconnect, mobile table chat no longer reserves the desktop chat column, and reset-spell-uses clears multiclass/innate/studious uses.
- **Combat and rules:** monster ability DC condition penalties apply once and spell attacks use the DC−8 fallback; compendium diseases/curses keep their type; fog-hidden tokens no longer leak through initiative broadcasts, automation chat, or moves into fog; fog toggles refresh token visibility and initiative; property-rune etching no longer duplicates existing property runes and remaining rune copies stay pickable; ABP apex Intelligence counts extra skills; pathfinding respects `propCollision:false`; archetype dedication ordering uses level order; Summoner multiclass cantrip limits use the basic-spellcasting gate; regeneration suppression clears before dying recovery; `Dragon Breath (Dragon Form)` unlocks; handwrap detection ignores spellhearts/talismans; group HP ignores malformed values; character saves enforce campaign content rules; token creation blocks other users' unassigned characters; migration 58 guard covers schema-0 legacy databases; shutdown closes Socket.IO and Fastify before releasing the instance lock; regeneration suppression only uses damage that actually applied.
- **Data, docs, and CI:** manifest remaster counts match shipped data and are validated, the Apache-2.0 source label is scoped to Foundry code, music attribution notices and in-app license links are completed, environment examples list rate-limit/import/health/migration controls, README reflects all env variables, and GitLab CI runs the production dependency audit.

## Remaining hardening (14 December 2026)

- **Server-side vision privacy:** player table snapshots, token/inventory events, initiative orders, and automation notices now use server-side fog, walls, ambient light, token senses/lights, and per-player vision (including owner-private tokens) instead of trusting clients to hide unseen tokens. Scene/fog/wall/token changes broadcast per-user visibility diffs.
- **Damage metadata:** token damage accepts `material`, `magical`, `precision`, and `splash` from the client/UI and passes them into monster IWR resolution, including per-part options and magical/non-magical resistances.
- **UI/UX:** the player shell has live soundtrack controls (join/leave audio, track list, volume), `/rules` and `/automation` are public reference pages with their own shell, Library/Rules detail panes scroll into view on phones after selecting an entry, and touch controls use 44px targets on phones/tablets.
- **Data, health, and cleanup:** `/api/health` is a minimal liveness check and detailed operational health moved to admin/token-authenticated `/api/admin/health`; ruleset changes revalidate/recompute/sync/broadcast existing characters; negative roll modifiers describe correctly; persistent damage rolls one flat check per type; bundled audio moved out of the Vite public build into `media/audio-library` with cache headers and header-only test reads; unreferenced legacy map SVGs were removed and the demo uses the bundled cavern map.

## Live

| Area | What works today |
| --- | --- |
| **Accounts & access** | Local accounts, scrypt password hashes, HTTP-only sessions, invite codes/links, QR campaign invites, hall registration invites, live join approval, join requests, GM/player roles, campaign membership, password change, device/session controls, admin suspend/restore, audit log with retention/CSV export. |
| **Campaign lifecycle** | Create/join campaigns, built-in demo campaign, four tabs (Table, Party, Journal, Settings), ruleset choice, invite links/codes, members, join approval, campaign settings, export/import, leave/delete, GM transfer. |
| **Onboarding & demo** | Four-step GM setup checklist with live progress, account-first invite/registration context, live pending-approval updates, `/demo` screenshot showcase, landing screenshots. |
| **Trust & automation** | Sheet “Show the math” breakdowns for HP, AC, saves, Perception, skills, attacks, class DC, spell DC, focus DC, and innate DC; sidebar Remember rail; honest automation levels including “No structured automation known”; `/automation` coverage page with per-entry reports; `/privacy` no-AI/no-telemetry and licensing page. |
| **Phone view** | `/play` phone/tablet shell with Map, read-only Sheet, Chat, and Handouts; live soundtrack controls; two-finger pinch zoom; bottom-sheet token details; 44px touch targets; campaign picker and quick switching. GM authoring stays on the desktop table. |
| **Table core** | Scenes and playlists, built-in maps and uploads, grid calibration, pan/zoom/fit, fog-of-war brush and reveal tools, explored-area memory, server-side LOS/lighting token visibility, tokens (drag/snap, hidden/locked, ownership, player self-service placement), token quick panel (HP/AC, damage with material/magical/precision/splash metadata, conditions, visibility, lock, delete, monster rolls), bestiary palette, multi-select/group drag, mounted riders, shared drawings, pointers/presence, soundtrack, area templates, inline sheet, optional roll targeting, GM roll-card apply/preview. |
| **Accessibility & PWA** | Focusable keyboard map (arrow-key token step/pan, `+`/`-` zoom, `0` fit, announcements, collision-aware moves), screen-reader map summary and live region, High contrast preference (auto/system + persistent local override), 640x360/200% reflow, tiled map rendering, installable manifest/icons and production service-worker shell cache (never API/uploads/socket/audio). |
| **Map authoring** | GM wall/door stamp with hidden-wall toggle and clear-all; click-to-open doors, click/shift-click hide, right-click delete; built-in prop palette with place/drag/rotate/resize/lock/hide/layer/delete; per-token light/vision controls; Universal VTT `.dd2vtt`/`.uvtt`/`.df2vtt` import with embedded-image preview, walls/doors/lights; imported scene lights light map/vision and can be cleared; player-safe preview; bulk token HP, conditions, visibility, lock, and delete. All gated by campaign/scene layer settings. |
| **Combat flow** | Encounter builder, saved encounters, waves, launch preview, reinforcement into the current order, grouped monsters, hidden combatants, manual initiative, Begin/End turn and End round, end/start-of-turn automation for persistent damage, afflictions, Frightened/round durations, fast healing/regeneration/dying recovery, one-step GM undo, and GM-confirmed roll-card apply/preview (damage/heal/condition) with optional target-aware sheet rolls. |
| **Character builder** | Level 1-20 builder across 11 chapters: ancestry, heritage, background, class, abilities, skills, feats, spells, gear, details, review. Free Archetype and Automatic Bonus Progression, prerequisite checks, GM note-backed prerequisite overrides, legality review ledger, automation badges (automated / partly / manual / no structured automation known), autosave/revision conflicts, Pathbuilder import, Runehall/Pathbuilder/Foundry character JSON export, portrait upload/crop. |
| **Character sheet** | Eight tabs (Weapons, Defense, Gear, Spells, Feats, Actions, Details, Status), live PF2e math, Show the math breakdowns, Remember rail, Rules ledger with GM overrides, attacks/MAP/crit rolls, two-hand damage rolls, Bulwark/cover Reflex alternatives, saves, skills, optional active-scene target picker (untargeted default), spellcasting (prepared/spontaneous/focus/innate/ritual/multiclass) with cast ledger and full spell-use reset, inventory/purse, runes, item activation, afflictions/recovery frame, companions, Commander tactics, Runesmith runes, print, compact right-side in-table sidebar that resizes the table so the map stays fully visible with a labelled Close sheet control and Full screen toggle (Edit build still opens full screen), Details-tab character exports and owner move-campaign wizard. |
| **Character play state** | Status tab server-rolled Treat Wounds/Battle Medicine/Stabilize with self/campaign target and DC ladder; timed Battle Medicine immunity (1 day, 1 hour with Robust Health), Drained current-HP loss, derived Encumbered badge; Temp HP, persistent damage, fast healing, and regeneration controls; unlinked token turn-effect editor. |
| **Rules & content** | Local compendium/library across 19 categories, global `Ctrl+K` search, Rules reference, How-it-works and GM-tools explainers, automation coverage page, full bestiary statblocks, hazards/vehicles/familiars/boons/curses/afflictions/traits, encounter budgets, source/license metadata. |
| **Party & sessions** | Party rail, individual/party level grants, party long rest, treasure awards, session log (start/end, title, recap, Hero Point reset), live presence. |
| **Undo & recovery** | One-step GM undo for token move/delete, scene switch, drawing/area clear, level grant, award, long rest, and accepted roll-card effects (with token timestamp and character revision guards); audit entries; offline table banner with dropped socket buffer; player no-character CTA; campaign/builder retry states. |
| **Journal** | GM-authored notes, handouts with attachments, quests with status, visibility control, duplication, export/import. Player writes are not supported. |
| **Portability & operations** | Campaign JSON export, self-contained archive with embedded assets, campaign import/ID remapping, character Runehall/Pathbuilder/Foundry export, owner move-campaign wizard with destination ruleset validation and source token unlinking, SQLite backups with manifests, off-machine OCI Object Storage sync via rclone/instance principal, restore and restore drill, migration history/checksums, Docker/Compose, CI (GitHub + GitLab), upload validation/quotas, single-instance lock, richer health checks, in-app Server health card with version/schema/backup status, release gate, staging compose, tagged deploy script, GitLab configuration script, Oracle `runehallvtt.com` hosting runbook. |

## Partial

| Area | What exists | What is missing or misleading | Planned sprint |
| --- | --- | --- | --- |
| **Multiclass spellcasting** | Dedication slots, DC/attack, 12 hardcoded dedications, aggregate rank counters. | Prepared dedications have every ranked spell available in every slot; spontaneous dedications only use printed rank; no daily preparation-by-rank model. | Later (candidate) |
| **Journal “shared” notes** | GM notes, handouts, quests, visibility, attachments. | Players cannot write notes; closing an editor discards drafts without warning. | 13 (candidate) |
| **Licensing review** | `LICENSES.md`, `THIRD_PARTY_NOTICES.md`, per-entry source/license metadata, and the `/privacy` summary. | Counsel review of compendium redistribution, exact ORC/OGL notices, upload terms, takedown contact, and bundled art clearance. | Parallel legal track |
| **Scheduling** | Next-session schedule with duration/note, live member RSVP (yes/maybe/no), `.ics` calendar download, Markdown recap export. | No email/SMS reminders or server-side RSVP notifications beyond live in-app updates. | Done (Sprint 13) |
| **Map light authoring** | UVTT scene lights import, render, feed player vision/cover, and can be cleared in Scene Edit. | No manual add/move/edit light UI beyond UVTT import and clear. | Later candidate |

## Retired / archive-only

| Surface | Status |
| --- | --- |
| NPC/hazard library and one-click NPC token placement | Removed from live UI; `campaign_npcs` still exports/imports. |
| Campaign Assets tab and in-app asset deletion UI | Removed; journal attachment picker still lists assets, and the server delete route exists without a management UI. |
| Session zero/safety tools, private lines/veils | Retired; legacy tables may remain inert in old databases. |
| Calendar, world time, clocks | Retired; legacy date/clock data may remain inert. |
| Loot parcels, shop, downtime, travel, merchants | Retired; old tables/columns may remain in existing databases. |
| Factions, chapters, knowledge, player notes, dashboard threads, GM screen | Retired/archive-only; some data still round-trips through campaign export/import. |
| XP ledger, XP awards, XP-budget toggle | Retired; encounter budgets remain for planning. |
| Group-check request creation | Retired; response cards remain for old messages. |
| Guest players, `/display` second-screen mode | Not built. Decision: accounts only, no guest/display. |
| Desktop launcher / managed hosting | Deferred. Current target is the hosted instance. |

## Known P0/P1 issues

| Severity | Issue | Evidence | Planned |
| --- | --- | --- | --- |
| **P0** | Public licensing notice needs counsel review; the wording is corrected in-repo, but the final public notice is not legal sign-off. Full OGL 1.0a/ORC license texts and a per-entry license pass for class features/conditions remain before promotion. | `README.md` licensing section, `THIRD_PARTY_NOTICES.md`, `LandingPage.tsx`; upstream Foundry README; [LICENSING-REVIEW.md](LICENSING-REVIEW.md) | Counsel review before promotion |
| **P2** | Feats with unstructured story/campaign prerequisites remain table-verification warnings rather than parsed rules; GMs can now record a note-backed prerequisite override in the builder, visible in the builder/sheet ledger. | `rules.ts`, `pickers.tsx`, `FeatsStep.tsx`, `ReviewStep.tsx` | Manual table judgment |
| **P2** | Multiclass dedication spellcasting still lacks per-rank daily preparation/known-rank modeling. | `multiclass.ts`, `spellcasting.ts`, `SpellsStep.tsx` | Later candidate |
| **P2** | Portable (non-self-contained) imports copy uploads the importer can already read; archives that reference files the importer cannot access still need a self-contained export. Member linking is opt-in from the import dialog. | `campaignImport.ts`, `uploadAccess.ts` | Later |
| **P2** | Roll reveal steals focus for ~4.75s; inline sheet closes on every roll; no help/shortcut overlay. | `DiceRollOverlay.tsx`, `CharacterSheetView.tsx` | Later |
| **P2** | Socket buffer is 1 MB while HTTP accepts 3 MB drafts; large saves may not broadcast. | `index.ts:69,244` | Later |
| **P2** | Large files and single-author concentration increase regression/bus-factor risk. | `CharacterSheetView.tsx` ~7.1k lines; `rules.ts` ~6.4k; `socket.ts` ~3.6k; 562/564 commits one author | Ongoing refactors |

## Verification baseline

| Check | Snapshot |
| --- | --- |
| Unit tests | 1,198 passing in 128 files |
| Browser E2E | 99 passing, including Axe WCAG A/AA audits on public, table, dialog, high-contrast, and player-shell pages, 390/320 phone overflow checks, opaque player fog, and GM token stacking |
| Smoke | Passes, including GM/player sockets, recovery, timed Battle Medicine immunity, companion ownership/collision checks, recovery-email privacy/validation/removal, token Drained HP loss, GM prerequisite override enforcement/audit, roll targeting/hidden-token filtering/preview/apply/undo, UVTT scene metadata/walls/lights persistence, next-session schedule/RSVP/ICS/recap, character export permissions and Pathbuilder round-trip, move-campaign ruleset/revision/ownership/unlink checks, turn automation, stale turn-undo guard, bulk delete undo, general undo, fog-hidden token filtering, health/version, automation coverage, map-layer settings, PWA manifest/service-worker/offline/index cache headers, immutable assets, and imports |
| Campaign simulation | 20 passed, 0 failed |
| Party simulation | 23 passed, 0 failed (7 campaigns, 29 characters, levels 1-20) |
| Feat audit | 103,008 class/feat combinations classified; 4,511 tested, 0 failures |
| Restore drill | Pass end-to-end, including corrupted-archive, same-host, and cross-host live-instance-lock refusal |
| Benchmark | `npm run benchmark` passes visible-tile query and screen-reader summary checks |
| Bundle | 123.5 KB entry JS gzip; 49.3 KB entry CSS gzip (budgets 180/50) |
| Schema | Migration 73 (`campaign_source_packs`) |
| Source size | ~45.6k client TS/TSX (~63k with CSS), ~17.6k server, ~29k shared, ~15.5k scripts, ~24.4k test lines |
| Surface | 125 API routes, 45 inbound socket handlers |
| Compendium | 29 classes, 547 backgrounds, 6,486 feats, 2,036 spells, 6,005 equipment, 2,384 monsters, 215 afflictions, 571 traits, 53 hazards, 100 vehicles, 240 boons/curses, 44 runes |
| Compendium pin | `fd0fd918a6b49c0812430db7c5a4662942709c4b` |
| Repository | 580 commits; 578 by the primary author |
| Production | <https://runehallvtt.com> on Oracle Cloud Infrastructure, reviewed GitHub `master` `240ca93`; schema 72; Sprints 9-16 and release-readiness fixes deployed 17 December 2026 |

Counts are a snapshot, not a promise. Update this table at each release instead of hard-coding counts across multiple docs.

## Documentation rules

1. **STATUS.md is the current product truth.**
2. **README.md is the current feature overview.** Fix it when behavior changes.
3. **Everything in `docs/archive/` (PLAN.md, ROADMAP.md, CAMPAIGN-READINESS.md, AUDIT*.md, the compendium audits, and the P2/P3 backlogs) is a historical snapshot.** They may describe removed or partially wired surfaces; keep them as evidence, but banner them as historical.
4. **Sprint work is governed by [SPRINT-PLAN.md](SPRINT-PLAN.md).**
5. **Legal/privacy statements are drafts until reviewed.** See [LICENSING-REVIEW.md](LICENSING-REVIEW.md) and [PRIVACY.md](PRIVACY.md).
