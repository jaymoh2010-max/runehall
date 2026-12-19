# Runehall sprint plan

**Status:** Sprints 0-9, the Rules-page explainer, and the audit fixes are accepted and merged to `dev`; Sprints 10-16 (Builder legality & spell state, UVTT import, Assistive combat, Session continuity & safety, Companion workspace, Interop & portability, Accessibility/PWA/performance) are delivered on `dev` (17 December 2026), pending explicit promotion. Sprint 17 (optional host UX/security) remains deferred unless approved. The home-server release path remains available as optional tooling (10 December 2026).
**Production:** <https://runehallvtt.com> on Oracle Cloud Infrastructure, deployed only from reviewed `master` commits after explicit approval; the legacy home instance `runehall.cavillis.com` is untouched.
**Current truth:** [STATUS.md](STATUS.md). If this plan conflicts with STATUS, STATUS wins until both are updated.

## Operating rules

- One sprint = one focused outcome, roughly 3–7 working days.
- Every sprint ships to `dev` behind green `check`, `smoke`, and relevant E2E.
- Production promotion is `dev → user approval → master → deploy`; never push to `master` automatically.
- At the end of each sprint: demo, acceptance checklist, files changed, and one decision — approve next, extend, cut, or reorder.
- No sprint starts without approval.
- Keep the four campaign tabs: Table, Party, Journal, Settings.
- Keep the manual-first boundary: no movement, action-economy, flanking, forced-movement, cover, or condition-duration enforcement.

## Production data safety

- **Never run tests, migrations, imports, simulations, or manual DB commands against the live `runehallvtt.com` database, or against the legacy home instance.**
- Use isolated local/test databases (`test-results/e2e-data-*`, temporary simulation directories) or a staging copy.
- Sprint verification never points at the production URL or data directory.
- Production only receives an approved `master` deploy with a pre-deploy backup, restore drill, health check, and rollback plan.
- Do not edit production rows directly to “fix” a sprint issue. Stop, take a backup, and use the documented restore/repair path.
- UI-only sprints still follow the same promotion gate; merging to `dev` does not deploy production.

### Existing-campaign compatibility gate

Ongoing campaigns must stay playable across every release. A sprint is not accepted until:

- Existing-campaign compatibility is checked against a restored production backup, not just a fresh test database. See `docs/DEPLOY.md` and the hosting runbook in `docs/HOME-SERVER.md`.
- Migrations are additive and nullable; no release drops, renames, or rewrites live campaign fields. Use expand/contract across releases.
- The pre-migration snapshot and previous image/commit stay available until post-deploy checks pass.
- Deploys happen between sessions, never during active play.

Sprint 3 shipped as session-local undo with no schema change. If future server support is needed, use an in-memory, campaign-scoped snapshot and existing APIs; add a migration only if unavoidable, and then only additive.

## Locked decisions

| Decision | Answer | Consequence |
| --- | --- | --- |
| **Table scope** | Restore table-core depth: walls/doors/props, token light/vision, player preview, bulk actions. | Sprint 1 makes the controls safe; Sprint 8 finishes authoring. NPC/assets/session-zero/calendar/loot/shop/travel stay retired. |
| **Join model** | Accounts only. | No guest links, no `/display` route. Access work becomes account-first onboarding. |
| **Mobile** | Dedicated logged-in player shell. | `/play` route in Sprint 7; GM table stays desktop-first. |
| **Host** | Hosted instance at runehallvtt.com on Oracle Cloud Infrastructure; GitHub + GitLab `master` promotion with explicit approval. | Public hardening, Oracle hosting runbook/backups, and GitLab CI/deploy gates in Sprint 4 and the 17 December hosting pass. Legacy `runehall.cavillis.com` home instance is untouched. Desktop launcher/managed hosting deferred. |
| **Licensing** | Free public, no monetization. | Separate code/data/art notices; ORC/OGL/CUP language; no Paizo art/AP text; privacy/no-AI page; counsel review. |
| **Map layers** | Campaign master switch + per-scene override; custom maps off, built-in tactical maps on; individual toggles. | Sprint 1 adds the settings and safe defaults; Sprint 8 adds authoring. |
| **Automation boundary** | Keep manual-first; no tactical enforcement. | Assistive tools only: rulers, reminders, show-the-math, GM-confirmed apply buttons, undo. |
| **AI** | No AI by default, no telemetry. | Publish a privacy/no-AI page; no AI feature work. |

## Sprint sequence

