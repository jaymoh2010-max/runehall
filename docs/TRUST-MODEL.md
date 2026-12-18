# Trust model

Runehall is a table aid for a group that already trusts each other and a host
who controls the server and database. It optimizes for low friction at the
table, not for competitive anti-cheat. The server enforces structure and
permissions; the table is trusted to keep its own books honest.

This page records the boundary so a new feature does not quietly become an
enforcement mechanism, and so a table can see what it is choosing to trust.

## What the server enforces

- Account, session, campaign membership, GM/player, and character ownership
  permissions.
- Campaign roles for level advancement, awards, imports, journal visibility,
  scene management, and settings.
- Item legality for the campaign ruleset, stack limits, and the stored summary
  and derived state.
- Coin cost when an item is bought through the gear browser's purchase route.
- Source ownership, available stack, and available coins when a character
  gives an item or coins to another campaign character.
- Optimistic revisions on character saves, so two editors do not silently
  overwrite each other.
- Upload type, size, dimension, quota, and campaign access checks.
- Schema migration names and checksums, so a database from another branch or an
  edited migration is refused instead of being silently changed.
- GM-only roll-card effects: players can attach only target tokens they can see
  to their own rolls, cannot preview or apply effects, and the GM's apply
  action validates the roll message, target tokens, effect fields, and undo
  guards before changing HP or conditions.

## What the table is trusted to do

- Edit the character sheet, including HP, conditions, currency, inventory
  quantities, equipped/invested flags, and other play state. A save replaces
  the stored draft even when the campaign's ruleset or source packs no longer
  cover a selected option (a player save posts a private notice to the GM); the
  server recalculates the summary and derived state but does not audit or
  reject ordinary stat changes.
- Use the inventory **+/-** controls as manual adjustments. They do not charge
  or refund coins. Buying through the gear browser does enforce the listed
  price, and selling applies the usual half-price value in the sheet.
- Duplicate a character they own, or any campaign character if they are that
  campaign's GM. A duplicate is a full copy into the same campaign, including
  gear, coins, custom items, and play state.
- Award treasure as the GM, and grant gear from a character sheet. Player
  grants and purse edits post a private chat notice to the GM. These are table
  decisions, not a server-side economy.

## Decisions

### Character duplication is a full copy

Duplication is a convenience for backups, variants, and bringing a new
character in without rebuilding it. It is intentionally **not** a build
template and **not** GM-only:

- The owner or the campaign GM may duplicate.
- The copy joins the same campaign and keeps the source's gear and coins.
- The dashboard asks for confirmation before copying a campaign character and
  says that gear and coins are kept.
- Duplicating a campaign character writes a `character.duplicate` audit entry
  with the source, the copy, the number of inventory stacks, and the copied
  coin value. Audit writes are best-effort and are not a security boundary.

A table that treats campaign wealth as competitive can keep free grants off,
avoid duplicating campaign characters, and review the audit log. A future
untrusted-hosting mode would need a server-side economy ledger and a
template-only duplicate mode; that is not the current product.

### Inventory quantity edits are manual

The sheet's **+/-** controls are for loot, rewards, crafting, consumables,
corrections, and other table bookkeeping. Routing every increase through the
purchase endpoint would break those flows, and diffing every saved draft to
infer a purchase would be an anti-cheat feature the product does not promise.

The purchase route remains the priced path: it checks coins and rejects items
that are not available under the campaign ruleset. The sheet labels the manual
controls and explains that they do not charge coins, so the behavior is
visible rather than surprising. The gear browser's **Grant** button is the
explicit free-item path for items the GM says the character found; when a
player uses it, the server posts a GM-only chat notice so the GM can review it.

### Campaign content scope does not block character saves

