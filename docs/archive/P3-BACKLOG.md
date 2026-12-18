# P3 backlog

This is the working list for post-P2 work. The source findings are in
`docs/archive/AUDIT-4.md`; keep this file current when a batch ships.

## Inventory and consumable lifecycle (Done)

| Item | Status | Notes |
| --- | --- | --- |
| Bomb and ammunition consumption | Done | Bomb attacks consume one from their own stack; ranged attacks offer an ammunition selector and consume one per attack. Bundle sizes and per-bundle pricing remain manual. |
| Limited-use stack merging | Done | Daily/staff pools add their caps and spent uses; multi-use consumables pool remaining uses into one container. Transfer and normalization share the same merge helper. |
| Staff daily reset | Done | Staff base charges are stored separately; a long rest discards extra expended-slot charges and leaves the base pool empty until preparation. |
| Item transfers and custom items | Done | The sheet has a Give modal; the server copies custom-item definitions to the receiver and removes the source definition when the stack is gone. |

## Affliction and poison picker (Done)

| Item | Status | Notes |
| --- | --- | --- |
| Compendium affliction picker | Done | The sheet searches published poisons, diseases, and curses, then prefills DC, save, onset, interval, duration, stages, and source. |
| Poison item link | Done | Poison-trait inventory items expose a Track action that opens the picker with the item name. |
| Source link | Done | Tracked compendium afflictions store `sourceId` and link back to the library entry. Stage effects remain manual. |

## Live rune lifecycle (Done)

| Item | Status | Notes |
| --- | --- | --- |
| Equipment etch/detach | Done | The sheet lists matching rune items from the pack, consumes one on etch, and returns it on detach. |
| Fundamental replacement | Done | Etching a higher potency rune returns the replaced fundamental rune to the pack. |
| Slot validation | Done | Property runes require an open potency slot; reducing potency cannot strand existing property runes. |
| Runesmith etch/re-etch | Done | The sheet can etch a new base rune or replace an etched rune from the repertoire, resetting its target and diacritic. |

## Operational hardening (Done)

| Item | Status | Notes |
| --- | --- | --- |
| Migration history verification | Done | Migration 59 stores a SHA-256 checksum; the runner rejects reused version names or edited SQL before applying anything. |
| Audio bookkeeping | Done | Audio upload writes the asset and track rows in one transaction; delete commits row changes before removing the backing file. |
| Restore server check | Done | Each probe host is checked three times with a 1.5-second timeout before restore proceeds. |

## Trust model (Done)

| Item | Status | Notes |
| --- | --- | --- |
| Character duplication | Done | Full-copy duplication is the documented decision: the owner or campaign GM may copy a campaign character with its gear and coins. The dashboard confirms the copy, and campaign duplicates write an audit entry. |
| Manual quantity edits | Done | The sheet's +/- controls are accepted manual adjustments and do not charge coins. The purchase route still enforces price and ruleset legality, and the UI labels the difference. |
| Boundary documentation | Done | `docs/TRUST-MODEL.md` records what the server enforces, what the table is trusted to do, and what untrusted hosting would require. |

## Large campaign imports (Done)

| Item | Status | Notes |
| --- | --- | --- |
| Import rate limit | Done | Campaign imports are limited to 5 per IP per 10 minutes by default (`IMPORT_RATE_LIMIT_MAX` / `IMPORT_RATE_LIMIT_WINDOW_MS`); the existing behavior is now documented. |
| Bounded archive | Done | The route uses `CAMPAIGN_IMPORT_MAX_MB` (default 128 MB) and returns a clear 413; the 50 MB embedded-asset cap is unchanged. |
| Preflight validation | Done | Format, version, row counts, and embedded-asset sizes are checked before the transaction opens or any file is written. |
| Synchronous decision | Done | Imports stay a single synchronous transaction for the local-first target table. Slow imports record their duration in the audit log and emit a warning. |

## Remaining P3 work

No open P3 batches. Further work is optional hardening or new product scope.

Before starting a batch, check `git worktree list` and open branches so two
sessions do not edit the same sheet or rules files concurrently.