| Sprint | Focus | Primary scope | Done when |
| --- | --- | --- | --- |
| **0** | Truth & decisions | STATUS, decision log, licensing/privacy drafts, baseline, GitLab checklist, Sprint 1 scope. | This plan and STATUS are approved. |
| **1** | P0 table truth & safe defaults (shipped) | Fix LOS leak; campaign master + scene override map-layer settings; safe custom/built-in defaults; hide dead controls; docs. | No token leak; toggles persist; players never see authoring controls; docs match. |
| **2** | Make existing automation usable (shipped) | Recovery buttons; Temp HP, persistent damage, fast healing, regeneration editors. | Normal play can create effects; End turn resolves them; tests. |
| **3** | General undo & error recovery (shipped) | One-step GM undo for token move/delete, scene switch, drawing/area clear, level grant, award, long rest; offline write guard; retry states; player character CTA. | GM can undo common mistakes; offline cannot silently mutate. |
| **4** | Production & ops hardening (shipped) | GitLab CI/release gate; safe native env defaults; single-instance lock; restore detection; migration-58 snapshot guard; cleanup-assets prune option; richer health; reconnect refetch. | Production deploy is gated; upgrade/restore are safe and documented. |
| **5** | Account-first onboarding (shipped) | Invite/registration polish, QR to invite, live approval, first-run checklist, demo campaign, landing screenshots. | New group reaches a table quickly; demo works. |
| **6** | Trust layer (shipped) | Show-the-math, manual-effects rail, honest automation badges, coverage page, backup/health status, privacy/no-AI. | Derived stats explain themselves; manual effects visible; backup age visible. |
| **7** | Dedicated player shell (shipped) | `/play` with Map/Sheet/Chat/Handouts; bottom sheets; touch; pinch; 390/768 E2E. | A logged-in player can use a phone/tablet at the table. |
| **8** | Map authoring finish (shipped) | Walls/doors/props, token light/vision, player preview, bulk actions, behind the Sprint 1 toggles. | Restored table claims are true and safe. |
| **9** | Rules correctness I (delivered on `dev`, pending promotion) | Drained HP, Battle Medicine expiry, Stabilize cleanup, Encumbered visibility, two-hand/Reflex-cover UI, docs. | Tests cover each; sheet shows the reason. |
| **10** | Builder legality & spell state (delivered on `dev`, pending promotion) | Duplicate feats, cross-ancestry validation, GM override, reset spell uses, builder/sheet ledger. | Invalid builds blocked/flagged; reset clears every resource. |
| **11** | UVTT import (delivered on `dev`, pending promotion) | `.dd2vtt`/`.uvtt`/`.df2vtt` import with grid, walls, doors, lights, preview. | Sample files import and calibrate correctly. |
| **12** | Assistive combat (delivered on `dev`, pending promotion) | Apply damage/heal/condition from roll cards with GM confirm/undo; optional target-aware rolls with untargeted default. | GM can preview/apply and undo; no auto-application. |
| **13** | Session continuity & safety (delivered on `dev`, pending promotion) | Next-session/RSVP/ICS, recap export, minimal local-only safety panel. | Session card and recap export work; safety panel is local. |
| **14** | Companion workspace (delivered on `dev`, pending promotion) | Animal companion/familiar/eidolon statblock, token link, commands, manual advancement. | Companion can be added and used at the table. |
| **15** | Interop & portability (delivered on `dev`, pending promotion) | Pathbuilder/Foundry character export; move-campaign wizard. | Round-trip tests pass. |
| **16** | Accessibility, PWA & performance (delivered on `dev`, pending promotion) | Keyboard map, screen-reader summary, 200% zoom, high contrast, PWA cache, map tiling. | Axe/E2E/benchmark checks pass. |
| **17** | Host UX/security (optional) | Launcher, tunnel/QR guide, optional OAuth/passkeys/2FA. | Deferred unless a non-technical host target is approved. |
| **Post-queue** | Rules page explainer | Add a **How Runehall Works** section (manual vs automated, hotkeys, feature map, semi-automated combat/initiative, what stays manual) and a **GM Tools & Powers** section (campaign permissions, table/scene/encounter/invite/session/export powers, visibility, limits). | Delivered 11 December 2026; accepted and merged to `dev` (`384acaa`). |

The Rules page explainer was delivered after the final sprint and merged to `dev`; keep it aligned with STATUS so it does not become another stale claim.

## Sprint 1 — P0 table truth & safe defaults

**Goal:** make advanced map layers safe and honest before anyone new uses the table.

### Scope

1. **Fix the LOS leak.**
   - Token filtering must use the effective LOS state, not the raw scene flag.
   - `canvasScene` must not force `losEnabled: false` while token filtering assumes LOS is on.
   - When LOS is off, manual fog token filtering applies. When LOS is on, the renderer owns visibility.
2. **Add campaign master + scene override settings.**
   - Campaign setting: `advancedMapLayers` master switch, plus defaults for walls, props, lighting/vision, and collision.
   - Scene setting: inherit campaign defaults or override individual layers.
   - Effective state = master off ? all off : scene override ?? campaign default.
   - New custom-map uploads default to advanced layers off. Built-in tactical maps may default on. Blank scenes default off until enabled.
   - Stored wall/prop/light data is preserved but inactive when a layer is off.
3. **Make Scene Edit honest.**
   - Do not show a switch that the live table ignores.
   - When the master is off, show an explanatory state and a GM link to campaign settings.
   - When a scene override is off, hide the related authoring controls.
4. **Player safety.**
   - Players never receive or see authoring controls.
   - When layers are off, players see a simple fog/token table with no LOS/wall/prop behavior.
5. **Docs and tests.**
   - Update STATUS, README, and the historical-doc banners.
   - Unit tests: effective layer resolution, inheritance, master-off, custom/built-in defaults.
   - Smoke: campaign/scene settings persist and broadcast safely.
   - E2E: GM enables LOS on a custom scene; a token in unrevealed fog is not visible to a player; disabling layers hides controls and disables LOS.

### Likely files

- `src/server/migrations.ts` — campaign/scene layer settings.
- `src/server/db.ts`, `src/server/serialize.ts`, `src/shared/types.ts` — rows, serializers, types.
- `src/server/routes/campaigns.ts`, `src/server/routes/table.ts`, `src/server/socket.ts` — settings persistence and broadcasts.
- `src/client/pages/CampaignPage.tsx` — GM campaign settings.
- `src/client/components/table/TableModals.tsx` — scene override UI.
- `src/client/components/table/VttTable.tsx`, `SceneCanvas.tsx` — effective flags, token filtering, authoring visibility.
- `tests/`, `scripts/smoke.mjs`, `tests/e2e/` — coverage.
- `docs/STATUS.md`, `docs/SPRINT-PLAN.md`, `README.md`.

### Acceptance

- No player-visible token leak through fog, with LOS on or off.
- No dead switches in Scene Edit.
- Campaign master and scene override persist and broadcast.
- Custom maps start simple; built-in tactical maps can start with layers on.
- Players never see authoring controls.
- `npm run check`, relevant E2E, and smoke pass.

### Decision at the end

- Are the custom-map/built-in defaults correct?
- Do we proceed to Sprint 2 (hidden automation) or move Sprint 8 (authoring) earlier?

### Sprint 1 delivery note

- Migration 66 and shared `MapLayerSettings` helpers are in.
- Campaign Settings master switch + defaults; Scene Edit inherit/override.
- Custom uploads/blank scenes default simple; built-in tactical maps default on; existing scenes inherit safe campaign defaults.
- LOS leak fixed; fog-hidden tokens are no longer rendered, and token filtering uses the effective lighting layer.
- Scene Edit disables/hides controls when the master or layer is off.
- Coverage: unit tests, smoke persistence/player snapshot, and an E2E LOS-leak regression test.
- **Accepted:** defaults approved; Sprint 1 merged to `dev`.

