import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { migrations } from "../src/server/migrations";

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
        "xp_awards",
        "campaign_turn_marks",
        "campaign_session_zero",
        "campaign_safety_preferences",
        "campaign_factions",
        "campaign_player_notes",
        "campaign_knowledge",
        "campaign_chapters",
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
        "campaign_sessions",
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
});
