# First campaign handoff guide

This is the short checklist for the friend hosting Runehall and for the GM running the first session.

## Host

1. Clone the public repository on a small Linux server with Docker and Docker Compose:

   ```bash
   git clone https://github.com/jaymoh2010-max/runehall.git
   cd runehall
   ```

2. Create the environment file and edit it:

   ```bash
   cp .env.example .env
   ```

   For an internet-facing server:

   - `BOOTSTRAP_TOKEN=<long random one-time setup token>`
   - `COOKIE_SECURE=0` temporarily for localhost/SSH-tunnel setup
   - `REGISTRATION_MODE=invite` (or `closed` once everyone has an account)
   - `TRUSTED_ORIGINS=https://your-domain.example`
   - Keep `RUNEHALL_BIND=127.0.0.1` so port 3001 is not public.

3. Prepare the persistent folders and start the stack:

   ```bash
   mkdir -p data/uploads backups
   sudo chown -R 1000:1000 data backups
   docker compose up -d --build
   curl http://127.0.0.1:3001/api/health
   ```

4. Create the **first account from the server itself or through an SSH tunnel**, using the
   `BOOTSTRAP_TOKEN`. That account becomes the instance administrator. Create it **before** exposing
   the site through the proxy, because the first account is always allowed.

5. Set `COOKIE_SECURE=1`, remove `BOOTSTRAP_TOKEN` from `.env`, and recreate the container. Then put
   Caddy or Nginx in front for HTTPS. Do **not** publish port 3001 directly to the internet.
   See [DEPLOY.md](DEPLOY.md) for ready-to-copy proxy examples.

6. Use **Admin → Hall controls** to create single-use registration invite codes for your friends,
   then take a backup before the first session:

   ```bash
   docker compose exec runehall npm run backup -- --keep 14
   ```

7. Schedule a daily backup on the host (cron, systemd timer, or Task Scheduler) and copy archives
   off the server. A backup that only lives on the same disk is not a backup.

## GM: campaign setup

1. Sign in and create a campaign from **My Campaigns**.
2. Choose the ruleset:
   - **Core Remastered** for a new group using Player Core / Player Core 2.
   - **Expanded Remastered** to include the wider local compendium.
   - **Legacy + Remastered** only if the table intentionally wants older content.
   - Under **Additional source packs**, opt into individual rulebooks, Lost Omens books, Adventure
     Paths, and adventures without expanding the whole ruleset. The catalog is grouped into
     **Rulebooks** (for example Impossible Magic, Guns & Gears, Dark Archive, Rage of Elements,
     Battlecry!, and Advanced Player's Guide), **Lost Omens** (for example Divine Mysteries,
     Tian Xia, Grand Bazaar, Cheliax, and Firebrands), **Adventure Paths** (for example Age of
     Ashes, Abomination Vaults, Strength of Thousands, Kingmaker, and Season of Ghosts), and
     **Adventures** (Standalone Adventures and Pathfinder Society). These add the shipped character
     options from those sources, including options published before the remaster, to your base
     ruleset. The GM can change them later under **Campaign → Settings**. Disabling a pack
     preserves existing character choices so players can review or replace them, and play
     continues: character saves still go through, with a private notice to the GM when a saved
     sheet uses options outside the current ruleset.
3. Advancement is manual. The GM grants levels from **Party** when the story calls for it. There is
   no XP tracking mode, XP ledger, or automatic level-up.
4. Open the invite dialog and copy the **campaign invite link**, QR code, or seven-character code.
5. If the hall is invite-only, an administrator can create a **single-use hall invite link** in the
   same dialog (or from **Admin → Hall controls**). Send it with the campaign link; the player
   creates an account and returns to the campaign automatically.
6. Tell players whether to build a character in Runehall or import a Pathbuilder 2e JSON export.
   Imported join requests wait in **Campaign → Settings → Join requests** for approval; the player
   sees the decision live.
7. New campaigns open on **Party** with the four-step setup checklist: invite players, create a
   character, set a mapped scene, and write a handout or session note.
8. Want to see a populated table first? Use **Try the demo campaign** on an empty My Campaigns page.

## Player: before session 1

1. Open the invite link, create an account or sign in, then choose:
   - **Create a new character**, or
   - **Import from Pathbuilder** and submit a JSON file or pasted JSON for GM approval, or
   - **Bring an existing character** if one is already in the library.
2. On a phone or tablet, open the **Player shell** button from the campaign header (or `/play/:id`).
   It gives you Map, read-only Sheet, Chat, and Handouts with pinch zoom and touch-sized controls.
   Use the full desktop sheet for editing.
3. Review the character in the builder. The Review step lists missing choices and warnings.
4. In **Equipment**, spend the 15 gp starting budget on gear, then use **Take remaining as coins** to
   carry unspent wealth. Imported characters keep their own purse and are not held to that budget.
5. If the character was imported, wait for the GM to approve it before play.

## GM: session 1 checklist