## Sprint 2 — Make existing automation usable

**Goal:** turn already-tested backend features into normal UI.

- Add Treat Wounds, Battle Medicine, and Stabilize actions to the Status tab and/or token panel, using the existing `/api/characters/:id/recovery` route.
- Add Temp HP, persistent damage (formula/type/DC), fast healing, and regeneration editors.
- Use existing normalizers and the existing end-turn pipeline.
- Show the resulting rolls/notes in chat and the sheet.
- Reuse existing immunity/robust-health handling.
- Tests: recovery route UI, immunity, temp HP absorption, persistent damage ticking, fast healing/regeneration.

**Decision:** primary surface (Status tab vs token panel) and how much to expose for monsters vs characters.

### Sprint 2 delivery note

- Status tab now has a Recovery panel: Treat Wounds, Battle Medicine, Stabilize; self/campaign target; Medicine DC ladder; server-rolled result and chat summary.
- Status tab now has Temp HP, persistent damage (formula/type/DC/notes), fast healing, and regeneration controls.
- The unlinked-token panel has the same turn-effect editor; linked tokens point back to the sheet.
- Existing server recovery and turn-automation pipelines are reused; no new rules logic.
- Coverage: full unit suite, `npm run check`, full browser suite (69 tests), and a dedicated play-state test that sets temp HP/fast healing/persistent damage and runs a real Treat Wounds.
- **Accepted:** Sprint 2 is merged to `dev`; proceeding to Sprint 3 (general undo/error recovery).

## Sprint 3 — General undo & error recovery

**Goal:** recover from ordinary GM mistakes without reloading or editing the database.

- Session-local undo for token move/delete, drawing/area clear, scene switch, level grant, award, long rest (start with the highest-value five).
- Honest offline: disable mutations or show a queued state with rollback; no silent replay.
- Add a “Create/claim a character” CTA where a player has none.
- Add retry actions to campaign/table/builder failure states.
- Tests: undo restores before/after state; offline does not mutate invisibly.

**Decision:** undo depth and whether it is one-step or a short stack.

### Sprint 3 delivery note

- Implemented **one-step**, session-local, GM-only undo. No migration or persistent schema change.
- Covered: token move, token delete (initiative entry restored only when combat has not changed), scene switch, drawing erase/clear, area remove/clear, level grant, gold/item award, and party long rest.
- Group token drags coalesce into one undo step. Character restores check revisions first, so later sheet edits block the undo instead of being overwritten.
- The campaign header shows the pending action with **Undo** and dismiss. The server audits successful undos as `campaign.undo`.
- Offline table writes are blocked behind a banner; the client clears buffered socket writes, and reconnect refetches the authoritative snapshot.
- A player with no character gets a create-character CTA. Campaign and builder load failures offer **Try again**.
- Coverage: `tests/undo.test.ts`; smoke checks for token delete/move, scene switch, drawing clear, area clear, level grant, gold award, party long rest, and player denial; browser tests for the undo bar, player CTA, and campaign retry.
- **Accepted:** one-step undo is merged to `dev`; Sprint 4 is next. A short undo stack is deferred unless playtesting asks for it.

## Sprint 4 — Production & ops hardening

**Goal:** make the hosted production path safe and repeatable.

- GitLab CI or a pre-deploy gate for `dev`; production deploy only from `master` after approval.
- Native `HOST=127.0.0.1`; Compose `TRUST_PROXY_HOPS=0` unless a proxy is configured.
- Single-instance startup lock.
- Reliable live-server restore detection.
- Migration-58 warning and archive path for pre-58 data.
- Fix `cleanup-assets` or ship the asset-manager UI.
- Extend `/api/health` with upload writability, free disk, schema version, WAL size, active sockets, last backup age.
- Add reconnect refetch for campaign journal/party/settings.
- Tests: migration from previous release, restore refusal, health checks, reconnect.

**Decision:** backup retention and off-machine policy.

### Sprint 4 delivery note

- Added `data/runehall.lock`: a second server on the same data directory refuses to start; stale locks from dead processes are replaced. Restore checks the lock before touching data.
- `/api/health` now includes schema version, upload writability, disk free/total, WAL size, connected sockets, pid/uptime, last backup age, and a degraded flag.
- Migration 58 now refuses to run from a pre-58 database without a verified pre-migration snapshot and logs the snapshot path.
- `cleanup-assets --prune-assets` includes asset-library-only files; the default still keeps them.
- Campaign details and journal refetch on socket reconnect.
- Added GitLab CI (`.gitlab-ci.yml`) and `npm run release:gate` (clean `master` only; check, verify:data, smoke, restore drill, E2E).
- `.env.example` now binds native installs to `127.0.0.1`. Docker keeps `TRUST_PROXY_HOPS=1` because the documented host is behind Caddy/Nginx; direct exposure is documented as `0`.
- **Accepted policy:** keep 14 local daily backup generations, ship a verified copy off-machine at least weekly, and run the restore drill before every production promotion.
- **Accepted:** Sprint 4 is merged to `dev`. Next: staging compose + home-server release runbook.

## Home-server release path (post-Sprint 4)

**Goal:** make the current home-server/GitLab deployment safe without adding another product sprint.

- `docker-compose.staging.yml` with isolated data, read-only production backups, and loopback port 3002.
- `npm run staging:restore -- --yes` to restore a production backup into staging.
- `npm run deploy -- --tag <tag> --yes` for backup, previous-image tagging, tag checkout, rebuild, health check, and post-deploy backup.
- `npm run gitlab:configure` to protect `master`/`dev`, require pipeline success, and protect `v*` tags.
- `docs/HOME-SERVER.md` with the release, rollback, backup, monitoring, and host-hygiene runbook.

