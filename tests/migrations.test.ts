import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { migrations } from "../src/server/migrations";
import { applyMigrationsTo } from "../src/server/migrate";
import { isAudioMood } from "../src/shared/audio";

const temporaryDirectories: string[] = [];

function temporaryDatabase(): { directory: string; db: DatabaseSync; file: string } {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "runehall-migration-"));
  temporaryDirectories.push(directory);
  const file = path.join(directory, "runehall.db");
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);
  return { directory, db, file };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("migrations", () => {
  it("is append-only, ordered, and uniquely numbered", () => {
    const versions = migrations.map((migration) => migration.version);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions).toEqual(Array.from({ length: versions.length }, (_, index) => index + 1));
  });

  it("expands the bundled music library without losing pre-existing rows", () => {
    const { db } = temporaryDatabase();
    for (const migration of migrations.filter((entry) => entry.version <= 67)) {
      db.exec(migration.sql);
    }
    db.prepare(
      `INSERT INTO audio_library_tracks
       (id, title, mood, url, mime_type, size, author, license, source_url, sort_order)
       VALUES ('lib:custom-row', 'Custom Row', 'battle', '/audio-library/five-armies.ogg',
               'audio/ogg', 1, 'Table', 'CC0 1.0', '', 999)`
    ).run();

    const migration = migrations.find((entry) => entry.version === 68);
    expect(migration).toBeDefined();
    db.exec(migration!.sql);

    const rows = db.prepare("SELECT * FROM audio_library_tracks").all() as {
      id: string;
      mood: string;
      url: string;
      mime_type: string;
      size: number;
      author: string;
      license: string;
      source_url: string;
    }[];
    expect(rows.length).toBeGreaterThanOrEqual(55);
    expect(rows.some((row) => row.id === "lib:custom-row")).toBe(true);
    expect(rows.find((row) => row.id === "lib:dark-cavern-ambient")?.mood).toBe("caverns");
    expect(rows.find((row) => row.id === "lib:a-new-town")?.mood).toBe("town");
    const moods = new Set(rows.map((row) => row.mood));
    expect(moods).toEqual(
      new Set([
        "battle",
        "intense",
        "ambush",
        "exploration",
        "travel",
        "town",
        "tavern",
        "relaxing",
        "mystery",
        "caverns",
      ])
    );
    for (const row of rows) {
      expect(isAudioMood(row.mood), row.id).toBe(true);
      if (row.license === "CC BY 4.0") {
        expect(row.author, row.id).not.toBe("");
        expect(row.source_url, row.id).toMatch(/^https:\/\//);
      }
      if (row.id === "lib:custom-row") continue;
      const filename = row.url.replace("/audio-library/", "");
      const filePath = path.resolve("public", "audio-library", filename);
      expect(fs.existsSync(filePath), row.id).toBe(true);
      expect(fs.statSync(filePath).size, row.id).toBe(row.size);
    }
    db.close();
  });

  it("upgrades v61 without deleting legacy campaign data", () => {
    const { db } = temporaryDatabase();
    for (const migration of migrations.filter((entry) => entry.version <= 61)) {
      db.exec(migration.sql);
    }

    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("usr_legacy", "legacy", "Legacy GM", "hash", 1);
    db.prepare(
      `INSERT INTO campaigns
       (id, name, description, gm_id, invite_code, ruleset, xp_mode, advancement_speed,
        world_year, world_month, world_day, created_at, updated_at, last_played_at)
       VALUES (?, ?, '', ?, ?, 'core', 'xp', 'fast', 4726, 6, 15, 1, 1, 1)`
    ).run("camp_legacy", "Legacy Campaign", "usr_legacy", "LEGACY1");
    db.prepare(
      `INSERT INTO xp_awards (id, campaign_id, actor_id, kind, amount, reason, recipient_count, created_at)
       VALUES (?, ?, ?, 'quest', 40, 'Old reward', 4, 1)`
    ).run("xpa_legacy", "camp_legacy", "usr_legacy");
    db.prepare(
      `INSERT INTO journal_entries
       (id, campaign_id, title, content, visible, kind, attachments, quest_status, quest_xp,
        quest_rewarded_at, created_by, created_at, updated_at)
       VALUES (?, ?, 'Old quest', '', 1, 'handout', '[]', 'completed', 40, 1, ?, 1, 1)`
    ).run("journal_legacy", "camp_legacy", "usr_legacy");
    db.prepare(
      `INSERT INTO campaign_requests
       (id, campaign_id, character_id, kind, title, detail, note, payload, status, player_id,
        gm_note, resolved_by, created_at, resolved_at)
       VALUES (?, ?, NULL, 'journal', 'Old request', '', '', '{}', 'pending', ?, '', NULL, 1, NULL)`
    ).run("request_legacy", "camp_legacy", "usr_legacy");

    for (const migration of migrations.filter((entry) => entry.version >= 62)) {
      db.exec(migration.sql);
    }

    const campaign = db
      .prepare(
        "SELECT xp_mode, advancement_speed, world_year, world_month, world_day FROM campaigns WHERE id = ?"
      )
      .get("camp_legacy") as {
      xp_mode: string;
      advancement_speed: string;
      world_year: number;
      world_month: number;
      world_day: number;
    };
    expect(campaign).toEqual({
      xp_mode: "xp",
      advancement_speed: "fast",
      world_year: 4726,
      world_month: 6,
      world_day: 15,
    });
    expect(
      (db.prepare("SELECT COUNT(*) AS count FROM xp_awards").get() as { count: number }).count
    ).toBe(1);
    expect(
      (db.prepare("SELECT COUNT(*) AS count FROM campaign_requests").get() as { count: number })
        .count
    ).toBe(1);
    expect(
      (
        db
          .prepare("SELECT quest_xp, quest_rewarded_at FROM journal_entries WHERE id = ?")
          .get("journal_legacy") as { quest_xp: number; quest_rewarded_at: number | null }
      ).quest_xp
    ).toBe(40);
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'campaign_sessions'"
        )
        .get()
    ).toBeTruthy();
    db.close();
  });

  it("backfills map layers for scenes created before advanced layers", () => {
    const { db } = temporaryDatabase();
    for (const migration of migrations.filter((entry) => entry.version <= 64)) {
      db.exec(migration.sql);
    }
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("usr_layers", "layers", "Layers GM", "hash", 1);
    db.prepare(
      `INSERT INTO campaigns
       (id, name, description, gm_id, invite_code, ruleset, xp_mode, advancement_speed,
        world_year, world_month, world_day, created_at, updated_at, last_played_at)
       VALUES (?, ?, '', ?, ?, 'core', 'xp', 'fast', 4726, 6, 15, 1, 1, 1)`
    ).run("camp_layers", "Layer Campaign", "usr_layers", "LAYERS1");
    db.prepare(
      `INSERT INTO scenes
       (id, campaign_id, name, image_url, width, height, grid_size, grid_offset_x, grid_offset_y,
        fog_enabled, fog_revealed, walls, los_enabled, wall_collision, ambient_light, vision_scope,
        props, prop_collision, created_at, updated_at)
       VALUES (?, ?, ?, NULL, 1600, 1000, 70, 0, 0, 1, '[]', ?, 1, 1, 'dim', 'per-player', ?, 1, 1, 1)`
    ).run(
      "scene_layers",
      "camp_layers",
      "Old vault",
      '[{"id":"wall1","x1":10,"y1":10,"x2":100,"y2":10,"type":"wall","hidden":false}]',
      '[{"id":"prop1","name":"Crate","x":300,"y":300,"width":70,"height":70,"rotation":0,"visible":true,"locked":false}]'
    );
    db.prepare(
      `INSERT INTO scenes
       (id, campaign_id, name, image_url, width, height, grid_size, grid_offset_x, grid_offset_y,
        fog_enabled, fog_revealed, walls, created_at, updated_at)
       VALUES (?, ?, ?, NULL, 1600, 1000, 70, 0, 0, 0, '[]', ?, 1, 1)`
    ).run(
      "scene_wall_only",
      "camp_layers",
      "Wall only",
      '[{"id":"wall2","x1":20,"y1":20,"x2":80,"y2":20,"type":"wall","hidden":false}]'
    );
    db.prepare(
      `INSERT INTO scenes
       (id, campaign_id, name, image_url, width, height, grid_size, grid_offset_x, grid_offset_y,
        fog_enabled, fog_revealed, created_at, updated_at)
       VALUES (?, ?, ?, NULL, 1600, 1000, 70, 0, 0, 0, '[]', 1, 1)`
    ).run("scene_simple", "camp_layers", "Simple scene");
    db.prepare(
      `INSERT INTO tokens (id, scene_id, name, x, y, light_radius, updated_at, created_at)
       VALUES ('token_light', 'scene_simple', 'Lantern', 10, 10, 20, 1, 1)`
    ).run();

    for (const migration of migrations.filter((entry) => entry.version >= 65)) {
      db.exec(migration.sql);
    }

    const rows = db
      .prepare("SELECT id, walls, props, map_layers FROM scenes ORDER BY id")
      .all() as { id: string; walls: string; props: string; map_layers: string | null }[];
    const oldVault = rows.find((row) => row.id === "scene_layers")!;
    const wallOnly = rows.find((row) => row.id === "scene_wall_only")!;
    const simpleScene = rows.find((row) => row.id === "scene_simple")!;
    expect(JSON.parse(oldVault.map_layers!)).toEqual({
      walls: true,
      props: true,
      lighting: true,
      collision: true,
    });
    expect(JSON.parse(wallOnly.map_layers!)).toEqual({
      walls: true,
      props: false,
      lighting: true,
      collision: false,
    });
    expect(JSON.parse(oldVault.walls)).toHaveLength(1);
    expect(JSON.parse(oldVault.props)).toHaveLength(1);
    expect(JSON.parse(simpleScene.map_layers!)).toEqual({
      walls: false,
      props: false,
      lighting: true,
      collision: false,
    });
    db.close();
  });

  it("backfills a unique pointer color for every existing campaign member", () => {
    const { db } = temporaryDatabase();
    for (const migration of migrations.filter((entry) => entry.version <= 60)) {
      db.exec(migration.sql);
    }
    for (const [index, name] of ["gm", "ada", "nym"].entries()) {
      db.prepare(
        "INSERT INTO users (id, username, display_name, password_hash, avatar_url, created_at) VALUES (?, ?, ?, ?, NULL, ?)"
      ).run(`usr_${name}`, name, name, "hash", index + 1);
    }
    db.prepare(
      "INSERT INTO campaigns (id, name, description, gm_id, invite_code, ruleset, xp_mode, created_at, updated_at, last_played_at) VALUES (?, ?, '', ?, ?, 'core', 'milestone', ?, ?, ?)"
    ).run("camp_color", "Color Campaign", "usr_gm", "COLOR1", 10, 10, 10);
    db.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'gm', 1)"
    ).run("camp_color", "usr_gm");
    db.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'player', 2)"
    ).run("camp_color", "usr_ada");
    db.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'player', 3)"
    ).run("camp_color", "usr_nym");

    const migration = migrations.find((entry) => entry.version === 61);
    expect(migration).toBeDefined();
    db.exec(migration!.sql);

    const rows = db
      .prepare("SELECT user_id, color FROM campaign_members ORDER BY joined_at")
      .all() as { user_id: string; color: string }[];
    expect(rows.map((row) => row.color)).toEqual(["#8b6cf6", "#35b9a6", "#e9b23c"]);
    db.close();
  });

  it("upgrades an existing v10 database and promotes the oldest account to admin", () => {
    const { db } = temporaryDatabase();
    const before = migrations.filter((migration) => migration.version <= 10);
    for (const migration of before) db.exec(migration.sql);

    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run("usr_first", "first", "First User", "hash", null, 1_000);
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run("usr_second", "second", "Second User", "hash", null, 2_000);

    const migration = migrations.find((entry) => entry.version === 11);
    expect(migration).toBeDefined();
    db.exec(migration!.sql);

    db.prepare(
      "INSERT INTO campaigns (id, name, description, gm_id, invite_code, ruleset, xp_mode, created_at, updated_at, last_played_at) VALUES (?, ?, '', ?, ?, 'core', 'milestone', ?, ?, ?)"
    ).run("camp_one", "Test Campaign", "usr_first", "TESTCODE", 1_000, 1_000, 1_000);
    db.prepare(
      "INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at) VALUES (?, ?, NULL, ?, '{}', NULL, ?, ?)"
    ).run("char_one", "usr_first", "Test Hero", 1_000, 1_000);

    const revisionMigration = migrations.find((entry) => entry.version === 12);
    expect(revisionMigration).toBeDefined();
    db.exec(revisionMigration!.sql);

    const campaignRevision = db
      .prepare("SELECT revision FROM campaigns WHERE id = ?")
      .get("camp_one") as { revision: number };
    const characterRevision = db
      .prepare("SELECT revision FROM characters WHERE id = ?")
      .get("char_one") as { revision: number };
    expect(campaignRevision.revision).toBe(0);
    expect(characterRevision.revision).toBe(1);

    const templateMigration = migrations.find((entry) => entry.version === 13);
    expect(templateMigration).toBeDefined();
    db.exec(templateMigration!.sql);
    const sceneColumns = db.prepare("PRAGMA table_info(scenes)").all() as { name: string }[];
    expect(sceneColumns.map((column) => column.name)).toContain("templates");
    for (const migration of migrations.filter((entry) => entry.version >= 14)) {
      db.exec(migration.sql);
    }
    const sceneColumnsAfter = db.prepare("PRAGMA table_info(scenes)").all() as {
      name: string;
    }[];
    expect(sceneColumnsAfter.map((column) => column.name)).toContain("thumbnail_url");
    const tablesAfterAssets = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    expect(tablesAfterAssets.map((table) => table.name)).toContain("uploaded_assets");
    expect(tablesAfterAssets.map((table) => table.name)).toContain("campaign_sessions");
    // Retired tables stay in place; upgrades must not destroy archive rows.
    expect(tablesAfterAssets.map((table) => table.name)).toContain("campaign_requests");
    const tokenColumns = db.prepare("PRAGMA table_info(tokens)").all() as {
      name: string;
    }[];
    expect(tokenColumns.map((column) => column.name)).toContain("encounter_id");
    expect(tokenColumns.map((column) => column.name)).toContain("turn_effects");
    expect(tokenColumns.map((column) => column.name)).toContain("mounted_on_id");
    const npcColumns = db.prepare("PRAGMA table_info(campaign_npcs)").all() as {
      name: string;
    }[];
    expect(npcColumns.map((column) => column.name)).toContain("faction_id");
    expect(npcColumns.map((column) => column.name)).toContain("visible");
    expect(npcColumns.map((column) => column.name)).toContain("secrets");
    expect(npcColumns.map((column) => column.name)).toContain("kind");
    expect(npcColumns.map((column) => column.name)).toContain("complexity");
    expect(npcColumns.map((column) => column.name)).toContain("trigger");
    expect(npcColumns.map((column) => column.name)).toContain("disable_text");
    expect(npcColumns.map((column) => column.name)).toContain("routine");
    const campaignColumns = db.prepare("PRAGMA table_info(campaigns)").all() as {
      name: string;
    }[];
    expect(campaignColumns.map((column) => column.name)).toContain("advancement_speed");
    expect(campaignColumns.map((column) => column.name)).toContain("xp_mode");
    expect(campaignColumns.map((column) => column.name)).toContain("world_year");
    expect(campaignColumns.map((column) => column.name)).toContain("free_archetype");
    expect(campaignColumns.map((column) => column.name)).toContain("automatic_bonus_progression");
    expect(campaignColumns.map((column) => column.name)).not.toContain("settlement_level");
    expect(campaignColumns.map((column) => column.name)).not.toContain("shop_mode");

    const columns = db.prepare("PRAGMA table_info(users)").all() as { name: string }[];
    expect(columns.map((column) => column.name)).toContain("is_admin");
    expect(columns.map((column) => column.name)).toContain("disabled_at");
    expect(columns.map((column) => column.name)).toContain("disabled_reason");
    const loginSessionColumns = db.prepare("PRAGMA table_info(sessions)").all() as {
      name: string;
    }[];
    expect(loginSessionColumns.map((column) => column.name)).toContain("user_agent");
    expect(loginSessionColumns.map((column) => column.name)).toContain("ip");
    expect(loginSessionColumns.map((column) => column.name)).toContain("last_seen_at");

    const first = db.prepare("SELECT is_admin FROM users WHERE id = ?").get("usr_first") as {
      is_admin: number;
    };
    const second = db.prepare("SELECT is_admin FROM users WHERE id = ?").get("usr_second") as {
      is_admin: number;
    };
    expect(first.is_admin).toBe(1);
    expect(second.is_admin).toBe(0);

    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
      name: string;
    }[];
    const names = tables.map((table) => table.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "app_settings",
        "registration_invites",
        "audit_log",
        "campaign_join_requests",
        "audio_library_tracks",
        "campaign_turn_marks",
        "campaign_session_zero",
        "campaign_factions",
        "campaign_knowledge",
        "campaign_chapters",
        "campaign_sessions",
        "xp_awards",
        "campaign_requests",
        "campaign_safety_preferences",
        "campaign_player_notes",
      ])
    );
    expect(names).not.toEqual(
      expect.arrayContaining([
        "campaign_shop_stock",
        "campaign_travel",
        "campaign_merchants",
        "loot_parcels",
        "campaign_clocks",
        "campaign_dashboard",
        "session_attendance",
        "session_checkins",
      ])
    );

    const sessionZeroColumns = db.prepare("PRAGMA table_info(campaign_session_zero)").all() as {
      name: string;
    }[];
    expect(sessionZeroColumns.map((column) => column.name)).toContain("allowed_sources");
    expect(sessionZeroColumns.map((column) => column.name)).toContain("party_goal");
    expect(sessionZeroColumns.map((column) => column.name)).toContain("party_hooks");

    db.close();
  });

  it("refuses to cross migration 58 without a pre-migration snapshot", () => {
    const { db, file } = temporaryDatabase();
    const first = migrations.find((migration) => migration.version === 1);
    expect(first).toBeDefined();
    db.exec(first!.sql);
    db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
      first!.version,
      first!.name,
      1
    );

    const previous = process.env.MIGRATION_BACKUP;
    process.env.MIGRATION_BACKUP = "off";
    try {
      expect(() =>
        applyMigrationsTo(db, {
          databasePath: file,
          databaseExisted: true,
        })
      ).toThrow(/migration 58/);
    } finally {
      if (previous === undefined) delete process.env.MIGRATION_BACKUP;
      else process.env.MIGRATION_BACKUP = previous;
      db.close();
    }
  });
});