1. Open **Party**, click **Start session**, and confirm every approved character is present, at the
   expected level, and not marked **Needs choices**. Starting the session restores each character
   to 1 Hero Point. If a card is marked, the player can open **Edit** and the pinned checklist links
   to every unresolved chapter.
2. Open **Table**, pick or create a scene, and upload a map if needed.
3. In **Scene Edit** (or Campaign Settings for defaults), enable walls/doors, props, lighting/vision,
   and collision. The GM map toolbar then lets you draw walls and doors, place props from the palette,
   set token light/vision, and preview the table as a player. Multi-select tokens for bulk HP,
   conditions, visibility, lock, and delete.
4. Add character tokens from **Add token**, then place monsters from the bestiary.
5. Roll initiative when combat starts. The tracker keeps rounds and the current combatant.
   **End turn** resolves the outgoing combatant's persistent damage, round-based affliction timers,
   Frightened, and explicit round-duration conditions, then the incoming combatant's fast healing,
   regeneration, and dying recovery. A dying character with Hero Points pauses for a Heroic Recovery or
   recovery-check choice before the roll. **End round** uses the same pipeline. If the last advance was
   a mistake, the GM's initiative menu has **Undo end turn** (or **Undo end round**), which restores
   the affected HP, conditions, persistent damage, expired areas, and turn marker in one step. Rolls
   post to chat, and hidden-token results stay GM-only. Movement, action economy, hour/day condition
   durations, Stunned timing, and affliction stage effects remain manual. A condition applied to a PC
   token updates that player's sheet automatically.
6. Use **Table talk** for shared chat, **GM only** for whispered messages, and the dice tray's
   **Secret GM roll** toggle for private rolls. The two toggles are independent. On a character
   sheet, set a target DC/AC to see degrees of success, tick **Secret roll** for private checks, and
   use the attack row's **2nd**, **3rd**, and **Crit ×2** buttons for MAP and critical damage.
7. Use the **Soundtrack** panel to upload a track or add one from the bundled open-licensed music
   library (CC0 and CC BY 4.0).
   Players click **Join audio** once; they can leave audio locally without pausing the table. After
   a reload, the GM also gets **Join audio** when shared playback is already running.
8. Track HP and conditions on the character sheet. A direct HP correction applies
   dying/unconscious at 0 and wounded when the character is healed back above 0, without consuming
   temporary HP.
9. Record notes, handouts, and quests in **Journal**. Quests track status only; there is no quest XP
   reward. Mark handouts visible when players should see them.
10. Grant levels from **Party** when the story calls for it: **Grant level to party** advances
   everyone, and **Level up** on a card advances one character. No character levels up automatically.
   Players finish their new feat, skill, and spell choices in the builder, which still supports
   planning through level 20.
11. Before ending the night, open **Party**, click **End session**, write the recap, and take a backup.

## Known limits worth telling the table

- The builder is strong but not every feat, spell, or item effect is automated. Read the effect and
  apply manual bonuses when needed.
- Advancement is manual. There is no XP tracking, XP ledger, or Golarion calendar/time-control UI in
  the current build. Use the session log and table notes for campaign bookkeeping.
- Spell heightening/cast-time spending and the common Heal/Harm/Force Barrage action variants are
  automated. On **End turn**, Runehall rolls persistent damage, advances round-based affliction
  onset/interval/maximum durations, ticks Frightened and explicit round durations, and applies
  fast healing/regeneration and dying recovery for linked characters and unlinked tokens. A dying
  character with Hero Points gets an in-table Heroic Recovery or recovery-check prompt before the
  roll. Other action variants, hour/day condition durations, Stunned timing, affliction stage
  effects, non-round affliction intervals, arbitrary turn prose, and forced movement remain manual.
  The sheet can still roll affliction saves by hand. The builder review shows validation errors it
  can detect, but not every missing situational bonus.
- Only Pathbuilder imports go through the GM approval queue. A player who joins without a character
  can create one directly in the campaign; the GM should check the Party tab before play.
- The character sheet autosaves after a short delay. Wait for the saved indicator before immediately
  leaving the sheet.
- The soundtrack is one shared track list, not per-player playlists. Sync is on play/pause/track
  change and is not sample-accurate.
- Campaign exports are portable. Use **Export with files** for a self-contained archive that embeds uploaded images and audio; a plain JSON export references assets in `data/uploads` instead. For a full machine move including the database, use the backup archive.
- Password recovery is local-shell only; there is no email reset provider yet. Accounts may optionally store a private recovery email in Account Settings for future use. Use `docker compose exec runehall npm run reset-password -- --username <name>` if the admin loses access.

## Emergency commands

```bash
docker compose logs -f runehall
docker compose exec runehall npm run backup -- --keep 14
docker compose exec runehall npm run restore-drill
docker compose restart runehall
```

For public production updates on Oracle (`runehallvtt.com`), use
[HOME-SERVER.md](HOME-SERVER.md): deploy reviewed `master` commits only after
explicit approval, with a pre-deploy backup, health check, and rollback plan.
The optional tagged `npm run deploy -- --tag <release-tag> --yes` path remains
for the separate staged/tagged workflow described there.