**GitLab status:** configured on 10 December 2026. `master` accepts merges
only, `dev` permits maintainer pushes with force-push disabled, pipelines must
succeed, unresolved threads block merges, and `v*` tags are protected. The latest
`dev` pipeline passed. The API script remains available if the settings drift.

**Acceptance:** accepted. Staging restored a real backup and the tagged staging
deploy reached health at schema 66 with writable uploads at the time of the
drill. **Superseded (17 December 2026):** public production now runs reviewed
`master` builds at `https://runehallvtt.com` on Oracle Cloud Infrastructure; the
legacy home instance is untouched and the staged/tagged tooling is optional.

## Sprint 5 — Account-first onboarding

**Goal:** make the existing account/invite flow feel fast, even without guest links.

- Faster invite/registration copy and validation.
- QR code to the invite/registration page (accounts still required).
- Live pending-approval updates instead of manual “Check status.”
- Restore the four-step first-run checklist: invite players, create a character, create a scene, write a handout/session note.
- Demo campaign with pregens and a sample encounter.
- Landing page screenshots/GIF and a clear self-host link.

**Decision:** the demo is a public static screenshot showcase plus an account-gated playable
campaign import. Campaign invites never grant guest access.

**Status:** accepted and merged to `dev` (`b8f190e`).

## Sprint 6 — Trust layer

**Goal:** make manual-first trustworthy and understandable.

- “Show the math” for AC, saves, skills, attacks, spell DCs, and HP.
- Manual-effects “Remember” rail generated from selected feats/items/spells.
- Change the default automation badge from “Automated” to “No structured automation known” when prose is unrecognized.
- Automation-coverage page and per-entry report link.
- In-app backup/health/update status.
- Privacy/no-AI page and corrected licensing notices.

**Decision:** math detail lives in a dedicated sheet dialog; the Remember rail lives in the sheet
sidebar; automation coverage gets a dedicated page linked from Rules and entry pages.

**Status:** accepted and merged to `dev` (`7aa8d74`).

## Sprint 7 — Dedicated player shell

**Goal:** logged-in players can use a phone/tablet without the GM desktop UI.

- `/play` route with Map / Sheet / Chat / Handouts.
- Bottom-sheet token/card details; large touch targets; pinch zoom.
- Keep GM authoring desktop-only.
- 390px and 768px E2E; touch/gesture checks.

**Decision:** v1 tabs are Map, Sheet, Chat, and Handouts. The shell sheet is read-only with roll
actions; authoring stays on the desktop sheet.

**Status:** accepted and merged to `dev` (`2d6cd62`).

## Sprint 8 — Map authoring finish

**Goal:** make the restored table-core depth real.

- Wall/door drawing, door open/close, wall delete/clear.
- Prop placement, drag/resize/rotate/lock/hide/delete.
- Per-token light/vision controls.
- Player-safe preview.
- Bulk token actions: HP, conditions, visibility, lock, delete.
- All behind the Sprint 1 campaign/scene toggles.

**Decision:** include the built-in prop palette (14 props across furniture, nature, dungeon, and camp).
Uploaded prop art and a larger asset library are deferred.

**Status:** accepted and merged to `dev` (`fd73f45`).

## Sprint 9 - Rules correctness I (delivered 17 December 2026)

**Goal:** close the remaining life-state and sheet-visibility gaps without turning the table into an auto-enforcing combat engine.

- **Drained current-HP loss:** shared `applyConditionChanges` helper applies `level x added value` current HP loss when Drained is gained or increased; reducing/removing Drained does not heal. Used by sheet condition add/remove and linked-token condition updates.
- **Battle Medicine immunity expiry:** healer-specific timestamps (`{ healerId, expiresAt }`) last 1 day, or 1 hour with Robust Health. Resting and daily preparations do not clear an active Battle Medicine immunity; daily preparations clear Treat Wounds immunity and prune expired entries. Legacy `battleMedicineImmuneBy` arrays normalize on load/save; the recovery route refuses active immunity and accepts expired entries; explicit clear clears both types.
- **Stabilize cleanup:** critical-failure death removes Dying, Unconscious, and Doomed and sets Dead.
- **Sheet visibility:** Status shows derived Encumbered with carried Bulk and its Clumsy/speed effect; Weapons shows the two-hand damage formula and 2H roll button; Defense, Show the math, and MathModal show Reflex alternatives (Bulwark/cover).
- **Hosting docs:** synced the public Oracle `runehallvtt.com` topology, manual deploy/rollback, daily local backup cron, instance-principal rclone sync to private OCI Object Storage `runehall-backups`, and legacy home-instance boundary in `HOME-SERVER.md`/`DEPLOY.md`.
- **Coverage:** 17 new unit tests across conditions/recovery/rest/rules (1,154 total in 121 files), smoke coverage for Drained HP loss and timed Battle Medicine immunity, and a browser test for sheet visibility/Drained behavior.
- **Status:** delivered on `dev` with `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` passing; pending explicit promotion to `master`.

## Sprint 10 - Builder legality & spell state (delivered 17 December 2026)

**Goal:** make invalid builds visible and auditable without turning the table into an enforcement engine, and keep spell-use accounting consistent across the builder and sheet.

- **Duplicate feats and cross-ancestry validation:** existing rules checks remain the gate; non-repeatable duplicates, wrong-ancestry feats, own-class dedications, and repeated Thaumaturge implements stay blocked or flagged.
- **GM prerequisite overrides:** `featPrerequisiteOverrides` stores note-backed GM approvals keyed by feat id. Overrides waive unmet/unknown mechanical feat prerequisites but never class/archetype access. In campaigns only the GM can change the override map (server 403 for player edits), existing overrides survive player saves unchanged, and changes write `character.prerequisite_override` audit entries. Standalone owners follow the same level-up authorization gate.
- **Builder UI:** the feat picker exposes unmet feats to GMs with a note field and "Take with GM override"; selected/granted feats expose inline allow/update/remove controls; the Review ledger lists active overrides plus all blocking/warning checks.
- **Sheet ledger:** the sidebar `LegalityLedger` mirrors blocking issues, warnings, and active/stored overrides; Feats marks overridden feats with their note and waived prerequisites.
- **Spell state and reset:** shared `resetSpellUses` clears every spell-use counter and the cast ledger, restores focus, and resets daily item uses. Both builder Reset spell uses and the new sheet Reset spell uses use it; the sheet Spells tab shows cast-ledger count and retains per-cast Restore.
- **Residual:** the deeper multiclass dedication per-rank preparation/known-rank model remains a later candidate.
- **Coverage:** 4 new unit tests (1,158 total in 121 files), smoke override authorization/audit checks, and an isolated browser test covering builder picker override, Review ledger, sheet ledger/feat badge, and sheet reset clearing spell resources.
- **Status:** delivered on `dev` with `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` (84 tests) passing; pending explicit promotion to `master`.