Disabling a source pack or narrowing a campaign ruleset preserves existing
character choices and play state. A character save from the sheet or Status tab
still succeeds when selected options fall outside the current scope, so
gameplay is not interrupted mid-session. The saved summary counts those
out-of-scope options as validation errors for the Party **Needs choices**
indicator, and a player save posts one GM-only chat notice per distinct
conflict (the GM's own saves do not). Direct joins, Pathbuilder imports,
move-campaign, purchases, and gear grants still check campaign content scope.

## Accountability

The admin audit log records security-relevant actions, including campaign
changes, awards, transfers, campaign character duplication, character campaign
moves, and GM prerequisite overrides. It has retention controls and CSV export.
It is an accountability aid, not a prevention mechanism: a trusted player can
still edit their own sheet, and the host can still change the database
directly.

### GM prerequisite overrides

A campaign GM can record a note-backed prerequisite override on a feat in the
builder. The override waives the feat's mechanical prerequisites, including
table-verification warnings, and appears in the builder Review ledger, the
sheet Rules ledger, and the Feats tab. It never bypasses class or archetype
access restrictions. Players cannot add, change, or remove overrides for a
campaign character, but a player save that leaves the existing override map
unchanged is accepted. Override changes are audited as
`character.prerequisite_override`, and standalone characters follow the same
owner-controlled gate as level advancement.

### Roll-card effects are assistive, GM-confirmed, and undoable

Roll targeting is optional: untargeted rolls remain the default, and a table
can ignore roll-card application entirely and keep using the token panel's
manual damage and condition controls. When the GM chooses to use the card's
**Apply…** dialog, the server calculates a preview without mutating anything;
nothing changes until the GM explicitly confirms. Damage, healing, and
conditions are the only supported effects. Hit/miss, damage outcomes, prose
condition extraction, action economy, movement, and condition-duration
enforcement remain manual table decisions.

The server validates that the card is a roll in that campaign, that targets are
campaign tokens (rejecting duplicate linked-character targets), and that only
the GM can preview or apply. Accepted effects reuse the same HP, damage-defense,
condition, and linked-token sync helpers as manual edits, write a
`campaign.roll_apply` audit entry, and offer the one-step GM undo slot. Undo
refuses instead of overwriting a token or character that changed after the
apply. Roll-card application is convenience bookkeeping, not a claim that the
server validated the table's ruling.

### Browser-local accessibility preferences and PWA cache

High-contrast preference lives in browser `localStorage` (`runehall:display:v1`)
and is never sent to the server, broadcast, exported, or included in campaign
archives. `auto` follows the operating system's `prefers-contrast` setting; an
explicit high or normal choice overrides it for that browser.

The production service worker caches only the static app shell (the shell
document, offline page, manifest, icons, and same-origin hashed/static assets)
so the installed app can open without a network connection. It deliberately
never handles or caches `/api/`, `/uploads/`, `/socket.io`, or
`/audio-library/` traffic. The offline shell is presentation only: authenticated
table state still comes from live API/socket snapshots, and offline table edits
stay blocked behind the existing offline guard. Service-worker registration is
production-only, and source/development sessions do not install it.

Map keyboard controls, screen-reader summaries, tiling, and 640x360/200% reflow
are client-side presentation layers. Keyboard token moves use the same
permission, visibility, grid, collision, mount, and socket rules as pointer
moves and add no new tactical enforcement or automation.

### UVTT map imports are table-supplied geometry

Universal VTT import parses the uploaded file in the browser and sends the
extracted image plus any normalized walls, doors, and scene lights the GM
chooses to include through the normal GM-only scene-creation path. Uploads
start simple with just the map image and calibrated grid; walls, doors, lights,
ambient light, advanced layers/line-of-sight, and wall collision are opt-in
checkboxes. The server validates image type/size, geometry limits, and field
shapes, but it does not certify the map's licensing or the tactical correctness
of its walls, doors, or lights; those remain table decisions. Imported data
stays behind the campaign/scene map-layer switches: turning off walls or
lighting keeps the stored geometry inert, and collision stays off until the GM
enables it. Hidden-scene and player-vision filtering still applies on the
server.

### Safety notes and scheduling are table-facing, not enforcement

Next-session schedule and RSVP data are shared with campaign members and included
in campaign export/import so a table can coordinate sessions. They are simple
planning fields, not reminders or attendance enforcement. The safety panel is
deliberately local-only: its pause reminder and private note live in the
player's browser storage, never reach the server or other players, and are not
included in exports. Tables that need formal safety tooling should still agree
on their own out-of-band process.

### Character exports are snapshots; moves unlink old-map tokens

Character export routes use the saved server draft and the same `canView`
permission as the sheet; they do not export browser-local safety notes or
accept a client-supplied draft. The Runehall JSON is the complete supported
Runehall character format. Pathbuilder and Foundry exports are convenience
snapshots: Runehall maps the fields those formats can carry (Pathbuilder import
still reports anything it cannot resolve rather than guessing, and Foundry
carries a `flags.runehall` envelope for provenance and state without a native
Foundry field).

Moving a character between campaigns is owner-only. The server requires
membership in the destination campaign, the character's current revision, and
passes the draft through the destination campaign's content/ruleset validator
before saving. The move is audit logged as `character.move_campaign`. Tokens
linked to that character or its companions in the source campaign are unlinked
and unowned (they stay as ordinary tokens on the old maps), matching pending
starts and initiative ownership are cleared, and both campaigns receive live
updates. This is campaign bookkeeping, not movement or combat enforcement.

## Stricter hosting

If Runehall is ever offered to untrusted players, the following would need to
change before that promise is honest:

- Move currency and inventory mutations behind narrow server endpoints with a
  ledger, instead of saving the whole draft.
- Make duplication a template copy that clears campaign membership, inventory,
  and currency by default.
- Add a server-side review queue or diff for unusual sheet changes.
- Separate the host role from campaign GM so a server operator is not silently
  also the table's referee.

Until then, use Runehall with a group you trust, keep backups, and treat the
audit log as a record rather than a guard.