## Sprint 11 - UVTT import (delivered 17 December 2026)

**Goal:** bring self-contained Universal VTT maps into the table without hand-drawing their grid, walls, doors, or lights.

- **Parser:** `parseUvtt` reads `.dd2vtt`, `.uvtt`, and `.df2vtt` JSON: grid resolution (`map_origin`, `map_size`, `pixels_per_grid`), embedded base64/data-URL map images (PNG/JPEG/WebP/GIF/AVIF up to 15 MB), `line_of_sight` and `objects_line_of_sight` wall polylines, `portals` as doors with open/closed state, `lights` as scene lights (range, intensity, ARGB/RGB color, shadows), and `environment` ambient/baked-lighting metadata. Limits: 500 wall segments, 200 lights; malformed items are skipped with warnings.
- **Preview and scene creation:** Scene Manager accepts a UVTT file, previews the embedded map with SVG wall/door/light overlays and stats/warnings, prefills name/grid/dimensions/offsets, uploads the extracted image plus thumbnail, and creates the scene with the GM's chosen options. Uploads default to a simple scene (embedded map + UVTT grid only); checkboxes opt into walls, doors, lights, file ambient light, walls/lighting layers with dynamic LOS, and wall movement collision, with preview overlays updating live and all features skippable.
- **Scene lights:** additive migration 69 adds `scenes.lights` default `'[]'`; serialization, create/patch/duplicate, campaign export/import, player snapshots, table/player map rendering, server player visibility, and cover/concealment include scene lights. Scene Edit shows the imported light count and can clear lights.
- **Coverage:** 7 unit tests in `tests/uvtt.test.ts` plus lighting/player-vision assertions (1,170 tests in 123 files), smoke checks for schema 69 and UVTT scene metadata persistence/player snapshot/duplicate/clear, and an isolated browser test that imports `tests/fixtures/uvtt-sample.dd2vtt`, verifies the simple default and option toggles/preview, creates both simple and fully enabled calibrated scenes, verifies canvas walls, and clears lights in Scene Edit (86 E2E tests). `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` pass.
- **Status:** delivered on `dev`; pending explicit promotion to `master`.

## Sprint 15 - Interop & portability (delivered 17 December 2026)

**Goal:** make heroes portable between Runehall, Pathbuilder, Foundry, and campaigns without weakening permissions or old tables.

- **Character exports:** authenticated `GET /api/characters/:id/export/runehall|pathbuilder|foundry` downloads use the saved server draft and campaign-aware context. The sheet Details tab exposes all three; builder Review exposes Pathbuilder and Foundry after saving. Pathbuilder export maps identity, level, boosts, class/heritage/background/feat-grant choices, feat slots, skills/lore, equipment/runes, details, money, and spontaneous/prepared/font/multiclass/innate/focus spell state back into a `{ success, build }` file that re-imports through `/api/characters/import/pathbuilder`; Foundry export emits a PF2e actor JSON document with derived math, inventory, embedded identity/feat/spell/equipment items, and a `flags.runehall` provenance envelope.
- **Move-campaign wizard:** the dashboard character cards and sheet Details tab open a two-step owner wizard. `POST /api/characters/:id/move-campaign` requires ownership, destination membership, and current `expectedRevision`, rejects stale revisions with 409, and validates the character against the destination campaign ruleset before saving. The moved character is recomputed under the destination campaign variants; source-campaign character/companion tokens are unlinked and unowned on the old maps, pending starts/initiative ownership are cleared, live source/target campaign and user-room events fire, and `character.move_campaign` is audit logged.
- **Compatibility:** no schema change (schema 71). Pathbuilder import also accepts the exported `"Equipped"` tag for generic gear.
- **Coverage:** 6 unit tests in `tests/interop.test.ts` (1,180 in 126 files), smoke export permission/round-trip and move-campaign success/failure/unlink/broadcast/audit checks, and two isolated browser tests for sheet downloads and the move wizard success/failure flow (90 E2E tests). `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` pass.
- **Status:** delivered on `dev`; pending explicit promotion to `master`. Sprint 16 remains.

## Sprint 16 - Accessibility, PWA & performance (delivered 17 December 2026)

**Goal:** make the table keyboard/screen-reader usable, resilient at 200% zoom and high contrast, installable with a safe offline shell, and cheaper to render on large maps.

- **Keyboard map:** the map viewport is a focusable `region` with hidden keyboard help. Tab reaches tokens; Enter/Space selects; arrow keys step the selected token one grid square when the viewer may move it, moving grouped/mounted followers and respecting map edges, props, walls/doors, and (for players) occupied squares with live-region and blocked-move announcements; the GM may stack tokens on occupied squares. Shift+arrows pan; `+`/`-` zoom; `0` fits; Escape clears selection/tools.
- **Screen-reader summary:** a hidden `Map summary` lists scene dimensions/grid, turn state, selection, and visible tokens with HP, AC (GM), conditions, group, and position; a polite live region announces count, selection, and turn changes. Hidden tokens/picks are filtered in player/preview views; the summary is shared by the GM table and player shell.
- **High contrast:** High contrast toggles appear in the app header, public headers, and player shell. `runehall:display:v1` stores high/normal/auto per browser; `auto` follows `prefers-contrast: more`. High-contrast tokens, focus rings, cards, dialogs, links, tokens, and forced-colors rules apply throughout.
- **200% zoom/reflow:** short/narrow effective viewports compact the campaign header and table chrome, make the GM toolbar one horizontally scrollable row instead of collapsing the map, account for collapsed party rail columns, and cap dialogs to the viewport. A 640x360 browser check covers horizontal overflow, visible map controls, and dialog bounds.
- **PWA cache:** an installable manifest with 192/512/maskable icons and production `/sw.js` precache the static shell, offline page, icons, manifest, and root HTML's hashed assets, then cache same-origin static assets at runtime. Service-worker requests never include `/api/`, `/uploads/`, `/socket.io`, or `/audio-library/`; `sw.js`, manifest, offline page, and app shell use `no-cache`, hashed assets `immutable`. Offline shell rendering is verified immediately after install and for a warmed lazy route.
- **Tiled maps:** maps split into 1024px scene-pixel tiles with 160px overscan; only visible tiles mount while panning/zooming, preserving built-in/uploaded filters and updating on viewport resize.
- **Compatibility:** no new migration was added by this sprint (schema was 71 at delivery; the later optional recovery-email change adds migration 72). Preferences and offline cache are browser-local; permissions, socket snapshots, and the manual-first boundary are unchanged.
- **Coverage:** 8 unit tests in `tests/a11y.test.ts` (1,190 in 127 files), Axe WCAG A/AA Playwright audit across public, table, dialog, high-contrast, and player-shell surfaces, isolated browser flows for keyboard map/summary/tiling, high contrast/200% zoom, phone-width public/journal/table/account overflow checks, and PWA cache/offline behavior (96 E2E tests), smoke PWA header checks, and `npm run benchmark`. `npm run check`, `npm run smoke`, `npm run simulate:campaign` (20 passed), `npm run benchmark`, and `npm run e2e` pass.
- **Status:** delivered on `dev`; pending explicit promotion to `master`. Sprint 17 optional host UX/security is deferred.

## Sprint 14 - Companion workspace (delivered 17 December 2026)

**Goal:** make animal companions, familiars, eidolons, and summons usable at the table as manual-first bookkeeping.

- **Editor/card:** add/edit/remove companions on the sheet Details tab with kind, level, HP, AC, notes, free-text commands, and optional bestiary statblock search; manual advancement only.
- **Rolls:** linked bestiary cards expose save/Perception/attack/damage/ability rolls through the normal chat roll pipeline and targeting metadata.
- **Token link:** migration 71 adds nullable `tokens.companion_id`; **Place token** creates an active-scene companion token for the GM or owning player; later sheet saves sync linked token name/HP/AC/statblock.
- **Coverage:** 1 unit test (1,174 in 125 files), smoke schema 71, and an isolated browser test covering add with Air Scamp, attack roll, linked token placement, and manual advancement sync (88 E2E tests).
- **Status:** delivered on `dev`; pending promotion. Sprint 16 remains.

## Sprint 13 - Session continuity & safety (delivered 17 December 2026)

**Goal:** keep the next session and its recap easy to coordinate without sending private safety notes off-device.

- **Schedule/RSVP:** migration 70 adds `campaign_schedule` and `campaign_schedule_rsvps`. GM schedules/clears next session (date, 15-720 minute duration, note); members RSVP yes/maybe/no; schedule is shared through details, table snapshot, export/import, and live `schedule:updated` socket broadcasts.
- **ICS/recap:** `schedule.ics` provides a UTC calendar event with escaped text, stable UID, and expected end; `recap` returns Markdown with next-session info and the chronological session log. Both download from the UI.
- **Local safety panel:** campaign header and player shell open a dialog whose pause reminder and private note live only in browser `localStorage` per campaign; nothing is uploaded, broadcast, or exported.
- **Coverage:** 3 unit tests in `tests/sessionSchedule.test.ts` (1,173 in 124 files), smoke permission/RSVP/ICS/recap/clear checks, and an isolated browser test covering GM scheduling, player RSVP live update, ICS/recap downloads, local safety persistence, and player-shell card (87 E2E tests). `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` pass.
- **Status:** delivered on `dev`; pending explicit promotion to `master`. Sprint 16 remains.

## Sprint 12 - Assistive combat (delivered 17 December 2026)

**Goal:** let a table choose between more assistive application from roll cards and keeping everything manual, without adding tactical enforcement.

- **Optional roll targeting:** sheet top-bar **Target** control opens an active-scene token picker with an explicit **Roll untargeted** option. Untargeted remains the default and one-click; a selected target is remembered across sheet overlay openings for the table session and attaches to attack, damage, and healing rolls. Server resolves targets to names and filters tokens the roller cannot see.
- **Roll metadata:** roll messages store optional targets, roll kind, and damage metadata (type/defense flags) only to prefill the GM dialog; nothing is inferred as hit/miss or damage.
- **GM apply dialog:** GM-only **Apply…** on roll cards supports damage/heal/condition with editable amount/type/material/defense flags or condition/value/round duration, target selection for targeted or untargeted cards, live preview, and explicit Confirm. Preview never mutates. Condition names are explicit GM input, not prose inference.
- **Server/undo:** GM-only `roll:apply` validates the roll message and campaign targets, reuses HP/damage-defense/condition/linked-token helpers, logs `campaign.roll_apply`, and offers a `table-effect` one-step undo snapshot with token timestamp and character revision guards. Undo restores both linked characters and unlinked tokens.
- **Manual boundary:** untargeted rolls, the token panel's manual damage/condition controls, monster-panel/dice-tray rolls, and manual target pick in the GM dialog all remain available. No automatic application, hit/miss, action economy, movement, or condition-duration enforcement was added.
- **Coverage:** 5 new unit tests (1,163 in 122 files), smoke coverage for target resolution/hidden filtering/untargeted rolls/player denial/preview/apply damage-heal-condition/undo/undo guard, and browser coverage for untargeted rolls, target picker → targeted roll, preview/cancel, confirm apply/undo, and untargeted-card target selection (85 E2E tests). `npm run check`, `npm run smoke`, `npm run simulate:campaign`, and `npm run e2e` pass.
- **Status:** delivered on `dev`; pending explicit promotion to `master`. Sprint 11 (UVTT import) remains pending.

## Sprint A - Table feel (delivered 18 December 2026)

**Goal:** make rolling and running the table feel responsive without adding enforcement.

- Non-modal dice reveal with a per-user setting (All / Quick / Only mine / Off), Nat 20/1 badges, and a queued-roll counter; crypto RNG, `d%`, tolerant parsing, and fortune/misfortune labels.
- Ctrl/Cmd+Z undo, confirmed Delete-key token removal, validated pointer and fog payloads, foes-first initiative ties, and phone-shell rolls with sheet metadata (Perception, MAP attacks, crit damage, all skills).
- **Status:** delivered on `dev`; pending explicit promotion to `master`.

## Sprint B part 1 - PF2e combat correctness (delivered 18 December 2026)

**Goal:** cover the PF2e table moments players reach for most, keeping the GM in control.

- Secret (blind) checks, Hero Point rerolls (server-spent, once per roll), damage/crit follow-up buttons on attack cards, per-die chips on roll cards.
- Recall Knowledge DCs on GM monster panels, elite/weak per encounter combatant, private GM token notes (migration 76), and a right-click token menu.
- **Manual boundary:** follow-ups and rerolls are explicit clicks; nothing applies damage, consumes actions, or decides hits on its own.
- **Status:** promoted to GitHub `master` on 19 December 2026; GitLab `master` follows through MR 15.

## Sprint B part 2 - Delay, Ready, and hazards (delivered 19 December 2026)

- PF2e Delay with Return (after the current creature, taking its initiative) and Ready as a turn-scoped marker; both are explicit clicks and nothing is enforced.
- Compendium hazards in the encounter builder with simple/complex XP; simple hazards are not placed, complex hazards launch hidden and roll Stealth for initiative. Migration 77.
- Evolution Feat picker keeps imported bonus feats; `summon:create` no longer depends on an ack callback.
- **Status:** delivered on `dev`; pending explicit promotion to `master`.

## Sprint C - Phone sheet v2 (delivered 19 December 2026)

- Interactive HP (damage, heal, temporary HP), conditions (add, raise/lower, remove), focus points, spell slots, and spell casting with attack and damage rolls on the phone play sheet.
- Revision-checked, serialized saves with conflict refresh; context refetch only on build changes.
- Spell-row and cast-option helpers shared with the full sheet (`sheet/sheetSpells.ts`).
- **Status:** delivered on `dev`; pending explicit promotion to `master`.

## Sprint E - Concurrency and performance (delivered 19 December 2026)

- Version-checked `initiative:update` and expectation-checked token HP/condition edits (refuse and resync instead of last write wins).
- Bounded prepared-statement cache; reentrant `transaction()` with savepoints.
- Campaign scene states loaded once per initiative broadcast and shared across players; parsed vision memoized per scene row.
- First `CharacterSheetView.tsx` split (`sheetParts.tsx`).
- **Follow-up:** split the sheet component body into per-tab components; split `socket.ts` by event family.
- **Status:** delivered on `dev`; pending explicit promotion to `master`.

## Sprint D - Design tokens (delivered 19 December 2026)

- Type scale (`--fs-NN`), named stacking layers (`--z-*`), and `--accent*` in place of `--gold*`, all with no visible change beyond about 0.5px of font-size snapping.
- **Follow-up:** add Playwright screenshot baselines, then adopt CSS `@layer` (done in Sprint F).
- **Status:** delivered on `dev`; pending explicit promotion to `master`.

## Sprint F - Visual baselines and cascade layers (delivered 19 December 2026)

- `npm run visual`: 14 per-platform screenshot baselines for CSS refactors.
- `@layer tokens, app, overrides` with all existing CSS in `app`; verified pixel-identical against the baselines.
- **Status:** delivered on `dev`; pending explicit promotion to `master`.

## Sprint G - Character sheet tab split (delivered 19 December 2026)

- Inventory, Spells, Feats, Details, and Status tabs moved to typed components in `sheet/tabs/`; `CharacterSheetView.tsx` is about 6.0k lines (from 8.4k before Sprint C).
- **Follow-up:** the Play tab and header could follow once their shared state is grouped.
- **Status:** delivered on `dev`; pending explicit promotion to `master`.

## Sprint H - Socket server split (delivered 19 December 2026)

- Token, scene, chat/dice, and initiative handlers moved from `socket.ts` to `src/server/socket/*Handlers.ts`, each taking an explicit `SocketHandlerContext`; `socket.ts` is about 2.9k lines (from 4.9k).
- **Follow-up:** shared helpers (roll posting, initiative broadcast, token lookups) could move out of `socket.ts` into their own modules, removing the import cycle between `socket.ts` and the handler modules.
- **Status:** delivered on `dev`; pending explicit promotion to `master`.

## Parallel tracks

### Legal & privacy

- Separate code/data/art licenses.
- Add exact ORC/OGL/CUP notices and preserve per-entry metadata.
- No Paizo art or AP text shipped.
- User-upload terms and takedown contact.
- Publish privacy/no-AI/no-telemetry.
- Get counsel review before public promotion or any monetization.

### Production

- GitLab CI or a pre-deploy gate.
- `dev → approval → master` promotion.
- Backup before deploy; restore drill; health verification.
- Keep the pre-migration snapshot and a rollback path.

### Documentation

- STATUS is current.
- Banner PLAN/ROADMAP/CAMPAIGN-READINESS/AUDIT* as historical.
- Fix README sheet tabs, condition ticking, builder chapters, licensing wording, and test-count snapshots.
- Add a docs index at `docs/README.md`.

## Deferred questions

These are not blocking Sprint 0/1; decide at the relevant gate:

- Demo visibility: public static showcase plus an account-gated playable import (decided).
- Backup retention and off-machine policy.
- Undo depth: one-step vs short stack.
- Player shell v1 tabs and editability.
- Safety panel contents.
- Companion types first.
- Whether to archive migration-58 data for old databases.
- GitLab CI required checks vs a pre-deploy script.

## What not to build

- A full Foundry-style rule-element interpreter or automation arms race.
- 3D/VR scenes.
- A paid content marketplace or creator economy.
- Native mobile apps before the player shell/PWA.
- Built-in voice/video.
- AI GM/generated content.
- Multi-system support.
- Per-seat monetization.
- Action-economy, movement, flanking, or forced-movement enforcement.

## Rules-page explainer (delivered 11 December 2026)

Requested 10 December 2026. Delivered after the sprint queue; accepted and merged to `dev` (`384acaa`).

- **How Runehall Works**
  - What is automated, what is partial, and what is deliberately manual.
  - Hotkeys and table controls.
  - Feature map: Table, Party, Journal, Settings, builder, sheet, library, player shell.
  - Semi-automated flows: start combat, initiative, Begin/End turn, End round, one-step undo.
  - The manual-first contract in plain language.
- **GM Tools & Powers**
  - Campaign permissions and roles.
  - Table/scene/map/encounter/session/invite/export controls.
  - Visibility, hidden tokens/scenes, secret rolls, and player-safe behavior.
  - What the GM can and cannot do, and which actions are table-trusted.
- **Acceptance:** discoverable from the Rules page, consistent with STATUS, and updated whenever a major table flow changes.

## Decision log

| Date | Decision | Rationale |
| --- | --- | --- |
| 2026-12-10 | Restore table-core depth; keep NPC/assets/session-zero/calendar/loot/shop/travel retired. | The table backend already exists; reopening the full campaign-management surface would dilute the manual-first four-tab product. |
| 2026-12-10 | Accounts only; no guest/display. | Simpler permissions, accountability, and security. Accept lower zero-friction onboarding. |
| 2026-12-10 | Dedicated logged-in player shell. | Players need phone/tablet access; a separate shell avoids making the GM desktop UI responsive. |
| 2026-12-10 | Hosted instance first; GitLab `master` production. | Current deployment reality; desktop launcher/managed hosting deferred. |
| 2026-12-10 | Free public, no monetization. | Avoids content-marketplace and paid-hosting licensing complexity. |
| 2026-12-10 | Campaign master + scene override map layers; custom maps off, built-in tactical maps on. | Custom maps often lack matching geometry; toggles are the safety valve. |
| 2026-12-10 | Keep the manual-first boundary; no tactical enforcement. | Preserves the product identity; assistive tools are still allowed. |
| 2026-12-10 | No AI by default, no telemetry. | Strongest trust position for this audience; avoids hallucination and privacy risk. |
| 2026-12-11 | Demo: public static showcase plus account-gated playable import. | Shows the product without guest access; campaign invites never grant guest access. |
| 2026-12-11 | Show the math in a dedicated sheet dialog; Remember rail in the sheet sidebar. | Keeps the sheet readable while making every number and manual effect discoverable. |
| 2026-12-11 | Player shell v1: Map / Sheet / Chat / Handouts; read-only sheet with roll actions. | Phone play needs map/chat/handouts; authoring stays on the desktop sheet. |
| 2026-12-11 | Include the built-in prop palette; defer uploaded prop art. | Ships usable map dressing without opening an asset-management surface. |
| 2026-12-11 | Rules explainer lives in Rules tabs, linked from Basics. | Keeps the contract and GM powers beside the reference material the table already uses. |
| 2026-12-16 | Public hosting moves to Oracle Cloud Infrastructure `runehallvtt.com` with a fresh public database and private OCI Object Storage backups via instance principal auth. | Keeps public traffic on the new domain within Always Free limits and avoids static storage keys or migrating home data. The legacy `runehall.cavillis.com` home instance stays untouched. |
| 2026-12-17 | Sprint 9 correctness gaps delivered on `dev`; promotion still requires explicit approval. | Closes Drained HP, Battle Medicine expiry, Stabilize cleanup, Encumbered visibility, and two-hand/Reflex sheet visibility with tests before any live deploy. |
| 2026-12-17 | Sprint 10 delivered on `dev`; GM prerequisite overrides are note-backed, GM-only for campaign characters, audited, and never bypass class access. | Keeps unstructured/story prerequisites table-trusted without hiding legality issues; spell reset now clears every tracked spell resource and cast-ledger entry. |
| 2026-12-17 | Sprint 12 delivered on `dev`; roll targeting is optional and untargeted remains default, while GM-confirmed roll-card apply supports damage/heal/condition with preview and one-step undo. | Lets a table prefer structured confirmation without forcing automation; hit/miss, prose interpretation, movement, and action economy stay manual, and the token panel's manual path is unchanged. |
| 2026-12-17 | Sprint 11 delivered on `dev`; UVTT uploads default to a simple map + grid, with walls, doors, lights, ambient light, advanced layers/LOS, and collision available as GM checkboxes. | Keeps scene upload simple for tables that do not want advanced layers while preserving the existing map-layer switches and manual collision default. |
| 2026-12-17 | Sprint 13 delivered on `dev`; next-session schedule/RSVP/ICS and recap export are shared table tools, while the safety panel is explicitly browser-local only. | Coordinates sessions without adding email/notification infrastructure or storing private safety notes on the server. |
| 2026-12-17 | Sprint 15 delivered on `dev`; Pathbuilder/Foundry exports are snapshots of the saved sheet, and moving a character is owner-only with destination ruleset validation and old-map token unlinking. | Keeps interop useful without letting exports bypass sheet permissions or letting a move leave live linked tokens, stale revisions, or out-of-scope options in a campaign. |
| 2026-12-17 | Sprint 16 delivered on `dev`; high contrast is browser-local (auto follows OS, explicit override persists), the PWA service worker caches only the static shell/assets, and map keyboard/tiling behavior stays client-side. | Improves accessibility and offline shell loading without caching private API/uploads/socket/audio traffic, sending preferences to the server, or changing the manual-first rules boundary. |
